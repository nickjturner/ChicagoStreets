// blues-tunes.js — five public-domain blues melodies, each cut down to one chorus of chords and a
// simplified theme, shared by the Chicago blues radio station and the singers' jump-blues band.
// All five were published between 1909 and 1928 and are in the public domain:
//
//   • "Pinetop's Boogie Woogie"  — Clarence "Pinetop" Smith, 1928
//   • "Royal Garden Blues"       — Clarence & Spencer Williams, 1919
//   • "St. Louis Blues"          — W. C. Handy, 1914
//   • "Beale Street Blues"       — W. C. Handy, 1916
//   • "The Memphis Blues"        — W. C. Handy, 1909
//
// A tune is `{ bass, tonic, chorus, theme }`: `chorus` is one chord degree per bar (1 = I, 4 = IV,
// 5 = V, all dominant sevenths), `bass` the I chord's bass note, `tonic` the note the answering licks
// are built up from. `theme` holds `[step, midi, lengthInSteps]`: step 0 is the first of the chorus on
// an 8th-note grid (8 steps to the bar), and the note lengths are in the same steps.
// These are arrangements, not transcriptions: a handful of bars of each tune, enough to be recognised.
// The themes are written in the singers' band's register; the radio plays them an octave lower.

export const TUNES = [
  {
    id: 'pinetop',
    name: "PINETOP'S BOOGIE WOOGIE",
    year: 1928,
    bass: 36, // C2
    tonic: 72, // C5
    chorus: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5],
    theme: [
      // bars 1–4 over the I: the boogie riff climbing, then falling back
      [0, 67, 1], [1, 70, 1], [2, 72, 1], [3, 75, 1], [4, 79, 2], [6, 76, 1], [7, 75, 1],
      [8, 79, 1], [10, 76, 1], [11, 75, 1], [12, 72, 2], [14, 70, 2],
      [16, 67, 1], [17, 70, 1], [18, 72, 1], [19, 75, 1], [20, 79, 2], [22, 82, 2],
      [24, 79, 2], [26, 75, 2], [28, 72, 3],
      // bars 5–6 over the IV
      [32, 72, 1], [33, 75, 1], [34, 77, 1], [35, 80, 1], [36, 84, 2], [38, 81, 1], [39, 80, 1],
      [40, 84, 2], [42, 81, 2], [44, 77, 3],
      // bars 7–8, back on the I
      [48, 79, 1], [50, 76, 1], [51, 75, 1], [52, 72, 2], [54, 70, 2],
      [56, 67, 2], [58, 70, 2], [60, 72, 3],
      // bar 9 over the V
      [64, 74, 1], [65, 77, 1], [66, 79, 2], [68, 83, 2], [70, 79, 2],
      // bar 10 over the IV
      [72, 77, 1], [73, 80, 1], [74, 81, 2], [76, 77, 2], [78, 74, 2],
      // bar 11 over the I
      [80, 72, 1], [82, 75, 1], [84, 79, 3],
      // bar 12, the turnaround over the V
      [88, 74, 1], [89, 76, 1], [90, 77, 2], [92, 79, 2], [94, 74, 2],
    ],
  },
  {
    id: 'royalGarden',
    name: 'ROYAL GARDEN BLUES',
    year: 1919,
    bass: 34, // Bb1
    tonic: 70, // Bb4
    chorus: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5],
    theme: [
      // the rising four-note riff, over the I
      [0, 70, 1], [1, 74, 1], [2, 77, 1], [3, 82, 3],
      [8, 82, 1], [10, 79, 1], [11, 77, 2], [13, 74, 2],
      [16, 70, 1], [17, 74, 1], [18, 77, 1], [19, 82, 1], [20, 84, 2], [22, 82, 2],
      [24, 79, 2], [26, 77, 2], [28, 74, 3],
      // the IV answer, up to the top
      [32, 75, 1], [33, 79, 1], [34, 82, 2], [36, 87, 3],
      [40, 87, 1], [42, 82, 1], [43, 79, 2], [45, 75, 2],
      // back on the I
      [48, 82, 2], [50, 79, 2], [52, 77, 2], [54, 74, 2],
      [56, 70, 2], [58, 74, 2], [60, 77, 3],
      // V, IV, I, V: the closing phrase
      [64, 69, 1], [65, 72, 1], [66, 76, 2], [68, 81, 2], [70, 76, 2],
      [72, 75, 1], [73, 79, 1], [74, 82, 2], [76, 79, 2], [78, 75, 2],
      [80, 74, 1], [82, 77, 1], [84, 82, 3],
      [88, 82, 1], [89, 81, 1], [90, 79, 2], [92, 75, 2], [94, 70, 2],
    ],
  },
  {
    id: 'stLouis',
    name: 'ST. LOUIS BLUES',
    year: 1914,
    bass: 31, // G1
    tonic: 67, // G4
    chorus: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5],
    theme: [
      // "I hate to see the evening sun go down" — the long opening line, sliding to the blue third
      [0, 74, 1], [1, 71, 1], [2, 70, 1], [3, 67, 2], [5, 70, 1], [6, 71, 1], [7, 74, 2],
      [8, 74, 1], [10, 72, 1], [11, 70, 3],
      [16, 67, 1], [17, 70, 1], [18, 74, 2], [20, 79, 2], [22, 77, 2],
      [24, 74, 2], [26, 71, 2], [28, 74, 3],
      // the IV wail
      [32, 72, 1], [33, 75, 1], [34, 79, 2], [36, 75, 2], [38, 72, 2], [40, 72, 4],
      // back on the I
      [48, 74, 1], [50, 77, 1], [52, 79, 3], [55, 77, 1],
      [56, 74, 2], [58, 71, 2], [60, 67, 3],
      // the V, IV, I, V turnaround
      [64, 69, 1], [65, 72, 1], [66, 74, 2], [68, 78, 2], [70, 74, 2],
      [72, 72, 1], [73, 75, 1], [74, 79, 3],
      [80, 74, 2], [82, 71, 2], [84, 74, 3],
      [88, 74, 1], [90, 71, 1], [92, 69, 2], [94, 67, 2],
    ],
  },
  {
    id: 'beale',
    name: 'BEALE STREET BLUES',
    year: 1916,
    bass: 41, // F2
    tonic: 65, // F4
    chorus: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5],
    theme: [
      // the strutting opening riff
      [0, 72, 1], [1, 77, 1], [2, 79, 1], [3, 81, 3],
      [8, 81, 1], [10, 79, 1], [11, 77, 2], [13, 72, 2],
      [16, 72, 1], [18, 77, 1], [20, 79, 1], [22, 81, 1], [23, 84, 2],
      [24, 81, 2], [26, 79, 2], [28, 77, 3],
      // the IV phrase, answered on the VI
      [32, 77, 1], [33, 82, 1], [34, 84, 2], [36, 82, 2], [38, 77, 2],
      [40, 82, 2], [42, 79, 2], [44, 77, 3],
      // back on the I
      [48, 81, 2], [50, 77, 2], [52, 72, 3],
      [56, 72, 2], [58, 77, 2], [60, 81, 3],
      // V, IV, I, V
      [64, 76, 1], [65, 79, 1], [66, 84, 2], [68, 79, 2], [70, 76, 2],
      [72, 74, 1], [73, 77, 1], [74, 82, 2], [76, 79, 2], [78, 74, 2],
      [80, 72, 1], [82, 77, 1], [84, 81, 3],
      [88, 76, 2], [90, 79, 2], [92, 84, 2], [94, 76, 2],
    ],
  },
  {
    id: 'memphis',
    name: 'THE MEMPHIS BLUES',
    year: 1909,
    bass: 34, // Bb1
    tonic: 70, // Bb4
    chorus: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5],
    theme: [
      // the "Memphis" call: a rise to the top, then the fall
      [0, 74, 1], [1, 77, 1], [2, 82, 1], [3, 81, 1], [4, 79, 2], [6, 77, 2],
      [8, 77, 1], [10, 74, 1], [11, 72, 2], [13, 74, 2],
      [16, 82, 2], [18, 79, 2], [20, 77, 2], [22, 74, 2],
      [24, 70, 2], [26, 74, 2], [28, 77, 3],
      // the IV, up to the high fifth
      [32, 75, 1], [33, 79, 1], [34, 82, 2], [36, 87, 2], [38, 82, 2],
      [40, 87, 2], [42, 82, 2], [44, 79, 3],
      // back on the I
      [48, 77, 2], [50, 82, 2], [52, 74, 3],
      [56, 70, 2], [58, 74, 2], [60, 77, 3],
      // V, IV, I, V
      [64, 81, 1], [65, 84, 1], [66, 82, 1], [67, 81, 2], [69, 77, 2],
      [72, 75, 1], [73, 79, 1], [74, 82, 2], [76, 79, 2], [78, 75, 2],
      [80, 74, 1], [82, 77, 1], [84, 82, 3],
      [88, 81, 1], [89, 79, 1], [90, 77, 2], [92, 74, 2], [94, 70, 2],
    ],
  },
];

