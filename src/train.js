// train.js — CTA 'L' trains on the elevated, styled after CTA 5000-series rolling stock: brushed
// stainless cars with a red / white / blue stripe, dark window bands, roof HVAC pods, route-coloured
// destination signs and rubber bellows between cars. Three services share the structure:
//   • Orange Line circulating the Loop (clockwise: east on Lake)
//   • Brown Line in from the north over the Wells St bridge, round the Loop, back out north
//   • Green Line up from the South Side, north on Wabash, west on Lake and out over the Lake St bridge
//     (and the other way on the next trip)
// Trains keep right-hand running, ease into every station they pass, and hold back if another
// train occupies the track ahead (block signalling, so they never overlap at Tower 18), and stop short of the
// Wells St and Lake St bridges while their leaves are up (bridge-lift.js). The legs run on
// past the model's frame: a train leaving the map rolls off the edge car by car and is gone.
// In December, one train (the Loop's) runs as the Holiday Train: its cars carry strings of coloured lights, a
// red / white / green stripe and a wreath on each side, and one car is an open flat car carrying Santa's
// sleigh and his three reindeer.
import * as THREE from 'three';
import { PartBuilder, assembleVehicle } from './car.js';
import { Polyline, offsetPolyline } from './path.js';
import { groundAt } from './terrain.js';
import { toon, vehicleMaterial } from './materials.js';
import { MONTH } from './calendar.js';

const CAR_LEN = 14.6; // 48 ft
const GAP = 1.0;
const W = 2.84;
const CARS = 4;
const STEEL = '#d5d9e0', STEEL_DARK = '#a7adb8', GLASS = '#283040', ROOF = '#c4c9d2', UNDER = '#4a4f5c';
const STRIPES = [['#c8323c', 2.22], ['#f6f6f4', 2.12], ['#1f4fa3', 2.02]]; // red / white / blue
const HOLIDAY_STRIPES = [['#c8323c', 2.22], ['#f6f6f4', 2.12], ['#1f8a4c', 2.02]]; // red / white / green
const LIGHT_COLORS = ['#ff3b30', '#ffd23f', '#3ddc6a', '#3fa9ff']; // red, gold, green, blue bulbs
const SLEIGH_Z = -3.6; // flat car local z of the sleigh; Santa sits at SLEIGH_Z + 0.5

function buildCtaCar(cab, routeColor, holiday = false) {
  const pb = new PartBuilder();
  const L = CAR_LEN;
  // running gear
  for (const z of [-L / 2 + 2.4, L / 2 - 2.4]) {
    pb.box(0, 0.62, z, W - 0.55, 0.55, 2.7, '#30333d');
    for (const dz of [-0.9, 0.9]) for (const s of [-1, 1]) pb.wheel(s * 1.0, 0.42, z + dz, 0.42, 0.22, '#22242b');
  }
  pb.box(0, 1.0, 0, W - 0.3, 0.32, L - 1.0, UNDER);
  // body shell
  pb.box(0, 1.38, 0, W, 0.5, L, STEEL_DARK);
  pb.box(0, 2.38, 0, W, 1.5, L, STEEL);
  pb.box(0, 2.76, 0, W + 0.04, 0.82, L - 0.9, GLASS); // window band
  for (const [c, y] of holiday ? HOLIDAY_STRIPES : STRIPES) pb.box(0, y, 0, W + 0.05, 0.09, L - 0.5, c);
  if (holiday) { // a wreath with a red bow on each side, between the doors
    for (const s of [-1, 1]) for (const z of [-2.35, 2.35]) {
      pb.box(s * (W / 2 + 0.05), 2.76, z, 0.06, 0.96, 0.96, '#1f8a4c');
      pb.box(s * (W / 2 + 0.055), 2.76, z, 0.07, 0.46, 0.46, GLASS);
      pb.box(s * (W / 2 + 0.06), 2.2, z, 0.07, 0.18, 0.34, '#c8323c');
    }
  }
  // three sliding doors per side (break the window band and stripes)
  for (const z of [-4.7, 0, 4.7]) {
    pb.box(0, 2.15, z, W + 0.06, 2.05, 1.32, '#bfc4cd');
    pb.box(0, 2.78, z, W + 0.08, 0.78, 0.92, GLASS);
    pb.box(0, 2.15, z, W + 0.085, 2.0, 0.04, '#8a909c');
  }
  // roof + HVAC pods
  pb.taper(3.13, 3.5, { x: W / 2, z0: -L / 2, z1: L / 2 }, { x: W / 2 - 0.42, z0: -L / 2 + 0.15, z1: L / 2 - 0.15 }, ROOF);
  for (const z of [-3.9, 3.9]) {
    pb.box(0, 3.68, z, 1.85, 0.36, 2.7, '#b1b7c1');
    pb.box(0, 3.88, z, 1.35, 0.05, 2.0, '#5d6473');
  }
  // side run signs in the route colour, just behind the cab door
  pb.box(0, 3.0, L / 2 - 2.3, W + 0.09, 0.22, 0.95, routeColor);
  if (cab) {
    // black front mask, windscreen, destination sign, headlights + marker lights
    pb.box(0, 2.3, L / 2 + 0.04, W - 0.08, 2.3, 0.12, '#1b1e25');
    pb.box(0, 2.82, L / 2 + 0.11, W - 0.62, 0.92, 0.05, '#3d4a5e');
    pb.box(0, 3.33, L / 2 + 0.12, 1.6, 0.3, 0.05, routeColor);
    pb.box(0, 3.33, L / 2 + 0.15, 0.95, 0.1, 0.03, '#f8f8f4');
    for (const s of [-1, 1]) {
      pb.box(s * 0.95, 1.58, L / 2 + 0.12, 0.34, 0.2, 0.05, '#fff1bf');
      pb.box(s * 0.95, 1.86, L / 2 + 0.12, 0.2, 0.12, 0.05, '#e8403d');
    }
  } else {
      pb.box(0, 2.3, L / 2 + 0.03, W - 0.2, 2.3, 0.06, '#9aa0ab');
  }
  pb.box(0, 2.3, -L / 2 - 0.03, W - 0.2, 2.3, 0.06, '#9aa0ab');
  return pb.build();
}

