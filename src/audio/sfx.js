// sfx.js — procedural vehicle and world sounds: the engine (engine-voice.js: a combustion engine of its own per
// vehicle, revs from a little automatic gearbox), sirens (wail / yelp / hi-lo, per vehicle), tyre squeal, impact
// thuds, the fire hose's rushing water, and short chimes for mission events. Continuous sounds are persistent
// nodes whose parameters are nudged once a frame; LFOs run on the audio thread, so this costs next to nothing on
// the main thread.
import { hz } from './engine.js';
import { EngineVoice } from './engine-voice.js';

// the siren pattern each service's vehicle carries
const SIREN_OF = { police: 'wail', fire: 'mech', ambulance: 'yelp' };
// siren voicing per service — police wail, ambulance yelp, the fire truck's slow mechanical growl:
// [tone Hz, sweep depth Hz, sweep Hz, sweep wave]. The player's own siren and the ambient ones share it.
const SIRENS = { wail: [1050, 420, 0.23, 'triangle'], yelp: [1100, 380, 3.2, 'sawtooth'], mech: [760, 380, 0.16, 'sine'] };
const SIREN_DEFAULT = [1000, 400, 0.25, 'triangle'];

export class Sfx {
  constructor(eng) {
    this.eng = eng;
    this.kind = 'sport';
    this.sirenMuted = false;
    this.impactCool = 0;
    this.sirenOn = false;
    eng.onReady(() => this.init());
  }

