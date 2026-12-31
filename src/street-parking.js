// street-parking.js — cars parked down the sides of the streets that really have curb parking (Dearborn's west
// curb, Wabash under the L, the Gold Coast's side streets …), in the bays the bake steps back out of the sidewalk
// (fetch-chicago.js → map.parking): wholly outside the travel lanes, so traffic, stops and closures never meet
// them. Like the lots' cars they are static: solid, lights off, one more thing to crash into.
//
// Every parked car in the city (the lots' too, parking.js) is drawn by one ParkedCars set: a BatchedMesh per
// 400 m square, each car culled on its own, painted from its batch colour (parkedCarMaterial), and only close
// up as the full model — past carRanges().parkedLod (car-hq.js: ~40–45 m, nearer on a phone) its stand-in, the 'lod'
// kit (~1.7–2.4k triangles against ~4.4–6k); only the cars inside parkedShadow (~50 m) cast a shadow (the soft patch
// under each one stays), and past that the ones the buildings hide aren't drawn at all.
import * as THREE from 'three';
import { dropWhenUploaded } from './free-array.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCarModel, buildParkedLod, PartBuilder, LAMP, beamGeometry } from './car.js';
import { vehicleMaterial, parkedCarMaterial, parkedHazard, parkedHead, lampLevels, parkedBeamMaterial } from './materials.js';
import { HQ_ON, isHQ, hqParkedGeometry, parkedHQMaterial, packParked, carRanges } from './car-hq.js';
import { groundAt } from './terrain.js';
import { mulberry32, SLAB_H } from './mapData.js';
import { Polyline } from './path.js';

/** Parked paints (the lots' and the gas stations' cars): the street fleet's toy colours plus the everyday ones
 * (charcoal, silver, white, black) — about 45 % sedans, 30 % SUVs, 15 % vans and 15 % pickups. */
export const PARKED = [
  ['sedan', '#21b864'], ['sedan', '#3a74ff'], ['sedan', '#f7f4fb'], ['sedan', '#2b2d38'], ['sedan', '#7d8496'],
  ['sedan', '#14c4e8'], ['sedan', '#3b3f52'], ['sedan', '#c9ccd8'], ['sedan', '#b8323f'], ['van', '#ff8414'],
  ['van', '#f4f1f6'], ['van', '#3a68ff'],
  ['suv', '#3b3f52'], ['suv', '#c9ccd8'], ['suv', '#f7f4fb'], ['suv', '#1fae9c'], ['suv', '#e5483d'], ['suv', '#2b2d38'],
  ['pickup', '#c8323c'], ['pickup', '#2d6fd6'], ['pickup', '#f7f4fb'],
];
const STREET_SEDANS = ['#3b3f52', '#c9ccd8', '#f7f4fb', '#2b2d38', '#3a74ff', '#b8323f', '#21b864', '#14c4e8', '#2b2d38', '#7d8496', '#7d8496', '#c9ccd8', '#3b3f52'];
const STREET_VANS = ['#f4f1f6', '#ff8414', '#3a68ff'];
const STREET_SUVS = ['#3b3f52', '#c9ccd8', '#f7f4fb', '#2b2d38', '#7d8496', '#1fae9c', '#e5483d', '#2d6fd6'];
const STREET_PICKUPS = ['#c8323c', '#2d6fd6', '#f7f4fb', '#3b3f52', '#1f9e5a', '#c9ccd8'];
const STREET_PAINT = { sedan: STREET_SEDANS, van: STREET_VANS, suv: STREET_SUVS, pickup: STREET_PICKUPS };
// the kerb's mix, by share: vans, SUVs, pickups, and sedans for the rest
const STREET_MIX = [['van', 0.1], ['suv', 0.28], ['pickup', 0.1]];
const DIMS = { sedan: { length: 4.8, width: 2.3 }, van: { length: 5.6, width: 2.4 }, suv: { length: 5.0, width: 2.35 }, pickup: { length: 5.5, width: 2.35 } };
/** A parked kind's length, bumpers included (m): for fitting it into a stall. */
export const parkedLength = (kind) => (DIMS[kind] ?? DIMS.sedan).length;
const CELL = 400; // m: one BatchedMesh per square
// m: back to the full model inside NEAR, the stand-in past FAR — the old low-poly cars' (?hq=0; the high-detail ones go
// by carRanges(): their stand-in is a whole car in its own right)
const LOD_NEAR = 115, LOD_FAR = 135;
const _bb = new THREE.Box3(), _bs = new THREE.Sphere();
const _shadowPass = THREE.BatchedMesh.prototype.onBeforeShadow;
const SEEN = 1.5; // m, about a car's height: once that's under a pixel the car isn't drawn (update)

// --- the bays ----------------------------------------------------------------------------------------------
/**
 * The bake's parking bays → strips on their edges (run after prepFreight, which renumbers the edges), and
 * map.curbAt(e, side, x, z): the curb's offset from edge e's centreline on `side` (±1, right of its points' order
 * = +1) beside the centreline point (x, z) — w / 2, or out at the back of a bay (with its 45° returns).
 * Street furniture set "at the curb" uses it so it stands on the sidewalk behind the bay, not in it.
 */
export function prepKerbs(map) {
  const P = map.parking, strips = [], byEdge = new Map();
  for (const b of P?.bays ?? []) {
    const e = map.edges[b.e];
    if (!e || b.line.length < 2) continue;
    const line = new Polyline(b.line.flat());
    const d = b.d ?? P.d, t = b.t ?? P.t; // (a hotel's layby: its own depth and longer returns)
    if (line.length < 2 * t + 4) continue;
    const st = { edge: e, sd: b.sd, line, d, t, layby: b.k ?? null };
    strips.push(st);
    (byEdge.get(e) ?? byEdge.set(e, []).get(e)).push(st);
  }
  map.kerbStrips = strips;
  const proj = { s: 0, d: 0 };
  map.curbAt = (e, side, x, z) => {
    let extra = 0;
    for (const st of byEdge.get(e) ?? []) {
      if (st.sd !== side || !project(st.line, x, z, proj) || proj.d > e.w / 2 + 1.5) continue;
      const k = Math.min(1, proj.s / st.t, (st.line.length - proj.s) / st.t);
      if (k > 0) extra = Math.max(extra, st.d * k);
    }
    return e.w / 2 + extra;
  };
  return strips.length;
}

