// engine-voice.js — the player's engine, a combustion engine of its own for every vehicle. One oscillator plays
// a waveform built from that engine's exhaust pulses: one cycle is two turns of the crank with a pulse per
// cylinder, uneven where the real engine is (a cross-plane V8's banks), so the pitch is the true firing rate
// and the lope, burble and growl come from the pulse pattern instead of a synth tone. Exhaust rasp is noise
// gated by those same pulses, and a diesel adds a clatter of sharp knocks on the tips of them. A soft clipper
// driven by the load, two fixed exhaust / body resonances and a low-pass that opens under throttle shape it.
// The revs come from a small drivetrain model, not straight off the speedometer: an automatic gearbox whose
// shift points follow the throttle (early, quiet shifts cruising, a kick-down when floored), and a torque
// converter that lets the revs flare pulling away or pushing against a wall. Extras by vehicle: turbo whistle
// and blow-off, overrun crackle, a diesel engine brake's bark, gearbox whine, air-brake hiss, a rev limiter
// on the race start line, and a straight-cut whine in reverse for everyone.

// a cross-plane V8 firing 1-8-4-3-6-5-7-2: which bank each pulse leaves by (1 = the near bank) — the burble
const V8_BANKS = [1, 0, 0, 1, 0, 1, 1, 0];
// overall engine level into the SFX bus (the loudest it gets, flat out near the redline)
const LEVEL = 0.17;

/**
 * Per vehicle:
 *  cyl; idle / redline rpm; stall = the revs the torque converter lets it reach against a standing load;
 *  upLight / upHard = where the gearbox changes up, gently on the pedal … working hard (well short of the
 *  redline: in this game the pedal is down nearly all the time, so "hard" is everyday driving, not a flat-out
 *  run); launch = the revs it holds on the race start line;
 *  gears = m/s at the redline in each gear — the top one a tall overdrive, so the car's top speed cruises low
 *  in the rev range; pulse = exhaust pulse length as a share of the firing gap (longer = darker); lope = how
 *  unevenly the cylinders fire; rasp = exhaust noise [band Hz, Q, level]; clatter = a diesel's knock [band Hz,
 *  level]; body = fixed resonances [[Hz, Q, dB] ×2]; tone = low-pass Hz [off the throttle, working hard];
 *  revUp / revDown / shift = time constants (s) for the revs rising, falling and dropping at a gear change;
 *  cut = how far the sound dips during an upshift; level = relative loudness; rough = how much each firing
 *  differs from the last [timing, cents RMS; strength, share RMS]; tonal = the pulse train's share of the mix
 *  against the noise (a diesel's knock and roar carry more of it).
 *  Extras: turbo [whistle Hz low, high, level, spool s], bov (blow-off on lifting), pops (overrun crackle),
 *  jake (engine brake), whine [Hz per m/s, level] (gearbox), air (air-brake hiss stopping), limiter.
 */
