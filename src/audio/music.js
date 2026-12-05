// music.js — the car radio (three procedural stations + Off) and the two easter-egg music cues, all
// generated live with Web Audio — no audio files. A look-ahead step sequencer schedules notes ~0.15 s
// ahead on the audio clock, so playback is sample-accurate and costs almost nothing on the main thread.
//
//   MAXWELL STREET BLUES FM  — 80 BPM shuffle 12-bar blues in E: electric-piano 7th/9th comping, walking
//                              bass, brushed drums, sparse minor-pentatonic licks, vinyl crackle, ~5 kHz LP
//   WAREHOUSE JAMS FM        — 122 BPM Chicago house: four-on-the-floor, off-beat hats, claps, a squelchy
//                              resonant acid bassline and filtered minor-7th stabs
//   WICKER PARK BEATS        — 130 BPM indie rock: fuzzy sawtooth power chords, punchy bass, straight beat
//   Egg cues                 — a soul-revue horn + harmonica shuffle (the singers' cruiser) and a major-key
//                              brass + snare-cadence march (the parade). All melodies here are original.
import { hz } from './engine.js';

/** A looping pattern: `step(t, i, bar, dur)` is called for every grid step, scheduled ahead of time. */
class Track {
  constructor(eng, { bpm, perBeat, beatsPerBar = 4, swing = 0, step, onStart, onStop }) {
    Object.assign(this, { eng, bpm, perBeat, beatsPerBar, swing, step, onStart, onStop });
    this.running = false;
  }
  get stepDur() { return 60 / this.bpm / this.perBeat; }
  start() {
    if (this.running) return;
    this.running = true;
    this.i = 0;
    this.next = this.eng.now + 0.08;
    this.onStart?.();
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    this.onStop?.();
  }
  pump(until) {
    const per = this.perBeat * this.beatsPerBar;
    if (this.next < this.eng.now - 0.05) this.next = this.eng.now + 0.05; // fell behind (a long frame): skip, don't burst
    while (this.running && this.next < until) {
      const inBar = this.i % per, bar = Math.floor(this.i / per);
      let d = this.stepDur;
      if (this.swing && this.perBeat === 2) d *= inBar % 2 === 0 ? 1 + this.swing : 1 - this.swing;
      this.step(this.next, inBar, bar, this.stepDur);
      this.next += d;
      this.i++;
    }
  }
}

/** One timer for every track (stations + egg cues). */
class Scheduler {
  constructor(eng) {
    this.eng = eng;
    this.tracks = new Set();
    setInterval(() => { if (!this.eng.ready || this.eng.ctx.state !== 'running') return; const until = this.eng.now + 0.16; for (const t of this.tracks) t.pump(until); }, 25);
  }
  add(t) { this.tracks.add(t); return t; }
}

const rnd = (a) => a[Math.floor(Math.random() * a.length)];