/** Nearest point of a polyline to (x, z): arc length s and distance d (false past either end). */
function project(pl, x, z, out) {
  const p = pl.p;
  let best = Infinity, bs = 0;
  for (let i = 0; i < pl.segs; i++) {
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
    const u = ((x - ax) * dx + (z - az) * dz) / l2;
    if ((i === 0 && u < 0) || (i === pl.segs - 1 && u > 1)) continue;
    const t = Math.max(0, Math.min(1, u)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bs = pl.cum[i] + t * Math.sqrt(l2); }
  }
  if (best === Infinity) return false;
  out.s = bs;
  out.d = best;
  return true;
}

/**
 * Park the bays: nose to tail along the curb, facing the traffic beside them (both curbs of a one-way face its
 * flow), each curb 60–90 % full. Spaces stay empty at bus stops, the winter's dibs chairs, the road works and
 * anything the easter eggs keep clear; a car only goes where all of it is on the asphalt and clear of the L's
 * columns, poles and whatever else is solid.
 */
export function buildStreetParking(ctx) {
  const { map, world, surface } = ctx;
  const strips = map.kerbStrips ?? [];
  const rng = mulberry32(5150);
  const works = new Set((ctx.roadWorks?.sites ?? []).map((s) => s.edge));
  const stops = ctx.busStops ?? [], dibs = ctx.dibsSpots ?? [];
  const t = {};
  let cars = 0, bays = 0;
  for (const st of strips) {
    const e = st.edge;
    if (e.closed || works.has(e)) continue;
    bays++;
    const L = st.line.length, T = st.t, D = st.d;
    const face = e.one ? e.one : st.sd;
    const myStops = stops.filter((b) => b.edge === e.id && (b.dir ?? 1) === st.sd);
    // does a car of this size fit with its front bumper `s` along the bay? (all on the asphalt, clear of the L's
    // columns, poles and anything else solid, the egg acts, the bus zone and the dibs chairs)
    const fits = (s, len, wid) => {
      st.line.sample(s + len / 2, t);
      const ox = -t.dz * st.sd, oz = t.dx * st.sd; // across the bay, out from the road
      const lat = D - 0.12 - wid / 2; // tucked in at the curb
      const x = t.x + ox * lat, z = t.z + oz * lat;
      if (myStops.some((b) => Math.hypot(b.x - x, b.z - z) < 15) || dibs.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 5.8)) return null; // (a dibs spot is a car's worth of bay)
      for (const a of [-len / 2 + 0.35, 0, len / 2 - 0.35]) {
        const ax = x + t.dx * a, az = z + t.dz * a;
        if (world.hits(ax, az, wid / 2 - 0.1) || ctx.cleared?.(ax, az)) return null;
        for (const l of [-wid / 2 + 0.15, wid / 2 - 0.15]) if (surface.heightAt(ax + ox * l, az + oz * l) > SLAB_H - 0.06) return null;
      }
      return { x, z, ox, oz, dx: t.dx, dz: t.dz };
    };
    if (st.layby) { cars += parkLayby(ctx, st, fits, face); continue; }
    const busy = 0.6 + rng() * 0.3;
    for (let s = T + 0.3 + rng() * 2.5; ;) {
      let u = rng(), kind = 'sedan';
      for (const [k, share] of STREET_MIX) { if (u < share) { kind = k; break; } u -= share; }
      const { length: len, width: wid } = DIMS[kind];
      if (s + len > L - T - 0.3) break;
      if (rng() > busy) { s += len + 0.8 + rng() * 1.5; continue; } // a free space
      // nudge forward (up to 4 m) to fit between whatever stands in the way: under the L, between its columns
      let at = null;
      for (let k = 0; k <= 8 && s + len <= L - T - 0.3 && !(at = fits(s, len, wid)); k++) s += 0.5;
      if (at) {
        const j = (rng() - 0.5) * 0.08, pick = STREET_PAINT[kind];
        ctx.parked.add(ctx, kind, pick[Math.floor(rng() * pick.length)], at.x + at.ox * j, at.z + at.oz * j, Math.atan2(at.dx * face, at.dz * face) + (rng() - 0.5) * 0.03);
        cars++;
      }
      s += len + 0.8 + rng() * 1.5; // bumper to bumper, with room to pull out
    }
  }
  return { bays, cars };
}

/**
 * A hotel's layby (the Congress Plaza Hotel's on Michigan): not a row of parked cars but a guest's car pulled right
 * up to the front of it, sometimes another waiting behind, the rest free to pull into. Dark hotel cars: black or
 * charcoal SUVs and sedans, now and then a silver one. Different each visit.
 */
function parkLayby(ctx, st, fits, face) {
  const L = st.line.length, T = st.t;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const kinds = [Math.random() < 0.7 ? 'suv' : 'sedan'];
  if (Math.random() < 0.55) kinds.push(Math.random() < 0.5 ? 'suv' : 'sedan');
  // the front of the layby: its far end if the traffic runs along the strip, else its start
  const fwd = face > 0, lo = T + 0.3, hi = L - T - 0.3;
  let at = fwd ? hi : lo, n = 0;
  for (const kind of kinds) {
    const len = parkedLength(kind), gap = Math.random() * (n ? 1.2 : 0.8);
    const s = fwd ? at - len - gap : at + gap; // (s: the car's end nearer the strip's start)
    if (s < lo || s + len > hi) break;
    const p = fits(s, len, DIMS[kind].width);
    if (!p) break;
    const paint = kind === 'suv' ? ['#2b2d38', '#2b2d38', '#3b3f52', '#c9ccd8'] : ['#2b2d38', '#3b3f52', '#3b3f52', '#c9ccd8'];
    ctx.parked.add(ctx, kind, pick(paint), p.x, p.z, Math.atan2(p.dx * face, p.dz * face));
    at = fwd ? s - 1.0 : s + len + 1.0; // (the next one waits a door's width behind)
    n++;
  }
  return n;
}

