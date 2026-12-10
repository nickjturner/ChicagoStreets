// music.js — the car radio (three procedural stations + Chicago Christmas Radio in December, + Off) and the easter-egg music cues, all
// generated live with Web Audio — no audio files. A look-ahead step sequencer schedules notes ~0.15 s
// ahead on the audio clock, so playback is sample-accurate and costs almost nothing on the main thread.
// The rhythm section is a synthesised drum kit (pitch-dropping kick, thump + noise snare, high-passed
// hats, all from one pre-generated noise buffer) and guitars run through an amp: warm soft-clipping
// overdrive into a 3.2 kHz "cabinet" low-pass, which takes the digital fizz off.
//
//   MAXWELL STREET BLUES FM  — 90 BPM heavy shuffle Chicago blues: five public-domain tunes in a medley
//                              (blues-tunes.js), a walking bass, snare hard on 2 and 4, boogie rhythm
//                              guitar, an overdriven electric lead slid into the blue notes (call-and-response,
//                              with space between licks), vinyl crackle, ~5 kHz low-pass
//   WAREHOUSE JAMS FM        — 122 BPM Chicago house: four-on-the-floor, off-beat hats, claps, a squelchy
//                              resonant acid bassline and filtered minor-7th stabs
//   WICKER PARK BEATS        — 130 BPM indie rock: palm-muted 8th-note power-chord chugs against open,
//                              ringing distorted chords, punchy bass, a driving beat
//   CHICAGO CHRISTMAS RADIO  — December only: public-domain carols, slow and sustained, with no drums at
//                              all — a warm organ/choir line over a swelling pad, a sine bass and a quiet
//                              hall echo (christmas.js). It also fades in on its own near the Daley Plaza
//                              Christkindlmarket, Macy's on State and the McCormick Tribune ice rink,
//                              where the crowd chatters (christmas.js's crowdBabbleCue).
//   Egg cues                 — the singers' jump-blues band (same five tunes, 144 BPM, brass stabs and harp
//                              fills, muffled by a distance low-pass until you get close), an upbeat 128 BPM
//                              1960s rock-and-roll groove (the parade), and the Bucket Boys' hollow
//                              bucket-and-rim street beat on Michigan Avenue.
import { hz } from './engine.js';
import { Track } from './track.js';
import { carolStation, crowdBabbleCue } from './christmas.js';
import { TUNES, makeMedley, chordRoot, chordVoicing, bluesScale, isBlueNote } from './blues-tunes.js';
import { MONTH } from '../calendar.js';

const HOLIDAYS = MONTH === 12;
// The dial: three stations all year, plus the Christmas station in December.
const STATIONS = [
  { name: 'MAXWELL STREET BLUES FM', build: bluesStation, level: 0.72 },
  { name: 'WAREHOUSE JAMS FM', build: houseStation, level: 0.85 },
  { name: 'WICKER PARK BEATS', build: indieStation, level: 0.55 },
];
if (HOLIDAYS) STATIONS.push({ name: 'CHICAGO CHRISTMAS RADIO', build: carolStation, level: 0.65 });

/** One timer for every track (stations + egg cues). */
class Scheduler {
  constructor(eng) {
    this.eng = eng;
    this.tracks = new Set();
    setInterval(() => { if (!this.eng.ready || this.eng.ctx.state !== 'running') return; const until = this.eng.now + 0.16; for (const t of this.tracks) t.pump(until); }, 25);
  }
  add(t) { this.tracks.add(t); return t; }
}

// --- instruments ----------------------------------------------------------------------------------------
/** A drum kit on its own bus (level = how hard the rhythm section drives the mix). */
class Kit {
  constructor(eng, out, level = 1) {
    this.eng = eng;
    const ctx = eng.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = level * 0.4; // (the voices are full-scale; level 1 = sits up front in the mix)
    this.out.connect(out);
    this.punch = ctx.createWaveShaper(); // a touch of saturation gives the kick its knock
    this.punch.curve = eng.curve(1.6);
    this.punch.connect(this.out);
  }
  noise(t, dur, type, freq, q, gain, attack = 0.001, dest = this.out) {
    const ctx = this.eng.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.eng.noiseBuf; // the shared, pre-generated white noise
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
  }
  /** Punchy kick: sine + triangle body dropping 150 → 45 Hz in 80 ms, with a beater click. */
  kick(t, gain = 1) {
    const ctx = this.eng.ctx;
    for (const [type, lvl] of [['sine', 0.9], ['triangle', 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.08);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * lvl, t + 0.002);
      g.gain.exponentialRampToValueAtTime(gain * lvl * 0.45, t + 0.11);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      o.connect(g).connect(this.punch);
      o.start(t);
      o.stop(t + 0.45);
    }
    this.noise(t, 0.014, 'highpass', 2500, 0.7, gain * 0.32);
  }
  /** Snappy snare: a 180 Hz thump plus a 1.5 kHz band-passed noise burst and a little wire sizzle. */
  snare(t, gain = 1) {
    const ctx = this.eng.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain * 0.55, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.15);
    this.noise(t, 0.2, 'bandpass', 1500, 0.8, gain * 0.7);
    this.noise(t, 0.09, 'highpass', 5000, 0.7, gain * 0.25);
  }
  /** Crisp hi-hat: noise high-passed above 7 kHz (open = a longer tail). */
  hat(t, gain = 0.3, open = false) {
    this.noise(t, open ? 0.3 : 0.05, 'highpass', 7600, 0.9, gain);
    this.noise(t, open ? 0.22 : 0.035, 'bandpass', 10500, 1.2, gain * 0.5);
  }
  ride(t, gain = 0.2) { this.noise(t, 0.45, 'bandpass', 8200, 2.5, gain); this.noise(t, 0.08, 'highpass', 9000, 0.8, gain * 0.6); }
  crash(t, gain = 0.35) { this.noise(t, 1.4, 'highpass', 5200, 0.6, gain, 0.003); }
  clap(t, gain = 0.5) { for (const d of [0, 0.011, 0.022]) this.noise(t + d, 0.1 + d, 'bandpass', 1250, 0.9, gain); }
}

