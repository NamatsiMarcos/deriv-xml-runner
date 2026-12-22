export class DerivClient {
  constructor({ appId, WebSocketImpl = WebSocket, timeoutMs = 12000 } = {}) {
    if (!appId) throw new Error('Deriv application ID is required');
    this.appId = appId;
    this.WebSocketImpl = WebSocketImpl;
    this.timeoutMs = timeoutMs;
    this.socket = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.authorized = null;
  }

  connect(token) {
    if (!token) return Promise.reject(new Error('Deriv OAuth token is missing'));
    return new Promise((resolve, reject) => {
      const socket = new this.WebSocketImpl(`wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(this.appId)}`);
      this.socket = socket;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; socket.close(); reject(new Error('Deriv connection timed out')); }
      }, this.timeoutMs);
      socket.onopen = () => this.request({ authorize: token }).then(result => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        this.authorized = result.authorize;
        resolve(this.authorized);
      }).catch(error => {
        if (settled) return;
        settled = true; clearTimeout(timer); reject(error);
      });
      socket.onmessage = event => this.handleMessage(JSON.parse(event.data));
      socket.onerror = () => {
        if (!settled) { settled = true; clearTimeout(timer); reject(new Error('Deriv WebSocket connection failed')); }
      };
      socket.onclose = () => {
        this.rejectPending(new Error('Deriv connection closed'));
        this.emit('disconnect');
      };
    });
  }

  handleMessage(message) {
    if (message.req_id && this.pending.has(message.req_id)) {
      const item = this.pending.get(message.req_id);
      this.pending.delete(message.req_id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(message.error.message || message.error.code));
      else item.resolve(message);
    }
    if (message.msg_type) this.emit(message.msg_type, message);
    this.emit('message', message);
  }

  request(payload) {
    if (!this.socket || this.socket.readyState !== 1) return Promise.reject(new Error('Deriv is not connected'));
    const req_id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id);
        reject(new Error(`Deriv request timed out: ${Object.keys(payload)[0]}`));
      }, this.timeoutMs);
      this.pending.set(req_id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ ...payload, req_id }));
    });
  }

  subscribe(payload, handler) {
    const listener = message => {
      const data = message?.[message.msg_type];
      if (data && (payload.ticks ? message.msg_type === 'tick' : payload.proposal_open_contract ? message.msg_type === 'proposal_open_contract' : true)) handler(data, message);
    };
    const key = payload.ticks ? 'tick' : 'proposal_open_contract';
    this.on(key, listener);
    return this.request({ ...payload, subscribe: 1 }).then(response => ({
      initial: response,
      unsubscribe: () => { this.off(key, listener); const id = response.subscription?.id; if (id) this.request({ forget: id }).catch(() => {}); }
    }));
  }

  on(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(fn);
  }
  off(name, fn) { this.listeners.get(name)?.delete(fn); }
  emit(name, value) { for (const fn of this.listeners.get(name) || []) fn(value); }

  rejectPending(error) {
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(error); }
    this.pending.clear();
  }

  disconnect() {
    this.rejectPending(new Error('Disconnected by user'));
    if (this.socket) this.socket.close();
    this.socket = null; this.authorized = null;
  }
}
