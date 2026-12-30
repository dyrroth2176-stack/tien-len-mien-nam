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

  const DIRECT_WAIT = 5000;   // chờ nối thẳng bao lâu trước khi đi vòng
  const PING_EVERY = 8000;
  const DEAD_AFTER = 60000;   // im lặng quá lâu thì coi như đã rời phòng

  // Dịch vụ chuyển tin MQTT công cộng. Gửi qua tất cả để một nơi hỏng vẫn chơi được.
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://mqtt.eclipseprojects.io:443/mqtt'];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const str = (t) => { const b = enc.encode(t); return [b.length >> 8, b.length & 255, ...b]; };

  // MQTT 3.1.1 tối giản: một hộp thư, QoS 0
  class Broker {
    constructor(url, topic, onPayload, onReady) {
      Object.assign(this, { url, topic, onPayload, onReady, tries: 0, ready: false, dead: false });
      this.start();
    }
    packet(type, body) {
      const head = [type];
      let n = body.length;
      do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; head.push(b); } while (n);
      const out = new Uint8Array(head.length + body.length);
      out.set(head); out.set(body, head.length);
      if (this.ws?.readyState === 1) this.ws.send(out);
    }
    start() {
      clearTimeout(this.retry);
      if (this.dead) return;
      let ws, buf = new Uint8Array(0);
      const gone = () => {
        if (this.ws !== ws) return;
        this.ws = null; this.ready = false;
        clearInterval(this.beat);
        if (!this.dead) this.retry = setTimeout(() => this.start(), Math.min(15000, 1000 * 2 ** this.tries++));
      };
      try { ws = new WebSocket(this.url, 'mqtt'); } catch (_) { return; }
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => this.packet(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str('bn' + Math.random().toString(36).slice(2, 14))]);
      ws.onclose = gone;
      ws.onmessage = (e) => {
        const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
        all.set(buf); all.set(add, buf.length); buf = all;
        for (;;) {
          let len = 0, i = 1, mul = 1, b;
          do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
          if (buf.length < i + len) return;
          const type = buf[0] >> 4, body = buf.slice(i, i + len);
          buf = buf.slice(i + len);
          if (type === 2) this.packet(0x82, [0, 1, ...str(this.topic), 0]);
          else if (type === 9) {
            this.tries = 0; this.ready = true;
            clearInterval(this.beat);
            this.beat = setInterval(() => this.packet(0xc0, []), 25000);
            this.onReady();
          } else if (type === 3) this.onPayload(body.slice(2 + (body[0] << 8 | body[1])));
        }
      };
    }
    send(topic, bytes) { if (this.ready) this.packet(0x30, Uint8Array.from([...str(topic), ...bytes])); }
    refresh() { this.tries = 0; const old = this.ws; this.ws = null; this.ready = false; clearInterval(this.beat); try { old?.close(); } catch (_) {} this.start(); }
    stop() { this.dead = true; clearTimeout(this.retry); clearInterval(this.beat); try { this.ws?.close(); } catch (_) {} }
  }

  // Hộp thư mã hoá: chỉ người có mã phòng mới đọc và gửi được
  class Mailbox {
    constructor(id, onMail, onReady) {
      this.id = id;
      this.seq = Date.now();
      this.last = new Map();
      this.queue = [];
      this.out = this.setup(id, onMail, onReady).catch(() => {});
      this.in = Promise.resolve();
    }
    topicOf(id) { return crypto.subtle.digest('SHA-256', enc.encode('bang-nho:' + id)).then((h) => 'bangnho/' + [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')); }
    async setup(id, onMail, onReady) {
      const room = (id.match(/\d{4,6}/) || [id])[0];
      const base = await crypto.subtle.importKey('raw', enc.encode(room), 'PBKDF2', false, ['deriveKey']);
      this.key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('bang-nho-room'), iterations: 150000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const topic = await this.topicOf(id);
      if (this.stopped) return;
      const onPayload = (bytes) => {
        this.in = this.in.then(async () => {
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12));
          const m = JSON.parse(dec.decode(plain));
          if (m.to !== id || m.seq <= (this.last.get(m.src) || 0)) return; // đã nhận qua dịch vụ kia
          this.last.set(m.src, m.seq);
          onMail(m);
        }).catch(() => {});
      };
      this.brokers = BROKERS.map((url) => new Broker(url, topic, onPayload, onReady));
    }
    send(to, k, d) {
      const text = JSON.stringify({ src: this.id, to, k, d, seq: ++this.seq });
      this.out = this.out.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(text)));
        const topic = await this.topicOf(to);
        for (const b of this.brokers || []) b.send(topic, [...iv, ...body]);
      }).catch(() => {});
    }
    refresh() { this.brokers?.forEach((b) => b.refresh()); }
    stop() { this.stopped = true; this.out.finally(() => setTimeout(() => this.brokers?.forEach((b) => b.stop()), 300)); }
  }

  // Kết nối đi vòng qua hộp thư, dùng khi mạng không cho hai máy nối thẳng.
  // Có cùng các hàm on / send / close / open như kết nối của PeerJS.
  class Link {
    constructor(peer, remote) {
      this.peer = remote;
      this.open = false;
      this.owner = peer;
      this.direct = null;
      this.relay = false;
      this.done = false;
      this.handlers = {};
    }
    on(event, fn) { (this.handlers[event] ||= []).push(fn); return this; }
    fire(event, ...args) { for (const fn of [...(this.handlers[event] || [])]) fn(...args); }
    post(k, d) { this.owner.postRelay(this.peer, k, d); }
    startRelay() {
      this.relay = true;
      this.open = true;
      this.seen = Date.now();
      this.timer = setInterval(() => {
        // Vừa mở lại game sau khi tạm dừng thì cho bên kia thời gian trả lời
        const now = Date.now();
        if (now - (this.tick || now) > PING_EVERY * 2) this.seen = now;
        this.tick = now;
        if (now - this.seen > DEAD_AFTER) this.finish();
        else this.post('ping');
      }, PING_EVERY);
    }
    send(data) {
      if (this.relay) {
        if (data && data.type === 'STATE') this.lastState = data; // để gửi bù khi mạng chập chờn
        this.post('data', data);
      }
      else if (this.direct) this.direct.send(data);
    }
    finish() {
      if (this.done) return;
      this.done = true;
      this.open = false;
      clearInterval(this.timer);
      clearInterval(this.knock);
      clearTimeout(this.wait);
      this.owner.links.delete(this.peer);
      this.fire('close');
    }
    close() {
      if (this.done) return;
      if (this.relay || this.knock) this.post('bye');
      this.direct?.close();
      this.finish();
    }
  }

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
        if (hiddenAt && Date.now() - hiddenAt > 5000 && !this.destroyed) {
          if (this.open) this.disconnect();
          this.mail?.refresh();
        }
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

    get links() { return (this._links ||= new Map()); }

    openMail() {
      if (this.mail || !window.crypto?.subtle) return;
      this.mail = new Mailbox(this.id, (m) => this.onMail(m), () => {
        for (const link of this.links.values()) {
          if (link.knock && !link.open) link.post('hello');
          else if (link.relay) { link.post('sync'); if (link.lastState) link.post('data', link.lastState); }
        }
      });
    }

    postRelay(dst, k, d) { if (!this.destroyed) this.mail?.send(dst, k, d); }

    connect(dst, options) {
      const link = new Link(this, dst);
      this.links.set(dst, link);
      this.openMail();
      const goRelay = () => {
        if (link.open || link.done || link.knock) return;
        clearTimeout(link.wait);
        this.postRelay(dst, 'hello');
        link.knock = setInterval(() => this.postRelay(dst, 'hello'), 2500);
      };
      link.wait = setTimeout(goRelay, DIRECT_WAIT);
      const direct = super.connect(dst, options);
      if (!direct) { goRelay(); return link; }
      direct.on('open', () => {
        if (link.open || link.done) { direct.close(); return; }
        clearTimeout(link.wait);
        clearInterval(link.knock);
        link.direct = direct;
        link.open = true;
        link.fire('open');
      });
      direct.on('data', (data) => { if (link.direct === direct) link.fire('data', data); });
      direct.on('close', () => { if (link.direct === direct) link.finish(); else goRelay(); });
      direct.on('error', () => { if (link.direct !== direct) goRelay(); });
      return link;
    }

    onMail({ src, k, d }) {
      if (this.destroyed) return;
      let link = this.links.get(src);
      if (k === 'hello') {
        if (!link) {
          link = new Link(this, src);
          this.links.set(src, link);
          link.startRelay();
          this.emit('connection', link);
        }
        this.postRelay(src, 'welcome');
        return;
      }
      if (!link) return;
      link.seen = Date.now();
      if (k === 'welcome' && !link.open && !link.done) {
        clearInterval(link.knock);
        link.startRelay();
        link.fire('open');
      } else if (k === 'data' && link.relay) link.fire('data', d);
      else if (k === 'sync' && link.lastState) link.post('data', link.lastState);
      else if (k === 'bye') link.finish();
    }

    destroy() {
      for (const link of [...this.links.values()]) link.close();
      this.mail?.stop();
      super.destroy();
    }

    // Game chỉ được nghe 'open' một lần, nếu không mỗi lần nối lại sẽ xử lý trùng nước đi
    emit(event, ...args) {
      if (event === 'open') {
        this.resetTries?.();
        if (this.wasOpen) return false;
        this.wasOpen = true;
        this.openMail();
      }
      return super.emit(event, ...args);
    }
  };
})();