// --- stations --------------------------------------------------------------------------------------------
function bluesStation(eng, out) {
  const chain = eng.ctx.createBiquadFilter();
  chain.type = 'lowpass';
  chain.frequency.value = 5000;
  chain.Q.value = 0.5;
  chain.connect(out);
  const prog = ['E', 'E', 'E', 'E', 'A', 'A', 'E', 'E', 'B', 'A', 'E', 'B'];
  const CH = { // root (bass) + an electric-piano 3-7-9-5 voicing
    E: { root: 40, ep: [56, 62, 66, 71] }, A: { root: 45, ep: [55, 61, 64, 71] }, B: { root: 47, ep: [57, 63, 66, 73] },
  };
  const PENTA = [64, 67, 69, 71, 74, 76]; // E minor pentatonic for the licks
  let hiss = null;
  return {
    name: 'MAXWELL STREET BLUES FM', out: chain,
    track: new Track(eng, {
      bpm: 80, perBeat: 3, // a triplet grid = the shuffle
      onStart() { // the record's surface noise
        hiss = eng.noise(true);
        const f = eng.ctx.createBiquadFilter(), g = eng.ctx.createGain();
        f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.4;
        g.gain.value = 0.006;
        hiss.connect(f).connect(g).connect(chain);
        hiss.start();
      },
      onStop() { hiss?.stop(eng.now + 0.2); hiss = null; },
      step(t, i, bar, dur) {
        const c = CH[prog[bar % 12]], beat = Math.floor(i / 3), trip = i % 3;
        if (trip === 0) { // walking shuffle bass: root · 3rd · 5th · 6th
          eng.tone(chain, t, hz(c.root + [0, 4, 7, 9][beat]), dur * 2.2, { type: 'triangle', gain: 0.2, release: 0.05 });
          eng.hat(chain, t, 0.035, true); // ride
          if (beat === 0 || beat === 2) eng.kick(chain, t, { gain: 0.32, decay: 0.22, from: 110 });
          if (beat === 1 || beat === 3) eng.snare(chain, t, 0.09, true); // brushes
        }
        if (trip === 2) { eng.hat(chain, t, 0.02); if (beat === 3) eng.tone(chain, t, hz(c.root + 10), dur, { type: 'triangle', gain: 0.14 }); }
        if ((beat === 1 || beat === 3) && trip === 0) for (const n of c.ep) eng.ep(chain, t, hz(n), 0.34, 0.035); // comping on 2 and 4
        if (beat === 2 && trip === 2 && Math.random() < 0.5) for (const n of c.ep) eng.ep(chain, t, hz(n), 0.18, 0.022); // a push into 4
        // sparse lead: an occasional short lick at the top of an odd bar
        if (i === 0 && bar % 2 === 1 && Math.random() < 0.5) {
          let n = rnd(PENTA), at = t;
          for (let k = 0, len = 3 + Math.floor(Math.random() * 4); k < len; k++) {
            const d = dur * rnd([1, 2, 2, 3]);
            eng.saw(chain, at, hz(n), d * 0.95, { gain: 0.045, cutoff: 900, peak: 2200, decay: 0.2, type: 'sawtooth', vibrato: 14, glideFrom: Math.random() < 0.25 ? hz(n - 1) : null });
            at += d;
            n = PENTA[Math.max(0, Math.min(PENTA.length - 1, PENTA.indexOf(n) + rnd([-2, -1, -1, 1, 1])))];
          }
        }
        if (Math.random() < 0.3) eng.hit(chain, t + Math.random() * dur, { gain: 0.03 + Math.random() * 0.04, decay: 0.006, freq: 3500, q: 0.4 }); // crackle
      },
    }),
  };
}

function houseStation(eng, out) {
  const ACID = [0, null, 12, 0, null, 3, 0, 15, 0, null, 12, 10, 0, 7, null, 12];
  const ACID2 = [0, 0, null, 12, 0, 3, null, 10, 0, null, 7, 12, 0, 15, 12, null];
  const ACCENT = new Set([0, 7, 10, 13]);
  const STABS = [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [52, 55, 59, 62]]; // Am7 · Fmaj7 · Dm7 · Em7
  let last = null;
  return {
    name: 'WAREHOUSE JAMS FM', out,
    track: new Track(eng, {
      bpm: 122, perBeat: 4,
      step(t, i, bar, dur) {
        if (i % 4 === 0) eng.kick(out, t, { gain: 0.55, from: 150, to: 42, decay: 0.3 });
        if (i % 4 === 2) eng.hat(out, t, 0.06, true);
        else if (i % 2 === 1) eng.hat(out, t, 0.022);
        if (i === 4 || i === 12) for (const dt of [0, 0.012, 0.024]) eng.hit(out, t + dt, { gain: 0.11, decay: 0.09, freq: 1300, q: 0.9 }); // clap
        const pat = bar % 4 === 3 ? ACID2 : ACID, n = pat[i];
        if (n != null) {
          const cut = 260 + 700 * (0.5 + 0.5 * Math.sin((bar * 16 + i) / 64 * Math.PI)); // the squelch opens and closes over 8 bars
          const f = hz(45 + n), acc = ACCENT.has(i);
          eng.saw(out, t, f, dur * 0.85, { gain: acc ? 0.11 : 0.08, cutoff: cut, peak: cut * (acc ? 5 : 3.2), q: 13, decay: 0.12, glideFrom: last && pat[(i + 15) % 16] != null && i % 8 === 7 ? last : null });
          last = f;
        }
        if (i === 3 || i === 11) for (const s of STABS[Math.floor(bar / 2) % 4]) eng.saw(out, t, hz(s), 0.16, { gain: 0.028, cutoff: 700, peak: 2600, decay: 0.16, voices: 2, detune: 12 });
      },
    }),
  };
}

