// Giữ phòng Online sống. tools/build.py ghép file này vào sau PeerJS, nên áp dụng cho mọi index.html.
(() => {
  'use strict';
  const Base = window.Peer;
  if (!Base) return;
  const ICE = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    // Máy chủ trung chuyển mặc định của PeerJS, cho mạng 4G không nối trực tiếp được
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }
  ];

  window.Peer = class extends Base {
    constructor(id, opts = {}) {
      super(id, { ...opts, config: { ...opts.config, iceServers: ICE } });
      let tries = 0, timer = null, hiddenAt = 0, lock = null;

      // iPhone ngắt kết nối khi chuyển sang ứng dụng khác: nối lại với đúng mã phòng cũ
      const revive = () => {
        clearTimeout(timer);
        if (this.destroyed || !this.disconnected || !this.wasOpen) return;
        try { this.reconnect(); } catch (_) { later(); }
      };
      const later = () => {
        clearTimeout(timer);
        timer = setTimeout(revive, Math.min(10000, 500 * 2 ** tries++));
      };
      // Giữ màn hình sáng khi đang ở trong phòng
      const keepAwake = async () => {
        try {
          if (!this.destroyed && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen');
          if (this.destroyed) lock?.release();
        } catch (_) { /* máy không hỗ trợ hoặc đang tiết kiệm pin */ }
      };
      const onVisible = () => {
        if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; }
        keepAwake();
        tries = 0;
        // Vắng lâu thì kết nối cũ có thể đã chết mà trình duyệt chưa biết, nên làm mới hẳn
        if (hiddenAt && Date.now() - hiddenAt > 5000 && this.open && !this.destroyed) this.disconnect();
        hiddenAt = 0;
        revive();
      };
      const onOnline = () => { tries = 0; revive(); };

      this.on('disconnected', later);
      this.on('close', () => {
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('online', onOnline);
        lock?.release().catch(() => {});
      });
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
      this.resetTries = () => { tries = 0; };
      keepAwake();
    }

    // Game chỉ được nghe 'open' một lần, nếu không mỗi lần nối lại sẽ xử lý trùng nước đi
    emit(event, ...args) {
      if (event === 'open') {
        this.resetTries?.();
        if (this.wasOpen) return false;
        this.wasOpen = true;
      }
      return super.emit(event, ...args);
    }
  };
})();