// --- Holiday Train decorations --------------------------------------------------------------------
let bulbMat = null;
/** Unlit bulbs: the holiday lights read bright in sun and shade, day and night. */
function bulbMaterial() {
  return (bulbMat ??= new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true }));
}
/** One mesh of coloured bulbs from a PartBuilder. */
function bulbMesh(pb) {
  const m = new THREE.Mesh(pb.build().geometry, bulbMaterial());
  m.name = 'holiday-lights';
  return m;
}
/** Strings of bulbs along both sides of a holiday car: one row under the windows, one at the roof edge. */
function buildHolidayLights() {
  const pb = new PartBuilder(), L = CAR_LEN, step = 0.9;
  for (const s of [-1, 1]) {
    let i = s > 0 ? 0 : 2;
    for (let z = -L / 2 + 0.6; z <= L / 2 - 0.6; z += step, i++) {
      pb.box(s * (W / 2 + 0.05), 1.84, z, 0.12, 0.12, 0.12, LIGHT_COLORS[i % LIGHT_COLORS.length]);
      pb.box(s * (W / 2 - 0.09), 3.28, z, 0.13, 0.13, 0.13, LIGHT_COLORS[(i + 2) % LIGHT_COLORS.length]);
    }
  }
  return pb;
}
/** Bulbs along the side boards and ends of the flat car. */
function buildFlatCarLights() {
  const pb = new PartBuilder(), L = CAR_LEN, step = 0.9;
  for (const s of [-1, 1]) {
    let i = s > 0 ? 1 : 3;
    for (let z = -L / 2 + 0.6; z <= L / 2 - 0.6; z += step, i++) {
      pb.box(s * (W / 2 - 0.06), 1.76, z, 0.12, 0.12, 0.12, LIGHT_COLORS[i % LIGHT_COLORS.length]);
    }
  }
  for (const e of [-1, 1]) {
    for (let x = -1.0, i = 0; x <= 1.0; x += 0.5, i++) {
      pb.box(x, 1.76, e * (L / 2 - 0.18), 0.12, 0.12, 0.12, LIGHT_COLORS[(i + (e > 0 ? 1 : 3)) % LIGHT_COLORS.length]);
    }
  }
  return pb;
}
/** The open flat car: timber deck and low red side boards, with Santa's sleigh and three reindeer. */
function buildFlatCar() {
  const pb = new PartBuilder(), L = CAR_LEN;
  // running gear (as the other cars)
  for (const z of [-L / 2 + 2.4, L / 2 - 2.4]) {
    pb.box(0, 0.62, z, W - 0.55, 0.55, 2.7, '#30333d');
    for (const dz of [-0.9, 0.9]) for (const s of [-1, 1]) pb.wheel(s * 1.0, 0.42, z + dz, 0.42, 0.22, '#22242b');
  }
  pb.box(0, 1.0, 0, W - 0.3, 0.32, L - 1.0, UNDER);
  pb.box(0, 1.22, 0, W, 0.16, L, '#8a6246'); // timber deck
  for (const s of [-1, 1]) pb.box(s * (W / 2 - 0.06), 1.5, 0, 0.1, 0.4, L - 0.4, '#c8323c'); // low red side boards
  for (const z of [-L / 2 + 0.16, L / 2 - 0.16]) pb.box(0, 1.5, z, W - 0.2, 0.4, 0.1, '#c8323c');
  // a white layer of snow over the whole deck, capping the side boards, with a few little drifts
  const SNOW = '#f4f7fb';
  pb.box(0, 1.325, 0, W - 0.12, 0.05, L - 0.3, SNOW);
  for (const s of [-1, 1]) pb.box(s * (W / 2 - 0.06), 1.73, 0, 0.14, 0.06, L - 0.38, SNOW);
  for (const z of [-L / 2 + 0.16, L / 2 - 0.16]) pb.box(0, 1.73, z, W - 0.16, 0.06, 0.14, SNOW);
  for (const [x, z, sx, sz] of [[-0.9, -2.2, 0.7, 0.9], [0.9, -4.6, 0.6, 1.0], [-0.8, 5.4, 0.7, 0.8], [0.8, -1.0, 0.5, 0.7]]) pb.box(x, 1.42, z, sx, 0.18, sz, SNOW);
  // the sleigh, rear half of the deck
  const SZ = SLEIGH_Z, RED = '#c8323c', GOLD = '#e8b93a', WHITE = '#f6f6f4', SKIN = '#f2c9a0';
  for (const s of [-1, 1]) {
    pb.box(s * 0.5, 1.36, SZ, 0.08, 0.08, 2.5, GOLD); // runners
    pb.box(s * 0.5, 1.52, SZ + 1.22, 0.08, 0.3, 0.08, GOLD); // curled front
    pb.box(s * 0.54, 1.9, SZ, 0.03, 0.08, 1.9, GOLD); // gold side stripe
  }
  pb.box(0, 1.48, SZ, 1.09, 0.08, 2.04, GOLD);
  pb.box(0, 1.75, SZ, 1.05, 0.6, 2.0, RED);
  pb.box(0, 2.12, SZ - 1.0, 1.05, 0.5, 0.2, RED); // high back
  pb.box(0, 2.4, SZ - 1.0, 1.09, 0.06, 0.22, GOLD);
  // dark green lining inside the sleigh, so Santa's red coat stands out from the red shell
  pb.box(0, 2.06, SZ, 0.9, 0.05, 1.86, '#1f5c33');
  pb.box(0, 2.12, SZ - 0.88, 0.9, 0.44, 0.05, '#1f5c33');
  // Santa, sitting in the sleigh and facing forward
  pb.box(0, 1.84, SZ + 0.1, 0.64, 0.1, 0.54, '#2a2a30'); // belt
  pb.box(0, 2.08, SZ + 0.1, 0.6, 0.62, 0.5, RED); // coat
  pb.box(0.36, 2.08, SZ + 0.45, 0.16, 0.16, 0.4, RED); // one arm out to the reins (the other is the waving arm)
  pb.box(0, 2.56, SZ + 0.1, 0.36, 0.34, 0.34, SKIN); // head
  pb.box(0, 2.38, SZ + 0.28, 0.36, 0.3, 0.12, WHITE); // beard
  pb.box(0, 2.72, SZ + 0.1, 0.42, 0.08, 0.4, WHITE); // hat brim
  pb.box(0, 2.82, SZ + 0.08, 0.38, 0.22, 0.36, RED); // hat
  pb.box(0.1, 2.94, SZ - 0.1, 0.12, 0.12, 0.12, WHITE); // bobble
  // two reins, one to each row of reindeer
  for (const sx of [-1, 1]) pb.box(sx * 0.6, 2.12, SZ + 0.95, 0.05, 0.05, 1.8, '#3a2a20');
  // six reindeer: two rows of three ahead of the sleigh (the lead one has a red nose)
  const BROWN = '#8a5a3c', ANTLER = '#d9c5a0';
  for (const sx of [-1, 1]) for (const [z, k] of [[-0.6, 0], [1.6, 1], [3.8, 2]]) {
    const x = sx * 0.72;
    for (const s of [-1, 1]) for (const dz of [-0.38, 0.38]) pb.box(x + s * 0.15, 1.6, z + dz, 0.1, 0.5, 0.1, '#7a4f36'); // legs
    pb.box(x, 1.92, z, 0.44, 0.44, 1.15, BROWN); // body
    pb.box(x, 1.98, z - 0.62, 0.12, 0.18, 0.12, BROWN); // tail
    pb.box(x, 2.28, z + 0.5, 0.24, 0.52, 0.24, BROWN); // neck
    pb.box(x, 2.56, z + 0.72, 0.28, 0.28, 0.46, BROWN); // head
    for (const s of [-1, 1]) {
      pb.box(x + s * 0.14, 2.82, z + 0.64, 0.06, 0.34, 0.06, ANTLER); // antlers
      pb.box(x + s * 0.24, 2.9, z + 0.64, 0.2, 0.06, 0.06, ANTLER);
    }
    if (k === 2 && sx > 0) pb.box(x, 2.54, z + 0.97, 0.13, 0.13, 0.1, '#ff3b30'); // Rudolph's nose
  }
  return pb.build();
}