function indieStation(eng, out) {
  const chain = eng.ctx.createBiquadFilter();
  chain.type = 'lowpass';
  chain.frequency.value = 6500;
  chain.connect(out);
  const CHORDS = [[50, 57, 62], [45, 52, 57], [47, 54, 59], [43, 50, 55]]; // D5 · A5 · B5 · G5
  return {
    name: 'WICKER PARK BEATS', out: chain,
    track: new Track(eng, {
      bpm: 130, perBeat: 4,
      step(t, i, bar, dur) {
        if (i === 0 || i === 8 || i === 10) eng.kick(chain, t, { gain: 0.5, from: 120, to: 50, decay: 0.24 });
        if (i === 4 || i === 12) eng.snare(chain, t, 0.22);
        if (i % 2 === 0) eng.hat(chain, t, i % 4 === 0 ? 0.04 : 0.028);
        if (i === 0 && bar % 4 === 0) eng.hit(chain, t, { gain: 0.07, decay: 1.1, type: 'highpass', freq: 5200, q: 0.5 }); // crash
        const ch = CHORDS[bar % 4];
        if (i % 2 === 0) { // fuzzy 8th-note chugs, the downbeat rings
          const ring = i === 0 ? 0.42 : i === 8 ? 0.25 : dur * 1.4;
          for (const n of ch) eng.saw(chain, t, hz(n), ring, { gain: i % 8 === 0 ? 0.03 : 0.022, cutoff: 900, peak: 3000, decay: 0.12, drive: 7, voices: 2, detune: 9 });
          eng.saw(chain, t, hz(ch[0] - 12), dur * 1.5, { gain: 0.13, cutoff: 420, peak: 900, decay: 0.1, type: 'square' }); // bass
        }
      },
    }),
  };
}

// --- easter-egg cues --------------------------------------------------------------------------------------
function soulRevueCue(eng, out) { // horns + harmonica over a shuffle in A (original riff)
  const HARP = [[0, 69, 2], [3, 72, 1], [4, 74, 1], [6, 76, 3, 75], [12, 67, 1], [14, 69, 1], [15, 72, 2], [18, 69, 5]];
  return new Track(eng, {
    bpm: 104, perBeat: 3, beatsPerBar: 8, // 2 bars of 4/4 as one 24-step loop
    step(t, i, bar, dur) {
      const beat = Math.floor(i / 3), trip = i % 3;
      if (trip === 0) {
        eng.tone(out, t, hz(45 + [0, 4, 7, 9][beat % 4]), dur * 2.2, { type: 'triangle', gain: 0.22, release: 0.05 });
        if (beat % 2 === 1) eng.snare(out, t, 0.1, true);
        if (beat % 2 === 0) eng.kick(out, t, { gain: 0.35, decay: 0.2, from: 110 });
      }
      if ((beat % 4 === 1 && trip === 2) || (beat % 4 === 3 && trip === 0)) for (const n of [57, 61, 64, 67]) eng.saw(out, t, hz(n), 0.22, { gain: 0.04, cutoff: 700, peak: 2400, decay: 0.2, voices: 2, detune: 10 }); // horn stabs
      for (const [at, n, len, from] of HARP) if (at === i) eng.saw(out, t, hz(n), dur * len, { gain: 0.07, type: 'square', cutoff: 1400, peak: 2600, decay: 0.3, vibrato: 18, glideFrom: from ? hz(from) : null });
    },
  });
}

