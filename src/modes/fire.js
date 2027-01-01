// fire.js — Fire Dispatch: the player drives the CFD engine through a 5-alarm shift. Each alarm is a call
// to a fire that escalates through the shift, and each has its own "out of control" clock — time to work a
// fire that size plus time to get there, by how far off it is (a typical call comes out at the figure shown):
//   • Alarms 1 & 2 — a dumpster or car fire at a Loop intersection: one hotspot, 25% of a tank, ~45 s.
//   • Alarm 3 — a storefront fire: two hotspots up the front of the corner building, flanked by parked
//     cars that the heat ignites one by one if it is left alone, ~70% of a tank, ~60 s.
//   • Alarm 4 — a bigger building fire: three hotspots on a taller building that spread to neighbouring
//     sections and parked cars, ~a full tank, ~75 s.
//   • Alarm 5 — a landmark fire (a building from a curated pool): five hotspots spread round its walls,
//     ~130% of a tank (so it cannot be done in one tank). Embers can relight a put-out point after a
//     ~24 s cooldown, at low intensity and only from a nearby blaze; active hotspots are capped so
//     clearing one side of the building reduces spread pressure, ~90 s.
//
// TURRET MODE. Stop the engine inside a fire zone (under 3 mph, within DEPLOY_R of a burning point) and the
// stabilizers go down: the truck locks and the roof deck gun becomes a 360° water cannon. A / D or the
// arrow keys turn it (with a little acceleration, a crisp stop) and the stream plays on whatever burning
// point it is on — water only goes while it is on one. On a touch screen the left thumb stays the pedals
// and the right half becomes an aim stick / dial: dragging past a small deadzone turns the cannon that way
// and plays the water; letting go stops the spray. Accelerate or reverse (keyboard or touch pedals) lets
// go at once and drives away. The turret also lets go when every point in the encounter is out, or when
// the tank runs dry.
//
// Water comes from the city's own hydrants — no run back to the firehouse. Pull up alongside one (under
// 15 mph, within REFILL_R) and the tank fills fast with a blue pulsing ring on the road round the truck;
// smashing a hydrant gives no water. Under 60% the nearby hydrants show on the maps in blue.
//
// The call is announced ("DISPATCH: 3 alarm fire at Wacker and Lake"; the fifth names the landmark) and the
// firehouses' dispatch lights flash. Between alarms there's a random gap (5–15 s, as in Police Pursuit).
// After the fifth the shift scores with the full bonus; a fire burning out of control first ends the shift
// where it is, clears the callout, and starts a fresh shift after ~10 s (no return to a firehouse).
//
// Everything is emissive / flat: flames, smoke and water are pooled instanced low-poly pieces (three draw
// calls in all), the lightbar and station lights are lamp tags and an unlit material. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, getGradientMap, tagTier1 } from '../materials.js';
import { inRing, SLAB_H } from '../mapData.js';
import { buildCarModel } from '../car.js';
import { Polyline, angleDiff } from '../path.js';
import { groundAt } from '../terrain.js';
import { dumpsterModel } from '../dumpster.js';
import { nextCallDelay } from './police.js';
import { save } from '../save.js';
import { readFireBest as readBest, fireLine as statLine } from './mode-stats.js';

// Final alarm (landmark): ember spread / reignition tuning
const FINALE_COOLDOWN = 24; // s a put-out hotspot cools before an adjacent blaze can relight it (20–30 s grace)
const FINALE_CHANCE = 0.12; // chance per second that an eligible ember relights
const FINALE_INTENSITY = 0.3; // a relit hotspot starts at 30% intensity, not a full blaze
const FINALE_RADIUS = 26; // m: max ember spread reach from an active hotspot
const FINALE_MAX_ACTIVE = 4; // cap on simultaneous burning hotspots from spread
const REFILL_RING_Y = SLAB_H + 0.08; // ring sits just above curb / sidewalk height, clear of the road

/**
 * The five alarms of a shift: what burns, its hotspots, the water it takes (share of a full tank), and the
 * seconds its clock allows to work it — the drive there is added on by distance (TRAVEL).
 */
