// pipe-physics.js — a small live rigid-body solver for lengths of steel pipe: the flatbed's spill (pipe-spill.js).
// Each pipe is a capsule (an axis, a radius, its own length) with the mass and inertia of a heavy tube, thrown off
// the bed with a shove and a spin and left to fall, bounce, roll and pile up — stepped every frame, in real time,
// so everything round it takes part as it happens:
//   • the ground: road, sidewalk slab and kerbs anywhere, read off the surface in small columns (a pipe rolling
//     into a kerb stops against it or rides up it, wherever that kerb is);
//   • the walls: every collider in the city world round it — buildings, lamp posts and signal poles (they stand:
//     a pipe bounces off them), parked cars, barriers;
//   • the truck: boxes for the bed, the cab and the stakes still standing;
//   • cars: the player's and the traffic's, set each frame (setCars), as bodies that slide but don't turn — a pipe
//     shoves a car and a car shoves a pipe, by their masses; what each car got is left on it for the caller;
//   • the other pipes.
// Contacts are solved by sequential impulses with friction and some restitution (a steel pipe bounces off the
// road); overlap is pushed out by split impulses, so it adds no bounce. A pipe at rest sleeps until something
// hits it. Hard knocks are queued in `impacts` for the clangs.

const G = 9.81;
const STEP = 1 / 120; // s: fixed substeps
const ITER = 8, PITER = 3; // velocity / push-out passes per step
const BETA = 0.25, SLOP = 0.004; // push-out: share of the overlap taken out per step, and the overlap let be
const ROLL = 1.4; // 1/s: rolling resistance on the road (a pipe on the ground loses spin, so it rolls to a stop)
const SLEEP_V = 0.15, SLEEP_W = 0.3, SLEEP_T = 0.4; // m/s, rad/s, s: still enough for long enough to sleep
const WAKE = 0.6; // m/s: a car or a pipe moving this fast into a sleeping pipe wakes it
const CELL = 0.25; // m: the ground's columns
const SAMPLE = 0.45; // m between the spheres a pipe is read as against the ground, walls and boxes
const E_FIRST = 0.5; // a pipe's first hit on the road: it bounces up and scatters
const E_GROUND = 0.32, E_PIPE = 0.25, E_BOX = 0.15, E_WALL = 0.2, E_CAR = 0.15;
const MU_GROUND = 0.55, MU_PIPE = 0.3, MU_BOX = 0.4, MU_WALL = 0.4, MU_CAR = 0.6;

// scratch for the closest points between two segments
const CP = { s: 0, t: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Closest points between segments p1–q1 and p2–q2 (Ericson): s, t along each, the points into CP. */
function closestSegSeg(p1x, p1y, p1z, q1x, q1y, q1z, p2x, p2y, p2z, q2x, q2y, q2z) {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z, d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
  else if (a <= 1e-9) { s = 0; t = clamp01(f / e); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) { t = 0; s = clamp01(-c / a); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); }
      else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  CP.s = s; CP.t = t;
  CP.ax = p1x + d1x * s; CP.ay = p1y + d1y * s; CP.az = p1z + d1z * s;
  CP.bx = p2x + d2x * t; CP.by = p2y + d2y * t; CP.bz = p2z + d2z * t;
}

/** One direction of a contact (the normal or a tangent), with what's needed to push along it. */
function dirSlot() {
  return { dx: 0, dy: 0, dz: 0, cAx: 0, cAy: 0, cAz: 0, iAx: 0, iAy: 0, iAz: 0, cBx: 0, cBy: 0, cBz: 0, iBx: 0, iBy: 0, iBz: 0, k: 1 };
}

