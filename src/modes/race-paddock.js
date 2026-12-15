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
import { buildCarModel } from '../car.js';
import { groundAt } from '../terrain.js';
import { SLAB_H, mulberry32 } from '../mapData.js';
import { Polyline } from '../path.js';
import { standingCrowd } from '../park-events.js';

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
    this.grid = { edge: grid.edge, dir: grid.dir, s0: grid.s0 ?? 0 };
    this.finishBox = finishBox;
    const rng = mulberry32(((Math.floor(Math.random() * 0x7fffffff) ^ (startNode.id * 2654435761)) >>> 0));
    const wantSpec = randInt(rng, tier.spectators);
    const wantCars = tier.carType ? randInt(rng, tier.cars) : 0;

    // incident streets in the paddock's local frame
    const inc = (this.map.adjacency[startNode.id] ?? []).map((a) => {
      const e = a.edge;
      const pts = a.atStart ? e.pts : e.pts.slice().reverse(); // from the start junction outward
      return { e, pts, line: new Polyline(pts.flat()), launch: e === grid.edge };
    }).filter((x) => x.e.len > 10 && !x.e.closed);
    inc.sort((a, b) => (a.launch ? -1 : 0) - (b.launch ? -1 : 0));

    const spots = this.collectSpots({ startNode, inc, finishBox, want: wantSpec, rng });
    if (spots.length) {
      const crowd = standingCrowd(spots, rng, { ...tier.idle, armsUp: tier.armsUp });
      this.crowd = crowd;
      for (const m of crowd.meshes) {
        this.group.add(m);
        this.captureCrowdAnims(m);
      }
    }
    if (wantCars > 0) this.buildCars({ startNode, inc, finishBox, want: wantCars, tier, rng });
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

  /** Candidate spectator spots on the sidewalks outside the chute, launch street first. */
  collectSpots({ startNode, inc, finishBox, want, rng }) {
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

    // 1) along the incident streets' sidewalks, launch street first, both sides
    for (const ed of inc) {
      if (out.length >= want + 4) break;
      const e = ed.e, line = ed.line;
      const sEnd = Math.min(line.length - 2.5, ed.launch ? Math.max(32, this.grid.s0 + 34) : 52);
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
  buildCars({ startNode, inc, finishBox, want, tier, rng }) {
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
    const clearOfChute = (x, z, fx, fz, half) => {
      // the car itself, and its nose and tail, must be outside the finish box + margin, and on a side street
      for (const t of [-half, 0, half]) {
        const px = x + fx * t, pz = z + fz * t;
        const p = boxLocal(px, pz);
        if (Math.abs(p.a) <= finishBox.hx + T.chuteMargin + 0.8 && Math.abs(p.l) <= finishBox.hz + T.chuteMargin + 0.8) return false;
        if ((surface?.heightAt?.(px, pz) ?? 0) > SLAB_H - 0.08) return false; // must be on the carriageway, not the walk
        if (world?.hits?.(px, pz, 1.25)) return false;
      }
      return true;
    };
    const placed = [];
    const sideStreets = inc.filter((x) => !x.launch && x.e.len > 22 && !x.e.minor);
    // try curb sides of the other streets at the junction, outside the finish box and launch chute
    for (const pass of [0, 1]) { // pass 0: one side, pass 1: both sides where the road is wide enough
      for (const ed of sideStreets) {
        if (placed.length >= want) break;
        const e = ed.e, line = ed.line;
        const sides = pass === 0 ? [1] : (e.w >= 9 ? [1, -1] : []);
        for (const side of sides) {
          if (placed.length >= want) break;
          const lat = side * Math.max(0, e.w / 2 - 1.32);
          for (let s = Math.max(T.carBand[0], T.carClear); s <= Math.min(line.length - 4, T.carBand[1]); s += T.carGap) {
            if (placed.length >= want) break;
            const p = {};
            line.sample(s, p);
            if (!Number.isFinite(p.x + p.z + p.dx + p.dz)) continue;
            const ox = -p.dz * side, oz = p.dx * side;
            const x = p.x + ox * lat, z = p.z + oz * lat;
            if (!inBounds(x, z)) continue;
            const fx = p.dx, fz = p.dz, yaw = Math.atan2(fx, fz);
            const half = 2.45; // about half a car length, checked nose / centre / tail
            if (!clearOfChute(x, z, fx, fz, half)) continue;
            if (this.map.freight?.wallDist?.(x, z) < 5) continue;
            if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 5.8)) continue;
            if (this.traffic.cars.some((c) => (c.path || c.parked) && Math.hypot(c.pos.x - x, c.pos.z - z) < 8)) continue;
            const kind = tier.carType === 'tuner' ? 'tuner' : (rng() < 0.25 ? 'van' : 'sedan');
            const color = kind === 'tuner' ? pick(rng, T.tunerColors) : pick(rng, T.civilianColors);
            const variant = kind === 'tuner' ? Math.floor(rng() * T.tunerVariants) : 0;
            placed.push({ x, z, fx, fz, yaw, kind, color, variant });
          }
        }
      }
      if (placed.length >= want) break;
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
      };
      this.cars.push(car);
    }
  }
}