// --- drawing every parked car ------------------------------------------------------------------------------
/** The full model of a kind, built white, body + wheels in car space, lamps off. */
function fullGeometry(kind) {
  const m = buildCarModel(kind, '#ffffff');
  m.root.updateMatrixWorld(true);
  const parts = [];
  m.root.traverse((o) => {
    if (!o.isMesh || o.material !== vehicleMaterial()) return; // body shell + wheels (not the contact shadow, beams, brake lights)
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const lamp = g.getAttribute('lamp')?.array;
    if (lamp) for (let i = 0; i < lamp.length; i++) if (lamp[i] !== LAMP.head) lamp[i] = 0; // (headlights kept: they flash with an alarm after dark)
    parts.push(g);
  });
  return mergeGeometries(parts);
}
/** A low-poly model among the high-detail ones (a van): its own roughness / metalness / clearcoat per vertex, paint glossy. */
function withPbr(geo) {
  const paint = geo.getAttribute('paint').array, pbr = new Float32Array(paint.length * 3);
  for (let i = 0; i < paint.length; i++) pbr.set(paint[i] ? [0.4, 0.45, 1] : [0.6, 0, 0], i * 3);
  geo.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  return geo;
}
/** Tag the paintwork: the body panels are the pure greys (white, shaded) — everything else keeps its colour. */
function paintable(geo) {
  const c = geo.getAttribute('color'), paint = new Float32Array(c.count);
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i), g = c.getY(i), b = c.getZ(i);
    paint[i] = Math.abs(r - g) < 1e-4 && Math.abs(g - b) < 1e-4 ? 1 : 0;
  }
  geo.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
  return geo;
}

/** The soft dark patch under a parked car, as part of its model (it moves with the car when the car is shoved). */
function withPatch(geo, kind) {
  const { length, width } = DIMS[kind] ?? DIMS.sedan, hl = length * 0.53, hw = width * 0.56, y = 0.06;
  const quad = new THREE.BufferGeometry(), c = new THREE.Color('#5f5d82');
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-hw, y, hl, hw, y, hl, hw, y, -hl, -hw, y, hl, hw, y, -hl, -hw, y, -hl], 3));
  quad.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 1, 0]).flat(), 3));
  quad.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [c.r, c.g, c.b]).flat(), 3));
  quad.setAttribute('lamp', new THREE.Float32BufferAttribute(new Array(6).fill(0), 1));
  if (geo.getAttribute('paint')) quad.setAttribute('paint', new THREE.Float32BufferAttribute(new Array(6).fill(0), 1)); // (car-hq.js's own)
  if (geo.getAttribute('pbr')) quad.setAttribute('pbr', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [1, 0, 0]).flat(), 3)); // (matte, no clearcoat)
  const out = mergeGeometries([geo, quad]);
  geo.dispose();
  quad.dispose();
  return out;
}

/**
 * Four amber hazard lenses on the corners (lamp-tagged: dark until the car's alarm switches them on), and for the
 * stand-in its headlights too (the full model has its own), so an alarm's flashing reads down the street at night.
 */
function withHazards(geo, kind, standIn = false) {
  const pb = new PartBuilder(), AMBER = '#e89a2c', HEAD = '#fffbe6';
  if (kind === 'van' && HQ_ON) { // (car-heavy.js's van: over its amber lenses)
    for (const s of [-1, 1]) {
      pb.box(s * 1.0, 1.0, 2.86, 0.1, 0.14, 0.06, AMBER, LAMP.amber);
      pb.box(s * 1.08, 0.67, -2.87, 0.14, 0.12, 0.04, AMBER, LAMP.amber);
      if (standIn) pb.box(s * 0.82, 1.01, 2.84, 0.42, 0.2, 0.06, HEAD, LAMP.head);
    }
  } else if (kind === 'van') {
    for (const s of [-1, 1]) {
      pb.box(s * 1.06, 1.0, 2.8, 0.24, 0.22, 0.06, AMBER, LAMP.amber);
      pb.box(s * 1.15, 1.25, -2.84, 0.18, 0.26, 0.06, AMBER, LAMP.amber);
      if (standIn) pb.box(s * 0.75, 1.0, 2.79, 0.5, 0.26, 0.06, HEAD, LAMP.head);
    }
  } else if (kind === 'suv' || kind === 'pickup') {
    const { length: L, width: W } = DIMS[kind], suv = kind === 'suv';
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.08), suv ? 1.14 : 1.1, L / 2 + (suv ? 0.05 : 0.02), 0.18, 0.2, 0.1, AMBER, LAMP.amber); // over the indicators
      // across the foot of the tall tail lamps (the SUV's up its rear corners, the pickup's on the bed's)
      pb.box(s * (W / 2 - (suv ? 0.14 : 0.08)), suv ? 1.05 : 0.96, -L / 2 - (suv ? 0.08 : 0.04), suv ? 0.24 : 0.18, 0.16, 0.04, AMBER, LAMP.amber);
      if (standIn) pb.box(s * (W / 2 - (suv ? 0.38 : 0.3)), suv ? 1.14 : 1.1, L / 2 + 0.02, 0.46, 0.26, 0.1, HEAD, LAMP.head);
    }
  } else {
    const { length: L, width: W } = DIMS.sedan;
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.1), 1.0, L / 2 + 0.04, 0.24, 0.22, 0.14, AMBER, LAMP.amber); // over the indicators
      pb.box(s * (W / 2 - 0.1), 1.0, -L / 2 - 0.04, 0.24, 0.22, 0.14, AMBER, LAMP.amber); // outboard of the tail lights
      if (standIn) pb.box(s * (W / 2 - 0.42), 0.98, L / 2 - 0.02, 0.5, 0.26, 0.12, HEAD, LAMP.head);
    }
  }
  const lenses = pb.build().geometry, out = mergeGeometries([geo, lenses]);
  geo.dispose();
  lenses.dispose();
  return out;
}

