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

// Arm the sold-subscription completion before requesting a sell, so a fast
// subscription update cannot race ahead of the waiter. The active subscription
// already supplies the final contract; remove the redundant follow-up request
// that delayed the closed-state notification.
// Preview deployments use unique Vercel hostnames. Treat this project's
// own preview URLs as production so they connect to the production Deriv API
// instead of the staging WebSocket endpoint (which leaves account startup loading).
replaceExactly(
  'src/components/shared/utils/config/config.ts',
  `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    return productionDomains.includes(hostname);`,
  `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    const isProjectPreview =
        hostname.startsWith('deriv-xml-runner-') && hostname.endsWith('.vercel.app');
    return productionDomains.includes(hostname) || isProjectPreview;`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/Sell.js',
  `                    contractStatus('purchase.sold');
                    this.waitForAfter();
                    resolve();`,
  `                    contractStatus('purchase.sold');
                    resolve();`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/Sell.js',
  `                const contract_id = this.contractId;

                const sellContractAndGetContractInfo = () => {
                    return doUntilDone(() => api_base.api.send({ sell: contract_id, price: 0 }))
                        .then(sell_response => {
                            doUntilDone(() => api_base.api.send({ proposal_open_contract: 1, contract_id })).then(
                                () => sell_response
                            );
                        })
                        .catch(e => {`,
  `                const contract_id = this.contractId;
                this.waitForAfter();

                const sellContractAndGetContractInfo = () => {
                    return doUntilDone(() => api_base.api.send({ sell: contract_id, price: 0 }))
                        .catch(e => {`
);

replaceExactly(
  'src/stores/run-panel-store.ts',
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (!this.is_running) this.setContractStage(contract_stages.NOT_RUNNING);\n            }\n        );",
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (\n                    !this.is_running &&\n                    this.contract_stage !== contract_stages.CONTRACT_CLOSED\n                ) {\n                    this.setContractStage(contract_stages.NOT_RUNNING);\n                }\n            }\n        );"
);

const env = { ...process.env, CLIENT_ID: clientId, APP_ID: appId, APP_ENV: 'production' };
run('npm', ['install', '--no-audit', '--no-fund'], { cwd: work, env });
run('npm', ['run', 'build'], { cwd: work, env });

const built = path.join(work, 'dist');
if (!fs.existsSync(path.join(built, 'index.html'))) {
  throw new Error('The official Deriv template build did not produce dist/index.html');
}
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.cpSync(built, path.join(root, 'dist'), { recursive: true });
console.log('Official Deriv Blockly bot builder built successfully.');