/** Guitar amp: tight low cut → warm soft-clipping overdrive → 3.2 kHz cabinet low-pass (24 dB/oct). */
class Amp {
  constructor(eng, out, { drive = 3, level = 1, cab = 3200, honk = 900, honkGain = 3, honkQ = 0.8 } = {}) {
    const ctx = eng.ctx;
    this.eng = eng;
    this.input = ctx.createGain();
    this.input.gain.value = 1;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 85;
    const ws = ctx.createWaveShaper();
    ws.curve = eng.curve(drive);
    ws.oversample = '4x';
    const cab1 = ctx.createBiquadFilter(), cab2 = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), post = ctx.createGain();
    cab1.type = cab2.type = 'lowpass';
    cab1.frequency.value = cab2.frequency.value = cab;
    cab1.Q.value = 0.7; cab2.Q.value = 0.5;
    mid.type = 'peaking'; mid.frequency.value = honk; mid.Q.value = honkQ; mid.gain.value = honkGain; // a bit of speaker honk (the Chicago midrange)
    post.gain.value = level / Math.max(1, Math.sqrt(drive));
    this.input.connect(hp).connect(ws).connect(cab1).connect(cab2).connect(mid).connect(post).connect(out);
  }
  /**
   * One plucked string: two detuned saws with a pick-bright filter that settles; muted = palm-muted thud.
   * `slide` bends up into the note from that many semitones below over `glide` seconds (a blue note);
   * `type` picks the waveform (square for a cupped harmonica).
   */
  note(t, f, dur, { gain = 0.1, bright = 3600, muted = false, vibrato = 0, bendFrom = 0, slide = 0, glide = 0.1, type = 'sawtooth' } = {}) {
    const ctx = this.eng.ctx, flt = ctx.createBiquadFilter(), g = ctx.createGain();
    flt.type = 'lowpass';
    flt.Q.value = muted ? 1.2 : 0.8;
    const b0 = muted ? 1100 : bright, b1 = muted ? 320 : bright * 0.38;
    flt.frequency.setValueAtTime(b0, t);
    flt.frequency.exponentialRampToValueAtTime(b1, t + (muted ? 0.05 : 0.3));
    const len = muted ? Math.min(dur, 0.085) : dur;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(gain * (muted ? 0.25 : 0.6), t + (muted ? 0.05 : 0.2));
    g.gain.setValueAtTime(gain * (muted ? 0.25 : 0.6), t + Math.max(0.06, len - 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.07);
    flt.connect(g).connect(this.input);
    let lfo = null, lg = null;
    if (vibrato) { // subtle finger vibrato, easing in after the attack
      lfo = ctx.createOscillator(); lg = ctx.createGain();
      lfo.frequency.value = 5.4;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(vibrato, t + Math.min(0.25, len * 0.5));
      lfo.connect(lg);
      lfo.start(t); lfo.stop(t + len + 0.1);
    }
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = type;
      if (bendFrom) { o.frequency.setValueAtTime(f * 2 ** (-bendFrom / 12), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.09); }
      else if (slide) { o.frequency.setValueAtTime(f * 2 ** (-slide / 12), t); o.frequency.exponentialRampToValueAtTime(f, t + glide); }
      else o.frequency.setValueAtTime(f, t);
      o.detune.value = det;
      if (lg) lg.connect(o.detune);
      o.connect(flt);
      o.start(t);
      o.stop(t + len + 0.1);
    }
  }
  /** A strum: the chord's notes a few ms apart, low → high (down) or high → low (up). */
  strum(t, notes, dur, opts = {}, { stagger = 0.012, up = false } = {}) {
    const order = up ? [...notes].reverse() : notes;
    order.forEach((n, i) => this.note(t + i * stagger * (0.85 + Math.random() * 0.3), hz(n), dur - i * stagger, opts));
  }
}

