// race-paddock.js — the Street Race's Start/Finish Paddock: a rank-scaled staging area at the
// Start/Finish landmark. It is built before the countdown, distance-culled while racers are out on
// the course, and brought back as racers return for the finish-line crossing.
//
// Population scales with the player's Chicago Rank (race.js's rank()):
//   • #25–#16 (lower ranks): 4–8 spectator NPCs only, no parked spectator cars.
//   • #15–#6  (mid ranks):   1–2 civilian/street cars parked along the sides, 8–15 spectators.
//   • #5–#1   (top 5):       2–4 tuner cars parked along the sides, 20–30 spectators lining the
//                            street with energetic crowd idle / cheering animations.
//
// Spectators stand on the sidewalks and plazas outside the launch/finish chute; parked cars use
// the curb lanes of the other streets at the junction, clear of the finish box and the launch
// carriageway. Every placement is validated against the collision world and the surface map, and
// every parked car joins traffic.cars (as a kerb-side parked car) so the player and AI rivals see
// and avoid it while the paddock is shown, then leaves traffic.cars when the paddock is culled.
import * as THREE from 'three';
import { buildCarModel, PartBuilder } from '../car.js';
import { dancerMaterial } from '../materials.js';
import { person, dance, pickSkin, HAIR, OUTFITS } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';
import { SLAB_H, mulberry32 } from '../mapData.js';
import { Polyline, offsetPolyline } from '../path.js';

export const PADDOCK = {
  showDist: 185, // m: show the paddock when the player or a racer is inside this of the start node
  hideDist: 225, // m: hide it again once everyone is past this (hysteresis stops flicker)
  chuteMargin: 2.6, // m: clear strip beyond the carriageway and finish box kept free of props
  sidewalkSetback: 0.45, // m: extra setback onto the sidewalk behind chuteMargin
  rowGap: 1.15, // m: extra setback for a second row on a wide sidewalk
  spectatorSpacing: [1.7, 2.5], // m between spectator spots along a curb
  carBand: [12, 56], // m from the start junction along a side street where parked cars may sit
  carGap: 7.6, // m between parked cars along the curb
  carClear: 4.3, // m from the finish box edge before a parked car may start
  carAngle: 58, // deg nose-in angle for civilian kerb parking (mid-rank tiers)
  carKerbGap: 0.28, // m gap between the car's outer corner and the kerb
  tunerAngle: [26, 44], // deg off the road tangent: show cars parked in the sidewalk crowd, noses toward the street (~25–45°)
  tunerNose: [0.65, 1.15], // m: front corner protruding out past the kerb into the outer edge of the street (~0.6–1.2 m)
  tunerClear: 2.7, // m: clearance kept from the launch-grid lanes so nobody snags at GO
  tunerGap: 5.4, // m between two crowd-parked tuner cars
  cheerLaunch: 4.2, // s the crowd erupts at GO
  cheerFinish: 7.0, // s the crowd erupts as racers cross the finish line
  cheer: { bounce: 2.15, freq: 1.72 }, // multipliers on the idle dancer attributes while cheering
  // Rank tiers, best first. `maxRank` is inclusive: #1–#5, #6–#15, #16–#25.
  tiers: [
    { maxRank: 5, spectators: [20, 30], cars: [2, 4], carType: 'tuner', armsUp: 0.72, idle: { bounce: 0.16, sway: 0.11, freq: 1.1 }, cheerMul: 1.15 },
    { maxRank: 15, spectators: [8, 15], cars: [1, 2], carType: 'civilian', armsUp: 0.42, idle: { bounce: 0.12, sway: 0.09, freq: 0.95 }, cheerMul: 1.0 },
    { maxRank: 25, spectators: [4, 8], cars: [0, 0], carType: null, armsUp: 0.22, idle: { bounce: 0.09, sway: 0.07, freq: 0.86 }, cheerMul: 0.88 },
  ],
  civilianColors: ['#c8433a', '#3a74ff', '#3b3f52', '#c9ccd8', '#f4f2ec', '#21b864', '#9c4dff', '#14c4e8', '#d4a017'],
  tunerColors: ['#3f6fe0', '#e5283a', '#34cf6a', '#ff7a1a', '#b45cff', '#14c4e8', '#ffd23f'],
  tunerVariants: 3,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const randInt = (rng, [lo, hi]) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

/** The paddock tier for a Chicago Rank (#1 … #25). */
export function paddockTier(rank, tuning = PADDOCK) {
  const r = clamp(Math.round(rank) || 25, 1, 25);
  return tuning.tiers.find((t) => r <= t.maxRank) ?? tuning.tiers[tuning.tiers.length - 1];
}

/** Distance from (x, z) to a point list polyline. */
function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}