/** Santa's waving arm, built from the shoulder pivot (0, 0, 0) with the sleeve pointing up. */
function buildWavingArm() {
  const pb = new PartBuilder(), RED = '#c8323c';
  pb.box(0, 0.17, 0, 0.16, 0.36, 0.16, RED); // sleeve
  pb.box(0, 0.38, 0, 0.22, 0.08, 0.22, '#f6f6f4'); // white trim at the end of the sleeve
  pb.box(0, 0.49, 0, 0.16, 0.16, 0.16, '#f2c9a0'); // hand
  return pb.build().geometry;
}

const _a = {}, _b = {};

class CtaTrain {
  constructor(scene, route, map, startFrac, bellowGeo, bellowMat, holiday = false) {
    const E = map.elevated;
    this.route = route;
    this.railTop = E.railTop;
    this.closed = route.closed;
    this.E = E;
    const trip = (pts) => {
      const centre = route.closed ? [...pts, pts[0]] : pts;
      const track = offsetPolyline(centre, E.trackOffset); // right-hand running
      return { path: new Polyline((route.closed ? track.slice(0, -1) : track).flat(), route.closed) };
    };
    // a through route (bidir) alternates direction trip by trip
    this.trips = [trip(route.pts), ...(route.bidir && !route.closed ? [trip(route.pts.slice().reverse())] : [])];
    this.trip = 0;
    this.path = this.trips[0].path;
    this.length = CARS * CAR_LEN + (CARS - 1) * GAP;
    const lead = buildCtaCar(true, route.color), mid = buildCtaCar(false, route.color);
    const FLAT_CAR = 1; // the second car is the open flat car with Santa and the reindeer
    this.cars = [];
    for (let i = 0; i < CARS; i++) {
      let g;
      if (holiday && i === FLAT_CAR) {
        g = assembleVehicle(buildFlatCar());
        g.add(bulbMesh(buildFlatCarLights()));
        // Santa's waving arm: its own mesh, pivoting at the shoulder (buttons around the z axis)
        const arm = new THREE.Mesh(buildWavingArm(), vehicleMaterial());
        arm.name = 'santa-wave';
        arm.position.set(-0.34, 2.17, SLEIGH_Z + 0.5);
        arm.castShadow = true;
        arm.receiveShadow = true; // so the arm shades like Santa's face and coat (the body mesh receives shadows)
        g.add(arm);
        this.waveArm = arm;
        this.waveT = Math.random() * 6.28;
      } else if (holiday) {
        g = assembleVehicle(buildCtaCar(i === 0 || i === CARS - 1, route.color, true));
        g.add(bulbMesh(buildHolidayLights()));
      } else {
        g = assembleVehicle(i === 0 || i === CARS - 1 ? lead : mid);
      }
      g.rotation.order = 'YXZ';
      g.name = `L-${route.id}-${i}`;
      scene.add(g);
      this.cars.push(g);
    }
    this.bellows = [];
    for (let i = 0; i < CARS - 1; i++) {
      const m = new THREE.Mesh(bellowGeo, bellowMat);
      m.rotation.order = 'YXZ';
      m.castShadow = true;
      scene.add(m);
      this.bellows.push(m);
    }
    // stations each trip passes (platform centre → arc length along its track)
    const tmp = {};
    for (const t of this.trips) {
      t.stops = [];
      for (const st of E.stations) {
        // every pass by the platform counts (the Brown Line calls at Merchandise Mart both ways)
        let best = -1, bd = Infinity;
        for (let s = 0; s <= t.path.length; s += 1) {
          t.path.sample(s, tmp);
          const d = (tmp.x - st.x) ** 2 + (tmp.z - st.z) ** 2;
          if (d < 49) { if (d < bd) { bd = d; best = s; } }
          else if (best >= 0) { t.stops.push({ name: st.name, s: best }); best = -1; bd = Infinity; }
        }
        if (best >= 0) t.stops.push({ name: st.name, s: best });
      }
      t.stops.sort((a, b) => a.s - b.s);
    }
    this.stops = this.trips[0].stops;
    this.head = this.length + startFrac * (this.path.length - this.length);
    this.speed = 0;
    this.maxSpeed = 15;
    this.dwell = 0;
    this.passed = new Set();
    this.hiddenFor = 0;
    this.points = []; // occupied track points (for other trains' block checks)
    this.place();
  }