/**
 * Karplus–Strong plucked strings: each note is a short white-noise burst (the pick) into a feedback DelayNode
 * tuned to 1/f, with a lowpass in the loop (the string losing its top end as it rings) and a loop gain set from
 * how long the note should ring. The strings go through a soft-clipping WaveShaper and a ~2.2 kHz cabinet
 * (highpass + two lowpasses + a mid bump), so they sound like a real amp rather than a synth. (Web Audio's
 * minimum delay in a feedback loop is one 128-frame block, ~2.7 ms: fine up to ~370 Hz — guitar power chords and
 * bass sit well below that.)
 */
class PluckGuitar {
  constructor(eng, out, { drive = 4, level = 1, cab = 2200, low = 95 } = {}) {
    const ctx = eng.ctx;
    this.eng = eng;
    this.input = ctx.createGain();
    const hp = ctx.createBiquadFilter(), pre = ctx.createBiquadFilter(), ws = ctx.createWaveShaper(), c1 = ctx.createBiquadFilter(), c2 = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), post = ctx.createGain();
    hp.type = 'highpass'; hp.frequency.value = low;
    pre.type = 'lowpass'; pre.frequency.value = cab * 1.15; pre.Q.value = 0.6; // the pick's hiss stays out of the fuzz
    ws.curve = eng.curve(drive); // soft clip
    ws.oversample = '4x';
    c1.type = c2.type = 'lowpass';
    c1.frequency.value = cab; c1.Q.value = 0.9; // the cabinet: rolls off hard above ~2.2 kHz…
    c2.frequency.value = cab; c2.Q.value = 0.6;
    mid.type = 'peaking'; mid.frequency.value = cab * 0.5; mid.Q.value = 0.9; mid.gain.value = 3.5; // …with a speaker-cone honk below it
    post.gain.value = level / Math.max(1, Math.sqrt(drive));
    this.input.connect(hp).connect(pre).connect(ws).connect(c1).connect(c2).connect(mid).connect(post).connect(out);
  }

  /** One plucked string at frequency f, ringing for `dur` s (muted: a short palm-muted chug). */
  pluck(t, f, dur, { gain = 0.5, muted = false, ring = 2.4, damp = 3400 } = {}) {
    const ctx = this.eng.ctx, len = muted ? Math.min(dur, 0.11) : dur;
    const src = ctx.createBufferSource(), burst = ctx.createGain(), delay = ctx.createDelay(0.1), loop = ctx.createBiquadFilter(), fb = ctx.createGain(), env = ctx.createGain();
    const cut = muted ? 900 : damp;
    // (a lowpass's Q is in dB here: −6 dB = no resonant bump, so the loop's gain never tops 1 at any frequency)
    loop.type = 'lowpass'; loop.frequency.value = cut; loop.Q.value = -6;
    // tune: one period, less the loop filter's own little delay; never below one render block
    delay.delayTime.value = Math.max(128 / ctx.sampleRate, 1 / f - 0.2 / cut);
    // loop gain from the ring time (to −40 dB): long for open chords, very short for palm mutes
    fb.gain.setValueAtTime(10 ** (-2 / (f * (muted ? 0.09 : ring))), t);
    fb.gain.setValueAtTime(0, t + len + 0.06); // then the string is let go
    // the pick: a few ms of noise (one to two periods), a touch softer when muted
    src.buffer = this.eng.noiseBuf;
    const pick = Math.max(0.003, Math.min(0.012, 1.5 / f));
    burst.gain.setValueAtTime(muted ? gain * 0.7 : gain, t);
    burst.gain.setValueAtTime(0, t + pick);
    env.gain.setValueAtTime(1, t);
    env.gain.setValueAtTime(1, t + Math.max(0.02, len - 0.04));
    env.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.05);
    src.connect(burst).connect(delay);
    delay.connect(loop).connect(fb).connect(delay);
    delay.connect(env).connect(this.input);
    src.start(t, Math.random() * 1.5);
    src.stop(t + pick + 0.01);
    // let the loop go once it's silent (the feedback cycle would otherwise keep the nodes alive)
    const ms = (t + len + 0.25 - ctx.currentTime) * 1000;
    setTimeout(() => { for (const n of [src, burst, delay, loop, fb, env]) n.disconnect(); }, Math.max(50, ms));
  }

  /** A strum: the chord's strings a few ms apart, low → high (down) or high → low (up). */
  strum(t, notes, dur, opts = {}, { stagger = 0.008, up = false } = {}) {
    const order = up ? [...notes].reverse() : notes;
    order.forEach((n, i) => this.pluck(t + i * stagger * (0.85 + Math.random() * 0.3), hz(n), dur - i * stagger, opts));
  }
}