export class RacePaddock {
  constructor({ scene, map, city, traffic, tuning = PADDOCK }) {
    Object.assign(this, { scene, map, city, traffic });
    this.tuning = tuning; // live tuning (also reachable through streetRace.tuning.paddock)
    this.group = new THREE.Group();
    this.group.name = 'race-paddock';
    this.group.visible = false;
    this.scene.add(this.group);
    this.built = false;
    this.visible = false;
    this.cheering = false;
    this.cheerT = 0;
    this.cars = []; // static parked-car records (also temporarily in traffic.cars)
    this.crowd = null;
    this.crowdArrays = []; // unique anim / animAxis attribute arrays + their base values
    this.tier = null;
    this.start = null;
  }

  /** Build the paddock for a race start: rank picks the population, grid/finish box define the chute. */
  build({ startNode, grid, finishBox, rank }) {
    this.clear();
    const T = this.tuning;
    const tier = (this.tier = paddockTier(rank, T));
    this.start = { x: startNode.x, z: startNode.z, node: startNode };
    this.grid = {
      edge: grid.edge, dir: grid.dir, s0: grid.s0 ?? 0,
      launchDist: grid.launchDist ?? grid.s0 ?? 0, launchEdge: grid.launchEdge ?? grid.edge,
    };
    this.finishBox = finishBox;
    const rng = mulberry32(((Math.floor(Math.random() * 0x7fffffff) ^ (startNode.id * 2654435761)) >>> 0));
    const wantSpec = randInt(rng, tier.spectators);
    const wantCars = tier.carType ? randInt(rng, tier.cars) : 0;

    // incident streets in the paddock's local frame; the launch street is the actual opening road of
    // the baked route (or the same-street continuation when the grid sits past a short split link)
    const launchEdge = this.grid.launchEdge;
    const inc = (this.map.adjacency[startNode.id] ?? []).map((a) => {
      const e = a.edge;
      const pts = a.atStart ? e.pts : e.pts.slice().reverse(); // from the start junction outward
      return { e, pts, line: new Polyline(pts.flat()), launch: e === launchEdge || e === grid.edge };
    }).filter((x) => !x.e.closed && (x.launch || x.e.len > 10));
    // The opening road may continue past a short split link; let the crowd line the whole launch
    // corridor in the route's actual opening direction instead of a perpendicular side street.
    if (Array.isArray(grid.launchPts) && grid.launchPts.length >= 2) {
      const launch = inc.find((x) => x.launch);
      if (launch) {
        launch.pts = grid.launchPts.map(([x, z]) => [x, z]);
        launch.line = new Polyline(launch.pts.flat());
        if (Number.isFinite(grid.launchW)) launch.e = { ...launch.e, w: Math.min(launch.e.w, grid.launchW) };
      }
    }
    inc.sort((a, b) => (a.launch ? -1 : 0) - (b.launch ? -1 : 0));

    // Side streets for the paddock: short links from the junction are followed straight along the same
    // street (across the tiny split edge), so both the crowd and the parked cars use the same kerb line.
    const sideStreets = this.buildSideStreets(startNode, inc);
    this._gridKeep = null;
    const spots = this.collectSpots({ startNode, inc, sideStreets, finishBox, want: wantSpec, rng });
    // Paddock cars first, so tuner cars parked among the crowd can clear the spots they occupy.
    const occupied = wantCars > 0 ? this.buildCars({ startNode, inc, sideStreets, finishBox, want: wantCars, tier, rng, spots }) : [];
    if (occupied?.length) this.pruneCrowdSpots(spots, occupied);
    if (spots.length) this.buildCrowd(spots, rng, tier);
    this.built = true;
    this.cheering = false;
    this.cheerT = 0;
    this.setVisible(true);
  }

  /** Take the paddock down: no crowd, parked cars or traffic records left behind. */
  clear() {
    this.setVisible(false);
    for (const car of this.cars) {
      const i = this.traffic.cars.indexOf(car);
      if (i >= 0) this.traffic.cars.splice(i, 1);
      car.model.root.removeFromParent();
      car.model.built?.geometry?.dispose?.();
    }
    this.cars = [];
    if (this.crowd) {
      for (const m of this.crowd.meshes) {
        m.geometry?.dispose?.();
        m.dispose?.();
      }
    }
    this.crowd = null;
    this.crowdArrays = [];
    this.group.clear();
    this.group.visible = false;
    this.built = false;
    this.visible = false;
    this.cheering = false;
    this.cheerT = 0;
    this.tier = null;
    this.start = null;
    this._gridKeep = null;
  }