export class PipeSim {
  /**
   * @param {object} o
   *   r          every pipe's radius (m)
   *   height(ix, iz)  the surface's height over ground column (ix, iz) (CELL m squares): road, slab, lawn
   *   world      the city's CollisionWorld (its colliders are walls); `filter` leaves some out (the truck's own)
   *   boxes      static oriented boxes { x, z, c, s (cos / sin of the yaw), hx, hz, y0, y1 } (the truck)
   */
  constructor({ r, height, world = null, filter = null, boxes = [] }) {
    Object.assign(this, { r, height, world, filter });
    this.iA = 1 / (r * r); // a thin-walled tube, unit mass: I = r² about its axis
    this.boxes = boxes.map((b) => {
      const ex = Math.abs(b.c) * b.hx + Math.abs(b.s) * b.hz, ez = Math.abs(b.s) * b.hx + Math.abs(b.c) * b.hz;
      return { ...b, minX: b.x - ex, maxX: b.x + ex, minZ: b.z - ez, maxZ: b.z + ez };
    });
    this.bodies = [];
    this.cars = [];
    this.pool = [];
    this.nc = 0;
    this.t = 0;
    this.acc = 0;
    this.impacts = []; // { i, v, x, y, z }: a hard knock (closing speed v m/s) — drained by the caller
    this._res = {};
    this._hits = [];
  }

  /**
   * A pipe `len` m long at rest at (x, y, z), turned by quaternion q (its axis is its own x), held until
   * `release` s, then let go moving at v [x, y, z] and spinning at w [x, y, z] (rad/s, world axes). `tip`
   * (rad/s): the swing it takes once it drops clear of where it lay (the end that went over the edge first
   * leading it round); `landSpin` (rad/s): the spin it picks up when it first hits the road (one end catching,
   * like a dropped pencil off a desk), so it slews round across the street.
   */
  add({ x, y, z, q, len, release, v, w, tip = 0, landSpin = 0 }) {
    const b = {
      i: this.bodies.length, h: len / 2, iP: 1 / (this.r * this.r / 2 + (len * len) / 12),
      x, y, z, qx: q[0], qy: q[1], qz: q[2], qw: q[3], vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
      pvx: 0, pvy: 0, pvz: 0, pwx: 0, pwy: 0, pwz: 0, ax: 1, ay: 0, az: 0,
      release, kick: { v, w }, tip, landSpin, landed: false, onRoad: false, y0: y, held: true, sleep: false, still: 0, ground: false, touch: 0, lastKnock: -1,
      minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0,
    };
    this.axis(b);
    this.bodies.push(b);
    return b;
  }

