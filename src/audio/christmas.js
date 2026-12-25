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
// The crowd is not a hiss, and it is not made of noise either: each of twenty-six persistent "voices" is a
// sawtooth at a human pitch through two vowel formant filters (the first around 450–780 Hz, the second
// around 1100–2050 Hz), so it sounds like a muffled voice, not a puff of air. The pitches run from a man's
// low murmur (112 Hz) through women's voices to children (up to 368 Hz), and every voice has its own
// formants, pan, pace, syllable length and slow pitch wander, so no two sound alike. Each talks in phrases
// of one to six slurred syllables (sometimes a longer run-on) with pauses between. The voices sit in three
// layers — close by, a few paces off and across the plaza — and the cue's density picks how many talk and
// how far the layers carry, so a packed square is loud and deep while a small restaurant is a handful of
// near voices. Nothing is allocated per syllable; only filter frequencies, one pitch and one envelope gain
// are moved on the audio clock.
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
 * The voices close by: twelve chatter chains, men (112–196 Hz) and women and children (218–368 Hz). Each has
 * its own vowel formants, pan, level and pace, over a very low, quiet rumble. `pace` is how fast the voice
 * talks (below 1 is quick and clipped, above 1 is slow and drawled), `len` stretches or clips its syllables,
 * and `drift` is how far its pitch wanders, in cents, from syllable to syllable. The pans alternate so the
 * first few voices already fill the stereo field: a small restaurant still sounds spread out.
 */
const NEAR = [
  { pitch: 112, fmt1: 500, fmt2: 1180, pan: -0.82, gain: 0.15, pace: 1.15, len: 1.15, drift: 16 }, // a deep murmur, hard left
  { pitch: 368, fmt1: 720, fmt2: 2050, pan: 0.78, gain: 0.13, pace: 0.72, len: 0.85, drift: 26 }, // a child, quick and bright
  { pitch: 132, fmt1: 560, fmt2: 1260, pan: -0.34, gain: 0.16, pace: 0.9, len: 1.1, drift: 12 },
  { pitch: 262, fmt1: 780, fmt2: 1960, pan: 0.42, gain: 0.14, pace: 1.05, len: 1.2, drift: 18 },
  { pitch: 178, fmt1: 620, fmt2: 1420, pan: 0.04, gain: 0.15, pace: 1.3, len: 0.9, drift: 10 }, // a slow drawl
  { pitch: 222, fmt1: 700, fmt2: 1760, pan: -0.56, gain: 0.14, pace: 0.82, len: 1.05, drift: 20 },
  { pitch: 150, fmt1: 520, fmt2: 1220, pan: 0.86, gain: 0.15, pace: 1.1, len: 1.25, drift: 14 },
  { pitch: 300, fmt1: 660, fmt2: 1680, pan: -0.08, gain: 0.13, pace: 0.95, len: 0.95, drift: 24 },
  { pitch: 196, fmt1: 660, fmt2: 1580, pan: 0.28, gain: 0.14, pace: 1.22, len: 1.15, drift: 12 },
  { pitch: 340, fmt1: 700, fmt2: 1900, pan: -0.94, gain: 0.12, pace: 0.68, len: 0.8, drift: 28 }, // a child, clipped
  { pitch: 164, fmt1: 580, fmt2: 1380, pan: 0.56, gain: 0.15, pace: 1.0, len: 1.3, drift: 16 },
  { pitch: 246, fmt1: 740, fmt2: 1860, pan: -0.42, gain: 0.14, pace: 0.88, len: 1.0, drift: 20 },
];
// The middle layer: voices a few paces off, behind the near ones. Darker, quieter and spread wider, they
// never take the lead — they fill the space behind a sizeable crowd.
const MID = [
  { pitch: 146, fmt1: 540, fmt2: 1300, pan: -0.62, gain: 0.09, pace: 1.2, len: 1.1, drift: 18 },
  { pitch: 210, fmt1: 680, fmt2: 1640, pan: 0.36, gain: 0.095, pace: 0.85, len: 0.95, drift: 22 },
  { pitch: 288, fmt1: 640, fmt2: 1620, pan: -0.16, gain: 0.085, pace: 1.05, len: 1.2, drift: 26 },
  { pitch: 176, fmt1: 600, fmt2: 1440, pan: 0.72, gain: 0.09, pace: 0.95, len: 1.05, drift: 14 },
  { pitch: 254, fmt1: 760, fmt2: 1900, pan: -0.84, gain: 0.085, pace: 1.15, len: 0.9, drift: 24 },
  { pitch: 316, fmt1: 700, fmt2: 1800, pan: 0.1, gain: 0.08, pace: 0.75, len: 0.85, drift: 30 },
  { pitch: 230, fmt1: 720, fmt2: 1840, pan: 0.92, gain: 0.09, pace: 1.25, len: 1.25, drift: 20 },
  { pitch: 190, fmt1: 620, fmt2: 1500, pan: -0.4, gain: 0.085, pace: 1.0, len: 1.0, drift: 12 },
];
// The far layer: the crowd across the plaza. Darker again and further delayed, at low level. Only a big
// crowd brings it up (setDensity), so a quiet patio has nothing behind it.
const FAR = [
  { pitch: 138, fmt1: 520, fmt2: 1260, pan: -1, gain: 0.055, pace: 1.1, len: 1.2, drift: 20 },
  { pitch: 204, fmt1: 660, fmt2: 1580, pan: 0.6, gain: 0.05, pace: 0.9, len: 1.0, drift: 24 },
  { pitch: 268, fmt1: 740, fmt2: 1880, pan: -0.45, gain: 0.05, pace: 1.2, len: 1.1, drift: 28 },
  { pitch: 330, fmt1: 700, fmt2: 1860, pan: 0.85, gain: 0.045, pace: 0.8, len: 0.85, drift: 32 },
  { pitch: 172, fmt1: 580, fmt2: 1400, pan: -0.7, gain: 0.05, pace: 1.05, len: 1.25, drift: 16 },
  { pitch: 240, fmt1: 760, fmt2: 1920, pan: 0.25, gain: 0.05, pace: 0.95, len: 0.95, drift: 26 },
];