function paradeCue(eng, out) { // brass riff + snare cadence march in B♭ (original)
  const BRASS = [
    [[0, 70, 3], [4, 74, 2], [6, 77, 2], [8, 77, 2], [10, 74, 2], [12, 75, 4]],
    [[0, 72, 2], [2, 75, 2], [4, 79, 4], [8, 77, 4], [12, 74, 4]],
    [[0, 70, 2], [2, 74, 2], [4, 77, 2], [6, 82, 6], [12, 81, 4]],
    [[0, 79, 4], [4, 77, 4], [8, 'stab', 2], [12, 'stab', 2]],
  ];
  const TUBA = [46, 51, 41, 46];
  const ACC = new Set([0, 6, 12]);
  return new Track(eng, {
    bpm: 132, perBeat: 4,
    step(t, i, bar, dur) {
      const b = bar % 4;
      if ([0, 2, 3, 4, 6, 8, 10, 11, 12, 14, 15].includes(i) || (b === 3 && i >= 12)) eng.snare(out, t, ACC.has(i) ? 0.2 : 0.09);
      if (i === 0 || i === 8) eng.kick(out, t, { gain: 0.5, from: 90, to: 40, decay: 0.35 });
      if (i === 0 && b === 0) eng.hit(out, t, { gain: 0.08, decay: 1.2, type: 'highpass', freq: 4800, q: 0.5 });
      if (i % 4 === 0) eng.saw(out, t, hz(TUBA[b] - 12 + (i === 8 ? 7 : 0)), dur * 3, { gain: 0.12, cutoff: 300, peak: 900, decay: 0.2 });
      for (const [at, n, len] of BRASS[b]) if (at === i) {
        if (n === 'stab') for (const s of [70, 74, 77]) eng.saw(out, t, hz(s), dur * len, { gain: 0.04, cutoff: 800, peak: 3000, decay: 0.2, voices: 2, detune: 10 });
        else eng.saw(out, t, hz(n), dur * len * 0.95, { gain: 0.06, cutoff: 700, peak: 2800, decay: 0.25, voices: 2, detune: 10 });
      }
    },
  });
}

// --- the radio + cues ---------------------------------------------------------------------------------------
export class Music {
  constructor(eng, { onLabel } = {}) {
    this.eng = eng;
    this.onLabel = onLabel;
    this.index = Number(localStorage.getItem('cs-radio') ?? 0); // -1 = Off
    if (!(this.index >= -1 && this.index <= 2)) this.index = 0;
    this.duck = 1;
    eng.onReady(() => this.init());
  }

  init() {
    const eng = this.eng, sched = (this.sched = new Scheduler(eng));
    const mk = (fn, level = 1) => { const g = eng.ctx.createGain(); g.gain.value = 0; g.connect(eng.music); const s = fn(eng, g); s.gain = g; s.level = level; sched.add(s.track); return s; };
    this.stations = [mk(bluesStation, 1.0), mk(houseStation, 1.45), mk(indieStation, 1.0)];
    const cue = (fn) => { const g = eng.ctx.createGain(); g.gain.value = 0; g.connect(eng.eggs); const tr = sched.add(fn(eng, g)); return { g, tr, level: 0 }; };
    this.cues = { singers: cue(soulRevueCue), parade: cue(paradeCue) };
    this.apply(false);
  }

  get name() { return this.index < 0 ? 'OFF' : ['MAXWELL STREET BLUES FM', 'WAREHOUSE JAMS FM', 'WICKER PARK BEATS'][this.index]; }

  /** Turn the dial: Blues → House → Indie → Off → … */
  next() {
    this.index = this.index >= 2 ? -1 : this.index + 1;
    localStorage.setItem('cs-radio', String(this.index));
    this.apply(true);
  }

  apply(announce) {
    if (announce) this.onLabel?.(this.index < 0 ? 'RADIO OFF' : this.name);
    if (!this.stations) return;
    const now = this.eng.now;
    this.stations.forEach((s, k) => {
      const on = k === this.index;
      s.gain.gain.setTargetAtTime(on ? s.level * this.duck : 0, now, 0.15);
      if (on) s.track.start(); else setTimeout(() => { if (this.index !== k) s.track.stop(); }, 600);
    });
  }

  /** Per frame: proximity levels (0…1) for the egg cues; the radio ducks under them. */
  update(levels) {
    if (!this.cues) return;
    const now = this.eng.now;
    let loud = 0;
    for (const [id, c] of Object.entries(this.cues)) {
      const v = levels[id] ?? 0;
      loud = Math.max(loud, v);
      if (v > 0.01 && !c.tr.running) c.tr.start();
      if (v <= 0.005 && c.tr.running && c.level <= 0.01) c.tr.stop();
      if (Math.abs(v - c.level) > 0.01) { c.g.gain.setTargetAtTime(v, now, 0.4); c.level = v; }
    }
    const duck = 1 - 0.75 * loud;
    if (Math.abs(duck - this.duck) > 0.02) {
      this.duck = duck;
      const s = this.stations[this.index];
      if (s) s.gain.gain.setTargetAtTime(s.level * duck, now, 0.3);
    }
  }
}