  /**
   * The cars round the pipes this frame: [{ x, z, y0 (its ground), top (roof height over it), vx, vz, im (1 /
   * its mass, in pipes; 0: immovable), circles: [{ x, z, r }] }]. After advance(), each carries what the pipes
   * did to it: dvx, dvz (velocity), dpx, dpz (pushed out of them), hit (the hardest closing speed), hx, hz (where).
   */
  setCars(cars) {
    this.cars = cars;
    for (const c of cars) {
      c.car = true;
      c.vx0 = c.vx; c.vz0 = c.vz;
      c.pvx = c.pvz = 0;
      c.dpx = c.dpz = 0;
      c.dvx = c.dvz = 0;
      c.hit = 0;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const q of c.circles) {
        minX = Math.min(minX, q.x - q.r); maxX = Math.max(maxX, q.x + q.r);
        minZ = Math.min(minZ, q.z - q.r); maxZ = Math.max(maxZ, q.z + q.r);
      }
      c.minX = minX; c.maxX = maxX; c.minZ = minZ; c.maxZ = maxZ;
    }
  }

  axis(b) {
    const { qx, qy, qz, qw } = b;
    b.ax = 1 - 2 * (qy * qy + qz * qz);
    b.ay = 2 * (qx * qy + qw * qz);
    b.az = 2 * (qx * qz - qw * qy);
    const h = b.h, r = this.r, ex = Math.abs(b.ax) * h + r, ey = Math.abs(b.ay) * h + r, ez = Math.abs(b.az) * h + r;
    b.minX = b.x - ex; b.maxX = b.x + ex; b.minY = b.y - ey; b.maxY = b.y + ey; b.minZ = b.z - ez; b.maxZ = b.z + ez;
  }

  /** Every pipe off the bed and asleep? */
  get resting() {
    for (const b of this.bodies) if (b.held || !b.sleep) return false;
    return true;
  }

  /** Run the world on by `dt` s of play, in fixed steps (at most four a frame). */
  advance(dt) {
    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step();
    }
    for (const c of this.cars) { c.dvx = c.vx - c.vx0; c.dvz = c.vz - c.vz0; }
  }

  // --- one step ---------------------------------------------------------------------------------------------
  step() {
    const dt = STEP, B = this.bodies;
    this.t += dt;
    for (const b of B) {
      if (b.held && this.t >= b.release) { // let go: the strap's gone, the load shoves it out
        b.held = false;
        const { v, w } = b.kick;
        b.vx = v[0]; b.vy = v[1]; b.vz = v[2]; b.wx = w[0]; b.wy = w[1]; b.wz = w[2];
      }
      b.touch = 0;
      b.onRoad = false;
      if (!this.dyn(b)) continue;
      b.vy -= G * dt;
      b.ground = false;
    }
    this.collide();
    for (const b of B) { // dropped clear of the bed, touching nothing: its swing
      if (b.tip && this.dyn(b) && !b.touch && b.y < b.y0 - 0.6) { b.wy += b.tip; b.tip = 0; }
    }
    if (this.nc) this.solve();
    for (const b of B) { // its first hit on the road: the spin it catches (after the bounce is solved)
      if (b.onRoad && !b.landed) { b.landed = true; b.wy += b.landSpin; }
    }
    for (const b of B) {
      if (!this.dyn(b)) continue;
      this.integrate(b, dt);
      if (!Number.isFinite(b.x + b.y + b.z + b.qw)) { this.reset(b); continue; } // (never: but a lost pipe just stops)
      const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz, w2 = b.wx * b.wx + b.wy * b.wy + b.wz * b.wz;
      if (this.t - b.release > 0.4 && v2 < SLEEP_V * SLEEP_V && w2 < SLEEP_W * SLEEP_W) b.still += dt;
      else b.still = 0;
      if (b.still > SLEEP_T) { b.sleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0; }
    }
    for (const c of this.cars) { c.dpx += c.pvx * dt; c.dpz += c.pvz * dt; c.pvx = c.pvz = 0; }
  }

  dyn(b) { return !b.held && !b.sleep; }

  wake(b) { if (b.sleep) { b.sleep = false; b.still = 0; } }

  reset(b) {
    b.x = (b.minX + b.maxX) / 2; b.y = (b.minY + b.maxY) / 2; b.z = (b.minZ + b.maxZ) / 2;
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
    b.qx = b.qy = b.qz = 0; b.qw = 1;
    b.sleep = true;
    this.axis(b);
  }

  integrate(b, dt) {
    const vx = b.vx + b.pvx, vy = b.vy + b.pvy, vz = b.vz + b.pvz, wx = b.wx + b.pwx, wy = b.wy + b.pwy, wz = b.wz + b.pwz;
    b.x += vx * dt; b.y += vy * dt; b.z += vz * dt;
    const { qx, qy, qz, qw } = b, h = 0.5 * dt;
    b.qx = qx + h * (wx * qw + wy * qz - wz * qy);
    b.qy = qy + h * (wy * qw + wz * qx - wx * qz);
    b.qz = qz + h * (wz * qw + wx * qy - wy * qx);
    b.qw = qw - h * (wx * qx + wy * qy + wz * qz);
    const l = Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1;
    b.qx /= l; b.qy /= l; b.qz /= l; b.qw /= l;
    b.pvx = b.pvy = b.pvz = b.pwx = b.pwy = b.pwz = 0;
    // a pipe on the road rolls to a stop; on the bed or in the air it only loses a little
    const k = Math.exp(-(b.onRoad ? ROLL : 0.05) * dt);
    b.wx *= k; b.wy *= k; b.wz *= k;
    this.axis(b);
  }

  // --- contacts ---------------------------------------------------------------------------------------------
  contact(A, B, px, py, pz, nx, ny, nz, pen, mu, e) {
    let c = this.pool[this.nc];
    if (!c) c = this.pool[this.nc] = { N: dirSlot(), T1: dirSlot(), T2: dirSlot() };
    this.nc++;
    A.touch++;
    if (B && !B.car) B.touch++;
    c.A = A; c.B = B; c.px = px; c.py = py; c.pz = pz; c.nx = nx; c.ny = ny; c.nz = nz; c.pen = pen; c.mu = mu; c.e = e;
    if (ny > 0.5 && !B) A.ground = true;
  }

  /**
   * Spheres along a pipe, SAMPLE m apart, each tested by `test(x, y, z, s)` (which pushes candidate contacts
   * into this._hits as [x, y, z, nx, ny, nz, pen, s]); of those, the two ends of each run (resting on it, or
   * against it) and the deepest become contacts — enough to hold a rigid pipe, few enough to solve.
   */
  sampled(b, test, B, mu, e) {
    const n = Math.max(2, Math.ceil((2 * b.h) / SAMPLE)), hits = this._hits;
    hits.length = 0;
    for (let k = 0; k <= n; k++) {
      const s = -b.h + (2 * b.h * k) / n;
      test(b.x + b.ax * s, b.y + b.ay * s, b.z + b.az * s, s);
    }
    if (!hits.length) return;
    // up-facing and side-facing contacts apart (lying on the road and against a kerb at once)
    for (const up of [true, false]) {
      let lo = null, hi = null, deep = null;
      for (const h of hits) {
        if ((h[4] > 0.7) !== up) continue;
        if (!lo || h[7] < lo[7]) lo = h;
        if (!hi || h[7] > hi[7]) hi = h;
        if (!deep || h[6] > deep[6]) deep = h;
      }
      for (const h of new Set([lo, hi, deep])) if (h) this.contact(b, B, h[0], h[1], h[2], h[3], h[4], h[5], Math.min(h[6], this.r), mu, e);
    }
  }

  collide() {
    this.nc = 0;
    const B = this.bodies;
    for (const b of B) {
      if (b.held) continue;
      if (b.sleep) { // a sleeper only stirs if a car comes into it (or a moving pipe: pipePair)
        if (!this.carNear(b)) continue;
        this.wake(b);
      }
      this.groundContacts(b);
      if (this.world) this.wallContacts(b);
      for (const X of this.boxes) {
        if (b.maxX < X.minX || b.minX > X.maxX || b.maxZ < X.minZ || b.minZ > X.maxZ || b.minY > X.y1 || b.maxY < X.y0) continue;
        this.boxContacts(b, X);
      }
      for (const car of this.cars) {
        if (b.maxX < car.minX || b.minX > car.maxX || b.maxZ < car.minZ || b.minZ > car.maxZ || b.minY > car.y0 + car.top + 0.2) continue;
        this.carContacts(b, car);
      }
    }
    // pipe on pipe
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) {
        const o = B[j], da = this.dyn(a), dO = this.dyn(o);
        if (!da && !dO) continue;
        if (a.maxX < o.minX || a.minX > o.maxX || a.maxY < o.minY || a.minY > o.maxY || a.maxZ < o.minZ || a.minZ > o.maxZ) continue;
        this.pipePair(da ? a : o, da ? o : a);
      }
    }
  }

  /** Is a moving car touching sleeping pipe b? */
  carNear(b) {
    for (const car of this.cars) {
      if (Math.hypot(car.vx, car.vz) < WAKE) continue;
      if (b.maxX < car.minX - 0.2 || b.minX > car.maxX + 0.2 || b.maxZ < car.minZ - 0.2 || b.minZ > car.maxZ + 0.2 || b.minY > car.y0 + car.top) continue;
      for (const q of car.circles) if (this.segPoint2(b, q.x, q.z) < (q.r + this.r + 0.15) ** 2) return true;
    }
    return false;
  }

  /** Squared horizontal distance from (x, z) to pipe b's axis (ground projection); the point's s into this._s. */
  segPoint2(b, x, z) {
    const ex = b.ax * b.h, ez = b.az * b.h, l2 = 4 * (ex * ex + ez * ez);
    let t = l2 > 1e-9 ? ((x - (b.x - ex)) * 2 * ex + (z - (b.z - ez)) * 2 * ez) / l2 : 0.5;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    this._s = -b.h + 2 * b.h * t;
    const px = b.x - ex + 2 * ex * t, pz = b.z - ez + 2 * ez * t;
    return (x - px) ** 2 + (z - pz) ** 2;
  }

  /**
   * The ground under and beside each sphere along the pipe, as columns CELL m square up to the surface (the
   * terrain plus the slab): the top of the one under it, the edge or face of a kerb beside it.
   */
  groundContacts(b) {
    const r = this.r, H = this.height;
    this.sampled(b, (x, y, z, s) => {
      const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
      if (y - r > H(ix, iz) + 0.3) return; // (well clear of the ground under it, and no kerb is that tall)
      let best = 0, bx = 0, by = 0, bz = 0, bnx = 0, bny = 1, bnz = 0;
      const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const top = H(i, j), x0 = i * CELL, z0 = j * CELL;
          const qx = x < x0 ? x0 : x > x0 + CELL ? x0 + CELL : x, qz = z < z0 ? z0 : z > z0 + CELL ? z0 + CELL : z, qy = y < top ? y : top;
          let dx = x - qx, dy = y - qy, dz = z - qz, pen;
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-6) { dx = 0; dy = 1; dz = 0; pen = r + (top - y); } // (its middle is down in the column: straight up)
          else { pen = r - d; dx /= d; dy /= d; dz /= d; }
          if (pen > best) { best = pen; bx = qx; by = qy; bz = qz; bnx = dx; bny = dy; bnz = dz; }
        }
      }
      if (best > 0) { this._hits.push([bx, by, bz, bnx, bny, bnz, best, s]); b.onRoad = true; }
    }, null, MU_GROUND, b.landed ? E_GROUND : E_FIRST);
  }

  /** The city's colliders round it, as walls (posts and poles included: they stand). */
  wallContacts(b) {
    const r = this.r, res = this._res, world = this.world;
    this.sampled(b, (x, y, z, s) => {
      if (y - r > 4.5) return; // (flying over the cars and posts)
      world.resolveCircle(x, z, r, res, this.filter);
      if (!res.hit || res.depth <= 1e-4) return;
      this._hits.push([x - res.nx * r, y, z - res.nz * r, res.nx, 0, res.nz, Math.min(res.depth, r), s]);
    }, null, MU_WALL, E_WALL);
  }

  /** The truck's boxes. */
  boxContacts(b, X) {
    const r = this.r;
    this.sampled(b, (px, py, pz, s) => {
      const dx = px - X.x, dz = pz - X.z, lx = dx * X.c - dz * X.s, lz = dx * X.s + dz * X.c;
      const qx = Math.max(-X.hx, Math.min(X.hx, lx)), qy = Math.max(X.y0, Math.min(X.y1, py)), qz = Math.max(-X.hz, Math.min(X.hz, lz));
      let ex = lx - qx, ey = py - qy, ez = lz - qz;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 >= r * r) return;
      let pen, ox = qx, oy = qy, oz = qz;
      if (d2 > 1e-10) { const d = Math.sqrt(d2); ex /= d; ey /= d; ez /= d; pen = r - d; }
      else { // inside: out through the nearest face
        const f = [X.hx - lx, lx + X.hx, X.y1 - py, py - X.y0, X.hz - lz, lz + X.hz];
        let m = 0;
        for (let i = 1; i < 6; i++) if (f[i] < f[m]) m = i;
        ex = m === 0 ? 1 : m === 1 ? -1 : 0; ey = m === 2 ? 1 : m === 3 ? -1 : 0; ez = m === 4 ? 1 : m === 5 ? -1 : 0;
        pen = r + f[m];
        if (m < 2) ox = ex * X.hx; else if (m < 4) oy = ey > 0 ? X.y1 : X.y0; else oz = ez * X.hz;
      }
      this._hits.push([X.x + ox * X.c + oz * X.s, oy, X.z - ox * X.s + oz * X.c, ex * X.c + ez * X.s, ey, -ex * X.s + ez * X.c, pen, s]);
    }, null, MU_BOX, E_BOX);
  }

  /**
   * A car: each of its circles a short upright cylinder, roof at `top`. A pipe comes against its side, or lies
   * across its roof; the car takes the shove sideways only (it doesn't lift or tip).
   */
  carContacts(b, car) {
    const r = this.r;
    for (const q of car.circles) {
      const d2 = this.segPoint2(b, q.x, q.z), rr = q.r + r;
      if (d2 >= rr * rr) continue;
      const s = this._s, px = b.x + b.ax * s, py = b.y + b.ay * s, pz = b.z + b.az * s, roof = car.y0 + car.top;
      if (py - r > roof - 0.15) { // over it: on the roof
        const pen = roof + r - py;
        if (pen > 0) this.contact(b, car, px, roof, pz, 0, 1, 0, Math.min(pen, r), MU_CAR, E_CAR);
        continue;
      }
      if (py + r < car.y0 + 0.1) continue; // (under it: never)
      const d = Math.sqrt(d2);
      let nx, nz;
      if (d > 1e-3) { nx = (px - q.x) / d; nz = (pz - q.z) / d; }
      else { nx = -b.az; nz = b.ax; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; }
      this.contact(b, car, px - nx * r, py, pz - nz * r, nx, 0, nz, Math.min(rr - d, r), MU_CAR, E_CAR);
    }
  }

  /** Pipe A (moving) against pipe O: one contact where the axes come closest, two along a near-parallel overlap. */
  pipePair(A, O) {
    const rr = 2 * this.r;
    const dot = A.ax * O.ax + A.ay * O.ay + A.az * O.az;
    if (O.sleep && (Math.hypot(A.vx, A.vy, A.vz) > WAKE || Math.hypot(A.wx, A.wy, A.wz) * A.h > WAKE * 2)) {
      closestSegSeg(A.x - A.ax * A.h, A.y - A.ay * A.h, A.z - A.az * A.h, A.x + A.ax * A.h, A.y + A.ay * A.h, A.z + A.az * A.h,
        O.x - O.ax * O.h, O.y - O.ay * O.h, O.z - O.az * O.h, O.x + O.ax * O.h, O.y + O.ay * O.h, O.z + O.az * O.h);
      if (Math.hypot(CP.ax - CP.bx, CP.ay - CP.by, CP.az - CP.bz) < rr + 0.02) this.wake(O);
    }
    const Bd = this.dyn(O) ? O : null;
    if (Math.abs(dot) > 0.985) {
      // lying side by side: hold it at both ends of the overlap, so a pipe resting along another doesn't rock
      const s0 = (O.x - O.ax * O.h - A.x) * A.ax + (O.y - O.ay * O.h - A.y) * A.ay + (O.z - O.az * O.h - A.z) * A.az;
      const s1 = (O.x + O.ax * O.h - A.x) * A.ax + (O.y + O.ay * O.h - A.y) * A.ay + (O.z + O.az * O.h - A.z) * A.az;
      const lo = Math.max(-A.h, Math.min(s0, s1)), hi = Math.min(A.h, Math.max(s0, s1));
      if (hi - lo > 0.05) {
        for (const s of [lo, hi]) {
          const px = A.x + A.ax * s, py = A.y + A.ay * s, pz = A.z + A.az * s;
          let t = (px - O.x) * O.ax + (py - O.y) * O.ay + (pz - O.z) * O.az;
          t = Math.max(-O.h, Math.min(O.h, t));
          const qx = O.x + O.ax * t, qy = O.y + O.ay * t, qz = O.z + O.az * t;
          const dx = px - qx, dy = py - qy, dz = pz - qz, d = Math.hypot(dx, dy, dz);
          if (d >= rr || d < 1e-6) continue;
          this.contact(A, Bd, (px + qx) / 2, (py + qy) / 2, (pz + qz) / 2, dx / d, dy / d, dz / d, rr - d, MU_PIPE, E_PIPE);
        }
        return;
      }
    }
    closestSegSeg(A.x - A.ax * A.h, A.y - A.ay * A.h, A.z - A.az * A.h, A.x + A.ax * A.h, A.y + A.ay * A.h, A.z + A.az * A.h,
      O.x - O.ax * O.h, O.y - O.ay * O.h, O.z - O.az * O.h, O.x + O.ax * O.h, O.y + O.ay * O.h, O.z + O.az * O.h);
    const dx = CP.ax - CP.bx, dy = CP.ay - CP.by, dz = CP.az - CP.bz, d = Math.hypot(dx, dy, dz);
    if (d >= rr || d < 1e-6) return;
    this.contact(A, Bd, (CP.ax + CP.bx) / 2, (CP.ay + CP.by) / 2, (CP.az + CP.bz) / 2, dx / d, dy / d, dz / d, rr - d, MU_PIPE, E_PIPE);
  }

  // --- the solver -------------------------------------------------------------------------------------------
  /** Fill in direction slot D for contact c along (dx, dy, dz). */
  prepDir(c, D, dx, dy, dz) {
    const A = c.A, Bd = c.B;
    D.dx = dx; D.dy = dy; D.dz = dz;
    D.cAx = c.ray * dz - c.raz * dy; D.cAy = c.raz * dx - c.rax * dz; D.cAz = c.rax * dy - c.ray * dx;
    this.invI(A, D.cAx, D.cAy, D.cAz);
    D.iAx = this._ix; D.iAy = this._iy; D.iAz = this._iz;
    let k = 1 + D.cAx * D.iAx + D.cAy * D.iAy + D.cAz * D.iAz;
    if (Bd?.car) k += Bd.im * (dx * dx + dz * dz); // a car slides, but doesn't lift or turn
    else if (Bd) {
      D.cBx = c.rby * dz - c.rbz * dy; D.cBy = c.rbz * dx - c.rbx * dz; D.cBz = c.rbx * dy - c.rby * dx;
      this.invI(Bd, D.cBx, D.cBy, D.cBz);
      D.iBx = this._ix; D.iBy = this._iy; D.iBz = this._iz;
      k += 1 + D.cBx * D.iBx + D.cBy * D.iBy + D.cBz * D.iBz;
    }
    D.k = 1 / k;
  }

  invI(b, tx, ty, tz) {
    const d = b.ax * tx + b.ay * ty + b.az * tz, f = (this.iA - b.iP) * d;
    this._ix = b.iP * tx + f * b.ax; this._iy = b.iP * ty + f * b.ay; this._iz = b.iP * tz + f * b.az;
  }

  vel(c, D) {
    const A = c.A, Bd = c.B;
    let v = A.vx * D.dx + A.vy * D.dy + A.vz * D.dz + A.wx * D.cAx + A.wy * D.cAy + A.wz * D.cAz;
    if (Bd?.car) v -= Bd.vx * D.dx + Bd.vz * D.dz;
    else if (Bd) v -= Bd.vx * D.dx + Bd.vy * D.dy + Bd.vz * D.dz + Bd.wx * D.cBx + Bd.wy * D.cBy + Bd.wz * D.cBz;
    return v;
  }

  push(c, D, l) {
    const A = c.A, Bd = c.B;
    A.vx += l * D.dx; A.vy += l * D.dy; A.vz += l * D.dz; A.wx += l * D.iAx; A.wy += l * D.iAy; A.wz += l * D.iAz;
    if (Bd?.car) { Bd.vx -= l * D.dx * Bd.im; Bd.vz -= l * D.dz * Bd.im; }
    else if (Bd) { Bd.vx -= l * D.dx; Bd.vy -= l * D.dy; Bd.vz -= l * D.dz; Bd.wx -= l * D.iBx; Bd.wy -= l * D.iBy; Bd.wz -= l * D.iBz; }
  }

  pvel(c, D) {
    const A = c.A, Bd = c.B;
    let v = A.pvx * D.dx + A.pvy * D.dy + A.pvz * D.dz + A.pwx * D.cAx + A.pwy * D.cAy + A.pwz * D.cAz;
    if (Bd?.car) v -= Bd.pvx * D.dx + Bd.pvz * D.dz;
    else if (Bd) v -= Bd.pvx * D.dx + Bd.pvy * D.dy + Bd.pvz * D.dz + Bd.pwx * D.cBx + Bd.pwy * D.cBy + Bd.pwz * D.cBz;
    return v;
  }

  ppush(c, D, l) {
    const A = c.A, Bd = c.B;
    A.pvx += l * D.dx; A.pvy += l * D.dy; A.pvz += l * D.dz; A.pwx += l * D.iAx; A.pwy += l * D.iAy; A.pwz += l * D.iAz;
    if (Bd?.car) { Bd.pvx -= l * D.dx * Bd.im; Bd.pvz -= l * D.dz * Bd.im; }
    else if (Bd) { Bd.pvx -= l * D.dx; Bd.pvy -= l * D.dy; Bd.pvz -= l * D.dz; Bd.pwx -= l * D.iBx; Bd.pwy -= l * D.iBy; Bd.pwz -= l * D.iBz; }
  }

  solve() {
    const n = this.nc, P = this.pool, dt = STEP;
    for (let i = 0; i < n; i++) {
      const c = P[i], A = c.A, Bd = c.B;
      c.rax = c.px - A.x; c.ray = c.py - A.y; c.raz = c.pz - A.z;
      if (Bd && !Bd.car) { c.rbx = c.px - Bd.x; c.rby = c.py - Bd.y; c.rbz = c.pz - Bd.z; }
      this.prepDir(c, c.N, c.nx, c.ny, c.nz);
      // the tangents: along the sliding, if it slides, else any pair across the normal
      const vn = this.vel(c, c.N);
      let tx = A.vx + A.wy * c.raz - A.wz * c.ray, ty = A.vy + A.wz * c.rax - A.wx * c.raz, tz = A.vz + A.wx * c.ray - A.wy * c.rax;
      if (Bd?.car) { tx -= Bd.vx; tz -= Bd.vz; }
      else if (Bd) { tx -= Bd.vx + Bd.wy * c.rbz - Bd.wz * c.rby; ty -= Bd.vy + Bd.wz * c.rbx - Bd.wx * c.rbz; tz -= Bd.vz + Bd.wx * c.rby - Bd.wy * c.rbx; }
      tx -= vn * c.nx; ty -= vn * c.ny; tz -= vn * c.nz;
      let tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-4) {
        if (Math.abs(c.nx) < 0.9) { tx = 0; ty = c.nz; tz = -c.ny; } else { tx = -c.nz; ty = 0; tz = c.nx; }
        tl = Math.hypot(tx, ty, tz);
      }
      tx /= tl; ty /= tl; tz /= tl;
      this.prepDir(c, c.T1, tx, ty, tz);
      this.prepDir(c, c.T2, c.ny * tz - c.nz * ty, c.nz * tx - c.nx * tz, c.nx * ty - c.ny * tx);
      c.bias = vn < -0.8 ? -c.e * vn : 0; // a bounce off a hard knock only
      c.ln = c.lt1 = c.lt2 = c.lp = 0;
      if (vn < -2.2) this.knock(A, -vn, c);
      if (Bd?.car && -vn > Bd.hit) { Bd.hit = -vn; Bd.hx = c.px; Bd.hz = c.pz; }
    }
    for (let it = 0; it < ITER; it++) {
      for (let i = 0; i < n; i++) {
        const c = P[i];
        let l = (c.bias - this.vel(c, c.N)) * c.N.k, nl = Math.max(0, c.ln + l);
        l = nl - c.ln; c.ln = nl;
        if (l) this.push(c, c.N, l);
        const max = c.mu * c.ln;
        l = -this.vel(c, c.T1) * c.T1.k; nl = Math.max(-max, Math.min(max, c.lt1 + l)); l = nl - c.lt1; c.lt1 = nl;
        if (l) this.push(c, c.T1, l);
        l = -this.vel(c, c.T2) * c.T2.k; nl = Math.max(-max, Math.min(max, c.lt2 + l)); l = nl - c.lt2; c.lt2 = nl;
        if (l) this.push(c, c.T2, l);
      }
    }
    for (let it = 0; it < PITER; it++) {
      for (let i = 0; i < n; i++) {
        const c = P[i];
        let l = ((BETA * Math.max(0, c.pen - SLOP)) / dt - this.pvel(c, c.N)) * c.N.k, nl = Math.max(0, c.lp + l);
        l = nl - c.lp; c.lp = nl;
        if (l) this.ppush(c, c.N, l);
      }
    }
  }

  /** A hard knock for pipe b (for the clangs): at most one every 0.15 s per pipe. */
  knock(b, v, c) {
    if (this.t - b.lastKnock < 0.15) return;
    b.lastKnock = this.t;
    this.impacts.push({ i: b.i, v, x: c.px, y: c.py, z: c.pz });
  }
}

export const PIPE_CELL = CELL;
