const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = process.cwd();
const work = path.join(os.tmpdir(), 'deriv-trading-bot-template');
const clientId = process.env.CLIENT_ID || '35inW2KGRSBrHgANp1Wce';
const appId = process.env.APP_ID || clientId;

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

fs.rmSync(work, { recursive: true, force: true });
const templateCommit = '850b1084de13240b5421802ffae4beef27440262';
run('git', ['clone', '--no-checkout', 'https://github.com/deriv-com/trading-bot-template.git', work]);
run('git', ['fetch', '--depth', '1', 'origin', templateCommit], { cwd: work });
run('git', ['checkout', '--detach', templateCommit], { cwd: work });

const brandPath = path.join(work, 'brand.config.json');
const brand = JSON.parse(fs.readFileSync(brandPath, 'utf8'));
brand.brand_name = 'Deriv XML Runner';
brand.brand_domain = 'deriv-xml-runner.vercel.app';
brand.domain_name = 'Deriv XML Runner';
brand.brand_hostname = {
  staging: 'staging.deriv-xml-runner.vercel.app',
  production: 'deriv-xml-runner.vercel.app'
};
brand.platform.name = 'Deriv XML Runner';
brand.platform.hostname.production.com = 'deriv-xml-runner.vercel.app';
fs.writeFileSync(brandPath, JSON.stringify(brand, null, 2));

// Reuse the existing contract subscription as the sold confirmation. This avoids
// an extra proposal_open_contract request before the next ready proposal can be bought.
function replaceExactly(relativePath, before, after) {
  const filePath = path.join(work, relativePath);
  const source = fs.readFileSync(filePath, 'utf8');
  const occurrences = source.split(before).length - 1;
  if (occurrences !== 1) {
    throw new Error(`Expected one performance patch target in ${relativePath}; found ${occurrences}`);
  }
  fs.writeFileSync(filePath, source.replace(before, after));
}

replaceExactly(
  'src/components/shared/utils/contract/contract.tsx',
  `        contract_info.is_expired ||
        contract_info.is_settleable
`,
  `        contract_info.is_expired ||
        contract_info.is_settleable ||
        contract_info.is_sold
`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                        if (this.afterPromise) {
                            this.afterPromise();
                        }`,
  `                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }`
);

replaceExactly(
  'src/stores/run-panel-store.ts',
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (!this.is_running) this.setContractStage(contract_stages.NOT_RUNNING);\n            }\n        );",
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (\n                    !this.is_running &&\n                    this.contract_stage !== contract_stages.CONTRACT_CLOSED\n                ) {\n                    this.setContractStage(contract_stages.NOT_RUNNING);\n                }\n            }\n        );"
);

replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `import ContractResultOverlay from '@/components/contract-result-overlay';
`,
  ''
);

replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `    const { is_contract_completed, profit } = summary_card;
`,
  ''
);

replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `const TradeAnimation = observer(({ className, should_show_overlay }: TTradeAnimation) => {`,
  `const TradeAnimation = observer(({ className }: TTradeAnimation) => {`
);

replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `    const show_overlay = should_show_overlay && is_contract_completed;
`,
  `    // Keep the bottom status bar focused on contract lifecycle, not the Won/Lost overlay.
    const show_overlay = false;
`
);

replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `                {show_overlay && <ContractResultOverlay profit={profit} />}
`,
  ''
);

const env = { ...process.env, CLIENT_ID: clientId, APP_ID: appId, APP_ENV: 'production' };
run('npm', ['install', '--no-audit', '--no-fund'], { cwd: work, env });
run('npm', ['run', 'build'], { cwd: work, env });

// Preview deployments must use Deriv production OAuth, as in the previously working fix.
function patchPreviewEnvironment(directory) {
  const previewHost = process.env.VERCEL_URL;
  if (!previewHost) throw new Error('VERCEL_URL is missing; cannot safely configure preview OAuth.');
  let apiPatched = 0;
  let oauthPatched = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const filePath = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(filePath);
      else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))) {
        let source = fs.readFileSync(filePath, 'utf8');
        const apiTarget = 'return Object.values(a).includes(e)';
        if (source.includes(apiTarget)) {
          source = source.replace(apiTarget, apiTarget + ' || window.location.hostname === ' + JSON.stringify(previewHost));
          apiPatched++;
        }
        // Match the exact selector confirmed in the previously working build.
        // The compiled OAuth bundle uses its own detector, separate from API detection.
        const oauthTarget = 'let e=(0,s.KVY())?"production":"staging"';
        if (source.includes(oauthTarget)) {
          source = source.replace(
            oauthTarget,
            'let e=(0,s.KVY())||window.location.hostname===' + JSON.stringify(previewHost) + '?"production":"staging"'
          );
          oauthPatched++;
        }
        fs.writeFileSync(filePath, source);
      }
    }
  };
  walk(directory);
  if (oauthPatched === 0) throw new Error('OAuth production/staging selector not found in compiled assets.');
  console.log('Patched preview OAuth for ' + previewHost + '; OAuth selectors: ' + oauthPatched + '; API selectors: ' + apiPatched);
}
patchPreviewEnvironment(path.join(work, 'dist'));

const built = path.join(work, 'dist');
if (!fs.existsSync(path.join(built, 'index.html'))) {
  throw new Error('The official Deriv template build did not produce dist/index.html');
}
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.cpSync(built, path.join(root, 'dist'), { recursive: true });
console.log('Official Deriv Blockly bot builder built successfully.');