  init() {
    const eng = this.eng, ctx = eng.ctx, out = eng.sfx;
    // --- engine (engine-voice.js)
    this.engine = new EngineVoice(eng, out);

    // --- tyre squeal: looped noise through three parallel high-Q bandpasses (the rubber's resonances), so it
    // sings rather than hisses; level and a slight pitch bend follow the sideways slip, every frame
    this.tGain = ctx.createGain();
    this.tGain.gain.value = 0;
    this.tGain.connect(out);
    const tn = eng.noise(true);
    this.tBands = [[950, 12, 1], [1450, 13, 0.8], [2100, 11, 0.55]].map(([f, q, level]) => {
      const b = ctx.createBiquadFilter(), g = ctx.createGain();
      b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
      g.gain.value = level * 3.2; // (a narrow band of white noise is quiet: make-up gain)
      tn.connect(b).connect(g).connect(this.tGain);
      return { b, f };
    });
    this.tLevel = 0;
    tn.start();

    // --- fire hose: rushing water (two noise bands)
    this.wGain = ctx.createGain();
    this.wGain.gain.value = 0;
    this.wGain.connect(out);
    const wn = eng.noise(true), wb = ctx.createBiquadFilter(), wh = ctx.createBiquadFilter();
    wb.type = 'lowpass'; wb.frequency.value = 1600; wb.Q.value = 0.3;
    wh.type = 'highpass'; wh.frequency.value = 260;
    wn.connect(wb).connect(wh).connect(this.wGain);
    wn.start();

    // --- siren: a square/saw pair, frequency swept by an LFO, through a bandpass + speaker grit
    this.sGain = ctx.createGain();
    this.sGain.gain.value = 0;
    const grit = ctx.createWaveShaper();
    grit.curve = eng.curve(2.5);
    const sb = ctx.createBiquadFilter();
    sb.type = 'bandpass'; sb.frequency.value = 1100; sb.Q.value = 0.9;
    this.sGain.connect(grit).connect(sb).connect(out);
    this.sOsc = ctx.createOscillator();
    this.sOsc.type = 'square';
    this.sOsc2 = ctx.createOscillator();
    this.sOsc2.type = 'sawtooth';
    const s2g = ctx.createGain();
    s2g.gain.value = 0.5;
    this.sOsc.connect(this.sGain);
    this.sOsc2.connect(s2g).connect(this.sGain);
    this.sLfo = ctx.createOscillator();
    this.sDepth = ctx.createGain();
    this.sLfo.connect(this.sDepth);
    this.sDepth.connect(this.sOsc.frequency);
    this.sDepth.connect(this.sOsc2.frequency);
    for (const o of [this.sOsc, this.sOsc2, this.sLfo]) o.start();

    // --- ambient sirens (ambient.js): two more of the same siren, for the nearest emergency vehicles out in
    // the city — each through its own speaker grit and band, then a low-pass that dulls it with distance and
    // a panner to put it where it is; a Doppler bend rides on the oscillators' detune
    this.amb = [0, 1].map(() => {
      const g = ctx.createGain();
      g.gain.value = 0;
      const vGrit = ctx.createWaveShaper();
      vGrit.curve = eng.curve(2.5);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass'; band.frequency.value = 1100; band.Q.value = 0.9;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.5;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      g.connect(vGrit).connect(band).connect(lp);
      if (pan) lp.connect(pan).connect(out);
      else lp.connect(out);
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o2g = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      o1.type = 'square';
      o2.type = 'sawtooth';
      o2g.gain.value = 0.5;
      o1.connect(g);
      o2.connect(o2g).connect(g);
      lfo.connect(depth);
      depth.connect(o1.frequency);
      depth.connect(o2.frequency);
      for (const o of [o1, o2, lfo]) o.start();
      return { g, lp, pan, o1, o2, lfo, depth, pattern: null, level: 0 };
    });

    // --- car alarm (a knocked parked car, street-parking.js): a little siren speaker cycling its tones — rising
    // whoops, a fast yelp, horn honks, a slow wail. One voice: the loudest alarm in earshot, panned to it.
    this.aGain = ctx.createGain();
    this.aGain.gain.value = 0;
    this.aPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    this.aBand = ctx.createBiquadFilter();
    this.aBand.type = 'bandpass'; this.aBand.frequency.value = 1500; this.aBand.Q.value = 0.8;
    const aGrit = ctx.createWaveShaper();
    aGrit.curve = eng.curve(3); // a small, hard-driven speaker
    this.aGate = ctx.createGain(); // on / off for the honks and chirps
    this.aGate.gain.value = 1;
    this.aGate.connect(aGrit).connect(this.aBand).connect(this.aGain);
    if (this.aPan) this.aGain.connect(this.aPan).connect(out);
    else this.aGain.connect(out);
    this.aOsc = ctx.createOscillator();
    this.aOsc.type = 'square';
    this.aOsc2 = ctx.createOscillator();
    this.aOsc2.type = 'sawtooth';
    const a2g = ctx.createGain();
    a2g.gain.value = 0.6;
    this.aOsc.connect(this.aGate);
    this.aOsc2.connect(a2g).connect(this.aGate);
    this.aLfo = ctx.createOscillator(); // pitch sweep
    this.aDepth = ctx.createGain();
    this.aLfo.connect(this.aDepth);
    this.aDepth.connect(this.aOsc.frequency);
    this.aDepth.connect(this.aOsc2.frequency);
    this.aGateLfo = ctx.createOscillator(); // amplitude gate
    this.aGateLfo.type = 'square';
    this.aGateDepth = ctx.createGain();
    this.aGateDepth.gain.value = 0;
    this.aGateLfo.connect(this.aGateDepth).connect(this.aGate.gain);
    for (const o of [this.aOsc, this.aOsc2, this.aLfo, this.aGateLfo]) o.start();
    this.aSection = -1;
    this.aLevel = 0;
    this.setVehicle(this.kind, true);
  }

