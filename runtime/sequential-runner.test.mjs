import test from 'node:test';
import assert from 'node:assert/strict';
import { SequentialRunner } from './sequential-runner.js';

test('never opens a second contract while one is active', async () => {
  const requests = [];
  const client = {
    authorized: { currency: 'USD' },
    subscribe: async (payload, handler) => ({ initial: {}, unsubscribe() {}, handler }),
    request: async payload => {
      requests.push(payload);
      if (payload.proposal) return { proposal: { id: 'p1', ask_price: 1 } };
      if (payload.buy) return { buy: { contract_id: 55, buy_price: 1 } };
    }
  };
  const strategy = { getSignal: () => ({ stake: 1, contractType: 'DIGITOVER', duration: 1, durationUnit: 't', barrier: 4 }) };
  const runner = new SequentialRunner({ client, strategy });
  runner.running = true;
  await runner.handleTick({ quote: 123.4 });
  await runner.handleTick({ quote: 123.5 });
  assert.equal(requests.filter(x => x.proposal).length, 1);
  assert.equal(runner.activeContract.contractId, 55);
});

test('settlement commits result before another signal can be requested', async () => {
  const order = [];
  const client = { authorized: { currency: 'USD' } };
  const strategy = { onResult: () => order.push('result-committed') };
  const runner = new SequentialRunner({ client, strategy });
  runner.running = true;
  runner.busy = true;
  runner.activeContract = { contractId: 8, signal: {}, buy: {} };
  await runner.handleContract({ contract_id: 8, is_sold: 1, profit: -1 });
  assert.deepEqual(order, ['result-committed']);
  assert.equal(runner.activeContract, null);
  assert.equal(runner.busy, false);
});
