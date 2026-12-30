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
//   • a building fire — flames and smoke up a street wall, with a fire engine parked in the kerb lane
//     working it with its deck gun and a water arc (lights going, no siren: it's on scene);
//   • a fire engine on a run — speeding through the traffic, lights and siren going (its own kind of event,
//     apart from the fire scene);
//   • an ambulance on a run, the same way;
//   • a traffic stop — a squad car pulled in behind a car at the kerb, lights going, the officer at the
//     passenger window;
//   • a medical call — an ambulance at the kerb with its lights going and its back doors open, two EMTs at
//     a stretcher behind it and a couple of passers-by watching from the sidewalk;
//   • a breakdown — a car at the kerb on its hazards with the hood up and steam coming off the engine, and
//     the driver on the sidewalk (no warning triangle: nobody puts one out in Chicago);
//   • a sanitation stop — a city garbage truck standing at the kerb of a smaller street (three lanes at most in
//     all, never beside curb parking), amber strobes going and a loader on the back step, with a dumpster on the sidewalk
//     beside its hopper, only where the walk is wide and clear enough to hold one. The truck is solid and never
//     moves; the dumpster can be hit — it slides or goes over, and its trash bags burst out across the walk and
//     the street (dumpster.js).
//   • a moving-truck stop — a white-and-orange U-Haul style box truck tucked into a pre-mapped alley spot,
//     flush against one building wall, hazards blinking, rear roll-up door open, loading ramp down and boxes
//     stacked halfway inside; two movers hold a shared box behind the ramp, and a pile of loose cardboard
//     boxes and crates fills the car-width gap beside it (moving-truck.js + moving-truck-spots.js). It is a
//     static scene cluster, not a moving AI vehicle: no map-load scanning, and the whole cluster is disposed
//     the moment the player is more than clearDist (100 m by default) away.
//   • a crane-style recovery — a heavy crane truck at the kerb on a 2+ lane street, outriggers deployed,
//     amber strobes flashing, hoisting a broken-down sedan beside it as the player approaches; civilian
//     traffic merges into the open lane(s), and ramming the truck above 15 mph snaps the cable and drops
//     the car smoking onto the road as a live obstacle. A static cluster that clears past clearDist (100 m).
// The runs set out from a junction a little way off and take the quickest way to the junction nearest the
// player, then on to one past them, so they come by rather than drive away. Anything that stands at the kerb is placed from the
// street's centreline into the kerb lane, parallel to the kerb, and only where its whole footprint is on the
// carriageway and clear of every collider (buildings, the 'L' columns, barriers), so nothing stands in a wall.
// The traffic eases out round anything standing at the kerb when the way beside it is clear (traffic.kerbPass).
// Every emergency vehicle runs its own flashing lightbar (with a glow after dark) — red / blue on a CPD squad
// car, red / white on a CFD ambulance or engine, as the real ones are — and the ones on the move run their
// siren — the same voices as the player's own (police wail, ambulance yelp, the engine's growl), placed in
// the world: louder as they come near, panned, bent by Doppler (sirenSound → sfx.js); the traffic ahead of
// them pulls over. A siren is only heard when its vehicle is really there for the player: in shot, close by,
// or down an open street with nothing between; one hidden behind the blocks a few streets off stays quiet.
// Nothing here scores or changes mission state. At most MAX_EVENTS are out at once, and each one packs up
// once the player has driven out of range — and only when none of it is in shot (sight.js), so nothing
// vanishes on screen. Sites keep clear of the mode's objective, a race's gates and the closed road-works
// blocks (a closed edge is never used), and of the boundary freight line. Each event is also a small marker
// on the radar (markers()), and goes into the event log (event-log.js; ?events lists them on screen).
//
// Playtesting: ?ambient=6 puts one out every six seconds (plain ?ambient= means twelve); add
// &ambientType=chase (crash / fire / ambulance / engine / stop / medical / breakdown / garbage / movingtruck / recovery) for only that kind.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from './traffic.js';
import { buildCarModel, PartBuilder } from './car.js';
import { hoodOf } from './car-hq.js';
import { groundAt } from './terrain.js';
import { lampLevels, vehicleMaterial, tagTier1 } from './materials.js';
import { Polyline } from './path.js';
import { SLAB_H } from './mapData.js';
import { person, walkingPerson, pickSkin, OUTFITS, HAIR, torsoBand } from './easter-eggs.js';
import { logEvent } from './event-log.js';
import { BIN, DumpsterStop, TrashPile } from './dumpster.js';
import { MOVING_TRUCK_TUNING, TRUCK_COLLIDER_OFFSETS, TRUCK_COLLIDER_R, MovingTruckStop } from './moving-truck.js';
import { CRANE_RECOVERY_TUNING, CraneRecoveryStop, recoveryLayout, TRUCK_HALF_L, CAR_HALF_W, CAR_Z, OUTRIGGER_X, OUTRIGGER_Z } from './crane-recovery.js';
import { distToL } from './mapData.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const TEST_ARG = Number.parseFloat(params.get('ambient') ?? '');
const TEST_GAP = Number.isFinite(TEST_ARG) && TEST_ARG > 0 ? TEST_ARG : params.has('ambient') ? 12 : 0;
const TEST_ONLY = params.get('ambientType'); // ?ambientType=chase (crash / fire / ambulance / engine / stop / medical / breakdown / garbage / movingtruck / recovery)

const MAX_EVENTS = 3; // out at once
const FIRST_GAP = 6; // s before the first one, so the session starts on its own feet
const GAP = [9, 22]; // s between one event coming out and the next
const MIN_D = 95, MAX_D = 210; // m from the player: a short drive away (and never in shot: `sight`, main.js)
const CLEAR = 250; // m: an event packs up this far away
const CLEAR_BEHIND = 140; // m behind the player, after which it packs up too
const AVOID_TARGET = 55; // m around the mode's objective that stays clear of ambient work
const AVOID_EVENT = 70; // m between two ambient events
const AVOID_CAR = 12; // m: never on top of a car that is already driving there
const LIFE = { crash: 80, chase: 60, fire: 95, ambulance: 70, engine: 70, stop: 85, medical: 85, breakdown: 90, garbage: 100, movingtruck: 100, recovery: 100 }; // s before an event moves on by itself (movingtruck and recovery use their distance lifecycle instead)
// how often each kind comes up, relative to the others: the runs most of all, so ambulances and fire
// engines are regulars on the streets; the kind that came out last is damped so the next one differs
const WEIGHT = { crash: 1, chase: 1, fire: 1, ambulance: 1.7, engine: 1.4, stop: 1.1, medical: 1.2, breakdown: 0.9, garbage: 1.1, movingtruck: 1.0, recovery: 1.0 };
const RUN_PAST = 160; // m: a run heads by the player, then for a point this far past them
const SIREN_RANGE = 260; // m: a siren further off than this isn't heard
const HEAR_NEAR = 70; // m: this close a siren is heard wherever it is (round the corner, behind the camera)
const HEAR_OPEN = 170; // m: off screen but with nothing between, it's heard out to here
const HEAR_MUFFLED = 120; // m: behind the blocks, a faint wail out to here; past it, nothing
const STOLEN = ['#c8433a', '#f2f0ea', '#2f9a4a', '#f07a2a', '#e8c34a', '#3a74ff']; // stand out in traffic
const CIVIL = [['sedan', '#c8433a'], ['sedan', '#3a74ff'], ['taxi', '#ffcc12'], ['sedan', '#3f9a55'], ['van', '#e8e4dc'], ['sedan', '#8892a6'], ['sedan', '#f2f0ea'], ['suv', '#1fae9c'], ['pickup', '#c8323c']];

const N_FLAME = 48, N_WATER = 18;
const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _v = new THREE.Vector3(), _c = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

// each kind's footprint [length, width] (car.js), for placing it before it's built
const DIMS = { sedan: [4.8, 2.3], taxi: [4.8, 2.3], police: [4.8, 2.3], van: [5.6, 2.4], suv: [5.0, 2.35], pickup: [5.5, 2.35], ambulance: [6.4, 2.45], fire: [8.4, 2.5], garbage: [9.6, 2.5] };
const PARKED_OFFSETS = { sedan: [1.45, 0, -1.45], taxi: [1.45, 0, -1.45], police: [1.45, 0, -1.45], van: [1.6, -0.2, -1.9], suv: [1.55, 0, -1.55], pickup: [1.65, -0.1, -1.75], ambulance: [2.0, 0.65, -0.65, -2.0], fire: [3.0, 1.0, -1.0, -3.0], garbage: [3.6, 1.2, -1.2, -3.6] };
const PARKED_MASS = { sedan: 1, taxi: 1, police: 1.4, van: 1.6, suv: 1.5, pickup: 1.6, ambulance: 2, fire: 3.2, garbage: 1e4 }; // (the garbage truck: solid, it never moves)
const PARKED_R = { sedan: 1.12, taxi: 1.12, police: 1.12, van: 1.2, suv: 1.16, pickup: 1.18, ambulance: 1.2, fire: 1.25, garbage: 1.3 };
// the garbage truck: its paint, its amber strobes (local [x, y, z, sx, sy, sz], matching car.js) that the stop
// flashes, where it may stand, and where its dumpster goes
const GARBAGE = {
  color: '#a6dcf5', // Streets & Sanitation sky blue
  beacons: [[-1.0, 3.2, -4.18, 0.24, 0.2, 0.24], [1.0, 3.2, -4.18, 0.24, 0.2, 0.24]], // the strobes on the tailgate
  lanes: 3, // the most lanes (both ways together) a street it stops on may have
  bayGap: 3, // m clear of curb parking (on its side) beyond either end of it
  pass: 2.9, // m of street left beside it, so a car can still get by
  binAlong: -2.5, // m from its middle to the dumpster's, along it (beside the hopper)
  walk: 1.2, // m of sidewalk left clear behind the dumpster
};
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
  ambulance: { color: '#f4f4f0', offsets: [2.0, 0.65, -0.65, -2.0], r: 1.2, cruise: 22, accel: 10, mass: 2, siren: 'yelp' },
  fire: { color: '#c8202a', offsets: [3.0, 1.0, -1.0, -3.0], r: 1.25, cruise: 21, accel: 8, mass: 3.2, siren: 'mech' },
};

