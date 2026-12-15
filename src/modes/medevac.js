// medevac.js — Medevac: the player drives the CFD ambulance through a fixed 5-call-out shift. Calls come in
// for medical emergencies anywhere in the city — someone down on the sidewalk, a patient by a building
// entrance, or a crash with the driver beside the smoking car — marked by a pulsing Star of Life beacon.
// Pull up and stop: the rear doors swing open, two EMTs carry the stretcher out, load the patient and walk
// back in, the doors shut (about 3½ s, driving locked, "Loading Patient…" on the HUD). Then it's a run to
// the nearest hospital's glowing drop-off bay (Northwestern Memorial or County General in Streeterville,
// or South Loop Medical in the South Loop) with no clock — instead a Patient Stability meter: it ebbs slowly
// on its own and drops for sliding, slamming the pedals, the handbrake and (sharply) every crash. Hit 0% and
// the patient is lost (a heavy score penalty). Stop in the bay and two of the hospital's EMTs come out with
// a stretcher, take the patient off and wheel them inside; the delivery scores the health you kept and how
// quickly you beat par. The score belongs to the shift (it resets each shift); after the fifth call-out the
// shift summary shows it. Saved / lost totals and the best shift are kept between visits.
//
// Figures, stretcher, beacon and bay are a handful of small meshes on the shared vehicle toon material;
// glows are emissive lamp tags / unlit materials. Smoke is a tiny instanced pool. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, vehicleMaterial, getGradientMap, tagTier1 } from '../materials.js';
import { SLAB_H } from '../mapData.js';
import { buildCarModel, PartBuilder, LAMP, starOfLife } from '../car.js';
import { person, HAIR, OUTFITS, pickSkin } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';
import { hitTier, IMPACT_MAJOR } from './collisions.js';

const PICKUP_R = 13; // m from the patient to stop and load
const STOP_SPEED = 1.3; // m/s
const DROP_R = 8; // m into the hospital bay
const LOAD_T = 3.5; // s
const LIE_HALF = 1.16; // m from a lying patient's feet to their mid-body (half the default figure's height)
const SHIFT_CALLS = 5; // a shift: five call-outs, then the summary and a fresh shift
const END_CARD = 8; // s the end-of-shift summary card shows
const LOST_PENALTY = 600; // points off the shift score for a patient lost
// patient stability (from aboard to the hospital doors): it ebbs on its own, and rough driving costs more
const STAB = {
  drain: 0.3, // % / s just lying there (a long run across the Loop costs ~30%)
  slide: 1.5, // % / s per m/s of sideways slip past 2.5 (drifting, sliding the back out)
  handbrake: 3, // % / s on the handbrake at speed
  jolt: 0.35, // % / s per m/s² of braking past 18 (or acceleration past 23): slamming the pedals
  hit: 0.5, // % per m/s of impact past 15 mph for a Major hit …
  hitBase: 2, // … on top of this, so a Major hit is a moderate jolt …
  hitMax: 6, // … and never more than 6% from any one of them
  minor: 1.5, // % for a Minor hit: a vehicle or solid object under 15 mph
  bump: 0.6, // % per destructible prop clipped (a Bump: minimal, but never free)
};
const STORE = 'cs-medevac';
// hospital emergency entrances (lat, lon), projected like the bake (fixed origin)
const HOSPITALS = [
  ['Northwestern Memorial', 41.89406, -87.62124],
  ['County General', 41.89648, -87.62141],
];
const LAT0 = 41.88575, LON0 = -87.62625, RAD = Math.PI / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * LAT0 * RAD) + 1.175 * Math.cos(4 * LAT0 * RAD);
const M_LON = 111412.84 * Math.cos(LAT0 * RAD) - 93.5 * Math.cos(3 * LAT0 * RAD);
const proj = (lat, lon) => [(lon - LON0) * M_LON, (LAT0 - lat) * M_LAT];

const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();
const mesh = (pb) => { const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial()); m.castShadow = true; return m; };
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;

