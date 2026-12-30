// winter.js — December to February on the Chicago calendar (preview with ?month=1):
//   • Snow: sidewalks, plazas, lawns and parks go matte off-white (the paving and mowing patterns swap for
//     soft drifts), the streets are plowed and salted (a pale weathered grey, salt blooms), flat roofs carry snow, trees are frosted, planters
//     wear snow caps (riverwalk.js / street-dining.js).
//   • Tire tracks: the player's rear wheels — and the cars near you — print darker tracks on snow-covered
//     surfaces (sidewalks, plazas, park decks), never on the plowed asphalt. They
//     live in one ring buffer (an InstancedMesh of 1800 marks; the oldest are overwritten), so driving all
//     day never adds a draw call.
//   • One Streets & Sanitation salt / plow truck works the main routes (plow-patrol.js), on the flatbed pipe
//     truck's schedule: one at a time, out about one time in five. Amber beacons flashing.
//   • "Dibs": folding chairs (and the odd bucket or cone) holding shovelled-out curb spots in the street
//     parking bays of the residential and side streets — a dark cleared patch of asphalt between two little
//     snowbanks, taking the place where a parked car would usually stand.
// No lights; the beacons glow through the vehicle lamp channels.
import * as THREE from 'three';
import { PALETTE, lampLevels, surfaceRemap } from './materials.js';
import { WINTER } from './calendar.js';
import { InstanceKit } from './street-dining.js';
import { PartBuilder } from './car.js';
import { drapeY } from './terrain.js';
import { mulberry32, SLAB_H } from './mapData.js';
import { PlowPatrol } from './plow-patrol.js';

export { WINTER };
export const SNOW = '#eef0f6';
const SLUSH = '#a3a4ac', CLEARED = '#8a8b95', TRACK = '#73747f'; // plowed and salted: Chicago's pale weathered grey (the salt blooms: materials.js wetAsphalt)

/** Before anything is built: snow on the ground, slush on the streets, snow on the flat roofs, frosted trees. */
export function applyWinterLook(families) {
  if (!WINTER) return;
  Object.assign(PALETTE, {
    grass: SNOW, sidewalk: '#e4e6ee', plaza: '#e8eaf1', path: '#eceef4', curb: '#f4f5fa',
    asphalt: SLUSH, asphaltDark: '#999aa3',
    leaf: '#c3cfb6', leaf2: '#adbea0', pine: '#7f9f74', // frosted greenery
    leafShade: '#9aad91', leafSun: '#d5dfc9',
  });
  surfaceRemap.asphalt = 'wetAsphalt';
  surfaceRemap.lawn = 'snow';
  surfaceRemap.paving = 'snow';
  for (const f of Object.values(families)) f.roof = '#e9ebf2';
}

/** Per-frame winter: the tire tracks and the plows' flashing beacons. */
export class Winter {
  constructor(scene, traffic, city) {
    this.clock = 0;
    this.tracks = WINTER ? new TireTracks(scene, city?.surface) : null;
    this.patrol = WINTER ? new PlowPatrol({ traffic, city }) : null;
  }

  update(dt, player, traffic) {
    if (!WINTER) return;
    this.clock += dt;
    const t = (this.clock * 2.6) % 1;
    lampLevels.amber.value = t < 0.18 || (t > 0.32 && t < 0.5) ? 1 : 0.12; // double-flash beacons
    this.tracks.update(player, traffic);
    this.patrol.update(dt, player);
  }
}