/** A figure built from a PartBuilder, on the shared vehicle toon. */
function figure(pb) {
  const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  m.castShadow = true;
  return m;
}

/** Every geometry under a walking figure, so its event can dispose them when it clears. */
function geosOf(obj) {
  const out = [];
  obj.traverse((o) => { if (o.geometry) out.push(o.geometry); });
  return out;
}

export class AmbientEvents {
  constructor({ scene, map, city, traffic, player, effects, modes, pedestrians = null }) {
    Object.assign(this, { scene, map, city, traffic, player, effects, modes, pedestrians });
    this.clock = 0;
    this.events = [];
    this.truckTuning = MOVING_TRUCK_TUNING; // live tuning for the moving-truck RTE (also on __chicago.ambient)
    this.recoveryTuning = CRANE_RECOVERY_TUNING; // live tuning for the crane-recovery RTE
    this.audio = null; // set by main.js (the cable snap and the car-drop metallic impact)
    this.truckSpots = null; // pre-mapped valid alley spots, loaded on demand (moving-truck-spots.js is its own chunk)
    this._truckSpotsLoading = null;
    this._truckSpotsRetryAt = 0;
    this.cool = TEST_GAP ? 2 : FIRST_GAP;
    this.lastType = null;
    // the vehicles these events bring out, built once now, behind the splash, so the first of each to turn up isn't a long
    // frame on a phone (~20–30 ms each on a fast laptop): the squad car's kits (the traffic never builds one) and the fire
    // engine's, the ambulance's and the garbage truck's bodies and wheels (car.js keeps those to copy)
    for (const [kind, color] of [['police', '#1b1c22'], ['fire', '#c8202a'], ['ambulance', '#f4f4f0'], ['garbage', GARBAGE.color]]) buildCarModel(kind, color);
    this.centres = new Map(); // a street's centreline in a direction of travel (kerb placement)
    // shared blinking lens materials: every ambient siren and hazard light flashes together, so the
    // whole layer costs two materials and two geometries, not one per car
    this.red = new THREE.MeshBasicMaterial({ color: '#ff2f38', transparent: true, opacity: 1 });
    this.blue = new THREE.MeshBasicMaterial({ color: '#3a7dff', transparent: true, opacity: 1 });
    this.white = new THREE.MeshBasicMaterial({ color: '#fff6e2', transparent: true, opacity: 1 });
    this.amber = new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 1 });
    this.dark = new THREE.MeshBasicMaterial({ color: '#14161e' }); // a roadblock's lens plate: opaque, so a flash reads on and off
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
      // the ambient fire's flames and water are active props: Tier 1, the same ink as in Filter 2
      const mesh = new THREE.InstancedMesh(geo, tagTier1(new THREE.MeshBasicMaterial({ color: '#ffffff' })), n);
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
      // a run takes its legs in turn (by the player, then out past them), then drives on wherever the streets go
      if (ev.legs && ev.lead && !ev.lead.dest && ev.legs.length) ev.lead.dest = ev.legs.shift();
      const d = Math.hypot(ev.x - p.x, ev.z - p.z);
      ev.dMin = Math.min(ev.dMin ?? d, d);
      // static cluster (the moving truck / crane recovery): packs up immediately past clearDist, no sight check or life timer
      if (ev.clearDist != null) {
        if (d > (ev.clearTuning ? ev.clearTuning.clearDist : ev.clearDist)) this.clearEvent(ev);
        continue;
      }
      // behind the player: a wreck or a fire is left behind for good, but a chase or a run that set out from
      // back there is still on its way — it only counts once it's heading off again (25 m past its closest)
      const behind = (ev.x - p.x) * hx + (ev.z - p.z) * hz < 0 && (!ev.lead || d > ev.dMin + 25);
      // a chase or a run drives away on its own, so it gets a longer leash than a wreck or a fire; either way
      // it only packs up once none of it is in shot (a long straight road can see a long way off)
      if ((ev.age > ev.life || d > (ev.far ?? CLEAR) || (d > CLEAR_BEHIND && behind && ev.age > 8)) && !this.eventSeen(ev)) this.clearEvent(ev);
    }
    this.updateParticles(dt);
    for (const ev of this.events) ev.bin?.update(dt, this.player); // a dumpster knocked about, its trash flying
    for (const ev of this.events) ev.cluster?.update(dt, this.player); // the moving truck's loose box pile

    if (this.events.length >= MAX_EVENTS) return;
    if ((this.cool -= dt) > 0) return;
    if (this.spawnNext()) {
      this.cool = TEST_GAP || GAP[0] + Math.random() * (GAP[1] - GAP[0]);
    } else {
      // nothing suitable right now: a test run retries quickly so a fast car does not skip a short valid stretch
      this.cool = TEST_ONLY ? Math.min(0.2, TEST_GAP || 0.2) : TEST_GAP ? Math.min(0.5, TEST_GAP) : 2;
    }
  }

  /** Pick a type that is not already out and does not clash with a live mission leg, then spawn it. */
  spawnNext() {
    const m = this.modes.mission;
    const live = new Set(this.events.map((e) => e.type));
    const id = this.modes.id;
    const kinds = Object.keys(WEIGHT).filter((k) => {
      if (live.has(k) || (TEST_ONLY && k !== TEST_ONLY)) return false;
      if (k === 'chase' && (id === 'police' || m?.suspect)) return false; // the player's own pursuit, or a dispatch chase
      if (k === 'fire' && (id === 'fire' || m?.fire)) return false; // the player's own shift, or a live fire call
      if ((k === 'ambulance' || k === 'medical') && id === 'medevac') return false; // the player is the ambulance
      if (k === 'engine' && id === 'fire') return false; // … or the fire engine
      return true;
    });
    // a weighted shuffle (each kind's key is u^(1/w)): the heavier kinds tend to come first
    const order = kinds
      .map((k) => ({ k, key: Math.random() ** (1 / (WEIGHT[k] * (k === this.lastType ? 0.35 : 1))) }))
      .sort((a, b) => b.key - a.key)
      .map((o) => o.k);
    for (const k of order) {
      const ev = this.spawnKind(k);
      if (!ev) continue;
      ev.street ??= ev.edge?.name ?? null;
      this.events.push(ev);
      this.lastType = k;
      logEvent('spawn', k, { street: ev.street, dist: Math.hypot(ev.x - this.player.pos.x, ev.z - this.player.pos.z), x: Math.round(ev.x), z: Math.round(ev.z) });
      return ev;
    }
    return null;
  }

  spawnKind(k) {
    switch (k) {
      case 'crash': return this.spawnCrash();
      case 'chase': return this.spawnChase();
      case 'fire': return this.spawnFire();
      case 'ambulance': return this.spawnRun('ambulance', 'ambulance');
      case 'engine': return this.spawnRun('fire', 'engine');
      case 'stop': return this.spawnStop();
      case 'medical': return this.spawnMedical();
      case 'breakdown': return this.spawnBreakdown();
      case 'garbage': return this.spawnGarbage();
      case 'movingtruck': return this.spawnMovingTruck();
      case 'recovery': return this.spawnCraneRecovery();
      default: return null;
    }
  }

  /** Could the camera see any part of an event: any of its cars, a fire's flames and smoke, its props? */
  eventSeen(ev) {
    if (!this.sight) return false;
    for (const s of ev.spots ?? []) if (this.seen(s.x, s.z)) return true;
    for (const s of ev.marks ?? []) if (this.sight.sees(s.x, s.z, { h: 2.5, r: 2.5 })) return true;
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
    for (const obj of ev.props ?? []) { this.pedestrians?.release(obj); obj.parent?.remove(obj); }
    for (const g of ev.geos ?? []) g.dispose();
    ev.bin?.dispose();
    ev.cluster?.dispose();
    logEvent('clear', ev.type, { street: ev.street, age: Math.round(ev.age) });
  }

  /** Where each event is, for the radar and the ?events panel: { kind, x, z, street, age }. */
  markers() {
    return this.events.map((ev) => ({ kind: ev.type, x: ev.x, z: ev.z, street: ev.street, age: ev.age }));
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
      if (!e || e.closed || this.traffic.dirClosed?.(e, d.dir) || d.trap || e.minor || e.len < 26) continue; // never a closed block (road works, parade, dining)
      if (this.traffic.decks?.byEdge?.get(e)) continue; // street level only
      if ((e.lvl ?? 0) !== 0) continue; // (not Lower Wacker)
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
   * lane at street level. `test` may reject a site.
   */
  pickSite(min = MIN_D, max = MAX_D, test = null) {
    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    const near = this.nearEdges();
    if (!near.length) return null;
    for (let k = 0; k < 80; k++) {
      const d = near[(Math.random() * near.length) | 0];
      const e = d.edge;
      if (e.br || e.openBridge) continue; // not out on a bridge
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
      // `off`: the lane's offset right of the centreline (so any spot near it can be measured across the street)
      const site = { x: a.x, z: a.z, dx: a.dx, dz: a.dz, w: e.w, edge: e, dist, off: lanes[lane] };
      if (test && !test(site)) continue;
      return site;
    }
    return null;
  }

  /** A street's centreline in the direction of travel `dir` (cached). */
  centre(e, dir) {
    const key = `${e.id}|${dir}`;
    let pl = this.centres.get(key);
    if (!pl) {
      pl = new Polyline((dir > 0 ? e.pts : e.pts.slice().reverse()).flat());
      this.centres.set(key, pl);
    }
    return pl;
  }

  /**
   * A spot for a vehicle of `kind` standing at the kerb MIN–MAX m from the player: in the kerb lane of
   * either side, parallel to the kerb (facing the way that side's traffic runs), its kerb-side flank 0.4 m
   * off the kerb — worked out from the street's centreline, so it is in the kerb lane whichever lane the
   * draw fell on. `front` / `back` m more of the street ahead of / behind it must be clear too (what stands
   * with it: the stopped car, the stretcher). Its whole footprint stays on the
   * carriageway, inside the block (clear of the junctions), out of every collider and away from the traffic;
   * `edgeOk` may rule streets out. Returns { x, z, fx, fz (facing), rx, rz (out to its kerb), cx, cz (the
   * centreline beside it), lat (centreline to its axis), walk (centreline to the sidewalk's edge, behind any
   * parking bay), edge, w, sd (its kerb's side of the edge, in the edge's own point order: map.curbAt's) }.
   */
  pickKerb(kind, { front = 0, back = 0, min = MIN_D, max = MAX_D, test = null, edgeOk = null } = {}) {
    const [len, wid] = DIMS[kind] ?? DIMS.sedan;
    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    const near = edgeOk ? this.nearEdges().filter((d) => edgeOk(d.edge)) : this.nearEdges(), a = {};
    if (!near.length) return null;
    for (let k = 0; k < 90; k++) {
      const d = near[(Math.random() * near.length) | 0], e = d.edge;
      if (e.br || e.openBridge || e.w < 6) continue; // not on a bridge, not a lane-wide alley
      const pl = this.centre(e, d.dir);
      const A = this.map.nodes[d.dir > 0 ? e.a : e.b], B = this.map.nodes[d.dir > 0 ? e.b : e.a];
      const s0 = (A?.clear ?? 8) + 4, s1 = pl.length - (B?.clear ?? 8) - 4; // the block between its junctions
      const reach = len / 2 + Math.max(front, back);
      if (s1 - s0 < 2 * reach + 1) continue;
      pl.sample(s0 + reach + Math.random() * (s1 - s0 - 2 * reach), a);
      const side = Math.random() < 0.5 ? 1 : -1; // +1: the kerb right of this way of travel
      const lat = e.w / 2 - wid / 2 - 0.4; // centreline to the vehicle's axis
      if (e.one ? lat < 0 : lat < wid / 2 + 0.6) continue; // a two-way street must keep a lane open beside it
      const rx = -a.dz * side, rz = a.dx * side; // out to that kerb
      // a real kerb with a sidewalk behind it (not the painted middle of a divided avenue), behind any parking bay
      const walk = (this.map.curbAt?.(e, side * d.dir, a.x, a.z) ?? e.w / 2) + 1.4;
      if ((this.city.surface?.heightAt?.(a.x + rx * walk, a.z + rz * walk) ?? SLAB_H) < SLAB_H - 0.05) continue;
      const fwd = side > 0 || e.one ? 1 : -1; // facing the way that side's traffic runs
      const fx = a.dx * fwd, fz = a.dz * fwd;
      const x = a.x + rx * lat, z = a.z + rz * lat;
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist < min || dist > max) continue;
      if ((x - p.x) * hx + (z - p.z) * hz < -24) continue;
      if (this.seen(x, z)) continue;
      const fa = len / 2 + front, ba = len / 2 + back;
      if (!this.clearOf(x, z) || !this.clearOf(x + fx * fa, z + fz * fa) || !this.clearOf(x - fx * ba, z - fz * ba)) continue;
      if (!this.bodyClear(x, z, fx, fz, fa, ba, wid)) continue;
      const spot = { x, z, fx, fz, rx, rz, cx: a.x, cz: a.z, lat, walk: walk - 1.4, edge: e, w: e.w, sd: side * d.dir, dist, kind };
      if (test && !test(spot)) continue;
      return spot;
    }
    return null;
  }

  /** Is a strip `wid` wide from `ahead` m in front of (x, z) to `behind` m behind it clear of every collider? */
  bodyClear(x, z, fx, fz, ahead, behind, wid) {
    const r = wid / 2 + 0.05;
    for (let t = -behind; t <= ahead + 0.01; t += 1.2) if (this.city.world.hits(x + fx * t, z + fz * t, r)) return false;
    return !this.city.world.hits(x + fx * ahead, z + fz * ahead, r);
  }

  /**
   * Does a car of `kind` at (px, pz) facing `yaw` sit on the carriageway of `site`'s street (every corner
   * inside the kerbs, measured across from the centreline) and clear of every collider?
   */
  onRoad(site, px, pz, yaw, kind) {
    const [len, wid] = DIMS[kind] ?? DIMS.sedan;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), cx = -fz, cz = fx; // its own axis and its own right
    const rx = -site.dz, rz = site.dx, lim = site.w / 2 - 0.15;
    for (let t = -len / 2; t <= len / 2 + 0.01; t += len / 4) {
      const qx = px + fx * t, qz = pz + fz * t;
      for (const sd of [-1, 1]) {
        const ex = qx + cx * sd * (wid / 2), ez = qz + cz * sd * (wid / 2);
        if (Math.abs(site.off + (ex - site.x) * rx + (ez - site.z) * rz) > lim) return false;
      }
      if (this.city.world.hits(qx, qz, wid / 2)) return false;
    }
    return true;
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
  clearOf(x, z, ignoreMoving = false) {
    if (this.map.freight?.wallDist?.(x, z) < BOUNDARY_CLEAR) return false;
    const t = this.modes.target;
    if (t && Math.hypot(t.x - x, t.z - z) < AVOID_TARGET) return false;
    for (const zone of this.modes.keepClear ?? []) if (Math.hypot(zone.x - x, zone.z - z) < zone.r + 15) return false;
    for (const ev of this.events) if (Math.hypot(ev.x - x, ev.z - z) < AVOID_EVENT) return false;
    for (const c of this.traffic.cars) {
      if ((!ignoreMoving || c.parked) && (c.path || c.parked) && Math.hypot(c.pos.x - x, c.pos.z - z) < AVOID_CAR) return false;
    }
    return true;
  }

  /** Where a figure stands at (x, z): on the sidewalk slab where there is one, else on the road. */
  standY(x, z) {
    return groundAt(x, z) + (this.city.surface?.heightAt?.(x, z) ?? 0);
  }

  // --- the events ------------------------------------------------------------------------------------------
  /**
   * Two cars that hit each other a minute ago, hazards on and the one that hit smoking: now and then a
   * rear-end shunt, now and then a T-bone with one car driven into the side of the other. Both cars must
   * sit on the carriageway: a T-bone comes in from the side with room for the striker, and otherwise the
   * site makes do with a shunt or is passed over.
   */
  spawnCrash() {
    for (let k = 0; k < 6; k++) {
      const site = this.pickSite();
      if (!site) continue;
      const ev = this.buildCrash(site);
      if (ev) return ev;
    }
    return null;
  }

  buildCrash(site) {
    const { x, z, dx, dz } = site;
    const rx = -dz, rz = dx; // right of travel (lane offsets are +right)
    const yaw = Math.atan2(dx, dz);
    const a = CIVIL[(Math.random() * 5) | 0];
    let b = CIVIL[(Math.random() * 5) | 0];
    if (b[0] === a[0] && b[1] === a[1]) b = CIVIL[5];
    const plans = [];
    if (Math.random() < 0.45) { const s = Math.random() < 0.5 ? 1 : -1; plans.push(s, -s); } // T-bone, from either flank
    plans.push(0); // rear-end
    for (const side of plans) {
      let hit, striker;
      if (side) {
        // T-bone: one car driven into the side of the other, its nose buried in the flank
        const sx = rx * side, sz = rz * side;
        const off = DIMS[a[0]][1] / 2 + DIMS[b[0]][0] / 2 - 0.8; // nose into the door
        hit = [a, x, z, yaw];
        striker = [b, x + sx * off, z + sz * off, Math.atan2(-sx, -sz) + (Math.random() - 0.5) * 0.3]; // swung in at an angle
      } else {
        // rear-end: the second car shunted the first, both slewed across the lane
        hit = [a, x + dx * 1.5 + rx * 0.5, z + dz * 1.5 + rz * 0.5, yaw + 0.42];
        striker = [b, x - dx * 2.6 - rx * 0.4, z - dz * 2.6 - rz * 0.4, yaw - 0.3];
      }
      if (![hit, striker].every(([k, px, pz, y]) => this.onRoad(site, px, pz, y, k[0]))) continue;
      const one = this.addParked(hit[0][0], hit[0][1], hit[1], hit[2], hit[3], { hazards: true });
      const two = this.addParked(striker[0][0], striker[0][1], striker[1], striker[2], striker[3], { hazards: true });
      return { type: 'crash', x, z, age: 0, life: LIFE.crash, cars: [one, two], smoke: two, edge: site.edge };
    }
    return null;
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
    return { type: 'chase', x: suspect.pos.x, z: suspect.pos.z, age: 0, life: LIFE.chase, far: 360, cars, lead: suspect, edge };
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

  /**
   * An ambulance or a fire engine on a run, speeding through the traffic with its lights and siren going.
   * It sets out from a junction out of shot and takes the quickest way (traffic.chooseNext's `dest`) first
   * to the junction nearest the player, then to one RUN_PAST m beyond them — so it comes right through
   * their part of town — and after that drives on wherever the streets take it.
   */
  spawnRun(kind, type) {
    const node = this.pickNode(MIN_D + 15, MAX_D + 40);
    if (!node) return null;
    const R = RUN[kind], T = this.traffic, p = this.player.pos;
    const ux = p.x - node.x, uz = p.z - node.z, ul = Math.hypot(ux, uz) || 1;
    const by = this.nodeNear(p.x, p.z), past = this.nodeNear(p.x + (ux / ul) * RUN_PAST, p.z + (uz / ul) * RUN_PAST);
    if (!by || by === node.id) return null;
    const legs = [{ node: by, dist: this.distancesTo(by) }];
    if (past != null && past !== by) legs.push({ node: past, dist: this.distancesTo(past) });
    const g = legs[0].dist, score = (d) => d.edge.len + (g[d.to] ?? Infinity);
    const opts = (T.out[node.id] ?? []).filter((d) => !d.edge.closed && !T.dirClosed?.(d.edge, d.dir) && d.edge.len > 20 && Number.isFinite(score(d)));
    if (!opts.length) return null;
    const first = opts.reduce((b, d) => (score(d) < score(b) ? d : b));
    const lanes = T.lanesFor(first.edge);
    const dest = legs.shift();
    const car = T.addAmbientVehicle(kind, R.color, null, {
      at: { edge: first.edge, dir: first.dir, lane: (Math.random() * lanes.length) | 0, s: 3 + Math.random() * 7 },
      cruise: R.cruise, accel: R.accel, mass: R.mass, offsets: R.offsets, r: R.r, siren: R.siren, sirenOn: true, dest, speed: R.cruise * 0.7,
    });
    if (!car) return null;
    this.lightbar(car.model, kind);
    return { type, x: car.pos.x, z: car.pos.z, age: 0, life: LIFE[type], far: 320, cars: [car], lead: car, legs, edge: first.edge };
  }

  /**
   * A river bridge has started or finished lifting (bridge-lift.js): every run still out works its quickest way
   * again, round a bridge that's up or back over one that's down.
   */
  reroute() {
    for (const ev of this.events) {
      for (const car of ev.cars ?? []) if (car.dest) car.dest = { ...car.dest, dist: this.distancesTo(car.dest.node) };
      for (const leg of ev.legs ?? []) leg.dist = this.distancesTo(leg.node);
    }
  }

  /** The junction nearest (x, z) that traffic can drive on from (no dead ends, no closed blocks), or null. */
  nodeNear(x, z) {
    let best = null, bd = Infinity;
    for (const n of this.map.nodes) {
      const dd = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (dd >= bd) continue;
      if (!(this.traffic.out[n.id] ?? []).some((d) => !d.trap && !d.edge.closed && !this.traffic.dirClosed?.(d.edge, d.dir))) continue;
      bd = dd;
      best = n.id;
    }
    return best;
  }

  /**
   * Road distance from every junction to junction `goal`, along the streets the way traffic may drive them
   * (one-ways one way, closed blocks shut): Dijkstra grown back from the goal. Unreachable junctions are left
   * undefined.
   */
  distancesTo(goal) {
    const T = this.traffic;
    if (!this.rev) { // each junction's way in: the street and the junction it comes from
      this.rev = this.map.nodes.map(() => []);
      for (const d of T.directed) this.rev[d.to].push({ from: d.dir > 0 ? d.edge.a : d.edge.b, d });
    }
    const dist = [], heap = [[0, goal]];
    dist[goal] = 0;
    const push = (item) => {
      heap.push(item);
      for (let i = heap.length - 1; i > 0;) {
        const j = (i - 1) >> 1;
        if (heap[j][0] <= heap[i][0]) break;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[i], heap[m]] = [heap[m], heap[i]];
          i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [dn, n] = pop();
      if (dn > dist[n]) continue;
      for (const { from, d } of this.rev[n]) {
        if (d.edge.closed || d.edge.lifting || T.dirClosed?.(d.edge, d.dir)) continue; // (no way into a closed stretch or over a lifting bridge)
        const nd = dn + d.edge.len;
        if (nd < (dist[from] ?? Infinity)) { dist[from] = nd; push([nd, from]); }
      }
    }
    return dist;
  }

  /**
   * A building alight at street level, with a fire engine in the kerb lane on its side of the street, nose
   * toward the fire and its deck gun swung onto it. The engine is placed first (a clear kerb-lane spot), then
   * the fire is the building wall just ahead of it, out past that kerb.
   */
  spawnFire() {
    const spot = this.pickKerb('fire', { test: (s) => !!(s.wall = this.wallAhead(s, 7)) });
    return spot ? this.buildFire(spot, spot.wall) : null;
  }

  /** The building wall `ahead` m along from a kerb spot, out past its kerb: a tall collider a few metres in. */
  wallAhead(spot, ahead) {
    const cx = spot.cx + spot.fx * ahead, cz = spot.cz + spot.fz * ahead;
    for (let off = spot.w / 2 + 1.0; off <= spot.w / 2 + 9; off += 0.8) {
      const x = cx + spot.rx * off, z = cz + spot.rz * off;
      for (const it of this.city.world.near(x, z, 0.5)) {
        if (it.off || it.tag !== 'tall') continue; // buildings and block walls only, not poles or benches
        if (it.maxX < x - 0.5 || it.minX > x + 0.5 || it.maxZ < z - 0.5 || it.minZ > z + 0.5) continue;
        if (this.city.world.hits(x, z, 0.3)) return this.seen(x, z) ? null : { x, z };
      }
    }
    return null;
  }

  buildFire(spot, wall) {
    const { fx, fz } = spot;
    // three tongues of flame up the front of the wall, the middle one the tallest
    const spots = [];
    for (let i = -1; i <= 1; i++) {
      const sx = wall.x + fx * i * 3.2, sz = wall.z + fz * i * 3.2;
      spots.push({ x: sx, z: sz, y: groundAt(sx, sz) + 0.4, hi: 5.5 + (i === 0 ? 3 : Math.random() * 2) });
    }
    const mid = spots[1];
    const yaw = Math.atan2(fx, fz);
    const engine = this.addParked('fire', '#c8202a', spot.x, spot.z, yaw, { kerb: true });
    this.lightbar(engine.model, 'fire'); // on scene: lights going, siren off
    const tur = engine.model.turret;
    if (tur) { // the deck gun swings onto the fire
      const tx = spot.x + fx * tur.position.z, tz = spot.z + fz * tur.position.z;
      tur.rotation.y = Math.atan2(mid.x - tx, mid.z - tz) - yaw;
    }
    engine.model.root.updateMatrixWorld(true);
    return { type: 'fire', x: mid.x, z: mid.z, age: 0, life: LIFE.fire, cars: [engine], spots, engine, edge: spot.edge };
  }

  /**
   * A traffic stop: a car pulled in at the kerb with a squad car 1.6 m behind it, its nose turned a touch out
   * from the kerb and its lights going (no siren), and the officer up at the stopped car's passenger window
   * (at the driver's, on the street side, where the sidewalk there is taken).
   */
  spawnStop() {
    const civ = CIVIL[(Math.random() * CIVIL.length) | 0];
    const gap = 1.6, ahead = DIMS.police[0] / 2 + gap + DIMS[civ[0]][0] / 2;
    const spot = this.pickKerb('police', { front: gap + DIMS[civ[0]][0] });
    if (!spot) return null;
    const { x, z, fx, fz, rx, rz } = spot;
    const cx = x + fx * ahead, cz = z + fz * ahead;
    const car = this.addParked(civ[0], civ[1], cx, cz, Math.atan2(fx, fz), { kerb: true });
    const t = 0.1; // the squad car angled out from the kerb a little, shielding the officer
    const cop = this.addParked('police', '#1b1c22', x, z, Math.atan2(fx * Math.cos(t) - rx * Math.sin(t), fz * Math.cos(t) - rz * Math.sin(t)), { kerb: 0.3 });
    this.lightbar(cop.model, 'police');
    // the officer: CPD navy, a peaked cap with the checkered band
    const ow = walkingPerson({ coat: '#1d2738', legs: '#1d2738', shirt: '#2a3550', cap: '#1a1f2c', capBand: '#f2f2ee', skin: pickSkin(), shoes: '#141418' }, vehicleMaterial());
    const officer = ow.group;
    const half = DIMS[civ[0]][1] / 2;
    let ox = cx + fx * 0.7 + rx * (half + 0.55), oz = cz + fz * 0.7 + rz * (half + 0.55), face = Math.atan2(-rx, -rz);
    if (this.city.world.hits(ox, oz, 0.3)) { // the sidewalk's taken: the driver's window, on the street side
      ox = cx + fx * 0.4 - rx * (half + 0.5); oz = cz + fz * 0.4 - rz * (half + 0.5); face = Math.atan2(rx, rz);
      car.halfW += 0.9; // (the traffic gives the officer room too)
    }
    officer.position.set(ox, this.standY(ox, oz), oz);
    officer.rotation.y = face;
    this.scene.add(officer);
    this.pedestrians?.add({ obj: officer, rig: ow, x: ox, z: oz, yaw: face });
    return { type: 'stop', x, z, age: 0, life: LIFE.stop, cars: [cop, car], props: [officer], geos: geosOf(officer), marks: [{ x: ox, z: oz }], edge: spot.edge };
  }

  /**
   * A medical call: an ambulance at the kerb, lights going (no siren), back doors swung open, and behind it
   * a stretcher with the patient on it and an EMT either side; a passer-by or two looks on from the
   * sidewalk. The stretcher and crew ride with the ambulance (children of it), and the traffic gives the
   * lot a wide berth.
   */
  spawnMedical() {
    const back = 3.4; // the stretcher and crew behind its back doors
    const spot = this.pickKerb('ambulance', { back });
    if (!spot) return null;
    const { x, z, fx, fz, rx, rz } = spot;
    const amb = this.addParked('ambulance', '#f4f4f0', x, z, Math.atan2(fx, fz), { extendBack: back, kerb: true });
    this.lightbar(amb.model, 'ambulance');
    for (const d of amb.model.doors ?? []) d.rotation.y = -d.userData.side * 1.95; // (as medevac.js swings them)
    const geos = [];
    const add = (parent, mesh, px, py, pz, ry = 0) => {
      mesh.position.set(px, py, pz);
      mesh.rotation.y = ry;
      parent.add(mesh);
      geos.push(mesh.geometry);
      return mesh;
    };
    // the stretcher, its patient lying on it (feet toward the doors) and the crew, in the ambulance's frame
    const rear = -DIMS.ambulance[0] / 2, sz = rear - 1.55;
    const sb = new PartBuilder();
    sb.box(0, 0.62, 0, 0.62, 0.06, 1.9, '#9aa0ad'); // frame
    sb.box(0, 0.72, 0, 0.6, 0.14, 1.85, '#f4f4f0'); // mattress
    for (const sx of [-0.26, 0.26]) for (const zz of [-0.8, 0.8]) { sb.box(sx, 0.33, zz, 0.04, 0.58, 0.04, '#9aa0ad'); sb.box(sx, 0.08, zz, 0.08, 0.14, 0.14, '#2a2b32'); }
    sb.box(0, 0.86, 0.3, 0.64, 0.12, 0.9, '#7fa8d8'); // blanket
    add(amb.model.root, figure(sb), 0, 0, sz);
    const pt = figure(person({ coat: OUTFITS[(Math.random() * OUTFITS.length) | 0], legs: '#34363f', hair: HAIR[(Math.random() * HAIR.length) | 0], scale: 0.9 }));
    add(amb.model.root, pt, 0, 0.94, sz + 0.86);
    pt.rotation.x = -Math.PI / 2; // lying back along the stretcher, head away from the doors
    for (const sd of [-1, 1]) {
      const pb = person({ coat: '#22314f', legs: '#22314f', shirt: '#f2f2ee', cap: '#22314f', skin: pickSkin() });
      torsoBand(pb, pb.fig, 1.3, 0.06, '#f2d24a'); // reflective band
      add(amb.model.root, figure(pb), sd * 0.78, 0, sz + sd * 0.25, sd > 0 ? -Math.PI / 2 : Math.PI / 2); // facing in over the patient
    }
    // a passer-by or two on the sidewalk, watching
    const props = [], marks = [];
    for (let i = 0; i < 2; i++) {
      if (i && Math.random() < 0.4) break;
      const along = -2.2 - i * 1.3 - Math.random() * 0.8, out = spot.walk - spot.lat + 0.9 + Math.random() * 0.6; // (on the walk, behind any bay)
      const px = x + fx * along + rx * out, pz = z + fz * along + rz * out;
      if (this.city.world.hits(px, pz, 0.35)) continue;
      const bw = walkingPerson({ coat: OUTFITS[(Math.random() * OUTFITS.length) | 0], hair: HAIR[(Math.random() * HAIR.length) | 0] }, vehicleMaterial());
      const by = bw.group;
      by.position.set(px, this.standY(px, pz), pz);
      by.rotation.y = Math.atan2(-rx + fx * -0.6, -rz + fz * -0.6); // toward the stretcher
      this.scene.add(by);
      this.pedestrians?.add({ obj: by, rig: bw, x: px, z: pz, yaw: by.rotation.y });
      props.push(by);
      geos.push(...geosOf(by));
      marks.push({ x: px, z: pz });
    }
    return { type: 'medical', x, z, age: 0, life: LIFE.medical, cars: [amb], props, geos, marks, edge: spot.edge };
  }

  /**
   * A breakdown: a car at the kerb on its hazards with the hood up and steam curling off the engine, and the driver
   * on the sidewalk beside it.
   */
  spawnBreakdown() {
    const civ = CIVIL.filter((c) => c[0] !== 'van')[(Math.random() * 5) | 0] ?? CIVIL[0];
    const spot = this.pickKerb(civ[0], { back: 1.5 });
    if (!spot) return null;
    const { x, z, fx, fz, rx, rz } = spot;
    const car = this.addParked(civ[0], civ[1], x, z, Math.atan2(fx, fz), { hazards: true, kerb: true });
    const geos = [];
    // the hood, hinged at the windscreen's foot and propped up, over the dark engine bay: both on the body's own hood
    // panel (car-hq.js hoodOf; the low-poly sedan's, ?hq=0)
    const H = hoodOf(civ[0]) ?? { z0: 1.08, y0: 1.25, z1: 2.32, y1: 1.25, hw: 0.85 };
    const hl = Math.hypot(H.z1 - H.z0, H.y1 - H.y0), tilt = Math.atan2(H.y0 - H.y1, H.z1 - H.z0);
    const bay = new THREE.Mesh(new THREE.BoxGeometry(2 * H.hw, 0.02, hl - 0.06).translate(0, 0.013, hl / 2), new THREE.MeshLambertMaterial({ color: '#2a2b32' }));
    bay.position.set(0, H.y0, H.z0);
    bay.rotation.x = tilt; // (lying on the panel, down to the nose)
    car.model.root.add(bay);
    const hinge = new THREE.Group();
    hinge.position.set(0, H.y0 + 0.02, H.z0);
    hinge.rotation.x = -0.95;
    const hb = new PartBuilder();
    hb.box(0, 0.02, hl / 2, 2 * H.hw + 0.08, 0.04, hl, civ[1]);
    const hood = figure(hb);
    hinge.add(hood);
    car.model.root.add(hinge);
    geos.push(bay.geometry, hood.geometry);
    bay.material.userData.own = true;
    const props = [], marks = [];
    // the driver, on the phone on the sidewalk beside the car
    const out = spot.walk - spot.lat + 0.7;
    const at = [0.6, -0.9, 2.1, -2.4].map((a) => [x + fx * a + rx * out, z + fz * a + rz * out]).find(([px, pz]) => !this.city.world.hits(px, pz, 0.35));
    if (at) { // (by the car, wherever the walk there is free of lamp posts and the like)
      const [dx, dz] = at;
      const coat = OUTFITS[(Math.random() * OUTFITS.length) | 0];
      const dw = walkingPerson({
        coat, hair: HAIR[(Math.random() * HAIR.length) | 0], phone: 1, // forearm up …
        decorate(pb) { // … the phone at the ear
          const [hx, hy, hz] = pb.fig.hands[1];
          pb.box(hx - 0.04, hy + 0.04, hz, 0.025, 0.15, 0.08, '#24242c');
        },
      }, vehicleMaterial());
      const driver = dw.group;
      driver.position.set(dx, this.standY(dx, dz), dz);
      driver.rotation.y = Math.atan2(-rx * 0.6 + fx, -rz * 0.6 + fz);
      this.scene.add(driver);
      this.pedestrians?.add({ obj: driver, rig: dw, x: dx, z: dz, yaw: driver.rotation.y });
      props.push(driver);
      geos.push(...geosOf(driver));
      marks.push({ x: dx, z: dz });
    }
    return { type: 'breakdown', x, z, age: 0, life: LIFE.breakdown, cars: [car], props, geos, marks, smoke: car, smokeRate: 1.3, edge: spot.edge };
  }

  /**
   * A sanitation stop: a city garbage truck standing at the kerb of a smaller street — three lanes at most in
   * all, wide enough that a car can still get by, and never beside curb parking on its side of the street (a
   * truck doesn't stop outside a row of parked cars; the rest of the block, and parking across the street, are
   * fine) — its amber strobes going and a loader riding the back step; and a dumpster on the sidewalk
   * beside its hopper, lids shut, only where the walk there is wide enough to hold it with room left to pass
   * behind it, and clear of posts, café tables, stairwells and street furniture. The truck is solid and never
   * moves; the dumpster is loose (dumpster.js): hit it and it slides or goes over and its trash bursts out.
   */
  spawnGarbage() {
    const spot = this.pickKerb('garbage', { edgeOk: (e) => this.smallStreet(e), test: (s) => this.noBays(s) && !!(s.bin = this.binSpot(s)) });
    if (!spot) return null;
    const { x, z, fx, fz, rx, rz, bin } = spot;
    const yaw = Math.atan2(fx, fz);
    const truck = this.addParked('garbage', GARBAGE.color, x, z, yaw, { kerb: true });
    for (const [bx, by, bz, sx, sy, sz] of GARBAGE.beacons) { // the amber strobes flashing (one shared material)
      const m = new THREE.Mesh(this.barGeo, this.amber);
      m.position.set(bx, by, bz);
      m.scale.set(sx, sy, sz);
      truck.model.root.add(m);
    }
    // a loader riding the back step on the kerb side, hi-vis on, a hand on the grab bar
    const kerbX = rx * -fz + rz * fx > 0 ? -1 : 1; // which side of the truck the kerb is on, in its own frame (right = −x)
    const pb = person({ coat: '#c9de3c', legs: '#2c3446', cap: '#2c3446', skin: pickSkin(), shoes: '#1c1c22', gloves: '#3a3b40', reach: kerbX }); // the kerb-side arm out to the grab bar
    for (const y of [1.25, 1.55]) torsoBand(pb, pb.fig, y, 0.05, '#e8ebee'); // reflective bands
    const loader = figure(pb);
    loader.position.set(kerbX * (DIMS.garbage[1] / 2 - 0.3), 0.62, -DIMS.garbage[0] / 2 - 0.18);
    truck.model.root.add(loader);
    // the dumpster: long side along the kerb, its front to the street
    const stop = new DumpsterStop({ scene: this.scene, traffic: this.traffic, pile: this.pile ??= new TrashPile(this.scene, this.city) },
      { x: bin.x, z: bin.z, yaw, street: kerbX > 0 ? -1 : 1, truck });
    return {
      type: 'garbage', x, z, age: 0, life: LIFE.garbage, cars: [truck], bin: stop, geos: [loader.geometry], edge: spot.edge,
      get marks() { return stop.seenMarks; }, // (the dumpster and the bags, wherever they've got to)
    };
  }

  /**
   * A street a garbage truck may stand on: three lanes at most in all (a one-way that is really one side of a
   * divided avenue, like Upper Wacker's, counts both sides), with room to get by it. (Curb parking is judged
   * spot by spot: noBays.)
   */
  smallStreet(e) {
    if ((e.lanes ?? 2) > GARBAGE.lanes || /motorway|trunk|_link/.test(e.cls ?? '')) return false;
    if (e.w - DIMS.garbage[1] - 0.4 < GARBAGE.pass) return false;
    const twin = e.one ? this.twinOf(e) : null;
    return !twin || (e.lanes ?? 1) + (twin.lanes ?? 1) <= GARBAGE.lanes;
  }

  /**
   * Is kerb spot `s` clear of curb parking on its own side of the street — no parking bay (map.curbAt: the curb
   * stepped back) anywhere beside the truck, nor within GARBAGE.bayGap m of either end of it?
   */
  noBays(s) {
    if (!this.map.curbAt) return true;
    const reach = DIMS.garbage[0] / 2 + GARBAGE.bayGap;
    for (let t = -reach; t <= reach + 0.01; t += 2) {
      if (this.map.curbAt(s.edge, s.sd, s.cx + s.fx * t, s.cz + s.fz * t) > s.edge.w / 2 + 0.05) return false;
    }
    return true;
  }

  /**
   * The other side of a divided avenue, if one-way street `e` is one side of one: a one-way edge of the same
   * name (or unnamed) running the other way alongside it, within a median's width. Worked out once per edge.
   */
  twinOf(e) {
    this.twins ??= new Map();
    if (this.twins.has(e)) return this.twins.get(e);
    const mid = (q) => q.pts[q.pts.length >> 1];
    const dir = (q) => { const a = q.pts[0], b = q.pts[q.pts.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const [mx, mz] = mid(e), [dx, dz] = dir(e);
    let twin = null;
    for (const o of this.map.edges) {
      if (o === e || !o.one || o.minor || (e.name && o.name && o.name !== e.name)) continue;
      const [ox, oz] = mid(o);
      if (Math.abs(ox - mx) > 70 || Math.abs(oz - mz) > 70) continue;
      const [ex, ez] = dir(o);
      if (ex * dx + ez * dz > -0.8) continue; // not running the other way alongside
      const across = Math.abs((ox - mx) * -dz + (oz - mz) * dx), along = Math.abs((ox - mx) * dx + (oz - mz) * dz);
      if (across < (e.w + o.w) / 2 + 22 && along < Math.max(e.len, o.len) / 2 + 20) { twin = o; break; }
    }
    this.twins.set(e, twin);
    return twin;
  }

  /**
   * Where the dumpster stands beside a garbage truck at kerb spot `s`: on the sidewalk by its hopper, 0.45 m
   * back from the kerb — or null if the walk there won't hold it: the slab must run under all of it and
   * GARBAGE.walk m on past its back, with nothing standing there (walls, posts, café tables, stairwells: the
   * colliders; hydrants, news boxes, bike docks: the street props) and none of it in shot.
   */
  binSpot(s) {
    const { x, z, fx, fz, rx, rz } = s, kerb = s.walk - s.lat; // the truck's axis → the kerb line
    const along = GARBAGE.binAlong, out = kerb + 0.45 + BIN.D / 2;
    const at = (a, o) => [x + fx * (along + a) + rx * o, z + fz * (along + a) + rz * o];
    for (const a of [-BIN.L / 2 - 0.3, 0, BIN.L / 2 + 0.3]) {
      for (const o of [kerb + 0.3, out, kerb + 0.45 + BIN.D + GARBAGE.walk]) {
        const [px, pz] = at(a, o);
        if ((this.city.surface?.heightAt?.(px, pz) ?? 0) < SLAB_H - 0.05) return null;
      }
    }
    for (const a of [-0.55, 0.55]) { const [px, pz] = at(a, out); if (this.city.world.hits(px, pz, 0.85)) return null; }
    const [wx, wz] = at(0, out + BIN.D / 2 + GARBAGE.walk / 2);
    if (this.city.world.hits(wx, wz, GARBAGE.walk / 2 - 0.05)) return null;
    const [bx, bz] = at(0, out);
    if (this.city.props?.occupied?.(bx, bz, 2.2) || this.seen(bx, bz)) return null;
    return { x: bx, z: bz };
  }

  /**
   * The player's car against a sanitation stop's dumpster, once the car has moved (main.js, beside the street
   * props): a hit is a Bump. Returns the number of new hits.
   */
  contact(player) {
    let hits = 0;
    for (const ev of this.events) if (ev.bin) hits += ev.bin.contact(player);
    return hits;
  }

  /**
   * The player's car through a moving-truck stop's side-gap box pile: light boxes scatter with minimal speed
   * loss (no Bump). Returns the number of new box scatter hits.
   */
  boxContact(player) {
    let hits = 0;
    for (const ev of this.events) if (ev.cluster) hits += ev.cluster.contactBoxes?.(player) ?? 0;
    return hits;
  }

  /**
   * A moving-truck stop: pick a random pre-mapped alley spot from TRUCK_SPOTS that is within spawnMin–spawnMax
   * m of the player, ahead of them, out of shot (outside the camera frustum), clear of buildings and other
   * events, then build the static scene cluster there. No runtime map-load scanning.
   */
  spawnMovingTruck() {
    const spot = this.pickTruckSpot();
    if (!spot) return null;
    const cluster = new MovingTruckStop({
      scene: this.scene, city: this.city, traffic: this.traffic, spot,
      amber: this.amber, hazardGeo: this.hazardGeo,
    });
    return {
      type: 'movingtruck', x: spot.x, z: spot.z, age: 0, life: Infinity,
      clearDist: MOVING_TRUCK_TUNING.clearDist, cluster, edge: null, street: spot.edge,
    };
  }

  /**
   * A crane recovery scene: a 2+ lane street ahead and out of shot, along the outer kerb lane, with
   * enough clear carriageway/kerb for the rig. Traffic merges into an open same-side lane, or onto a
   * two-way street crosses the centreline into the oncoming lane when no same-side lane is free.
   */
  spawnCraneRecovery() {
    const spot = this.pickRecoverySpot();
    if (!spot) return null;
    const cluster = new CraneRecoveryStop({
      scene: this.scene, map: this.map, city: this.city, traffic: this.traffic, effects: this.effects, audio: this.audio,
      player: this.player, spot, amber: this.amber, hazardGeo: this.hazardGeo, barGeo: this.barGeo,
    });
    return {
      type: 'recovery', x: spot.x, z: spot.z, age: 0, life: Infinity,
      clearDist: CRANE_RECOVERY_TUNING.clearDist, clearTuning: CRANE_RECOVERY_TUNING,
      cluster, edge: spot.edge, street: spot.edge?.name ?? null,
      spots: [{ x: spot.x, z: spot.z }],
    };
  }

  /** Pick a valid multi-lane road spot ahead of the player, on the outer lane, with room for the rig and an open lane. */
  pickRecoverySpot() {
    const T = CRANE_RECOVERY_TUNING;
    if (!this.player?.pos) return null;
    const maxD = Math.min(T.spawnMax, T.clearDist - 2);
    if (maxD < T.spawnMin) return null;
    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    const cands = [];
    const cand = {};
    const off = { dx: 0, dz: 0, x: 0, z: 0 };
    const halfScene = TRUCK_HALF_L + 1.3, margin = 2.5;
    for (const d of this.traffic.directed) {
      const e = d.edge;
      if (!e || e.closed || d.trap || e.minor || !e.ai || e.bridge || e.openBridge || e.prof) continue;
      if ((e.lvl ?? 0) !== 0 || (e.lanes ?? 0) < T.minLanes || e.len < 26) continue;
      if (this.traffic.decks?.byEdge?.get(e)) continue;
      // cheap bounding-box test against the spawn ring around the player
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of e.pts) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
      const bdx = p.x < minX ? minX - p.x : p.x > maxX ? p.x - maxX : 0;
      const bdz = p.z < minZ ? minZ - p.z : p.z > maxZ ? p.z - maxZ : 0;
      if (Math.hypot(bdx, bdz) > maxD + 4) continue;

      const lay = recoveryLayout(e, T);
      const sameSide = this.traffic.lanesFor(e);
      const openLanes = sameSide.filter((l) => l <= lay.openLimit + 0.01);
      let openLat;
      if (openLanes.length) openLat = Math.max(...openLanes); // nearest open lane to the occupied kerb lanes
      else {
        // no same-side lane stays clear: on a two-way street, traffic crosses the centreline and passes in the
        // nearest oncoming lane (this blocks the street for a moment now and then, which is allowed)
        if (e.one) continue;
        openLat = -sameSide[0]; // nearest oncoming lane centre
        if (lay.innerLat - (openLat + CAR_HALF_W) < T.passClearance) continue; // the strip must leave a gap beside it
      }
      const pl = this.centre(e, d.dir);
      const [s0, s1] = this.traffic.laneSpan(e, d.dir, pl.length);
      // start at least mergeAhead before the scene (inside the junction-trimmed lane) so blocked-lane traffic
      // has the full run-up to merge, and leave room after the scene for traffic to return before the junction
      const a = s0 + Math.max(halfScene + margin, T.mergeAhead);
      const b = s1 - Math.max(halfScene + margin, T.mergeBehind + halfScene + 3);
      if (b <= a) continue;

      const step = 2;
      for (let s = a + Math.random() * Math.min(step, b - a); s <= b + 1e-6; s += step) {
        pl.sample(s, off);
        const dist = Math.hypot(off.x - p.x, off.z - p.z);
        if (dist < T.spawnMin - 10 || dist > maxD + 3) continue;
        const ddx = off.dx, ddz = off.dz, rx = -ddz, rz = ddx;
        const yaw = Math.atan2(ddx, ddz);
        const truckX = off.x + rx * lay.latT, truckZ = off.z + rz * lay.latT;
        const tdx = truckX - p.x, tdz = truckZ - p.z, tdist = Math.hypot(tdx, tdz);
        if (tdist < T.spawnMin || tdist > maxD) continue;
        if (tdx * hx + tdz * hz < tdist * T.spawnAhead) continue;

        // scene must sit on a straight-enough stretch, clear of junctions and the elevated tracks
        let ok = true;
        for (const z of [-halfScene, -4.0, 0, 2.6, halfScene]) {
          pl.sample(s + z, cand);
          if (cand.dx * ddx + cand.dz * ddz < 0.9) { ok = false; break; }
        }
        if (!ok) continue;
        if (this.map.elevated && distToL(this.map.elevated, off.x, off.z) < lay.halfW + 5) continue;

        // real kerb with a sidewalk behind it: no parking bay anywhere along the truck's footprint
        for (const z of [-halfScene, -OUTRIGGER_Z[1], OUTRIGGER_Z[0], 0, halfScene]) {
          pl.sample(s + z, cand);
          const curb = this.map.curbAt?.(e, d.dir, cand.x, cand.z) ?? lay.halfW;
          if (curb > lay.halfW + 0.05) { ok = false; break; }
          const sxw = cand.x + (-cand.dz) * (lay.halfW + 1.3), szw = cand.z + cand.dx * (lay.halfW + 1.3);
          if ((this.city.surface?.heightAt?.(sxw, szw) ?? 0) < SLAB_H - 0.05) { ok = false; break; }
        }
        if (!ok) continue;

        const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
        const toW = (lx, lz) => ({ x: truckX + lx * cosY + lz * sinY, z: truckZ - lx * sinY + lz * cosY });
        const carP = toW(lay.carX, CAR_Z);
        if (!this.clearOf(truckX, truckZ, true) || !this.clearOf(carP.x, carP.z, true) || !this.clearOf(off.x, off.z, true)) continue;

        // truck body, car body, outrigger pads and the sidewalk behind the pads must be clear of colliders
        for (let lz = -5.0; lz <= 5.01 && ok; lz += 1.25) {
          for (const lx of [-0.55, 0.55]) { const q = toW(lx, lz); if (this.city.world.hits(q.x, q.z, 0.78)) { ok = false; break; } }
        }
        if (!ok) continue;
        for (let lz = CAR_Z - 1.8; lz <= CAR_Z + 1.8 + 0.01 && ok; lz += 0.9) {
          for (const lx of [lay.carX - 0.5, lay.carX + 0.5]) { const q = toW(lx, lz); if (this.city.world.hits(q.x, q.z, 0.8)) { ok = false; break; } }
        }
        if (!ok) continue;
        for (const lz of OUTRIGGER_Z) {
          for (const lx of [-OUTRIGGER_X, OUTRIGGER_X]) {
            const q = toW(lx, lz);
            if (this.city.world.hits(q.x, q.z, 0.48)) { ok = false; break; }
            if (lx < 0 && (this.city.surface?.heightAt?.(q.x, q.z) ?? 0) < SLAB_H - 0.05) { ok = false; break; }
          }
          if (!ok) break;
        }
        if (!ok) continue;
        if (this.city.props?.occupied?.(carP.x, carP.z, 1.8)) continue;

        // outside the camera frustum: the truck, car and boom must not be in shot
        if (this.sight) {
          if (this.sight.sees(truckX, truckZ, { h: 11, r: 9 })) continue;
          if (this.sight.sees(carP.x, carP.z, { h: 5, r: 4 })) continue;
          if (this.sight.sees(off.x, off.z, { h: 10, r: 8 })) continue;
        }

        cands.push({
          x: truckX, z: truckZ, truckX, truckZ, carX: carP.x, carZ: carP.z,
          yaw, dx: ddx, dz: ddz, rx, rz, cx: off.x, cz: off.z,
          latT: lay.latT, latC: lay.latC, carLocalX: lay.carX, openLat,
          halfW: lay.halfW, edge: e, dir: d.dir, w: e.w, dist: tdist,
        });
        break; // one candidate per edge keeps the pick varied across streets
      }
      if (cands.length >= 24) break;
    }
    return cands.length ? cands[(Math.random() * cands.length) | 0] : null;
  }

  /** Load the pre-mapped moving-truck spots on demand (once); resolves to the spot list or null.
   *  A failed fetch waits 5 s before the next try (never retries every simulated frame). */
  loadTruckSpots() {
    if (this.truckSpots) return Promise.resolve(this.truckSpots);
    if (this._truckSpotsLoading) return this._truckSpotsLoading;
    if (this._truckSpotsRetryAt && performance.now() < this._truckSpotsRetryAt) return Promise.resolve(null);
    this._truckSpotsLoading = import('./moving-truck-spots.js')
      .then((m) => (this.truckSpots = m.TRUCK_SPOTS))
      .catch((err) => { this._truckSpotsRetryAt = performance.now() + 5000; console.warn('moving truck spots unavailable:', err); return null; })
      .finally(() => { this._truckSpotsLoading = null; });
    return this._truckSpotsLoading;
  }

  /** Random valid spot from the static pre-mapped list, filtered by the player's position and camera view. */
  pickTruckSpot() {
    const T = MOVING_TRUCK_TUNING;
    const spots = this.truckSpots;
    if (!spots) { this.loadTruckSpots(); return null; } // (not loaded yet: try again at the next event)
    const p = this.player.pos, hx = Math.sin(this.player.heading), hz = Math.cos(this.player.heading);
    const cands = [];
    for (const s of spots) {
      const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz);
      if (d < T.spawnMin || d > Math.min(T.spawnMax, T.clearDist - 5)) continue;
      if (dx * hx + dz * hz < d * T.spawnAhead) continue; // ahead of the player's heading
      if (!this.clearOf(s.x, s.z)) continue;
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      // the spot's truck body must be clear of existing colliders (L columns, road works, street furniture …)
      let blocked = false;
      for (const o of TRUCK_COLLIDER_OFFSETS) {
        if (this.city.world.hits(s.x + fx * o, s.z + fz * o, TRUCK_COLLIDER_R - 0.08)) { blocked = true; break; }
      }
      if (blocked) continue;
      // … and so must the rest of the scene: the ramp, the movers at its foot and the box pile out in the gap (the
      // spot list keeps them off the walls; this catches what the city has put there since: an 'L' column, a post,
      // or an alley's dumpster a knock has left in the way)
      const sx = Math.cos(s.yaw), sz = -Math.sin(s.yaw), g = -s.wallSide, h = T.truckLen / 2, pile = T.truckWid / 2 + 0.39 + Math.min(Math.max(0.8, s.gap - 0.78), 3.6) / 2;
      const probes = [[0, -h - 0.6, 0.45], [0, -h - 1.8, 0.45], [-0.72, -h - 2.89, 0.4], [0.72, -h - 2.89, 0.4], [g * pile, -0.84, 0.5], [g * pile, 0.84, 0.5]];
      if (probes.some(([lx, lz, r]) => this.city.world.hits(s.x + sx * lx + fx * lz, s.z + sz * lx + fz * lz, r))) continue;
      if (this.city.alleyBins?.near(s.x - fx * 1.6, s.z - fz * 1.6, 7)) continue;
      // outside the immediate camera frustum: neither the truck nor the movers behind it may be in shot
      const rx = s.x - fx * (T.truckLen / 2 + 3.1), rz = s.z - fz * (T.truckLen / 2 + 3.1);
      if (this.sight?.sees(s.x, s.z, { h: 5, r: 6 }) || this.sight?.sees(rx, rz, { h: 3, r: 3 })) continue;
      cands.push(s);
    }
    return cands.length ? cands[(Math.random() * cands.length) | 0] : null;
  }

  // --- vehicles --------------------------------------------------------------------------------------------
  /**
   * A vehicle that stands where it is put but is still part of the traffic: the player hits it like any
   * other car (traffic.impulse), and the cars around it brake and swerve for it (`parked`). `extendBack` m
   * more behind it are solid too (what stands there with it: a stretcher and its crew). `kerb`: it stands at
   * the kerb, and the traffic eases out round it where there's room (traffic.kerbPass), clearing its street
   * side by `kerb` m more than its own half-width (true: none).
   */
  addParked(kind, color, x, z, yaw, { hazards = false, extendBack = 0, kerb = false } = {}) {
    const model = buildCarModel(kind, color);
    model.root.position.set(x, groundAt(x, z), z);
    model.root.rotation.order = 'YXZ';
    model.root.rotation.y = yaw;
    this.scene.add(model.root);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const r = PARKED_R[kind] ?? 1.12;
    const offsets = (PARKED_OFFSETS[kind] ?? PARKED_OFFSETS.sedan).slice();
    for (let o = Math.min(...offsets) - 1.4; o >= -model.length / 2 - extendBack + r * 0.6 && extendBack > 0; o -= 1.4) offsets.push(o);
    const car = {
      id: `ambient-${kind}`, kind, parked: true, model, half: model.length / 2 + extendBack * 0.6, offsets,
      mass: PARKED_MASS[kind] ?? 1, elev: 0, caught: false, path: null, speed: 0, yaw,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x, z, dx: fx, dz: fz }, circles: offsets.map((o) => ({ x: x + fx * o, z: z + fz * o, r })),
    };
    if (kind === 'garbage') car.fixed = true; // (traffic.impulse leaves it be)
    if (kerb !== false) { car.kerb = true; car.halfW = model.width / 2 + (kerb === true ? 0 : kerb); }
    if (hazards) this.hazardLights(model);
    this.traffic.cars.push(car);
    return car;
  }

  removeParked(car) {
    const i = this.traffic.cars.indexOf(car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    this.scene.remove(car.model.root);
    car.model.built.geometry.dispose();
    car.model.root.traverse((o) => { if (o.material?.userData?.own) o.material.dispose(); });
  }

  /**
   * Four amber hazard lenses on the corners of a body, all on the one shared blinking material: a high-detail car's
   * over its own indicator lamps (car-hq.js hazards: the box round each, a hair proud), a low-poly one's at its corners.
   */
  hazardLights(model) {
    if (model.hazards?.length) {
      for (const h of model.hazards) {
        const m = new THREE.Mesh(this.hazardGeo, this.amber);
        m.position.set(h.x, h.y, h.z + h.sz * 0.004);
        m.scale.set((h.w + 0.012) / 0.3, (h.h + 0.012) / 0.15, (h.d + 0.016) / 0.1); // (hazardGeo is 0.3 × 0.15 × 0.1)
        model.root.add(m);
      }
      return;
    }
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
   * ambulance's module corner lamps red) — and a glow either side. `strong` gives a roadblock a bigger, raised
   * bar on a dark plate: the plate hides the model's own steady lenses, so the red / blue reads clearly on and
   * off, by day as well as by night.
   */
  lightbar(model, kind, strong = false) {
    // (a high-detail cruiser says where its own bar is: car-hq.js, half a metre lower than the toy one's)
    const B = model.bar && kind === 'police' ? { ...BARS.police, ...model.bar } : BARS[kind] ?? BARS.police, [w, h, d] = B.size;
    const other = kind === 'police' ? this.blue : this.white, otherHalo = kind === 'police' ? this.haloBlue : this.haloWhite;
    const lamp = (x, y, z, sx, sy, sz, mat) => {
      const m = new THREE.Mesh(this.barGeo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      model.root.add(m);
    };
    if (strong) {
      const y = B.y + 0.24; // a raised bar over a plate that hides the model's own lenses
      lamp(0, B.y, B.z, 1.7, 0.26, 0.5, this.dark);
      lamp(-0.44, y, B.z, 0.84, 0.22, 0.48, this.red);
      lamp(0.44, y, B.z, 0.84, 0.22, 0.48, other);
    } else {
      B.xs.forEach((x, i) => lamp(x, B.y, B.z, w, h, d, i % 2 ? other : this.red));
    }
    for (const [y, z] of B.corners ?? []) for (const sx of [-1, 1]) lamp(sx * (model.width / 2 - 0.12), y, z, 0.26, 0.18, 0.26, this.red);
    for (const sx of [-1, 1]) {
      const halo = new THREE.Sprite(sx < 0 ? this.haloRed : otherHalo);
      halo.position.set(sx * (strong ? 0.44 : 0.5), B.y + (strong ? 0.36 : 0.15), B.z);
      halo.scale.setScalar(strong ? 2.8 : kind === 'police' ? 2.6 : 3.2);
      halo.renderOrder = 3;
      model.root.add(halo);
    }
  }

  /**
   * How much of a siren the player hears, 0…1, from where its vehicle really is: all of it in shot or
   * close by (HEAR_NEAR); most of it off screen down an open street with nothing between (HEAR_OPEN); a
   * faint, dull wail from behind the blocks out to HEAR_MUFFLED; past that, hidden, nothing at all — so a
   * chase a few streets off doesn't fill the air while there's nothing to see.
   */
  audible(car, d) {
    if (d < HEAR_NEAR) return 1;
    const r = car.model.root.position;
    if (!this.sight) return d < HEAR_OPEN ? 1 : 0;
    if (this.sight.sees(r.x, r.z, { y: r.y, h: 3.5, r: car.half + 1.5 })) return 1;
    if (d < HEAR_OPEN && !this.sight.blocked(r.x, r.y + 2.4, r.z)) return 0.6;
    return d < HEAR_MUFFLED ? 0.22 : 0;
  }

  /**
   * The sirens in earshot, for the two ambient siren voices (sfx.js): [voice 0, voice 1], each null or
   * { pattern, level 0…1, pan −1…1, pitch } — the nearest two emergency vehicles with their sirens going (the
   * ambient ones, and a mode's own: a street race's squad cars) that the player can actually hear (audible).
   * A car keeps its voice while it's heard (no swapping mid-wail); the pitch is a Doppler bend from how
   * fast it's closing on the player; a siren fades in as its vehicle comes into view and out as it goes.
   */
  sirenSound(camera, dt) {
    const p = this.player.pos, heard = [];
    const own = this.modes.mission?.sirenCars?.(); // (a street race's squad cars after the player)
    for (const ev of own?.length ? [...this.events, { cars: own }] : this.events) {
      for (const car of ev.cars ?? []) {
        const r = car.model.root;
        if (!car.siren || !car.sirenOn || !r.parent) { car.sirenD = null; car.sirenW = 0; continue; }
        const d = Math.hypot(r.position.x - p.x, r.position.z - p.z);
        if (d > SIREN_RANGE) { car.sirenD = null; car.sirenW = 0; continue; }
        const closing = car.sirenD != null && dt > 0 ? (car.sirenD - d) / dt : 0;
        car.sirenD = d;
        car.sirenClose = (car.sirenClose ?? 0) + (Math.max(-45, Math.min(45, closing)) - (car.sirenClose ?? 0)) * Math.min(1, dt * 3);
        // where it can be heard from (looked at five times a second), eased so a siren swells and fades
        if ((car.hearT = (car.hearT ?? 0) - dt) <= 0) { car.hearT = 0.2; car.hearWant = this.audible(car, d); }
        const want = car.hearWant ?? 0, w = car.sirenW ?? 0;
        car.sirenW = w + (want - w) * Math.min(1, dt * (want > w ? 2.5 : 1.2));
        if (car.sirenW > 0.01) heard.push({ car, d });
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
        level: k * k * car.sirenW,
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
        const c = ev.smoke.model.root, yaw = c.rotation.y, small = ev.smokeRate != null;
        for (ev.smokeT = (ev.smokeT ?? 0) + dt * (ev.smokeRate ?? 2.8); ev.smokeT >= 1; ev.smokeT--) {
          const ah = small ? 1.65 : 1.5, hx = c.position.x + Math.sin(yaw) * ah, hz = c.position.z + Math.cos(yaw) * ah; // (a breakdown's steam off its open bay)
          this.effects.smoke.spawn(hx + (Math.random() - 0.5) * 0.6, c.position.y + (small ? 1.15 : 1.1), hz + (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 1.1, (Math.random() - 0.5) * 0.6, (0.6 + Math.random() * 0.4) * (small ? 0.7 : 1));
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