const SHIFT = [
  { kind: 'small', hot: 1, water: [0.25, 0.25], work: 20 },
  { kind: 'small', hot: 1, water: [0.25, 0.25], work: 20 },
  { kind: 'storefront', hot: 2, water: [0.7, 0.72], work: 45, minH: 8, cars: 3, spread: 9 },
  { kind: 'building', hot: 3, water: [0.95, 1], work: 60, minH: 14, big: true, cars: 2, sections: 2, spread: 7 },
  { kind: 'landmark', hot: 5, water: [1.3, 1.3], work: 90, reignite: FINALE_COOLDOWN },
];
// Alarm 5's pool: real buildings only (no fountains, sculptures, open parks or firehouses)
const LANDMARK_POOL = [
  ['Willis Tower', 'willis'], ['Board of Trade', 'cbot'], ['Chicago Theatre', 'theatre'], ["Macy's on State", 'macys'],
  ['Harold Washington Library', 'library'], ['Civic Opera House', 'opera'], ['Art Institute', 'artinst'], ['Merchandise Mart', 'mart'],
  ['Water Tower', 'watertower'], ['Hancock Center', 'hancock'], ['Dearborn Station', 'dearborn'], ['Field Museum', 'field'],
  ['Adler Planetarium', 'adler'],
]; // (no Shedd Aquarium: its walls stand ~95 m back from the nearest street, so no deck gun can reach them)
const FIRST = 4; // s to a shift's first alarm
const END_CARD = 7; // s the end-of-shift card shows
const FAIL_RESET = 10; // s after a failed alarm before a fresh shift starts
const TRAVEL = 15; // m of distance (as the crow flies) per second on a call's clock — the streets and corners included
const PARKED_COLS = ['#3b3638', '#2f4a6e', '#6b4a2a', '#4a4a52', '#7a2b2b', '#2f5a4a'];
const SPRAY_RANGE = 30; // m from the truck to a hotspot
const KNOCKDOWN = 2.5; // s of the stream on a point to put it out
const DEPLOY_R = 25; // m from a burning point: close enough to set the stabilizers down
const ARRIVED_R = 35; // m from the fire: the route line is done (nearly there, better to see the fire)
const DEPLOY_SPEED = 3 / 2.2369363; // 3 mph in m/s
const TURRET_TURN = 2.6; // rad/s: full speed of the cannon's turn (~150°/s)
const TURRET_ACCEL = 12; // rad/s²: how quickly the turn winds on
const TURRET_BRAKE = 16; // /s: and how crisply it stops when the key is let go
const HIT_SLOP = 2.2; // m of lateral slop on the water stream (a wide stream, not a laser)
const REFILL_R = 6; // m from a hydrant to fill the tank
const REFILL_SPEED = 15 / 2.2369363; // 15 mph in m/s: slow enough to take water on
const REFILL_RATE = 0.34; // share of a tank per second alongside a hydrant
const TOUCH_AIM_RATE = 16; // /s: how quickly the cannon follows the touch aim stick
const ALARM_PTS = 1000, SECOND_PTS = 20, SHIFT_BONUS = 5000; // per alarm number · per second left on its clock · the full shift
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

