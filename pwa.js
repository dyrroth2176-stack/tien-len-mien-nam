// Phần "ứng dụng di động": cài đặt, chạy ngoại tuyến, báo bản mới. Không phụ thuộc nội dung index.html.
(() => {
  'use strict';
  const style = document.createElement('style');
  style.textContent = `
    .pwa-box { position: fixed; left: 50%; bottom: calc(16px + env(safe-area-inset-bottom)); transform: translateX(-50%);
      z-index: 9999; width: max-content; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 12px 14px;
      display: flex; align-items: center; gap: 10px; border-radius: 14px; border: 1px solid #d4af62; background: #102119;
      color: #f4efe6; font: 14px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 12px 32px rgba(0,0,0,.5); }
    .pwa-box button { flex-shrink: 0; border: 0; border-radius: 9px; padding: 9px 13px; font: inherit; font-weight: 700;
      background: #d4af62; color: #1c1206; cursor: pointer; }
    .pwa-box button.later { background: transparent; color: #a6b8ae; padding: 9px 4px; }`;
  document.head.appendChild(style);

  function box(text, buttons) {
    const el = document.createElement('div');
    el.className = 'pwa-box';
    el.setAttribute('role', 'status');
    const span = document.createElement('span');
    span.textContent = text;
    el.appendChild(span);
    for (const [label, fn, cls] of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      if (cls) b.className = cls;
      b.addEventListener('click', () => { el.remove(); fn(); });
      el.appendChild(b);
    }
    document.body.appendChild(el);
    return el;
  }

  // ---- Xếp bài vừa bề ngang màn hình ----
  const hand = document.getElementById('myHand');
  function fitHand() {
    const n = hand.children.length;
    if (n < 2) return;
    const rail = hand.parentElement;
    const cs = getComputedStyle(rail);
    const avail = rail.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 8;
    const w = hand.children[0].offsetWidth;
    // Giãn bài hết mức có thể để nhìn rõ, nhưng không tràn màn hình
    const fit = Math.min(-Math.round(w * 0.12), Math.floor((avail - w) / (n - 1) - w));
    if (w) hand.style.setProperty('--hand-overlap', fit + 'px');
  }
  if (hand) new MutationObserver(fitHand).observe(hand, { childList: true });

  const pile = document.getElementById('playedPile');
  function fitPile() {
    const els = [...pile.children];
    if (els.length < 5 || !els[0].offsetWidth) return;
    const w = els[0].offsetWidth;
    const step = Math.floor((pile.parentElement.clientWidth - 32 - w) / (els.length - 1));
    const gap = parseFloat(getComputedStyle(els[1]).marginLeft);
    els.slice(1).forEach((el) => { el.style.marginLeft = Math.min(gap, step - w) + 'px'; });
  }
  if (pile) new MutationObserver(fitPile).observe(pile, { childList: true });

  // ---- Nhắc xoay ngang khi vào bàn ----
  const game = document.getElementById('gameView');
  if (game) {
    const rotate = document.createElement('div');
    rotate.className = 'pwa-rotate';
    rotate.innerHTML = '<div class="pic">📱</div><div>Xoay ngang điện thoại để chơi</div>' +
      '<small>Nếu màn hình không xoay, hãy tắt khoá xoay trong cài đặt nhanh của máy.</small>' +
      '<button class="go">Xoay ngang</button><button class="later">Vẫn chơi dọc</button>';
    document.body.appendChild(rotate);
    const go = rotate.querySelector('.go');
    // iPhone không cho trang web tự xoay màn hình
    if (!document.documentElement.requestFullscreen || !screen.orientation?.lock) go.style.display = 'none';
    go.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        await screen.orientation.lock('landscape');
      } catch (_) { go.style.display = 'none'; }
    });
    let keepPortrait = false;
    const sync = () => rotate.classList.toggle('on', !keepPortrait && game.classList.contains('active'));
    rotate.querySelector('.later').addEventListener('click', () => { keepPortrait = true; sync(); });
    new MutationObserver(sync).observe(game, { attributes: true, attributeFilter: ['class'] });
    sync();
  }

  // ---- Nút cài đặt ----
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let prompt = null;
  let btn = null;

  function showInstall() {
    if (btn || standalone) return;
    btn = document.createElement('button');
    btn.id = 'btnInstall';
    btn.title = 'Cài ứng dụng vào màn hình chính';
    btn.setAttribute('aria-label', btn.title);
    btn.textContent = '📲';
    const bar = document.querySelector('.top-actions');
    if (bar) {
      btn.className = document.querySelector('.pill-btn') ? 'pill-btn' : 'icon-btn';
      bar.prepend(btn);
    } else {
      btn.style.cssText = 'position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:9998;' +
        'width:44px;height:44px;border-radius:50%;border:1px solid #d4af62;background:#102119;font-size:20px';
      document.body.appendChild(btn);
    }
    btn.addEventListener('click', () => {
      if (prompt) {
        prompt.prompt();
        prompt = null;
        hideInstall();
      } else {
        box('Mở trang bằng Safari, bấm Chia sẻ, chọn "Thêm vào MH chính" rồi bấm Thêm.', [['Đã hiểu', () => {}]]);
      }
    });
  }
  function hideInstall() { if (btn) { btn.remove(); btn = null; } }

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; showInstall(); });
  window.addEventListener('appinstalled', hideInstall);
  if (iOS) showInstall();

  // ---- Chạy ngoại tuyến và báo bản mới ----
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});

  const VERSION = document.querySelector('meta[name="app-version"]')?.content;
  let asked = false;
  async function checkUpdate() {
    if (!VERSION || asked || document.visibilityState !== 'visible') return;
    try {
      const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const latest = (await res.json()).version;
      if (!latest || latest === VERSION || asked) return;
      asked = true;
      // Hỏi chứ không tự tải lại, để không làm hỏng ván đang chơi.
      box('Đã có bản mới của trò chơi. Cập nhật sẽ thoát ván đang chơi.', [
        ['Để sau', () => {}, 'later'],
        ['Cập nhật', () => location.reload()]
      ]);
    } catch (_) { /* không có mạng */ }
  }
  checkUpdate();
  document.addEventListener('visibilitychange', checkUpdate);
  setInterval(checkUpdate, 5 * 60 * 1000);
})();