// --- knocked about ------------------------------------------------------------------------------------------
// A parked car is static until something is about to reach it: the player (or a car sliding loose after a hit)
// coming within WAKE_R (+ a stretch for its speed) wakes it — its collider goes off and it joins the traffic as a
// `parked` car, so it takes hits exactly like the ambient crash wrecks (traffic.impulse / updateKnocked: shoved,
// spun, bouncing off walls and other cars, stopping where the hit leaves it). Once it has settled and nothing is
// near, it freezes again where it came to rest, solid. One left standing in a traffic lane stays in the traffic
// list as a still obstacle, so the traffic brakes and swerves round it rather than driving through it.
// Only the player's neighbourhood remembers the knocks: a shoved car goes back to its own bay (its own collider
// on again, the rest pose's one gone) once the player is HOME_R m from both spots and neither is in shot.
const WAKE = { sedan: { offsets: [1.45, 0, -1.45], r: 1.12, mass: 1 }, van: { offsets: [1.6, -0.2, -1.9], r: 1.2, mass: 1.6 }, suv: { offsets: [1.55, 0, -1.55], r: 1.16, mass: 1.5 }, pickup: { offsets: [1.65, -0.1, -1.75], r: 1.18, mass: 1.6 } };
const WAKE_R = 8, WAKE_LEAD = 0.35; // m, + s of travel at the mover's speed
const HOME_R = 150, HOME_EVERY = 0.5; // m, s
const GRID = 20, gkey = (i, j) => (i + 2048) * 4096 + (j + 2048);
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _Y = new THREE.Vector3(0, 1, 0);
// Car alarms: most parked cars have one. Any knock (a tap included: the shock sensor) sets it off for ALARM_S —
// hazards blinking (BLINK s on / off, every alarm in step; the headlights flash with them after dark) and the siren cycling its tones, heard out to EARSHOT m
// (audio/sfx.js plays the loudest one, panned to where it is). Another knock starts it over.
const ALARM_S = 25, ALARM_SHARE = 0.85, ALARM_TAP = 0.6, BLINK = [0.42, 0.38], EARSHOT = 170;
const BEAMS = 24; // most alarms flashing their headlights' beams on the road at once (per kind)
const _v4 = new THREE.Vector4(), _col = new THREE.Color();
const _fr = new THREE.Frustum(), _vp = new THREE.Matrix4(), _sph = new THREE.Sphere(), _box = { x0: 0, x1: 0, z0: 0, z1: 0, y1: 0 };
const CAR_TOP = 2.7, CAR_HALF = 3.1; // m: the tallest parked car (a van) and half the longest, plus a little

export class ParkedCars {
  constructor() {
    this.cars = [];
    this.cells = [];
    this.grid = new Map(); // 20 m squares → the frozen cars in them (who to wake)
    this.awake = []; // cars currently in the traffic list
    this.displaced = []; // cars shoved out of their bays (frozen or awake), until they go back to them
    this.homeClock = 0;
    this.traffic = null;
    this._src = [];
    this.alarms = []; // cars with their alarm going
    this.blink = 0;
    this.sound = { level: 0, pan: 0 };
  }

  /** A parked car at (x, z) facing yaw: drawn later (build), solid now. */
  add(ctx, kind, color, x, z, yaw) {
    const n = this.cars.length, armed = ((Math.imul(n + 1, 2654435761) >>> 0) % 1000) / 1000 < ALARM_SHARE;
    const c = { kind, color, x, z, yaw, hx: x, hz: z, hyaw: yaw, id: -1, lod: true, cell: null, col: null, bay: null, live: null, gk: 0, armed, alarm: 0, away: false, hidden: false };
    this.world = ctx.world;
    this.surface = ctx.surface;
    c.bay = c.col = ctx.world.addPolygon(this.ring(c.kind, x, z, yaw)); // (its own, kept: back on when it's home)
    this.cars.push(c);
    this.bin(c);
    return c;
  }

