// ambient.js — ambient emergency and traffic events: a non-mission layer of city life that reuses the
// traffic graph, the vehicle models and the existing particle systems. Around the player, always out of
// sight, it puts:
//   • a two-car crash — an older collision the player comes across, either nose-to-tail or a T-bone (one
//     car into the side of the other): both cars on their hazards, the one that hit smoking (the shared
//     drift-smoke pool);
//   • an AI police chase — a fleeing car (traffic.js suspect AI) hunted by two cruisers whose own lights
//     flash, all on the existing lane graph and weave logic;
//   • a building fire — flames and smoke up a street wall, with a fire engine parked at the kerb working
//     it with its deck gun and a water arc;
//   • an ambulance weaving through the traffic with its lights going.
// Nothing here scores or changes mission state. At most MAX_EVENTS are out at once, and each one packs up
// once the player has driven out of range. Sites keep clear of the mode's objective, a race's gates and
// the closed road-works blocks (a closed edge is never used), and of the boundary freight line.
//
// Playtesting: ?ambient=6 puts one out every six seconds (plain ?ambient= means twelve).
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from './traffic.js';
import { buildCarModel } from './car.js';
import { groundAt } from './terrain.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const TEST_ARG = Number.parseFloat(params.get('ambient') ?? '');
const TEST_GAP = Number.isFinite(TEST_ARG) && TEST_ARG > 0 ? TEST_ARG : params.has('ambient') ? 12 : 0;

const MAX_EVENTS = 2; // out at once
const FIRST_GAP = 12; // s before the first one, so the session starts on its own feet
const MIN_D = 95, MAX_D = 210; // m from the player: a short drive away (and never in shot: `sight`, main.js)
const CLEAR = 250; // m: an event packs up this far away
const CLEAR_BEHIND = 140; // m behind the player, after which it packs up too
const AVOID_TARGET = 55; // m around the mode's objective that stays clear of ambient work
const AVOID_EVENT = 70; // m between two ambient events
const AVOID_CAR = 12; // m: never on top of a car that is already driving there
const LIFE = { crash: 80, chase: 60, fire: 95, ambulance: 70 }; // s before an event moves on by itself

const N_FLAME = 48, N_WATER = 18;
const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _v = new THREE.Vector3(), _c = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

const PARKED_OFFSETS = { sedan: [1.45, 0, -1.45], taxi: [1.45, 0, -1.45], van: [1.6, -0.2, -1.9], fire: [3.0, 1.0, -1.0, -3.0] };
const PARKED_MASS = { sedan: 1, taxi: 1, van: 1.6, fire: 3.2 };
const PARKED_R = { sedan: 1.12, taxi: 1.12, van: 1.2, fire: 1.25 };
// where a kind's roof lightbar sits (local space), for the unlit boxes this module blinks
const BAR_AT = { police: [2.3, -0.25], ambulance: [2.64, 2.2], fire: [2.86, 3.3] };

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
    this.barGeo = new THREE.BoxGeometry(0.6, 0.2, 0.4);
    this.hazardGeo = new THREE.BoxGeometry(0.3, 0.15, 0.1);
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

    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i];
      ev.age += dt;
      if (ev.lead?.pos) { ev.x = ev.lead.pos.x; ev.z = ev.lead.pos.z; } // an event that moves follows its car
      const d = Math.hypot(ev.x - p.x, ev.z - p.z);
      const behind = (ev.x - p.x) * hx + (ev.z - p.z) * hz < 0;
      // a chase or an ambulance drives away on its own, so it gets a longer leash than a wreck or a fire;
      // either way it only packs up out of shot (a long straight road can see it a long way off)
      if ((ev.age > ev.life || d > (ev.far ?? CLEAR) || (d > CLEAR_BEHIND && behind && ev.age > 8)) && !this.seen(ev.x, ev.z)) this.clearEvent(ev);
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
    const pool = ['crash', 'chase', 'fire', 'ambulance'].filter((k) => {
      if (live.has(k)) return false;
      if (k === 'chase' && (id === 'police' || m?.suspect)) return false; // the player's own pursuit, or a dispatch chase
      if (k === 'fire' && (id === 'fire' || m?.fire)) return false; // the player's own shift, or a live fire call
      if (k === 'ambulance' && id === 'medevac') return false; // the player is the ambulance
      return true;
    });
    for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
    for (const k of pool) {
      const ev = k === 'crash' ? this.spawnCrash() : k === 'chase' ? this.spawnChase() : k === 'fire' ? this.spawnFire() : this.spawnAmbulance();
      if (ev) { this.events.push(ev); return ev; }
    }
    return null;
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

  /** A stolen car (the traffic.js fleeing AI) with two cruisers on it, lights going. */
  spawnChase() {
    const node = this.pickNode(110, 260);
    if (!node) return null;
    const suspect = this.traffic.addAmbientVehicle('sedan', '#3a4150', node.id, { suspect: true, cruise: 17, accel: 8 });
    if (!suspect) return null;
    const cars = [suspect];
    for (let i = 0; i < 2; i++) {
      const cop = this.traffic.addAmbientVehicle('police', '#1b1c22', node.id, {
        chase: suspect, cruise: i ? 20.5 : 22.5, accel: 11, mass: 1.4, chased: true, // hard on the throttle, late on the brakes
      });
      if (!cop) continue;
      this.lightbar(cop.model, 'police');
      cars.push(cop);
    }
    return { type: 'chase', x: suspect.pos.x, z: suspect.pos.z, age: 0, life: LIFE.chase, far: 340, cars, lead: suspect };
  }

  /** An ambulance working its way through the traffic, lights and all. */
  spawnAmbulance() {
    const node = this.pickNode(MIN_D, MAX_D);
    if (!node) return null;
    const car = this.traffic.addAmbientVehicle('ambulance', '#f4f4f0', node.id, { cruise: 19, accel: 9, mass: 2 });
    if (!car) return null;
    this.lightbar(car.model, 'ambulance');
    return { type: 'ambulance', x: car.pos.x, z: car.pos.z, age: 0, life: LIFE.ambulance, far: 320, cars: [car], lead: car };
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

  /** An unlit red / blue lightbar sitting on a vehicle's own bar, on the shared flashing materials. */
  lightbar(model, kind) {
    const [y, z] = BAR_AT[kind] ?? BAR_AT.police;
    const warm = kind !== 'police';
    for (const [sx, mat] of [[-1, this.red], [1, kind === 'police' ? this.blue : this.white]]) {
      const m = new THREE.Mesh(this.barGeo, mat);
      m.position.set(sx * 0.45, y, z + (warm ? 0.02 : 0));
      model.root.add(m);
    }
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
