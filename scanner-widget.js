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
})();