  /** Show / hide the whole paddock, adding or removing its parked cars from the traffic pool. */
  setVisible(on) {
    if (!this.built) { this.group.visible = false; this.visible = false; return; }
    if (on === this.visible) return;
    this.visible = on;
    this.group.visible = on;
    const list = this.traffic.cars;
    for (const car of this.cars) {
      const i = list.indexOf(car);
      if (on) {
        car.knock = null;
        car.soft = 0;
        car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
        car.model.root.visible = true;
        car.model.root.position.set(car.home.x, car.home.y, car.home.z);
        car.model.root.rotation.set(0, car.home.yaw, 0);
        car.pos.x = car.home.x; car.pos.z = car.home.z;
        car.pos.dx = Math.sin(car.home.yaw); car.pos.dz = Math.cos(car.home.yaw);
        car.yaw = car.home.yaw;
        for (let k = 0; k < car.offsets.length; k++) {
          car.circles[k].x = car.home.x + car.pos.dx * car.offsets[k];
          car.circles[k].z = car.home.z + car.pos.dz * car.offsets[k];
        }
        if (i < 0) list.push(car);
      } else if (i >= 0) list.splice(i, 1);
    }
  }

  /** Cheer for `sec` seconds (GO and finish-line crossings). */
  cheer(sec) {
    if (!this.built || !(sec > 0)) return;
    this.cheerT = Math.max(this.cheerT, sec);
    if (!this.cheering) {
      this.cheering = true;
      this.applyCheer(true);
    }
  }

  /** Per-frame: cheer timer and distance culling (player + rivals). */
  update(dt, player, rivals = [], forceShow = false) {
    if (!this.built || !this.start) return;
    if (this.cheerT > 0) {
      this.cheerT -= dt;
      if (this.cheerT <= 0 && this.cheering) {
        this.cheering = false;
        this.applyCheer(false);
      }
    }
    let d = Math.hypot(player.pos.x - this.start.x, player.pos.z - this.start.z);
    for (const r of rivals) {
      if (!r?.pos) continue;
      const rd = Math.hypot(r.pos.x - this.start.x, r.pos.z - this.start.z);
      if (rd < d) d = rd;
    }
    const want = forceShow || d <= (this.visible ? this.tuning.hideDist : this.tuning.showDist);
    if (want !== this.visible) this.setVisible(want);
  }

  // --- crowd ------------------------------------------------------------------------------------------------
  /** Build a detailed, vertex-coloured crowd: one merged dancer mesh with varied outfits, hair and caps. */
  buildCrowd(spots, rng, tier) {
    const pb = new PartBuilder();
    const PANTS = ['#2c2f3c', '#3a3f55', '#4a4e66', '#5a4632', '#2f3d5c', '#34363f', '#3b3a48', '#5b5f72'];
    const SHOES = ['#1c1c22', '#f2f0e8', '#5a3a26', '#2b2f3a', '#8f2f36'];
    const CAPS = ['#24242c', '#c8323c', '#2f6fd6', '#f4f2ec', '#3fae6b', '#7b3fa0'];
    for (const s of spots) {
      const cheering = rng() < tier.armsUp;
      const k = 0.84 + rng() * 0.11, girth = rng() < 0.16 ? 1.16 + rng() * 0.22 : 1;
      const skin = pickSkin(rng), coat = pick(rng, OUTFITS);
      const cap = rng() < 0.2 ? pick(rng, CAPS) : null;
      const p = person({
        coat, legs: pick(rng, PANTS), shoes: pick(rng, SHOES), skin, hair: pick(rng, HAIR),
        scale: k, girth, long: !cap && rng() < 0.12, hood: !cap && rng() < 0.14,
        shirt: rng() < 0.28 ? '#f2f0ea' : null, cap, noArm: cheering ? 1 : 0,
      });
      if (cheering) { // one arm pumped up in the air
        const w = 0.5 * k * girth, sh = 1.6 * k, armW = 0.15 * k * Math.min(1.6, girth);
        const ax = w / 2 + armW / 2 + 0.005, depth = 0.18 * k * Math.min(1.5, girth);
        p.box(ax, sh + 0.14 * k, 0.02, armW, 0.68 * k, depth, coat);
        p.box(ax, sh + 0.55 * k, 0.03, 0.12 * k, 0.12 * k, 0.12 * k, skin);
      }
      const bounce = tier.idle.bounce * (0.58 + rng() * 0.76);
      const sway = tier.idle.sway * (0.6 + rng() * 0.75);
      const freq = tier.idle.freq * (0.9 + rng() * 0.2);
      dance(pb, p, s.x, s.y, s.z, s.rot, { phase: rng() * 6.28, bounce, sway, freq });
    }
    const g = pb.build().geometry;
    const n = g.getAttribute('position').count, A = new Float32Array(n * 4), X = new Float32Array(n * 3);
    for (const d of pb.dances ?? []) for (let i = d.start; i < d.end; i++) {
      A[i * 4] = d.phase; A[i * 4 + 1] = d.bounce; A[i * 4 + 2] = d.sway; A[i * 4 + 3] = d.base;
      X[i * 3] = d.ax; X[i * 3 + 1] = d.az; X[i * 3 + 2] = d.freq;
    }
    g.setAttribute('anim', new THREE.BufferAttribute(A, 4));
    g.setAttribute('animAxis', new THREE.BufferAttribute(X, 3));
    const mesh = new THREE.Mesh(g, dancerMaterial());
    mesh.name = 'race-paddock-crowd';
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    this.crowd = { meshes: [mesh], show(on) { mesh.visible = on; } };
    this.captureCrowdAnims(mesh);
  }

