// engine.js — the shared Web Audio context, master / radio / sfx buses, and small synthesis helpers
// used by the radio, the world cues and the vehicle sounds. Everything is procedural (no
// audio files). Browsers only allow audio after a user gesture, so the context is created and resumed on
// the first key press, click or tap; it pauses when the tab is hidden.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.paused = false;
    this.listeners = [];
    // player volumes (0…1), pushed by the settings menu; kept before the context exists too
    this.volumes = { master: 1, radio: 1, sfx: 1 };
  }

  /** Call once: unlock on the first gesture (and again whenever the context gets suspended). */
  armUnlock() {
    const unlock = () => this.start();
    for (const ev of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend().catch(() => {});
      else if (!this.paused) this.ctx.resume().catch(() => {}); // (a menu pause keeps it suspended)
    });
  }

  /** Silence everything while the game is paused (menu up, app backgrounded): the timers see a frozen clock. */
  suspend() {
    this.paused = true;
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.suspend().catch(() => {}); // (also cancels a pending resume)
  }

  /** Pick the sound back up (never while the tab is hidden). */
  resume() {
    this.paused = false;
    if (this.ctx?.state === 'suspended' && !document.hidden) {
      this.ctx.resume().then(() => {
        if (this.paused) this.ctx.suspend().catch(() => {}); // a pause that lands mid-resume wins
      }).catch(() => {});
    }
  }

  start() {
    if (this.ctx) { if (!this.paused && this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    const comp = ctx.createDynamicsCompressor(); // glue + a safety net against clipping
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.radio = this.bus(0.5); // the car radio stations
    this.sfx = this.bus(0.6); // vehicles, sirens, impacts, and the world's street music + crowd cues
    this.applyVolumes();
    // two seconds of white noise, shared by every noisy sound
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.distCurves = new Map();
    this.ready = true;
    for (const fn of this.listeners) fn(this);
  }

  /** Run fn(engine) once the context exists (immediately if it already does). */
  onReady(fn) {
    if (this.ready) fn(this);
    else this.listeners.push(fn);
  }

  /** Player volume levels (0…1): master gain, radio and sfx. Applied live and on the next start. */
  setVolumes({ master, radio, sfx } = {}) {
    const clamp = (v, old) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : old;
    };
    this.volumes = {
      master: clamp(master, this.volumes.master),
      radio: clamp(radio, this.volumes.radio),
      sfx: clamp(sfx, this.volumes.sfx),
    };
    this.applyVolumes();
  }

  /** Scale the buses by the stored volumes (bases: master 1, radio 0.5, sfx 0.6). */
  applyVolumes() {
    if (!this.master) return; // (the context is not built yet; start() calls this once its buses exist)
    const v = this.volumes, now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, now, 0.02);
    this.radio.gain.setTargetAtTime(0.5 * v.radio, now, 0.02);
    this.sfx.gain.setTargetAtTime(0.6 * v.sfx, now, 0.02);
  }

  bus(level) {
    const g = this.ctx.createGain();
    g.gain.value = level;
    g.connect(this.master);
    return g;
  }

  get now() { return this.ctx.currentTime; }

  noise(loop = true) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = loop;
    if (loop) s.loopStart = Math.random();
    return s;
  }

  /** Soft-clip curve for fuzz / speaker grit (cached by amount). */
  curve(amount) {
    let c = this.distCurves.get(amount);
    if (c) return c;
    c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; c[i] = Math.tanh(x * amount) / Math.tanh(amount); }
    this.distCurves.set(amount, c);
    return c;
  }

  // --- one-shot voices, scheduled at audio time t into node `out` ------------------------------------
  /** A plain oscillator note with an attack / release envelope. */
  tone(out, t, freq, dur, { type = 'sine', gain = 0.2, attack = 0.005, release = 0.08, detune = 0, glideTo = null } = {}) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    o.detune.value = detune;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + release + 0.02);
    return o;
  }

  /** Electric piano: a sine carrier, FM'd by a decaying sine (that bell-like tine), soft tremolo. */
  ep(out, t, freq, dur, gain = 0.07) {
    const ctx = this.ctx, c = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    c.frequency.value = freq;
    m.frequency.value = freq * 1.0;
    mg.gain.setValueAtTime(freq * 1.6, t);
    mg.gain.exponentialRampToValueAtTime(freq * 0.08, t + 0.35);
    m.connect(mg).connect(c.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(gain * 0.35, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
    c.connect(g).connect(out);
    for (const o of [c, m]) { o.start(t); o.stop(t + dur + 0.3); }
  }

  /** Kick drum: a sine sweeping down with a click. */
  kick(out, t, { gain = 0.6, from = 140, to = 45, decay = 0.28 } = {}) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay * 0.6);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.02);
  }

  /** Band-limited noise burst (snares, hats, claps, brushes, crackle). */
  hit(out, t, { gain = 0.2, decay = 0.1, type = 'bandpass', freq = 2000, q = 1, attack = 0.001 } = {}) {
    const ctx = this.ctx, s = this.noise(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
    g.gain.value = 0; // (silent until its envelope starts: a fresh gain is 1, and would let a sample through)
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 1.5);
    s.stop(t + decay + 0.02);
  }

  snare(out, t, gain = 0.25, brush = false) {
    this.hit(out, t, { gain, decay: brush ? 0.16 : 0.13, freq: brush ? 2600 : 1800, q: brush ? 0.6 : 0.8 });
    if (!brush) this.tone(out, t, 190, 0.05, { type: 'triangle', gain: gain * 0.6, release: 0.05 });
  }

  hat(out, t, gain = 0.08, open = false) {
    this.hit(out, t, { gain, decay: open ? 0.22 : 0.045, type: 'highpass', freq: 7200, q: 0.7 });
  }

  /** A filtered-saw note: acid bass, brass, synth stabs, distorted guitar (options pick the flavour). */
  saw(out, t, freq, dur, { gain = 0.12, cutoff = 1200, peak = 2400, q = 1, decay = 0.2, type = 'sawtooth', detune = 0, voices = 1, drive = 0, glideFrom = null, vibrato = 0 } = {}) {
    const ctx = this.ctx, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.linearRampToValueAtTime(peak, t + 0.012);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff), t + 0.012 + decay);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.setValueAtTime(gain, t + Math.max(0.01, dur - 0.04));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
    let head = f;
    if (drive) { const ws = ctx.createWaveShaper(); ws.curve = this.curve(drive); ws.oversample = '2x'; ws.connect(f); head = ws; }
    f.connect(g).connect(out);
    let lfo = null;
    if (vibrato) { lfo = ctx.createOscillator(); const lg = ctx.createGain(); lfo.frequency.value = 5.5; lg.gain.value = vibrato; lfo.connect(lg); lfo.start(t); lfo.stop(t + dur + 0.1); lfo._g = lg; }
    for (let v = 0; v < voices; v++) {
      const o = ctx.createOscillator();
      o.type = type;
      if (glideFrom) { o.frequency.setValueAtTime(glideFrom, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.06); } else o.frequency.setValueAtTime(freq, t);
      o.detune.value = detune * (voices > 1 ? (v / (voices - 1)) * 2 - 1 : 0);
      if (lfo) lfo._g.connect(o.detune);
      o.connect(head);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
  }
}

/** MIDI note number → Hz. */
export const hz = (n) => 440 * 2 ** ((n - 69) / 12);
