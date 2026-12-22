import test from 'node:test';
import assert from 'node:assert/strict';
import { ContractRegistry, OverlapScheduler } from './overlap-contract-registry.js';

test('tracks simultaneous contracts independently and settles out of order', async () => {
  const settled = [];
  const registry = new ContractRegistry({ maxActive: 3, onSettled: item => settled.push(item.id) });
  const scheduler = new OverlapScheduler(registry);
  assert.equal(scheduler.canEnter(), true);
  const a = registry.registerPurchase({ contract_id: 101, buy_price: 1 }, { stake: 1 });
  const b = registry.registerPurchase({ contract_id: 102, buy_price: 2 }, { stake: 2 });
  assert.equal(registry.activeCount, 2);
  registry.applyUpdate({ contract_id: 102, status: 'won', is_sold: 1, profit: 2 });
  registry.applyUpdate({ contract_id: 101, status: 'lost', is_sold: 1, profit: -1 });
  const [ra, rb] = await Promise.all([a.completion, b.completion]);
  assert.equal(ra.id, '101');
  assert.equal(rb.id, '102');
  assert.deepEqual(settled, ['102', '101']);
  assert.equal(registry.activeCount, 0);
});

test('ignores duplicate and unknown updates', () => {
  const registry = new ContractRegistry();
  registry.registerPurchase({ contract_id: 7 });
  const update = { contract_id: 7, status: 'open', is_sold: 0, current_spot: 100 };
  assert.equal(registry.applyUpdate(update), true);
  assert.equal(registry.applyUpdate(update), false);
  assert.equal(registry.applyUpdate({ contract_id: 8, is_sold: 1 }), false);
});

test('enforces concurrency cap and stops new entries without losing open records', () => {
  const registry = new ContractRegistry({ maxActive: 2 });
  const scheduler = new OverlapScheduler(registry);
  registry.registerPurchase({ contract_id: 1 });
  registry.registerPurchase({ contract_id: 2 });
  assert.equal(scheduler.canEnter(), false);
  scheduler.stop();
  assert.equal(scheduler.canEnter(), false);
  assert.equal(registry.activeCount, 2);
});

test('rejects duplicate contract IDs and missing IDs', () => {
  const registry = new ContractRegistry();
  registry.registerPurchase({ contract_id: 9 });
  assert.throws(() => registry.registerPurchase({ contract_id: 9 }), /Duplicate/);
  assert.throws(() => registry.registerPurchase({}), /contract_id/);
});