/** Tire tracks in the slush: a ring buffer of flat dark marks, one draw call however far you drive. */
class TireTracks {
  constructor(scene, surface, cap = 1800) {
    this.cap = cap;
    this.surface = surface;
    const geo = new THREE.PlaneGeometry(0.42, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5); // along +z, 0 → 1
    const mat = new THREE.MeshBasicMaterial({ color: TRACK, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.frustumCulled = false; // marks are everywhere you've been: one cheap draw, no bounds to keep
    this.mesh.name = 'tire-tracks';
    scene.add(this.mesh);
    this.next = 0;
    this.mesh.count = 0; // (only the slots laid so far are drawn: `filled`)
    this.filled = 0;
    this.last = new Map(); // wheel key → [x, y, z] of its previous mark
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** True on a raised, snow-covered surface (sidewalk, plaza, park deck) — not on the asphalt. */
  snowy(x, z) {
    return (this.surface ? this.surface.heightAt(x, z) : 0) >= SLAB_H - 0.01;
  }

  /** A wheel at (x, y, z): lay a mark from its last spot once it has moved `step` metres. */
  wheel(key, x, y, z, step) {
    if (!this.snowy(x, z)) { this.last.delete(key); return; } // no tracks on plowed asphalt
    const prev = this.last.get(key);
    if (!prev) { this.last.set(key, [x, y, z]); return; }
    const dx = x - prev[0], dz = z - prev[2], d = Math.hypot(dx, dz);
    if (d < step) return;
    if (d < 6 && Math.abs(y - prev[1]) < 0.6) { // (not after a reset / a jump between levels)
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      this._m.compose(this._p.set(prev[0], (prev[1] + y) / 2 + 0.035, prev[2]), this._q.setFromAxisAngle(this._up, Math.atan2(dx, dz)), this._s.set(1, 1, d));
      this.mesh.setMatrixAt(i, this._m);
      this.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
      this.dirty = true;
      if (i >= this.filled) this.mesh.count = this.filled = i + 1;
    }
    this.last.set(key, [x, y, z]);
  }

  update(player, traffic) {
    this.dirty = false;
    this.mesh.instanceMatrix.clearUpdateRanges();
    // the player's rear wheels
    const m = player.model, fx = Math.sin(player.heading), fz = Math.cos(player.heading), rx = fz, rz = -fx;
    if (Math.abs(player.speed) > 0.4) {
      const y = m.root.position.y, back = -(m.wheelZ ?? 1.5), side = m.wheelX ?? 1.06;
      for (const s of [-1, 1]) this.wheel(`p${s}`, player.pos.x + fx * back + rx * side * s, y, player.pos.z + fz * back + rz * side * s, 0.8);
    }
    // traffic near you (marks every 1.4 m)
    for (const c of traffic?.cars ?? []) {
      if (!c.path || !c.model.root.visible || Math.abs(c.pos.x - player.pos.x) > 70 || Math.abs(c.pos.z - player.pos.z) > 70) { this.last.delete(`c${c.id}-1`); this.last.delete(`c${c.id}1`); continue; }
      const y = c.model.root.position.y, back = -(c.model.wheelZ ?? 1.5), side = c.model.wheelX ?? 1.06, crx = c.pos.dz, crz = -c.pos.dx;
      for (const s of [-1, 1]) this.wheel(`c${c.id}${s}`, c.pos.x + c.pos.dx * back + crx * side * s, y, c.pos.z + c.pos.dz * back + crz * side * s, 1.4);
    }
    if (this.dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// --- "Dibs" ---------------------------------------------------------------------------------------------
/** A folding chair (local +z = the way it faces); white parts take the instance colour. */
function foldingChair() {
  const pb = new PartBuilder();
  pb.box(0, 0.45, 0, 0.44, 0.04, 0.42, '#ffffff'); // seat
  pb.box(0, 0.74, -0.21, 0.44, 0.34, 0.04, '#ffffff'); // back
  for (const s of [-1, 1]) {
    pb.box(s * 0.2, 0.42, -0.2, 0.035, 0.84, 0.035, '#4a4c56'); // back legs
    pb.box(s * 0.2, 0.22, 0.18, 0.035, 0.44, 0.035, '#4a4c56'); // front legs
    pb.box(s * 0.2, 0.12, 0, 0.03, 0.03, 0.42, '#4a4c56');
  }
  return pb.build().geometry;
}
function bucket() {
  const pb = new PartBuilder();
  pb.box(0, 0.22, 0, 0.32, 0.44, 0.32, '#ffffff');
  pb.box(0, 0.46, 0, 0.34, 0.04, 0.34, '#ffffff');
  return pb.build().geometry;
}
function cone() {
  const pb = new PartBuilder();
  pb.box(0, 0.02, 0, 0.42, 0.04, 0.42, '#ff6a1a');
  pb.box(0, 0.25, 0, 0.22, 0.42, 0.22, '#ff6a1a');
  pb.box(0, 0.3, 0, 0.24, 0.08, 0.24, '#f4f4f0');
  pb.box(0, 0.5, 0, 0.1, 0.1, 0.1, '#ff6a1a');
  return pb.build().geometry;
}
/** The shovelled-out spot: a dark rectangle of cleared asphalt (local z along the curb). */
function clearedPatch() {
  const pb = new PartBuilder();
  pb.box(0, 0.015, 0, 2.3, 0.03, 5.6, CLEARED);
  return pb.build().geometry;
}
/** A heaped snowbank (a few overlapping blocks), shovelled off the spot. */
function snowbank() {
  const pb = new PartBuilder();
  pb.box(0, 0.22, 0, 1.9, 0.44, 0.9, SNOW);
  pb.box(-0.3, 0.5, 0.05, 1.1, 0.24, 0.6, SNOW);
  pb.box(0.45, 0.42, -0.1, 0.7, 0.2, 0.5, '#e2e5ee');
  return pb.build().geometry;
}

/**
 * Dibs: in the street parking bays of the residential and side streets, now and then a car-sized spot shovelled
 * clear with a chair (or a bucket, or a cone) standing in it to hold it. The spot sits where a parked car would
 * stand (tucked against the curb, along the bay), and the parked cars leave it empty. Instanced: one draw call
 * per kind per chunk.
 */
export function buildDibs(ctx) {
  if (!WINTER) return null;
  const { map, world, surface } = ctx, rng = mulberry32(2011);
  const kit = new InstanceKit('dibs', 420);
  kit.define('chair', foldingChair()).define('bucket', bucket()).define('cone', cone()).define('patch', clearedPatch(), { shadow: false }).define('bank', snowbank());
  const CHAIRS = ['#c8323c', '#2f6fd6', '#e0b33a', '#7a7f8c', '#2f7a4a', '#f4f2ec', '#7b4a32'];
  const stops = ctx.busStops ?? [], t = {}, spots = [];
  for (const st of map.kerbStrips ?? []) {
    const e = st.edge, sd = st.sd, L = st.line.length, T = st.t, D = st.d;
    if (e.closed || e.br || !/^(residential|unclassified|tertiary)$/.test(e.cls ?? '') || ctx.decks?.byEdge?.get(e)) continue;
    const odds = e.cls === 'tertiary' ? 0.06 : 0.2;
    const myStops = stops.filter((b) => b.edge === e.id && (b.dir ?? 1) === sd);
    for (let s = T + 4; s <= L - T - 4; s += 26) {
      if (rng() > odds) continue;
      st.line.sample(s, t);
      const ox = -t.dz * sd, oz = t.dx * sd; // out from the road, toward the curb
      const lat = D - 0.12 - 1.15, x = t.x + ox * lat, z = t.z + oz * lat; // where a parked car would sit
      if (spots.some((p) => Math.hypot(p[0] - x, p[1] - z) < 18) || world.hits(x, z, 1.4)) continue;
      // the whole spot must be on the bay's asphalt and clear of bus stops and solid things
      let ok = true;
      for (const a of [-2.6, 0, 2.6]) {
        const ax = x + t.dx * a, az = z + t.dz * a;
        if (world.hits(ax, az, 1.0) || ctx.cleared?.(ax, az) || myStops.some((b) => Math.hypot(b.x - ax, b.z - az) < 15)) { ok = false; break; }
        for (const l of [-1.05, 1.05]) if (surface.heightAt(ax + ox * l, az + oz * l) > SLAB_H - 0.06) { ok = false; break; }
        if (!ok) break;
      }
      if (!ok) continue;
      spots.push([x, z]);
      const rot = Math.atan2(t.dx, t.dz), y = drapeY(x, 0, z);
      kit.add('patch', x, y, z, rot);
      for (const a of [-2.95, 2.95]) { const bx = x + t.dx * a + ox * 0.2, bz = z + t.dz * a + oz * 0.2; kit.add('bank', bx, drapeY(bx, 0, bz), bz, rot + Math.PI / 2 + (rng() - 0.5) * 0.3); }
      // the chair faces the street (it's saying: mine)
      const holder = rng(), face = Math.atan2(-ox, -oz) + (rng() - 0.5) * 0.6, hx = x + ox * 0.35, hz = z + oz * 0.35;
      if (holder < 0.72) kit.add('chair', hx, drapeY(hx, 0, hz), hz, face, { color: CHAIRS[Math.floor(rng() * CHAIRS.length)] });
      else if (holder < 0.88) kit.add('bucket', hx, drapeY(hx, 0, hz), hz, face, { color: ['#ff8414', '#f4f2ec', '#2f6fd6'][Math.floor(rng() * 3)] });
      else kit.add('cone', hx, drapeY(hx, 0, hz), hz, face);
      world.addCircle(hx, hz, 0.35);
    }
  }
  kit.build(ctx);
  ctx.dibsSpots = spots; // the parked cars leave these spaces empty
  return { spots: spots.length };
}