  /**
   * The alarm's tone for the stretch it's in (it cycles through them every 3.2 s, as real ones do):
   * [base Hz, second osc ratio, sweep LFO wave, sweep Hz, sweep depth Hz, gate Hz (0 = steady), speaker band Hz].
   */
  alarmSection(i) {
    const SECTIONS = [
      [820, 1.004, 'sawtooth', 2.4, 560, 0, 1500], // whoop … whoop … whoop (rising)
      [1250, 1.004, 'square', 7.5, 260, 0, 1600], // a fast two-tone yelp
      [415, 1.26, 'sine', 0.5, 0, 1.7, 700], // the horn, honking (a major third)
      [1000, 1.004, 'sine', 0.85, 430, 0, 1400], // a slow wail
      [2300, 1.002, 'sine', 0.5, 0, 6.5, 2300], // rapid chirps
    ];
    const [f, r, wave, rate, depth, gate, band] = SECTIONS[i % SECTIONS.length], now = this.eng.now;
    this.aOsc.frequency.setValueAtTime(f, now);
    this.aOsc2.frequency.setValueAtTime(f * r, now);
    this.aLfo.type = wave;
    this.aLfo.frequency.setValueAtTime(rate, now);
    this.aDepth.gain.setValueAtTime(depth, now);
    this.aGateLfo.frequency.setValueAtTime(gate || 1, now);
    this.aGate.gain.setValueAtTime(gate ? 0.5 : 1, now);
    this.aGateDepth.gain.setValueAtTime(gate ? 0.5 : 0, now);
    this.aBand.frequency.setValueAtTime(band, now);
  }

  /** The player's car changed (Car Selection Screen). */
  setVehicle(kind, force = false) {
    if (kind === this.kind && !force) return;
    this.kind = kind;
    if (!this.engine) return;
    this.engine.setVehicle(kind);
    const S = SIRENS[SIREN_OF[kind]] ?? SIREN_DEFAULT, now = this.eng.now;
    this.sOsc.frequency.setValueAtTime(S[0], now);
    this.sOsc2.frequency.setValueAtTime(S[0] * 1.004, now);
    this.sDepth.gain.setValueAtTime(S[1], now);
    this.sLfo.frequency.setValueAtTime(S[2], now);
    this.sLfo.type = S[3];
  }

  get hasSiren() {
    return !!SIREN_OF[this.kind];
  }

  toggleSiren() {
    this.sirenMuted = !this.sirenMuted;
    return !this.sirenMuted;
  }

  /** The car's own horn (H in ordinary cars): one short blast of two trumpets a major third apart. */
  horn() {
    const eng = this.eng;
    if (!eng.ready) return;
    const out = eng.sfx, t = eng.now + 0.01, low = this.kind === 'tourbus' || this.kind === 'tourcoach' ? 262 : 330;
    for (const f of [low, low * 1.26]) eng.tone(out, t, f, 0.3, { type: 'sawtooth', gain: 0.06, attack: 0.012, release: 0.07 });
  }

