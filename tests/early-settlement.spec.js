import TradeEngine from '@/external/bot-skeleton/services/tradeEngine/trade';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils/observer';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

function setup(blocks = []) {
    const listeners = [];
    Object.assign(api_base, {
        api: { send: jest.fn(), onMessage: () => ({ subscribe: fn => (listeners.push(fn), { unsubscribe() {} }) }) },
        account_info: { loginid: 'VRTC1' },
        pushSubscription: () => {},
    });
    window.Blockly = { derivWorkspace: { getAllBlocks: () => blocks } };
    const engine = new TradeEngine({ observer });
    engine.accountInfo = api_base.account_info;
    observer.emit('statistics.clear');
    const results = [];
    const details = [];
    observer.unregisterAll('bot.info');
    observer.unregisterAll('bot.contract.details');
    observer.register('bot.info', i => i.profit !== undefined && results.push(i));
    observer.register('bot.contract.details', c => details.push(c));

    const emit = data => listeners.forEach(fn => fn({ data }));
    const buy = id => {
        engine.contractId = id;
        engine.store.dispatch({ type: 'PURCHASE_SUCCESSFUL' });
    };
    const poc = (id, extra = {}) =>
        emit({
            msg_type: 'proposal_open_contract',
            proposal_open_contract: {
                contract_id: id,
                buy_price: 1,
                currency: 'USD',
                status: 'open',
                transaction_ids: { buy: id * 10 },
                ...extra,
            },
        });
    const sellTx = (id, amount) =>
        emit({ msg_type: 'transaction', transaction: { action: 'sell', contract_id: id, amount, transaction_id: id * 10 + 1 } });
    return { engine, results, details, buy, poc, sellTx };
}
const soldPoc = { is_sold: 1, sell_price: 1.39, exit_tick: 5, transaction_ids: { buy: 10, sell: 11 } };

test('settles wins and losses on the sell message, counting each once', () => {
    const { engine, results, details, buy, poc, sellTx } = setup();
    buy(1);
    poc(1);
    sellTx(1, 1.39); // Deriv sends it twice
    expect(engine.store.getState().scope).toBe('STOP');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ profit: 0.39, totalWins: 1 });

    buy(2);
    poc(2);
    poc(1, soldPoc); // late details for the first trade arrive during the second
    poc(1, soldPoc);
    expect(details).toHaveLength(1);
    expect(details[0].exit_tick).toBe(5);
    expect(engine.contractId).toBe(2);

    sellTx(2, 0);
    expect(results.map(r => r.profit)).toEqual([0.39, -1]);
    expect(results[1]).toMatchObject({ totalWins: 1, totalLosses: 1 });
    expect(engine.data.contract).toMatchObject({ status: 'lost', sell_price: 0 });
});

test.each([
    ['another contract', 99, 1.39, [], true],
    ['a missing amount', 1, undefined, [], true],
    ['no contract data yet', 1, 1.39, [], false],
    ['XML that reads the exit price', 1, 1.39, [{ type: 'read_details', getFieldValue: () => '9' }], true],
])('waits for the normal update with %s', (_, id, amount, blocks, hasData) => {
    const { results, buy, poc, sellTx } = setup(blocks);
    buy(1);
    if (hasData) poc(1);
    sellTx(id, amount);
    expect(results).toHaveLength(0);
    poc(1, soldPoc);
    expect(results).toHaveLength(1);
});