/**
 * One chatter voice: a sawtooth (rich enough to feed the formants) through two vowel formants into a gentle
 * envelope — every voice is pitched, so nothing sounds like air. `v` is a voice row (NEAR / MID / FAR above),
 * `lfo` the shared vibrato oscillator, `dest` the bus it talks into. Also the street preacher's voice (preacher.js).
 */
export function chatterVoice(eng, v, lfo, dest) {
  const ctx = eng.ctx;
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
  pan.pan.value = v.pan ?? 0;
  vib.gain.value = 7; // ±7 cents of vibrato
  lfo.connect(vib).connect(osc.detune);
  osc.connect(og);
  og.connect(f1).connect(g1).connect(env);
  og.connect(f2).connect(g2).connect(env);
  env.connect(pan).connect(dest);
  osc.start();
  return { ...v, osc, og, env, fmt1: v.fmt1, fmt2: v.fmt2, f1, f2, next: eng.now + 0.1 + Math.random() * 1.8 };
}

/**
 * One syllable of a chatterVoice(): the vowel drifts, the pitch sags away, and the level swells in and falls
 * gently. The syllable is long enough (0.1 s or more) that the next one can start over its tail. `lift` raises
 * the syllable's pitch (a preacher's stressed word); `r` is the random source.
 */
export function chatterSyllable(v, at, len, level = 1, lift = 1, r = Math.random) {
  v.f1.frequency.setTargetAtTime(v.fmt1 * (0.88 + r() * 0.24), at, 0.02);
  v.f2.frequency.setTargetAtTime(v.fmt2 * (0.86 + r() * 0.28), at, 0.02);
  const f = v.pitch * lift * (0.93 + r() * 0.14) * (1 + ((r() * 2 - 1) * (v.drift ?? 12)) / 1200); // and its own wander
  v.osc.frequency.setTargetAtTime(f, at, 0.022);
  v.osc.frequency.setTargetAtTime(f * (0.95 + r() * 0.04), at + len * 0.55, len * 0.4); // a falling tail
  const g = v.gain * level * (0.7 + r() * 0.3);
  v.env.gain.setTargetAtTime(g, at, 0.04);
  v.env.gain.setTargetAtTime(g * 0.8, at + len * 0.6, len * 0.35);
  v.env.gain.setTargetAtTime(0.0001, at + len, 0.06);
}

/**
 * The crowd at the Christkindlmarket, round the ice rink, on a busy patio or in a park full of people.
 * Not white noise: voiced chains talk over each other in slurred one-to-six-syllable phrases with short
 * pauses between them, the vowels moving under the syllables, with the odd laugh and a mug going down.
 * Three layers — the voices close by, a middle layer a few paces off and a far one across the plaza (each
 * darker and later than the one in front) — give a big crowd depth. `track.setDensity(0…1)` says how big
 * the crowd is: a lone café table keeps four near voices, a packed field uses all twenty-six and lifts the
 * two distant layers. `out` is the zone gain.
 */