  /**
   * A traffic car's horn (traffic.js: held up in a jam, or behind the player sitting in its lane): two reeds a major
   * third apart, like the player's own, pressed as `notes` says ([start s, length s] each — a polite toot up to a
   * five-second blast), quieter and duller with `distance` (m) and panned (`pan` −1…1) to where it is. `pitch` sets
   * the car's voice (a bus is lower). A long blast sags a touch and wavers, as a horn held down does.
   */
  carHorn(distance = 0, pan = 0, pitch = 1, notes = [[0, 0.35]]) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 110));
    if (v < 0.03) return;
    const ctx = eng.ctx, lp = ctx.createBiquadFilter(), p = ctx.createStereoPanner();
    lp.type = 'lowpass';
    lp.frequency.value = 900 + 2600 * v; // (far off: duller)
    p.pan.value = Math.max(-1, Math.min(1, pan));
    lp.connect(p).connect(eng.sfx);
    const t = eng.now + 0.01, low = 330 * pitch;
    let end = t;
    for (const [at, len] of notes) {
      const t0 = t + at;
      for (const f of [low, low * 1.26]) {
        const o = eng.tone(lp, t0, f, len, { type: 'sawtooth', gain: 0.05 * v * v, attack: 0.012, release: 0.06 });
        if (len >= 1.5) { // held down: a slight sag, and a slow waver
          o.frequency.setValueAtTime(f, t0 + 0.2);
          o.frequency.linearRampToValueAtTime(f * 0.985, t0 + len);
          const lfo = ctx.createOscillator(), depth = ctx.createGain();
          lfo.frequency.value = 4 + Math.random() * 2;
          depth.gain.value = 6; // cents
          lfo.connect(depth).connect(o.detune);
          lfo.start(t0);
          lfo.stop(t0 + len + 0.1);
        }
      }
      end = Math.max(end, t0 + len + 0.1);
    }
    setTimeout(() => { lp.disconnect(); p.disconnect(); }, (end - eng.now + 0.4) * 1000);
  }

  /**
   * Per frame. `throttle` / `brake` are the pedals (0…1, analog on touch), `vmax` the car's top speed (m/s),
   * `rev` the throttle held on a race start line (the engine's in neutral until GO), `nos` the race's NOS shot.
   */
  update(dt, { speed, throttle, brake, vmax, rev, nos, skidding, slip, impact, siren, spraying, paused, radioOn, alarm, sirens }) {
    if (!this.engine) return;
    const now = this.eng.now, sp = Math.abs(speed);
    this.engine.update(dt, { speed, throttle: +throttle || 0, brake: +brake || 0, vmax, rev: rev || 0, nos: !!nos, slip, paused, radioOn });

    // tyres: the squeal follows the lateral slip velocity continuously (a drift sings the whole way round); locked
    // brakes / the handbrake scrub even with little sideways slip; nothing at walking pace
    const lat = Math.min(1, Math.max(0, Math.abs(slip) - 1.2) / 6.5);
    const squeal = paused ? 0 : Math.max(lat, skidding ? 0.38 : 0) * Math.min(1, sp / 5);
    const tyre = squeal * 0.13;
    this.tGain.gain.setTargetAtTime(tyre, now, tyre > this.tLevel ? 0.01 : 0.07); // ~30 ms attack, softer release
    this.tLevel = tyre;
    const bend = 1 + lat * 0.07 + Math.sin(now * 17) * 0.012 * squeal; // pitch rises a touch as it slides harder
    for (const { b, f } of this.tBands) b.frequency.setTargetAtTime(f * bend, now, 0.03);

    // impacts: a light knock for a Minor hit (under 15 mph), a low thud and a crunch for a hard one
    this.impactCool -= dt;
    if (impact >= 0.8 && this.impactCool <= 0) {
      this.impactCool = 0.18;
      const w = Math.min(1, (impact - 0.8) / 17.2);
      this.thud(w);
    }

    // water
    this.wGain.gain.setTargetAtTime(spraying && !paused ? 0.16 : 0, now, 0.15);

    // a parked car's alarm nearby: it stops dead once the player is out of earshot (level 0), and a fresh alarm
    // starts its tones again from the top
    const al = paused ? 0 : (alarm?.level ?? 0), lev = al > 0.002 ? al : 0;
    if (lev > 0) {
      const sec = Math.floor(now / 3.2);
      if (sec !== this.aSection) { this.aSection = sec; this.alarmSection(sec); }
      if (this.aPan) this.aPan.pan.setTargetAtTime(alarm.pan ?? 0, now, 0.1);
    } else this.aSection = -1;
    // track the level every step: a deadband here would leave the gain stuck wherever it last was, so the alarm
    // would keep playing at a fixed volume after the player had driven away
    if (Math.abs(lev - this.aLevel) > 1e-4) this.aGain.gain.setTargetAtTime(lev * 0.06, now, lev > this.aLevel ? 0.04 : 0.12);
    this.aLevel = lev;

    // siren
    const on = !!siren && !this.sirenMuted && !paused && !!SIREN_OF[this.kind];
    if (on !== this.sirenOn) {
      this.sirenOn = on;
      this.sGain.gain.setTargetAtTime(on ? 0.04 : 0, now, on ? 0.08 : 0.2);
    }
    this.ambientSirens(sirens, paused || this.sirenMuted, radioOn);
  }

  /**
   * The ambient sirens (ambient.sirenSound): per voice null or { pattern, level 0…1, pan, pitch }. H mutes
   * them along with the player's own. The second voice sits a touch higher and sweeps a touch faster, so two
   * squad cars wailing together beat against each other the way real ones do.
   */
  ambientSirens(list, off, radioOn) {
    const now = this.eng.now;
    this.amb.forEach((v, i) => {
      const src = off ? null : list?.[i];
      if (src && src.pattern !== v.pattern) {
        v.pattern = src.pattern;
        const S = SIRENS[src.pattern] ?? SIREN_DEFAULT, up = i ? 1.03 : 1;
        v.o1.frequency.setValueAtTime(S[0] * up, now);
        v.o2.frequency.setValueAtTime(S[0] * up * 1.004, now);
        v.depth.gain.setValueAtTime(S[1] * up, now);
        v.lfo.frequency.setValueAtTime(S[2] * (i ? 1.12 : 1), now);
        v.lfo.type = S[3];
      }
      const level = src ? src.level * 0.035 * (radioOn ? 0.8 : 1) : 0;
      if (Math.abs(level - v.level) > 0.0002) v.g.gain.setTargetAtTime(level, now, level > v.level ? 0.12 : 0.25);
      v.level = level;
      if (!src) return;
      const cents = 1200 * Math.log2(Math.max(0.85, Math.min(1.15, src.pitch)));
      v.o1.detune.setTargetAtTime(cents, now, 0.15);
      v.o2.detune.setTargetAtTime(cents, now, 0.15);
      v.lp.frequency.setTargetAtTime(1600 + 5400 * src.level, now, 0.2); // far off: dull
      v.pan?.pan.setTargetAtTime(src.pan, now, 0.1);
    });
  }

  thud(w) {
    const eng = this.eng, t = eng.now, out = eng.sfx;
    eng.kick(out, t, { gain: 0.16 + 0.69 * w, from: 120, to: 38, decay: 0.22 + 0.2 * w });
    eng.hit(out, t, { gain: 0.12 + 0.25 * w, decay: 0.12 + 0.18 * w, type: 'lowpass', freq: 500 + 900 * w, q: 0.7 });
    if (w > 0.35) eng.hit(out, t + 0.01, { gain: 0.08 * w, decay: 0.25, freq: 2600, q: 1.5 }); // metal + glass
  }

  /**
   * Steel pipes hitting the road: a heavy thud under a bright metallic clang, the pipes' own inharmonic
   * ring, then a scatter of smaller knocks as the rest of the load settles. `distance` is metres from the
   * player, so it is quieter the further away the rig is.
   */
  pipeClang(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 400));
    if (v <= 0.02) return;
    const out = eng.sfx, t = eng.now + 0.01;
    eng.kick(out, t, { gain: 0.45 * v, from: 150, to: 44, decay: 0.45 }); // the weight of the load
    eng.hit(out, t, { gain: 0.2 * v, decay: 0.4, type: 'lowpass', freq: 900, q: 0.6 });
    for (const [f, d, g] of [[523, 1.1, 0.14], [1187, 0.8, 0.1], [1975, 0.55, 0.07], [3070, 0.35, 0.045]]) {
      eng.tone(out, t, f * (0.98 + Math.random() * 0.04), d, { type: 'sine', gain: g * v, attack: 0.002, release: d * 0.8 });
    }
    eng.hit(out, t, { gain: 0.26 * v, decay: 0.09, freq: 3400, q: 1.3 }); // the bright strike
    for (let i = 0; i < 5; i++) { // the rest of the load knocking down: the same steel ring as the first clank, smaller
      const k = 0.14 + i * 0.1 + Math.random() * 0.06, g = v * (1 - i * 0.13), p = 0.9 + Math.random() * 0.2;
      eng.kick(out, t + k, { gain: 0.13 * g, from: 140, to: 48, decay: 0.2 });
      eng.hit(out, t + k, { gain: 0.07 * g, decay: 0.2, type: 'lowpass', freq: 900, q: 0.6 });
      for (const [f, d, a] of [[523, 0.75, 0.072], [1187, 0.55, 0.052], [1975, 0.38, 0.036], [3070, 0.25, 0.023]]) {
        eng.tone(out, t + k, f * p, d, { type: 'sine', gain: a * g, attack: 0.002, release: d * 0.8 });
      }
      eng.hit(out, t + k, { gain: 0.13 * g, decay: 0.085, freq: 2400 + Math.random() * 1000, q: 1.3 }); // the bright strike
    }
  }

  /**
   * A car dropped onto the asphalt (crane-recovery.js): a heavy low thud and crumple, inharmonic sheet-metal
   * rings, a bright strike, then the body and suspension knocking as it settles. `distance` in metres;
   * `weight` scales it for secondary bounces.
   */
  metalImpact(distance = 0, weight = 1) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 320)) * Math.max(0, Math.min(1, weight));
    if (v <= 0.02) return;
    const out = eng.sfx, t = eng.now + 0.01;
    eng.kick(out, t, { gain: 0.5 * v, from: 135, to: 38, decay: 0.42 }); // the weight of the car
    eng.hit(out, t, { gain: 0.24 * v, decay: 0.34, type: 'lowpass', freq: 760, q: 0.7 }); // crumple
    for (const [f, d, g] of [[214, 1.05, 0.09], [523, 0.85, 0.07], [1127, 0.62, 0.048], [1813, 0.46, 0.036], [2879, 0.3, 0.022]]) {
      eng.tone(out, t, f * (0.97 + Math.random() * 0.06), d, { type: 'sine', gain: g * v, attack: 0.002, release: d * 0.8 });
    }
    eng.hit(out, t, { gain: 0.26 * v, decay: 0.08, freq: 3100, q: 1.2 }); // sheet-metal strike
    for (const k of [0.17, 0.31]) { // body and suspension settling
      eng.kick(out, t + k, { gain: 0.1 * v, from: 130, to: 48, decay: 0.2 });
      eng.hit(out, t + k, { gain: 0.06 * v, decay: 0.13, freq: 1900 + Math.random() * 700, q: 1.5 });
    }
  }

  /**
   * A flatbed's load straps letting go (pipe-spill.js): three sharp cracks one after another, each with the
   * strap's twang dropping away, and the stakes on the open side clanking down. `distance` in metres.
   */
  strapSnap(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 300));
    if (v <= 0.03) return;
    const out = eng.sfx, t = eng.now + 0.01;
    for (const [k, f] of [[0, 1.0], [0.07, 0.9], [0.16, 1.1]]) {
      eng.hit(out, t + k, { gain: 0.2 * v, decay: 0.035, freq: 4200 * f, q: 0.9 }); // the crack
      eng.tone(out, t + k, 260 * f, 0.22, { type: 'triangle', gain: 0.05 * v, attack: 0.002, release: 0.2, glideTo: 120 * f }); // twang
    }
    for (const k of [0.24, 0.3, 0.37]) eng.hit(out, t + k, { gain: 0.07 * v, decay: 0.08, freq: 1500 + Math.random() * 600, q: 2.2 }); // stakes down
  }

  /**
   * Tyres scrubbing in a short, hard skid (pipe-spill.js's flatbed): a band of bright noise for the scrub with a
   * thin squeal riding over it, the note dropping as the tyres dig in. `distance` in metres.
   */
  tireScreech(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 260));
    if (v <= 0.03) return;
    const out = eng.sfx, t = eng.now + 0.01;
    for (let i = 0; i < 7; i++) { // the scrub: overlapping bands of noise, fading as the truck slows
      eng.hit(out, t + i * 0.055, { gain: 0.1 * v * (1 - i * 0.1), decay: 0.1, freq: 2600 - i * 180 + Math.random() * 240, q: 3.2 });
    }
    eng.tone(out, t, 1180, 0.4, { type: 'triangle', gain: 0.05 * v, attack: 0.02, release: 0.3, glideTo: 760 }); // the squeal
    eng.tone(out, t + 0.02, 1770, 0.38, { type: 'sine', gain: 0.035 * v, attack: 0.02, release: 0.28, glideTo: 1120 });
  }

  /** One more pipe settling on the road: a smaller version of the first clank, same steel ring. */
  pipeKnock(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 400));
    if (v <= 0.05) return;
    const out = eng.sfx, t = eng.now + 0.005 + Math.random() * 0.02, p = 0.88 + Math.random() * 0.24;
    eng.kick(out, t, { gain: 0.16 * v, from: 140, to: 46, decay: 0.22 });
    eng.hit(out, t, { gain: 0.08 * v, decay: 0.24, type: 'lowpass', freq: 900, q: 0.6 });
    for (const [f, d, a] of [[523, 0.85, 0.085], [1187, 0.62, 0.06], [1975, 0.42, 0.042], [3070, 0.28, 0.027]]) {
      eng.tone(out, t, f * p, d, { type: 'sine', gain: a * v, attack: 0.002, release: d * 0.8 });
    }
    eng.hit(out, t, { gain: 0.16 * v, decay: 0.095, freq: 2800 + Math.random() * 1000, q: 1.3 }); // the bright strike
  }

  /**
   * A bascule bridge's warning bell: two rings, a cast-iron root with inharmonic partials over the clapper's
   * click. `distance` is metres from the bridge, so it fades with the way the traffic does.
   */
  bridgeBell(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 280));
    if (v <= 0.03) return;
    const out = eng.sfx, t = eng.now + 0.01;
    for (const k of [0, 0.26]) {
      const tt = t + k;
      eng.tone(out, tt, 660, 0.5, { type: 'sine', gain: 0.1 * v, attack: 0.004, release: 0.45 });
      eng.tone(out, tt, 1320, 0.32, { type: 'sine', gain: 0.05 * v, attack: 0.003, release: 0.28 });
      eng.tone(out, tt, 1830, 0.22, { type: 'sine', gain: 0.035 * v, attack: 0.003, release: 0.2 });
      eng.hit(out, tt, { gain: 0.05 * v, decay: 0.03, freq: 4200, q: 1.4 }); // the clapper
    }
  }

  /**
   * A harbor horn from the sailboat flotilla coming down the river: a low, warm blast with a fifth over it,
   * swelling and falling away. `distance` in metres: the horns carry a long way, so they fade slowly.
   */
  boatHorn(distance = 0) {
    const eng = this.eng;
    if (!eng.ready) return;
    const v = Math.max(0, Math.min(1, 1 - distance / 900));
    if (v <= 0.04) return;
    const out = eng.sfx, t = eng.now + 0.02;
    for (const [f, g] of [[98, 0.1], [147, 0.055], [196, 0.03]]) {
      eng.tone(out, t, f, 1.7, { type: 'triangle', gain: g * v, attack: 0.16, release: 1.3 });
      eng.tone(out, t, f * 1.007, 1.7, { type: 'sine', gain: g * 0.55 * v, attack: 0.2, release: 1.2 });
    }
  }

  /** A car going into the river: a heavy slap of water, a hiss of spray and a few sinking bubbles. */
  splash() {
    const eng = this.eng;
    if (!eng.ready) return;
    const ctx = eng.ctx, t = eng.now + 0.005, out = eng.sfx;
    const n = eng.noise(false), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(380, t + 0.55);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.34, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    n.connect(lp).connect(g).connect(out);
    n.start(t); n.stop(t + 0.95);
    eng.kick(out, t, { gain: 0.4, from: 150, to: 34, decay: 0.5 });
    for (let i = 0; i < 4; i++) eng.tone(out, t + 0.3 + i * 0.12, 210 - i * 30, 0.16, { type: 'sine', gain: 0.03, release: 0.14 });
  }

  /** A steel dumpster rammed: a hollow boom off its sides, a dull ring, a lid slapping down. */
  binBang() {
    const eng = this.eng;
    if (!eng.ready) return;
    const out = eng.sfx, t = eng.now;
    eng.kick(out, t, { gain: 0.3, from: 110, to: 46, decay: 0.3 });
    eng.hit(out, t, { gain: 0.14, decay: 0.18, type: 'lowpass', freq: 700, q: 0.8 });
    for (const [f, d, g] of [[196, 0.5, 0.07], [433, 0.35, 0.05], [757, 0.25, 0.035]]) {
      eng.tone(out, t, f * (0.97 + Math.random() * 0.06), d, { type: 'sine', gain: g, attack: 0.003, release: d * 0.8 });
    }
    eng.hit(out, t + 0.16, { gain: 0.07, decay: 0.1, freq: 1300, q: 1.2 }); // a lid slapping down
  }

  /** Something small knocked over (cones, bins, hydrants). */
  clatter() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now;
    eng.hit(eng.sfx, t, { gain: 0.1, decay: 0.12, freq: 1700, q: 2 });
    eng.hit(eng.sfx, t + 0.05, { gain: 0.05, decay: 0.1, freq: 2600, q: 3 });
  }

  // --- mission cues -------------------------------------------------------------------------------------
  /** A soft rising bell arpeggio: delivered / caught / extinguished / won. */
  chime() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now + 0.02;
    [72, 76, 79, 84].forEach((n, i) => {
      eng.ep(eng.sfx, t + i * 0.09, hz(n), 0.5, 0.09);
      eng.tone(eng.sfx, t + i * 0.09, hz(n + 12), 0.25, { gain: 0.025, release: 0.4 });
    });
  }

  /** Two falling tones: got away / expired / out of control. */
  fail() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now + 0.02;
    eng.tone(eng.sfx, t, hz(67), 0.22, { type: 'triangle', gain: 0.12, release: 0.12 });
    eng.tone(eng.sfx, t + 0.24, hz(60), 0.42, { type: 'triangle', gain: 0.12, release: 0.3, glideTo: hz(58) });
  }

  /** The dispatcher's radio: a burst of static and two chirps. */
  dispatch() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now + 0.02;
    eng.hit(eng.sfx, t, { gain: 0.05, decay: 0.18, freq: 1800, q: 0.5 });
    eng.tone(eng.sfx, t + 0.05, 1320, 0.07, { type: 'square', gain: 0.035, release: 0.02 });
    eng.tone(eng.sfx, t + 0.16, 1760, 0.09, { type: 'square', gain: 0.035, release: 0.03 });
  }

  /** A street-corner taxi whistle: two quick sine pitch sweeps, up then a long one down (a fare hailing you). */
  whistle() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now + 0.02;
    eng.tone(eng.sfx, t, 1250, 0.2, { gain: 0.07, attack: 0.02, release: 0.04, glideTo: 2500 });
    eng.tone(eng.sfx, t + 0.28, 2700, 0.42, { gain: 0.07, attack: 0.02, release: 0.08, glideTo: 1500 });
  }

  /** Camera shutters on the tour bus's top deck: a few quick clicks (tiny filtered noise bursts). */
  shutter() {
    const eng = this.eng;
    if (!eng.ready) return;
    const t = eng.now + 0.02;
    for (let i = 0; i < 4; i++) eng.hit(eng.sfx, t + i * 0.11 + Math.random() * 0.04, { gain: 0.05, decay: 0.035, freq: 3200 + Math.random() * 1500, q: 1.2 });
  }

  /** NOS: a rushing hiss that whips up in pitch, a deep thump under it, tailing off over the `len` s shot. */
  nos(len = 2.6) {
    const eng = this.eng;
    if (!eng.ready) return;
    const ctx = eng.ctx, t = eng.now + 0.01, n = eng.noise(false), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(450, t);
    bp.frequency.exponentialRampToValueAtTime(3400, t + 0.3);
    bp.frequency.exponentialRampToValueAtTime(1300, t + len - 0.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.05);
    g.gain.setValueAtTime(0.14, t + len - 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.1);
    n.connect(bp).connect(g).connect(eng.sfx);
    n.start(t); n.stop(t + len + 0.2);
    eng.kick(eng.sfx, t, { gain: 0.35, from: 110, to: 38, decay: 0.4 });
  }

  /** Race start lights: short beeps on 3-2-1, a long high one on GO. */
  beep(go) {
    const eng = this.eng;
    if (!eng.ready) return;
    eng.tone(eng.sfx, eng.now + 0.01, go ? 1320 : 660, go ? 0.45 : 0.16, { type: 'square', gain: 0.05, release: 0.06 });
  }
}
