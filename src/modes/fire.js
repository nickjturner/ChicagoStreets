// fire.js — Fire Dispatch: the player drives the CFD engine through a 5-alarm shift. Each alarm is a call
// to a fire that escalates through the shift, and each has its own "out of control" clock — time to work a
// fire that size plus time to get there, by how far off it is (a typical call comes out at the figure shown):
//   • Alarms 1 & 2 — a dumpster or car fire at a Loop intersection: one hotspot, 20–30% of a tank, ~45 s.
//   • Alarm 3 — a building fire: two hotspots up the front of the corner building, half a tank, ~60 s.
//   • Alarm 4 — a bigger building fire: three hotspots on a taller building, three quarters of a tank, ~75 s.
//   • Alarm 5 — a landmark fire (a building from a curated pool): hotspots spread round its walls, the
//     whole tank, ~90 s.
// The call is announced ("DISPATCH: 3 alarm fire at Wacker and Lake"; the fifth names the landmark) and the
// firehouses' dispatch lights flash. Pull up within range and slow down and the roof deck gun swings round
// and sprays the nearest hotspot; water drains with the knockdown, by the size of the fire. Between alarms
// there's a 30 s gap (the firehouses flash on the map) to get back to one and refill — pulling into any
// firehouse's bay fills the tank instantly. After the fifth, back to a firehouse ends the shift with the
// full score; a fire burning out of control first ends it there, scored on the alarms put out so far, and
// it's back to the nearest firehouse all the same — pulling in starts the next shift.
//
// Everything is emissive / flat: flames, smoke and water are pooled instanced low-poly pieces (three draw
// calls in all), the lightbar and station lights are lamp tags and an unlit material. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, getGradientMap, vehicleMaterial } from '../materials.js';
import { inRing } from '../mapData.js';
import { buildCarModel, PartBuilder } from '../car.js';
import { groundAt } from '../terrain.js';

/**
 * The five alarms of a shift: what burns, its hotspots, the water it takes (share of a full tank), and the
 * seconds its clock allows to work it — the drive there is added on by distance (TRAVEL).
 */
const SHIFT = [
  { kind: 'small', hot: 1, water: [0.2, 0.3], work: 20 },
  { kind: 'small', hot: 1, water: [0.2, 0.3], work: 20 },
  { kind: 'building', hot: 2, water: [0.5, 0.5], work: 35, minH: 8 },
  { kind: 'building', hot: 3, water: [0.75, 0.75], work: 50, minH: 14, big: true },
  { kind: 'landmark', hot: 4, water: [1, 1], work: 45 },
];
// Alarm 5's pool: real buildings only (no fountains, sculptures, open parks or firehouses)
const LANDMARK_POOL = [
  ['Willis Tower', 'willis'], ['Board of Trade', 'cbot'], ['Chicago Theatre', 'theatre'], ["Macy's on State", 'macys'],
  ['Harold Washington Library', 'library'], ['Civic Opera House', 'opera'], ['Art Institute', 'artinst'], ['Merchandise Mart', 'mart'],
  ['Water Tower', 'watertower'], ['Hancock Center', 'hancock'], ['Dearborn Station', 'dearborn'], ['Field Museum', 'field'],
  ['Shedd Aquarium', 'shedd'], ['Adler Planetarium', 'adler'],
];
const GAP = 30; // s between alarms (time to refill)
const FIRST = 4; // s to a shift's first alarm
const END_CARD = 7; // s the end-of-shift card shows
const TRAVEL = 15; // m of distance (as the crow flies) per second on a call's clock — the streets and corners included
const SPRAY_RANGE = 30; // m from the truck to a hotspot
const SPRAY_SPEED = 4; // m/s: slow enough to work the gun
const KNOCKDOWN = 2.5; // s of spraying to put a hotspot out
const REFILL_R = 14; // m from a firehouse bay
const ALARM_PTS = 1000, SECOND_PTS = 20, SHIFT_BONUS = 5000; // per alarm number · per second left on its clock · the full shift
const STORE = 'cs-fire-best';
const N_FLAME = 150, N_SMOKE = 90, N_WATER = 44;

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();
const pts = (n) => n.toLocaleString('en-US');
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const SMOKE0 = new THREE.Color('#3a3640'), SMOKE1 = new THREE.Color('#9a95a2'), STEAM0 = new THREE.Color('#e6eaf0'), STEAM1 = new THREE.Color('#ffffff');
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();

