// Drives the real Deriv TradeEngine with a fake WebSocket API.
import TradeEngine from '@/external/bot-skeleton/services/tradeEngine/trade';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils/observer';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

const flush = () => new Promise(r => setTimeout(r, 0));

function setup() {
    const listeners = [];
    const buys = [];
    const send = jest.fn(req => {
        buys.push(req);
        const id = buys.length;
        return Promise.resolve({ buy: { contract_id: id, transaction_id: id * 10, buy_price: req.price } });
    });
    Object.assign(api_base, {
        api: { send, onMessage: () => ({ subscribe: fn => (listeners.push(fn), { unsubscribe() {} }) }) },
        account_info: { loginid: 'VRTC1' },
        pushSubscription: () => {},
    });
    window.Blockly = { derivWorkspace: { getAllBlocks: () => [] } };

    const engine = new TradeEngine({ observer });
    engine.options = { symbol: 'R_100', timeMachineEnabled: false };
    engine.accountInfo = api_base.account_info;
    observer.emit('statistics.clear');

    let tick = 0;
    const nextTick = async () => {
        engine.store.dispatch({ type: 'NEW_TICK', payload: ++tick });
        await flush();
    };
    const update = async (id, extra) => {
        const stake = buys[id - 1].price;
        const data = {
            msg_type: 'proposal_open_contract',
            proposal_open_contract: {
                contract_id: id,
                buy_price: stake,
                currency: 'USD',
                transaction_ids: { buy: id * 10, sell: id * 10 + 1 },
                ...extra,
            },
        };
        listeners.forEach(fn => fn({ data }));
        await flush();
    };
    return { engine, buys, nextTick, update };
}

// Same loop shape as the code generated in scratch/dbot.js.
// The doubling stake is a test fixture only, not the user's strategy.
async function runBot(engine, stakes, rounds) {
    let stake = 1;
    for (let i = 0; i < rounds; i++) {
        engine.start({ amount: stake, currency: 'USD', basis: 'stake', duration: 1, duration_unit: 't' });
        while (await engine.watch('before')) await engine.purchase('DIGITOVER');
        while (await engine.watch('during'));
        stake = engine.data.contract.sell_price > engine.data.contract.buy_price ? 1 : stake * 2;
        stakes.push(stake);
    }
}

test('consecutive win/loss trades: next buy happens on the first tick after sold', async () => {
    const { engine, buys, nextTick, update } = setup();
    const results = [];
    const spy = i => i.profit !== undefined && results.push(i);
    observer.register('bot.info', spy);
    const stakes = [];
    runBot(engine, stakes, 5);
    await flush();

    const outcomes = [false, false, true, false, true];
    for (let n = 1; n <= outcomes.length; n++) {
        await nextTick();
        expect(buys).toHaveLength(n); // no extra tick was needed
        await update(n, { is_sold: 0 });
        await nextTick();
        await update(n, { is_sold: 0, entry_tick: 1 }); // update lands before "sold"
        const sell_price = outcomes[n - 1] ? buys[n - 1].price * 1.9 : 0;
        await update(n, { is_sold: 1, sell_price });
        expect(stakes).toHaveLength(n); // settled with no further tick
    }

    expect(buys.map(b => b.price)).toEqual([1, 2, 4, 1, 2]);
    expect(results.map(r => r.profit)).toEqual([-1, -2, 3.6, -1, 1.8]);
    expect(results[4]).toMatchObject({ totalWins: 2, totalLosses: 3 });
});

test('a duplicate sold message is not counted twice', async () => {
    const { engine, buys, nextTick, update } = setup();
    const stakes = [];
    runBot(engine, stakes, 2);
    await flush();
    await nextTick();
    await update(1, { is_sold: 1, sell_price: 0 });
    await update(1, { is_sold: 1, sell_price: 0 });
    await nextTick();
    expect(buys.map(b => b.price)).toEqual([1, 2]);
    expect(stakes).toEqual([2]);
});