  get middle() {
    return this.head - this.length / 2;
  }

  /** Signed distance from the train's middle to a platform centre (wrapped to ±half a lap on the Loop). */
  stopDist(stop) {
    let d = stop.s - this.middle;
    if (this.closed) {
      const P = this.path.length;
      d = ((d % P) + P) % P;
      if (d > P / 2) d -= P;
    }
    return d;
  }

  /** Distance we may still travel before having to stop (next station, blocked track, end of line). */
  limit(others) {
    const P = this.path.length;
    let lim = Infinity;
    for (const stop of this.stops) {
      if (this.passed.has(stop)) continue;
      const d = this.stopDist(stop);
      if (d < -2) continue;
      lim = Math.min(lim, Math.max(0, d));
    }
    // a movable bridge ahead that's lifting: stop short of it (once on it, run on through — it waits for us)
    for (const gt of this.trips[this.trip].gates ?? []) {
      if (!gt.gate.blocked()) continue;
      let d = gt.s - this.head;
      if (this.closed) { d = ((d % P) + P) % P; if (d > P / 2) d -= P; }
      if (d >= 0) lim = Math.min(lim, Math.max(0, d - 4));
    }
    // block signal: anything of another train on our track ahead
    for (let ds = 2; ds <= 70; ds += 3) {
      const s = this.head + ds;
      if (!this.closed && s > P) break;
      this.path.sample(s, _a);
      for (const o of others) {
        if (o === this || o.hiddenFor > 0) continue;
        for (const p of o.points) {
          if ((p.x - _a.x) ** 2 + (p.z - _a.z) ** 2 < 2.2 * 2.2) { lim = Math.min(lim, Math.max(0, ds - 10)); break; }
        }
      }
    }
    return lim;
  }