const ENGINES = {
  // the red muscle coupe: a big cross-plane V8 — a lumpy idle, a deep roar, crackle on the overrun
  sport: {
    cyl: 8, banks: true, idle: 750, redline: 6500, stall: 1800, upLight: 2000, upHard: 4400, launch: 3800,
    gears: [15, 25, 42, 71, 120], vmax: 46,
    pulse: 0.2, lope: 0.55, rough: [10, 0.15], rasp: [1100, 0.8, 0.22], body: [[140, 1, 6], [480, 1.4, 4]], tone: [500, 1500],
    revUp: 0.2, revDown: 0.25, shift: 0.1, cut: 0.3, level: 1, pops: 1, limiter: true, seed: 3,
  },
  // the cruiser: a police V8 — smoother and tighter than the coupe, a hard intake roar on a kick-down
  police: {
    cyl: 8, banks: true, idle: 650, redline: 6000, stall: 1700, upLight: 1900, upHard: 4000, launch: 3400,
    gears: [15, 25.5, 43, 74, 125], vmax: 48,
    pulse: 0.2, lope: 0.22, rough: [6, 0.1], rasp: [1300, 0.8, 0.2], body: [[170, 1, 5], [640, 1.4, 4]], tone: [520, 1500],
    revUp: 0.22, revDown: 0.28, shift: 0.11, cut: 0.25, level: 0.95, pops: 0.25, limiter: true, seed: 11,
  },
  // the import tuner: a high-revving turbo four — even and raspy, a whistle that lags the throttle, the
  // blow-off valve's pssh when you lift, a crackle, and launch control bouncing on the start line
  import: {
    cyl: 4, idle: 900, redline: 8200, stall: 2200, upLight: 2600, upHard: 5600, launch: 5000,
    gears: [13, 20, 30, 46, 70, 106], vmax: 44,
    pulse: 0.15, lope: 0.06, rough: [5, 0.1], rasp: [1900, 0.9, 0.28], body: [[320, 1.2, 5], [1350, 1.8, 4]], tone: [700, 2200],
    revUp: 0.15, revDown: 0.2, shift: 0.08, cut: 0.35, level: 0.9, pops: 0.7, limiter: true, seed: 5,
    turbo: [2400, 6000, 0.01, 0.45], bov: true,
  },
  // the yellow cab: a tired six — muted, early lazy shifts, a little rough at idle
  taxi: {
    cyl: 6, idle: 700, redline: 5600, stall: 1500, upLight: 1700, upHard: 3200, launch: 2800,
    gears: [14, 27.5, 54, 106], vmax: 38,
    pulse: 0.24, lope: 0.16, rough: [14, 0.18], rasp: [900, 0.8, 0.12], body: [[180, 1, 4], [560, 1.2, 4]], tone: [450, 1100],
    revUp: 0.28, revDown: 0.3, shift: 0.15, cut: 0.15, level: 0.85, seed: 17,
  },
  // the ambulance: a medium-duty diesel V8 — light clatter, a turbo whine, a narrow rev range
  ambulance: {
    cyl: 8, banks: true, diesel: true, idle: 650, redline: 3300, stall: 1400, upLight: 1300, upHard: 2400, launch: 2000,
    gears: [8.3, 13.2, 21, 33.4, 53, 85], vmax: 44,
    pulse: 0.22, lope: 0.3, rasp: [900, 0.7, 0.32], clatter: [2400, 0.4, 1.1], body: [[150, 1, 4], [700, 1.2, 5]], tone: [550, 1500],
    rough: [22, 0.25], tonal: 0.75,
    revUp: 0.35, revDown: 0.4, shift: 0.15, cut: 0.2, level: 1.1, seed: 23,
    turbo: [1900, 4200, 0.005, 0.7], whine: [22, 0.006],
  },
  // the fire engine: a big turbo diesel six — heavy clatter, a deep rumble, the engine brake barking when
  // you lift at speed, air brakes hissing as it stops
  fire: {
    cyl: 6, diesel: true, idle: 650, redline: 2100, stall: 1200, upLight: 1200, upHard: 1800, launch: 1600,
    gears: [5.25, 8.2, 12.8, 20, 31.4, 49], vmax: 34,
    pulse: 0.22, lope: 0.08, rasp: [700, 0.6, 0.5], clatter: [2200, 0.7, 1], body: [[180, 0.9, 3], [900, 1, 6]], tone: [600, 1800],
    rough: [30, 0.35], tonal: 0.65,
    revUp: 0.4, revDown: 0.45, shift: 0.18, cut: 0.2, level: 1.1, seed: 29,
    turbo: [1700, 3600, 0.006, 0.8], whine: [26, 0.007], jake: true, air: true,
  },
  // the open-top bus: a rear-mounted diesel six — muffled from up front, long soft shifts, the gearbox
  // singing with the road speed, air brakes hissing at every stop
  tourbus: {
    cyl: 6, diesel: true, idle: 600, redline: 2300, stall: 1150, upLight: 1150, upHard: 1800, launch: 1500,
    gears: [5.1, 8.8, 15.3, 26.5, 46], vmax: 28,
    pulse: 0.25, lope: 0.06, rasp: [650, 0.6, 0.4], clatter: [2000, 0.55, 1], body: [[160, 0.9, 3], [700, 1, 6]], tone: [450, 1200],
    rough: [26, 0.3], tonal: 0.7,
    revUp: 0.45, revDown: 0.5, shift: 0.22, cut: 0.15, level: 1.1, seed: 31,
    turbo: [1500, 3000, 0.004, 0.9], whine: [34, 0.009], air: true,
  },
};
ENGINES.tourcoach = ENGINES.tourbus; // the Day 1 story coach shares the heavy bus diesel voice

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (dt, tau) => 1 - Math.exp(-dt / Math.max(1e-3, tau)); // share of the way to the target this frame

