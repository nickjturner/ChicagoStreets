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
import * as THREE from 'three';
import { PartBuilder, assembleVehicle } from './car.js';
import { Polyline, offsetPolyline } from './path.js';
import { groundAt } from './terrain.js';
import { toon } from './materials.js';

const CAR_LEN = 14.6; // 48 ft
const GAP = 1.0;
const W = 2.84;
const CARS = 4;
const STEEL = '#d5d9e0', STEEL_DARK = '#a7adb8', GLASS = '#283040', ROOF = '#c4c9d2', UNDER = '#4a4f5c';
const STRIPES = [['#c8323c', 2.22], ['#f6f6f4', 2.12], ['#1f4fa3', 2.02]]; // red / white / blue

function buildCtaCar(cab, routeColor) {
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
  for (const [c, y] of STRIPES) pb.box(0, y, 0, W + 0.05, 0.09, L - 0.5, c);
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

const _a = {}, _b = {};

class CtaTrain {
  constructor(scene, route, map, startFrac, bellowGeo, bellowMat) {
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
    this.cars = [];
    for (let i = 0; i < CARS; i++) {
      const g = assembleVehicle(i === 0 || i === CARS - 1 ? lead : mid);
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
export class LTrains {
  constructor(scene, map) {
    const bellowGeo = new THREE.BoxGeometry(2.2, 2.5, 1);
    const bellowMat = toon('#2a2d36');
    const starts = { loop: 0.05, brown: 0.35, green: 0.62 };
    this.trains = map.elevated.routes.map((r) => new CtaTrain(scene, r, map, starts[r.id] ?? Math.random(), bellowGeo, bellowMat));
  }

  update(dt) {
    for (const t of this.trains) t.update(dt, this.trains);
  }

  /** Movable spans to hold the trains short of while they're up: [{ blocked(), … }] and a point-in-span test. */
  setGates(gates, inside) {
    for (const t of this.trains) t.setGates(gates, inside);
  }

  positions() {
    return this.trains.flatMap((t) => t.positions());
  }
}