  update(dt, others) {
    const P = this.path.length;
    if (this.hiddenFor > 0) {
      this.hiddenFor -= dt;
      if (this.hiddenFor > 0) return;
      // re-enter from beyond the frame once the first stretch of track is clear (the next trip the other way)
      if (this.trips.length > 1) {
        this.trip = (this.trip + 1) % this.trips.length;
        this.path = this.trips[this.trip].path;
        this.stops = this.trips[this.trip].stops;
      }
      this.head = 0;
      this.passed.clear();
      this.path.sample(40, _a);
      if (others.some((o) => o !== this && o.points.some((p) => Math.hypot(p.x - _a.x, p.z - _a.z) < 50))) { this.hiddenFor = 2; return; }
      this.speed = this.maxSpeed * 0.7;
    }
    if (this.dwell > 0) {
      this.dwell -= dt;
      this.speed = 0;
    } else {
      const lim = this.limit(others);
      const vt = Math.min(this.maxSpeed, Math.sqrt(2 * 1.3 * Math.max(0, lim - 0.05)) + (lim > 0.3 ? 0.15 : 0));
      this.speed += Math.max(-3.5, Math.min(1.3, (vt - this.speed) * 2.5)) * dt;
      this.speed = Math.max(0, this.speed);
      // arrived at a platform?
      for (const stop of this.stops) {
        if (this.passed.has(stop)) continue;
        const d = this.stopDist(stop);
        if (d < 0.6 && d > -2 && this.speed < 1.5) {
          this.dwell = 5;
          this.speed = 0;
          this.passed.add(stop);
        }
      }
      // a Loop train forgets a stop once it is well behind (so it calls again next lap)
      if (this.closed) for (const stop of this.passed) if (this.stopDist(stop) < -60) this.passed.delete(stop);
    }
    this.head += this.speed * dt;
    if (!this.closed && this.head - this.length > P + 2) {
      this.hiddenFor = 6 + Math.random() * 6; // off the edge of the diorama
      for (const c of this.cars) c.visible = false;
      for (const b of this.bellows) b.visible = false;
      this.points = [];
      return;
    }
    if (this.closed) this.head = ((this.head % P) + P) % P;
    if (this.waveArm) this.waveArm.rotation.z = 0.3 + 0.34 * Math.sin((this.waveT += dt) * 4.2); // wave to and fro about the shoulder
    this.place();
  }