function rng(seed) { // mulberry32: the same lope every time for a given engine
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One engine cycle (two crank turns) of exhaust pulses, as a band-limited periodic wave. */
function pulseWave(ctx, E) {
  const M = 2048, n = E.cyl, K = Math.min(256, n * 30), rnd = rng(E.seed ?? 1);
  const w = E.pulse / n, a = w * 0.15; // pulse decay and its (short) rise, as shares of the cycle
  const A = (u) => (u <= 0 ? 0 : (1 - Math.exp(-u / a)) * Math.exp(-u / w));
  const x = new Float64Array(M);
  for (let c = 0; c < n; c++) {
    const r1 = rnd() * 2 - 1, r2 = rnd() * 2 - 1;
    const bank = E.banks && !V8_BANKS[c] ? 1 - 0.55 * E.lope : 1;
    const amp = bank * (1 + 0.25 * E.lope * r1), t0 = (c + 0.07 * E.lope * r2) / n;
    for (let j = 0; j < M; j++) {
      let u = j / M - t0;
      u -= Math.floor(u);
      x[j] += amp * (A(u) - 0.3 * A(u - 2.2 * w)); // the pulse, then the pipe's rarefaction behind it
    }
  }
  const cos = new Float64Array(M), sin = new Float64Array(M);
  for (let j = 0; j < M; j++) { cos[j] = Math.cos((2 * Math.PI * j) / M); sin[j] = Math.sin((2 * Math.PI * j) / M); }
  const real = new Float32Array(K + 1), imag = new Float32Array(K + 1);
  for (let k = 1; k <= K; k++) {
    let re = 0, im = 0;
    for (let j = 0, p = 0; j < M; j++, p = (p + k) % M) { re += x[j] * cos[p]; im += x[j] * sin[p]; }
    real[k] = (2 * re) / M;
    imag[k] = (2 * im) / M;
  }
  return ctx.createPeriodicWave(real, imag);
}

function shaperCurve(fn) {
  const c = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) c[i] = fn((i / 1023) * 2 - 1);
  return c;
}

export class EngineVoice {
  constructor(eng, out) {
    this.eng = eng;
    this.out = out;
    const ctx = eng.ctx;
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, q, dB = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = dB; return b; };
    this.waves = new Map();
    const noise = eng.noise(true);

