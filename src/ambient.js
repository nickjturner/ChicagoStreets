// ambient.js — ambient emergency and traffic events: a non-mission layer of city life that reuses the
// traffic graph, the vehicle models and the existing particle systems. Around the player, always out of
// sight, it puts:
//   • a two-car crash — an older collision the player comes across, either nose-to-tail or a T-bone (one
//     car into the side of the other): both cars on their hazards, the one that hit smoking (the shared
//     drift-smoke pool);
//   • an AI police chase — a stolen car (traffic.js suspect AI) driving erratically, flat out and lurching
//     from lane to lane through the traffic, with two squad cars on its tail: they start nose to tail behind
//     it and follow the very streets it takes (traffic.followStep), keeping station a few lengths back. It's
//     a brief encounter for the player: nobody is caught, it just goes by and on its way;
//   • a building fire — flames and smoke up a street wall, with a fire engine parked at the kerb working
//     it with its deck gun and a water arc (lights going, no siren: it's on scene);
//   • an ambulance or a fire engine on a run, weaving through the traffic.
// Every emergency vehicle runs its own flashing lightbar (with a glow after dark) — red / blue on a CPD squad
// car, red / white on a CFD ambulance or engine, as the real ones are — and the ones on the move run their siren — the same voices as the player's own (police wail, ambulance yelp, the engine's
// growl), placed in the world: louder as they come near, panned, bent by Doppler (sirenSound → sfx.js); the
// traffic ahead of them pulls over. Nothing here scores or changes mission state. At most MAX_EVENTS are
// out at once, and each one packs up once the player has driven out of range — and only when none of it is
// in shot (sight.js), so nothing vanishes on screen. Sites keep clear of the mode's objective, a race's
// gates and the closed road-works blocks (a closed edge is never used), and of the boundary freight line.
//
// Playtesting: ?ambient=6 puts one out every six seconds (plain ?ambient= means twelve); add
// &ambientType=chase (crash / fire / ambulance / engine) for only that kind.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from './traffic.js';
import { buildCarModel } from './car.js';
import { groundAt } from './terrain.js';
import { lampLevels } from './materials.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const TEST_ARG = Number.parseFloat(params.get('ambient') ?? '');
const TEST_GAP = Number.isFinite(TEST_ARG) && TEST_ARG > 0 ? TEST_ARG : params.has('ambient') ? 12 : 0;
const TEST_ONLY = params.get('ambientType'); // ?ambientType=chase (crash / fire / ambulance / engine): only that kind

const MAX_EVENTS = 2; // out at once
const FIRST_GAP = 12; // s before the first one, so the session starts on its own feet
const MIN_D = 95, MAX_D = 210; // m from the player: a short drive away (and never in shot: `sight`, main.js)
const CLEAR = 250; // m: an event packs up this far away
const CLEAR_BEHIND = 140; // m behind the player, after which it packs up too
const AVOID_TARGET = 55; // m around the mode's objective that stays clear of ambient work
const AVOID_EVENT = 70; // m between two ambient events
const AVOID_CAR = 12; // m: never on top of a car that is already driving there
const LIFE = { crash: 80, chase: 60, fire: 95, ambulance: 70, engine: 70 }; // s before an event moves on by itself
const SIREN_RANGE = 320; // m: a siren further off than this isn't heard
const STOLEN = ['#c8433a', '#f2f0ea', '#2f9a4a', '#f07a2a', '#e8c34a', '#3a74ff']; // stand out in traffic

const N_FLAME = 48, N_WATER = 18;
const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _v = new THREE.Vector3(), _c = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