  place() {
    const P = this.path.length;
    this.points = [];
    const ends = [];
    for (let i = 0; i < this.cars.length; i++) {
      const g = this.cars[i];
      const sF = this.head - i * (CAR_LEN + GAP);
      const sR = sF - CAR_LEN;
      const onTrack = this.closed || (sR > 0 && sF < P);
      if (!onTrack) { g.visible = false; ends.push(null); continue; }
      this.path.sample(sF - 2.4, _a);
      this.path.sample(sR + 2.4, _b);
      const cx = (_a.x + _b.x) / 2, cz = (_a.z + _b.z) / 2;
      // past the model's frame: still on the track (it blocks the trains behind), just not drawn
      g.visible = this.E.inFrame([cx, cz]);
      const gF = groundAt(_a.x, _a.z) + this.E.liftAt(_a.x, _a.z), gR = groundAt(_b.x, _b.z) + this.E.liftAt(_b.x, _b.z);
      const yF = this.railTop + gF, yR = this.railTop + gR;
      const run = Math.hypot(_a.x - _b.x, _a.z - _b.z) || 1;
      g.position.set(cx, (yF + yR) / 2 + 0.02, cz);
      g.rotation.y = Math.atan2(_a.x - _b.x, _a.z - _b.z);
      g.rotation.x = -Math.atan2(yF - yR, run);
      if (i === this.cars.length - 1) { g.rotation.y += Math.PI; g.rotation.x = -g.rotation.x; } // rear cab faces back
      const ux = (_a.x - _b.x) / run, uz = (_a.z - _b.z) / run, dy = ((yF - yR) / run) * (CAR_LEN / 2);
      ends.push({
        front: [cx + ux * CAR_LEN / 2, (yF + yR) / 2 + dy + 2.3, cz + uz * CAR_LEN / 2],
        rear: [cx - ux * CAR_LEN / 2, (yF + yR) / 2 - dy + 2.3, cz - uz * CAR_LEN / 2],
      });
      this.points.push({ x: _a.x, z: _a.z }, { x: cx, z: cz }, { x: _b.x, z: _b.z });
    }
    for (let i = 0; i < this.bellows.length; i++) {
      const m = this.bellows[i], a = ends[i], b = ends[i + 1];
      m.visible = !!(a && b) && this.cars[i].visible && this.cars[i + 1].visible;
      if (!m.visible) continue;
      const [x0, y0, z0] = a.rear, [x1, y1, z1] = b.front;
      const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0) + 0.3;
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      m.rotation.y = Math.atan2(x0 - x1, z0 - z1);
      m.rotation.x = -Math.atan2(y0 - y1, Math.hypot(x0 - x1, z0 - z1));
      m.scale.set(1, 1, len);
    }
  }

  positions() {
    return this.cars.filter((c) => c.visible).map((c) => c.position);
  }

  /** Where each trip's track runs onto each gate's span (arc length of the way in). */
  setGates(gates, inside) {
    const tmp = {};
    for (const t of this.trips) {
      t.gates = [];
      for (const gate of gates) {
        let was = false;
        for (let s = 0; s <= t.path.length; s += 1) {
          t.path.sample(s, tmp);
          const now = inside(gate, tmp.x, tmp.z);
          if (now && !was) t.gates.push({ gate, s });
          was = now;
        }
      }
    }
  }
}