    // the pulse train, never quite the same twice: filtered noise nudges each firing's timing (the pitch) and
    // its strength, so the upper harmonics smear into a mechanical roar instead of a clean synth note
    this.osc = ctx.createOscillator();
    this.mix = gain(1);
    this.tonal = gain(1);
    this.osc.connect(this.tonal).connect(this.mix);
    this.jitLp = biquad('lowpass', 60, 0.7);
    this.jitCents = gain(0);
    noise.connect(this.jitLp).connect(this.jitCents).connect(this.osc.detune);
    this.ampLp = biquad('lowpass', 150, 0.7);
    this.jitAmp = gain(0);
    noise.connect(this.ampLp).connect(this.jitAmp).connect(this.tonal.gain);
    // exhaust rasp: band-passed noise, gated by the pulses (a little breath left between them)
    this.raspBp = biquad('bandpass', 1000, 0.8);
    const raspAm = gain(0.12), raspGate = ctx.createWaveShaper();
    raspGate.curve = shaperCurve((x) => Math.max(0, x) ** 1.5);
    this.osc.connect(raspGate).connect(gain(0.9)).connect(raspAm.gain);
    this.rasp = gain(0);
    noise.connect(this.raspBp).connect(raspAm).connect(this.rasp).connect(this.mix);
    // diesel clatter: a higher band of noise let through only on the tips of the pulses — a knock per firing
    this.clkBp = biquad('bandpass', 2800, 1.2);
    const clkAm = gain(0), clkGate = ctx.createWaveShaper();
    clkGate.curve = shaperCurve((x) => Math.max(0, (x - 0.4) / 0.6) ** 3);
    this.osc.connect(clkGate).connect(gain(1.6)).connect(clkAm.gain);
    this.clatter = gain(0);
    noise.connect(this.clkBp).connect(clkAm).connect(this.clatter).connect(this.mix);

    // load → soft clip → fixed exhaust / body resonances → the throttle's low-pass → gear-change dip → limiter → level
    this.drive = gain(0.5);
    const clip = ctx.createWaveShaper();
    clip.curve = eng.curve(2.2);
    clip.oversample = '2x';
    this.hp = biquad('highpass', 38, 0.7);
    this.body = [biquad('peaking', 150, 1, 5), biquad('peaking', 600, 1.3, 4)];
    this.lp = biquad('lowpass', 800, 0.7);
    this.cut = gain(1);
    this.lim = gain(1);
    this.level = gain(0);
    this.mix.connect(this.drive).connect(clip).connect(this.hp).connect(this.body[0]).connect(this.body[1])
      .connect(this.lp).connect(this.cut).connect(this.lim).connect(this.level).connect(out);
    // the rev limiter: a square chop on the level and a flutter in the pitch (depth 0 until it bites)
    this.limLfo = ctx.createOscillator();
    this.limLfo.type = 'square';
    this.limLfo.frequency.value = 15;
    this.limDepth = gain(0);
    this.limCents = gain(0);
    this.limLfo.connect(this.limDepth).connect(this.lim.gain);
    this.limLfo.connect(this.limCents).connect(this.osc.detune);

    // turbo: a whistle with a breath of noise at the same pitch
    this.turbo = ctx.createOscillator();
    this.turboBp = biquad('bandpass', 3000, 7);
    this.turboG = gain(0);
    this.turbo.connect(this.turboG);
    noise.connect(this.turboBp).connect(gain(2.5)).connect(this.turboG);
    this.turboG.connect(out);
    // gearbox whine (and reverse gear's)
    this.whine = ctx.createOscillator();
    this.whine.type = 'triangle';
    this.whineG = gain(0);
    this.whine.connect(this.whineG).connect(out);