// Semitones above the I for each chord degree written in a tune's `chorus`.
const DEGREE = { 1: 0, 4: 5, 5: 7 };
/** The chord's bass note for a chord degree (1 = I, 4 = IV, 5 = V). */
export const chordRoot = (tune, deg) => tune.bass + DEGREE[deg];

/** A dominant-seventh voicing for comping stabs and brass: root · 5th · flat 7th · 9th. */
export function chordVoicing(tune, deg) {
  const r = chordRoot(tune, deg);
  return [r + 12, r + 19, r + 22, r + 26];
}

/** The blues scale above the tune's tonic, for the answering licks. */
export const bluesScale = (tune) => [0, 3, 5, 6, 7, 10, 12].map((s) => tune.tonic + s);

/** The blue notes (flat 3rd, flat 5th, flat 7th) slide into from a semitone or a whole tone below. */
export const isBlueNote = (n) => [3, 6, 10].includes(((n % 12) + 12) % 12);

// Answering licks for the radio's call-and-response choruses: two bars each, `[step, semitones above the
// tonic, lengthInSteps]` on the same 8th-note grid as the themes. RESPONSES sit over the I (bars 3–4 and
// 7–8); TURNAROUNDS run bars 11–12, over the I and then the V, and land on the V.
export const RESPONSES = [
  [[0, 7, 1], [1, 10, 1], [2, 12, 2], [4, 10, 1], [5, 7, 1], [6, 3, 1], [7, 4, 1], [8, 0, 4]],
  [[1, 10, 3], [4, 7, 1], [5, 10, 1], [6, 7, 1], [7, 5, 1], [8, 3, 1], [9, 4, 1], [10, 0, 3]],
  [[0, 12, 1], [1, 10, 1], [2, 12, 1], [3, 10, 1], [4, 7, 2], [6, 5, 1], [7, 3, 1], [8, 4, 1], [9, 0, 3]],
  [[0, 0, 1], [1, 3, 1], [2, 4, 1], [3, 7, 1], [4, 9, 1], [5, 7, 1], [6, 4, 1], [7, 3, 1], [8, 0, 3]],
  [[0, 7, 1], [1, 9, 1], [2, 12, 4], [8, 10, 1], [9, 7, 1], [10, 0, 4]],
];
export const TURNAROUNDS = [
  [[0, 12, 1], [1, 11, 1], [2, 10, 1], [3, 9, 1], [4, 7, 2], [6, 4, 1], [7, 3, 1], [8, 7, 4]],
  [[0, 0, 1], [1, 4, 1], [2, 7, 1], [3, 9, 1], [4, 10, 1], [5, 9, 1], [6, 7, 1], [7, 6, 1], [8, 7, 3], [12, 11, 1], [13, 14, 2]],
];

/**
 * Lay the tunes end to end, `choruses` times each, as a flat list of bars (`{ tune, deg }`) with the
 * themes merged into one map from absolute 8th-note step to the notes starting there (one loop length).
 */
export function makeMedley(tunes, choruses = 1) {
  const bars = [], notes = new Map();
  let bar = 0;
  for (const tune of tunes) {
    for (let c = 0; c < choruses; c++) {
      const start = bar * 8;
      for (const deg of tune.chorus) bars.push({ tune, deg });
      for (const [at, n, len] of tune.theme) {
        const key = start + at, list = notes.get(key);
        if (list) list.push({ n, len });
        else notes.set(key, [{ n, len }]);
      }
      bar += tune.chorus.length;
    }
  }
  return { bars, notes, len: bars.length };
}
