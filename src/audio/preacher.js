// preacher.js — the State Street preacher (easter-eggs.js) heard through his battery megaphone. The voice is one of
// the crowd's chatter voices (christmas.js chatterVoice / chatterSyllable: a sawtooth through two vowel formants),
// given a preacher's cadence: long rising phrases with a stressed word at the top, short shouted exclamations, the
// odd breathy "huh" tagged on the end, and breaths between sentences. It talks into a cheap horn: no lows and no
// highs (a 600 Hz – 3.2 kHz band), a nasal horn resonance, hard clipping into a small paper cone that breaks up
// again, a hissing, buzzing little amp, a loose cable that crackles and cuts out now and then, a rare feedback
// whine, and the slap of it all coming back off the buildings across State Street.
import { Track } from './track.js';
import { chatterVoice, chatterSyllable } from './christmas.js';

// A man's voice, a little above speaking pitch (preaching is pitched up and pushed), with a wide wander.
const VOICE = { pitch: 132, fmt1: 640, fmt2: 1380, pan: 0, gain: 0.6, pace: 1, len: 1.1, drift: 34 };

/** The preacher cue: a Track (start / stop / step, like every cue); `out` is the cue's zone gain. */
export function preacherCue(eng, out) {
  const r = Math.random;
  let voice = null, outs = [], sources = [], line = null, mic = null, amp = null;
  let phrases = 0, sentence = 3; // phrases said in this sentence, and how many it runs to
  const bq = (type, f, q, gain = 0) => {
    const b = eng.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.gain.value = gain;
    return b;
  };
  /** A consonant: a short noise burst at the syllable's head (it crunches once it has been through the clip). */
  const consonant = (at) => {
    const hiss = r() < 0.4; // an s / sh, or a t / k / p
    eng.hit(mic, at - 0.012, { gain: hiss ? 0.012 : 0.02, decay: hiss ? 0.07 : 0.03, type: 'bandpass', freq: hiss ? 3800 + r() * 1800 : 1500 + r() * 2200, q: hiss ? 1.4 : 0.9 });
  };
  /** One syllable: the chatter voice's, `lift` raising its pitch, with a consonant on most of them. */
  const say = (at, len, level, lift) => {
    chatterSyllable(voice, at, len, level, lift, r);
    if (r() < 0.55) consonant(at);
  };
  /**
   * A phrase, preached: a run of syllables climbing to a stressed word (higher, louder, held), then falling
   * away to a drawn-out last one. One in five is a shout instead: two or three long syllables, pitched up
   * hard. Returns its length (s).
   */
  const phrase = (at) => {
    let end = at;
    if (r() < 0.2) { // the shout
      const n = 2 + (r() < 0.45 ? 1 : 0), lift = 1.32 + r() * 0.2;
      for (let k = 0; k < n; k++) {
        const len = 0.26 + r() * 0.16 + (k === n - 1 ? 0.14 : 0);
        say(end, len, 1, lift * (k === n - 1 ? 0.94 : 1));
        end += len * 0.86;
      }
      return end - at;
    }
    const n = 4 + ((r() * 8) | 0), peak = 1 + ((r() * (n - 2)) | 0), top = 1.16 + r() * 0.16;
    for (let k = 0; k < n; k++) {
      const last = k === n - 1, stress = k === peak;
      // the climb to the stressed word, then the fall to the end of the line
      const lift = stress ? top : k < peak ? 1 + (top - 1) * 0.55 * (k / peak) : 1.04 - 0.12 * ((k - peak) / Math.max(1, n - 1 - peak));
      const len = (0.1 + r() * 0.12) * VOICE.len * (stress ? 1.6 : last ? 1.7 : 1);
      say(end, len, stress ? 1 : 0.72 + r() * 0.2, lift);
      end += len * (0.7 + r() * 0.16);
    }
    if (r() < 0.22) { // the preacher's "huh!" on the end of the line
      const len = 0.13 + r() * 0.05;
      say(end + 0.04, len, 0.85, 1.22);
      end += 0.04 + len;
    }
    return end - at;
  };
  /** The cable working loose: a few quick cut-outs with a crackle on each. */
  const crackle = (t) => {
    let at = t;
    for (let k = 1 + ((r() * 4) | 0); k > 0; k--) {
      const gap = 0.025 + r() * 0.07;
      line.gain.setTargetAtTime(0.04, at, 0.004);
      line.gain.setTargetAtTime(1, at + gap, 0.006);
      eng.hit(amp, at, { gain: 0.2 + r() * 0.15, decay: 0.012 + r() * 0.02, type: 'highpass', freq: 2200, q: 0.7 });
      at += gap + 0.03 + r() * 0.12;
    }
  };
  const track = new Track(eng, {
    bpm: 100, perBeat: 4, beatsPerBar: 4, // a 0.15 s grid: the phrases keep their own clock (voice.next)
    onStart() {
      const ctx = eng.ctx;
      // mic → drive → band-limit + horn resonance → hard clip → band-limit again → the cone's own break-up →
      // the loose cable (line) → the amp's level → out, with the slapback off the street's far wall
      mic = ctx.createGain();
      mic.gain.value = 14; // driven well into the clip: a cheap megaphone turned all the way up
      const lowCut = bq('highpass', 480, 0.7), horn = bq('peaking', 1700, 1.5, 11), nasal = bq('peaking', 950, 2.2, 5);
      const clip = ctx.createWaveShaper();
      clip.curve = eng.curve(4);
      const lowCut2 = bq('highpass', 720, 0.9), honk = bq('peaking', 1900, 1.2, 6), topCut = bq('lowpass', 3200, 2.4), topCut2 = bq('lowpass', 4200, 0.7);
      const cone = ctx.createWaveShaper();
      cone.curve = eng.curve(2.4);
      line = ctx.createGain();
      amp = ctx.createGain();
      amp.gain.value = 0.2;
      mic.connect(lowCut).connect(horn).connect(nasal).connect(clip).connect(lowCut2).connect(honk).connect(topCut).connect(cone).connect(topCut2).connect(line).connect(amp).connect(out);
      const delay = ctx.createDelay(1), fb = ctx.createGain(), damp = bq('lowpass', 1900, 0.5), wet = ctx.createGain();
      delay.delayTime.value = 0.19; // ~32 m there and back: the buildings across State St
      fb.gain.value = 0.24;
      wet.gain.value = 0.3;
      amp.connect(delay).connect(damp).connect(fb).connect(delay);
      damp.connect(wet).connect(out);
      // the amp's own noise, through the horn with the voice: a band of hiss and a rough mains buzz
      const hiss = eng.noise(true), hissBand = bq('bandpass', 2600, 0.8), hissGain = ctx.createGain();
      hissGain.gain.value = 0.00012; // (tiny: the drive and the clip lift it some 100×)
      hiss.connect(hissBand).connect(hissGain).connect(mic);
      const buzz = ctx.createOscillator(), buzzGain = ctx.createGain();
      buzz.type = 'sawtooth';
      buzz.frequency.value = 120;
      buzzGain.gain.value = 0.00008;
      buzz.connect(buzzGain).connect(mic);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.1;
      voice = chatterVoice(eng, VOICE, lfo, mic);
      voice.next = eng.now + 0.25 + r() * 0.8;
      for (const s of [hiss, buzz, lfo]) s.start();
      sources = [hiss, buzz, lfo, voice.osc];
      outs = [amp, wet]; // (what feeds the cue: unhooked once it has faded, so the echo loop can be collected)
    },
    onStop() {
      const t = eng.now;
      voice?.env.gain.setTargetAtTime(0.0001, t, 0.05);
      amp?.gain.setTargetAtTime(0.0001, t, 0.08);
      for (const s of sources) s.stop(t + 0.5);
      const gone = outs;
      setTimeout(() => { for (const n of gone) n.disconnect(); }, 1500);
      sources = [];
      outs = [];
      voice = null;
    },
    step(t, i, bar, dur) {
      if (!voice) return;
      if (r() < 0.005) crackle(t + r() * dur); // the cable, every half a minute or so
      if (r() < 0.0012) { // and now and then the mic catches the horn: a thin feedback whine, cut off short
        const f = 2100 + r() * 900;
        eng.tone(amp, t, f, 0.35 + r() * 0.4, { type: 'sine', gain: 0.1, attack: 0.3, release: 0.04, glideTo: f * 1.03 });
      }
      if (voice.next > t + dur) return;
      const at = Math.max(voice.next, t); // never schedule in the past
      const len = phrase(at);
      // between phrases a quick breath; after the last phrase of a sentence, a longer pause
      let rest = 0.22 + r() * 0.35;
      if (++phrases >= sentence) {
        phrases = 0;
        sentence = 2 + ((r() * 3) | 0);
        rest = 0.8 + r() * 1.1;
      }
      voice.next = at + len + rest;
    },
  });
  return track;
}