export function crowdBabbleCue(eng, out) {
  const r = Math.random;
  const ALL = [...NEAR, ...MID, ...FAR];
  let voices = null, buses = null, bed = null, bedGain = null, lfo = null;
  let density = 0.55, speak = 8; // the crowd's size (setDensity) and how many voices talk for it
  /** Set the layer levels and the number of talking voices for the crowd's size (0 = a small restaurant). */
  const applyDensity = (at) => {
    const q = density;
    speak = Math.max(4, Math.round(4 + q * (ALL.length - 4))); // a small café still has a few people in it
    if (!buses) return;
    buses.near.gain.setTargetAtTime(0.8 + 0.2 * q, at, 0.5);
    buses.mid.gain.setTargetAtTime(0.1 + 0.9 * q, at, 0.5);
    buses.far.gain.setTargetAtTime(0.05 + 0.95 * q, at, 0.5);
    bedGain.gain.setTargetAtTime(0.0015 + 0.006 * q, at, 0.5);
  };
  const track = new Track(eng, {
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
      const make = (v, dest) => chatterVoice(eng, v, lfo, dest); // (`dest`: the near, middle or far bus)
      // the three layers: the near voices talk straight into the cue; the middle and far layers sit behind
      // a low-pass (distance eats the top end) and a few metres of delay, each on its own gain
      const layerBus = (cut, sec) => {
        const g = ctx.createGain(), lp = ctx.createBiquadFilter(), dl = ctx.createDelay(0.5);
        g.gain.value = 1;
        lp.type = 'lowpass';
        lp.frequency.value = cut;
        lp.Q.value = 0.5;
        dl.delayTime.value = sec; // a few metres of air
        g.connect(lp).connect(dl).connect(out);
        return g;
      };
      buses = { near: ctx.createGain(), mid: layerBus(1700, 0.05), far: layerBus(850, 0.14) };
      buses.near.connect(out);
      voices = [
        ...NEAR.map((v) => make({ ...v, layer: 'near' }, buses.near)),
        ...MID.map((v) => make({ ...v, layer: 'mid' }, buses.mid)),
        ...FAR.map((v) => make({ ...v, layer: 'far' }, buses.far)),
      ];
      applyDensity(eng.now);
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
      buses = null;
    },
    step(t, i, bar, dur) {
      if (!voices) return;
      const syllable = (v, at, len, level = 1) => chatterSyllable(v, at, len, level, 1, r);
      /** A phrase of one to six slurred syllables (now and then a longer run-on), each over the last one's
       * tail. The voice's `len` makes one person's words clipped and the next one's drawn out. */
      const phrase = (v, at) => {
        const n = 1 + ((r() * 6) | 0) + (r() < 0.12 ? 3 : 0), held = n > 3 ? 1.35 : 1.1;
        let end = at;
        for (let k = 0; k < n; k++) {
          const last = k === n - 1, len = (0.085 + r() * 0.13) * (last ? held : 1) * v.pace * (v.len ?? 1);
          syllable(v, end, len, last ? 1 : 0.8 + r() * 0.2);
          end += len * (0.62 + r() * 0.22); // the overlap keeps the phrase flowing
        }
        return end - at;
      };
      // only the voices the crowd has room for talk (setDensity): a quiet patio keeps to the near ones
      const n = Math.min(speak, voices.length);
      for (let k = 0; k < n; k++) {
        const v = voices[k];
        if (v.next > t + dur) continue;
        const at = Math.max(v.next, t); // never schedule in the past
        // a phrase, then a pause: short between phrases, longer when the voice has finished a thought
        // (and each voice keeps its own pace, so the crowd never settles into one rhythm). The voices
        // further off talk more steadily, so the background never falls silent.
        const rest = (0.3 + r() * 0.9 + (r() < 0.2 ? 0.6 + r() * 1.2 : 0)) * v.pace * (v.layer === 'near' ? 1 : 0.75);
        v.next = at + phrase(v, at) + rest;
      }
      // now and then a laugh: four short syllables from one of the talking voices, then it rests
      if (r() < 0.02) {
        const v = voices[(r() * n) | 0];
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
  /** How big the crowd is (0…1): a small restaurant keeps a few near voices, a packed square uses all 26. */
  track.setDensity = (d) => {
    const q = Math.max(0, Math.min(1, Number(d) || 0));
    if (Math.abs(q - density) < 0.01) return;
    density = q;
    applyDensity(eng.now);
  };
  return track;
}