// --- stations --------------------------------------------------------------------------------------------
function bluesStation(eng, out) {
  const ctx = eng.ctx;
  const chain = ctx.createBiquadFilter();
  chain.type = 'lowpass';
  chain.frequency.value = 5200;
  chain.Q.value = 0.6;
  chain.connect(out);
  const kit = new Kit(eng, chain, 0.78); // the kit sits back: the tune is the point
  // Chicago amps: the overdrive (WaveShaper) runs into a midrange band of 1.2–2.2 kHz before the speaker
  // takes the top off — a pushed tube amp, with the same chain standing in for a cupped harmonica
  const rhythm = new Amp(eng, chain, { drive: 3.4, level: 0.9, cab: 3400, honk: 1300, honkGain: 4.5, honkQ: 0.9 });
  const lead = new Amp(eng, chain, { drive: 4.5, level: 1.15, cab: 4600, honk: 1800, honkGain: 7, honkQ: 1.15 });
  const medley = makeMedley(TUNES, 2); // two choruses of each tune, then round again
  const room = (s, n) => { for (let k = 0; k < n; k++) if (medley.notes.has(s + k)) return false; return true; };
  // one electric lead note: the blue notes are slid up into, long notes get the finger vibrato
  const lick = (t, n, len, dur, gain = 0.17) => lead.note(t, hz(n), dur * Math.max(0.5, len) * 0.98, {
    gain, bright: 3600,
    slide: isBlueNote(n) ? (n % 3 === 0 ? 2 : 1) : 0, glide: 0.12,
    vibrato: len >= 3 ? 18 : 0,
  });
  let hiss = null;
  return {
    name: 'MAXWELL STREET BLUES FM', out: chain,
    track: new Track(eng, {
      bpm: 90, perBeat: 2, swing: 0.33, randomStart: 120, // a heavy shuffle: long-short 8ths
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
        const { tune, deg } = medley.bars[bar % medley.len];
        const root = chordRoot(tune, deg), beat = i >> 1, off = i & 1;
        const abs = (bar % medley.len) * 8 + i;
        // drums: kick on 1 & 3, snare hard on 2 & 4, ride on the beat, hat on the swung off-beat
        if (beat === 1 || beat === 3) kit.snare(t, 0.6);
        if (!off) {
          if (beat === 0 || beat === 2) kit.kick(t, 0.9);
          kit.ride(t, 0.1);
        } else {
          kit.hat(t, 0.07);
          if (beat === 3 && Math.random() < 0.12) kit.snare(t, 0.1); // a ghost note into the turnaround
        }
        // walking bass: root, 3rd, 5th, then a half-step into the next bar's root
        if (!off) {
          const next = medley.bars[(bar + 1) % medley.len];
          const f = beat === 3 ? chordRoot(next.tune, next.deg) - 1 : root + [0, 4, 7][beat];
          eng.tone(chain, t, hz(f), dur * 1.7, { type: 'triangle', gain: 0.19, release: 0.06 });
        } else if (beat === 1) eng.tone(chain, t, hz(root + 12), dur, { type: 'triangle', gain: 0.05 });
        // the rhythm guitar's boogie: root + 5th on the beat, root + 6th on the swung off-beat (under the lead)
        rhythm.strum(t, [root + 12, root + (off ? 21 : 19)], dur * (off ? 0.85 : 1.75), { gain: off ? 0.018 : 0.026, bright: off ? 2100 : 2500 }, { stagger: 0.011, up: !!off });
        // electric piano in the gaps, pushing the changes with a 9th chord
        if ((beat === 1 || beat === 3) && !off && Math.random() < 0.2) for (const n of chordVoicing(tune, deg)) eng.ep(chain, t, hz(n), 0.28, 0.008);
        // the tune — the call…
        for (const ev of medley.notes.get(abs) ?? []) lick(t, ev.n, ev.len, dur);
        // …and a short answering lick wherever the call leaves room, at the end of every fourth bar
        if (bar % 4 === 3 && i === 4 && room(abs, 4)) {
          const sc = bluesScale(tune);
          let at = t, idx = sc.length - 2;
          for (let k = 0, n = 2 + Math.floor(Math.random() * 2); k < n; k++, idx--) {
            lick(at, sc[Math.max(0, Math.min(sc.length - 1, idx))], 2, dur, 0.12);
            at += dur * 2 * (0.9 + Math.random() * 0.2);
          }
        }
        if (Math.random() < 0.3) eng.hit(chain, t + Math.random() * dur, { gain: 0.03 + Math.random() * 0.04, decay: 0.006, freq: 3500, q: 0.4 }); // crackle
      },
    }),
  };
}

