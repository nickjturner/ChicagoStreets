// crosswalks.js — where the sidewalk crowd crosses the street: the zebras at the signalised junctions (city.js
// buildMarkings paints one on every approach of every junction with a clearance; the ones at lights are these), each
// with its two kerb ends — a waiting area for a group behind each kerb, and the signal axis the crossing walks with.
//
// A crossing over a road whose traffic runs north–south walks while east–west has the green (traffic.js Signals: one
// city-wide cycle), and the other way round. Built lazily, the junctions round each block as its walk lines are built
// (sidewalk-crowd.js Walkways.build): each end is hooked onto the nearest sample of that block's walk lines, where a
// walker going by may turn off to cross.
import { Polyline } from './path.js';
import { liftableBridges } from './bridges.js';
import { SLAB_H } from './mapData.js';

const G = 60; // m: the junctions' index squares
const KEY = (i, j) => (i + 4096) * 8192 + (j + 4096);
// waiting spots behind a kerb: rows in from the kerb, across the zebra's 2.8 m (front row first)
const DEPTHS = [0.6, 1.25, 1.9, 2.55];
const ACROSS = [-0.35, 0.35, -1.0, 1.0];

export class Crosswalks {
  constructor(ctx) {
    this.ctx = ctx;
    const map = ctx.map;
    this.noPaint = new Set(liftableBridges(map).map((b) => map.edges[b.edge]).filter(Boolean));
    // (as buildMarkings: where highway links merge or fork nobody crosses on foot)
    const rampJoin = (n) => {
      const arms = map.adjacency[n.id];
      return arms.every(({ edge }) => /_link$/.test(edge.cls ?? '')) ||
        (!n.signal && arms.every(({ edge }) => /_link$/.test(edge.cls ?? '') || (/^(motorway|trunk)$/.test(edge.cls ?? '') && edge.one)));
    };
    this.byCell = new Map();
    for (const n of map.nodes) {
      if (!n.signal || !n.clear || rampJoin(n)) continue;
      const k = KEY(Math.floor(n.x / G), Math.floor(n.z / G));
      (this.byCell.get(k) ?? this.byCell.set(k, []).get(k)).push(n);
    }
    this.built = new Set(); // node ids done
    this.at = new Map(); // node id → its crossings
    this.lines = new Map(); // edge → its Polyline
    this.list = []; // every crossing built so far
    this._a = { x: 0, z: 0, dx: 0, dz: 0 };
  }

  /** The crossings' ends inside the box (x0…x1, z0…z1), their junctions built first if they aren't yet. */
  endsIn(x0, z0, x1, z1) {
    const out = [], M = 40; // (a junction's middle is up to ~25 m from its kerbs)
    for (let i = Math.floor((x0 - M) / G); i <= Math.floor((x1 + M) / G); i++) for (let j = Math.floor((z0 - M) / G); j <= Math.floor((z1 + M) / G); j++) {
      for (const n of this.byCell.get(KEY(i, j)) ?? []) {
        if (!this.built.has(n.id)) { this.built.add(n.id); this.buildNode(n); }
        for (const C of this.at.get(n.id) ?? []) for (const E of C.ends) if (E.kx >= x0 && E.kx <= x1 && E.kz >= z0 && E.kz <= z1) out.push(E);
      }
    }
    return out;
  }

  buildNode(n) {
    const { map, surface, decks, onSidewalk } = this.ctx;
    const slab = (x, z) => (surface?.heightAt?.(x, z) ?? 0) >= SLAB_H - 0.05;
    const mine = [];
    this.at.set(n.id, mine);
    for (const { edge: e, atStart } of map.adjacency[n.id]) {
      if (e.minor || e.openBridge || this.noPaint.has(e) || e.len < n.clear + 7) continue;
      const s = atStart ? n.clear + 1.7 : e.len - n.clear - 1.7; // (the zebra's middle: city.js paints it clear + 0.3 … + 3.1)
      if (Math.abs(decks?.edgeY?.(e, s) ?? 0) > 0.3) continue; // (up on a deck, down a lower level: not out on the street)
      let pl = this.lines.get(e);
      if (!pl) this.lines.set(e, (pl = new Polyline(e.pts.flat())));
      const a = pl.sample(s, this._a);
      const rx = a.dx, rz = a.dz, qx = -rz, qz = rx, hw = e.w / 2, cx = a.x, cz = a.z;
      // each kerb: out from inside the road's edge to the first of the slab
      const kerb = (sg) => {
        if (slab(cx + qx * sg * Math.max(0.5, hw - 2), cz + qz * sg * Math.max(0.5, hw - 2))) return null;
        for (let l = Math.max(0.5, hw - 2); l <= hw + 4; l += 0.25) if (slab(cx + qx * sg * l, cz + qz * sg * l)) return l;
        return null;
      };
      const kp = kerb(1), km = kerb(-1);
      if (kp == null || km == null) continue;
      const C = { id: `${n.id}:${e.id}`, node: n, edge: e, x: cx, z: cz, rx, rz, axis: Math.abs(rz) > Math.abs(rx) ? 'NS' : 'EW', len: kp + km, ends: [] };
      for (const [sg, K] of [[1, kp], [-1, km]]) {
        const ox = -qx * sg, oz = -qz * sg; // (out from this kerb across the road)
        const kx = cx + qx * sg * K, kz = cz + qz * sg * K;
        const slots = [];
        for (let d = 0; d < DEPTHS.length; d++) for (const u of ACROSS) {
          const x = kx - ox * DEPTHS[d] + rx * u, z = kz - oz * DEPTHS[d] + rz * u;
          if (onSidewalk(x, z, 0.3)) slots.push({ x, z, row: d, taken: null });
        }
        if (slots.length < 3) { C.ends.length = 0; break; }
        C.ends.push({ crossing: C, sg, kx, kz, ox, oz, face: Math.atan2(ox, oz), slots, waiters: [], runs: [], go: false, other: null });
      }
      if (C.ends.length !== 2) continue;
      C.ends[0].other = C.ends[1];
      C.ends[1].other = C.ends[0];
      mine.push(C);
      this.list.push(C);
    }
  }
}
