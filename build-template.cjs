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
                        })`,
  `                const contract_id = this.contractId;
                const contract_update = this.waitForAfter();

                const sellContractAndGetContractInfo = () => {
                    return doUntilDone(() => api_base.api.send({ sell: contract_id, price: 0 }))
                        .then(sell_response => contract_update.then(() => sell_response))`
);


replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/index.js',
  `        this.data = {
            contract: {},
            proposals: [],
        };`,
  `        this.data = {
            contract: {},
            proposals: [],
        };
        // Keep every purchased contract independently so older positions can
        // continue receiving updates while the XML interpreter opens the next one.
        this.contracts = new Map();`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/Purchase.js',
  `                this.contractId = buy.contract_id;
                this.store.dispatch(purchaseSuccessful());`,
  `                this.contractId = buy.contract_id;
                this.contracts.set(buy.contract_id, {
                    contractId: buy.contract_id,
                    contract: {},
                    settled: false,
                    opened: false,
                    purchasedAt: Date.now(),
                });
                this.store.dispatch(purchaseSuccessful());`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                    if (!contract || !this.expectedContractId(contract?.contract_id)) {
                        return;
                    }

                    this.setContractFlags(contract);

                    this.data.contract = contract;

                    broadcastContract({ accountID: api_base.account_info.loginid, ...contract });

                    if (this.isSold) {
                        this.contractId = '';
                        clearTimeout(this.transaction_recovery_timeout);
                        this.updateTotals(contract);
                        contractStatus({
                            id: 'contract.sold',
                            data: contract.transaction_ids.sell,
                            contract,
                        });

                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }

                        this.store.dispatch(sell());
                    } else {
                        this.store.dispatch(openContractReceived());
                    }`,
  `                    if (!contract || !this.expectedContractId(contract?.contract_id)) {
                        return;
                    }

                    const record = this.contracts.get(contract.contract_id);
                    if (!record) return;
                    record.contract = contract;
                    record.opened = true;

                    // Only the newest contract drives the XML interpreter's
                    // readDetails/isSellAvailable state. Older contracts are still
                    // tracked and settled independently in the background.
                    const isCurrent = contract.contract_id === this.contractId;
                    if (isCurrent) {
                        this.setContractFlags(contract);
                        this.data.contract = contract;
                    }

                    broadcastContract({ accountID: api_base.account_info.loginid, ...contract });

                    if (contract.is_sold && !record.settled) {
                        record.settled = true;
                        this.updateTotals(contract);
                        contractStatus({
                            id: 'contract.sold',
                            data: contract.transaction_ids?.sell,
                            contract,
                        });

                        if (isCurrent) {
                            if (this.afterPromise) {
                                const resolveAfter = this.afterPromise;
                                this.afterPromise = null;
                                resolveAfter();
                            }
                            // Keep the newest still-open position available to the
                            // interpreter after the latest position has settled.
                            const remaining = [...this.contracts.values()]
                                .filter(item => !item.settled && item.contract?.is_sold !== true)
                                .sort((a, b) => b.purchasedAt - a.purchasedAt);
                            if (remaining.length) {
                                this.contractId = remaining[0].contractId;
                                this.data.contract = remaining[0].contract;
                                this.setContractFlags(remaining[0].contract);
                            } else {
                                this.contractId = '';
                            }
                            this.store.dispatch(sell());
                        }
                    } else if (isCurrent) {
                        this.store.dispatch(openContractReceived());
                    }`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `        expectedContractId(contractId) {
            return this.contractId && contractId === this.contractId;
        }`,
  `        expectedContractId(contractId) {
            return this.contracts ? this.contracts.has(contractId) : this.contractId === contractId;
        }`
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