const PARKED_OFFSETS = { sedan: [1.45, 0, -1.45], taxi: [1.45, 0, -1.45], van: [1.6, -0.2, -1.9], fire: [3.0, 1.0, -1.0, -3.0] };
const PARKED_MASS = { sedan: 1, taxi: 1, van: 1.6, fire: 3.2 };
const PARKED_R = { sedan: 1.12, taxi: 1.12, van: 1.2, fire: 1.25 };
// each kind's roof lightbar (local space, matching car.js): the lamps' x, their height and z, and their size.
// The unlit boxes this module blinks sit over the model's own lamps in the real colours: a Chicago squad car's
// bar is red / blue, a CFD ambulance's or engine's red / white (the ambulance's module corner lamps red).
const BARS = {
  police: { xs: [-0.4, 0.4], y: 2.25, z: -0.25, size: [0.68, 0.2, 0.36] },
  ambulance: { xs: [-0.7, -0.24, 0.24, 0.7], y: 2.6, z: 2.2, size: [0.45, 0.18, 0.36], corners: [[3.0, -3.0], [3.0, 1.1]] },
  fire: { xs: [-0.75, -0.25, 0.25, 0.75], y: 2.8, z: 3.3, size: [0.49, 0.2, 0.4] },
};
// collision circles along a long body (traffic.js), and which siren it runs
const RUN = {
  ambulance: { color: '#f4f4f0', offsets: [2.0, 0.65, -0.65, -2.0], r: 1.2, cruise: 19, accel: 9, mass: 2, siren: 'yelp' },
  fire: { color: '#c8202a', offsets: [3.0, 1.0, -1.0, -3.0], r: 1.25, cruise: 16, accel: 6, mass: 3.2, siren: 'mech' },
};

