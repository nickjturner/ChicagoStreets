// cell-phone.js — Story Mode cell phone overlay with two modes:
//   • full   — a tall, fixed-height light-mode phone screen with the chat thread, sender header, avatars
//              and GPS minimap card; driving is held by the mission until the bottom button is pressed.
//   • banner — a compact top banner with the sender avatar and message; it slides in and auto-dismisses
//              without blocking driving or pointer input.
// The component keeps the chat thread so later messages show in the same conversation.
import { chicagoTimeLabel } from '../time-of-day.js';
import { openPhone } from './open-phone.js';

const SIGNAL_ICON = `<svg viewBox="0 0 26 18" aria-hidden="true"><g fill="currentColor"><rect x="1" y="12" width="4" height="5" rx="1"/><rect x="7.5" y="9" width="4" height="8" rx="1"/><rect x="14" y="5" width="4" height="12" rx="1"/><rect x="20.5" y="1" width="4" height="16" rx="1"/></g></svg>`;
const BATTERY_ICON = `<svg viewBox="0 0 32 16" aria-hidden="true"><rect x="1" y="1" width="26" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="4" y="4" width="17" height="8" rx="1" fill="currentColor"/><rect x="28.5" y="5" width="2.5" height="6" rx="1" fill="currentColor"/></svg>`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class CellPhone {
  constructor() {
    if (typeof document === 'undefined') throw new Error('CellPhone needs a DOM');
    this.messages = [];
    this.threads = new Map([['default', this.messages]]); // optional named threads
    this.threadHeads = new Map(); // thread key -> fixed contact shown in the header
    this.activeThread = 'default';
    this.fullOpen = false;
    this._onContinue = null;
    this._bannerT = null;
    this._bannerQ = [];
    this._revealT = null; // full-screen thread: staggered reveal of a multi-bubble block

    const root = (this.root = document.createElement('div'));
    root.className = 'cell-phone-root';
    root.innerHTML = `
      <div class="cp-full" role="dialog" aria-modal="true" aria-label="Cell phone messages">
        <div class="cp-device">
          <div class="cp-status">
            <span class="cp-time"></span>
            <span class="cp-status-icons">
              <span class="cp-signal" aria-hidden="true">${SIGNAL_ICON}</span>
              <span class="cp-battery" aria-hidden="true">${BATTERY_ICON}</span>
            </span>
          </div>
          <div class="cp-head">
            <div class="cp-head-avatar"></div>
            <div class="cp-head-name"></div>
          </div>
          <div class="cp-thread" aria-live="polite"></div>
          <button class="cp-btn" type="button"></button>
        </div>
      </div>
      <div class="cp-banner" role="status" aria-live="polite">
        <div class="cp-banner-avatar"></div>
        <div class="cp-banner-body">
          <div class="cp-banner-name"></div>
          <div class="cp-banner-text"></div>
        </div>
      </div>`;
    document.body.appendChild(root);

    this.fullEl = root.querySelector('.cp-full');
    this.timeEl = root.querySelector('.cp-time');
    this.head = root.querySelector('.cp-head');
    this.headAvatar = root.querySelector('.cp-head-avatar');
    this.headName = root.querySelector('.cp-head-name');
    this.threadEl = root.querySelector('.cp-thread');
    this.btn = root.querySelector('.cp-btn');
    this.banner = root.querySelector('.cp-banner');
    this.bannerAvatar = root.querySelector('.cp-banner-avatar');
    this.bannerName = root.querySelector('.cp-banner-name');
    this.bannerText = root.querySelector('.cp-banner-text');

    this.btn.addEventListener('click', () => this.continue());
    window.addEventListener('keydown', (e) => this.key(e));
  }

  threadList(key) {
    let list = this.threads.get(key);
    if (!list) { list = []; this.threads.set(key, list); }
    return list;
  }

  /** One message, or a `messages` array for consecutive bubbles. Full mode shows its thread. */
  receive({ sender, message, messages = null, mode = 'banner', ms = 10000, button = 'CONTINUE', card = null, onContinue = null, thread = null, revealMs = 1500, outbound = false }) {
    const who = sender ?? { name: 'Unknown' };
    const entries = Array.isArray(messages)
      ? messages.map((m, i) => (typeof m === 'string'
        ? { sender: who, message: m, card: i === 0 ? card : null, outbound }
        : { sender: m.sender ?? who, message: m.message ?? '', card: m.card ?? (i === 0 ? card : null), outbound: m.outbound ?? outbound }))
      : [{ sender: who, message: message ?? '', card, outbound }];
    const key = thread ?? 'default';
    this.threadList(key).push(...entries);
    // the header is the conversation contact: it stays fixed and never switches to an outbound sender
    if (!this.threadHeads.has(key)) {
      const incoming = entries.find((e) => !e.outbound);
      if (incoming) this.threadHeads.set(key, incoming.sender);
    }
    const last = entries[entries.length - 1];
    if (mode === 'full') {
      this.activeThread = key;
      this.showFull(last, button, onContinue, entries.length, revealMs);
    } else if (entries.length > 1) this.queueBanners(entries, ms);
    else this.showBanner(last, ms);
  }

  showBanner(entry, ms) {
    clearTimeout(this._bannerT);
    this._bannerQ.length = 0;
    if (this.fullOpen) return;
    this.bannerAvatar.replaceChildren(this.avatarEl(entry.sender));
    this.bannerName.textContent = entry.sender.name ?? '';
    this.bannerText.textContent = entry.message;
    this.banner.classList.remove('show');
    void this.banner.offsetWidth; // restart the slide-in animation
    this.banner.classList.add('show');
    const dur = Number.isFinite(ms) ? ms : 10000;
    this._bannerT = setTimeout(() => this.banner.classList.remove('show'), dur);
  }

  /** Show consecutive banner messages one after another (each for `ms`). */
  queueBanners(entries, ms) {
    clearTimeout(this._bannerT);
    this._bannerQ.length = 0;
    if (this.fullOpen) return;
    this._bannerQ = entries.slice();
    const dur = Number.isFinite(ms) ? ms : 10000;
    const next = () => {
      if (this.fullOpen) { this._bannerQ.length = 0; return; }
      const entry = this._bannerQ.shift();
      if (!entry) return;
      this.bannerAvatar.replaceChildren(this.avatarEl(entry.sender));
      this.bannerName.textContent = entry.sender.name ?? '';
      this.bannerText.textContent = entry.message;
      this.banner.classList.remove('show');
      void this.banner.offsetWidth; // restart the slide-in animation
      this.banner.classList.add('show');
      this._bannerT = setTimeout(() => {
        this.banner.classList.remove('show');
        if (this._bannerQ.length) this._bannerT = setTimeout(next, 450);
      }, dur);
    };
    next();
  }

  showFull(entry, button, onContinue, newCount = 1, revealMs = 1500) {
    clearTimeout(this._bannerT);
    clearTimeout(this._revealT);
    this._revealT = null;
    this._bannerQ.length = 0;
    this.banner.classList.remove('show');
    this._onContinue = onContinue;
    this.fullOpen = true;
    openPhone.current = this; // (the game controller's buttons and sticks: gamepad.js)
    this.setClock();
    const head = this.threadHeads.get(this.activeThread) ?? entry.sender;
    this.headAvatar.replaceChildren(this.avatarEl(head));
    this.headName.textContent = head.name ?? '';
    // A block of messages arrives one at a time: the first bubble now, then each next after revealMs
    // (default 1.5 s), with a typing-dots bubble showing while the next message is incoming.
    const list = this.threadList(this.activeThread);
    const pending = Math.max(0, newCount - 1);
    const firstShown = Math.max(0, list.length - pending);
    this.threadEl.replaceChildren(...list.slice(0, firstShown).map((m) => this.messageEl(m)));
    this.btn.textContent = button ?? 'CONTINUE';
    this.btn.disabled = pending > 0;
    this.root.classList.add('cp-full-open');
    this.fullEl.classList.add('show');
    this.threadEl.scrollTop = this.threadEl.scrollHeight;
    const focusBtn = () => { if (this.fullOpen && !this.btn.disabled) this.btn.focus({ preventScroll: true }); };
    if (pending > 0) {
      let i = firstShown;
      const typing = document.createElement('div');
      const typingOut = !!list[i].outbound;
      typing.className = typingOut ? 'cp-msg cp-typing cp-msg-out' : 'cp-msg cp-typing';
      const dots = document.createElement('div');
      dots.className = 'cp-bubble cp-typing-bubble';
      dots.innerHTML = '<span></span><span></span><span></span>';
      // the avatar always comes first: incoming rows put it on the left, outbound rows use
      // flex-direction: row-reverse, which puts that same first avatar on the right
      typing.appendChild(this.avatarEl(list[i].sender));
      typing.appendChild(dots);
      this.threadEl.appendChild(typing);
      this.threadEl.scrollTop = this.threadEl.scrollHeight;
      const next = () => {
        if (!this.fullOpen) { this._revealT = null; return; }
        typing.remove();
        this.threadEl.appendChild(this.messageEl(list[i]));
        i += 1;
        if (i < list.length) this.threadEl.appendChild(typing);
        this.threadEl.scrollTop = this.threadEl.scrollHeight;
        if (i < list.length) this._revealT = setTimeout(next, revealMs);
        else { this._revealT = null; this.btn.disabled = false; focusBtn(); }
      };
      this._revealT = setTimeout(next, revealMs);
    } else {
      setTimeout(focusBtn, 0);
    }
  }

  setClock() {
    // the phone shows the in-game Chicago time, not the player's device clock
    this.timeEl.textContent = chicagoTimeLabel();
  }

  continue() {
    if (!this.fullOpen || this.btn.disabled) return;
    this.fullOpen = false;
    if (openPhone.current === this) openPhone.current = null;
    this.fullEl.classList.remove('show');
    this.root.classList.remove('cp-full-open');
    const cb = this._onContinue;
    this._onContinue = null;
    cb?.();
  }

  /** Scroll the messages by px (+ = down), from the game controller's stick. */
  scroll(px) {
    this._scroll = (this._scroll ?? 0) + px; // (whole pixels only: some browsers round scrollTop)
    const d = Math.trunc(this._scroll);
    this._scroll -= d;
    if (d) this.threadEl.scrollTop += d;
  }

  key(e) {
    if (!this.fullOpen || e.repeat) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      this.continue();
    }
  }

  /** Hide everything and clear the thread for a fresh mission start or stop. */
  reset() {
    clearTimeout(this._bannerT);
    clearTimeout(this._revealT);
    this._bannerT = null;
    this._revealT = null;
    this._bannerQ.length = 0;
    this.btn.disabled = false;
    this.fullOpen = false;
    if (openPhone.current === this) openPhone.current = null;
    this._onContinue = null;
    this.messages.length = 0;
    for (const list of this.threads.values()) list.length = 0;
    this.threadHeads.clear();
    this.activeThread = 'default';
    this.threadEl.replaceChildren();
    this.banner.classList.remove('show');
    this.fullEl.classList.remove('show');
    this.root.classList.remove('cp-full-open');
  }

  avatarEl(sender) {
    const a = document.createElement('div');
    a.className = 'cp-avatar';
    if (sender.avatar) {
      const img = document.createElement('img');
      img.src = sender.avatar;
      img.alt = `${sender.name ?? 'Sender'} portrait`;
      img.draggable = false;
      a.appendChild(img);
    } else {
      a.classList.add('cp-avatar-glyph');
      a.textContent = sender.initials ?? (sender.name ?? '?').slice(0, 1).toUpperCase();
    }
    return a;
  }

  messageEl(entry) {
    const out = !!entry.outbound;
    const row = document.createElement('div');
    row.className = out ? 'cp-msg cp-msg-out' : 'cp-msg';
    const bubble = document.createElement('div');
    bubble.className = out ? 'cp-bubble cp-bubble-out' : 'cp-bubble';
    const name = document.createElement('div');
    name.className = 'cp-sender';
    name.textContent = entry.sender.name ?? '';
    const text = document.createElement('div');
    text.className = 'cp-text';
    text.textContent = entry.message;
    bubble.append(name, text);
    if (entry.card) bubble.appendChild(this.cardEl(entry.card));
    // the avatar goes first in the DOM; .cp-msg-out reverses the row, so the phone owner's own
    // message shows the avatar on the right-hand side
    row.appendChild(this.avatarEl(entry.sender));
    row.appendChild(bubble);
    return row;
  }

  /** Square crop of the real HUD map centred on the pickup location, with a dot on it. */
  cardEl(card) {
    const box = document.createElement('div');
    box.className = 'cp-card';
    const mapWrap = document.createElement('div');
    mapWrap.className = 'cp-gps';
    mapWrap.setAttribute('role', 'img');
    mapWrap.setAttribute('aria-label', card.photoAlt ?? `Map with a dot on ${card.title ?? 'pickup location'}`);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    mapWrap.appendChild(canvas);
    this.drawGpsMap(canvas, card);
    const info = document.createElement('div');
    info.className = 'cp-card-info';
    const address = document.createElement('div');
    address.className = 'cp-card-address';
    address.textContent = card.address ?? '';
    info.appendChild(address);
    box.append(mapWrap, info);
    return box;
  }

  drawGpsMap(canvas, card) {
    const g = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    g.fillStyle = '#3a3460';
    g.fillRect(0, 0, W, H);
    const m = card.map;
    if (card.mapImage) {
      g.imageSmoothingEnabled = true;
      g.drawImage(card.mapImage, 0, 0, W, H);
    } else if (m?.image && m.bounds) {
      const { image, bounds, x, z } = m;
      const sx = image.width / (bounds.maxX - bounds.minX);
      const sy = image.height / (bounds.maxZ - bounds.minZ);
      const cx = (x - bounds.minX) * sx, cz = (z - bounds.minZ) * sy;
      const radius = m.radius ?? 160;
      const sw = radius * 2 * sx, sh = radius * 2 * sy;
      g.imageSmoothingEnabled = true;
      g.drawImage(image, cx - sw / 2, cz - sh / 2, sw, sh, 0, 0, W, H);
    }
    if (card.noPin) return; // Week 2 previews draw their own pickup / destination / route markers onto mapImage
    if (card.highlight === 'zone') { // dispatch alert: a highlighted target zone around the map centre
      const r = W * 0.21;
      g.beginPath();
      g.arc(W / 2, H / 2, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,59,74,0.24)';
      g.fill();
      g.lineWidth = W * 0.012;
      g.strokeStyle = '#ffd84a';
      g.setLineDash([W * 0.04, W * 0.028]);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.arc(W / 2, H / 2, W * 0.034, 0, Math.PI * 2);
      g.fillStyle = '#e2574c';
      g.fill();
      g.lineWidth = W * 0.014;
      g.strokeStyle = '#ffffff';
      g.stroke();
    } else {
      // the pickup dot: a red centre with a white ring and a soft gold halo
      g.beginPath();
      g.arc(W / 2, H / 2, W * 0.095, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,216,74,0.5)';
      g.fill();
      g.beginPath();
      g.arc(W / 2, H / 2, W * 0.045, 0, Math.PI * 2);
      g.fillStyle = '#e2574c';
      g.fill();
      g.lineWidth = W * 0.016;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }
  }
}
