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
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                        contractStatus({
                            id: 'contract.sold',
                            data: contract.transaction_ids.sell,
                            contract,
                        });

                        if (this.afterPromise) {
                            this.afterPromise();
                        }`,
  `                        contractStatus({
                            id: 'contract.sold',
                            data: contract.transaction_ids.sell,
                            contract,
                        });
                        // Publish the result-bar status from the confirmed sold update,
                        // without waiting for the sell request's follow-up promise chain.
                        contractStatus('purchase.sold');

                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/Sell.js',
  `                    contractStatus('purchase.sold');
                    this.waitForAfter();
                    resolve();`,
  `                    resolve();`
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
                        })`,
  `                const contract_id = this.contractId;
                const contract_update = this.waitForAfter();

                const sellContractAndGetContractInfo = () => {
                    return doUntilDone(() => api_base.api.send({ sell: contract_id, price: 0 }))
                        .then(sell_response => contract_update.then(() => sell_response))`
);

const env = { ...process.env, CLIENT_ID: clientId, APP_ID: appId, APP_ENV: 'production' };
run('npm', ['install', '--no-audit', '--no-fund'], { cwd: work, env });
run('npm', ['run', 'build'], { cwd: work, env });

// Vercel preview hostnames are not in the template's production hostname list.
// Treat this exact preview deployment as production so OAuth uses auth.deriv.com
// and the production trading API instead of the staging services.
const previewHosts = new Set([
  'deriv-xml-runner-5jlqvdsl1-marcos-5510.vercel.app',
  'deriv-xml-runner-git-lightweight-sequential-runner-marcos-5510.vercel.app'
]);
function patchPreviewEnvironment(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      patchPreviewEnvironment(filePath);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      let source = fs.readFileSync(filePath, 'utf8');
      const target = 'return Object.values(a).includes(e)';
      if (source.includes(target)) {
        source = source.replace(
          target,
          "return Object.values(a).includes(e) || " +
            "[\"deriv-xml-runner-5jlqvdsl1-marcos-5510.vercel.app\",\"deriv-xml-runner-git-lightweight-sequential-runner-marcos-5510.vercel.app\"]" + ".includes(e)"
        );
        fs.writeFileSync(filePath, source);
      }

      // The OAuth token-exchange service uses a separate hostname detector.
      // Apply the same production override there, or login still redirects to
      // staging-auth.deriv.com even though the main app uses production APIs.
      // OAuth and account services may import KVY under different minified aliases
      // (for example r.KVY rather than s.KVY). Patch every production/staging
      // selector that uses this shared hostname detector.
      const oauthTarget = /let e=\\(0,([a-zA-Z_$][\\w$]*)\\.KVY\\(\\)\\)\\?"production":"staging"/g;
      const oauthMatches = [...source.matchAll(oauthTarget)];
      if (oauthMatches.length > 0) {
        source = source.replace(
          oauthTarget,
          (match, alias) =>
            `let e=(0,${alias}.KVY())||["deriv-xml-runner-5jlqvdsl1-marcos-5510.vercel.app","deriv-xml-runner-git-lightweight-sequential-runner-marcos-5510.vercel.app"].includes(window.location.hostname)?"production":"staging"`
        );
        fs.writeFileSync(filePath, source);
      }
    }
  }
}
const built = path.join(work, 'dist');
patchPreviewEnvironment(built);
if (!fs.existsSync(path.join(built, 'index.html'))) {
  throw new Error('The official Deriv template build did not produce dist/index.html');
}
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.cpSync(built, path.join(root, 'dist'), { recursive: true });
console.log('Official Deriv Blockly bot builder built successfully.');