function houseStation(eng, out) {
  const kit = new Kit(eng, out, 1.25);
  const ACID = [0, null, 12, 0, null, 3, 0, 15, 0, null, 12, 10, 0, 7, null, 12];
  const ACID2 = [0, 0, null, 12, 0, 3, null, 10, 0, null, 7, 12, 0, 15, 12, null];
  const ACCENT = new Set([0, 7, 10, 13]);
  const STABS = [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [52, 55, 59, 62]]; // Am7 · Fmaj7 · Dm7 · Em7
  let last = null;
  return {
    name: 'WAREHOUSE JAMS FM', out,
    track: new Track(eng, {
      bpm: 122, perBeat: 4, randomStart: 64,
      step(t, i, bar, dur) {
        if (i % 4 === 0) kit.kick(t, 1);
        if (i % 4 === 2) kit.hat(t, 0.26, true);
        else if (i % 2 === 1) kit.hat(t, 0.11);
        if (i === 4 || i === 12) kit.clap(t, 0.42);
        if (i === 0 && bar % 8 === 0) kit.crash(t, 0.22);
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
  chain.frequency.value = 7000;
  chain.connect(out);
  const kit = new Kit(eng, chain, 1.3);
  // Karplus–Strong strings: a crunchy guitar through the cabinet, and a clean-ish picked bass
  const gtr = new PluckGuitar(eng, chain, { drive: 6, level: 0.95, cab: 2200 });
  const bass = new PluckGuitar(eng, chain, { drive: 1.6, level: 1.1, cab: 900, low: 40 });
  const CHORDS = [[50, 57, 62], [45, 52, 57], [47, 54, 59], [43, 50, 55]]; // D5 · A5 · B5 · G5 power chords
  return {
    name: 'WICKER PARK BEATS', out: chain, parts: { gtr, bass }, // (parts: for level checks)
    track: new Track(eng, {
      bpm: 130, perBeat: 4, randomStart: 64,
      step(t, i, bar, dur) {
        // a driving beat
        if (i === 0 || i === 6 || i === 8 || i === 10) kit.kick(t, i === 6 ? 0.75 : 1);
        if (i === 4 || i === 12) kit.snare(t, 0.95);
        if (i % 2 === 0) kit.hat(t, i % 4 === 0 ? 0.2 : 0.13);
        if (i === 0 && bar % 4 === 0) kit.crash(t, 0.3);
        if (i % 2) return;
        // guitar: open ringing power chords on 1 and 3, tight palm-muted 8th strums between (down-up, and a push at
        // the end of every 4th bar)
        const ch = CHORDS[bar % 4], e = i / 2, open = e === 0 || e === 4 || (bar % 4 === 3 && e >= 6);
        if (open) gtr.strum(t, ch, dur * 3.6, { gain: 0.45, ring: 2.6, damp: 3000 }, { stagger: 0.007 });
        else gtr.strum(t, ch.slice(0, 2), 0.1, { gain: 0.5, muted: true }, { stagger: 0.005, up: e % 2 === 1 });
        // picked bass on the root, every 8th
        bass.pluck(t, hz(ch[0] - 12), dur * 1.7, { gain: 0.55, ring: 0.9, damp: 1400 });
      },
    }),
  };
}

// --- easter-egg cues --------------------------------------------------------------------------------------
/**
 * The singers: a jump-blues band on the same five public-domain tunes — a brisk 144 BPM shuffle with
 * a walking bass and the snare hard on 2 and 4, brass stabs on the off-beats (filtered saws with a
 * brass envelope), an overdriven electric lead sliding into the blue notes and harmonica fills in the
 * gaps. The whole band runs through a low-pass curtain that Music.update opens as the player comes
 * closer, so it is a dull thump from down the street and bright at the kerb.
 */
function jumpBluesCue(eng, out) {
  const ctx = eng.ctx;
  const curtain = ctx.createBiquadFilter(); // the venue's distance curtain
  curtain.type = 'lowpass';
  curtain.frequency.value = 14000;
  curtain.Q.value = 0.6;
  curtain.connect(out);
  const kit = new Kit(eng, curtain, 0.75);
  const lead = new Amp(eng, curtain, { drive: 4, level: 1, cab: 3400, honk: 1200, honkGain: 4 }); // electric lead
  const harp = new Amp(eng, curtain, { drive: 7, level: 0.85, cab: 4000, honk: 1900, honkGain: 6, honkQ: 1.2 }); // cupped harp
  const medley = makeMedley(TUNES, 1); // one brisk chorus of each
  const stub = (t, deg, tune, dur) => {
    for (const n of chordVoicing(tune, deg)) eng.saw(curtain, t, hz(n), dur * 0.9, { gain: 0.026, cutoff: 480, peak: 3400, decay: 0.16, voices: 2, detune: 11 });
  };
  return {
    track: new Track(eng, {
      bpm: 144, perBeat: 2, swing: 0.28,
      step(t, i, bar, dur) {
        const { tune, deg } = medley.bars[bar % medley.len];
        const root = chordRoot(tune, deg), beat = i >> 1, off = i & 1;
        const abs = (bar % medley.len) * 8 + i;
        // a brisk shuffle: kick on 1 & 3, the snare backbeat hard on 2 & 4, hats right through
        if (!off && (beat === 0 || beat === 2)) kit.kick(t, 0.95);
        if (beat === 1 || beat === 3) kit.snare(t, 0.7);
        kit.hat(t, off ? 0.06 : 0.1);
        if (i === 0 && bar % medley.len === 0) kit.crash(t, 0.24);
        // walking bass under every beat, a half-step in on the fourth
        if (!off) {
          const next = medley.bars[(bar + 1) % medley.len];
          const f = beat === 3 ? chordRoot(next.tune, next.deg) - 1 : root + [0, 4, 7][beat];
          eng.tone(curtain, t, hz(f), dur * 1.5, { type: 'triangle', gain: 0.19, release: 0.05 });
        }
        // brass stabs on the off-beats of 2 and 4
        if (off && (beat === 1 || beat === 3)) stub(t, deg, tune, dur);
        // the tune, the blue notes slid into
        for (const ev of medley.notes.get(abs) ?? []) lead.note(t, hz(ev.n), dur * Math.max(0.5, ev.len) * 0.96, {
          gain: 0.15, bright: 3400, slide: isBlueNote(ev.n) ? 1 : 0, glide: 0.09, vibrato: ev.len >= 3 ? 14 : 0,
        });
        // a harmonica fill in the gap between the phrases
        if (i === 4 && !medley.notes.has(abs) && !medley.notes.has(abs + 1)) {
          const sc = bluesScale(tune);
          harp.note(t, hz(sc[Math.floor(Math.random() * sc.length)]), dur * 2.4, { gain: 0.09, type: 'square', bright: 3000, slide: 2, glide: 0.1, vibrato: 16 });
        }
      },
    }),
    filter: curtain,
  };
}

/**
 * The parade: an upbeat 128 BPM 1960s rock-and-roll groove (I–IV–V in D) — heavy kick on 1 & 3, a loud
 * snappy snare on 2 & 4, driving 8th hats, a bouncing bassline, chunky overdriven guitar stabs on the
 * off-beats, a swirling organ and a bright horn riff on top. The riff is original.
 */
function paradeCue(eng, out) {
  const ctx = eng.ctx;
  const kit = new Kit(eng, out, 1.35);
  const gtr = new Amp(eng, out, { drive: 5, level: 0.95 });
  // organ bus with a gentle tremolo (a spinning-speaker wobble)
  const organ = ctx.createGain(), trem = ctx.createOscillator(), tg = ctx.createGain();
  organ.gain.value = 0.8;
  trem.frequency.value = 6.2; tg.gain.value = 0.18;
  trem.connect(tg).connect(organ.gain);
  trem.start();
  organ.connect(out);
  const organChord = (t, notes, dur, gain = 0.022) => {
    for (const n of notes) for (const [mul, lvl] of [[1, 1], [2, 0.6], [3, 0.25], [4, 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz(n) * mul;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * lvl, t + 0.012);
      g.gain.setValueAtTime(gain * lvl, t + dur - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
      o.connect(g).connect(organ);
      o.start(t); o.stop(t + dur + 0.1);
    }
  };
  const ROOT = { D: 38, G: 43, A: 45 };
  const GTR = { D: [50, 57, 62, 66], G: [43, 50, 55, 59], A: [45, 52, 57, 61] };
  const ORG = { D: [62, 66, 69], G: [62, 67, 71], A: [61, 64, 69] };
  const RIFF = [
    [[0, 69, 2], [2, 74, 2], [4, 78, 3], [7, 76, 1], [8, 74, 2], [10, 71, 2], [12, 74, 2], [14, 79, 2]], // over D – G
    [[0, 76, 3], [3, 73, 1], [4, 76, 2], [6, 81, 6], [12, 79, 1], [13, 78, 1], [14, 76, 2]], // over A
  ];
  return new Track(eng, {
    bpm: 128, perBeat: 4,
    step(t, i, bar, dur) {
      const half = bar % 2, chord = half === 0 ? (i < 8 ? 'D' : 'G') : 'A';
      // drums
      if (i === 0 || i === 8) kit.kick(t, 1.05);
      if (half === 1 && i === 14) kit.kick(t, 0.6); // the pickup back to the I
      if (i === 4 || i === 12) kit.snare(t, 1.0);
      if (i % 2 === 0) kit.hat(t, i % 4 === 0 ? 0.22 : 0.15, half === 1 && i === 14);
      if (i === 0 && bar % 4 === 0) kit.crash(t, 0.3);
      if (i % 2) return;
      const e = i / 2;
      // a bouncing bassline: root – 3rd – 5th – 6th under each two-beat chord, up and back down under the V
      const off = half === 0 ? [0, 4, 7, 9][e % 4] : [0, 4, 7, 9, 12, 9, 7, 4][e];
      eng.saw(out, t, hz(ROOT[chord] + off), dur * 1.8, { gain: 0.15, cutoff: 420, peak: 1300, decay: 0.08 });
      // chunky overdriven guitar stabs on the off-beats
      if (e % 2 === 1) gtr.strum(t, GTR[chord], dur * 1.3, { gain: 0.045, bright: 3200 }, { stagger: 0.008, up: e === 7 });
      // the organ holds each chord
      if (i === 0 || (half === 0 && i === 8)) organChord(t, ORG[chord], dur * (half === 0 ? 8 : 16) * 0.97);
      // horns: the riff for two bars, then punchy off-beat stabs for two
      if (bar % 4 < 2) {
        for (const [at, n, len] of RIFF[half]) if (at === i || at === i + 1) {
          const tt = at === i ? t : t + dur;
          eng.saw(out, tt, hz(n), dur * len * 0.95, { gain: 0.055, cutoff: 900, peak: 3400, decay: 0.25, voices: 2, detune: 9 });
          eng.saw(out, tt, hz(n - 12), dur * len * 0.95, { gain: 0.03, cutoff: 700, peak: 2400, decay: 0.25, voices: 2, detune: 9 });
        }
      } else if (e % 2 === 1) for (const n of ORG[chord]) eng.saw(out, t, hz(n + 12), dur * 0.9, { gain: 0.03, cutoff: 900, peak: 3600, decay: 0.15, voices: 2, detune: 10 });
    },
  });
}

/**
 * The Bucket Boys: a syncopated street groove on upside-down plastic buckets, 110 BPM on a 16th grid.
 * Two voices: a hollow bucket thud (a pitched knock that drops into a soft body, with a stick slap on
 * the plastic and a short ring inside the pail) and a bright rim click. Two bars, then round again.
 */
function bucketCue(eng, out) {
  const ctx = eng.ctx;
  const bus = ctx.createGain();
  const drive = ctx.createWaveShaper(), lp = ctx.createBiquadFilter();
  drive.curve = eng.curve(1.8); // a little grit, like sticks on plastic
  lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.4;
  bus.connect(drive).connect(lp).connect(out);
  const thud = (t, gain = 1, f = 98) => {
    eng.tone(bus, t, f, 0.13, { type: 'sine', gain: gain * 0.5, attack: 0.002, release: 0.09, glideTo: f * 0.6 });
    eng.tone(bus, t, f * 2.1, 0.05, { type: 'triangle', gain: gain * 0.16, release: 0.04 });
    eng.hit(bus, t, { gain: gain * 0.2, decay: 0.05, freq: 700, q: 1.4 }); // the stick landing on the lid
    eng.hit(bus, t, { gain: gain * 0.07, decay: 0.16, type: 'bandpass', freq: 1150, q: 4 }); // the hollow of the pail
  };
  const rim = (t, gain = 0.5) => {
    eng.hit(bus, t, { gain: gain * 0.6, decay: 0.028, type: 'highpass', freq: 2400, q: 0.8 });
    eng.tone(bus, t, 1240, 0.035, { type: 'triangle', gain: gain * 0.14, release: 0.03 });
  };
  const THUDS = [
    [[0, 1.0], [3, 0.6], [6, 0.75], [10, 0.55], [12, 0.85]],
    [[0, 0.95], [2, 0.5], [5, 0.7], [8, 0.6], [11, 0.8], [14, 0.5]],
  ];
  const RIMS = [
    [[2, 0.4], [4, 0.3], [7, 0.45], [9, 0.3], [11, 0.5], [14, 0.35], [15, 0.55]],
    [[1, 0.3], [3, 0.45], [6, 0.3], [9, 0.5], [12, 0.35], [13, 0.4], [15, 0.6]],
  ];
  return new Track(eng, {
    bpm: 110, perBeat: 4, beatsPerBar: 4,
    step(t, i, bar, dur) {
      const k = bar % 2;
      for (const [at, g] of THUDS[k]) if (at === i) {
        thud(t, g, at === 0 ? 92 : 100 + (at % 3) * 4);
        if (k === 0 && at === 6) thud(t + dur * 0.5, 0.28, 120); // a quick hand-off tap
      }
      for (const [at, g] of RIMS[k]) if (at === i) rim(t, g);
      if (k === 1 && i === 15) thud(t + dur * 0.5, 0.3, 132); // the turnaround into bar one
      if (Math.random() < 0.1) rim(t + dur * 0.5, 0.16); // the odd loose stick
    },
  });
}

/**
 * Movies in the Park: a soft, slow soundtrack drifting over the lawn — warm triangle pads through a
 * C maj7 · A m7 · F maj7 · G sus4 cycle, a quiet sine bass and an electric-piano melody (original).
 */
function movieCue(eng, out) {
  const CHORDS = [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 48, 50, 55]];
  const MEL = [[0, 76, 2], [2, 74, 1], [3, 72, 1], [4, 72, 3], [8, 69, 2], [10, 71, 1], [11, 72, 1], [12, 74, 3.5]];
  return new Track(eng, {
    bpm: 66, perBeat: 1, beatsPerBar: 16, // four bars of 4/4 per loop
    step(t, i, bar, dur) {
      if (i % 4 === 0) {
        const ch = CHORDS[i / 4];
        for (const n of ch) eng.tone(out, t, hz(n), dur * 4, { type: 'triangle', gain: 0.026, attack: 0.6, release: 1.1 });
        eng.tone(out, t, hz(ch[0] - 12), dur * 4, { type: 'sine', gain: 0.07, attack: 0.25, release: 0.8 });
      }
      for (const [at, n, len] of MEL) if (at === i && bar % 2 === 0) eng.ep(out, t, hz(n), dur * len, 0.05);
      if (bar % 2 === 1 && i % 2 === 0) eng.ep(out, t, hz(CHORDS[Math.floor(i / 4)][(i / 2) % 4] + 12), dur * 1.6, 0.03); // answering arpeggio
    },
  });
}

// --- the radio + cues ---------------------------------------------------------------------------------------
export class Music {
  constructor(eng, { onLabel } = {}) {
    this.eng = eng;
    this.onLabel = onLabel;
    this.index = Number(localStorage.getItem('cs-radio') ?? 0); // -1 = Off
    if (!(this.index >= -1 && this.index < STATIONS.length)) this.index = 0;
    this.duck = 1;
    eng.onReady(() => this.init());
  }

  init() {
    const eng = this.eng, sched = (this.sched = new Scheduler(eng));
    const mk = (fn, level = 1) => { const g = eng.ctx.createGain(); g.gain.value = 0; g.connect(eng.music); const s = fn(eng, g); s.gain = g; s.level = level; sched.add(s.track); return s; };
    this.stations = STATIONS.map((d) => mk(d.build, d.level));
    const cue = (fn, k = 1) => { const g = eng.ctx.createGain(); g.gain.value = 0; g.connect(eng.eggs); const made = fn(eng, g); const tr = sched.add(made.track ?? made); return { g, tr, level: 0, k, filter: made.filter, hz: 0 }; };
    // (lolla: the Wicker Park Beats station itself, bleeding out of the festival stage's PA, loud)
    // (chatter: the voiced crowd for the busy outdoor places — the Riverwalk and Clark St patios, the park
    // by Cloud Gate and Taste of Chicago — all year, from the same crowdBabbleCue as December's market)
    this.cues = { singers: cue(jumpBluesCue), parade: cue(paradeCue, 0.6), bucketBoys: cue(bucketCue, 0.9), movie: cue(movieCue, 0.8), chatter: cue(crowdBabbleCue, 1.2), lolla: cue((e, out) => indieStation(e, out).track, 1.25) };
    if (HOLIDAYS) { // December: the carols in the street, and the crowd round the market and the rink
      this.cues.christmas = cue(carolStation, 0.85);
      this.cues.crowd = cue(crowdBabbleCue, 0.9);
    }
    this.cueList = Object.entries(this.cues);
    this.apply(false);
  }

  get name() { return this.index < 0 ? 'OFF' : STATIONS[this.index].name; }

  /** Turn the dial: Blues → House → Indie → (Christmas) → Off → … */
  next() {
    this.index = this.index >= STATIONS.length - 1 ? -1 : this.index + 1;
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

  /**
   * Per frame: proximity levels (0…1) for the egg cues; the radio ducks under them. `paused` fades the
   * world cues out (and stops them) while the game is paused. The Christmas zone stays silent while its
   * own station is on the dial, so the same carol never plays twice out of step.
   */
  update(levels, paused = false) {
    if (!this.cues) return;
    const now = this.eng.now, carolOnDial = HOLIDAYS && this.index === 3;
    let loud = 0;
    for (const [id, c] of this.cueList) {
      const v = paused || (id === 'christmas' && carolOnDial) ? 0 : levels[id] ?? 0;
      loud = Math.max(loud, v);
      if (v > 0.01 && !c.tr.running) c.tr.start();
      if (v <= 0.005 && c.tr.running && c.level <= 0.01) c.tr.stop();
      if (Math.abs(v - c.level) > 0.01) { c.g.gain.setTargetAtTime(v * c.k, now, 0.4); c.level = v; }
      // a cue with a distance curtain (the singers' band): its top end opens up as you get closer
      if (c.filter) {
        const open = 620 + 13800 * v * v;
        if (Math.abs(open - c.hz) > 80) { c.filter.frequency.setTargetAtTime(open, now, 0.5); c.hz = open; }
      }
    }
    const duck = 1 - 0.75 * loud;
    if (Math.abs(duck - this.duck) > 0.02) {
      this.duck = duck;
      const s = this.stations[this.index];
      if (s) s.gain.gain.setTargetAtTime(s.level * duck, now, 0.3);
    }
  }
}
