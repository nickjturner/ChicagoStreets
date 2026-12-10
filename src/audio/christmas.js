// christmas.js — December's holiday sound, all synthesised with the Web Audio API (no audio files):
// CHICAGO CHRISTMAS RADIO and the Christkindlmarket / ice-rink crowd.
//
// The station plays public-domain carols — Jingle Bells, Deck the Halls, Silent Night, We Wish You a
// Merry Christmas, Joy to the World, O Come, All Ye Faithful, Hark! The Herald Angels Sing and The First
// Noel — four bars each, eight carols round and round (about two minutes a time). There is no rhythm section at all: no kit, no
// sleigh bells, nothing struck on the beat. The melody is a warm, sustained organ/choir blend (two
// gently detuned triangles with a soft sine an octave up ringing behind them), every note swelling in
// over ~0.16 s and fading out slowly, so the tune flows instead of stepping. Under it sit a soft chord
// pad and a sine bass with long swells, and a quiet low-passed hall echo hangs each note on. The tempo
// is slow (66 BPM) to keep it peaceful. The pad follows each carol's own little chord progression.
//
// The crowd is not a hiss, and it is not made of noise either: each of a dozen persistent "voices" is a
// sawtooth at a bright human pitch (150–190 Hz, or 230–330 Hz) through two vowel formant filters (the first
// around 450–750 Hz, the second around 1100–2000 Hz), so it sounds like a muffled voice, not a puff of
// air. The voices talk in phrases of two to four slurred syllables with long pauses between, each with
// its own pitch, formants, pan and cadence. Nothing is allocated per syllable; only filter frequencies,
// one pitch and one envelope gain are moved on the audio clock.
import { Track } from './track.js';
import { hz } from './engine.js';

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** MIDI note number for a name like 'F#4'. */
function midi(name) {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  return 12 * (Number(m[3]) + 1) + SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
/** [note, length in eighth notes] */
const E = (name, eighths) => [name, eighths];

// Four bars of each carol (32 eighths), with the chord root under each bar.
const SONGS = [
  {
    chords: ['C', 'C', 'F', 'G'], // Jingle Bells
    notes: [
      E('E4', 1), E('E4', 1), E('E4', 2), E('E4', 1), E('E4', 1), E('E4', 2),
      E('E4', 1), E('G4', 1), E('C4', 1), E('D4', 1), E('E4', 4),
      E('F4', 1), E('F4', 1), E('F4', 1), E('F4', 1), E('F4', 1), E('E4', 1), E('E4', 1), E('E4', 1),
      E('E4', 1), E('D4', 1), E('D4', 1), E('E4', 1), E('D4', 2), E('G4', 2),
    ],
  },
  {
    chords: ['F', 'F', 'C', 'F'], // Deck the Halls
    notes: [
      E('F4', 1), E('F4', 1), E('G4', 1), E('A4', 1), E('A4', 1), E('G4', 1), E('F4', 1), E('E4', 1),
      E('D4', 1), E('D4', 1), E('E4', 1), E('F4', 1), E('F4', 1), E('E4', 1), E('E4', 2),
      E('D4', 1), E('D4', 1), E('E4', 1), E('F4', 1), E('F4', 1), E('E4', 1), E('E4', 2),
      E('D4', 1), E('D4', 1), E('E4', 1), E('F4', 1), E('F4', 1), E('E4', 1), E('E4', 2),
    ],
  },
  {
    chords: ['C', 'C', 'G', 'C'], // Silent Night
    notes: [
      E('G4', 2), E('A4', 1), E('G4', 1), E('E4', 4),
      E('G4', 2), E('A4', 1), E('G4', 1), E('E4', 4),
      E('D5', 2), E('D5', 1), E('B4', 1), E('G4', 4),
      E('A4', 2), E('A4', 1), E('C5', 1), E('B4', 4),
    ],
  },
  {
    chords: ['G', 'G', 'D', 'G'], // We Wish You a Merry Christmas
    notes: [
      E('D4', 1), E('D4', 1), E('G4', 1), E('G4', 1), E('A4', 1), E('G4', 1), E('F#4', 1), E('E4', 1),
      E('D4', 1), E('D4', 1), E('G4', 1), E('G4', 1), E('A4', 1), E('G4', 1), E('F#4', 1), E('E4', 1),
      E('D4', 1), E('D4', 1), E('G4', 1), E('G4', 1), E('A4', 1), E('G4', 1), E('F#4', 1), E('E4', 1),
      E('G4', 1), E('G4', 1), E('A4', 1), E('G4', 1), E('F#4', 1), E('E4', 1), E('D4', 2),
    ],
  },
  {
    chords: ['C', 'C', 'G', 'C'], // Joy to the World: the scale running down, then up to "King"
    notes: [
      E('C5', 2), E('B4', 2), E('A4', 2), E('G4', 2),
      E('F4', 2), E('E4', 2), E('D4', 2), E('C4', 2),
      E('G4', 2), E('A4', 2), E('B4', 2), E('C5', 2),
      E('G4', 1), E('G4', 1), E('F4', 1), E('E4', 1), E('D4', 2), E('C4', 2),
    ],
  },
  {
    chords: ['G', 'D', 'G', 'C'], // O Come, All Ye Faithful
    notes: [
      E('D4', 1), E('G4', 1), E('G4', 1), E('D4', 1), E('G4', 1), E('A4', 3),
      E('D5', 1), E('B4', 1), E('A4', 1), E('B4', 1), E('A4', 1), E('G4', 3),
      E('G4', 1), E('A4', 1), E('B4', 1), E('A4', 1), E('G4', 1), E('F#4', 1), E('G4', 2),
      E('C5', 2), E('B4', 1), E('A4', 1), E('G4', 4),
    ],
  },
  {
    chords: ['G', 'C', 'G', 'D'], // Hark! The Herald Angels Sing
    notes: [
      E('D4', 1), E('G4', 1), E('G4', 1), E('F#4', 1), E('G4', 1), E('B4', 1), E('B4', 1), E('A4', 1),
      E('D5', 1), E('D5', 1), E('D5', 1), E('C5', 1), E('B4', 1), E('A4', 1), E('B4', 2),
      E('G4', 1), E('G4', 1), E('F#4', 1), E('F#4', 1), E('G4', 1), E('B4', 1), E('B4', 1), E('A4', 1),
      E('D5', 2), E('C5', 1), E('B4', 1), E('A4', 4),
    ],
  },
  {
    chords: ['D', 'D', 'A', 'D'], // The First Noel
    notes: [
      E('F#4', 2), E('E4', 2), E('D4', 4),
      E('E4', 2), E('F#4', 2), E('G4', 4),
      E('A4', 2), E('B4', 2), E('A4', 2), E('G4', 2),
      E('F#4', 2), E('E4', 2), E('D4', 4),
    ],
  },
];

const BAR = 8, SONG_BARS = 4; // one step per eighth note, so a 4/4 bar is eight steps
/** Lay each carol's eighth-note melody onto that grid: a step → notes map, plus its chord roots. */
const CAROLS = SONGS.map((song) => {
  const at = new Map();
  let step = 0;
  for (const [name, eighths] of song.notes) {
    if (name) {
      const list = at.get(step) ?? [];
      list.push([hz(midi(name)), eighths]);
      at.set(step, list);
    }
    step += eighths;
  }
  return { at, chords: song.chords.map((c) => hz(midi(`${c}3`))) };
});

/**
 * Chicago Christmas Radio: the carol medley, slow and sustained, with no drums. `out` is the station /
 * zone gain.
 */
export function carolStation(eng, out) {
  const ctx = eng.ctx;
  // a soft top end, like the station playing out of a cold street's speakers
  const air = ctx.createBiquadFilter();
  air.type = 'lowpass';
  air.frequency.value = 4200;
  air.Q.value = 0.4;
  air.connect(out);
  // everything musical goes through `mel`, so one quiet hall echo can hang on all of it
  const mel = ctx.createGain();
  mel.connect(air);
  const delay = ctx.createDelay(1.2), damp = ctx.createBiquadFilter(), fb = ctx.createGain(), wet = ctx.createGain();
  delay.delayTime.value = 0.34;
  damp.type = 'lowpass';
  damp.frequency.value = 2100;
  damp.Q.value = 0.3;
  fb.gain.value = 0.3;
  wet.gain.value = 0.38;
  mel.connect(delay);
  delay.connect(damp);
  damp.connect(fb).connect(delay);
  damp.connect(wet).connect(air);
  /** One sustained melody note: a warm organ/choir blend, swelling in and fading out. */
  const sing = (t, f, len) => {
    for (const detune of [-6, 6]) eng.tone(mel, t, f, len, { type: 'triangle', gain: 0.03, attack: 0.16, release: 0.45, detune });
    eng.tone(mel, t, f * 2, len * 1.2, { type: 'sine', gain: 0.012, attack: 0.1, release: 0.8 }); // the soft chime listening behind it
  };
  return {
    name: 'CHICAGO CHRISTMAS RADIO', out: air,
    track: new Track(eng, {
      bpm: 66, perBeat: 2, beatsPerBar: 4, randomStart: 32, // one step = one eighth note, at a slow carol pace
      step(t, i, bar, dur) {
        const song = CAROLS[Math.floor(bar / SONG_BARS) % CAROLS.length];
        const st = (bar % SONG_BARS) * BAR + i;
        // the carol, sung: notes overlap a little so the line is legato, never plucked
        const hits = song.at.get(st);
        if (hits) for (const [f, len] of hits) sing(t, f, Math.max(0.6, len * dur * 0.94));
        // a soft pad (root, fifth, octave) and bass, swelling across each bar
        if (i === 0) {
          const root = song.chords[bar % SONG_BARS], len = BAR * dur;
          for (const f of [root, root * 1.5, root * 2]) eng.tone(mel, t, f, len * 0.97, { type: 'triangle', gain: 0.011, attack: 1.1, release: 1.9 });
          eng.tone(mel, t, root / 2, len * 0.97, { type: 'sine', gain: 0.026, attack: 0.5, release: 1.2 });
        }
      },
    }),
  };
}

/**
 * The voices round the Christkindlmarket and the ice rink: twelve voiced chatter chains, so the crowd has
 * depth. Five are low (a man's brighter speaking pitch, 150–190 Hz) and seven are high (women and children,
 * 230–330 Hz); each has its own vowel formants, pan, level and pace, over a very low, quiet rumble. `pace`
 * is how fast the voice talks: below 1 is quick and clipped, above 1 is slow and drawled.
 */
const VOICES = [
  { pitch: 152, fmt1: 560, fmt2: 1320, pan: -0.85, gain: 0.15, pace: 0.8 }, // a low murmur far left
  { pitch: 162, fmt1: 620, fmt2: 1440, pan: 0.55, gain: 0.16, pace: 1.15 },
  { pitch: 172, fmt1: 500, fmt2: 1240, pan: -0.25, gain: 0.14, pace: 1.3 },
  { pitch: 180, fmt1: 720, fmt2: 1950, pan: 0.05, gain: 0.14, pace: 0.9 },
  { pitch: 190, fmt1: 580, fmt2: 1500, pan: 0.3, gain: 0.13, pace: 1.05 },
  { pitch: 232, fmt1: 660, fmt2: 1650, pan: 0.8, gain: 0.15, pace: 0.75 },
  { pitch: 248, fmt1: 740, fmt2: 1900, pan: -0.6, gain: 0.13, pace: 1.2 },
  { pitch: 262, fmt1: 780, fmt2: 2050, pan: 0.15, gain: 0.13, pace: 0.85 },
  { pitch: 276, fmt1: 600, fmt2: 1560, pan: 0.35, gain: 0.14, pace: 1.1 },
  { pitch: 292, fmt1: 700, fmt2: 1800, pan: -0.4, gain: 0.13, pace: 0.95 },
  { pitch: 310, fmt1: 540, fmt2: 1300, pan: 0.65, gain: 0.12, pace: 1.25 },
  { pitch: 328, fmt1: 640, fmt2: 1620, pan: -0.15, gain: 0.12, pace: 0.7 },
];
// A quiet second layer: voices further off across the plaza. Darker, quieter and spread wider, they never
// take the lead — they just fill the space behind the near voices.
const DISTANT = [
  { pitch: 168, fmt1: 560, fmt2: 1400, pan: -1, gain: 0.075, pace: 1.1 },
  { pitch: 186, fmt1: 620, fmt2: 1500, pan: 0.9, gain: 0.07, pace: 0.85 },
  { pitch: 210, fmt1: 520, fmt2: 1300, pan: -0.5, gain: 0.065, pace: 1.25 },
  { pitch: 238, fmt1: 700, fmt2: 1850, pan: 0.4, gain: 0.07, pace: 0.95 },
  { pitch: 272, fmt1: 600, fmt2: 1600, pan: -0.9, gain: 0.06, pace: 1.05 },
  { pitch: 302, fmt1: 660, fmt2: 1700, pan: 0.7, gain: 0.055, pace: 0.8 },
];

/**
 * The crowd at the Christkindlmarket and round the ice rink. Not white noise: a dozen voiced chains talk
 * over each other in slurred two-to-four-syllable phrases with short pauses between them, the vowels moving
 * under the syllables, with the odd laugh and a mug going down. Six quieter voices further off, heard through
 * a dull filter and a little delay, give the crowd depth. `out` is the zone gain.
 */
export function crowdBabbleCue(eng, out) {
  const r = Math.random;
  let voices = null, bed = null, bedGain = null, lfo = null;
  return new Track(eng, {
    bpm: 100, perBeat: 4, beatsPerBar: 4, // one syllable slot every 0.15 s
    onStart() {
      const ctx = eng.ctx;
      // a warm, very quiet low rumble under the voices (not a hiss)
      bed = eng.noise(true);
      const bf = ctx.createBiquadFilter(), bg = ctx.createGain();
      bf.type = 'lowpass';
      bf.frequency.value = 300;
      bf.Q.value = 0.4;
      bg.gain.value = 0.006;
      bed.connect(bf).connect(bg).connect(out);
      bed.start();
      bedGain = bg;
      // one slow vibrato shared by every voice: a little life in the pitch, no noise at all
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5.1;
      /** One voice: a sawtooth (rich enough to feed the formants) through two vowel formants into a gentle
       * envelope — every voice is pitched, so nothing sounds like air. `dest` is the near or far bus. */
      const make = (v, dest) => {
        const osc = ctx.createOscillator(), og = ctx.createGain(), env = ctx.createGain(), pan = ctx.createStereoPanner(), vib = ctx.createGain();
        const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g1 = ctx.createGain(), g2 = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = v.pitch;
        og.gain.value = 0.45; // the voice's level going into the formants
        f1.type = f2.type = 'bandpass';
        f1.frequency.value = v.fmt1;
        f1.Q.value = 7;
        f2.frequency.value = v.fmt2;
        f2.Q.value = 10;
        g1.gain.value = 0.9; // the first formant carries most of the vowel
        g2.gain.value = 0.45;
        env.gain.value = 0.0001;
        pan.pan.value = v.pan;
        vib.gain.value = 7; // ±7 cents of vibrato
        lfo.connect(vib).connect(osc.detune);
        osc.connect(og);
        og.connect(f1).connect(g1).connect(env);
        og.connect(f2).connect(g2).connect(env);
        env.connect(pan).connect(dest);
        osc.start();
        return { ...v, osc, og, env, fmt1: v.fmt1, fmt2: v.fmt2, f1, f2, next: eng.now + 0.1 + r() * 1.8 };
      };
      // the second layer: voices further up the street, darker and a touch later, at low level
      const far = ctx.createGain(), farLP = ctx.createBiquadFilter(), farDelay = ctx.createDelay(0.4);
      far.gain.value = 0.5;
      farLP.type = 'lowpass';
      farLP.frequency.value = 1150; // distance eats the top end
      farLP.Q.value = 0.5;
      farDelay.delayTime.value = 0.09; // and a few metres of air
      far.connect(farLP).connect(farDelay).connect(out);
      voices = [...VOICES.map((v) => make(v, out)), ...DISTANT.map((v) => make({ ...v, far: true }, far))];
      lfo.start();
    },
    onStop() {
      const t = eng.now;
      if (bed) {
        bedGain.gain.setTargetAtTime(0.0001, t, 0.12);
        bed.stop(t + 0.5);
        bed = null;
      }
      lfo?.stop(t + 0.5);
      lfo = null;
      for (const v of voices ?? []) {
        v.env.gain.setTargetAtTime(0.0001, t, 0.06);
        v.osc.stop(t + 0.4);
      }
      voices = null;
    },
    step(t, i, bar, dur) {
      if (!voices) return;
      /**
       * One syllable: the vowel drifts, the pitch sags away, and the level swells in and falls gently. The
       * syllable is long enough (0.1 s or more) that the next one can start over its tail.
       */
      const syllable = (v, at, len, level = 1) => {
        v.f1.frequency.setTargetAtTime(v.fmt1 * (0.88 + r() * 0.24), at, 0.02);
        v.f2.frequency.setTargetAtTime(v.fmt2 * (0.86 + r() * 0.28), at, 0.02);
        const f = v.pitch * (0.93 + r() * 0.14);
        v.osc.frequency.setTargetAtTime(f, at, 0.022);
        v.osc.frequency.setTargetAtTime(f * (0.95 + r() * 0.04), at + len * 0.55, len * 0.4); // a falling tail
        const g = v.gain * level * (0.7 + r() * 0.3);
        v.env.gain.setTargetAtTime(g, at, 0.04);
        v.env.gain.setTargetAtTime(g * 0.8, at + len * 0.6, len * 0.35);
        v.env.gain.setTargetAtTime(0.0001, at + len, 0.06);
      };
      /** A phrase of two to four slurred syllables: each starts over the last one's tail. */
      const phrase = (v, at) => {
        const n = 2 + ((r() * 3) | 0), held = n > 2 ? 1.4 : 1.15;
        let end = at;
        for (let k = 0; k < n; k++) {
          const last = k === n - 1, len = (0.1 + r() * 0.11) * (last ? held : 1) * v.pace;
          syllable(v, end, len, last ? 1 : 0.8 + r() * 0.2);
          end += len * (0.62 + r() * 0.22); // the overlap keeps the phrase flowing
        }
        return end - at;
      };
      for (const v of voices) {
        if (v.next > t + dur) continue;
        const at = Math.max(v.next, t); // never schedule in the past
        // a phrase, then a pause: short between phrases, longer when the voice has finished a thought
        // (and each voice keeps its own pace, so the crowd never settles into one rhythm). The voices
        // further off talk more steadily, so the background never falls silent.
        const rest = (0.3 + r() * 0.9 + (r() < 0.2 ? 0.6 + r() * 1.2 : 0)) * v.pace * (v.far ? 0.75 : 1);
        v.next = at + phrase(v, at) + rest;
      }
      // now and then a laugh: four short syllables from one voice, then it rests
      if (r() < 0.01) {
        const v = voices[(r() * voices.length) | 0];
        let at = t + r() * 0.2;
        for (let k = 0; k < 4; k++) {
          syllable(v, at, 0.09 + r() * 0.04, 0.85);
          at += 0.115 + r() * 0.04;
        }
        v.next = at + 0.8;
      }
      if (r() < 0.01) eng.hit(out, t + r() * 0.1, { gain: 0.01, decay: 0.05, freq: 4200 + r() * 1800, q: 14 }); // a mug set down, a coin
    },
  });
}