export class FireDispatch {
  constructor({ traffic, hud, map, scene, player, camera, city, rig, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, rig, input });
    this.active = false;
    this.siren = false; // lights on (a live call): traffic pulls over
    this.state = 'idle'; // wait (next alarm soon) · fire (one burning) · failed (next shift in a moment) · done (end card)
    this.tank = 1; // share of a full tank
    this.timer = 0;
    this.clock = 0;
    this.alert = 0; // seconds of flashing station lights left (a call coming in)
    this.fire = null;
    this.deployed = false; // stabilizers down: the 360° turret is in charge, not the wheel
    this.turretYaw = 0; // the cannon's bearing relative to the truck's heading
    this.turretVel = 0; // its turn rate (keys), rad/s
    this.stream = null; // the burning point the water stream is on, or null
    this.rearmAt = 0; // clock time the stabilizers may set themselves down again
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
    this.lightMat = tagTier1(new THREE.MeshBasicMaterial({ color: '#4a1414' })); // (dispatch beacons: Tier 1)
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
    // every hydrant in the city is a refill point (props.js owns them: they smash and quietly reset there)
    this.hydrants = (city.props?.props ?? []).filter((p) => p.kind === 'hydrant');
    this.atHydrant = null;
    this.refilling = false;
    this.sprayOn = false;
    // the turret's aim furniture: a 360° ring round the truck and a reticle where the stream lands
    this.ringMat = new THREE.MeshBasicMaterial({ color: '#39d6ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
    this.deployRing = new THREE.Mesh(new THREE.RingGeometry(5.3, 5.65, 56).rotateX(-Math.PI / 2), this.ringMat);
    this.deployRing.name = 'fire-turret-ring';
    this.aimDot = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.15, 24).rotateX(-Math.PI / 2), this.ringMat.clone());
    this.aimDot.name = 'fire-turret-reticle';
    this.deployRing.visible = this.aimDot.visible = false;
    scene.add(this.deployRing, this.aimDot);
    // hydrant refill cue: a blue pulsing ring on the road round the truck while it takes water
    this.refillMat = new THREE.MeshBasicMaterial({ color: '#39a8ff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.refillRing = new THREE.Mesh(new THREE.RingGeometry(3.5, 4.35, 56).rotateX(-Math.PI / 2), this.refillMat);
    this.refillRing.name = 'fire-refill-ring';
    this.refillRing.visible = false;
    this.refillRing.renderOrder = 1;
    scene.add(this.refillRing);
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
    // (flames, smoke and the water jet are all Tier 1: the same ink as in Filter 2)
    this.flames = inst(new THREE.ConeGeometry(0.5, 1.5, 5).translate(0, 0.75, 0), tagTier1(new THREE.MeshBasicMaterial({ color: '#ffffff' })), N_FLAME, 'fire-flames');
    this.smoke = inst(new THREE.IcosahedronGeometry(1, 0), tagTier1(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap() })), N_SMOKE, 'fire-smoke');
    this.water = inst(new THREE.CylinderGeometry(0.11, 0.16, 1, 5).rotateX(Math.PI / 2), tagTier1(new THREE.MeshBasicMaterial({ color: '#d4efff' })), N_WATER, 'fire-water');
    this.fp = Array.from({ length: N_FLAME }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, spin: 0 }));
    this.sp = Array.from({ length: N_SMOKE }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, steam: false }));
    this.wp = Array.from({ length: N_WATER }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.spawnS = 0;
    this.spawnW = 0;
  }

  // --- mode lifecycle ---------------------------------------------------------------------------------
  start() {
    this.active = true;
    if (this.rig) this.rig.noOrbit = true; // no idle parked-car camera pan during Fire Dispatch
    this.tank = 1;
    // parked outside the nearest firehouse, on the street
    this.teleportToStation();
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
    if (this.rig) this.rig.noOrbit = false;
    this.siren = false;
    this.release();
    this.clearFire();
    this.refilling = false;
    this.sprayOn = false;
    this.refillRing.visible = false;
    this.state = 'idle';
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.lightMat.color.set('#4a1414');
    this.alert = 0;
    for (const m of [this.flames, this.smoke, this.water]) m.count = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  /** A fresh shift at a firehouse: alarm 1 in a moment (once the last shift's card has gone). */
  newShift() {
    this.alarm = 0; // the alarm burning, or the next one
    this.score = 0;
    this.tank = 1;
    this.refilling = false;
    this.sprayOn = false;
    this.refillRing.visible = false;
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
    return readBest();
  }

  /** The Mode Select card's line: the best shift score, or a note that there is none yet. */
  static bestLine() {
    return statLine();
  }
  bestLine() {
    return statLine();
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
        const walled = A.kind === 'building' || A.kind === 'storefront';
        fire = walled ? this.buildingFire(call, A) : Math.random() < 0.5 ? this.dumpsterFire(call) : this.carFire(call);
        if (fire) { fire.label = call.label; this.lastCall = call; }
      }
    }
    if (!fire) { this.timer = 2; return; } // nowhere suitable this time: try again in a moment
    this.fire = fire;
    fire.cost = A.water[0] + Math.random() * (A.water[1] - A.water[0]); // of a full tank, for the whole fire
    // each point takes a share of that — spread points included, so a fire that spreads pays for them
    fire.nodeCost = fire.cost / Math.max(1, fire.hot.length + (fire.latent?.length ?? 0));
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
    const fire = {
      kind: A.kind, x: m[0], z: m[1], hot, latent: [], meshes: [], cols: [],
      spreadDelay: A.spread ?? 0, spreadT: 0, reignite: A.reignite ?? 0,
    };
    if (A.cars) this.addParkedSpread(fire, A.cars);
    if (A.sections) this.addSectionSpread(fire, A.sections);
    return fire;
  }

  /**
   * Parked cars along the kerb near a fire, as latent spread points: the car is there from the start
   * (stationary, solid, in the way) and the heat ignites it if the fire is left alone. Never a moving car.
   */
  addParkedSpread(f, n) {
    let added = 0;
    for (const c of this.curbPicks(f.x, f.z, 7, 24)) {
      if (added >= n) break;
      if (this.city.world.hits(c.x, c.z, 1.6)) continue;
      let clash = false;
      for (const h of [...f.hot, ...f.latent]) if (Math.hypot(h.x - c.x, h.z - c.z) < 6) { clash = true; break; }
      if (clash) continue;
      const car = buildCarModel('sedan', PARKED_COLS[added % PARKED_COLS.length]);
      car.beam.visible = false;
      car.root.position.set(c.x, groundAt(c.x, c.z) + 0.08, c.z);
      car.root.rotation.y = Math.atan2(c.ux, c.uz);
      this.scene.add(car.root);
      f.meshes.push(car.root);
      f.cols.push(this.city.world.addCircle(c.x, c.z, 1.6));
      const h = this.hotspot({ x: c.x, z: c.z, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.9, c.x, c.z);
      h.intensity = 0;
      h.out = 0;
      h.label = 'HEAT IGNITED A PARKED CAR';
      f.latent.push(h);
      added++;
    }
  }

  /** Kerb points along the streets near (x, z), nearest first: { x, z, ux, uz, d } (facing along the street). */
  curbPicks(x, z, minD, maxD) {
    const out = [];
    for (const e of this.map.edges) {
      if (e.minor || e.closed || e.bridge || e.len < 25) continue;
      const A = this.map.nodes[e.a], N = this.map.nodes[e.b];
      let near = false;
      for (const [px, pz] of e.pts) if (Math.hypot(px - x, pz - z) < maxD + 12) { near = true; break; }
      if (!near) continue; // (only the blocks round the fire)
      const pl = new Polyline(e.pts.flat());
      for (let s = (A.clear || 0) + 5; s <= e.len - (N.clear || 0) - 5; s += 5) {
        const t = {};
        pl.sample(s, t);
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < minD || d > maxD) continue;
        const side = (x - t.x) * -t.dz + (z - t.z) * t.dx >= 0 ? 1 : -1; // the kerb on the fire's side
        const off = side * ((this.map.curbAt?.(e, side, t.x, t.z) ?? e.w / 2) + 0.35);
        out.push({ x: t.x - t.dz * off, z: t.z + t.dx * off, ux: t.dx, uz: t.dz, d });
      }
    }
    out.sort((a, b) => a.d - b.d);
    const keep = []; // keep them apart, so they read as separate parking spots
    for (const c of out) if (!keep.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 7)) keep.push(c);
    return keep;
  }

  /** Neighbouring building sections near a fire, latently burning: the heat takes them one by one. */
  addSectionSpread(f, n) {
    let added = 0;
    for (const ang of [0.6, 2.2, 3.9, 5.5]) {
      if (added >= n) break;
      const h = this.sectionHot(f.x + Math.sin(ang) * 18, f.z + Math.cos(ang) * 18, 8, f);
      if (!h) continue;
      h.intensity = 0;
      h.out = 0;
      h.label = 'FIRE SPREAD TO THE NEXT BUILDING SECTION';
      f.latent.push(h);
      added++;
    }
  }

  /** A stretch of the nearest outside wall to (x, z) that isn't already one of the fire's own points. */
  sectionHot(x, z, minH, f) {
    let best = null, bd = 24;
    for (const b of this.map.buildings) {
      if (b.m || (b.H ?? 0) < minH) continue;
      const r = b.o;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 10) continue;
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0.2, Math.min(0.8, ((x - ax) * dx + (z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d >= bd) continue;
        if (f.hot.some((h) => Math.hypot(h.x - px, h.z - pz) < 9)) continue;
        if (f.latent.some((h) => Math.hypot(h.x - px, h.z - pz) < 9)) continue;
        let nx = dz / L, nz = -dx / L;
        if ((px - x) * nx + (pz - z) * nz < 0) { nx = -nx; nz = -nz; } // facing the fire
        bd = d;
        best = { px, pz, nx, nz, tx: dx / L, tz: dz / L, H: b.H };
      }
    }
    if (!best) return null;
    const w = 6, y0 = 0.8, y1 = Math.min(y0 + 5.5, best.H * 0.75);
    const cx = best.px + best.nx * 0.4, cz = best.pz + best.nz * 0.4;
    return this.hotspot({ ax: cx - best.tx * w / 2, az: cz - best.tz * w / 2, bx: cx + best.tx * w / 2, bz: cz + best.tz * w / 2, y0, y1, nx: best.nx, nz: best.nz }, y0 + 2.6, 1.3, cx, cz);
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
    return { kind: 'car', x: c.x, z: c.z, hot: [this.hotspot({ x: c.x, z: c.z, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.9, c.x, c.z)], latent: [], spreadDelay: 0, reignite: 0, meshes: [car.root], cols: [col] };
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
    return { kind: 'dumpster', x: c.x, z: c.z, hot: [this.hotspot({ x: c.x, z: c.z, r: 0.8, y0: 1.2, y1: 1.6 }, 1.5, 0.85, c.x, c.z)], latent: [], spreadDelay: 0, reignite: 0, meshes: [bin], cols: [col] };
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
    // House's river front, the museums' lake walls)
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
    return { kind: 'landmark', label: name, x: m[0], z: m[1], hot, latent: [], spreadDelay: 0, spreadT: 0, reignite: A.reignite ?? 0, meshes: [], cols: [] };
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
    // the firehouses' dispatch lights flash when a call comes in
    if (this.alert > 0) this.alert -= dt;
    this.lightMat.color.set(this.alert > 0 ? ((this.clock * 4) % 1 < 0.5 ? '#ff2a2a' : '#5a1616') : '#4a1414');
    if (this.state === 'wait' && (this.timer -= dt) <= 0) this.dispatch();
    else if (this.state === 'failed' && (this.timer -= dt) <= 0) this.newShift();
    else if (this.state === 'done' && (this.timer -= dt) <= 0) this.newShift();
    let spraying = false;
    const f = this.fire;
    this.aimAt = null;
    this.stream = null;
    if (this.state === 'fire' && f) {
      f.left -= dt;
      // the nearest point still burning (the maps and the guidance follow it)
      let near = null, nd = Infinity;
      for (const q of f.hot) if (q.intensity > 0) { const dq = this.distTo(q); if (dq < nd) { nd = dq; near = q; } }
      this.aimAt = near;
      this.updateTurret(dt, near, nd);
      // the cannon runs the whole time the turret is down: water goes whether it is on a fire or not
      // (that is the aim: a stream played off target is water wasted)
      spraying = this.deployed && this.tank > 0 && this.sprayOn;
      this.stream = spraying ? this.streamHit() : null;
      this.sprayAt = spraying ? this.sprayPoint() : null;
      if (spraying) {
        const rate = (f.nodeCost ?? f.cost / f.hot.length) / KNOCKDOWN; // share of a tank per second
        this.tank = Math.max(0, this.tank - rate * dt);
        if (this.stream) { // the stream is on a point: the point goes down (steam where it lands)
          f.spreadT = 0;
          const k = Math.min(this.stream.intensity, dt / KNOCKDOWN);
          this.stream.intensity -= k;
          if (this.stream.intensity <= 1e-4) { this.stream.intensity = 0; this.stream.out = 0; this.steamBurst(this.stream); }
        }
        if (this.tank <= 0 && !this.emptyWarned && (f.latent.length || f.hot.some((q) => q.intensity > 0))) { // (not if that put the last of it out)
          this.emptyWarned = true;
          this.hud.toast('OUT OF WATER — FIND A HYDRANT', 6000, 'water');
        }
      }
      if (this.state === 'fire') { // (a release on an empty tank does not end the call)
        this.spreadFire(dt, f);
        const out = f.hot.every((q) => q.intensity <= 0) && !f.latent.length;
        if (out) this.extinguished(f);
        else if (f.left <= 0) this.endShift(false);
      }
    } else if (this.deployed) this.release(); // the fire is gone (or the shift is over)
    this.updateHydrants(dt);
    this.updateRefillFx();
    this.spraying = spraying; // (the hose's water sound)
    this.aimTurret(dt);
    this.updateParticles(dt, spraying);
    this.hudUpdate();
  }

  // --- the 360° turret ------------------------------------------------------------------------------------
  /**
   * Stabilizers down inside a fire zone, the cannon on the keys (or the touch aim stick) and the stream on
   * whatever burning point it is on. Lets go on its own when the fire is out or the tank is dry, and as
   * soon as the player accelerates or reverses (keyboard or touch pedals).
   */
  updateTurret(dt, near, nd) {
    const f = this.fire, input = this.input, P = this.player;
    if (!this.deployed) {
      this.sprayOn = false;
      const ready = f && near && nd < DEPLOY_R && this.tank > 0.02 && this.clock >= this.rearmAt &&
        !input.throttle && !input.brake && Math.abs(P.speed) < DEPLOY_SPEED;
      if (ready) this.deploy();
      return;
    }
    // accelerate or reverse (keyboard or the left touch pedals): let go at once and drive away
    if (input.throttleAxis > 0.05 || input.brakeAxis > 0.05 || this.tank <= 0 || (f.hot.every((q) => q.intensity <= 0) && !f.latent.length)) {
      this.release();
      return;
    }
    // keyboard: A / left turns left, D / right turns right — a little acceleration, a crisp stop
    // a game controller: either stick, turning faster the further it's pushed
    const pad = input.padAim;
    const dir = (input.has('KeyA', 'ArrowLeft') ? 1 : 0) - (input.has('KeyD', 'ArrowRight') ? 1 : 0) || pad;
    this.turretVel += (dir * TURRET_TURN - this.turretVel) * Math.min(1, dt * TURRET_ACCEL);
    if (!dir) this.turretVel *= Math.exp(-dt * TURRET_BRAKE);
    this.turretYaw += this.turretVel * dt;
    // touch: the right thumb is an aim stick — displaced past the deadzone it turns the cannon toward
    // that angle and plays the stream; letting go stops the spray.
    if (input.touchDevice) {
      const t = input.touch;
      if (t.turretFire) this.padHose = false;
      else if (pad) this.padHose = true; // (played with a controller: the water runs on, as it does on a computer)
      this.sprayOn = !!t.turretFire || this.padHose;
      if (t.turretFire) {
        this.turretVel = 0;
        this.turretYaw += angleDiff(this.turretYaw, t.turretAim) * Math.min(1, dt * TOUCH_AIM_RATE);
      }
    } else this.sprayOn = true;
    this.turretYaw = Math.atan2(Math.sin(this.turretYaw), Math.cos(this.turretYaw));
  }

  deploy() {
    if (this.deployed) return;
    this.deployed = true;
    this.sprayOn = false;
    this.padHose = !!this.input.pad.connected; // on a touch device: a controller has the hose, until a thumb takes it
    this.turretVel = 0;
    this.turretYaw = this.player.model.turret?.rotation.y ?? 0;
    this.player.locked = true; // the truck holds where it stopped
    this.input.turretMode = true; // the right touch zone becomes the turret aim stick
    this.deployRing.visible = this.aimDot.visible = true;
  }

  /**
   * Let go of turret mode: the truck drives again, the cannon swings back to stowed. Called by the fire
   * going out, the tank running dry, accelerating/reversing, or the mode ending.
   */
  release() {
    if (!this.deployed) return;
    this.deployed = false;
    this.sprayOn = false;
    this.turretVel = 0;
    this.rearmAt = this.clock + 1.4; // (not straight back down while the player gets going)
    this.player.locked = false;
    this.input.turretMode = false;
    this.deployRing.visible = this.aimDot.visible = false;
  }

  /** Where the stream lands: the burning point it is on, or the ground it plays on when it misses. */
  sprayPoint() {
    if (this.stream) return { x: this.stream.x, y: this.stream.y + this.stream.aimY, z: this.stream.z, hit: true };
    const p = this.player.pos, b = this.player.heading + this.turretYaw, d = SPRAY_RANGE * 0.55;
    const x = p.x + Math.sin(b) * d, z = p.z + Math.cos(b) * d;
    return { x, y: groundAt(x, z) + 0.25, z, hit: false };
  }

  /**
   * The burning point the water stream is on, or null. The stream runs out along the cannon's bearing: a
   * point inside SPRAY_RANGE and within the stream's width of that line takes water.
   */
  streamHit() {
    const f = this.fire;
    if (!f) return null;
    const p = this.player.pos, bearing = this.player.heading + this.turretYaw;
    let best = null, miss = Infinity;
    for (const h of f.hot) {
      if (h.intensity <= 0) continue;
      const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
      if (d > SPRAY_RANGE || d < 1.5) continue;
      const off = angleDiff(bearing, Math.atan2(dx, dz));
      if (Math.abs(off) >= Math.PI / 2) continue; // behind the cannon: the stream cannot bend back
      const lateral = Math.sin(off) * d; // m off the stream's line at the point's range
      if (lateral > Math.max(HIT_SLOP, (h.size ?? 1) * 1.6)) continue;
      if (lateral < miss) { miss = lateral; best = h; }
    }
    return best;
  }

  /** Heat left alone: the next parked car (or neighbouring section) catches, and a finale ember creeps back. */
  spreadFire(dt, f) {
    if (f.spreadDelay && f.latent.length && !this.stream) {
      f.spreadT = (f.spreadT ?? 0) + dt;
      if (f.spreadT >= f.spreadDelay) {
        f.spreadT = 0;
        const h = f.latent.shift();
        h.intensity = 1;
        h.out = 0;
        f.hot.push(h);
        this.hud.cue('fail'); // (no mid-dispatch banner: the HUD already tracks the live call)
      }
    }
    if (!f.reignite) return;
    const live = f.hot.filter((q) => q.intensity > 0);
    if (!live.length) return;
    for (const h of f.hot) {
      if (h.intensity > 0) continue;
      h.out = (h.out ?? 0) + dt; // cooldown / grace period after it was put out
      if (h.out < f.reignite || live.length >= FINALE_MAX_ACTIVE) continue;
      if (!live.some((q) => Math.hypot(q.x - h.x, q.z - h.z) <= FINALE_RADIUS)) continue;
      if (Math.random() >= FINALE_CHANCE * dt) continue; // slow per-tick relight chance
      h.intensity = FINALE_INTENSITY;
      h.out = 0;
      live.push(h);
      this.hud.cue('fail');
    }
  }

  // --- hydrants -------------------------------------------------------------------------------------------
  /** Pull up alongside a hydrant (under 15 mph, within REFILL_R) to fill the tank; smashing one gives nothing. */
  updateHydrants(dt) {
    const p = this.player.pos, speed = Math.abs(this.player.speed), was = this.refilling;
    this.atHydrant = null;
    this.refilling = false;
    if (!this.hydrants.length) return;
    // alongside one, slow: the tank fills fast, with a blue pulse ring on the road round the truck
    let best = null, bd = REFILL_R;
    for (const h of this.hydrants) {
      if (h.smashed) continue;
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d < bd) { bd = d; best = h; }
    }
    if (!best || this.tank >= 0.999 || speed > REFILL_SPEED) return;
    this.atHydrant = best;
    if (!was) this.hud.cue('splash');
    this.refilling = true;
    this.tank = Math.min(1, this.tank + REFILL_RATE * dt);
    if (this.tank >= 0.999) this.refilling = false;
    if (this.emptyWarned) this.hud.toast(null); // found one: the banner goes
    this.emptyWarned = false;
  }

  /** The blue pulsing ring round the truck while a hydrant fills the tank. */
  updateRefillFx() {
    this.refillRing.visible = this.refilling;
    if (!this.refilling) return;
    const p = this.player.pos, pulse = 0.5 + 0.5 * Math.sin(this.clock * 6);
    this.refillRing.position.set(p.x, groundAt(p.x, p.z) + REFILL_RING_Y, p.z);
    const s = 0.92 + 0.16 * pulse;
    this.refillRing.scale.set(s, 1, s);
    this.refillMat.opacity = 0.34 + 0.42 * pulse;
  }

  /** The nearest hydrant to the player, or null. */
  nearestHydrant() {
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const h of this.hydrants) {
      if (h.smashed) continue;
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  /** Every hotspot out: score the alarm, then the gap before the next (or, after the fifth, the shift's end). */
  extinguished(f) {
    const n = this.alarm + 1, gain = ALARM_PTS * n + SECOND_PTS * Math.max(0, Math.ceil(f.left));
    this.score += gain;
    this.release(); // the fire is out: the stabilizers come up, the wheel is yours again
    this.clearFire();
    this.alarm++;
    if (this.alarm < SHIFT.length) {
      this.hud.toast(`ALARM ${n} OUT · +${pts(gain)}`, 2600, 'caught');
      this.state = 'wait';
      this.gap = true;
      this.timer = nextCallDelay(); // a random 5–15 s, as in Police Pursuit
    } else {
      this.hud.toast(`ALL 5 ALARMS OUT · +${pts(gain)}`, 2600, 'caught');
      this.endShift(true);
    }
  }

  /**
   * The shift's over: every alarm out (back at the firehouse after the card), or a fire out of control
   * (scored on the alarms out so far, the callout cleared, and a fresh shift after ~10 s — no return).
   */
  endShift(complete) {
    const failed = this.alarm + 1;
    this.release();
    this.clearFire();
    if (complete) this.score += SHIFT_BONUS;
    const best0 = this.best(), record = this.score > best0;
    if (record) save('fire', this.score);
    const best = record ? 'New best!' : `Best: ${pts(best0)}`;
    this.hud.cue(complete ? 'chime' : 'fail');
    if (complete) {
      this.hud.card(`SHIFT COMPLETE · ${pts(this.score)}`, ['5/5 alarms out', best], END_CARD * 1000 - 500);
      this.cardUntil = this.clock + END_CARD;
      this.teleportToStation(); // the end of the shift: back at the nearest firehouse, ready for the next
      this.state = 'done';
      this.timer = END_CARD;
    } else {
      this.hud.card(`SHIFT OVER · ${pts(this.score)}`, [`Alarm ${failed} burned out of control`, `${this.alarm}/5 alarms out`, best], FAIL_RESET * 1000 - 500);
      this.cardUntil = this.clock + FAIL_RESET;
      this.state = 'failed';
      this.timer = FAIL_RESET;
      this.shiftOver = true;
    }
  }

  /** Under 60% of a tank: the hydrants near you go blue on the maps (and a dry tank points you at one). */
  lowWater() {
    return this.tank < 0.6;
  }

  distTo(h) {
    const p = this.player.pos, e = h.emit;
    if (e.ax == null) return Math.hypot(h.x - p.x, h.z - p.z);
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const t = Math.max(0, Math.min(1, ((p.x - e.ax) * dx + (p.z - e.az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - e.ax - dx * t, p.z - e.az - dz * t);
  }

  /** The cannon follows the turret yaw while deployed; stowed (swung back to straight ahead) otherwise. */
  aimTurret(dt) {
    const tur = this.player.model.turret;
    if (!tur) return;
    if (this.deployed) tur.rotation.y = this.turretYaw;
    else {
      const cur = tur.rotation.y;
      tur.rotation.y = cur + angleDiff(cur, 0) * Math.min(1, dt * 2.5);
    }
    // the reticle: a ring round the truck and a dot where the stream lands (orange over a fire)
    const p = this.player.pos, on = this.deployed, hit = on ? this.stream : null;
    this.deployRing.visible = this.aimDot.visible = on;
    if (!on) return;
    this.deployRing.position.set(p.x, groundAt(p.x, p.z) + 0.07, p.z);
    const a = this.sprayAt ?? this.sprayPoint();
    this.aimDot.position.set(a.x, groundAt(a.x, a.z) + 0.09, a.z);
    this.aimDot.material.color.set(hit ? '#ff7a1a' : '#39d6ff');
    this.ringMat.opacity = hit ? 0.4 : 0.55;
  }

  hudUpdate() {
    if (!this.active) return;
    const water = { meter: this.tank, meterLabel: this.tank > 0 ? `WATER ${Math.round(this.tank * 100)}%` : 'TANK EMPTY', meterColor: this.tank > 0 ? '#4aa8ff' : '#ff5a4a' };
    const n = Math.min(SHIFT.length, this.alarm + 1);
    if (this.state === 'fire' && this.fire) {
      const s = Math.max(0, Math.ceil(this.fire.left));
      const label = this.deployed ? `TURRET · ALARM ${n}/5` : this.tank <= 0 ? 'FIND A HYDRANT' : `ALARM ${n}/5`;
      this.hud.setMission({ timer: clock(s), urgent: s <= 10, tank: label, stack: !!this.deployed, ...water });
    } else if (this.state === 'wait') {
      this.hud.setMission({ timer: this.gap ? clock(Math.max(0, Math.ceil(this.timer))) : null, tank: `NEXT: ALARM ${n}/5`, ...water });
    } else if (this.state === 'failed') {
      this.hud.setMission({ timer: null, tank: `NEXT SHIFT IN ${Math.max(0, Math.ceil(this.timer))}S`, ...water });
    } else this.hud.setMission({ timer: null, tank: 'SHIFT COMPLETE', ...water });
  }

  /** GPS guidance: on dispatch, straight to the fire — and gone once the truck is there (ARRIVED_R). */
  gps() {
    if (!this.active || this.state !== 'fire' || !this.fire) return null;
    const f = this.fire;
    const d = Math.min(...f.hot.map((q) => this.distTo(q)));
    return d > ARRIVED_R ? { x: f.x, z: f.z } : null;
  }

  /** On a call: a drop may fire. Waiting for the next alarm: it may not. */
  onTask() {
    return this.active && this.state === 'fire';
  }

  /** Minimap objective: the point to work, or a hydrant when the tank is dry. */
  target() {
    if (!this.active) return null;
    if (this.state === 'fire' && this.fire) {
      if (this.tank <= 0) { const h = this.nearestHydrant(); if (h) return { x: h.x, z: h.z, kind: 'water' }; }
      const h = this.aimAt ?? this.fire;
      return { x: h.x, z: h.z, kind: 'fire' };
    }
    return null;
  }

  /** Under 60% of a tank: the hydrants within reach, blue on the minimap and the big map. */
  blips() {
    if (!this.active || !this.lowWater()) return null;
    const p = this.player.pos;
    return this.hydrants
      .filter((h) => !h.smashed)
      .map((h) => ({ h, d: Math.hypot(h.x - p.x, h.z - p.z) }))
      .filter((q) => q.d < 170)
      .sort((a, b) => a.d - b.d)
      .slice(0, 8)
      .map((q) => ({ x: q.h.x, z: q.h.z, kind: 'water' }));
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
      for (h.spawnS = (h.spawnS ?? 0) + dt * 9 * share * (0.35 + 0.65 * I); h.spawnS >= 1; h.spawnS--) this.emitSmoke(h);
    }
    // the tell that the stream has connected: a hard white burst of steam off the point it is on
    // (water played on bare street makes no steam at all)
    const hit = spraying ? this.stream : null;
    if (hit) for (hit.steamF = (hit.steamF ?? 0) + dt * 26; hit.steamF >= 1; hit.steamF--) this.emitSmoke(hit, true);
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
    // water: streaks on a ballistic arc from the nozzle to wherever the stream lands (fire or bare street)
    const m = this.player.model, h = this.sprayAt;
    if (spraying && h && m.turret) {
      const from = m.turret.localToWorld(_p.copy(m.nozzle));
      const tx = h.x, ty = h.y, tz = h.z, T = 0.85, g = 9.8;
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