  /** Remember each dancer attribute array once, with its idle values, so cheer() scales the shader data. */
  captureCrowdAnims(mesh) {
    for (const key of ['anim', 'animAxis']) {
      const attr = mesh.geometry?.getAttribute?.(key);
      if (!attr?.array) continue;
      let rec = this.crowdArrays.find((r) => r.arr === attr.array);
      if (!rec) {
        rec = { arr: attr.array, base: new Float32Array(attr.array), attrs: [], key };
        this.crowdArrays.push(rec);
      }
      rec.attrs.push(attr);
    }
  }

  applyCheer(on) {
    const tier = this.tier;
    if (!tier) return;
    const extra = (tier.cheerMul ?? 1);
    const bounce = on ? 1 + (this.tuning.cheer.bounce - 1) * extra : 1;
    const freq = on ? 1 + (this.tuning.cheer.freq - 1) * extra : 1;
    for (const rec of this.crowdArrays) {
      const a = rec.arr, b = rec.base;
      if (rec.key === 'anim') {
        for (let i = 1; i < a.length; i += 4) a[i] = b[i] * bounce; // per-person bounce m
      } else {
        for (let i = 2; i < a.length; i += 3) a[i] = b[i] * freq; // per-person beats / s
      }
      for (const attr of rec.attrs) attr.needsUpdate = true;
    }
  }

  /** Is (x, z) in the launch/finish chute: the finish box plus every incident carriageway? */
  inChute(x, z, finishBox, inc) {
    const margin = this.tuning.chuteMargin;
    if (finishBox) {
      const dx = x - finishBox.x, dz = z - finishBox.z;
      const a = dx * finishBox.uz - dz * finishBox.ux, l = dx * finishBox.ux + dz * finishBox.uz;
      if (Math.abs(a) <= finishBox.hx + margin && Math.abs(l) <= finishBox.hz + margin) return true;
    }
    for (const ed of inc) {
      if (distToPolyline(x, z, ed.pts) <= ed.e.w / 2 + margin) return true;
    }
    return false;
  }

