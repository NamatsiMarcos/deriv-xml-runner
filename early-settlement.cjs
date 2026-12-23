// Settle a trade from Deriv's "sell" transaction instead of waiting for the
// later proposal_open_contract "is_sold" update (about 0.7s later in live logs).
const fs = require('node:fs');
const path = require('node:path');

function applyEarlySettlement(work) {
    function patch(file, before, after) {
        const filePath = path.join(work, file);
        const source = fs.readFileSync(filePath, 'utf8');
        const found = source.split(before).length - 1;
        if (found !== 1) throw new Error(`Expected one early-settlement target in ${file}; found ${found}`);
        fs.writeFileSync(filePath, source.replace(before, () => after));
    }
    const openContract = 'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js';

    patch(
        openContract,
        `            const subscription = api_base.api.onMessage().subscribe(({ data }) => {
                if (data.msg_type === 'proposal_open_contract') {`,
        `            const settledEarly = new Set();
            const subscription = api_base.api.onMessage().subscribe(({ data }) => {
                if (data.msg_type === 'transaction' && data.transaction?.action === 'sell') {
                    this.settleFromTransaction(data.transaction, settledEarly);
                    return;
                }

                // Full details of a trade that was already counted: update Transactions only.
                const late = data.msg_type === 'proposal_open_contract' && data.proposal_open_contract;
                if (late && late.is_sold && settledEarly.delete(late.contract_id)) {
                    globalObserver.emit('bot.contract.details', {
                        accountID: api_base.account_info.loginid,
                        ...late,
                    });
                    return;
                }

                if (data.msg_type === 'proposal_open_contract') {`
    );

    patch(
        openContract,
        `        waitForAfter() {`,
        `        settleFromTransaction(transaction, settledEarly) {
            const open = this.data.contract;
            const { contract_id: id, amount, transaction_id } = transaction;
            const payout = Number(amount);
            const hasAmount = amount !== undefined && amount !== null && amount !== '' && Number.isFinite(payout);
            const calledAtMs = Date.now();
            const expectedContractId = this.contractId;
            const dataContractId = open?.contract_id;

            console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_call', {
                time: new Date(calledAtMs).toISOString(),
                time_ms: calledAtMs,
                contract_id: id ?? null,
                expected_contractId: expectedContractId ?? null,
                data_contract_contract_id: dataContractId ?? null,
                amount: amount ?? null,
            });

            // Keep the original guard order and behaviour; log the exact guard that falls through.
            if (!this.expectedContractId(id)) {
                console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_return', {
                    time: new Date().toISOString(),
                    contract_id: id ?? null,
                    reason: 'expectedContractId_check_failed',
                });
                return;
            }
            if (open?.contract_id !== id) {
                console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_return', {
                    time: new Date().toISOString(),
                    contract_id: id ?? null,
                    reason: 'data_contract_contract_id_mismatch',
                });
                return;
            }
            if (!hasAmount) {
                console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_return', {
                    time: new Date().toISOString(),
                    contract_id: id ?? null,
                    reason: 'amount_missing_or_not_finite',
                });
                return;
            }
            if (!open.transaction_ids?.buy) {
                console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_return', {
                    time: new Date().toISOString(),
                    contract_id: id ?? null,
                    reason: 'buy_transaction_id_missing',
                });
                return;
            }
            if (needsFullContractDetails()) {
                console.info('[DERIV_EARLY_SETTLEMENT] settleFromTransaction_return', {
                    time: new Date().toISOString(),
                    contract_id: id ?? null,
                    reason: 'xml_requires_full_contract_details',
                });
                return;
            }

            const profit = getRoundedNumber(payout - Number(open.buy_price), open.currency);
            const contract = {
                ...open,
                is_sold: 1,
                is_expired: 1,
                is_valid_to_sell: 0,
                status: profit > 0 ? 'won' : 'lost',
                sell_price: payout,
                bid_price: payout,
                profit,
                transaction_ids: { ...open.transaction_ids, sell: transaction_id },
            };

            settledEarly.add(id);
            this.setContractFlags(contract);
            this.data.contract = contract;
            broadcastContract({ accountID: api_base.account_info.loginid, ...contract });

            this.contractId = '';
            clearTimeout(this.transaction_recovery_timeout);
            this.updateTotals(contract);
            contractStatus({ id: 'contract.sold', data: transaction_id, contract });

            if (this.afterPromise) {
                const resolveAfter = this.afterPromise;
                this.afterPromise = null;
                resolveAfter();
            }

            this.store.dispatch(sell());
        }

        waitForAfter() {`
    );

    patch(
        openContract,
        `export default Engine =>`,
        `// "Contract details" 6-9 are entry/exit values that the sell message does not carry.
const needsFullContractDetails = () => {
    const blocks = window.Blockly?.derivWorkspace?.getAllBlocks?.();
    if (!blocks) return true;
    return blocks.some(
        block => block.type === 'read_details' && [6, 7, 8, 9].includes(Number(block.getFieldValue('DETAIL_INDEX')))
    );
};

export default Engine =>`
    );

    patch(openContract, `import { api_base } from '../../api/api-base';`, `import { observer as globalObserver } from '../../../utils/observer';
import { api_base } from '../../api/api-base';`);

    const runPanel = 'src/stores/run-panel-store.ts';
    patch(
        runPanel,
        `        observer.register('bot.contract', transactions.onBotContractEvent);`,
        `        observer.register('bot.contract', transactions.onBotContractEvent);
        observer.register('bot.contract.details', transactions.onBotContractEvent);`
    );
    patch(
        runPanel,
        `        observer.unregisterAll('bot.contract');`,
        `        observer.unregisterAll('bot.contract');
        observer.unregisterAll('bot.contract.details');`
    );
}

module.exports = { applyEarlySettlement };