/** A steel commercial dumpster (base at y 0, long side along x), lid thrown open at the back. */
function dumpsterModel() {
  const pb = new PartBuilder(), green = '#2f5d3a', dark = '#1d2622', lid = '#25282e';
  pb.box(0, 0.72, 0, 1.9, 1.04, 1.15, green); // the bin
  pb.box(0, 1.27, 0, 1.96, 0.08, 1.2, dark); // rim
  pb.box(0, 1.7, -0.64, 1.9, 0.82, 0.06, lid); // the lid, flung up against the back
  for (const sx of [-1, 1]) {
    pb.box(sx * 1.0, 0.92, 0, 0.12, 0.2, 0.9, dark); // fork sleeves
    for (const sz of [-1, 1]) pb.box(sx * 0.78, 0.1, sz * 0.42, 0.16, 0.2, 0.16, dark); // casters
  }
  pb.box(0, 0.72, 0.58, 1.2, 0.5, 0.02, '#1c3a25'); // scorched front panel
  return new THREE.Mesh(pb.build().geometry, vehicleMaterial());
}

export class FireDispatch {
  constructor({ traffic, hud, map, scene, player, camera, city, rig }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, rig });
    this.active = false;
    this.siren = false; // lights on (a live call): traffic pulls over
    this.state = 'idle'; // wait (next alarm soon) · fire (one burning) · return (shift's done: back to a firehouse) · done (end card)
    this.tank = 1; // share of a full tank
    this.timer = 0;
    this.clock = 0;
    this.alert = 0; // seconds of flashing station lights left (a call coming in)
    this.fire = null;
    // Loop intersections with two named streets: where calls come in
    const loop = map.elevated.corners;
    this.calls = [];
    for (const n of map.nodes) {
      if (!loop || !inRing(n.x, n.z, loop) || map.freight?.wallDist?.(n.x, n.z) < BOUNDARY_CLEAR) continue; // (a block clear of the boundary track)
      const adj = (map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor);
      const names = [...new Set(adj.map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length >= 2) this.calls.push({ node: n, label: `${names[0]} and ${names[1]}`, adj });
    }
    this.landmarks = LANDMARK_POOL.map(([name, kind]) => ({ name, lm: map.landmarks.find((l) => l.kind === kind) })).filter((q) => q.lm);
    // the firehouses: dispatch lights over the doors, a bay in front to refill
    this.stations = map.landmarks.filter((l) => l.kind === 'firehouse' && l.front).map((l) => {
      const f = l.front;
      return { lm: l, f, bay: [f.x + f.nx * 7, f.z + f.nz * 7], name: l.name ?? 'the firehouse' };
    });
    this.lightMat = new THREE.MeshBasicMaterial({ color: '#4a1414' });
    const lampGeo = new THREE.BoxGeometry(1.0, 0.65, 0.3);
    for (const st of this.stations) {
      const { f } = st;
      for (const t of [-Math.min(f.w / 2 - 0.9, 4.2), Math.min(f.w / 2 - 0.9, 4.2)]) { // either side of the company sign
        const lamp = new THREE.Mesh(lampGeo, this.lightMat);
        const x = f.x + f.tx * t + f.nx * 0.4, z = f.z + f.tz * t + f.nz * 0.4;
        lamp.position.set(x, groundAt(x, z) + 6.15, z);
        lamp.rotation.y = Math.atan2(f.nx, f.nz);
        lamp.name = 'firehouse-dispatch-light';
        scene.add(lamp);
      }
    }
    // the refill zone on the ground in front of every bay: one instanced ring, one material (one draw call
    // for all the firehouses), shown only while the shift is on
    this.zoneMat = new THREE.MeshBasicMaterial({
      color: '#4aa8ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const zoneGeo = new THREE.RingGeometry(REFILL_R * 0.88, REFILL_R, 48).rotateX(-Math.PI / 2);
    this.zones = new THREE.InstancedMesh(zoneGeo, this.zoneMat, Math.max(1, this.stations.length));
    this.zones.name = 'fire-refill-zones';
    this.zones.frustumCulled = false;
    this.zones.count = this.stations.length;
    this.stations.forEach((st, i) => {
      const [x, z] = st.bay;
      _m.makeTranslation(x, groundAt(x, z) + 0.06, z);
      this.zones.setMatrixAt(i, _m);
    });
    this.zones.instanceMatrix.needsUpdate = true;
    this.zones.visible = false;
    scene.add(this.zones);
    // pooled particles: flames (unlit cones), smoke (toon puffs), water (unlit streaks)
    const inst = (geo, mat, n, name) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, _c.set('#ffffff'));
      m.count = 0;
      m.frustumCulled = false;
      m.name = name;
      scene.add(m);
      return m;
    };
    this.flames = inst(new THREE.ConeGeometry(0.5, 1.5, 5).translate(0, 0.75, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), N_FLAME, 'fire-flames');
    this.smoke = inst(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap() }), N_SMOKE, 'fire-smoke');
    this.water = inst(new THREE.CylinderGeometry(0.11, 0.16, 1, 5).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d4efff' }), N_WATER, 'fire-water');
    this.fp = Array.from({ length: N_FLAME }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, spin: 0 }));
    this.sp = Array.from({ length: N_SMOKE }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, steam: false }));
    this.wp = Array.from({ length: N_WATER }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.spawnS = 0;
    this.spawnW = 0;
  }

  // --- mode lifecycle ---------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.tank = 1;
    // parked outside the nearest firehouse, on the street
    this.teleportToStation();
    this.zones.visible = true;
    this.newShift();
  }

  /** Put the engine (and the camera) back outside the nearest firehouse, on the street by its bay. */
  teleportToStation() {
    const st = this.nearestStation();
    if (!st) return;
    const { f } = st;
    this.player.placeOnRoad(this.map, f.x + f.nx * 9, f.z + f.nz * 9, Math.atan2(f.tx, f.tz));
    this.rig?.snap(this.player);
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.clearFire();
    this.state = 'idle';
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.lightMat.color.set('#4a1414');
    this.alert = 0;
    this.zones.visible = false;
    for (const m of [this.flames, this.smoke, this.water]) m.count = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  /** A fresh shift at a firehouse: alarm 1 in a moment (once the last shift's card has gone). */
  newShift() {
    this.alarm = 0; // the alarm burning, or the next one
    this.score = 0;
    this.state = 'wait';
    this.gap = false; // the short lead-in, not a refill gap (the firehouses don't flash)
    this.timer = Math.max(FIRST, (this.cardUntil ?? 0) - this.clock);
    this.shiftOver = false;
    this.emptyWarned = false;
  }

  nearestStation() {
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const st of this.stations) {
      const d = Math.hypot(st.bay[0] - p.x, st.bay[1] - p.z);
      if (d < bd) { bd = d; best = st; }
    }
    return best;
  }

  best() {
    try { return Number(localStorage.getItem(STORE)) || 0; } catch { return 0; }
  }

  /** The Mode Select card's line: the best shift score, or a note that there is none yet. */
  bestLine() {
    const b = this.best();
    return b > 0 ? `HIGH SCORE ${pts(b)} PTS` : 'NO SHIFTS YET';
  }

  // --- calls ----------------------------------------------------------------------------------------------
  dispatch() {
    const A = SHIFT[this.alarm], n = this.alarm + 1, p = this.player.pos;
    let fire = null;
    if (A.kind === 'landmark') fire = this.landmarkFire(A);
    else {
      // a Loop corner 150–600 m off (at least the eight nearest past 150 m — some firehouses are well out of
      // the Loop), never the last one again
      const byDist = this.calls.filter((c) => c !== this.lastCall && !this.city?.eggs?.spawnBlocked?.(c.node.x, c.node.z)).map((c) => ({ c, d: Math.hypot(c.node.x - p.x, c.node.z - p.z) })).filter((q) => q.d > 150).sort((a, b) => a.d - b.d); // (not the parade's block)
      let list = byDist.filter((q) => q.d < 600);
      if (list.length < 8) list = byDist.slice(0, 8);
      for (let k = 0; k < 16 && list.length && !fire; k++) {
        const call = list[Math.floor(Math.random() * list.length)].c;
        fire = A.kind === 'building' ? this.buildingFire(call, A) : Math.random() < 0.5 ? this.dumpsterFire(call) : this.carFire(call);
        if (fire) { fire.label = call.label; this.lastCall = call; }
      }
    }
    if (!fire) { this.timer = 2; return; } // nowhere suitable this time: try again in a moment
    this.fire = fire;
    fire.cost = A.water[0] + Math.random() * (A.water[1] - A.water[0]); // of a full tank, for the whole fire
    // its clock: time to work a fire that size, plus the drive there by how far off it is (to the next 5 s)
    fire.limit = fire.left = Math.ceil((A.work + Math.hypot(fire.x - p.x, fire.z - p.z) / TRAVEL) / 5) * 5;
    this.state = 'fire';
    this.alert = 4;
    this.emptyWarned = false;
    this.hud.toast(`DISPATCH: ${n} alarm fire at ${fire.label}`, 4500, 'dispatch');
  }

  /** A hotspot: flames out of a strip of wall (a→b, facing n) between heights y0..y1, or a burning thing. */
  hotspot(emit, aimY, size, x, z) {
    return { x, z, y: groundAt(x, z), emit, aimY, size, intensity: 1 };
  }

  /**
   * Flames out of the windows of the building on the corner — `A.hot` of them spread along its face, up
   * and down a floor or two, smoke pouring up the front. A bigger fire wants a taller building.
   */
  buildingFire(call, A) {
    const { node } = call, need = A.hot * 8 + 4;
    let best = null;
    for (const b of this.map.buildings) {
      if (b.m || (b.H ?? 0) < A.minH) continue;
      const r = b.o;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < need) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(0.15, Math.min(0.85, ((node.x - ax) * dx + (node.z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - node.x, pz - node.z);
        if (d > 45 || (best && d >= best.d)) continue;
        let nx = dz / L, nz = -dx / L;
        if ((px - node.x) * nx + (pz - node.z) * nz > 0) { nx = -nx; nz = -nz; } // facing the junction
        best = { d, ax, az, L, t, nx, nz, tx: dx / L, tz: dz / L, H: b.H };
      }
    }
    if (!best) return null;
    // the hotspots: evenly along the face round the point nearest the junction, alternating floors
    const span = (A.hot - 1) * 8, w = A.big ? 7 : 6;
    const s0 = Math.max(w / 2 + 1, Math.min(best.L - span - w / 2 - 1, best.t * best.L - span / 2));
    const hot = [];
    for (let j = 0; j < A.hot; j++) {
      const s = s0 + j * 8, cx = best.ax + best.tx * s + best.nx * 0.4, cz = best.az + best.tz * s + best.nz * 0.4;
      const y0 = j % 2 ? Math.min(4.2, best.H * 0.4) : 0.8, y1 = Math.min(y0 + (A.big ? 7 : 5.5), best.H * 0.75);
      hot.push(this.hotspot({ ax: cx - best.tx * w / 2, az: cz - best.tz * w / 2, bx: cx + best.tx * w / 2, bz: cz + best.tz * w / 2, y0, y1, nx: best.nx, nz: best.nz }, y0 + 2.6, A.big ? 1.55 : 1.3, cx, cz));
    }
    const m = hot.reduce((a, h) => [a[0] + h.x / hot.length, a[1] + h.z / hot.length], [0, 0]);
    return { kind: 'building', x: m[0], z: m[1], hot, meshes: [], cols: [] };
  }

  /** A curbside spot a few metres down one of the call's streets, past the junction (null if blocked). */
  curbSpot(call, inset) {
    const opts = call.adj.filter((a) => a.edge.len > 30 && !a.edge.closed && !this.traffic.decks?.byEdge?.get?.(a.edge));
    if (!opts.length) return null;
    const a = opts[Math.floor(Math.random() * opts.length)], e = a.edge;
    const pts = e.a === call.node.id ? e.pts : e.pts.slice().reverse();
    // walk down the block (past the junction and its crosswalks) and pull over to the curb on the right
    let s = Math.min((call.node.clear ?? 8) + 12, e.len * 0.55), i = 1, seg = 0;
    for (; i < pts.length; i++) {
      seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (s <= seg || i === pts.length - 1) break;
      s -= seg;
    }
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], ux = (x1 - x0) / (seg || 1), uz = (z1 - z0) / (seg || 1);
    s = Math.min(s, seg);
    const off = e.w / 2 + inset;
    const x = x0 + ux * s - uz * off, z = z0 + uz * s + ux * off;
    if (this.city.world.hits(x, z, 1.2)) return null;
    return { x, z, ux, uz };
  }

  /** A car that's caught fire, nosed into the curb a few metres from the junction. */
  carFire(call) {
    const c = this.curbSpot(call, 0.3);
    if (!c) return null;
    const car = buildCarModel('sedan', '#3b3638');
    car.beam.visible = false;
    car.root.position.set(c.x, groundAt(c.x, c.z) + 0.08, c.z);
    car.root.rotation.y = Math.atan2(c.ux, c.uz) + 0.25;
    car.root.rotation.z = 0.05;
    this.scene.add(car.root);
    const col = this.city.world.addCircle(c.x, c.z, 1.6);
    return { kind: 'car', x: c.x, z: c.z, hot: [this.hotspot({ x: c.x, z: c.z, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.9, c.x, c.z)], meshes: [car.root], cols: [col] };
  }

  /** A dumpster ablaze at the curb, lid flung open. */
  dumpsterFire(call) {
    const c = this.curbSpot(call, -1.1);
    if (!c) return null;
    const bin = dumpsterModel();
    bin.position.set(c.x, groundAt(c.x, c.z), c.z);
    bin.rotation.y = Math.atan2(c.ux, c.uz) + Math.PI / 2 + (Math.random() - 0.5) * 0.3; // long side along the curb
    bin.castShadow = true;
    bin.name = 'burning-dumpster';
    this.scene.add(bin);
    const col = this.city.world.addCircle(c.x, c.z, 1.2);
    return { kind: 'dumpster', x: c.x, z: c.z, hot: [this.hotspot({ x: c.x, z: c.z, r: 0.8, y0: 1.2, y1: 1.6 }, 1.5, 0.85, c.x, c.z)], meshes: [bin], cols: [col] };
  }

  /**
   * Alarm 5: a landmark from the pool, burning at several spots spread round its walls — each one on a
   * stretch of outside wall the truck can get within range of from a street.
   */
  landmarkFire(A) {
    const p = this.player.pos;
    const pool = this.landmarks.filter((q) => Math.hypot((q.lm.x ?? q.lm.obb?.cx) - p.x, (q.lm.z ?? q.lm.obb?.cz) - p.z) > 120); // not the one you're parked at
    const list = (pool.length ? pool : this.landmarks).slice();
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } // a random one (the next if it won't do)
    for (const { name, lm } of list) { const f = this.burnLandmark(A, name, lm); if (f) return f; }
    return null;
  }

  /**
   * Spots every ~5 m along a landmark's outside walls (facing out), each with its distance to the nearest
   * street. Worked out the first time it burns, then kept.
   */
  wallSpots(lm) {
    this.spotCache ??= new Map();
    if (this.spotCache.has(lm)) return this.spotCache.get(lm);
    // its walls: the OSM footprints, or the hand-built museums' (museum-campus.js), or Willis's square
    const rings = lm.outlines?.length ? lm.outlines : lm.footprint ?? (lm.size ? [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [lm.x + (a * lm.size) / 2, lm.z + (b * lm.size) / 2])] : []);
    const inside = (x, z) => rings.some((r) => inRing(x, z, r));
    // the street segments anywhere near it (far enough out to find the drive past a museum set back on its
    // lawn — the Shedd's walls stand ~95 m off Solidarity Dr — so its fire still faces the road side)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const segs = [], R = 150;
    for (const e of this.map.edges) {
      if (e.minor || e.closed) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
        if (Math.max(ax, bx) < x0 - R || Math.min(ax, bx) > x1 + R || Math.max(az, bz) < z0 - R || Math.min(az, bz) > z1 + R) continue;
        segs.push([ax, az, bx, bz, e.w / 2]);
      }
    }
    // the nearest street centreline point (and its distance to the kerb) — so we can tell whether the
    // street lies out in front of the wall or round the back of the block
    const roadNear = (x, z) => {
      let best = Infinity, qx = x, qz = z;
      for (const [ax, az, bx, bz, hw] of segs) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz) - hw;
        if (d < best) { best = d; qx = px; qz = pz; }
      }
      return { d: best, qx, qz };
    };
    // the river / lake out in front of the wall: no fire on a side that faces the water (the Civic Opera
    // House's river arcade, the museums' lake walls)
    const wetAhead = (x, z, nx, nz) => {
      for (const d of [4, 10, 18, 26, 36]) {
        const px = x + nx * d, pz = z + nz * d;
        if (this.map.water?.some((p) => inRing(px, pz, p.outer))) return true;
      }
      return false;
    };
    const cands = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 5) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let s = 2.5; s <= L - 2.5; s += 5) {
        const x = ax + tx * s, z = az + tz * s;
        let nx = tz, nz = -tx;
        if (inside(x + nx * 1.5, z + nz * 1.5)) { nx = -nx; nz = -nz; }
        if (inside(x + nx * 1.5, z + nz * 1.5)) continue; // a wall between two of its own footprints
        if (wetAhead(x, z, nx, nz)) continue; // faces the water: no street to work it from
        const rd = roadNear(x, z);
        cands.push({ x, z, nx, nz, tx, tz, road: rd.d, front: (rd.qx - x) * nx + (rd.qz - z) * nz > 0 });
      }
    }
    this.spotCache.set(lm, cands);
    return cands;
  }

  /** `lm` on fire: hotspots on its outside walls, spread out, each within reach of a street (null if none). */
  burnLandmark(A, name, lm) {
    const cands = this.wallSpots(lm);
    if (!cands.length) return null;
    // only walls with a street in front of them and within reach of it
    let usable = cands.filter((c) => c.road < 22 && c.front);
    if (usable.length < 2) usable = cands.slice().sort((a, b) => a.road - b.road).slice(0, Math.max(2, A.hot * 2));
    // spread them out: each next spot the one furthest from those already burning
    const chosen = [usable[Math.floor(Math.random() * usable.length)]];
    while (chosen.length < Math.min(A.hot, usable.length)) {
      let pick = null, far = -1;
      for (const c of usable) {
        const d = Math.min(...chosen.map((q) => Math.hypot(q.x - c.x, q.z - c.z)));
        if (d > far) { far = d; pick = c; }
      }
      if (far < 6) break;
      chosen.push(pick);
    }
    const H = lm.H ?? lm.footH ?? (lm.kind === 'willis' ? 400 : 30), w = 7;
    const hot = chosen.map((c, j) => {
      const y0 = [0.8, 6, 11][j % 3] < H * 0.6 ? [0.8, 6, 11][j % 3] : 0.8, y1 = Math.min(y0 + 7, H * 0.9);
      const cx = c.x + c.nx * 0.4, cz = c.z + c.nz * 0.4;
      return this.hotspot({ ax: cx - c.tx * w / 2, az: cz - c.tz * w / 2, bx: cx + c.tx * w / 2, bz: cz + c.tz * w / 2, y0, y1, nx: c.nx, nz: c.nz }, y0 + 2.6, 1.6, cx, cz);
    });
    const m = hot.reduce((a, h) => [a[0] + h.x / hot.length, a[1] + h.z / hot.length], [0, 0]);
    return { kind: 'landmark', label: name, x: m[0], z: m[1], hot, meshes: [], cols: [] };
  }

  clearFire() {
    const f = this.fire;
    if (!f) return;
    for (const m of f.meshes) { this.scene.remove(m); m.traverse((o) => o.geometry?.dispose()); }
    for (const c of f.cols) c.off = true;
    this.fire = null;
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    // the engine's lightbar: red / white alternating flashes — only on the way to a live call
    this.siren = this.state === 'fire' && !!this.fire;
    const t = (this.clock * 3) % 1, on = this.siren;
    lampLevels.polR.value = on && t < 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    lampLevels.polW.value = on && t >= 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    // the firehouses' dispatch lights flash when a call comes in, and whenever it's time to go for water
    if (this.alert > 0) this.alert -= dt;
    this.lightMat.color.set(this.alert > 0 || this.stationsCalling() ? ((this.clock * 4) % 1 < 0.5 ? '#ff2a2a' : '#5a1616') : '#4a1414');
    const P = this.player;
    // any firehouse bay: an instant full tank — and back at one after a shift, the end of it (all five out)
    // or the start of the next (it ended with a fire out of control)
    const st = this.nearestStation(), atBay = st && Math.hypot(st.bay[0] - P.pos.x, st.bay[1] - P.pos.z) < REFILL_R;
    // (the shift's card shows first: after a failed shift the engine is already back at the bay)
    if (this.state === 'return' && atBay && this.clock >= (this.cardUntil ?? 0)) { this.tank = 1; if (this.shiftOver) this.newShift(); else this.endShift(true); }
    else if (atBay && this.tank < 0.995 && this.state !== 'done') {
      this.tank = 1;
      this.emptyWarned = false;
      this.hud.toast('TANK REFILLED', 2000, 'caught');
    }
    if (this.state === 'wait' && (this.timer -= dt) <= 0) this.dispatch();
    else if (this.state === 'done' && (this.timer -= dt) <= 0) this.newShift();
    let spraying = false;
    const f = this.fire;
    this.aimAt = null;
    if (this.state === 'fire' && f) {
      f.left -= dt;
      // the deck gun works the nearest hotspot still burning
      let h = null, d = Infinity;
      for (const q of f.hot) if (q.intensity > 0) { const dq = this.distTo(q); if (dq < d) { d = dq; h = q; } }
      this.aimAt = h;
      if (h && d < SPRAY_RANGE && Math.abs(P.speed) < SPRAY_SPEED && this.tank > 0) {
        spraying = true;
        if (this.aimed) { // once the gun is on target: knock it down, the water going with it
          const k = Math.min(h.intensity, dt / KNOCKDOWN);
          h.intensity -= k;
          this.tank = Math.max(0, this.tank - (f.cost / f.hot.length) * k * 0.995); // (a full tank always just does the finale)
          if (this.tank <= 0 && !this.emptyWarned) { this.emptyWarned = true; this.hud.toast('TANK EMPTY — REFILL AT A FIRE STATION', 3500, 'dispatch'); }
          if (h.intensity <= 1e-4) { h.intensity = 0; this.steamBurst(h); }
        }
      }
      if (f.hot.every((q) => q.intensity <= 0)) this.extinguished(f);
      else if (f.left <= 0) this.endShift(false);
    }
    this.zoneMat.opacity = this.stationsCalling() ? 0.4 + 0.3 * Math.abs(Math.sin(this.clock * 3)) : 0.5;
    this.spraying = spraying; // (the hose's water sound)
    this.aimTurret(spraying, dt);
    this.updateParticles(dt, spraying);
    this.hudUpdate();
  }

  /** Every hotspot out: score the alarm, then the gap before the next (or, after the fifth, home). */
  extinguished(f) {
    const n = this.alarm + 1, gain = ALARM_PTS * n + SECOND_PTS * Math.max(0, Math.ceil(f.left));
    this.score += gain;
    this.clearFire();
    this.alarm++;
    if (this.alarm < SHIFT.length) {
      this.hud.toast(`ALARM ${n} OUT · +${pts(gain)}`, 2600, 'caught');
      this.state = 'wait';
      this.gap = true;
      this.timer = GAP;
    } else {
      this.hud.toast(`ALL 5 ALARMS OUT · +${pts(gain)} — RETURN TO A FIRE STATION`, 3800, 'caught');
      this.state = 'return';
    }
  }

  /**
   * The shift's over — every alarm out and back at a firehouse (the next shift starts there after the card),
   * or a fire out of control (scored on the alarms out so far, then it's back to the nearest firehouse,
   * where pulling in starts the next). One card.
   */
  endShift(complete) {
    const failed = this.alarm + 1;
    this.clearFire();
    if (complete) this.score += SHIFT_BONUS;
    const best0 = this.best(), record = this.score > best0;
    if (record) try { localStorage.setItem(STORE, String(this.score)); } catch { /* private mode */ }
    const best = record ? 'New best!' : `Best: ${pts(best0)}`;
    if (complete) this.hud.card(`SHIFT COMPLETE · ${pts(this.score)}`, ['5/5 alarms out', best], END_CARD * 1000 - 500);
    else this.hud.card(`SHIFT OVER · ${pts(this.score)}`, [`Alarm ${failed} burned out of control`, `${this.alarm}/5 alarms out`, best], END_CARD * 1000 - 500);
    this.hud.cue(complete ? 'chime' : 'fail');
    this.cardUntil = this.clock + END_CARD;
    this.teleportToStation(); // the end of the shift: back at the nearest firehouse, ready for the next
    if (complete) { this.state = 'done'; this.timer = END_CARD; }
    else { this.state = 'return'; this.shiftOver = true; }
  }

  /** Time to go for water: the refill gap between alarms, an empty tank on a call, or the shift's done. */
  stationsCalling() {
    return (this.state === 'wait' && this.gap) || this.state === 'return' || (this.state === 'fire' && this.tank <= 0);
  }

  distTo(h) {
    const p = this.player.pos, e = h.emit;
    if (e.ax == null) return Math.hypot(h.x - p.x, h.z - p.z);
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const t = Math.max(0, Math.min(1, ((p.x - e.ax) * dx + (p.z - e.az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - e.ax - dx * t, p.z - e.az - dz * t);
  }

  /** Swing the deck gun towards the hotspot while spraying, otherwise back to stowed. */
  aimTurret(on, dt) {
    const m = this.player.model, tur = m.turret;
    if (!tur) return;
    let want = 0;
    const h = this.aimAt;
    if (on && h) want = Math.atan2(h.x - this.player.pos.x, h.z - this.player.pos.z) - this.player.heading;
    const cur = tur.rotation.y, d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    tur.rotation.y = cur + d * Math.min(1, dt * (on ? 6 : 2.5));
    this.aimed = on && Math.abs(d) < 0.35;
  }

  hudUpdate() {
    if (!this.active) return;
    const water = { meter: this.tank, meterLabel: this.tank > 0 ? `WATER ${Math.round(this.tank * 100)}%` : 'TANK EMPTY', meterColor: this.tank > 0 ? '#4aa8ff' : '#ff5a4a' };
    const n = Math.min(SHIFT.length, this.alarm + 1);
    if (this.state === 'fire' && this.fire) {
      const s = Math.max(0, Math.ceil(this.fire.left));
      this.hud.setMission({ timer: clock(s), urgent: s <= 10, tank: `ALARM ${n}/5`, ...water });
    } else if (this.state === 'wait') {
      this.hud.setMission({ timer: this.gap ? clock(Math.max(0, Math.ceil(this.timer))) : null, tank: `NEXT: ALARM ${n}/5`, ...water });
    } else if (this.state === 'return') this.hud.setMission({ timer: null, tank: 'RETURN TO A FIRE STATION', ...water });
    else this.hud.setMission({ timer: null, tank: 'SHIFT COMPLETE', ...water });
  }

  /** GPS guidance: on dispatch, straight to the fire that is burning. */
  gps() {
    if (!this.active || this.state !== 'fire' || !this.fire) return null;
    return { x: this.fire.x, z: this.fire.z };
  }

  /** On a call, or back to a firehouse for water: a drop may fire. Waiting for the next alarm: it may not. */
  onTask() {
    return this.active && (this.state === 'fire' || this.state === 'return');
  }

  /** Minimap objective: the hotspot to work (the nearest still burning), or a firehouse when it's time for water. */
  target() {
    if (!this.active) return null;
    if (this.state === 'return' || (this.state === 'fire' && this.tank <= 0)) { const st = this.nearestStation(); return st ? { x: st.bay[0], z: st.bay[1], kind: 'station' } : null; }
    if (this.state === 'fire' && this.fire) { const h = this.aimAt ?? this.fire; return { x: h.x, z: h.z, kind: 'fire' }; }
    return null;
  }

  /** The firehouses on the minimap / big map: blue dots, flashing when it's time to go for water. */
  blips() {
    if (!this.active) return null;
    const flash = this.stationsCalling();
    return this.stations.map((st) => ({ x: st.bay[0], z: st.bay[1], kind: 'station', flash }));
  }

  // --- particles ------------------------------------------------------------------------------------------
  steamBurst(h) {
    for (let k = 0; k < 10; k++) this.emitSmoke(h, true);
  }

  emitPoint(h) {
    const e = h.emit;
    if (e.ax != null) {
      const u = Math.random();
      return [e.ax + (e.bx - e.ax) * u + e.nx * Math.random() * 0.6, h.y + e.y0 + Math.random() * (e.y1 - e.y0) * 0.6, e.az + (e.bz - e.az) * u + e.nz * Math.random() * 0.6];
    }
    const a = Math.random() * Math.PI * 2, r = Math.random() * e.r;
    return [e.x + Math.cos(a) * r, h.y + e.y0 + Math.random() * (e.y1 - e.y0), e.z + Math.sin(a) * r];
  }

  emitSmoke(h, steam = false) {
    const p = this.sp.find((q) => q.age >= q.life);
    if (!p) return;
    const [x, y, z] = this.emitPoint(h);
    Object.assign(p, { age: 0, life: steam ? 2.2 : 3.6 + Math.random(), x, y: y + (h.emit.ax != null ? 1.5 : 0.8), z, vy: steam ? 3.5 : 2.6 + Math.random() * 1.4, size: (steam ? 1.0 : 0.8 + Math.random() * 0.5) * (h.size > 1.4 ? 1.3 : 1), steam });
  }

  updateParticles(dt, spraying) {
    const f = this.fire, live = f ? f.hot.filter((h) => h.intensity > 0) : [];
    // spawn: every hotspot still burning (a little less each when there are several)
    const share = live.length > 1 ? 0.65 : 1;
    for (const h of live) {
      const I = h.intensity;
      for (h.spawnF = (h.spawnF ?? 0) + dt * 60 * share * (0.25 + 0.75 * I); h.spawnF >= 1; h.spawnF--) {
        const p = this.fp.find((q) => q.age >= q.life);
        if (!p) break;
        const [x, y, z] = this.emitPoint(h);
        Object.assign(p, { age: 0, life: 0.45 + Math.random() * 0.45, x, y, z, vy: 1.6 + Math.random() * 1.6, size: h.size * (0.7 + Math.random() * 0.6), spin: Math.random() * 6, I });
      }
      for (h.spawnS = (h.spawnS ?? 0) + dt * 9 * share * (0.35 + 0.65 * I); h.spawnS >= 1; h.spawnS--) this.emitSmoke(h, spraying && h === this.aimAt && Math.random() < 0.5);
    }
    // flames
    let n = 0;
    for (const p of this.fp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      const k = p.age / p.life, grow = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7, sz = p.size * Math.max(0.05, grow) * (0.35 + 0.65 * (p.I ?? 1));
      _q.setFromAxisAngle(_up, p.spin + p.age * 3);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 1.35, sz));
      this.flames.setMatrixAt(n, _m);
      this.flames.setColorAt(n, FLAME_COLS[Math.min(4, Math.floor(k * 5))]);
      n++;
    }
    this.flames.count = n;
    this.flames.instanceMatrix.needsUpdate = true;
    if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true;
    // smoke (and steam)
    n = 0;
    for (const p of this.sp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      p.x += 0.9 * dt; // a lake breeze
      const k = p.age / p.life, sz = p.size * (1 + k * 2.4);
      _q.setFromAxisAngle(_up, p.age * 0.6);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 0.85, sz));
      this.smoke.setMatrixAt(n, _m);
      this.smoke.setColorAt(n, _c.copy(p.steam ? STEAM0 : SMOKE0).lerp(p.steam ? STEAM1 : SMOKE1, k));
      n++;
    }
    this.smoke.count = n;
    this.smoke.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
    // water: streaks on a ballistic arc from the nozzle to the hotspot
    const m = this.player.model, h = this.aimAt;
    if (spraying && h && m.turret && this.aimed) {
      const from = m.turret.localToWorld(_p.copy(m.nozzle));
      const tx = h.x, ty = h.y + h.aimY, tz = h.z, T = 0.85, g = 9.8;
      const vx = (tx - from.x) / T, vy = (ty - from.y + 0.5 * g * T * T) / T, vz = (tz - from.z) / T;
      for (this.spawnW += dt * 52; this.spawnW >= 1; this.spawnW--) {
        const p = this.wp.find((q) => q.age >= q.life);
        if (!p) break;
        const j = 0.06;
        Object.assign(p, { age: 0, life: T, x: from.x, y: from.y, z: from.z, vx: vx * (1 + (Math.random() - 0.5) * j), vy: vy * (1 + (Math.random() - 0.5) * j), vz: vz * (1 + (Math.random() - 0.5) * j) });
      }
    }
    n = 0;
    for (const p of this.wp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      _dir.set(p.vx, p.vy, p.vz);
      const sp = _dir.length();
      _q.setFromUnitVectors(_s.set(0, 0, 1), _dir.divideScalar(sp || 1));
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(1, 1, Math.min(1.6, sp * 0.06)));
      this.water.setMatrixAt(n, _m);
      n++;
    }
    this.water.count = n;
    this.water.instanceMatrix.needsUpdate = true;
  }
}
