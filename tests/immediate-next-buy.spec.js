import TradeEngine from '@/external/bot-skeleton/services/tradeEngine/trade';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils/observer';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function setup() {
    const listeners = [];
    const buyTimes = [];
    const send = jest.fn(request => {
        if (request.buy) buyTimes.push(performance.now());
        const id = buyTimes.length;
        return Promise.resolve({
            buy: { contract_id: id, transaction_id: id * 10, buy_price: request.price || 1 },
        });
    });

    Object.assign(api_base, {
        api: {
            send,
            onMessage: () => ({
                subscribe: callback => {
                    listeners.push(callback);
                    return { unsubscribe: () => {} };
                },
            }),
        },
        account_info: { loginid: 'VRTC1' },
        pushSubscription: () => {},
    });
    window.Blockly = { derivWorkspace: { getAllBlocks: () => [] } };

    const engine = new TradeEngine({ observer });
    observer.emit('statistics.clear');
    engine.options = { symbol: 'R_100', timeMachineEnabled: false };
    engine.accountInfo = api_base.account_info;

    const sendSold = async contractId => {
        const data = {
            msg_type: 'proposal_open_contract',
            proposal_open_contract: {
                contract_id: contractId,
                buy_price: 1,
                sell_price: 0,
                currency: 'USD',
                transaction_ids: { buy: contractId * 10, sell: contractId * 10 + 1 },
                is_sold: 1,
            },
        };
        listeners.forEach(callback => callback({ data }));
        await flush();
    };

    return { engine, buyTimes, sendSold };
}

test('next buy request follows sold immediately without waiting for another tick', async () => {
    const { engine, buyTimes, sendSold } = setup();

    engine.start({ amount: 1, currency: 'USD', basis: 'stake', duration: 1, duration_unit: 't' });
    const first = engine.watch('before'); // the first trade waits for a tick, as stock does
    engine.store.dispatch({ type: 'NEW_TICK', payload: 1 });
    await expect(first).resolves.toBe(true);
    await engine.purchase('DIGITOVER');
    expect(buyTimes).toHaveLength(1);

    const during = engine.watch('during');
    const soldAt = performance.now();
    await sendSold(1);
    await expect(during).resolves.toBe(false);

    // Start the next iteration exactly as the generated bot does. No NEW_TICK
    // is dispatched between the sold message and the second buy request.
    engine.start({ amount: 1, currency: 'USD', basis: 'stake', duration: 1, duration_unit: 't' });
    await expect(engine.watch('before')).resolves.toBe(true);
    await engine.purchase('DIGITOVER');

    expect(buyTimes).toHaveLength(2);
    const elapsedMs = buyTimes[1] - soldAt;
    console.log(`Measured simulated sold-to-next-buy delay: ${elapsedMs.toFixed(2)} ms (no intervening tick).`);
    expect(elapsedMs).toBeGreaterThanOrEqual(0);
});