/** All CTA services on the 'L'. */
// --- sparks off the third rail and the wheels: now and then, as the L really throws them — a crackle of a burst or
// three from under one car, a blue-white flash at the shoe, bright streaks flying off and falling. Each train keeps
// its own random clock (about one a minute and a half on the straight, several times as often grinding round the
// Loop's tight corners), and only while it's moving at a fair pace, so most passes show none. ---
const SPARK_MAX = 160, FLASH_MAX = 8;
// additive light that leaves the comic filters' tags in the alpha alone (as the other glows do)
const sparkBlend = (m) => Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
class TrackSparks {
  constructor(scene) {
    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.035, 1).translate(0, 0, -0.5), sparkBlend(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })), SPARK_MAX);
    this.streaks.frustumCulled = false;
    this.streaks.name = 'L-sparks';
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(200,225,255,0.9)'); gr.addColorStop(0.55, 'rgba(120,160,255,0.3)'); gr.addColorStop(1, 'rgba(80,120,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    this.flashes = Array.from({ length: FLASH_MAX }, () => {
      const sp = new THREE.Sprite(sparkBlend(new THREE.SpriteMaterial({ map: tex, color: 0xffffff, fog: false })));
      sp.visible = false; sp.name = 'L-spark-flash'; scene.add(sp);
      return { sp, life: 0, age: 0 };
    });
    this.items = Array.from({ length: SPARK_MAX }, () => ({ life: 0, age: 0 }));
    this.next = 0; this.nextFlash = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SPARK_MAX; i++) { this.streaks.setMatrixAt(i, zero); this.streaks.setColorAt(i, new THREE.Color('#ffd27a')); }
    this._zero = zero; this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._z = new THREE.Vector3(0, 0, 1); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
    scene.add(this.streaks);
  }
  /** A burst at (x, y, z): out to the side `side` (a unit [x, z]) and back along the train's way, `n` sparks. */
  burst(x, y, z, side, along, n) {
    for (let k = 0; k < n; k++) {
      const p = this.items[this.next]; this.next = (this.next + 1) % SPARK_MAX;
      const sp = 2 + Math.random() * 5, out = 0.4 + Math.random() * 0.9, back = -0.3 - Math.random() * 0.8;
      Object.assign(p, {
        x, y, z, age: 0, life: 0.25 + Math.random() * 0.45,
        vx: (side[0] * out + along[0] * back + (Math.random() - 0.5) * 0.6) * sp, vy: (0.2 + Math.random() * 0.9) * sp, vz: (side[1] * out + along[1] * back + (Math.random() - 0.5) * 0.6) * sp,
      });
      this._c.set(Math.random() < 0.3 ? '#fff6dc' : Math.random() < 0.6 ? '#ffd27a' : '#ff9a3a');
      this.streaks.setColorAt(this.next === 0 ? SPARK_MAX - 1 : this.next - 1, this._c);
    }
    this.streaks.instanceColor.needsUpdate = true;
    const f = this.flashes[this.nextFlash]; this.nextFlash = (this.nextFlash + 1) % FLASH_MAX;
    f.sp.position.set(x, y + 0.1, z); f.life = 0.12 + Math.random() * 0.18; f.age = 0; f.sp.visible = true;
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < SPARK_MAX; i++) {
      const p = this.items[i];
      if (p.age >= p.life) { if (p.life > 0) { this.streaks.setMatrixAt(i, this._zero); p.life = 0; any = true; } continue; }
      p.age += dt; p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const sp = Math.hypot(p.vx, p.vy, p.vz), fade = 1 - p.age / p.life;
      this._v.set(p.vx, p.vy, p.vz).divideScalar(sp || 1);
      this._q.setFromUnitVectors(this._z, this._v);
      this.streaks.setMatrixAt(i, this._m.compose(this._p.set(p.x, p.y, p.z), this._q, this._s.set(0.6 + fade * 0.6, 0.6 + fade * 0.6, Math.min(0.9, sp * 0.06) * fade + 0.05)));
      any = true;
    }
    if (any) this.streaks.instanceMatrix.needsUpdate = true;
    for (const f of this.flashes) {
      if (!f.sp.visible) continue;
      f.age += dt;
      if (f.age >= f.life) { f.sp.visible = false; continue; }
      const k = (1 - f.age / f.life) * (0.7 + Math.random() * 0.6); // (it flickers)
      f.sp.scale.setScalar(1.6 + k * 3.2);
      f.sp.material.opacity = Math.min(1, k);
    }
  }
}

