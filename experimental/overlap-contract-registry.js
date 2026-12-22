/**
 * Experimental multi-contract registry.
 *
 * This module deliberately does not change the official DBot interpreter.
 * It provides contract-ID-safe lifecycle tracking for the overlap runtime.
 */
export class ContractRegistry {
  constructor({ maxActive = 2, onUpdate = () => {}, onSettled = () => {} } = {}) {
    if (!Number.isInteger(maxActive) || maxActive < 1) {
      throw new TypeError('maxActive must be a positive integer');
    }
    this.maxActive = maxActive;
    this.onUpdate = onUpdate;
    this.onSettled = onSettled;
    this.contracts = new Map();
    this.sequence = 0;
    this.accepting = true;
  }

  get activeCount() {
    let count = 0;
    for (const item of this.contracts.values()) if (!item.settled && !item.failed) count++;
    return count;
  }

  canOpen() {
    return this.accepting && this.activeCount < this.maxActive;
  }

  stopOpening() {
    this.accepting = false;
  }

  resumeOpening() {
    this.accepting = true;
  }

  registerPurchase(buy, metadata = {}) {
    if (!this.accepting) throw new Error('Overlap scheduler is stopped');
    if (this.activeCount >= this.maxActive) throw new Error('Maximum active contracts reached');
    const id = buy?.contract_id;
    if (id === undefined || id === null) throw new Error('Purchase response has no contract_id');
    if (this.contracts.has(String(id))) throw new Error(`Duplicate contract_id: ${id}`);

    let resolve;
    let reject;
    const completion = new Promise((res, rej) => { resolve = res; reject = rej; });
    const record = {
      id: String(id),
      sequence: ++this.sequence,
      buy: structuredClone(buy),
      metadata: structuredClone(metadata),
      latest: null,
      settled: false,
      failed: false,
      seenUpdates: new Set(),
      createdAt: Date.now(),
      settledAt: null,
      completion,
      resolve,
      reject
    };
    this.contracts.set(record.id, record);
    return this.publicRecord(record);
  }

  applyUpdate(contract) {
    if (!contract || contract.contract_id === undefined || contract.contract_id === null) return false;
    const record = this.contracts.get(String(contract.contract_id));
    if (!record || record.failed || record.settled) return false;

    // Ignore duplicate payloads, but do not assume updates arrive in contract order.
    const fingerprint = [
      contract.date_expiry, contract.current_spot, contract.current_spot_display_value,
      contract.status, contract.is_sold, contract.sell_price, contract.profit
    ].join('|');
    if (record.seenUpdates.has(fingerprint)) return false;
    record.seenUpdates.add(fingerprint);
    record.latest = structuredClone(contract);
    this.onUpdate(this.publicRecord(record));

    if (Boolean(contract.is_sold)) {
      record.settled = true;
      record.settledAt = Date.now();
      const result = this.publicRecord(record);
      record.resolve(result);
      this.onSettled(result);
    }
    return true;
  }

  failPurchase(contractId, error) {
    const record = this.contracts.get(String(contractId));
    if (!record || record.settled || record.failed) return false;
    record.failed = true;
    record.reject(error instanceof Error ? error : new Error(String(error)));
    return true;
  }

  get(contractId) {
    const record = this.contracts.get(String(contractId));
    return record ? this.publicRecord(record) : null;
  }

  list({ includeSettled = true } = {}) {
    return [...this.contracts.values()]
      .filter(item => includeSettled || (!item.settled && !item.failed))
      .sort((a, b) => a.sequence - b.sequence)
      .map(item => this.publicRecord(item));
  }

  forgetSettled() {
    for (const [id, item] of this.contracts) {
      if (item.settled || item.failed) this.contracts.delete(id);
    }
  }

  publicRecord(item) {
    return {
      id: item.id,
      sequence: item.sequence,
      buy: structuredClone(item.buy),
      metadata: structuredClone(item.metadata),
      latest: item.latest ? structuredClone(item.latest) : null,
      settled: item.settled,
      failed: item.failed,
      createdAt: item.createdAt,
      settledAt: item.settledAt,
      completion: item.completion
    };
  }
}

/**
 * Entry gate used by an experimental scheduler. It never queues beyond the
 * configured concurrency and does not decide stake or strategy state.
 */
export class OverlapScheduler {
  constructor(registry, { maxActive = registry.maxActive } = {}) {
    if (!(registry instanceof ContractRegistry)) throw new TypeError('A ContractRegistry is required');
    if (!Number.isInteger(maxActive) || maxActive < 1) throw new TypeError('maxActive must be positive');
    this.registry = registry;
    this.maxActive = maxActive;
    this.stopped = false;
  }

  canEnter() {
    return !this.stopped && this.registry.accepting &&
      this.registry.activeCount < Math.min(this.maxActive, this.registry.maxActive);
  }

  stop() {
    this.stopped = true;
    this.registry.stopOpening();
  }
}
