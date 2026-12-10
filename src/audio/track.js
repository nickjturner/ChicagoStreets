// track.js — the look-ahead step sequencer pattern shared by the radio stations and the easter-egg cues.
// `step(t, i, bar, dur)` is called for every grid step, scheduled ahead of time on the audio clock.
export class Track {
  /** `randomStart`: how many bars to choose from when the track starts (0 = always from the top). */
  constructor(eng, { bpm, perBeat, beatsPerBar = 4, swing = 0, randomStart = 0, step, onStart, onStop }) {
    Object.assign(this, { eng, bpm, perBeat, beatsPerBar, swing, randomStart, step, onStart, onStop });
    this.running = false;
  }
  get stepDur() { return 60 / this.bpm / this.perBeat; }
  start() {
    if (this.running) return;
    this.running = true;
    // drop in at a random bar (a whole bar, so the parts stay in step): tune in part way through, not at
    // the top of the record every time
    const per = this.perBeat * this.beatsPerBar;
    this.i = this.randomStart ? Math.floor(Math.random() * this.randomStart) * per : 0;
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
      // never let one bad step stall the clock: the step is skipped and the grid moves on
      try {
        this.step(this.next, inBar, bar, this.stepDur);
      } catch (err) {
        if (!this.warned) { console.warn('music step skipped:', err); this.warned = true; }
      }
      this.next += d;
      this.i++;
    }
  }
}