    for (const o of [this.osc, this.limLfo, this.turbo, this.whine]) o.start();
    noise.start();
    this.st = { rpm: 700, gear: 1, load: 0, thrS: 0, boost: 0, jake: 0, wob: 0, shiftT: 0, cutT: 0, demand: 0, popUntil: 0, popRate: 0, moved: false, hissAt: 0, rf: 0, mix: 0 };
    this.kind = null;
  }

  setVehicle(kind) {
    if (kind === this.kind) return;
    this.kind = kind;
    const E = (this.E = ENGINES[kind] ?? ENGINES.sport), now = this.eng.now;
    let wave = this.waves.get(kind);
    if (!wave) this.waves.set(kind, (wave = pulseWave(this.eng.ctx, E)));
    this.osc.setPeriodicWave(wave);
    this.raspBp.frequency.setValueAtTime(E.rasp[0], now);
    this.raspBp.Q.setValueAtTime(E.rasp[1], now);
    if (E.clatter) { this.clkBp.frequency.setValueAtTime(E.clatter[0], now); this.clkBp.Q.setValueAtTime(E.clatter[2], now); }
    this.tonal.gain.setValueAtTime(E.tonal ?? 1, now);
    E.body.forEach(([f, q, dB], i) => {
      this.body[i].frequency.setValueAtTime(f, now);
      this.body[i].Q.setValueAtTime(q, now);
      this.body[i].gain.setValueAtTime(dB, now);
    });
    Object.assign(this.st, { rpm: E.idle, gear: 1, load: 0, thrS: 0, boost: 0, jake: 0, shiftT: 0, cutT: 0, popUntil: 0, hissAt: 0 });
  }

  /** What the harness / devtools can read: the revs, the gear (0 = neutral, −1 = reverse) and the load. */
  get state() {
    const s = this.st;
    return { rpm: Math.round(s.rpm), rpmFrac: s.rf, gear: s.gear, load: s.load, boost: s.boost, jake: s.jake };
  }

  /**
   * Per frame. `speed` m/s (negative backing up); `throttle` / `brake` 0…1 (the brake pedal is the throttle in
   * reverse); `vmax` = the car's top speed now (m/s); `rev` 0…1 = the throttle held on the race start line (in
   * neutral); `nos`; `slip` = sideways slip.
   */
  update(dt, { speed, throttle, brake, vmax, rev, nos, slip, paused, radioOn }) {
    const E = this.E, st = this.st, now = this.eng.now, sp = Math.abs(speed);
    const neutral = rev > 0.04;
    // how hard the engine works: the pedal, scaled the way the car's drive force is — full shove pulling away,
    // easing off toward the top speed, so the pedal held down on an open road settles into a cruise
    const push = clamp01(1 - (sp / Math.max(5, vmax || E.vmax)) ** 2);
    let demand = 0;
    if (neutral) demand = rev;
    else if (throttle > 0.04 && speed > -0.5) demand = throttle * (0.3 + 0.7 * push);
    else if (brake > 0.04 && speed < 0.5 && throttle <= 0.04) demand = brake * 0.6;
    if (nos) demand = 1;
    const lifted = st.demand > 0.5 && demand < 0.1;
    st.load += (demand - st.load) * ease(dt, demand > st.load ? 0.12 : 0.15);
    // the gearbox's idea of the throttle (where it shifts): it answers a stab of the pedal at once (a kick-down)
    // but waits a moment after a lift before it upshifts
    st.thrS += (demand - st.thrS) * ease(dt, demand > st.thrS ? 0.08 : 0.5);

    // --- the gearbox
    const G = E.gears;
    let wheel = 0;
    st.shiftT -= dt;
    st.cutT -= dt;
    if (neutral) st.gear = 0;
    else if (speed < -0.3) {
      st.gear = -1;
      wheel = (sp / (G[0] * 1.5)) * E.redline;
    } else {
      if (st.gear < 1 || sp < 1) st.gear = 1;
      const up = E.upLight + (E.upHard - E.upLight) * st.thrS ** 1.6;
      const inGear = (g) => (sp / G[g - 1]) * E.redline;
      if (st.shiftT <= 0) {
        if (st.gear < G.length && inGear(st.gear) > up) {
          st.gear++;
          st.shiftT = E.diesel ? 0.6 : 0.4;
          this.shiftCut(now);
        } else if (st.gear > 1 && inGear(st.gear - 1) < up * 0.8) {
          while (st.gear > 1 && inGear(st.gear - 1) < up * 0.8) st.gear--; // (a kick-down can skip a gear)
          st.shiftT = 0.2;
        }
      }
      wheel = inGear(st.gear);
    }

    // --- the revs: the wheels through the gearbox; in first and reverse a torque converter lets them flare
    // under load (pulling away, or pushing a wall), above that it locks up; free revs in neutral; a powerslide
    // spins the rear tyres up and the revs with them
    const conv = E.idle + st.load * (E.stall - E.idle);
    let target = neutral ? E.idle + demand * (E.launch - E.idle)
      : st.gear <= 1 ? (wheel ** 4 + conv ** 4) ** 0.25
      : wheel * (1 + 0.03 * st.load);
    target *= 1 + 0.22 * clamp01((Math.abs(slip ?? 0) - 1.5) / 6) * st.load;
    target = Math.max(E.idle, Math.min(E.redline * (neutral ? 1 : 0.985), target));
    const tau = st.cutT > 0 ? E.shift : target > st.rpm ? E.revUp * (neutral ? 0.7 : 1) : E.revDown;
    st.rpm += (target - st.rpm) * ease(dt, tau);
    const rf = (st.rf = clamp01((st.rpm - E.idle) / (E.redline - E.idle)));

    // the diesel engine brake: off the throttle, rolling, it barks
    const jakeOn = E.jake && !neutral && demand < 0.05 && speed > 6 && rf > 0.1 ? 1 : 0;
    st.jake += (jakeOn - st.jake) * ease(dt, jakeOn > st.jake ? 0.12 : 0.08);
    const L = Math.max(st.load, st.jake * 0.6);

    // a living idle: the revs wander a touch, cycle to cycle
    st.wob += ((Math.random() - 0.5) * 2 - st.wob) * ease(dt, 0.09);
    const wobble = 1 + st.wob * 0.025 * (1 - rf) * (1 + E.lope);

    // --- the voice
    const mix = (st.mix = paused ? 0 : radioOn ? 0.55 : 1), firing = (st.rpm / 120) * E.cyl;
    this.osc.frequency.setTargetAtTime((st.rpm / 120) * wobble, now, 0.03);
    // the firing-to-firing jitter, its noise band riding the firing rate (gains make up the band's RMS)
    const [jc, ja] = E.rough ?? [8, 0.1], rate = this.eng.ctx.sampleRate;
    const jf = Math.max(25, firing * 0.7), af = Math.max(60, firing * 1.5);
    this.jitLp.frequency.setTargetAtTime(jf, now, 0.05);
    this.ampLp.frequency.setTargetAtTime(af, now, 0.05);
    this.jitCents.gain.setTargetAtTime(jc / (0.577 * Math.sqrt((1.11 * jf) / rate)), now, 0.05);
    this.jitAmp.gain.setTargetAtTime((ja * (E.tonal ?? 1)) / (0.577 * Math.sqrt((1.11 * af) / rate)), now, 0.05);
    this.drive.gain.setTargetAtTime(0.35 + 0.55 * st.load + 0.6 * st.jake, now, 0.05);
    this.rasp.gain.setTargetAtTime(E.rasp[2] * (0.35 + 0.65 * st.load + 0.9 * st.jake), now, 0.05);
    this.clatter.gain.setTargetAtTime(E.clatter ? E.clatter[1] * (0.55 + 0.45 * L) * (1 - 0.35 * rf) : 0, now, 0.05);
    this.lp.frequency.setTargetAtTime((E.tone[0] + (E.tone[1] - E.tone[0]) * L ** 0.8) * (0.85 + 0.3 * rf), now, 0.06);
    const still = Math.max(L, Math.min(1, 0.7 + sp / 8)); // a low idle at a standstill
    this.level.gain.setTargetAtTime(LEVEL * E.level * (0.42 + 0.58 * L ** 0.7) * (0.6 + 0.4 * rf) * still * mix, now, 0.06);

    // launch control on the start line: the revs held, bouncing on a limiter
    const limiting = E.limiter && neutral && st.rpm > E.launch * 0.96;
    this.limDepth.gain.setTargetAtTime(limiting ? 0.42 : 0, now, 0.01);
    this.lim.gain.setTargetAtTime(limiting ? 0.58 : 1, now, 0.01);
    this.limCents.gain.setTargetAtTime(limiting ? 30 : 0, now, 0.01);

    // turbo spool, and the blow-off valve when you lift with boost up
    if (E.turbo) {
      const [f0, f1, lvl, spool] = E.turbo, bt = st.load * clamp01((rf - 0.1) / 0.5);
      st.boost += (bt - st.boost) * ease(dt, bt > st.boost ? spool : 0.22);
      const f = f0 + (f1 - f0) * (0.35 * rf + 0.65 * st.boost);
      this.turbo.frequency.setTargetAtTime(f, now, 0.05);
      this.turboBp.frequency.setTargetAtTime(f, now, 0.05);
      this.turboG.gain.setTargetAtTime(lvl * st.boost ** 1.5 * mix, now, 0.06);
      if (E.bov && lifted && st.boost > 0.4) this.blowOff(st.boost);
    } else this.turboG.gain.setTargetAtTime(0, now, 0.06);

    // gearbox whine (the trucks' and the bus's), and the straight-cut reverse gear on everything
    let wf = 0, wl = 0;
    if (st.gear === -1) { wf = 260 + 120 * sp; wl = 0.011 * clamp01(sp / 2); }
    else if (E.whine) { wf = 40 + E.whine[0] * sp; wl = E.whine[1] * clamp01(sp / 5) * (0.4 + 0.6 * L); }
    if (wf) this.whine.frequency.setTargetAtTime(wf, now, 0.05);
    this.whineG.gain.setTargetAtTime(wl * mix, now, 0.08);

    // overrun crackle: lift off from high revs and it pops and burbles for a moment
    if (E.pops) {
      if (lifted && rf > 0.35) { st.popUntil = now + 0.7 + Math.random() * 0.6; st.popRate = 9; }
      if (now < st.popUntil && demand < 0.1 && rf > 0.15) {
        if (Math.random() < st.popRate * E.pops * dt) this.pop(rf);
        st.popRate *= Math.exp(-dt * 1.4);
      }
    }

    // air brakes: a hiss as the big ones come to rest
    if (E.air) {
      if (sp > 3) st.moved = true;
      if (st.moved && sp < 0.3) { st.moved = false; st.hissAt = now + 0.35 + Math.random() * 0.3; }
      if (st.hissAt && now >= st.hissAt) { st.hissAt = 0; this.hiss(); }
    }
    st.demand = demand;
  }

  /** An upshift: the revs drop fast and the sound dips for a beat while the gearbox swaps. */
  shiftCut(now) {
    const E = this.E, len = E.diesel ? 0.25 : 0.14, g = this.cut.gain;
    this.st.cutT = len;
    g.setTargetAtTime(1 - E.cut, now, 0.015);
    g.setTargetAtTime(1, now + len, 0.05);
  }

  pop(rf) {
    const eng = this.eng, t = eng.now + Math.random() * 0.02, v = this.st.mix * (0.5 + 0.5 * rf);
    if (v <= 0) return;
    eng.hit(this.out, t, { gain: (0.05 + 0.07 * Math.random()) * v, decay: 0.02 + 0.035 * Math.random(), freq: 600 + 900 * Math.random(), q: 0.8 });
    if (Math.random() < 0.4) eng.kick(this.out, t, { gain: 0.06 * v, from: 160, to: 70, decay: 0.05 });
  }

  /** The tuner's blow-off valve: a sharp pssh that falls away. */
  blowOff(boost) {
    const eng = this.eng, ctx = eng.ctx, t = eng.now + 0.01, v = this.st.mix * boost;
    if (v <= 0) return;
    const n = eng.noise(false), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    g.gain.value = 0;
    bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(3200, t);
    bp.frequency.exponentialRampToValueAtTime(1300, t + 0.35);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07 * v, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    n.connect(bp).connect(g).connect(this.out);
    n.start(t, Math.random() * 1.2);
    n.stop(t + 0.5);
  }

  /** Air brakes setting: a high pssht. */
  hiss() {
    const eng = this.eng, ctx = eng.ctx, t = eng.now + 0.01, v = this.st.mix;
    if (v <= 0) return;
    const n = eng.noise(false), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    g.gain.value = 0;
    hp.type = 'highpass'; hp.frequency.value = 2600; hp.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06 * v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.03 * v, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    n.connect(hp).connect(g).connect(this.out);
    n.start(t, Math.random() * 1.1);
    n.stop(t + 0.8);
  }
}
