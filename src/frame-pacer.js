// frame-pacer.js — which animation frames get drawn, and how much game time each drawn frame covers.
//
// main.js simulates in fixed 1/60 s steps and draws once per drawn frame. This decides two things:
//   • the touch-device 30 fps lock. A phone or tablet that can't hold 60 fps shows its frames for uneven
//     lengths of time (one refresh, then two), which reads as judder (seen on an iPad); a steady 30 fps
//     does not. A frame is drawn once 1/30 s, less half a display refresh, has passed since the last
//     drawn one. The half-refresh margin keeps a late or early timestamp from moving a frame to another
//     refresh (the old 31.5 ms gate's 50 ms frames), and the lock holds at any refresh rate: every 2nd
//     refresh at 60 Hz, 3rd at 90 Hz, 4th at 120 Hz. (Skipping every other callback, the lock before this,
//     gave 60 fps on a 120 Hz screen.)
//   • whole refreshes: the time a drawn frame covers is rounded to a whole number of display refreshes,
//     so timestamp jitter (rounded or late browser timestamps) never turns a steady 2 steps a frame at
//     30 fps, or 1 at 60 fps, into 1, 3, 1, 3 … — a judder of its own. The refresh period comes from the
//     quick end of the recent callback gaps, snapped to a common display rate; a frame that doesn't fit
//     a whole number of refreshes keeps its measured time, so the game clock never drifts from real time.
const SAMPLES = 32; // recent callback gaps kept for the refresh estimate
const RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240]; // Hz: common display rates

export class FramePacer {
  /** maxFrame: s, the most game time one drawn frame may cover. fps: the drawn-frame lock (0 = every refresh). */
  constructor({ maxFrame, fps = 0, now = performance.now() }) {
    this.maxFrame = maxFrame;
    this.minGap = fps > 0 ? 1000 / fps : 0; // ms between drawn frames
    this.refresh = 1000 / 60; // ms: the display's refresh period (until the gaps say otherwise)
    this.gaps = new Float64Array(SAMPLES).fill(this.refresh);
    this.sorted = new Float64Array(SAMPLES);
    this.n = 0;
    this.reset(now);
  }

  /** Start again from `now` (after loading or a pause): no catch-up for the time away. */
  reset(now) {
    this.lastDraw = now;
    this.lastTick = now;
  }

  /** Call on every animation frame (ms timestamp). Returns the seconds of game time to simulate before
   *  drawing this frame, or -1 to skip the frame (the 30 fps lock). */
  frame(now) {
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 0 && gap < 100) this.sample(gap); // (a gap after a pause says nothing about the display)
    const raw = now - this.lastDraw;
    if (this.minGap && raw < this.minGap - this.refresh / 2) return -1;
    this.lastDraw = now;
    const m = Math.round(raw / this.refresh);
    const ms = m >= 1 && Math.abs(raw - m * this.refresh) < this.refresh / 3 ? m * this.refresh : raw;
    return Math.min(Math.max(ms / 1000, 0), this.maxFrame);
  }

  sample(gap) {
    this.gaps[this.n++ % SAMPLES] = gap;
    if (this.n % 16) return;
    this.sorted.set(this.gaps);
    this.sorted.sort();
    // one refresh: the mean of the gaps near the quick end of the spread (a slow or dropped frame only ever
    // makes a gap longer, and rounded timestamps average out), snapped to a common display rate near it
    const q = this.sorted[SAMPLES >> 2];
    let sum = 0, k = 0;
    for (const g of this.sorted) if (g > q * 0.65 && g < q * 1.35) { sum += g; k++; }
    const est = sum / k;
    let best = est, err = est * 0.03;
    for (const hz of RATES) {
      const p = 1000 / hz, e = Math.abs(p - est);
      if (e < err) { best = p; err = e; }
    }
    this.refresh = best;
  }
}