export class LTrains {
  constructor(scene, map) {
    const bellowGeo = new THREE.BoxGeometry(2.2, 2.5, 1);
    const bellowMat = toon('#2a2d36');
    const starts = { loop: 0.05, brown: 0.35, green: 0.62 };
    const holidayId = MONTH === 12 ? 'loop' : null; // in December the Loop train runs as the Holiday Train
    this.trains = map.elevated.routes.map((r) => {
      const t = new CtaTrain(scene, r, map, starts[r.id] ?? Math.random(), bellowGeo, bellowMat, r.id === holidayId);
      if (r.id === holidayId) this.holiday = t;
      t.sparkIn = 20 + Math.random() * 90; // (each on its own clock)
      return t;
    });
    this.sparks = typeof document === 'undefined' ? null : new TrackSparks(scene);
  }

  /** Now and then a train throws sparks: its clock runs only while it's moving at a fair pace, faster on a tight curve. */
  sparkle(dt) {
    if (!this.sparks) return;
    for (const t of this.trains) {
      const lead = t.cars[0];
      if (!lead?.visible || t.hiddenFor > 0) { t.lastH = undefined; continue; }
      const h = lead.rotation.y;
      let dh = t.lastH === undefined ? 0 : h - t.lastH;
      dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
      t.lastH = h;
      const curve = t.speed > 0.5 && dt > 0 ? Math.abs(dh) / (t.speed * dt) : 0; // (1 / the radius, m⁻¹)
      if (t.crackle > 0) { // an event under way: its bursts a moment apart
        t.crackleT -= dt;
        if (t.crackleT <= 0) { this.sparkBurst(t); t.crackle--; t.crackleT = 0.08 + Math.random() * 0.25; }
        continue;
      }
      if (t.speed < 4) continue;
      t.sparkIn -= dt * (curve > 1 / 70 ? 5 : 1) * Math.min(1.5, t.speed / 10);
      if (t.sparkIn <= 0) {
        t.sparkIn = 40 + Math.random() * 100; // (about one a minute and a half on the straight)
        t.crackle = 1 + Math.floor(Math.random() * 3); t.crackleT = 0; t.sparkCar = Math.floor(Math.random() * t.cars.length); t.sparkSide = Math.random() < 0.5 ? -1 : 1;
      }
    }
    this.sparks.update(dt);
  }
  sparkBurst(t) {
    const g = t.cars[t.sparkCar] ?? t.cars[0], h = g.rotation.y, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const bogie = (Math.random() < 0.5 ? -1 : 1) * (CAR_LEN / 2 - 2.2), side = t.sparkSide * 0.85;
    const x = g.position.x + fx * bogie + rx * side, z = g.position.z + fz * bogie + rz * side;
    const dir = t.cars.length > 1 && t.sparkCar === t.cars.length - 1 ? -1 : 1; // (the rear cab is turned round)
    this.sparks.burst(x, g.position.y + 0.12, z, [rx * t.sparkSide, rz * t.sparkSide], [fx * dir, fz * dir], 22 + Math.floor(Math.random() * 26));
  }

  /** Carols from the Holiday Train (December): 0…1 by distance from the listener to its nearest car. */
  carolLevel(x, z) {
    const t = this.holiday;
    if (!t || t.hiddenFor > 0) return 0;
    let d = Infinity;
    for (const c of t.cars) if (c.visible) d = Math.min(d, Math.hypot(c.position.x - x, c.position.z - z));
    return Math.max(0, Math.min(1, (110 - d) / 85)) ** 2; // fades in from 110 m, full within 25 m
  }

  update(dt) {
    for (const t of this.trains) t.update(dt, this.trains);
    this.sparkle(dt);
  }

  /** Movable spans to hold the trains short of while they're up: [{ blocked(), … }] and a point-in-span test. */
  setGates(gates, inside) {
    for (const t of this.trains) t.setGates(gates, inside);
  }

  positions() {
    return this.trains.flatMap((t) => t.positions());
  }
}
