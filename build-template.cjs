const { execFileSync } = require('node:child_process');
const { applyRuntimePatches } = require('./runtime-patches.cjs');
const { applyEarlySettlement } = require('./early-settlement.cjs');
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

applyRuntimePatches(work);
applyEarlySettlement(work);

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


 // Diagnostic-only timing logs. They observe timestamps and do not alter trading decisions.
replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/index.js',
  `                if (data.msg_type === 'transaction' && data.transaction.action === 'sell') {
                    this.transaction_recovery_timeout = setTimeout(() => {`,
  `                if (data.msg_type === 'transaction' && data.transaction.action === 'sell') {
                    const timing = (window.__DERIV_TIMING_DIAG__ ||= { sellMessages: new Map() });
                    const receivedAtMs = Date.now();
                    timing.sellMessages.set(data.transaction.contract_id, { receivedAtMs, transaction: data.transaction });
                    console.info('[DERIV_TIMING] transaction_sell', {
                        received_at: new Date(receivedAtMs).toISOString(),
                        received_at_ms: receivedAtMs,
                        contract_id: data.transaction.contract_id,
                        transaction_id: data.transaction.transaction_id,
                        amount: data.transaction.amount,
                        buy_price: data.transaction.buy_price,
                        sell_price: data.transaction.sell_price,
                    });
                    this.transaction_recovery_timeout = setTimeout(() => {`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                    const contract = data.proposal_open_contract;

                    if (!contract || !this.expectedContractId(contract?.contract_id)) {`,
  `                    const contract = data.proposal_open_contract;
                    const receivedAtMs = Date.now();
                    const exitTickTimeMs = Number(contract?.exit_tick_time) * 1000;
                    console.info('[DERIV_TIMING] proposal_open_contract_update', {
                        received_at: new Date(receivedAtMs).toISOString(),
                        received_at_ms: receivedAtMs,
                        contract_id: contract?.contract_id,
                        is_expired: contract?.is_expired,
                        is_sold: contract?.is_sold,
                        exit_tick_time: contract?.exit_tick_time ?? null,
                        exit_tick_to_update_ms: Number.isFinite(exitTickTimeMs) && exitTickTimeMs > 0 ? receivedAtMs - exitTickTimeMs : null,
                        status: contract?.status,
                    });

                    if (!contract || !this.expectedContractId(contract?.contract_id)) {`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }

                        this.store.dispatch(sell());`,
  `                        const closedHandledAtMs = Date.now();
                        const timing = window.__DERIV_TIMING_DIAG__;
                        const sellMessage = timing?.sellMessages?.get(contract.contract_id);
                        const exitTickTimeMs = Number(contract.exit_tick_time) * 1000;
                        console.info('[DERIV_TIMING] bot_treats_contract_closed', {
                            handled_at: new Date(closedHandledAtMs).toISOString(),
                            handled_at_ms: closedHandledAtMs,
                            contract_id: contract.contract_id,
                            is_expired: contract.is_expired,
                            is_sold: contract.is_sold,
                            exit_tick_time: contract.exit_tick_time ?? null,
                            exit_tick_to_closed_ms: Number.isFinite(exitTickTimeMs) && exitTickTimeMs > 0 ? closedHandledAtMs - exitTickTimeMs : null,
                            transaction_sell_to_closed_ms: sellMessage ? closedHandledAtMs - sellMessage.receivedAtMs : null,
                        });
                        if (sellMessage) timing.sellMessages.delete(contract.contract_id);

                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }

                        this.store.dispatch(sell());`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/Purchase.js',
  `                this.contractId = buy.contract_id;
                this.store.dispatch(purchaseSuccessful());`,
  `                const boughtAtMs = Date.now();
                console.info('[DERIV_TIMING] contract_bought', {
                    bought_at: new Date(boughtAtMs).toISOString(),
                    bought_at_ms: boughtAtMs,
                    contract_id: buy.contract_id,
                    transaction_id: buy.transaction_id,
                });
                this.contractId = buy.contract_id;
                this.store.dispatch(purchaseSuccessful());`
);

require('./brand.cjs').applyBrand(work);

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

// Floating Digit Scanner: static files plus one script tag; no trading code is changed.
for (const file of ['digit_scanner_circles.html', 'scanner-widget.js']) {
  fs.copyFileSync(path.join(root, file), path.join(root, 'dist', file));
}
const indexPath = path.join(root, 'dist', 'index.html');
const indexHtml = fs.readFileSync(indexPath, 'utf8');
if (!indexHtml.includes('</body>')) throw new Error('No </body> in dist/index.html for the scanner');
fs.writeFileSync(indexPath, indexHtml.replace('</body>', () => '<script src="/scanner-widget.js" defer></script></body>'));

require('./brand.cjs').brandPage(path.join(root, 'dist'));