export class Medevac {
  constructor({ traffic, hud, map, scene, player, camera, city, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input });
    this.active = false;
    this.siren = false;
    this.state = 'idle'; // idle · enroute (to the patient) · loading · transport (to hospital) · unloading · done
    this.timer = 0;
    this.clock = 0;
    // the shift: per-session score and the call-outs resolved so far (both reset on a new shift)
    this.score = 0;
    this.done = 0;
    this.saved = 0;
    this.lost = 0;
    this.usedHosp = new Set();
    this.lastHosp = -1;
    // call-outs anywhere in the city (a block clear of the boundary track), so a shift runs all over town
    this.calls = [];
    for (const n of map.nodes) {
      if (map.freight?.wallDist?.(n.x, n.z) < BOUNDARY_CLEAR) continue;
      const adj = (map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor);
      const names = [...new Set(adj.map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length >= 2) this.calls.push({ node: n, label: `${names[0]} & ${names[1]}`, adj });
    }
    this.hospitals = HOSPITALS.map(([name, lat, lon]) => this.makeBay(name, ...proj(lat, lon))).filter(Boolean);
    // South Loop Medical at Dearborn Station (Polk & Dearborn): the bay on Polk St in front of the
    // station, the entrance under its clock tower (the station is a landmark, so its own outline gets the door)
    const ds = map.landmarks?.find((l) => l.kind === 'dearborn');
    const ring = ds?.outlines?.[0];
    if (ring) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity;
      for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); }
      const bay = this.makeBay('South Loop Medical', (x0 + x1) / 2 + 24, z0 - 4, [ring]); // (on Polk's station-side curb, east of the Dearborn T)
      if (bay) this.hospitals.push(bay);
    }
    // the crew: two EMTs carrying a stretcher (one group, walked about as a unit); the hospital's own pair
    // (teal scrubs) meets the ambulance at the emergency entrance
    const makeCrew = (coat, band) => {
      const g = new THREE.Group();
      const emt = () => {
        const pb = person({ coat, legs: coat, shirt: '#f2f2ee', cap: coat, skin: pickSkin() });
        pb.box(0, 1.25, 0.18, 0.62, 0.06, 0.02, band); // reflective band
        pb.box(0, 1.25, -0.18, 0.62, 0.06, 0.02, band);
        return mesh(pb);
      };
      const a = emt(), b = emt();
      a.position.set(0, 0, 1.25);
      b.position.set(0, 0, -1.25); // both face the walking direction (+z)
      const sb = new PartBuilder();
      sb.box(0, 0.62, 0, 0.62, 0.06, 1.9, '#9aa0ad'); // frame
      sb.box(0, 0.72, 0, 0.6, 0.14, 1.85, '#f4f4f0'); // mattress
      for (const sx of [-0.26, 0.26]) for (const sz of [-0.8, 0.8]) { sb.box(sx, 0.33, sz, 0.04, 0.58, 0.04, '#9aa0ad'); sb.box(sx, 0.08, sz, 0.08, 0.14, 0.14, '#2a2b32'); }
      g.add(a, b, mesh(sb));
      g.visible = false;
      scene.add(g);
      return g;
    };
    this.crew = makeCrew('#22314f', '#f2d24a');
    this.crew.name = 'emt-crew';
    this.hcrew = makeCrew('#2a9d8f', '#f4f4f0');
    this.hcrew.name = 'hospital-crew';
    // the pulsing Star of Life beacon over the scene: the blue star on a red disc in a white rim, on both faces
    // (it turns to the camera), unlit so it reads day and night
    this.beacon = new THREE.Group();
    const eb = new PartBuilder(), paint = { colors: { white: '#ffffff', red: '#e8262f', blue: '#2a66e0' }, rim: true, step: 0.035 };
    starOfLife(eb, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 1.14, paint);
    starOfLife(eb, [0, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, -1], 1.14, paint);
    this.beacon.add(new THREE.Mesh(eb.build().geometry, tagTier1(new THREE.MeshBasicMaterial({ vertexColors: true })))); // (the Star of Life beacon: Tier 1)
    this.beacon.visible = false;
    scene.add(this.beacon);
    // smoke for the crash scene (a tiny instanced pool)
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 0), tagTier1(new THREE.MeshToonMaterial({ color: '#7a7682', gradientMap: getGradientMap() })), 14); // (smoke: Tier 1)
    this.smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    this.puffs = Array.from({ length: 14 }, (_, i) => ({ age: i * 0.25, life: 3.5 }));
    this.scene3 = []; // incident meshes to clear afterwards
  }

  /** A hospital drop-off bay on the street nearest the emergency entrance: glowing pad + an H sign. */
  makeBay(name, hx, hz, rings = null) {
    let best = null;
    for (const e of this.map.edges) {
      if (e.minor || !e.ai || this.traffic.decks?.byEdge?.get(e)) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0.15, Math.min(0.85, ((hx - ax) * dx + (hz - az) * dz) / L2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - hx, pz - hz);
        if (!best || d < best.d) best = { d, px, pz, ux: dx / Math.sqrt(L2), uz: dz / Math.sqrt(L2), w: e.w };
      }
    }
    if (!best || best.d > 160) return null;
    // the bay sits in the curb lane on the hospital's side of the street
    let rx = -best.uz, rz = best.ux;
    if ((hx - best.px) * rx + (hz - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
    const off = best.w / 2 - 1.8, x = best.px + rx * off, z = best.pz + rz * off;
    const pb = new PartBuilder(), L = 9, W = 3.4;
    pb.box(0, 0.03, 0, W, 0.04, L, '#f4f4f0');
    for (let k = 0; k < 5; k++) pb.box(0, 0.055, -L / 2 + 0.9 + k * 1.8, W - 0.4, 0.02, 0.5, '#d42a30'); // red chevrons
    for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) pb.box(sx * (W / 2 - 0.1), 0.08, -L / 2 + 0.75 + k * 1.5, 0.18, 0.08, 0.5, '#ff6a5a', LAMP.tail); // edge lights
    const sx = W / 2 + 1.6; // the H sign on a post at the curb
    pb.box(sx, 1.6, 0, 0.12, 3.2, 0.12, '#cfd2da');
    pb.box(sx, 3.3, 0, 0.12, 1.2, 1.2, '#2a5ac8', LAMP.sign);
    pb.box(sx + 0.07, 3.3, -0.3, 0.02, 0.8, 0.16, '#ffffff');
    pb.box(sx + 0.07, 3.3, 0.3, 0.02, 0.8, 0.16, '#ffffff');
    pb.box(sx + 0.07, 3.3, 0, 0.02, 0.16, 0.6, '#ffffff');
    const m = mesh(pb);
    m.position.set(x, groundAt(x, z), z);
    m.rotation.y = Math.atan2(rx, rz) + Math.PI / 2; // long side along the street; the sign on the curb side
    m.receiveShadow = true;
    m.name = 'hospital-bay';
    this.scene.add(m);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(W + 1.2, L + 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff4a5a', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    glow.position.set(0, 0.09, 0);
    m.add(glow);
    // the emergency entrance: the hospital wall nearest the bay, across the sidewalk — a door under a red
    // canopy with a lit EMERGENCY band. The hospital's EMTs come out of it.
    let door = null;
    for (const r of rings ?? this.map.buildings.filter((b) => !b.m && (b.H ?? 0) >= 6).map((b) => b.o)) {
      if (Math.abs(r[0][0] - x) > 150 || Math.abs(r[0][1] - z) > 150) continue;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 4) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(1.5 / L, Math.min(1 - 1.5 / L, ((x - ax) * dx + (z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (door && d >= door.d) continue;
        let nx = dz / L, nz = -dx / L;
        if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
        door = { d, x: px, z: pz, nx, nz };
      }
    }
    if (!door || door.d > 30) door = { x: x + rx * 7, z: z + rz * 7, nx: -rx, nz: -rz, d: 7 };
    const dp = new PartBuilder();
    dp.box(0, 1.4, 0.06, 2.4, 2.8, 0.12, '#2a2b32'); // the doorway
    dp.box(0, 3.1, 0.9, 3.6, 0.22, 1.8, '#c8323c'); // canopy
    dp.box(0, 3.1, 1.81, 3.4, 0.2, 0.04, '#ffffff', LAMP.sign); // EMERGENCY band
    for (const sx of [-1.65, 1.65]) dp.box(sx, 1.5, 1.7, 0.1, 3.0, 0.1, '#cfd2da'); // canopy posts
    const dm = mesh(dp);
    dm.position.set(door.x, groundAt(door.x, door.z) + SLAB_H, door.z);
    dm.rotation.y = Math.atan2(door.nx, door.nz);
    dm.name = 'hospital-door';
    this.scene.add(dm);
    return { name, x, z, mesh: m, glow, door: [door.x + door.nx * 0.4, door.z + door.nz * 0.4] };
  }

  /**
   * GPS guidance: the patient's scene on the way there, then the chosen hospital (County General, South
   * Loop Medical or Northwestern) once the patient is aboard. Nothing between call-outs.
   */
  gps() {
    if (!this.active) return null;
    if (this.state === 'enroute' && this.inc) return { x: this.inc.x, z: this.inc.z };
    if (this.state === 'transport' && this.dest) return { x: this.dest.x, z: this.dest.z };
    return null;
  }

  /** Driving to a patient or to a hospital: a drop may fire. Between calls: it may not. */
  onTask() {
    return this.active && (this.state === 'enroute' || this.state === 'transport');
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.newShift();
    this.hudUpdate();
  }

  /** A fresh shift: the score and the call-out count reset; the first call comes in a moment. */
  newShift() {
    this.state = 'idle';
    this.timer = 2;
    this.score = 0;
    this.done = 0;
    this.saved = 0;
    this.lost = 0;
    this.usedHosp.clear();
    this.lastHosp = -1;
    this.lastCall = null;
    this.inc = null;
    this.dest = null;
    this.run = null;
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.state = 'idle';
    this.clearIncident();
    this.crew.visible = false;
    this.input.cutscene = false;
    this.dropHandover();
    lampLevels.polR.value = lampLevels.polW.value = 0;
    for (const h of this.hospitals) h.glow.material.opacity = 0;
    this.setDoors(0);
    this.score = 0;
    this.done = 0;
    this.run = null;
    this.dest = null;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  clearIncident() {
    for (const m of this.scene3) { this.scene.remove(m); m.traverse?.((o) => o.geometry?.dispose()); }
    this.scene3 = [];
    if (this.crashCol) { this.crashCol.off = true; this.crashCol = null; }
    this.beacon.visible = false;
    this.smoke.count = 0;
    this.inc = null;
  }

  // --- calls ----------------------------------------------------------------------------------------------
  dispatch() {
    const p = this.player.pos;
    // anywhere in the city: a few blocks off, never the last call again
    let list = this.calls
      .filter((c) => c !== this.lastCall && !this.city?.eggs?.spawnBlocked?.(c.node.x, c.node.z)) // (not the parade's block)
      .map((c) => ({ c, d: Math.hypot(c.node.x - p.x, c.node.z - p.z), h: this.nearestHospitalAt(c.node.x, c.node.z).i }))
      .filter((q) => q.d > 160);
    const near = list.filter((q) => q.d < 2600);
    if (near.length >= 8) list = near;
    if (!list.length) { this.timer = 2; return; }
    // spread a shift over the whole city: prefer a call nearest a hospital not used yet, and not the last one
    const fresh = list.filter((q) => !this.usedHosp.has(q.h));
    if (fresh.length) list = fresh;
    if (this.lastHosp >= 0) {
      const other = list.filter((q) => q.h !== this.lastHosp);
      if (other.length) list = other;
    }
    for (let k = 0; k < 12 && list.length; k++) {
      const { c: call, h } = list[Math.floor(Math.random() * list.length)];
      const kinds = ['sidewalk', 'building', 'crash'], kind = kinds[Math.floor(Math.random() * 3)];
      const inc = kind === 'crash' ? this.crashScene(call) : kind === 'building' ? this.buildingScene(call) : this.sidewalkScene(call);
      if (!inc) continue;
      this.inc = { ...inc, kind, label: call.label };
      this.lastCall = call;
      this.usedHosp.add(h);
      this.beacon.visible = true;
      this.state = 'enroute';
      this.hud.toast(`DISPATCH ${this.done + 1}/${SHIFT_CALLS}: Medical emergency at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2;
  }

  /** A clear spot on the sidewalk round the junction corner. */
  cornerSpot(call, rMin = 8, rMax = 15) {
    const free = (x, z) => this.city.surface.heightAt(x, z) >= SLAB_H - 0.01 && !this.city.world.hits(x, z, 0.9);
    const walled = (x, z) => this.city.world.crosses(call.node.x, call.node.z, x, z, (it) => it.wall); // behind a boundary wall from the street
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const x = call.node.x + Math.cos(a) * r, z = call.node.z + Math.sin(a) * r;
      if (free(x, z) && free(x + 0.9, z) && free(x - 0.9, z) && free(x, z + 0.9) && free(x, z - 0.9) && !walled(x, z)) return [x, z];
    }
    return null;
  }

  addPatient(x, z, yaw, y = SLAB_H) {
    const pb = person({ coat: OUTFITS[Math.floor(Math.random() * OUTFITS.length)], legs: '#2e3a5c', skin: pickSkin(), hair: HAIR[Math.floor(Math.random() * HAIR.length)] });
    const m = mesh(pb);
    m.rotation.order = 'YXZ';
    m.rotation.set(-Math.PI / 2, yaw, 0); // lying on their back
    m.position.set(x, groundAt(x, z) + y + 0.18, z);
    this.scene.add(m);
    this.scene3.push(m);
    return m;
  }

  addBystander(x, z, faceX, faceZ) {
    const pb = person({ coat: OUTFITS[Math.floor(Math.random() * OUTFITS.length)], skin: pickSkin(), hair: HAIR[Math.floor(Math.random() * HAIR.length)] });
    pb.box(0.38, 2.0, 0.05, 0.16, 0.62, 0.18, '#7b3fa0'); // an arm up, waving the ambulance over
    const m = mesh(pb);
    m.position.set(x, groundAt(x, z) + SLAB_H, z);
    m.rotation.y = Math.atan2(faceX - x, faceZ - z);
    this.scene.add(m);
    this.scene3.push(m);
  }

  sidewalkScene(call) {
    const s = this.cornerSpot(call);
    if (!s) return null;
    const patient = this.addPatient(s[0], s[1], Math.random() * 6.28);
    this.addBystander(s[0] + 1.4, s[1] + 0.6, call.node.x, call.node.z);
    return { x: s[0], z: s[1], patient };
  }

  /** At a building wall facing the junction: a doorway, the patient on the sidewalk in front of it. */
  buildingScene(call) {
    const { node } = call;
    let best = null;
    for (const b of this.map.buildings) {
      if (b.m || (b.H ?? 0) < 6) continue;
      const r = b.o;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 7) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(0.25, Math.min(0.75, ((node.x - ax) * dx + (node.z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - node.x, pz - node.z);
        if (d > 32 || (best && d >= best.d)) continue;
        let nx = dz / L, nz = -dx / L;
        if ((px - node.x) * nx + (pz - node.z) * nz > 0) { nx = -nx; nz = -nz; }
        const sx = px + nx * 1.6, sz = pz + nz * 1.6;
        if (this.city.surface.heightAt(sx, sz) < SLAB_H - 0.01 || this.city.world.hits(sx, sz, 0.6)) continue;
        if (this.city.world.crosses(node.x, node.z, sx, sz, (it) => it.wall)) continue; // behind a boundary wall
        best = { d, px, pz, nx, nz, tx: dx / L, tz: dz / L };
      }
    }
    if (!best) return null;
    const door = new PartBuilder();
    door.box(0, 1.35, 0.06, 2.0, 2.7, 0.12, '#2a2b32');
    door.box(0, 2.95, 0.5, 2.8, 0.14, 1.0, '#8c2a32'); // canopy
    const dm = mesh(door);
    dm.position.set(best.px, groundAt(best.px, best.pz) + SLAB_H, best.pz);
    dm.rotation.y = Math.atan2(best.nx, best.nz);
    this.scene.add(dm);
    this.scene3.push(dm);
    const x = best.px + best.nx * 1.7, z = best.pz + best.nz * 1.7;
    const patient = this.addPatient(x, z, Math.atan2(best.tx, best.tz));
    this.addBystander(x + best.tx * 1.5, z + best.tz * 1.5, x, z);
    return { x, z, patient };
  }

  /** A car crashed into the curb near the junction, smoking, the driver down beside it. */
  crashScene(call) {
    const opts = call.adj.filter((a) => a.edge.len > 30 && !a.edge.closed && !this.traffic.decks?.byEdge?.get?.(a.edge));
    if (!opts.length) return null;
    const e = opts[Math.floor(Math.random() * opts.length)].edge;
    const pts = e.a === call.node.id ? e.pts : e.pts.slice().reverse();
    let s = Math.min((call.node.clear ?? 8) + 9, e.len * 0.5), i = 1, seg = 0;
    for (; i < pts.length; i++) { seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (s <= seg || i === pts.length - 1) break; s -= seg; }
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], ux = (x1 - x0) / (seg || 1), uz = (z1 - z0) / (seg || 1);
    s = Math.min(s, seg);
    const off = e.w / 2 - 0.4, x = x0 + ux * s - uz * off, z = z0 + uz * s + ux * off;
    if (this.city.world.hits(x, z, 1.2)) return null;
    const car = buildCarModel('sedan', ['#8f9aaa', '#c8323c', '#2f6fd6', '#e0b33a'][Math.floor(Math.random() * 4)]);
    car.beam.visible = false;
    car.root.position.set(x, groundAt(x, z) + 0.12, z);
    car.root.rotation.order = 'YXZ';
    car.root.rotation.set(0.06, Math.atan2(ux, uz) + 0.45, 0.12); // nosed into the curb, tilted
    this.scene.add(car.root);
    this.scene3.push(car.root);
    this.crashCol = this.city.world.addCircle(x, z, 1.7);
    // the driver on the road beside the open door (street side)
    const px = x + uz * 1.9, pz = z - ux * 1.9;
    const patient = this.addPatient(px, pz, Math.atan2(ux, uz) + 1.2, 0);
    this.smokeAt = [x + ux * 1.6, groundAt(x, z) + 1.1, z + uz * 1.6];
    return { x: px, z: pz, patient, onRoad: true };
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    const P = this.player;
    this.siren = this.state === 'enroute' || this.state === 'transport';
    const t = (this.clock * 3) % 1, on = this.siren;
    lampLevels.polR.value = on && t < 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    lampLevels.polW.value = on && t >= 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;

    if (this.state === 'idle' && (this.timer -= dt) <= 0) this.dispatch();
    else if (this.state === 'done' && (this.timer -= dt) <= 0) this.newShift();
    if (this.inc) this.animateScene(dt);
    if (this.state === 'enroute' && this.inc) {
      const d = Math.hypot(P.pos.x - this.inc.x, P.pos.z - this.inc.z);
      if (d < PICKUP_R && Math.abs(P.speed) < STOP_SPEED) this.beginLoading();
    } else if (this.state === 'loading') this.updateLoading(dt);
    else if (this.state === 'unloading') this.updateUnloading(dt);
    else if (this.state === 'transport') {
      const h = this.dest;
      for (const b of this.hospitals) b.glow.material.opacity = b === h ? 0.28 + 0.14 * Math.sin(this.clock * 5) : 0;
      this.updateStability(dt);
      if (Math.hypot(P.pos.x - h.x, P.pos.z - h.z) < DROP_R && Math.abs(P.speed) < STOP_SPEED * 2) {
        this.beginUnloading(); // the hospital's crew takes over (and the meter stops)
      } else if (this.run.stab <= 0) this.patientLost();
    }
    this.hudUpdate();
  }

  /** The patient's stability: a slow ebb, more for sliding, slamming the pedals and the handbrake; crashes cost a lump. */
  updateStability(dt) {
    const P = this.player, R = this.run;
    R.time += dt;
    const sp = Math.abs(P.speed), acc = dt > 0 ? (P.speed - R.lastSpeed) / dt : 0;
    R.lastSpeed = P.speed;
    let loss = STAB.drain;
    loss += Math.max(0, Math.abs(P.slip) - 2.5) * STAB.slide * Math.min(1, sp / 6);
    if (this.input.handbrake && sp > 5) loss += STAB.handbrake;
    loss += (Math.max(0, -acc - 18) + Math.max(0, acc - 23)) * STAB.jolt;
    R.stab -= loss * dt;
    const tier = this.clock - R.lastHit > 0.6 ? hitTier(P.impact) : null;
    if (tier === 'major') {
      // 15 mph or more into a vehicle or solid object: a moderate jolt, capped so it can never end a run
      R.stab -= Math.min(STAB.hitMax, STAB.hitBase + (P.impact - IMPACT_MAJOR) * STAB.hit);
      R.majors++;
      R.lastHit = this.clock;
      R.flash = 0.35; // the bar shakes for a moment (no banner)
    } else if (tier === 'minor') {
      R.stab -= STAB.minor; // under 15 mph: a light slap
      R.minors++;
      R.lastHit = this.clock;
      R.flash = 0.25;
    }
    // a Bump against street furniture (a scattered bike rack): a small jolt, and no lost smooth-ride bonus
    const bp = P.bumps ?? 0;
    if (bp > R.bumpMark) {
      const n = bp - R.bumpMark;
      R.bumps += n;
      R.stab -= STAB.bump * n;
      R.bumpMark = bp;
      R.flash = 0.25;
    }
    R.flash = Math.max(0, R.flash - dt);
    R.stab = Math.max(0, R.stab);
  }

  loadStats() {
    try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && s.saved >= 0) return { saved: s.saved, lost: s.lost ?? 0, bestShift: s.bestShift ?? 0 }; } catch { /* first shift */ }
    return { saved: 0, lost: 0, bestShift: 0 };
  }

  saveStats(st) {
    try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* private mode */ }
  }

  /** The Mode Select card's line: the best shift score, or a note that there is none yet. */
  bestLine() {
    const { bestShift } = this.loadStats();
    return bestShift > 0 ? `BEST SHIFT ${bestShift.toLocaleString('en-US')} PTS` : 'NO SHIFTS YET';
  }

  /** A lost patient: heavy points off the shift score, and the call-out is over. */
  patientLost() {
    const st = this.loadStats(), R = this.run;
    st.lost++;
    this.saveStats(st);
    this.lost++;
    this.done++;
    this.score = Math.max(0, this.score - LOST_PENALTY);
    this.lastHosp = Math.max(0, this.hospitals.indexOf(this.dest));
    this.hud.toast('PATIENT LOST', 3200, 'lost');
    const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    this.hud.card(`PATIENT LOST · −${LOST_PENALTY} PTS`, [
      `Stability gave out after ${mmss(R.time)}`,
      `Call-out ${this.done}/${SHIFT_CALLS} · Shift score ${this.score.toLocaleString('en-US')} PTS`,
    ], 4200);
    this.finishRun();
  }

  /** A delivery: points for the health you kept and how quickly you beat par, added to the shift's score. */
  scoreDelivery() {
    const R = this.run, stab = Math.round(R.stab);
    const health = stab * 5;
    const speed = Math.max(0, Math.round((R.par - R.time) * 12));
    const smooth = R.majors === 0 && R.minors === 0 ? 150 : 0;
    const total = 100 + health + speed + smooth;
    this.score += total;
    this.done++;
    this.saved++;
    this.lastHosp = Math.max(0, this.hospitals.indexOf(this.dest));
    const st = this.loadStats();
    st.saved++;
    this.saveStats(st);
    const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    if (this.done < SHIFT_CALLS) {
      this.hud.card(`CALL ${this.done}/${SHIFT_CALLS} SAVED · +${total.toLocaleString('en-US')} PTS`, [
        `Stability ${stab}% · ${R.majors ? `${R.majors} major` : R.minors ? `${R.minors} minor` : R.bumps ? `${R.bumps} bump${R.bumps === 1 ? '' : 's'}` : 'smooth ride +150'}${R.majors && R.minors ? ` · ${R.minors} minor` : ''}${R.bumps ? ` · ${R.bumps} bump${R.bumps === 1 ? '' : 's'}` : ''}`,
        `${mmss(R.time)} (par ${mmss(R.par)})${speed ? ` · fast +${speed}` : ''}`,
        `Shift score ${this.score.toLocaleString('en-US')} PTS`,
      ], 4200);
    }
  }

  finishRun() {
    for (const b of this.hospitals) b.glow.material.opacity = 0;
    this.dest = null;
    if (this.done >= SHIFT_CALLS) { this.endShift(); return; }
    this.state = 'idle';
    this.timer = 3 + Math.random() * 2;
  }

  /** The fifth call-out is resolved: the shift's per-session score, then a fresh shift. */
  endShift() {
    const st = this.loadStats(), score = this.score;
    const record = score > st.bestShift;
    if (record) st.bestShift = score;
    this.saveStats(st);
    const best = record ? 'New best shift!' : `Best shift: ${st.bestShift.toLocaleString('en-US')} PTS`;
    this.hud.card(`SHIFT COMPLETE · ${score.toLocaleString('en-US')} PTS`, [
      `${SHIFT_CALLS}/${SHIFT_CALLS} call-outs · ${this.saved} saved · ${this.lost} lost`,
      best,
    ], END_CARD * 1000 - 500);
    this.hud.cue(this.saved > this.lost ? 'chime' : 'fail');
    this.state = 'done';
    this.timer = END_CARD;
  }

  animateScene(dt) {
    const b = this.beacon, inc = this.inc;
    if (b.visible) {
      const pulse = 1 + 0.15 * Math.sin(this.clock * 6);
      b.position.set(inc.x, groundAt(inc.x, inc.z) + 4.6 + Math.sin(this.clock * 2.4) * 0.25, inc.z);
      b.scale.setScalar(pulse);
      b.rotation.y = Math.atan2(this.camera.position.x - inc.x, this.camera.position.z - inc.z); // faces the camera
    }
    if (inc.kind === 'crash' && this.smokeAt) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
      let n = 0;
      for (const p of this.puffs) {
        p.age = (p.age + dt) % p.life;
        const k = p.age / p.life;
        ps.set(this.smokeAt[0] + k * 1.2, this.smokeAt[1] + k * 5, this.smokeAt[2]);
        sc.setScalar(0.5 + k * 1.6);
        this.smoke.setMatrixAt(n++, m.compose(ps, q, sc));
      }
      this.smoke.count = n;
      this.smoke.instanceMatrix.needsUpdate = true;
    }
  }

  // --- the EMT loading sequence ------------------------------------------------------------------------------
  setDoors(open) {
    for (const d of this.player.model.doors ?? []) d.rotation.y = -d.userData.side * open * 1.95;
  }

  beginLoading() {
    this.state = 'loading';
    this.loadT = 0;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    this.beacon.visible = false;
    // the crew's route: out of the back doors, round the rear corner on the patient's side, along that
    // flank level with the patient, then to them — never through the ambulance — and back the same way
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), rx = fz, rz = -fx;
    const half = P.half, halfW = (P.model.width ?? 2.45) / 2, clear = halfW + 1.1;
    const at = (a, l) => [P.pos.x + fx * a + rx * l, P.pos.z + fz * a + rz * l];
    const [qx, qz] = [this.inc.x, this.inc.z];
    const qa = (qx - P.pos.x) * fx + (qz - P.pos.z) * fz, ql = (qx - P.pos.x) * rx + (qz - P.pos.z) * rz;
    const side = ql >= 0 ? 1 : -1;
    const pts = [at(-half + 0.9, 0), at(-half - 1.0, 0)]; // just inside the doors → out the back
    const behind = qa < -half - 0.8 && Math.abs(ql) < clear; // straight out behind: no need to go round
    if (!behind) {
      pts.push(at(-half - 1.0, side * clear)); // the rear corner
      const along = Math.max(-half - 1.0, Math.min(half + 1.0, qa));
      if (along > -half - 0.9) pts.push(at(along, side * clear)); // up the flank, level with the patient
    }
    const last = pts[pts.length - 1], dl = Math.hypot(qx - last[0], qz - last[1]) || 1;
    pts.push([qx + ((last[0] - qx) / dl) * Math.min(1.6, dl), qz + ((last[1] - qz) / dl) * Math.min(1.6, dl)]); // beside the patient
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.route = { pts, cum, len: cum[cum.length - 1] };
    // timeline: doors open · walk out · lift · walk back · doors shut (walks scale with the route)
    const walk = Math.max(0.8, Math.min(2.0, this.route.len / 7));
    this.tl = { open: 0.5, out: walk, lift: 0.6, back: walk, shut: 0.6 };
    this.loadTotal = 0.5 + walk + 0.6 + walk + 0.6;
    this.patientAt = [qx, qz];
    this.patientY = this.inc.patient.position.y;
    this.crew.visible = true;
    this.pin = { x: P.pos.x, z: P.pos.z, h: P.heading }; // the ambulance stays put while the crew works
  }

  /** Position and heading at distance s along the crew's route. */
  routeAt(s) {
    const { pts, cum, len } = this.route;
    s = Math.max(0, Math.min(len, s));
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const k = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, face: Math.atan2(bx - ax, bz - az) };
  }

  updateLoading(dt) {
    const P = this.player;
    P.vel.set(0, 0);
    P.pos.x = this.pin.x; P.pos.z = this.pin.z; P.heading = this.pin.h; // (nothing shoves it mid-load)
    this.loadT += dt;
    const t = this.loadT, T = this.tl, len = this.route.len;
    const t1 = T.open, t2 = t1 + T.out, t3 = t2 + T.lift, t4 = t3 + T.back;
    this.setDoors(ease(clamp01(t / T.open)) * (1 - ease(clamp01((t - t4) / T.shut))));
    const [qx, qz] = this.patientAt;
    let cx, cz, face, walking = false;
    if (t < t1) { const p = this.routeAt(0); cx = p.x; cz = p.z; face = p.face; }
    else if (t < t2) { const p = this.routeAt(ease((t - t1) / T.out) * len); cx = p.x; cz = p.z; face = p.face; walking = true; }
    else if (t < t3) { const p = this.routeAt(len); cx = p.x; cz = p.z; face = Math.atan2(qx - p.x, qz - p.z); }
    else { const p = this.routeAt((1 - ease(clamp01((t - t3) / T.back))) * len); cx = p.x; cz = p.z; face = p.face + Math.PI; walking = t < t4; }
    const bob = walking ? Math.abs(Math.sin(t * 14)) * 0.08 : 0;
    const surf = Math.max(0, this.city.surface.heightAt(cx, cz)); // up on the sidewalk where it is
    this.crew.position.set(cx, groundAt(cx, cz) + surf + bob, cz);
    this.crew.rotation.y = face;
    this.crew.visible = t > T.open * 0.5 && t < t4 + 0.05;
    // the patient: lifted onto the stretcher, then carried with it
    const pt = this.inc.patient;
    if (t >= t2) {
      const k = ease(clamp01((t - t2) / T.lift));
      const ry = lerp(pt.rotation.y, face, k);
      // the figure's feet are its origin, and lying down its body runs along its local -z: shift it
      // half a body forward so it lies centred on the stretcher, not hanging off the end
      const sx = this.crew.position.x + Math.sin(ry) * LIE_HALF, sz = this.crew.position.z + Math.cos(ry) * LIE_HALF;
      const sy = this.crew.position.y + 0.95;
      pt.position.set(lerp(qx, sx, k), lerp(this.patientY, sy, k), lerp(qz, sz, k));
      pt.rotation.y = ry;
      pt.visible = t < t4;
    }
    if (t >= this.loadTotal) {
      this.input.cutscene = false;
      this.crew.visible = false;
      this.setDoors(0);
      this.clearIncident(); // patient aboard; the scene clears
      this.dest = this.nearestHospital();
      const d = this.dest ? Math.hypot(this.dest.x - P.pos.x, this.dest.z - P.pos.z) : 0;
      // no clock: the patient's stability is the clock (par only sets the speed bonus)
      this.run = { stab: 100, time: 0, par: Math.round(20 + d / 13), majors: 0, minors: 0, bumps: 0, bumpMark: P.bumps ?? 0, lastHit: -9, lastSpeed: P.speed, flash: 0 };
      this.state = this.dest ? 'transport' : 'idle';
      this.hud.toast(`PATIENT ON BOARD — TO ${this.dest ? this.dest.name.toUpperCase() : 'HOSPITAL'}`, 3200, 'dispatch');
    }
  }

  // --- the hospital handover ------------------------------------------------------------------------------
  beginUnloading() {
    const P = this.player, h = this.dest;
    this.scoreDelivery();
    this.state = 'unloading';
    this.loadT = 0;
    this.input.cutscene = true;
    P.vel.set(0, 0);
    for (const b of this.hospitals) b.glow.material.opacity = 0;
    // the hospital crew's route: out of the emergency entrance, across the sidewalk to the ambulance's flank
    // on the hospital side, round its rear corner and up to the back doors — never through the ambulance
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading), rx = fz, rz = -fx;
    const half = P.half, clear = (P.model.width ?? 2.45) / 2 + 1.1;
    const at = (a, l) => [P.pos.x + fx * a + rx * l, P.pos.z + fz * a + rz * l];
    const [dx, dz] = h.door;
    const da = (dx - P.pos.x) * fx + (dz - P.pos.z) * fz, dl = (dx - P.pos.x) * rx + (dz - P.pos.z) * rz;
    const side = dl >= 0 ? 1 : -1;
    const pts = [[dx, dz]];
    const along = Math.max(-half - 1.0, Math.min(half + 1.0, da));
    if (along > -half - 0.9) pts.push(at(along, side * clear)); // straight out to the flank
    pts.push(at(-half - 1.0, side * clear), at(-half - 1.0, 0), at(-half - 0.15, 0)); // the rear corner, behind the doors, at the doors
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.route = { pts, cum, len: cum[cum.length - 1] };
    const walk = Math.max(1.2, Math.min(3.2, this.route.len / 6.5));
    this.tl = { out: walk, slide: 0.8, back: walk, shut: 0.6 };
    this.loadTotal = walk + 0.8 + walk + 0.4;
    this.pin = { x: P.pos.x, z: P.pos.z, h: P.heading };
    this.rear = at(-half + 0.8, 0); // the patient rides just inside the back doors
    // the patient, aboard: slides out onto the stretcher
    const pb = person({ coat: OUTFITS[Math.floor(Math.random() * OUTFITS.length)], legs: '#2e3a5c', skin: pickSkin(), hair: HAIR[Math.floor(Math.random() * HAIR.length)] });
    this.handPatient = mesh(pb);
    this.handPatient.rotation.order = 'YXZ';
    this.handPatient.visible = false;
    this.scene.add(this.handPatient);
    this.hcrew.visible = true;
  }

  updateUnloading(dt) {
    const P = this.player;
    P.vel.set(0, 0);
    P.pos.x = this.pin.x; P.pos.z = this.pin.z; P.heading = this.pin.h;
    this.loadT += dt;
    const t = this.loadT, T = this.tl, len = this.route.len;
    const t1 = T.out, t2 = t1 + T.slide, t3 = t2 + T.back;
    // the back doors open as the crew reaches them and shut once they've wheeled the patient away
    this.setDoors(ease(clamp01((t - (t1 - 0.6)) / 0.5)) * (1 - ease(clamp01((t - t2 - 0.4) / T.shut))));
    let cx, cz, face, walking = false;
    if (t < t1) { const p = this.routeAt(ease(t / T.out) * len); cx = p.x; cz = p.z; face = p.face; walking = true; }
    else if (t < t2) { const p = this.routeAt(len); cx = p.x; cz = p.z; face = Math.atan2(this.rear[0] - p.x, this.rear[1] - p.z); }
    else { const p = this.routeAt((1 - ease(clamp01((t - t2) / T.back))) * len); cx = p.x; cz = p.z; face = p.face + Math.PI; walking = true; }
    const bob = walking ? Math.abs(Math.sin(t * 14)) * 0.08 : 0;
    const surf = Math.max(0, this.city.surface.heightAt(cx, cz));
    this.hcrew.position.set(cx, groundAt(cx, cz) + surf + bob, cz);
    this.hcrew.rotation.y = face;
    this.hcrew.visible = t < t3 - 0.05; // in through the doors
    const pt = this.handPatient;
    if (t >= t1 - 0.1) {
      const k = ease(clamp01((t - t1) / T.slide));
      const [ix, iz] = this.rear, iy = groundAt(ix, iz) + 0.95;
      const sx = this.hcrew.position.x + Math.sin(face) * LIE_HALF, sz = this.hcrew.position.z + Math.cos(face) * LIE_HALF;
      const sy = this.hcrew.position.y + 0.95;
      pt.position.set(lerp(ix, sx, k), lerp(iy, sy, k), lerp(iz, sz, k));
      pt.rotation.set(-Math.PI / 2, face, 0); // lying on the stretcher, along it, centred
      pt.visible = t < t3 - 0.05;
    }
    if (t >= this.loadTotal) {
      this.input.cutscene = false;
      this.setDoors(0);
      this.dropHandover();
      this.hud.toast('PATIENT DELIVERED!', 2800, 'caught');
      this.finishRun();
    }
  }

  dropHandover() {
    this.hcrew.visible = false;
    if (this.handPatient) { this.scene.remove(this.handPatient); this.handPatient.geometry.dispose(); this.handPatient = null; }
  }

  /** The nearest hospital bay to a point: its index, distance and bay (for call spreading). */
  nearestHospitalAt(x, z) {
    let i = -1, d = Infinity;
    this.hospitals.forEach((h, k) => { const dk = Math.hypot(h.x - x, h.z - z); if (dk < d) { d = dk; i = k; } });
    return { i, d, h: this.hospitals[i] };
  }

  nearestHospital() {
    return this.nearestHospitalAt(this.player.pos.x, this.player.pos.z).h;
  }

  /** The call-out counter and the shift's score (plus the heart and stability bar while the patient's aboard). */
  hudUpdate() {
    if (!this.active) return;
    const n = Math.min(SHIFT_CALLS, this.done + 1);
    const counter = `CALL ${n}/${SHIFT_CALLS}`, tally = `${this.score.toLocaleString('en-US')} PTS`;
    if ((this.state === 'transport' || this.state === 'unloading') && this.run) {
      const k = this.run.stab / 100;
      this.hud.setMission({ heart: true, beat: 0.45 + k * 0.55, meter: k, urgent: k <= 0.25 && this.state === 'transport', meterHit: this.run.flash > 0, timer: counter, tank: tally });
    } else if (this.state === 'idle' || this.state === 'enroute' || this.state === 'loading') {
      this.hud.setMission({ timer: counter, tank: tally });
    } else this.hud.setMission(null);
  }

  /** Minimap objective: the patient, then the hospital bay. */
  target() {
    if (!this.active) return null;
    if (this.state === 'enroute' && this.inc) return { x: this.inc.x, z: this.inc.z, kind: 'medical' };
    if (this.state === 'transport' && this.dest) return { x: this.dest.x, z: this.dest.z, kind: 'hospital' };
    return null;
  }
}
