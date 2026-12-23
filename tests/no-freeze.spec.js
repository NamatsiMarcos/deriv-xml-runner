// The bot loop must wait for a new event before evaluating again; otherwise
// it starves the browser and no click or WebSocket message is ever processed.
import TradeEngine from '@/external/bot-skeleton/services/tradeEngine/trade';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils/observer';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

function setup() {
    Object.assign(api_base, {
        api: { send: jest.fn(), onMessage: () => ({ subscribe: () => ({ unsubscribe() {} }) }) },
        account_info: {},
        pushSubscription: () => {},
    });
    return new TradeEngine({ observer });
}

async function countEvaluations(engine, scope) {
    let count = 0;
    let running = true;
    (async () => {
        while (running && (await engine.watch(scope))) {
            if (++count >= 1000) running = false; // runaway guard
        }
    })();
    await new Promise(r => setTimeout(r, 50));
    running = false;
    return count;
}

test('entry conditions that do not buy are not re-run without a new tick', async () => {
    const engine = setup();
    engine.store.dispatch({ type: 'START' });
    engine.store.dispatch({ type: 'PROPOSALS_READY' });
    engine.store.dispatch({ type: 'NEW_TICK', payload: 1 });
    expect(await countEvaluations(engine, 'before')).toBeLessThanOrEqual(1);
});

test('an open contract does not spin the during-purchase loop', async () => {
    const engine = setup();
    engine.store.dispatch({ type: 'PURCHASE_SUCCESSFUL' });
    engine.store.dispatch({ type: 'OPEN_CONTRACT' });
    expect(await countEvaluations(engine, 'during')).toBeLessThanOrEqual(1);
});

test('after a sale the entry conditions run once at once, then wait for a tick', async () => {
    const engine = setup();
    engine.store.dispatch({ type: 'PURCHASE_SUCCESSFUL' });
    const during = engine.watch('during');
    engine.store.dispatch({ type: 'SELL' });
    expect(await during).toBe(false);
    engine.store.dispatch({ type: 'START' });
    engine.store.dispatch({ type: 'PROPOSALS_READY' });
    expect(await countEvaluations(engine, 'before')).toBe(1);
});
