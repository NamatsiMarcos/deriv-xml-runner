export class SequentialRunner {
  constructor({ client, strategy, onState = () => {}, onTrade = () => {}, onError = () => {} }) {
    this.client = client;
    this.strategy = strategy;
    this.onState = onState;
    this.onTrade = onTrade;
    this.onError = onError;
    this.running = false;
    this.busy = false;
    this.tickSubscription = null;
    this.contractSubscription = null;
    this.activeContract = null;
    this.lastTick = null;
    this.sequence = 0;
  }

  async start({ symbol = 'R_100' } = {}) {
    if (!this.client.authorized) throw new Error('Connect a Deriv account first');
    if (this.running) return;
    this.running = true;
    this.symbol = symbol;
    this.strategy.reset?.();
    this.onState({ running: true, busy: false, message: 'Starting tick stream' });
    try {
      const stream = await this.client.subscribe({ ticks: symbol }, tick => this.handleTick(tick));
      this.tickSubscription = stream;
      this.onState({ running: true, busy: false, message: `Watching ${symbol}` });
    } catch (error) {
      this.running = false;
      this.onError(error);
      throw error;
    }
  }

  async handleTick(tick) {
    this.lastTick = tick;
    this.strategy.onTick?.(tick);
    if (!this.running || this.busy || this.activeContract) return;
    const signal = this.strategy.getSignal?.();
    if (!signal) return;
    this.busy = true;
    this.onState({ running: true, busy: true, message: 'Requesting proposal' });
    try {
      const proposal = await this.client.request({
        proposal: 1, amount: signal.stake, basis: 'stake',
        contract_type: signal.contractType, currency: this.client.authorized.currency,
        duration: signal.duration, duration_unit: signal.durationUnit,
        symbol: this.symbol, barrier: String(signal.barrier)
      });
      const buy = await this.client.request({ buy: proposal.proposal.id, price: proposal.proposal.ask_price });
      const contractId = buy.buy.contract_id;
      this.activeContract = { contractId, signal, buy: buy.buy, startedAt: Date.now() };
      this.onTrade({ type: 'purchase', contractId, signal, buy: buy.buy, sequence: ++this.sequence });
      this.onState({ running: true, busy: true, message: `Contract ${contractId} open` });
      try {
        const stream = await this.client.subscribe({ proposal_open_contract: 1, contract_id: contractId }, contract => this.handleContract(contract));
        this.contractSubscription = stream;
        if (stream.initial?.proposal_open_contract) await this.handleContract(stream.initial.proposal_open_contract);
      } catch (error) {
        // A purchase already exists. Keep the runner locked rather than risk a duplicate entry.
        this.running = false;
        this.onError(error);
        this.onState({ running: false, busy: true, message: 'Monitoring failed; an open contract may still exist' });
      }
    } catch (error) {
      if (!this.activeContract) this.busy = false;
      this.onError(error);
      this.onState({ running: this.running, busy: Boolean(this.activeContract), message: 'Trade request failed' });
    }
  }

  async handleContract(contract) {
    if (!this.activeContract || Number(contract.contract_id) !== Number(this.activeContract.contractId)) return;
    this.onTrade({ type: 'update', contract });
    if (!(contract.is_sold === true || Number(contract.is_sold) === 1)) return;
    const completed = this.activeContract;
    this.activeContract = null;
    this.contractSubscription?.unsubscribe?.();
    this.contractSubscription = null;
    try {
      await this.strategy.onResult?.({ contract, signal: completed.signal, buy: completed.buy });
    } catch (error) {
      this.onError(error);
      this.running = false;
    }
    this.busy = false;
    this.onTrade({ type: 'settled', contract, signal: completed.signal });
    this.onState({ running: this.running, busy: false, message: `Contract ${contract.contract_id} settled` });
  }

  async stop() {
    this.running = false;
    this.tickSubscription?.unsubscribe?.();
    this.tickSubscription = null;
    // An already purchased contract remains subscribed until its result is received.
    this.onState({ running: false, busy: Boolean(this.activeContract), message: this.activeContract ? 'Stopped opening trades; monitoring the open contract' : 'Stopped' });
  }
}