export class AmbientEvents {
  constructor({ scene, map, city, traffic, player, effects, modes }) {
    Object.assign(this, { scene, map, city, traffic, player, effects, modes });
    this.clock = 0;
    this.events = [];
    this.cool = TEST_GAP ? 2 : FIRST_GAP;
    // shared blinking lens materials: every ambient siren and hazard light flashes together, so the
    // whole layer costs two materials and two geometries, not one per car
    this.red = new THREE.MeshBasicMaterial({ color: '#ff2f38', transparent: true, opacity: 1 });
    this.blue = new THREE.MeshBasicMaterial({ color: '#3a7dff', transparent: true, opacity: 1 });
    this.white = new THREE.MeshBasicMaterial({ color: '#fff6e2', transparent: true, opacity: 1 });
    this.amber = new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 1 });
    this.barGeo = new THREE.BoxGeometry(1, 1, 1); // (scaled to each lamp)
    this.hazardGeo = new THREE.BoxGeometry(0.3, 0.15, 0.1);
    // a soft additive glow round each side of a lightbar: two shared sprite materials (a radial falloff
    // drawn once), strong after dark, faint by day
    const glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const g = glow.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(glow);
    const haloMat = (c) => new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.haloRed = haloMat('#ff3040');
    this.haloBlue = haloMat('#3a6dff');
    this.haloWhite = haloMat('#fff2dc');
    this.voices = [null, null]; // the cars whose sirens the two ambient siren voices are playing (sirenSound)
    // pooled flames and water for the ambient building fire: two small instanced meshes, always allocated
    // once and drawn only while a fire is out (two draw calls)
    const inst = (geo, n, name) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.name = name;
      mesh.setColorAt(0, _c.set('#ffffff'));
      scene.add(mesh);
      return mesh;
    };
    this.flames = inst(new THREE.ConeGeometry(0.45, 1.4, 5).translate(0, 0.7, 0), N_FLAME, 'ambient-fire-flames');
    this.water = inst(new THREE.CylinderGeometry(0.1, 0.15, 1, 5).rotateX(Math.PI / 2), N_WATER, 'ambient-fire-water');
    for (let i = 0; i < N_WATER; i++) this.water.setColorAt(i, _c.set('#ffffff')); // (instance colours start black)
    this.fp = Array.from({ length: N_FLAME }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, spin: 0 }));
    this.wp = Array.from({ length: N_WATER }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
  }

  // --- per frame -------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    // the siren bar: red half, then blue / white half, double-flashing; hazards blink on and off
    const t = (this.clock * 3.2) % 2;
    this.red.opacity = t < 1 ? (t % 0.5 < 0.3 ? 1 : 0.12) : 0.1;
    this.blue.opacity = t >= 1 ? ((t - 1) % 0.5 < 0.3 ? 1 : 0.12) : 0.1;
    this.white.opacity = this.blue.opacity;
    this.amber.opacity = (this.clock * 2.2) % 1 < 0.5 ? 1 : 0.15;
    const night = lampLevels.head.value; // 0 by day … 1 after dark
    this.haloRed.opacity = (this.red.opacity > 0.5 ? 1 : 0) * (0.18 + 0.72 * night);
    this.haloBlue.opacity = (this.blue.opacity > 0.5 ? 1 : 0) * (0.18 + 0.72 * night);
    this.haloWhite.opacity = this.haloBlue.opacity * 0.8;

    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i];
      ev.age += dt;
      if (ev.lead?.pos) { ev.x = ev.lead.pos.x; ev.z = ev.lead.pos.z; } // an event that moves follows its car
      const d = Math.hypot(ev.x - p.x, ev.z - p.z);
      const behind = (ev.x - p.x) * hx + (ev.z - p.z) * hz < 0;
      // a chase or a run drives away on its own, so it gets a longer leash than a wreck or a fire; either way
      // it only packs up once none of it is in shot (a long straight road can see a long way off)
      if ((ev.age > ev.life || d > (ev.far ?? CLEAR) || (d > CLEAR_BEHIND && behind && ev.age > 8)) && !this.eventSeen(ev)) this.clearEvent(ev);
    }
    this.updateParticles(dt);

    if (this.events.length >= MAX_EVENTS) return;
    if ((this.cool -= dt) > 0) return;
    this.cool = 5; // nothing suitable this time: look again in a moment
    if (this.spawnNext() && !TEST_GAP) this.cool = 17 + Math.random() * 26;
  }

  /** Pick a type that is not already out and does not clash with a live mission leg, then spawn it. */
  spawnNext() {
    const m = this.modes.mission;
    const live = new Set(this.events.map((e) => e.type));
    const id = this.modes.id;
    const pool = ['crash', 'chase', 'fire', 'ambulance', 'engine'].filter((k) => {
      if (live.has(k) || (TEST_ONLY && k !== TEST_ONLY)) return false;
      if (k === 'chase' && (id === 'police' || m?.suspect)) return false; // the player's own pursuit, or a dispatch chase
      if (k === 'fire' && (id === 'fire' || m?.fire)) return false; // the player's own shift, or a live fire call
      if (k === 'ambulance' && id === 'medevac') return false; // the player is the ambulance
      if (k === 'engine' && (id === 'fire' || live.has('fire'))) return false; // … or the fire engine; one engine out at a time
      return true;
    });
    for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
    for (const k of pool) {
      const ev = k === 'crash' ? this.spawnCrash() : k === 'chase' ? this.spawnChase() : k === 'fire' ? this.spawnFire() : this.spawnRun(k === 'engine' ? 'fire' : 'ambulance', k);
      if (ev) { this.events.push(ev); return ev; }
    }
    return null;
  }

  /** Could the camera see any part of an event: any of its cars, a fire's flames and smoke? */
  eventSeen(ev) {
    if (!this.sight) return false;
    for (const s of ev.spots ?? []) if (this.seen(s.x, s.z)) return true;
    for (const car of ev.cars ?? []) {
      const r = car.model.root;
      if (r.parent && r.visible && this.sight.sees(r.position.x, r.position.z, { y: r.position.y, h: 3.5, r: car.half + 1.5 })) return true;
    }
    return false;
  }

  /** Take an event out: its cars leave the traffic, its wreck and engine dispose, its particles die out. */
  clearEvent(ev) {
    const i = this.events.indexOf(ev);
    if (i >= 0) this.events.splice(i, 1);
    for (const car of ev.cars ?? []) {
      if (car.parked) this.removeParked(car);
      else this.traffic.removeSuspect(car);
    }
  }

  // --- sites -----------------------------------------------------------------------------------------------
  /**
   * The drivable street edges that can hold a site near the player, worked out once and kept until the
   * player has moved on. Every egg picked from this list is a real block at street level, so a site is
   * found in a handful of draws rather than a sweep of the whole city.
   */
  nearEdges() {
    const p = this.player.pos;
    if (this.cache && Math.hypot(this.cache.x - p.x, this.cache.z - p.z) < 45) return this.cache.list;
    const list = [];
    for (const d of this.traffic.directed) {
      const e = d.edge;
      if (!e || e.closed || d.trap || e.minor || e.len < 26) continue; // never a closed block (road works, parade, dining)
      if (this.traffic.decks?.byEdge?.get(e)) continue; // street level only
      const [x0, z0] = e.pts[0], [x1, z1] = e.pts[e.pts.length - 1];
      const d0 = Math.hypot(x0 - p.x, z0 - p.z), d1 = Math.hypot(x1 - p.x, z1 - p.z);
      if (Math.min(d0, d1) > MAX_D + 80 && Math.max(d0, d1) > MAX_D + 80) continue; // the whole block is far off
      if (Math.max(d0, d1) < MIN_D - 60) continue; // … or well inside the near ring
      list.push(d);
    }
    this.cache = { x: p.x, z: p.z, list };
    return list;
  }

  /**
   * A street spot MIN_D–MAX_D m from the player, ahead or beside them (never well behind), on a drivable
   * lane at street level. `test` may reject a site (the fire needs a wall beside it).
   */
  pickSite(min = MIN_D, max = MAX_D, test = null) {
    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    const near = this.nearEdges();
    if (!near.length) return null;
    for (let k = 0; k < 80; k++) {
      const d = near[(Math.random() * near.length) | 0];
      const e = d.edge;
      const lanes = this.traffic.lanesFor(e);
      const lane = (Math.random() * lanes.length) | 0;
      const path = this.traffic.lanePath(e, d.dir, lane);
      if (path.length < 26) continue;
      const s = 8 + Math.random() * (path.length - 16);
      const a = {};
      path.sample(s, a);
      const dist = Math.hypot(a.x - p.x, a.z - p.z);
      if (dist < min || dist > max) continue;
      if ((a.x - p.x) * hx + (a.z - p.z) * hz < -24) continue;
      if (!this.clearOf(a.x, a.z) || this.seen(a.x, a.z)) continue; // out of shot: round a corner, never in plain view on an open road
      const site = { x: a.x, z: a.z, dx: a.dx, dz: a.dz, w: e.w, edge: e, dist };
      if (test && !test(site)) continue;
      return site;
    }
    return null;
  }

  /** A junction MIN–MAX m off, for a chase or an ambulance to set out from. */
  pickNode(min, max) {
    const p = this.player.pos, near = this.nearEdges();
    if (!near.length) return null;
    for (let k = 0; k < 80; k++) {
      const d = near[(Math.random() * near.length) | 0], e = d.edge;
      const n = this.map.nodes[d.dir > 0 ? e.a : e.b]; // the junction it leaves from
      if (!n || !this.traffic.out[n.id]?.length) continue;
      const dist = Math.hypot(n.x - p.x, n.z - p.z);
      if (dist < min || dist > max || !this.clearOf(n.x, n.z) || this.seen(n.x, n.z)) continue;
      return n;
    }
    return null;
  }

  /** Could the camera see an event at (x, z)? (A fire's smoke stands tall, so it counts up to 25 m.) */
  seen(x, z) {
    return !!this.sight?.sees(x, z, { h: 25, r: 12 });
  }

  /** Is (x, z) clear of the objective, a race's gates, the other events and the traffic already there? */
  clearOf(x, z) {
    if (this.map.freight?.wallDist?.(x, z) < BOUNDARY_CLEAR) return false;
    const t = this.modes.target;
    if (t && Math.hypot(t.x - x, t.z - z) < AVOID_TARGET) return false;
    for (const zone of this.modes.keepClear ?? []) if (Math.hypot(zone.x - x, zone.z - z) < zone.r + 15) return false;
    for (const ev of this.events) if (Math.hypot(ev.x - x, ev.z - z) < AVOID_EVENT) return false;
    for (const c of this.traffic.cars) {
      if ((c.path || c.parked) && Math.hypot(c.pos.x - x, c.pos.z - z) < AVOID_CAR) return false;
    }
    return true;
  }

  // --- the events ------------------------------------------------------------------------------------------
  /**
   * Two cars that hit each other a minute ago, hazards on and one of them smoking: now and then a rear-end
   * shunt, now and then a T-bone with one car driven into the side of the other.
   */
  spawnCrash() {
    for (let k = 0; k < 4; k++) {
      const site = this.pickSite();
      if (site) return this.buildCrash(site);
    }
    return null;
  }

  buildCrash(site) {
    const { x, z, dx, dz } = site;
    const rx = -dz, rz = dx; // across the street
    const yaw = Math.atan2(dx, dz);
    const kinds = [['sedan', '#c8433a'], ['sedan', '#3a74ff'], ['taxi', '#ffcc12'], ['sedan', '#3f9a55'], ['van', '#e8e4dc']];
    const a = kinds[(Math.random() * kinds.length) | 0];
    let b = kinds[(Math.random() * kinds.length) | 0];
    if (b[0] === a[0] && b[1] === a[1]) b = ['sedan', '#8892a6'];
    let front, rear;
    if (Math.random() < 0.45) {
      // T-bone: one car driven into the side of the other, its nose buried in the flank
      const side = Math.random() < 0.5 ? 1 : -1;
      const sx = -dz * side, sz = dx * side; // the flanks, left and right of travel
      rear = this.addParked(a[0], a[1], x, z, yaw, { hazards: true }); // the car that was hit side-on
      const off = rear.model.width / 2 + (b[0] === 'van' ? 2.8 : 2.4) - 0.8; // nose into the door
      const byaw = Math.atan2(-sx, -sz) + (Math.random() - 0.5) * 0.3; // swung in at an angle
      front = this.addParked(b[0], b[1], x + sx * off, z + sz * off, byaw, { hazards: true });
    } else {
      // rear-end: the second car shunted the first, both slewed across the lane
      front = this.addParked(a[0], a[1], x + dx * 1.5 + rx * 0.5, z + dz * 1.5 + rz * 0.5, yaw + 0.42, { hazards: true });
      rear = this.addParked(b[0], b[1], x - dx * 2.6 - rx * 0.4, z - dz * 2.6 - rz * 0.4, yaw - 0.3, { hazards: true });
    }
    return { type: 'crash', x, z, age: 0, life: LIFE.crash, cars: [front, rear], smoke: front };
  }

  /**
   * A stolen car flat out through the traffic with two squad cars on its tail. All three start nose to tail
   * on one block out of shot — the suspect in front, the squad cars 15 and 29 m back — mostly on a street
   * running towards the player's part of town, so the chase comes by.
   */
  spawnChase() {
    const at = this.pickConvoy(110, 260, 32);
    if (!at) return null;
    const T = this.traffic, { edge, dir, lane, s } = at;
    const nLanes = T.lanesFor(edge).length;
    const suspect = T.addAmbientVehicle('sedan', STOLEN[(Math.random() * STOLEN.length) | 0], null, {
      at: { edge, dir, lane, s }, suspect: true, chased: true, cruise: 25 + Math.random() * 3, accel: 10, mass: 1.35, speed: 19,
      erratic: true, // lurches from lane to lane, even on a clear road
      trail: [], // the streets it takes, for the squad cars to follow
    });
    if (!suspect) return null;
    const cars = [suspect], cops = [];
    for (let i = 0; i < 2; i++) {
      const cop = T.addAmbientVehicle('police', '#1b1c22', null, {
        at: { edge, dir, lane: i && nLanes > 1 ? (lane + 1) % nLanes : lane, s: s - 15 - 14 * i },
        follow: suspect, chase: suspect, pace: cops[0] ?? null, gapWant: i ? 7 : 9, // station: 9 m off its bumper, the second 7 m behind the first
        cruise: 31, accel: 11, mass: 1.4, chased: true, speed: 19, siren: 'wail', sirenOn: true,
      });
      if (!cop) continue;
      this.lightbar(cop.model, 'police');
      cops.push(cop);
      cars.push(cop);
    }
    suspect.fleeFrom = cops[0] ?? null; // it runs from the squad car on its tail (and steers clear of the player)
    return { type: 'chase', x: suspect.pos.x, z: suspect.pos.z, age: 0, life: LIFE.chase, far: 360, cars, lead: suspect };
  }

  /**
   * A straight run of lane for a chase to start on: `need` m of it, every car's spot out of shot and clear of
   * the traffic. Two times in three it heads towards the player (its far end nearer them than its start).
   */
  pickConvoy(min, max, need) {
    const p = this.player.pos, near = this.nearEdges(), a = {}, end = {};
    if (!near.length) return null;
    for (let k = 0; k < 80; k++) {
      const d = near[(Math.random() * near.length) | 0], e = d.edge;
      const lanes = this.traffic.lanesFor(e), lane = (Math.random() * lanes.length) | 0;
      const path = this.traffic.lanePath(e, d.dir, lane);
      if (path.length < need + 8) continue;
      const s = need + Math.random() * (path.length - need - 8);
      path.sample(s, a);
      const dist = Math.hypot(a.x - p.x, a.z - p.z);
      if (dist < min || dist > max) continue;
      path.sample(path.length, end);
      if (Math.hypot(end.x - p.x, end.z - p.z) > dist && Math.random() < 0.67) continue;
      let ok = true;
      for (const back of [0, 15, 29]) {
        path.sample(s - back, end);
        if (!this.clearOf(end.x, end.z) || this.seen(end.x, end.z)) { ok = false; break; }
      }
      if (ok) return { edge: e, dir: d.dir, lane, s };
    }
    return null;
  }

  /** An ambulance or a fire engine on a run, working its way through the traffic, lights and siren going. */
  spawnRun(kind, type) {
    const node = this.pickNode(MIN_D, MAX_D);
    if (!node) return null;
    const R = RUN[kind];
    const car = this.traffic.addAmbientVehicle(kind, R.color, node.id, {
      cruise: R.cruise, accel: R.accel, mass: R.mass, offsets: R.offsets, r: R.r, siren: R.siren, sirenOn: true,
    });
    if (!car) return null;
    this.lightbar(car.model, kind);
    return { type, x: car.pos.x, z: car.pos.z, age: 0, life: LIFE[type], far: 320, cars: [car], lead: car };
  }

  /** A building alight at street level, with a fire engine at the kerb working it with its deck gun. */
  spawnFire() {
    for (let k = 0; k < 8; k++) {
      const site = this.pickSite();
      if (!site) continue;
      const wall = this.wallBeside(site);
      if (wall) return this.buildFire(site, wall);
    }
    return null;
  }

  /** The building wall just off a street spot: a tall collider a couple of metres past the kerb. */
  wallBeside(site) {
    const nx = -site.dz, nz = site.dx; // left of travel
    for (const side of [1, -1]) {
      for (let off = site.w / 2 + 2.0; off <= site.w / 2 + 8; off += 0.8) {
        const x = site.x + nx * off * side, z = site.z + nz * off * side;
        for (const it of this.city.world.near(x, z, 0.5)) {
          if (it.off || it.tag !== 'tall') continue; // buildings and block walls only, not poles or benches
          if (it.maxX < x - 0.5 || it.minX > x + 0.5 || it.maxZ < z - 0.5 || it.minZ > z + 0.5) continue;
          if (this.city.world.hits(x, z, 0.3)) return { x, z, nx: nx * side, nz: nz * side, side };
        }
      }
    }
    return null;
  }

  buildFire(site, wall) {
    const { x, z, dx, dz, w } = site;
    // three tongues of flame up the front of the wall, the middle one the tallest
    const spots = [];
    for (let i = -1; i <= 1; i++) {
      const sx = wall.x + dx * i * 3.2, sz = wall.z + dz * i * 3.2;
      spots.push({ x: sx, z: sz, y: groundAt(sx, sz) + 0.4, hi: 5.5 + (i === 0 ? 3 : Math.random() * 2) });
    }
    const mid = spots[1];
    // the engine pulls up on the fire's side of the street, ten metres back down the block, facing it
    const side = wall.side;
    const ex = x - dx * 10 - dz * side * (w / 2 - 1.5), ez = z - dz * 10 + dx * side * (w / 2 - 1.5);
    const yaw = Math.atan2(mid.x - ex, mid.z - ez);
    const engine = this.addParked('fire', '#c8202a', ex, ez, yaw);
    this.lightbar(engine.model, 'fire'); // on scene: lights going, siren off
    const tur = engine.model.turret;
    if (tur) tur.rotation.y = Math.atan2(mid.x - ex, mid.z - ez) - yaw; // the deck gun swings onto the fire
    engine.model.root.updateMatrixWorld(true);
    return { type: 'fire', x: mid.x, z: mid.z, age: 0, life: LIFE.fire, cars: [engine], spots, engine };
  }

  // --- vehicles --------------------------------------------------------------------------------------------
  /**
   * A vehicle that stands where it is put but is still part of the traffic: the player hits it like any
   * other car (traffic.impulse), and the cars around it brake and swerve for it (`parked`).
   */
  addParked(kind, color, x, z, yaw, { hazards = false } = {}) {
    const model = buildCarModel(kind, color);
    model.root.position.set(x, groundAt(x, z), z);
    model.root.rotation.order = 'YXZ';
    model.root.rotation.y = yaw;
    this.scene.add(model.root);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const offsets = PARKED_OFFSETS[kind] ?? PARKED_OFFSETS.sedan, r = PARKED_R[kind] ?? 1.12;
    const car = {
      id: `ambient-${kind}`, kind, parked: true, model, half: model.length / 2, offsets,
      mass: PARKED_MASS[kind] ?? 1, elev: 0, caught: false, path: null, speed: 0, yaw,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x, z, dx: fx, dz: fz }, circles: offsets.map((o) => ({ x: x + fx * o, z: z + fz * o, r })),
    };
    if (hazards) this.hazardLights(model);
    this.traffic.cars.push(car);
    return car;
  }

  removeParked(car) {
    const i = this.traffic.cars.indexOf(car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    this.scene.remove(car.model.root);
    car.model.built.geometry.dispose();
  }

  /** Four amber hazard lenses on the corners of a body, all on the one shared blinking material. */
  hazardLights(model) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const m = new THREE.Mesh(this.hazardGeo, this.amber);
        m.position.set(sx * (model.width / 2 - 0.32), 0.88, sz * (model.length / 2 - 0.06));
        model.root.add(m);
      }
    }
  }

  /**
   * A flashing lightbar over a vehicle's own bar, in its real colours: unlit boxes on the shared flashing
   * materials — red / blue across a squad car's, red / white across a CFD ambulance's or engine's (the
   * ambulance's module corner lamps red) — and a glow either side.
   */
  lightbar(model, kind) {
    const B = BARS[kind] ?? BARS.police, [w, h, d] = B.size;
    const other = kind === 'police' ? this.blue : this.white, otherHalo = kind === 'police' ? this.haloBlue : this.haloWhite;
    const lamp = (x, y, z, sx, sy, sz, mat) => {
      const m = new THREE.Mesh(this.barGeo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      model.root.add(m);
    };
    B.xs.forEach((x, i) => lamp(x, B.y, B.z, w, h, d, i % 2 ? other : this.red));
    for (const [y, z] of B.corners ?? []) for (const sx of [-1, 1]) lamp(sx * (model.width / 2 - 0.12), y, z, 0.26, 0.18, 0.26, this.red);
    for (const sx of [-1, 1]) {
      const halo = new THREE.Sprite(sx < 0 ? this.haloRed : otherHalo);
      halo.position.set(sx * 0.5, B.y + 0.15, B.z);
      halo.scale.setScalar(kind === 'police' ? 2.6 : 3.2);
      halo.renderOrder = 3;
      model.root.add(halo);
    }
  }

  /**
   * The sirens in earshot, for the two ambient siren voices (sfx.js): [voice 0, voice 1], each null or
   * { pattern, level 0…1, pan −1…1, pitch } — the nearest two emergency vehicles with their sirens going (the
   * ambient ones, and a mode's own: a street race's squad cars).
   * A car keeps its voice while it's heard (no swapping mid-wail); the pitch is a Doppler bend from how
   * fast it's closing on the player.
   */
  sirenSound(camera, dt) {
    const p = this.player.pos, heard = [];
    const own = this.modes.mission?.sirenCars?.(); // (a street race's squad cars after the player)
    for (const ev of own?.length ? [...this.events, { cars: own }] : this.events) {
      for (const car of ev.cars ?? []) {
        const r = car.model.root;
        if (!car.siren || !car.sirenOn || !r.parent) { car.sirenD = null; continue; }
        const d = Math.hypot(r.position.x - p.x, r.position.z - p.z);
        if (d > SIREN_RANGE) { car.sirenD = null; continue; }
        const closing = car.sirenD != null && dt > 0 ? (car.sirenD - d) / dt : 0;
        car.sirenD = d;
        car.sirenClose = (car.sirenClose ?? 0) + (Math.max(-45, Math.min(45, closing)) - (car.sirenClose ?? 0)) * Math.min(1, dt * 3);
        heard.push({ car, d });
      }
    }
    heard.sort((a, b) => a.d - b.d);
    const top = heard.slice(0, 2).map((h) => h.car);
    // keep each car on the voice it already has; a newcomer takes a free one
    for (let i = 0; i < 2; i++) if (this.voices[i] && !top.includes(this.voices[i])) this.voices[i] = null;
    for (const car of top) if (!this.voices.includes(car)) this.voices[this.voices.indexOf(null)] = car;
    const e = camera.matrixWorld.elements, rx = e[0], rz = e[2], rl = Math.hypot(rx, rz) || 1; // the camera's right, on the ground
    return this.voices.map((car) => {
      if (!car) return null;
      const r = car.model.root.position, dx = r.x - e[12], dz = r.z - e[14], dc = Math.hypot(dx, dz) || 1;
      const k = Math.max(0, 1 - car.sirenD / SIREN_RANGE);
      return {
        pattern: car.siren,
        level: k * k,
        pan: Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / (dc * rl)) * 0.85)),
        pitch: 343 / (343 - car.sirenClose),
      };
    });
  }

  // --- particles -------------------------------------------------------------------------------------------
  updateParticles(dt) {
    for (const ev of this.events) {
      if (ev.type === 'fire') {
        for (const s of ev.spots) {
          for (s.f = (s.f ?? 0) + dt * 24; s.f >= 1; s.f--) this.emitFlame(s);
          for (s.s = (s.s ?? 0) + dt * 3.2; s.s >= 1; s.s--) {
            this.effects.smoke.spawn(
              s.x + (Math.random() - 0.5) * 1.4, s.y + 1.2 + Math.random() * (s.hi - 1.6), s.z + (Math.random() - 0.5) * 1.4,
              (Math.random() - 0.5) * 1.2, 2.2 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2, 1.1 + Math.random() * 0.6
            );
          }
        }
        this.sprayWater(ev, dt);
      } else if (ev.smoke) {
        const c = ev.smoke.model.root, yaw = c.rotation.y;
        for (ev.smokeT = (ev.smokeT ?? 0) + dt * 2.8; ev.smokeT >= 1; ev.smokeT--) {
          const hx = c.position.x + Math.sin(yaw) * 1.5, hz = c.position.z + Math.cos(yaw) * 1.5;
          this.effects.smoke.spawn(hx + (Math.random() - 0.5) * 0.6, c.position.y + 1.1, hz + (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 1.1, (Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 0.4);
        }
      }
    }
    this.drawFlames(dt);
    this.drawWater(dt);
  }

  emitFlame(s) {
    const p = this.fp.find((q) => q.age >= q.life);
    if (!p) return;
    const k = Math.random();
    Object.assign(p, {
      age: 0, life: 0.45 + Math.random() * 0.4, spin: Math.random() * 6,
      x: s.x + (Math.random() - 0.5) * 2.2, z: s.z + (Math.random() - 0.5) * 2.2,
      y: s.y + Math.random() * Math.min(1.6, s.hi * 0.3), vy: 1.8 + Math.random() * 1.8,
      size: 0.6 + k * 0.7,
    });
  }

  drawFlames(dt) {
    let n = 0;
    for (const p of this.fp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      const k = p.age / p.life, grow = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7, sz = p.size * Math.max(0.05, grow);
      _q.setFromAxisAngle(_up, p.spin + p.age * 3);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 1.4, sz));
      this.flames.setMatrixAt(n, _m);
      this.flames.setColorAt(n, FLAME_COLS[Math.min(4, Math.floor(k * 5))]);
      n++;
    }
    this.flames.count = n;
    this.flames.instanceMatrix.needsUpdate = true;
    if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true;
  }

  /** Water on its ballistic arc from the engine's nozzle to the wall, a puff of steam where it lands. */
  sprayWater(ev, dt) {
    const m = ev.engine.model;
    const s = ev.spots[1] ?? ev.spots[0];
    const from = m.turret ? m.turret.localToWorld(_v.copy(m.nozzle)) : _v.copy(m.root.position);
    const T = 0.95, g = 9.8;
    const vx = (s.x - from.x) / T, vy = (s.y + 2.2 - from.y + 0.5 * g * T * T) / T, vz = (s.z - from.z) / T;
    for (ev.waterT = (ev.waterT ?? 0) + dt * 30; ev.waterT >= 1; ev.waterT--) {
      const p = this.wp.find((q) => q.age >= q.life);
      if (!p) break;
      const j = 0.05;
      Object.assign(p, {
        age: 0, life: T, x: from.x, y: from.y, z: from.z,
        vx: vx * (1 + (Math.random() - 0.5) * j), vy: vy * (1 + (Math.random() - 0.5) * j), vz: vz * (1 + (Math.random() - 0.5) * j),
      });
    }
  }

  drawWater(dt) {
    let n = 0;
    for (const p of this.wp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      _d.set(p.vx, p.vy, p.vz);
      const sp = _d.length() || 1;
      _q.setFromUnitVectors(_s.set(0, 0, 1), _d.divideScalar(sp));
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(1, 1, Math.min(1.6, sp * 0.06)));
      this.water.setMatrixAt(n, _m);
      n++;
    }
    this.water.count = n;
    this.water.instanceMatrix.needsUpdate = true;
  }
}
