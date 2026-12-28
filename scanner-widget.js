// Floating Digit Scanner button. Display only: it never touches the bot or places trades.
(() => {
    const style = document.createElement('style');
    style.textContent = `
.ds-fab{position:fixed;right:16px;bottom:calc(150px + env(safe-area-inset-bottom,0px));width:58px;height:58px;border:0;border-radius:50%;
 background:linear-gradient(135deg,#4f46e5,#06b6d4);box-shadow:0 6px 20px rgba(79,70,229,.45);z-index:10000;cursor:pointer;display:grid;place-items:center}
.ds-back{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:10001;display:flex;align-items:center;justify-content:center;padding:16px}
.ds-panel{position:relative;width:100%;max-width:440px;height:85%;background:#fff;border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
.ds-close{align-self:flex-end;margin:6px 8px;width:36px;height:36px;border:0;border-radius:50%;background:#eef0f3;color:#14171c;font-size:22px;cursor:pointer}
.ds-panel iframe{flex:1;width:100%;border:0}`;
    document.head.appendChild(style);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ds-fab';
    button.setAttribute('aria-label', 'Open Digit Scanner');
    button.innerHTML =
        '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/></svg>';
    let back = null;

    // Removing the frame also closes the scanner's connection, so it cannot slow the bot while hidden.
    const close = () => {
        back?.remove();
        back = null;
        button.hidden = false;
    };
    button.onclick = () => {
        back = document.createElement('div');
        back.className = 'ds-back';
        back.innerHTML = `<div class="ds-panel" role="dialog" aria-label="Digit Scanner">
<button type="button" class="ds-close" aria-label="Close">&times;</button>
<iframe src="/digit_scanner_circles.html" title="Digit Scanner"></iframe></div>`;
        back.onclick = event => {
            if (event.target === back || event.target.closest('.ds-close')) close();
        };
        document.body.appendChild(back);
    };
    document.addEventListener('keydown', event => event.key === 'Escape' && close());
    document.body.appendChild(button);

    // Small "digits" circle: live digits of the market loaded in the bot. Connects only while open.
    style.textContent += `
.dg-fab{position:fixed;right:23px;bottom:calc(218px + env(safe-area-inset-bottom,0px));width:44px;height:44px;border:0;border-radius:50%;
 background:linear-gradient(135deg,#4f46e5,#06b6d4);color:#fff;font:700 15px sans-serif;z-index:10000;cursor:pointer}
.dg-box{position:fixed;right:76px;bottom:calc(150px + env(safe-area-inset-bottom,0px));width:236px;padding:10px;border-radius:14px;
 background:#fff;color:#14171c;box-shadow:0 6px 24px rgba(0,0,0,.3);z-index:10000;font:12px sans-serif}
.dg-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:8px}
.dg-grid div{aspect-ratio:1;border-radius:50%;background:#eef0f3;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:10px}
.dg-grid b{font-size:15px}.dg-grid .now{background:#4f46e5;color:#fff}`;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'dg-fab';
    toggle.textContent = '0-9';
    toggle.setAttribute('aria-label', 'Show market digits');
    let box = null, socket = null, timer = null, symbol = '', digits = [];

    const botSymbol = () =>
        window.Blockly?.derivWorkspace
            ?.getAllBlocks()
            .find(block => block.type === 'trade_definition_market')
            ?.getFieldValue('SYMBOL_LIST') || '';

    const render = note => {
        if (!box) return;
        const last = digits[digits.length - 1];
        const cells = Array.from({ length: 10 }, (_, d) => {
            const share = digits.length ? (digits.filter(x => x === d).length * 100) / digits.length : 0;
            return `<div class="${d === last ? 'now' : ''}"><b>${d}</b>${share.toFixed(1)}%</div>`;
        }).join('');
        box.querySelector('.dg-title').textContent = note || `${symbol}: last ${digits.length} ticks`;
        box.querySelector('.dg-grid').innerHTML = cells;
    };

    const disconnect = () => {
        if (socket) socket.onmessage = socket.onerror = socket.onclose = null;
        socket?.close();
        socket = null;
    };

    const connect = () => {
        const next = botSymbol();
        if (next === symbol && socket) return;
        disconnect();
        symbol = next;
        digits = [];
        if (!symbol) return render('Load a bot in Bot Builder first');
        render(`${symbol}: connecting…`);
        socket = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
        socket.onopen = () =>
            socket.send(JSON.stringify({ ticks_history: symbol, end: 'latest', count: 1000, style: 'ticks', subscribe: 1 }));
        socket.onmessage = event => {
            const message = JSON.parse(event.data);
            const pip = message.pip_size ?? message.tick?.pip_size ?? 2;
            const digit = price => Number(Number(price).toFixed(pip).slice(-1));
            if (message.error) return render(message.error.message);
            if (message.history) digits = message.history.prices.map(digit);
            else if (message.tick) digits = [...digits, digit(message.tick.quote)].slice(-1000);
            render();
        };
        socket.onclose = () => {
            socket = null; // the timer reconnects
            render(`${symbol}: connection lost, retrying…`);
        };
    };

    toggle.onclick = () => {
        if (box) {
            clearInterval(timer);
            disconnect();
            box.remove();
            box = null;
            return;
        }
        box = document.createElement('div');
        box.className = 'dg-box';
        box.innerHTML = '<div class="dg-title"></div><div class="dg-grid"></div>';
        document.body.appendChild(box);
        connect();
        timer = setInterval(connect, 2000); // follows a market change in the bot
    };
    document.body.appendChild(toggle);

    // Both floating scanner circles can be moved by touch or mouse.
    // Their positions persist on this device across page reloads.
    function makeDraggable(el, key) {
        const saved = localStorage.getItem(key);
        if (saved) {
            try {
                const p = JSON.parse(saved);
                if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
                    el.style.left = p.x + 'px';
                    el.style.top = p.y + 'px';
                    el.style.right = 'auto';
                    el.style.bottom = 'auto';
                }
            } catch (_) {}
        }
        let startX=0,startY=0,origX=0,origY=0,moved=false,dragging=false;
        el.style.touchAction='none';
        el.addEventListener('pointerdown', e => {
            if (e.button !== undefined && e.button !== 0) return;
            const r=el.getBoundingClientRect();
            startX=e.clientX; startY=e.clientY; origX=r.left; origY=r.top;
            moved=false; dragging=true;
            el.setPointerCapture(e.pointerId);
        });
        el.addEventListener('pointermove', e => {
            if(!dragging)return;
            const dx=e.clientX-startX,dy=e.clientY-startY;
            if(Math.abs(dx)+Math.abs(dy)>5)moved=true;
            if(!moved)return;
            const x=Math.max(0,Math.min(window.innerWidth-el.offsetWidth,origX+dx));
            const y=Math.max(0,Math.min(window.innerHeight-el.offsetHeight,origY+dy));
            el.style.left=x+'px';el.style.top=y+'px';el.style.right='auto';el.style.bottom='auto';
        });
        const finish = () => {
            if(!dragging)return;
            dragging=false;
            if(moved){
                const r=el.getBoundingClientRect();
                localStorage.setItem(key,JSON.stringify({x:r.left,y:r.top}));
                el.dataset.dragged='1';
                setTimeout(()=>delete el.dataset.dragged,250);
            }
        };
        el.addEventListener('pointerup',finish);
        el.addEventListener('pointercancel',finish);
        el.addEventListener('click',e=>{if(el.dataset.dragged==='1'){e.preventDefault();e.stopImmediatePropagation();}},true);
    }
    makeDraggable(button,'digitScannerFabPosition');
    makeDraggable(toggle,'marketDigitsFabPosition');

    // Drag either circle anywhere; a tap still opens it. The spot is remembered.
    style.textContent += '.ds-fab,.dg-fab{padding:0;min-width:0;display:grid;place-items:center;touch-action:none;user-select:none}';
    const movable = (element, key) => {
        const clamp = (value, max) => Math.min(Math.max(0, value), Math.max(0, max));
        const screen = () => window.visualViewport || { width: innerWidth, height: innerHeight };
        const place = (x, y) => {
            element.style.left = `${clamp(x, screen().width - element.offsetWidth)}px`;
            element.style.top = `${clamp(y, screen().height - element.offsetHeight)}px`;
            element.style.right = element.style.bottom = 'auto';
        };
        let start = null, moved = false;
        element.addEventListener('pointerdown', event => {
            const r = element.getBoundingClientRect();
            start = { x: event.clientX, y: event.clientY, left: r.left, top: r.top };
            moved = false;
            element.setPointerCapture(event.pointerId);
        });
        element.addEventListener('pointermove', event => {
            if (!start) return;
            const dx = event.clientX - start.x, dy = event.clientY - start.y;
            if (!moved && Math.hypot(dx, dy) < 8) return;
            moved = true;
            place(start.left + dx, start.top + dy);
        });
        const stop = () => {
            if (start && moved) {
                try { localStorage.setItem(key, JSON.stringify([element.offsetLeft, element.offsetTop])); } catch {}
            }
            start = null;
        };
        element.addEventListener('pointerup', stop);
        element.addEventListener('pointercancel', stop);
        // A drag must not count as a tap.
        element.addEventListener('click', event => { if (moved) { event.stopImmediatePropagation(); moved = false; } }, true);
        const open = element.onclick;
        element.onclick = null;
        element.addEventListener('click', open);
        // Keep it on the visible screen, including phones with a wider page layout.
        const restore = () => {
            if (element.hidden) return;
            let saved;
            try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
            const r = element.getBoundingClientRect();
            place(...(saved || [r.left, r.top]));
        };
        window.addEventListener('resize', restore);
        window.visualViewport?.addEventListener('resize', restore);
        restore();
    };
    movable(button, 'ds_fab_position');
    movable(toggle, 'dg_fab_position');
})();