  /** Side streets for parked cars and their crowds: short incident links extended straight along the same street. */
  buildSideStreets(startNode, inc) {
    const launchEdges = new Set(inc.filter((x) => x.launch).map((x) => x.e));
    const sideStreets = [];
    for (const ed of inc) {
      if (ed.launch || ed.e.closed || ed.e.minor) continue;
      const pts = [], segW = [];
      const push = (q, ew) => {
        const last = pts[pts.length - 1];
        if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) <= 0.8) return;
        if (last) segW.push(ew);
        pts.push([q[0], q[1]]);
      };
      for (const q of ed.pts) push(q, ed.e.w);
      let len = ed.e.len, w = ed.e.w, cur = ed.e;
      let at = cur.a === startNode.id ? cur.b : cur.a;
      for (let hop = 0; len < 24 && hop < 4; hop++) {
        const n = pts.length;
        if (n < 2) break;
        let tx = pts[n - 1][0] - pts[n - 2][0], tz = pts[n - 1][1] - pts[n - 2][1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        let best = null, bs = -Infinity;
        for (const a of this.map.adjacency[at] ?? []) {
          const e2 = a.edge;
          if (!e2 || e2.closed || e2.minor || e2 === cur || launchEdges.has(e2)) continue;
          const p2 = a.atStart ? e2.pts : e2.pts.slice().reverse();
          if (p2.length < 2) continue;
          const dx = p2[1][0] - p2[0][0], dz = p2[1][1] - p2[0][1], dl = Math.hypot(dx, dz) || 1;
          const align = (dx * tx + dz * tz) / dl;
          if (align < 0.5) continue; // only continue straight, not round the corner
          const same = e2.name && cur.name && e2.name === cur.name;
          const score = align + (same ? 2 : 0);
          if (score > bs) { bs = score; best = { e2, p2 }; }
        }
        if (!best) break;
        for (let i = 1; i < best.p2.length; i++) push(best.p2[i], best.e2.w);
        len += best.e2.len; w = Math.min(w, best.e2.w); cur = best.e2;
        at = cur.a === at ? cur.b : cur.a;
      }
      if (len < 14) continue;
      sideStreets.push({ src: ed.e, e: { ...ed.e, w, len }, pts, segW, line: new Polyline(pts.flat()) });
    }
    return sideStreets;
  }

  /** Candidate spectator spots on the sidewalks outside the chute, launch street first. */
  collectSpots({ startNode, inc, sideStreets, finishBox, want, rng }) {
    const T = this.tuning;
    const bounds = this.map.bounds;
    const surface = this.city.surface;
    const world = this.city.world;
    const out = [];
    const used = [];
    const inBounds = (x, z) => x > bounds.minX + 2 && x < bounds.maxX - 2 && z > bounds.minZ + 2 && z < bounds.maxZ - 2;
    const add = (x, z, rot, relax = false) => {
      if (out.length >= want + 8) return false;
      if (!inBounds(x, z) || this.inChute(x, z, finishBox, inc)) return false;
      const h = surface?.heightAt?.(x, z) ?? 0;
      if (relax ? h < 0.02 : h < SLAB_H - 0.08) return false;
      if (world?.hits?.(x, z, 0.42)) return false;
      if (this.map.freight?.wallDist?.(x, z) < 4) return false;
      if (used.some((u) => Math.hypot(u.x - x, u.z - z) < 0.85)) return false;
      used.push({ x, z });
      const y = groundAt(x, z) + Math.max(0, h) + 0.02;
      out.push({ x, y, z, rot: rot + (rng() - 0.5) * 0.3 });
      return true;
    };

    // 1) along the incident streets' sidewalks, launch street first, both sides. Short side streets use
    // the same extended kerb line as the parked cars so spectators and angled cars stay together.
    for (const ed of inc) {
      if (out.length >= want + 4) break;
      const ext = sideStreets?.find((s) => s.src === ed.e);
      const e = ext ? ext.e : ed.e, line = ext ? ext.line : ed.line;
      const sEnd = Math.min(line.length - 2.5, ed.launch ? Math.max(32, this.grid.launchDist + 34) : 64);
      let s = 4.5;
      while (s < sEnd && out.length < want + 4) {
        const p = {};
        line.sample(s, p);
        if (!Number.isFinite(p.x + p.z + p.dx + p.dz)) break;
        const sides = rng() < 0.5 ? [1, -1] : [-1, 1];
        for (const side of sides) {
          const off = e.w / 2 + T.chuteMargin + T.sidewalkSetback + rng() * 0.5;
          const ox = -p.dz * side, oz = p.dx * side; // right / left of travel from the start junction
          const x = p.x + ox * off, z = p.z + oz * off;
          const rot = Math.atan2(-ox, -oz); // face the street
          add(x, z, rot);
          if (out.length < want + 4 && rng() < 0.35) { // a second row on a wide walk
            const off2 = off + T.rowGap;
            add(p.x + ox * off2, p.z + oz * off2, rot);
          }
        }
        s += T.spectatorSpacing[0] + rng() * (T.spectatorSpacing[1] - T.spectatorSpacing[0]);
      }
    }
    // 2) fallback: walk a ring around the landmark corner looking for clear sidewalk / plaza spots
    if (out.length < want) {
      for (let r = 12; r <= 72 && out.length < want; r += 2.4) {
        for (let k = 0; k < 20 && out.length < want; k++) {
          const a = (k / 20) * Math.PI * 2 + rng() * 0.15;
          const x = startNode.x + Math.cos(a) * r, z = startNode.z + Math.sin(a) * r;
          add(x, z, Math.atan2(startNode.x - x, startNode.z - z));
        }
      }
    }
    // 3) fill the tier: allow a low plaza/paving surface if the sidewalk walks did not yield enough spots
    if (out.length < want) {
      for (let r = 10; r <= 84 && out.length < want; r += 2.2) {
        for (let k = 0; k < 24 && out.length < want; k++) {
          const a = (k / 24) * Math.PI * 2 + rng() * 0.2;
          const x = startNode.x + Math.cos(a) * r, z = startNode.z + Math.sin(a) * r;
          add(x, z, Math.atan2(startNode.x - x, startNode.z - z), true);
        }
      }
    }
    return out.slice(0, want);
  }

  // --- parked paddock cars ------------------------------------------------------------------------------------
  /** Points along the launch-grid lanes (player + rivals): parked cars must stay clear of these at GO. */
  gridKeepPoints() {
    if (this._gridKeep) return this._gridKeep;
    const pts = [], g = this.grid, T = this.traffic;
    if (g?.edge) {
      const lanes = Math.max(1, Math.min(2, T.lanesFor(g.edge).length || 1));
      for (let lane = 0; lane < lanes; lane++) {
        // Full-length lane path (not clipped at the far junction), matching race.js grid placement so
        // the whole grid stays protected even when the opening edge is a short split link.
        const edgePts = g.dir > 0 ? g.edge.pts : g.edge.pts.slice().reverse();
        const off = T.lanesFor(g.edge)[lane] ?? 0;
        const path = new Polyline(offsetPolyline(edgePts, off).flat());
        const s0 = Math.max(0, (g.s0 ?? 0) - 10), s1 = Math.min(path.length, (g.s0 ?? 0) + 46);
        for (let s = s0; s <= s1; s += 2) {
          const q = {};
          path.sample(s, q);
          if (Number.isFinite(q.x + q.z)) pts.push({ x: q.x, z: q.z });
        }
      }
    }
    return (this._gridKeep = pts);
  }

  /** True if the parked car's collider chain keeps clear of the launch grid and its opening lanes. */
  clearOfGrid(x, z, fx, fz) {
    const pts = this.gridKeepPoints(), T = this.tuning;
    if (!pts.length) return true;
    const margin = T.tunerClear;
    for (const o of [1.45, 0, -1.45]) {
      const cx = x + fx * o, cz = z + fz * o;
      for (const p of pts) if (Math.hypot(cx - p.x, cz - p.z) < margin) return false;
    }
    return true;
  }

  /** Remove crowd spots that fall inside a parked tuner car so nobody stands inside its body. */
  pruneCrowdSpots(spots, placed) {
    const halfL = 2.45, halfW = 1.22;
    for (let i = spots.length - 1; i >= 0; i--) {
      const sp = spots[i];
      if (placed.some((q) => {
        const dx = sp.x - q.x, dz = sp.z - q.z;
        const along = dx * q.fx + dz * q.fz, across = dx * q.fz - dz * q.fx;
        return Math.abs(along) <= halfL + 0.15 && Math.abs(across) <= halfW + 0.22;
      })) spots.splice(i, 1);
    }
  }

  /**
   * Top-tier show cars: parked on the sidewalk among the crowd clusters, angled 25–45° off the road
   * tangent, nose toward the roadway, with the front corner protruding 0.6–1.2 m past the kerb into the
   * outer edge of the street. The launch-grid lanes stay clear. Returns their footprints.
   */
  placeTunerCars({ placed, want, inc, sideStreets, rng, spots, halfL, halfW }) {
    const T = this.tuning;
    const surface = this.city.surface, world = this.city.world, bounds = this.map.bounds;
    const inBounds = (x, z) => x > bounds.minX + 3 && x < bounds.maxX - 3 && z > bounds.minZ + 3 && z < bounds.maxZ - 3;
    const streets = [];
    for (const ed of inc) {
      const ext = sideStreets.find((s) => s.src === ed.e);
      streets.push({ e: ext ? ext.e : ed.e, line: ext ? ext.line : ed.line, segW: ext?.segW ?? null, launch: !!ed.launch });
    }
    const widthAt = (st, s) => {
      if (!st.segW?.length) return st.e.w;
      const line = st.line;
      let lo = 0, hi = line.segs - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (line.cum[mid] <= s) lo = mid; else hi = mid - 1;
      }
      return st.segW[Math.min(lo, st.segW.length - 1)] ?? st.e.w;
    };
    const DEG = Math.PI / 180, q = {};
    // (drivable streets near the paddock: reject a spot if another street's centreline is clearly nearer,
    // so every car sits on one clear kerb line rather than in the mouth of an angled junction/plaza)
    const sx = this.start?.x ?? 0, sz = this.start?.z ?? 0;
    const nearEdges = (this.map.edges ?? []).filter((e) => e.ai && !e.closed && e.len > 10 &&
      e.pts.some(([px, pz]) => Math.abs(px - sx) < 130 && Math.abs(pz - sz) < 130));
    const nearestStreet = (x, z) => {
      let best = { d: Infinity, ux: 1, uz: 0, nx: 0, nz: 1, qx: x, qz: z, w: 0 };
      for (const e of nearEdges) {
        const pts = e.pts;
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const qx = ax + dx * t, qz = az + dz * t;
          const d = Math.hypot(x - qx, z - qz);
          if (d < best.d) {
            const l = Math.sqrt(l2) || 1, ux = dx / l, uz = dz / l;
            best = { d, ux, uz, nx: -uz, nz: ux, qx, qz, w: e.w };
          }
        }
      }
      return best;
    };
    for (const minNear of [2, 1, 0]) { // (crowd clusters first; last pass just keeps the paddock populated)
      for (const st of streets) {
        if (placed.length >= want) break;
        const e = st.e, line = st.line;
        if (!line || line.length < 12) continue;
        const sEnd = Math.min(line.length - 4, st.launch ? Math.max(34, (this.grid?.launchDist ?? this.grid?.s0 ?? 0) + 38) : 64);
        const sides = rng() < 0.5 ? [1, -1] : [-1, 1];
        // start clear of the junction mouth and short split links so the car's kerb line is unambiguous
        const maxW = st.segW?.length ? Math.max(e.w, ...st.segW) : e.w;
        const s0 = Math.max(14, maxW / 2 + 4);
        for (const side of sides) {
          if (placed.length >= want) break;
          for (let s = s0; s <= sEnd && placed.length < want; s += 3.2) {
            line.sample(s, q);
            if (!Number.isFinite(q.x + q.z + q.dx + q.dz)) continue;
            const localW = widthAt(st, s), halfRoad = localW / 2;
            if (minNear > 0) { // is there a crowd cluster on this side of the street here?
              const ox = -q.dz * side, oz = q.dx * side;
              const here = spots.some((sp) => {
                const dx = sp.x - q.x, dz = sp.z - q.z;
                const lat = dx * ox + dz * oz, along = dx * q.dx + dz * q.dz;
                return lat > 0.8 && lat < 9 && Math.abs(along) < 6.5;
              });
              if (!here) continue;
            }
            for (let attempt = 0; attempt < 4 && placed.length < want; attempt++) {
              const deg = T.tunerAngle[0] + rng() * (T.tunerAngle[1] - T.tunerAngle[0]);
              const th = deg * DEG, sn = Math.sin(th), cs = Math.cos(th);
              const along = rng() < 0.5 ? 1 : -1; // nose points up or down the street as well as in toward the road
              const latExt = halfL * sn + halfW * cs;
              const protrude = T.tunerNose[0] + rng() * (T.tunerNose[1] - T.tunerNose[0]);
              const off = halfRoad + latExt - protrude; // lateral offset of the car's centre from the road centreline
              const ox = -q.dz * side, oz = q.dx * side;
              const x = q.x + ox * off, z = q.z + oz * off;
              const fx = q.dx * along * cs - ox * sn, fz = q.dz * along * cs - oz * sn;
              const yaw = Math.atan2(fx, fz);
              if (!inBounds(x, z)) continue;
              if ((surface?.heightAt?.(x, z) ?? 0) < SLAB_H - 0.08) continue; // the body sits on the sidewalk
              if (this.map.freight?.wallDist?.(x, z) < 5) continue;
              if (!this.clearOfGrid(x, z, fx, fz)) continue;
              // verify the car also reads correctly against the nearest street centreline
              const ns = nearestStreet(x, z);
              if (ns.d < off - 0.6) continue;
              const relNear = Math.acos(Math.min(1, Math.abs(fx * ns.ux + fz * ns.uz))) / DEG;
              if (relNear < 25.2 || relNear > 44.8) continue;
              // keep clear of walls, static street furniture and the rest of the crowd's kerb line
              const rx = fz, rz = -fx;
              let minNearLat = Infinity;
              for (const [l, a] of [[halfL, 0], [halfL, halfW], [halfL, -halfW], [-halfL, halfW], [-halfL, -halfW]]) {
                const px = x + fx * l + rx * a, pz = z + fz * l + rz * a;
                minNearLat = Math.min(minNearLat, Math.abs((px - ns.qx) * ns.nx + (pz - ns.qz) * ns.nz));
              }
              const protNear = ns.w / 2 - minNearLat;
              if (protNear < 0.61 || protNear > 1.19) continue;
              let clear = true;
              for (const [l, a, r] of [[0, 0, 0.85], [-halfL * 0.7, 0, 0.5], [-halfL * 0.6, -halfW * 0.6, 0.3], [-halfL * 0.6, halfW * 0.6, 0.3], [halfL * 0.25, 0, 0.35]]) {
                if (world?.hits?.(x + fx * l + rx * a, z + fz * l + rz * a, r)) { clear = false; break; }
              }
              if (!clear) continue;
              const near = spots.filter((sp) => Math.hypot(sp.x - x, sp.z - z) < 7.5).length;
              if (near < minNear) continue;
              if (placed.some((c) => Math.hypot(c.x - x, c.z - z) < T.tunerGap)) continue;
              if (this.traffic.cars.some((c) => (c.path || c.parked) && Math.hypot(c.pos.x - x, c.pos.z - z) < 7.5)) continue;
              const color = pick(rng, T.tunerColors), variant = Math.floor(rng() * T.tunerVariants);
              placed.push({ x, z, fx, fz, yaw, kind: 'tuner', color, variant, halfL, halfW, tunerAngleDeg: deg, tunerProtrude: protrude, roadW: localW });
              break;
            }
          }
        }
      }
      if (placed.length >= want) break;
    }
    return placed;
  }

  buildCars({ startNode, inc, sideStreets, finishBox, want, tier, rng, spots = [] }) {
    const T = this.tuning;
    const surface = this.city.surface;
    const world = this.city.world;
    const bounds = this.map.bounds;
    const inBounds = (x, z) => x > bounds.minX + 3 && x < bounds.maxX - 3 && z > bounds.minZ + 3 && z < bounds.maxZ - 3;
    const boxLocal = (x, z) => {
      if (!finishBox) return { a: 999, l: 999 };
      const dx = x - finishBox.x, dz = z - finishBox.z;
      return { a: dx * finishBox.uz - dz * finishBox.ux, l: dx * finishBox.ux + dz * finishBox.uz };
    };
    const halfL = 2.45, halfW = 1.22;
    const clearOfChute = (x, z, fx, fz) => {
      // the whole angled car footprint must be outside the finish box + margin, on the side-street carriageway
      const rx = fz, rz = -fx;
      for (const l of [-halfL, 0, halfL]) for (const a of [-halfW, 0, halfW]) {
        const px = x + fx * l + rx * a, pz = z + fz * l + rz * a;
        const p = boxLocal(px, pz);
        if (Math.abs(p.a) <= finishBox.hx + T.chuteMargin + 0.8 && Math.abs(p.l) <= finishBox.hz + T.chuteMargin + 0.8) return false;
        if ((surface?.heightAt?.(px, pz) ?? 0) > SLAB_H - 0.08) return false; // must be on the carriageway, not the walk
        if (world?.hits?.(px, pz, 0.72)) return false;
      }
      return true;
    };
    const placed = [];
    if (tier.carType === 'tuner') {
      // Angled show cars in the sidewalk crowd along the start/finish paddock.
      this.placeTunerCars({ placed, want, inc, sideStreets, rng, spots, halfL, halfW });
    } else {
      // Mid-rank civilian cars: parked along the kerb lane of the side streets at the junction.
      for (const pass of [0, 1]) { // pass 0: one side, pass 1: both sides where the road is wide enough
        for (const ed of sideStreets) {
          if (placed.length >= want) break;
          const e = ed.e, line = ed.line;
          const sides = pass === 0 ? [1] : (e.w >= 9 ? [1, -1] : []);
          for (const side of sides) {
            if (placed.length >= want) break;
            const halfRoad = e.w / 2;
            // largest nose-in angle up to carAngle that keeps the angled car on its own side of the kerb lane
            let ang = null;
            for (let deg = T.carAngle; deg >= 24; deg -= 2) {
              const a = (deg * Math.PI) / 180, ext = halfL * Math.sin(a) + halfW * Math.cos(a);
              if (halfRoad >= 2 * ext + T.carKerbGap + 0.2) { ang = a; break; }
            }
            if (ang == null) continue;
            const latExt = halfL * Math.sin(ang) + halfW * Math.cos(ang);
            const off = Math.max(0, halfRoad - latExt - T.carKerbGap); // centre offset from the street centreline
            const ca = Math.cos(ang), sa = Math.sin(ang);
            for (let s = Math.max(T.carBand[0], T.carClear); s <= Math.min(line.length - 4, T.carBand[1]); s += T.carGap) {
              if (placed.length >= want) break;
              const p = {};
              line.sample(s, p);
              if (!Number.isFinite(p.x + p.z + p.dx + p.dz)) continue;
              const ox = -p.dz * side, oz = p.dx * side; // outward toward this side's kerb
              const x = p.x + ox * off, z = p.z + oz * off;
              if (!inBounds(x, z)) continue;
              // nose points toward the kerb and angled down the street: a parked show car, not a racer
              const fx = p.dx * ca + ox * sa, fz = p.dz * ca + oz * sa, yaw = Math.atan2(fx, fz);
              if (!clearOfChute(x, z, fx, fz)) continue;
              if (this.map.freight?.wallDist?.(x, z) < 5) continue;
              if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 5.8)) continue;
              if (this.traffic.cars.some((c) => (c.path || c.parked) && Math.hypot(c.pos.x - x, c.pos.z - z) < 8)) continue;
              const kind = rng() < 0.25 ? 'van' : 'sedan';
              const color = pick(rng, T.civilianColors);
              placed.push({ x, z, fx, fz, yaw, kind, color, variant: 0 });
            }
          }
        }
        if (placed.length >= want) break;
      }
    }
    for (const q of placed) {
      const model = buildCarModel(q.kind, q.color, { variant: q.variant });
      const y = groundAt(q.x, q.z) + Math.max(0, surface?.heightAt?.(q.x, q.z) ?? 0);
      model.root.position.set(q.x, y, q.z);
      model.root.rotation.order = 'YXZ';
      model.root.rotation.y = q.yaw;
      this.group.add(model.root);
      const offsets = [1.45, 0, -1.45];
      const r = 1.12;
      const car = {
        id: `paddock-${q.kind}`, kind: q.kind, parked: true, paddock: true, kerb: true, halfW: (model.width ?? 2.3) / 2,
        model, half: model.length / 2, offsets, mass: q.kind === 'tuner' ? 1.2 : 1.05, elev: 0, caught: false, path: null,
        speed: 0, yaw: q.yaw, siren: null, sirenOn: false, knock: null, soft: 0, pull: 0, dwell: 0, served: null,
        bump: { x: 0, z: 0, vx: 0, vz: 0 },
        pos: { x: q.x, z: q.z, dx: q.fx, dz: q.fz },
        circles: offsets.map((o) => ({ x: q.x + q.fx * o, z: q.z + q.fz * o, r })),
        home: { x: q.x, y, z: q.z, yaw: q.yaw },
        tunerAngleDeg: q.tunerAngleDeg, tunerProtrude: q.tunerProtrude, roadW: q.roadW, // (top-tier angled show cars)
        // (parked: true makes the race AI and ordinary traffic treat this car as an obstacle in traffic.cars)
      };
      this.cars.push(car);
    }
    return tier.carType === 'tuner' ? placed : [];
  }
}