  ring(kind, x, z, yaw) {
    const { length, width } = DIMS[kind] ?? DIMS.sedan, hl = length / 2, hw = width / 2;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), p = (a, b) => [x + fx * a + fz * b, z + fz * a - fx * b];
    return [p(hl, hw), p(hl, -hw), p(-hl, -hw), p(-hl, hw)];
  }
  bin(c) {
    c.gk = gkey(Math.floor(c.x / GRID), Math.floor(c.z / GRID));
    (this.grid.get(c.gk) ?? this.grid.set(c.gk, []).get(c.gk)).push(c);
  }
  unbin(c) {
    const a = this.grid.get(c.gk), i = a ? a.indexOf(c) : -1;
    if (i >= 0) a.splice(i, 1);
  }
  place(c, x, y, z, rotation = null) {
    if (rotation) _q.setFromEuler(rotation);
    else _q.setFromAxisAngle(_Y, c.yaw);
    c.cell.bm.setMatrixAt(c.id, _m4.compose(_p.set(x, y, z), _q, _one));
    c.y = y;
  }

  /** Ground height under a car (street grade plus any lot / slab surface under it). */
  ground(x, z) {
    return groundAt(x, z) + (this.surface?.heightAt?.(x, z) ?? 0);
  }

  /** Show or hide a whole set of parked cars (the tailgate's event-day cars): their colliders go with them. */
  setHidden(cars, hidden) {
    for (const c of cars) {
      if (c.hidden === hidden) continue;
      c.hidden = hidden;
      if (c.col) c.col.off = hidden || !!c.live;
      if (!c.cell) continue;
      if (hidden) { _m4.makeScale(0, 0, 0); c.cell.bm.setMatrixAt(c.id, _m4); }
      else this.place(c, c.x, this.ground(c.x, c.z), c.z);
      this.show(c.cell, c);
    }
  }

  /** Draw a car only while it's over a pixel (c.vis) and the buildings don't hide it (c.occ). */
  show(cell, c) {
    const want = !c.hidden && c.vis !== false && !c.occ;
    if (c.shown === want) return;
    c.shown = want;
    cell.bm.setVisibleAt(c.id, want);
  }

  /** One BatchedMesh per CELL square (into ctx.dynamic), every car starting as the stand-in. */
  build(ctx) {
    if (!this.cars.length) return this;
    const kinds = [...new Set(this.cars.map((c) => c.kind))];
    // (the high-detail kinds bring their own hazard lenses and paint tags; a low-poly kind among them gets per-vertex pbr)
    // (with them every kind is welded and packed into bytes)
    const low = (g) => (HQ_ON ? packParked(withPbr(g)) : g);
    const geos = Object.fromEntries(kinds.map((k) => [k, isHQ(k)
      ? { full: packParked(withPatch(hqParkedGeometry(k, false), k)), lod: packParked(withPatch(hqParkedGeometry(k, true), k)) }
      : { full: low(paintable(withHazards(withPatch(fullGeometry(k), k), k))), lod: low(paintable(withHazards(withPatch(buildParkedLod(k, '#ffffff'), k), k, true))) }]));
    const vertsOf = (ks) => ks.reduce((n, k) => n + geos[k].full.getAttribute('position').count + geos[k].lod.getAttribute('position').count, 0);
    const indicesOf = (ks) => (HQ_ON ? ks.reduce((n, k) => n + geos[k].full.index.count + geos[k].lod.index.count, 0) : 0);
    const squares = new Map();
    for (const c of this.cars) {
      const k = `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`;
      (squares.get(k) ?? squares.set(k, []).get(k)).push(c);
    }
    const mat = HQ_ON ? parkedHQMaterial() : parkedCarMaterial(), col = new THREE.Color();
    // every square draws from the one set of models (each had its own copy, half a MB in the page and again on the
    // graphics card, eighty times over): the first batch takes them in, the rest are handed its geometry and its list
    // of what's where in it
    let models = null, ids = null;
    for (const cars of squares.values()) {
      const bm = new THREE.BatchedMesh(cars.length, vertsOf(kinds), indicesOf(kinds), mat);
      if (!models) {
        models = bm;
        ids = Object.fromEntries(kinds.map((k) => [k, { full: bm.addGeometry(geos[k].full), lod: bm.addGeometry(geos[k].lod) }]));
        // (the models' own bounds are worked out first: nothing reads their vertices after they're uploaded)
        for (const { full, lod } of Object.values(ids)) for (const id of [full, lod]) { bm.getBoundingBoxAt(id, _bb); bm.getBoundingSphereAt(id, _bs); }
        for (const a of [...Object.values(bm.geometry.attributes), bm.geometry.index]) a?.onUpload(dropWhenUploaded);
      } else {
        bm.geometry.dispose();
        bm.geometry = models.geometry;
        for (const k of ['_geometryInfo', '_geometryCount', '_nextVertexStart', '_nextIndexStart', '_geometryInitialized']) bm[k] = models[k];
      }
      const cell = { bm, ids, cars, cx: 0, cy: 0, cz: 0, r: 0, far: true };
      for (const c of cars) {
        c.id = bm.addInstance(ids[c.kind].lod);
        c.cell = cell;
        this.place(c, c.x, this.ground(c.x, c.z), c.z);
        col.set(c.color);
        bm.setColorAt(c.id, _v4.set(col.r, col.g, col.b, 0)); // (alpha: lamps off)
        cell.cx += c.x / cars.length;
        cell.cz += c.z / cars.length;
        cell.cy += c.y / cars.length;
      }
      // (room in the bounds for a car shoved out of its square)
      cell.r = Math.max(...cars.map((c) => Math.hypot(c.x - cell.cx, c.z - cell.cz))) + 24;
      bm.sortObjects = false; // opaque: no need to sort thousands of cars every frame
      bm.perObjectFrustumCulled = true;
      bm.castShadow = true;
      // (the sun's shadow pass draws only the cars inside the shadow line: the ones past it, though drawn, are left
      // out of it for that pass alone — the batch builds each pass's draw list from its cars' visibility)
      cell.noCast = [];
      bm.onBeforeShadow = function (...args) {
        const off = cell.noCast;
        for (const c of off) if (c.shown) this.setVisibleAt(c.id, false);
        _shadowPass.apply(this, args);
        for (const c of off) if (c.shown) this.setVisibleAt(c.id, true);
      };
      bm.receiveShadow = true;
      bm.name = 'parked-cars';
      bm.computeBoundingBox();
      bm.computeBoundingSphere();
      bm.boundingSphere.radius += 20;
      bm.userData.far = { low: true, pad: 24 }; // a square of them past the fog, below the eye: not drawn (draw-distance.js)
      (ctx.dynamic ??= []).push(bm);
      this.cells.push(cell);
    }
    for (const g of Object.values(geos)) { g.full.dispose(); g.lod.dispose(); }
    // the headlights' beams on the road ahead, for the cars whose alarm is flashing them after dark (the traffic's
    // own stepped fans, on a material that flashes with the alarms): only drawn while one is lit
    this.beams = Object.fromEntries(kinds.map((k) => {
      const { length, width } = DIMS[k] ?? DIMS.sedan, m = new THREE.InstancedMesh(beamGeometry(length, width), parkedBeamMaterial(), BEAMS);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false; // (a handful at most, moving with the cars)
      m.renderOrder = 2;
      m.name = 'parked-beams';
      (ctx.dynamic ??= []).push(m);
      return [k, m];
    }));
    return this;
  }

  /**
   * Every frame: the full model for the cars near the camera, the stand-in for the rest, and none at all once a
   * car is under a pixel tall (only when the camera has moved); then none the buildings hide (occlude). `view`: the
   * draw distance (draw-distance.js, updated this frame): minAngle (radians a pixel spans), occlusion, shadowNear.
   */
  update(camera, view = null) {
    this.sizeUp(camera, view?.minAngle ?? 0);
    this.occlude(camera, view);
  }

  /** Under a pixel tall: not drawn; near: the full model, else the stand-in (only once the camera has moved). */
  sizeUp(camera, minAngle) {
    const e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14];
    if (this._x != null && Math.abs(x - this._x) + Math.abs(y - this._y) + Math.abs(z - this._z) < 3 && minAngle === this._px) return;
    this._x = x; this._y = y; this._z = z; this._px = minAngle;
    const seen = minAngle > 0 ? SEEN / minAngle : Infinity; // m: farther than this a car is under a pixel tall
    for (const cell of this.cells) {
      const d = Math.hypot(cell.cx - x, cell.cz - z);
      const want = d + cell.r < seen ? 1 : d - cell.r > seen ? 0 : -1; // all / none / car by car
      if (want >= 0 && cell.seen === want) continue;
      cell.seen = want;
      for (const c of cell.cars) {
        const vis = want >= 0 ? want === 1 : Math.hypot(c.x - x, c.z - z) < seen;
        if (c.vis !== vis) { c.vis = vis; this.show(cell, c); }
      }
    }
    const R = HQ_ON ? carRanges() : null, [out, back] = R ? R.parkedLod : [LOD_FAR, LOD_NEAR];
    const [shOut, shBack] = R ? R.parkedShadow : [Infinity, Infinity]; // (?hq=0: every car casts, as before)
    for (const cell of this.cells) {
      const dc = Math.hypot(cell.cx - x, cell.cz - z) - cell.r, far = dc > out, dark = dc > shOut; // (the whole square)
      cell.bm.castShadow = !dark;
      if (far && cell.far && dark && cell.dark) continue;
      cell.far = far;
      cell.dark = dark;
      cell.noCast.length = 0;
      for (const c of cell.cars) {
        const d = Math.hypot(c.x - x, y, c.z - z);
        const lod = far || (c.lod ? d > back : d > out); // (each with its gap: no flicker on the line)
        if (lod !== c.lod) {
          cell.bm.setGeometryIdAt(c.id, lod ? cell.ids[c.kind].lod : cell.ids[c.kind].full);
          c.lod = lod;
        }
        c.cast = !dark && (c.cast === false ? d < shBack : d < shOut);
        if (!c.cast) cell.noCast.push(c);
      }
    }
  }

  /**
   * Every frame: a car on screen that the buildings hide (occlusion.js) isn't drawn — only past the shadow line
   * (carRanges().parkedShadow), where it no longer casts, so no shadow goes with it. Cars off screen keep what they had (the batch skips
   * them itself) until they're back in view.
   */
  occlude(camera, view) {
    const occ = view?.occlusion?.ready ? view.occlusion : null;
    if (!occ) { // (under the decks, or switched off: every car back)
      if (this.anyOcc) for (const cell of this.cells) for (const c of cell.cars) if (c.occ) { c.occ = false; this.show(cell, c); }
      this.anyOcc = false;
      this.occluded = 0;
      return;
    }
    // (nearer than the shadow line a hidden car's shadow could still fall in view: those are always drawn)
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], near = HQ_ON ? carRanges().parkedShadow[0] : view.shadowNear ?? 140;
    _fr.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const P = _fr.planes;
    let n = 0;
    for (const cell of this.cells) {
      if (cell.seen === 0) continue; // (all under a pixel: none drawn)
      _sph.center.set(cell.cx, cell.cy + 1, cell.cz);
      _sph.radius = cell.r;
      if (!_fr.intersectsSphere(_sph)) continue;
      const allNear = Math.hypot(cell.cx - x, cell.cz - z) + cell.r <= near;
      for (const c of cell.cars) {
        let hide = false;
        if (!allNear && c.vis !== false && Math.hypot(c.x - x, c.z - z) > near) {
          const cy = c.y + CAR_TOP / 2;
          let inView = true;
          for (let k = 0; k < 6 && inView; k++) {
            const nv = P[k].normal;
            inView = nv.x * c.x + nv.y * cy + nv.z * c.z + P[k].constant >= -(Math.abs(nv.x) * CAR_HALF + Math.abs(nv.y) * CAR_TOP / 2 + Math.abs(nv.z) * CAR_HALF);
          }
          if (!inView) continue; // (as it was, till it's back in view)
          _box.x0 = c.x - CAR_HALF; _box.x1 = c.x + CAR_HALF; _box.z0 = c.z - CAR_HALF; _box.z1 = c.z + CAR_HALF; _box.y1 = c.y + CAR_TOP;
          hide = occ.hidden(_box);
        }
        if (hide) n++;
        if (hide === !!c.occ) continue;
        c.occ = hide;
        if (hide) this.anyOcc = true;
        this.show(cell, c);
      }
    }
    this.occluded = n; // (hidden in view this frame: for the dev console)
  }

  /** Hook up to the traffic (after traffic.init): the lanes a shoved car may come to rest in. */
  attach(traffic, map) {
    this.traffic = traffic;
    this.lanes = new Map();
    const C = 40;
    for (const e of map.edges) {
      if (!e.ai || e.minor || e.prof || e.layer || e.lvl) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], s = { ax, az, bx, bz, hw: e.w / 2 };
        for (let gi = Math.floor((Math.min(ax, bx) - s.hw) / C); gi <= Math.floor((Math.max(ax, bx) + s.hw) / C); gi++)
          for (let gj = Math.floor((Math.min(az, bz) - s.hw) / C); gj <= Math.floor((Math.max(az, bz) + s.hw) / C); gj++) {
            const k = gkey(gi, gj);
            (this.lanes.get(k) ?? this.lanes.set(k, []).get(k)).push(s);
          }
      }
    }
    this.laneCell = C;
  }

  /** Is any of a car at (x, z, yaw) out in a street's carriageway (not its bay, the lot or the sidewalk)? */
  inLane(kind, x, z, yaw) {
    const { length, width } = DIMS[kind] ?? DIMS.sedan, hl = length / 2 - 0.3, hw = width / 2 - 0.2, fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const [a, b] of [[0, 0], [hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) {
      const px = x + fx * a + fz * b, pz = z + fz * a - fx * b;
      for (const s of this.lanes.get(gkey(Math.floor(px / this.laneCell), Math.floor(pz / this.laneCell))) ?? []) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(px - s.ax - dx * t, pz - s.az - dz * t) < s.hw - 0.3) return true;
      }
    }
    return false;
  }

  /**
   * Every frame, after the traffic has moved: draw the awake cars where the physics has them, freeze the ones
   * that have settled with nothing near, and wake the ones the player (or a sliding car) is about to reach.
   */
  step(dt, player) {
    const T = this.traffic;
    if (!T || !this.cars.length) return;
    const src = this._src;
    let n = 0;
    const push = (x, z, r) => { const s = src[n] ?? (src[n] = {}); s.x = x; s.z = z; s.r = r; n++; };
    if (Math.abs(player.elev ?? 0) < 2) push(player.pos.x, player.pos.z, WAKE_R + Math.abs(player.speed ?? 0) * WAKE_LEAD);
    for (const o of T.cars) {
      const k = o.knock;
      if (!k || Math.abs(o.elev ?? 0) > 2) continue;
      const v = Math.hypot(k.vx, k.vz);
      if (v > 0.5) push(k.x, k.z, WAKE_R - 2 + v * WAKE_LEAD);
    }
    const near = (x, z, pad) => { for (let i = 0; i < n; i++) if (Math.hypot(src[i].x - x, src[i].z - z) < src[i].r + pad) return true; return false; };
    for (let i = this.awake.length - 1; i >= 0; i--) {
      const c = this.awake[i], car = c.live, k = car.knock;
      if (k && !(c.blocking && k.still > c.blockStill)) {
        const r = car.model.root;
        this.place(c, r.position.x, r.position.y, r.position.z, r.rotation);
        c.x = r.position.x;
        c.z = r.position.z;
      }
      if (k && k.still < 1.6) { c.blocking = false; continue; } // still sliding / just stopped
      if (c.blocking && k && k.still > c.blockStill) continue; // standing in a lane: an obstacle for the traffic
      if (near(car.pos.x, car.pos.z, 6)) continue;
      this.freeze(c, i);
    }
    for (let i = 0; i < n; i++) this.wakeAround(src[i].x, src[i].z, src[i].r);
    if (this.displaced.length && (this.homeClock -= dt) <= 0) { this.homeClock = HOME_EVERY; this.sendHome(player); }
    // the alarms: run down, blink the hazards, and find the loudest one for the sound
    let level = 0, lx = 0, lz = 0;
    for (let i = this.alarms.length - 1; i >= 0; i--) {
      const c = this.alarms[i];
      c.alarm -= dt;
      if (c.alarm <= 0) { this.lamps(c, false); this.alarms.splice(i, 1); continue; }
      const v = Math.max(0, 1 - Math.hypot(c.x - player.pos.x, c.z - player.pos.z) / EARSHOT) ** 1.6 * Math.min(1, c.alarm / 1.5); // (a quick fade as it gives up)
      if (v > level) { level = v; lx = c.x; lz = c.z; }
    }
    this.blink = this.alarms.length ? (this.blink + dt) % (BLINK[0] + BLINK[1]) : 0;
    parkedHazard.value = this.alarms.length && this.blink < BLINK[0] ? 1 : 0;
    parkedHead.value = parkedHazard.value * lampLevels.head.value; // the headlights flash with them once it's dark
    const lit = parkedHead.value > 0.01;
    for (const k in this.beams ?? {}) { this.beams[k].count = 0; this.beams[k].visible = lit; }
    if (lit) {
      for (const c of this.alarms) {
        const m = this.beams[c.kind];
        if (!m || m.count >= BEAMS) continue;
        const r = c.live?.model.root;
        if (r) _q.setFromEuler(r.rotation);
        else _q.setFromAxisAngle(_Y, c.yaw);
        m.setMatrixAt(m.count++, _m4.compose(r ? _p.copy(r.position) : _p.set(c.x, groundAt(c.x, c.z), c.z), _q, _one));
      }
      for (const k in this.beams) this.beams[k].instanceMatrix.needsUpdate = true;
    }
    this.sound.level = level;
    this.sound.x = lx;
    this.sound.z = lz;
  }

  /** The loudest alarm in earshot, for the sound: level 0…1 and pan −1 (left) … 1 (right) from the camera. */
  alarmSound(camera) {
    const S = this.sound;
    if (!S.level) { S.pan = 0; return S; }
    const e = camera.matrixWorld.elements, dx = S.x - e[12], dz = S.z - e[14], d = Math.hypot(dx, dz) || 1;
    const rx = e[0], rz = e[2], rl = Math.hypot(rx, rz) || 1; // the camera's right, on the ground
    S.pan = Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / (d * rl)) * 0.8));
    return S;
  }

  /** Set a car's alarm off (or start it over): hazards blinking, the siren going. */
  trigger(c) {
    if (!c.armed || !c.cell) return;
    if (c.alarm <= 0) { this.alarms.push(c); this.lamps(c, true); }
    c.alarm = ALARM_S;
  }

  /** Switch a car's lamps (its hazard lenses) on / off: the alpha of its batch colour. */
  lamps(c, on) {
    _col.set(c.color);
    c.cell.bm.setColorAt(c.id, _v4.set(_col.r, _col.g, _col.b, on ? 1 : 0));
  }

  wakeAround(x, z, r) {
    for (let gi = Math.floor((x - r) / GRID); gi <= Math.floor((x + r) / GRID); gi++)
      for (let gj = Math.floor((z - r) / GRID); gj <= Math.floor((z + r) / GRID); gj++)
        for (const c of this.grid.get(gkey(gi, gj)) ?? []) if (!c.live && !c.hidden && Math.hypot(c.x - x, c.z - z) < r + 3) this.wake(c);
  }

  wake(c) {
    const W = WAKE[c.kind] ?? WAKE.sedan, { length, width } = DIMS[c.kind] ?? DIMS.sedan;
    c.col.off = true;
    const root = new THREE.Object3D(); // (never in the scene: the batch draws it, from this pose)
    root.position.set(c.x, this.ground(c.x, c.z), c.z);
    root.rotation.order = 'YXZ';
    root.rotation.y = c.yaw;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    c.live = {
      id: `kerb-${c.kind}`, kind: c.kind, parked: true, kerb: true, model: { root, brake: { visible: false }, length, width },
      half: length / 2, offsets: W.offsets, mass: W.mass, elev: 0, caught: false, path: null, speed: 0, yaw: c.yaw,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x: c.x, z: c.z, dx: fx, dz: fz }, circles: W.offsets.map((o) => ({ x: c.x + fx * o, z: c.z + fz * o, r: W.r })),
    };
    c.live.onHit = (mag) => { if (mag > ALARM_TAP) this.trigger(c); }; // the shock sensor
    c.wx = c.x; c.wz = c.z; c.blocking = false;
    this.awake.push(c);
    this.traffic.cars.push(c.live);
  }

  freeze(c, i) {
    const car = c.live, k = car.knock;
    const x = k ? k.x : c.wx, z = k ? k.z : c.wz, yaw = k ? k.yaw : c.yaw;
    const moved = Math.hypot(x - c.wx, z - c.wz) > 0.25 || Math.abs(Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw))) > 0.05;
    if (moved && !c.away) { c.away = true; this.displaced.push(c); }
    if (moved && this.inLane(c.kind, x, z, yaw)) { c.blocking = true; c.blockStill = k.still; return; } // stays in the traffic list
    const at = this.traffic.cars.indexOf(car);
    if (at >= 0) this.traffic.cars.splice(at, 1);
    this.awake.splice(i, 1);
    c.live = null;
    c.blocking = false;
    if (moved) { // solid again where it came to rest (the pose the batch already shows)
      this.unbin(c);
      c.x = x; c.z = z; c.yaw = yaw;
      this.bin(c);
      if (c.col !== c.bay) this.world.remove(c.col); // (the last rest pose's: one collider per car, never a pile)
      c.col = this.world.addPolygon(this.ring(c.kind, x, z, yaw));
    } else { // barely touched: back exactly where it was parked
      c.x = c.wx; c.z = c.wz;
      this.place(c, c.x, this.ground(c.x, c.z), c.z);
      c.col.off = false;
    }
  }

  /**
   * The shoved cars the player has left behind go back to their own bays: HOME_R m from both spots, neither in
   * shot (no car vanishing or appearing in view), and nothing standing in the bay since.
   */
  sendHome(player) {
    const px = player.pos.x, pz = player.pos.z, sight = this.traffic.sight;
    for (let i = this.displaced.length - 1; i >= 0; i--) {
      const c = this.displaced[i];
      if (c.live && !c.blocking) continue; // still sliding, or about to freeze
      if (Math.hypot(c.x - px, c.z - pz) < HOME_R || Math.hypot(c.hx - px, c.hz - pz) < HOME_R) continue;
      if (sight?.sees(c.x, c.z) || sight?.sees(c.hx, c.hz)) continue;
      if (this.bayTaken(c)) continue;
      this.home(c);
      this.displaced.splice(i, 1);
    }
  }

  /** Is anything (another shoved parked car, a traffic car, an event's wreck) standing in c's bay? */
  bayTaken(c) {
    const W = WAKE[c.kind] ?? WAKE.sedan, fx = Math.sin(c.hyaw), fz = Math.cos(c.hyaw);
    const hit = (x, z, r) => W.offsets.some((o) => Math.hypot(c.hx + fx * o - x, c.hz + fz * o - z) < W.r + r - 0.1);
    for (const o of this.displaced) {
      if (o === c || o.live) continue; // (an awake one is in the traffic list, below)
      const V = WAKE[o.kind] ?? WAKE.sedan, ox = Math.sin(o.yaw), oz = Math.cos(o.yaw);
      if (Math.hypot(o.x - c.hx, o.z - c.hz) < 9 && V.offsets.some((d) => hit(o.x + ox * d, o.z + oz * d, V.r))) return true;
    }
    for (const o of this.traffic.cars) {
      if (o === c.live || Math.abs(o.pos.x - c.hx) > 12 || Math.abs(o.pos.z - c.hz) > 12) continue;
      if (o.circles.some((q) => hit(q.x, q.z, q.r))) return true;
    }
    return false;
  }

  /** Back in its own bay, as parked: out of the traffic, its own collider on, the alarm off. */
  home(c) {
    if (c.live) {
      const at = this.traffic.cars.indexOf(c.live), i = this.awake.indexOf(c);
      if (at >= 0) this.traffic.cars.splice(at, 1);
      if (i >= 0) this.awake.splice(i, 1);
      c.live = null;
      c.blocking = false;
    }
    if (c.col !== c.bay) { this.world.remove(c.col); c.col = c.bay; }
    c.bay.off = false;
    this.unbin(c);
    c.x = c.hx; c.z = c.hz; c.yaw = c.hyaw;
    this.bin(c);
    this.place(c, c.x, this.ground(c.x, c.z), c.z);
    if (c.alarm > 0) {
      c.alarm = 0;
      this.lamps(c, false);
      const j = this.alarms.indexOf(c);
      if (j >= 0) this.alarms.splice(j, 1);
    }
    c.away = false;
  }

  get count() { return this.cars.length; }
}
