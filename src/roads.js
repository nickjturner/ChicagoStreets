// roads.js — the multi-level street network: raised decks where a street really passes over another
// (Lake Shore Drive's viaducts over Illinois / Grand / Randolph, the Congress–Eisenhower structure over
// Franklin, Wacker and Canal …) and the flat street-level lids over sunk tunnels (Michigan over Grand, Wabash
// over Hubbard and Illinois).
//
// The bake gives every raised edge a height profile `prof` (cm above street grade, evenly sampled
// along the edge). Here we build the decks (asphalt top, slab or solid embankment, parapets, piers,
// junction pads) in the same outline-free toon style, and answer "which deck is under (x, z)?" for
// level-aware driving: on a deck you collide with its parapets and with buildings; underneath you drive
// on the street below and only the piers / embankments are in your way.
import { CollisionWorld } from './collision.js';
import { PALETTE } from './materials.js';
import { GEO, place } from './builder.js';

const UP = [0, 1, 0];
const SLAB = 0.9; // deck slab depth
const PARAPET = 0.95, PAR_W = 0.36; // concrete parapet on each deck edge
// a raised road has to read as raised: pale concrete fascia + parapet, a dark steel railing on top,
// darker girders under open spans and round columns on cap beams (bents) either side of every street below
const FASCIA = '#d9d4ca', FASCIA_DARK = '#b9b3a6', WALL = '#c2bcaf', GIRDER = '#6c7488', COLUMN = '#c9c4b8', CAPBEAM = '#b3ad9f', STEEL = '#4b5566';
const OPEN_BELOW = 2.8; // above this the deck is open underneath (a car still clears it); below it the ramp is a solid embankment

export class Decks {
  constructor(map) {
    this.map = map;
    this.world = new CollisionWorld(24); // parapets: only felt while driving on a deck
    this.list = [];
    for (const e of map.edges) {
      if (!e.prof) continue;
      const cum = [0];
      for (let i = 1; i < e.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]));
      const d = { edge: e, pts: e.pts, cum, len: cum[cum.length - 1], prof: e.prof.map((c) => c / 100), w: e.w };
      // river spans on this edge are drawn by bridges.js (grated bascule / high bridge), not as plain deck
      d.wet = (map.bridges ?? []).filter((b) => map.edges[b.edge] === e && b.s0 != null).map((b) => [b.s0 + 1, b.s1 - 1]);
      const xs = e.pts.map((p) => p[0]), zs = e.pts.map((p) => p[1]);
      const pad = e.w / 2 + 2;
      d.box = { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, z0: Math.min(...zs) - pad, z1: Math.max(...zs) + pad };
      this.list.push(d);
    }
    this.byEdge = new Map(this.list.map((d) => [d.edge, d]));
    this._near = { s: 0, d: 0, x: 0, z: 0, dx: 0, dz: 0 };
  }

  /** Height (m above grade) of a raised edge at arc length s. */
  heightAt(d, s) {
    const n = d.prof.length - 1;
    const f = Math.max(0, Math.min(n, (s / d.len) * n));
    const i = Math.min(n - 1, Math.floor(f));
    return d.prof[i] + (d.prof[i + 1] - d.prof[i]) * (f - i);
  }

  /** Collision filter: only parapets at (about) the height you're driving at. */
  atLevel(y) {
    this._lvY = y;
    return (this._lvF ??= (it) => Math.abs((it.tag?.y ?? 0) - this._lvY) < 1.6);
  }

  /** Height profile lookup by edge (0 for edges at grade). */
  edgeY(edge, s) {
    const d = this.byEdge.get(edge);
    return d ? this.heightAt(d, s) : 0;
  }

  nearest(d, x, z, out) {
    let best = Infinity;
    for (let i = 1; i < d.pts.length; i++) {
      const [ax, az] = d.pts[i - 1], [bx, bz] = d.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, dist = Math.hypot(x - px, z - pz);
      if (dist < best) {
        best = dist;
        const L = Math.sqrt(L2);
        out.s = d.cum[i - 1] + L * t;
        out.d = dist;
        out.x = px; out.z = pz; out.dx = dx / L; out.dz = dz / L;
      }
    }
    return out;
  }

  /** Every deck surface over (x, z): [{ y, deck }] (y = m above street grade). */
  query(x, z, out = []) {
    out.length = 0;
    for (const d of this.list) {
      const b = d.box;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      const n = this.nearest(d, x, z, this._near);
      if (n.d > d.w / 2 + 0.6) continue;
      const y = this.heightAt(d, n.s);
      if (y > 0.02) out.push({ y, deck: d });
    }
    return out;
  }

  /**
   * Deck geometry + colliders. Ground-level colliders (embankment sides, piers) go into the main world
   * tagged 'ground'; parapets go into this.world.
   */
  build(ctx) {
    const { B, world, overheads, map } = ctx;
    const nodeRaisedJunction = (n) => {
      const node = map.nodes[n];
      return (node.h ?? 0) > 0.05 && map.adjacency[n].filter((a) => !a.edge.minor).length >= 3;
    };
    const P = {}, Q = {};
    // other streets at grade that run under / across a deck: the deck stays open (a slab) over them and
    // never drops a street-level wall into their lanes
    const streets = map.edges.filter((o) => !o.minor && !this.byEdge.has(o)).map((o) => {
      const xs = o.pts.map((p) => p[0]), zs = o.pts.map((p) => p[1]);
      return { o, x0: Math.min(...xs) - o.w, x1: Math.max(...xs) + o.w, z0: Math.min(...zs) - o.w, z1: Math.max(...zs) + o.w };
    });
    const onStreet = (x, z, pad) => streets.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && distTo(x, z, b.o.pts) < b.o.w / 2 + pad);
    // streets sunk in a tunnel trench: a low deck over one (Michigan over Grand) is a flat lid with a full
    // slab edge — the tunnel mouth's headwall
    const sunkList = this.list.filter((o) => Math.min(...o.prof) < -1);
    const sunkBelow = (x, z) => {
      let y = 0;
      for (const o of sunkList) {
        const b = o.box;
        if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
        const n = this.nearest(o, x, z, this._sb ?? (this._sb = {}));
        if (n.d < o.w / 2 + 0.5) y = Math.min(y, this.heightAt(o, n.s));
      }
      return y;
    };
    for (const d of this.list) {
      const e = d.edge, hw = d.w / 2;
      const step = 2;
      const nearJunction = (s) => (nodeRaisedJunction(e.a) && s < hw + 6) || (nodeRaisedJunction(e.b) && s > d.len - hw - 6);
      let chunk = null;
      for (let s = 0; s < d.len - 1e-3; s += step) {
        const s1 = Math.min(d.len, s + step);
        this.sample(d, s, P);
        this.sample(d, s1, Q);
        const ya = this.heightAt(d, s), yb = this.heightAt(d, s1);
        if (ya < 0.03 && yb < 0.03) { chunk = null; continue; }
        if (d.wet.some(([a, b]) => s >= a && s1 <= b)) { chunk = null; continue; }
        const L = (p, l, y) => [p.x - p.dz * l, y, p.z + p.dx * l];
        // asphalt deck top
        B.face(L(P, -hw, ya), L(P, hw, ya), L(Q, hw, yb), L(Q, -hw, yb), UP, PALETTE.asphalt, { cast: false, surface: 'asphalt' });
        // sides: slab when the street passes underneath, solid embankment / ramp wall otherwise
        const overStreet = onStreet((P.x + Q.x) / 2, (P.z + Q.z) / 2, hw);
        const lid = Math.max(ya, yb) < OPEN_BELOW && sunkBelow((P.x + Q.x) / 2, (P.z + Q.z) / 2) < -1.5;
        const openA = ya > OPEN_BELOW || overStreet || lid, openB = yb > OPEN_BELOW || overStreet || lid;
        const rot = Math.atan2(P.dx, P.dz), segLen = Math.hypot(Q.x - P.x, Q.z - P.z);
        for (const sd of [-1, 1]) {
          const bA = lid ? ya - SLAB : openA ? Math.max(0, ya - SLAB) : 0, bB = lid ? yb - SLAB : openB ? Math.max(0, yb - SLAB) : 0;
          const nx = -P.dz * sd, nz = P.dx * sd;
          const mx = (P.x + Q.x) / 2 - P.dz * sd * (hw + PAR_W / 2), mz = (P.z + Q.z) / 2 + P.dx * sd * (hw + PAR_W / 2);
          const my = (ya + yb) / 2;
          // no wall between merging ramps / twin decks: skip where another deck carries on at this height
          // (heights within 0.45 m anywhere, or within 1.6 m where the two decks meet at a shared node)
          const meets = (o) => (s < 30 && (o.edge.a === e.a || o.edge.b === e.a)) || (s > d.len - 30 && (o.edge.a === e.b || o.edge.b === e.b));
          const shared = this.query(mx, mz, this._q2 ?? (this._q2 = [])).some((c) => c.deck !== d && (Math.abs(c.y - my) < 0.45 || (Math.abs(c.y - my) < 1.6 && meets(c.deck))));
          const parapet = Math.max(ya, yb) > 0.5 && !nearJunction(s) && !shared;
          const o = parapet ? hw + PAR_W : hw; // the outer face sits on the parapet line
          const topA = parapet ? ya + PARAPET : ya, topB = parapet ? yb + PARAPET : yb;
          // embankment / ramp wall below the slab line (solid stretches only), pale fascia from the slab up
          if (!openA || !openB) B.face(L(P, sd * o, 0), L(Q, sd * o, 0), L(Q, sd * o, Math.max(0, yb - SLAB)), L(P, sd * o, Math.max(0, ya - SLAB)), [nx, 0, nz], WALL);
          B.face(L(P, sd * o, Math.max(bA, ya - SLAB)), L(Q, sd * o, Math.max(bB, yb - SLAB)), L(Q, sd * o, topB), L(P, sd * o, topA), [nx, 0, nz], FASCIA);
          if (openA && openB && ya > SLAB) B.face(L(P, sd * (o + 0.01), ya - SLAB), L(Q, sd * (o + 0.01), yb - SLAB), L(Q, sd * (o + 0.01), yb - SLAB + 0.22), L(P, sd * (o + 0.01), ya - SLAB + 0.22), [nx, 0, nz], FASCIA_DARK, { cast: false }); // drip edge
          if (parapet) {
            // continuous sloped parapet (inner face + cap) and a steel railing riding on it
            B.face(L(P, sd * hw, ya), L(Q, sd * hw, yb), L(Q, sd * hw, topB), L(P, sd * hw, topA), [-nx, 0, -nz], FASCIA);
            B.face(L(P, sd * hw, topA), L(Q, sd * hw, topB), L(Q, sd * o, topB), L(P, sd * o, topA), UP, FASCIA);
            const rl = hw + PAR_W / 2, ry = 0.42;
            B.face(L(P, sd * (rl - 0.05), topA + ry), L(Q, sd * (rl - 0.05), topB + ry), L(Q, sd * (rl + 0.05), topB + ry), L(P, sd * (rl + 0.05), topA + ry), UP, STEEL);
            B.face(L(P, sd * (rl + 0.05), topA + ry - 0.08), L(Q, sd * (rl + 0.05), topB + ry - 0.08), L(Q, sd * (rl + 0.05), topB + ry), L(P, sd * (rl + 0.05), topA + ry), [nx, 0, nz], STEEL);
            B.face(L(P, sd * (rl - 0.05), topA + ry - 0.08), L(Q, sd * (rl - 0.05), topB + ry - 0.08), L(Q, sd * (rl - 0.05), topB + ry), L(P, sd * (rl - 0.05), topA + ry), [-nx, 0, -nz], STEEL);
            if (Math.round(s / step) % 2 === 0) {
              const [px, , pz] = L(P, sd * rl, 0);
              B.box(px - 0.05, topA, pz - 0.05, px + 0.05, topA + ry, pz + 0.05, STEEL, { cast: false });
            }
            const ax = P.x - P.dz * sd * (hw + 0.17), az = P.z + P.dx * sd * (hw + 0.17), bx = Q.x - Q.dz * sd * (hw + 0.17), bz = Q.z + Q.dx * sd * (hw + 0.17);
            this.world.addPolygon(segRect(ax, az, bx, bz, 0.3), { y: my }); // parapets know their height
            // solid ramp walls also stop cars down at street level (never across another street's lanes)
            if (!openA && !openB && !onStreet((ax + bx) / 2, (az + bz) / 2, 0.5)) world.addPolygon(segRect(ax, az, bx, bz, 0.3), 'ground');
          }
          // longitudinal girders under open spans (the steel that carries the deck across a street)
          if (openA && openB && ya > SLAB + 1.2 && yb > SLAB + 1.2) {
            const gl = sd * Math.max(0.6, hw - 1.4);
            const [gx, , gz] = L({ x: (P.x + Q.x) / 2, z: (P.z + Q.z) / 2, dx: P.dx, dz: P.dz }, gl, 0);
            B.obox(gx, my - SLAB - 0.4, gz, 0.5, 0.8, segLen + 0.05, rot, GIRDER, { cast: false });
          }
        }
        void rot;
        // underside of the open slab
        if (lid || (openA && openB && ya > SLAB && yb > SLAB)) B.face(L(P, -hw - PAR_W, ya - SLAB), L(Q, -hw - PAR_W, yb - SLAB), L(Q, hw + PAR_W, yb - SLAB), L(P, hw + PAR_W, ya - SLAB), [0, -1, 0], FASCIA_DARK);
        // camera x-ray volumes, ~20 m chunks
        if (!chunk || s - chunk.s0 > 20) {
          chunk = { s0: s, box: { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity } };
          overheads.push(chunk.box);
        }
        const bx = chunk.box;
        for (const p of [L(P, -hw, ya), L(P, hw, ya), L(Q, -hw, yb), L(Q, hw, yb)]) {
          bx.minX = Math.min(bx.minX, p[0]); bx.maxX = Math.max(bx.maxX, p[0]);
          bx.minZ = Math.min(bx.minZ, p[2]); bx.maxZ = Math.max(bx.maxZ, p[2]);
          bx.minY = Math.min(bx.minY, p[1] - SLAB); bx.maxY = Math.max(bx.maxY, p[1] + 1);
        }
      }
      // bents under the open deck: round columns on a cap beam, standing just outside every street that
      // passes below (so each span visibly jumps the street) and every ~18 m along the rest of the viaduct
      const bentAt = new Set();
      let prevOver = null;
      for (let s = 0; s <= d.len; s += 1) {
        this.sample(d, s, P);
        const over = onStreet(P.x, P.z, 0.5);
        if (prevOver !== null && over !== prevOver) bentAt.add(Math.round(over ? s - 2.5 : s + 1.5));
        prevOver = over;
      }
      let last = -1e9;
      for (let s = 6; s < d.len - 4; s += 2) {
        if (bentAt.has(s) || bentAt.has(s + 1)) { last = s; continue; }
        if (s - last >= 18) { bentAt.add(s); last = s; }
      }
      for (const s of [...bentAt].sort((a, b) => a - b)) {
        if (s < 3 || s > d.len - 3) continue;
        const y = this.heightAt(d, s);
        if (y <= OPEN_BELOW + 0.3 || d.wet.some(([a, b]) => s > a - 2 && s < b + 2)) continue;
        this.sample(d, s, P);
        if (onStreet(P.x, P.z, 0.5) && hw < 9) continue; // the bent would stand in the street below
        const lats = hw > 7 ? [-(hw - 1.5), 0, hw - 1.5] : [-(hw - 1.4), hw - 1.4];
        const cols = [];
        for (const l of lats) {
          const px = P.x - P.dz * l, pz = P.z + P.dx * l;
          if (onStreet(px, pz, 0.9) || this.query(px, pz, this._q3 ?? (this._q3 = [])).some((c) => c.deck !== d && c.y < y - 1)) continue;
          cols.push([px, pz]);
        }
        if (!cols.length) continue;
        const capTop = y - SLAB, capH = Math.min(1.1, capTop - 2.2);
        for (const [px, pz] of cols) {
          B.geometry(GEO.cyl8, place(px, (capTop - capH) / 2, pz, 0.55, capTop - capH, 0.55), COLUMN);
          B.geometry(GEO.cyl8, place(px, 0.15, pz, 0.85, 0.3, 0.85), CAPBEAM, { cast: false }); // footing
          world.addCircle(px, pz, 0.7, 'ground');
        }
        B.obox(P.x, capTop - capH / 2, P.z, (hw + 0.2) * 2, capH, 1.3, Math.atan2(P.dx, P.dz), CAPBEAM);
      }
    }
    // junction pads where raised streets meet up on the deck
    for (const n of map.nodes) {
      if (!nodeRaisedJunction(n.id)) continue;
      const r = Math.max(...map.adjacency[n.id].map((a) => a.edge.w)) / 2 - 0.4; // stays inside the carriageway
      const y = n.h;
      const k = 10;
      for (let i = 0; i < k; i++) {
        const a0 = (i / k) * Math.PI * 2, a1 = ((i + 1) / k) * Math.PI * 2;
        const p0 = [n.x + Math.cos(a0) * r, y, n.z + Math.sin(a0) * r], p1 = [n.x + Math.cos(a1) * r, y, n.z + Math.sin(a1) * r];
        B.face([n.x, y, n.z], p0, p1, p1, UP, PALETTE.asphalt, { cast: false, surface: 'asphalt' });
        const bA = y > OPEN_BELOW ? y - SLAB : 0;
        B.face([p0[0], bA, p0[2]], [p1[0], bA, p1[2]], p1, p0, [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], PALETTE.elevated);
      }
    }
  }

  sample(d, s, out) {
    s = Math.max(0, Math.min(d.len, s));
    let i = 1;
    while (i < d.pts.length - 1 && d.cum[i] < s) i++;
    const [ax, az] = d.pts[i - 1], [bx, bz] = d.pts[i];
    const L = d.cum[i] - d.cum[i - 1] || 1;
    const t = (s - d.cum[i - 1]) / L;
    out.x = ax + (bx - ax) * t;
    out.z = az + (bz - az) * t;
    out.dx = (bx - ax) / L;
    out.dz = (bz - az) / L;
    return out;
  }
}

function segRect(ax, az, bx, bz, half) {
  const L = Math.hypot(bx - ax, bz - az) || 1;
  const rx = (-(bz - az) / L) * half, rz = ((bx - ax) / L) * half;
  return [[ax + rx, az + rz], [bx + rx, bz + rz], [bx - rx, bz - rz], [ax - rx, az - rz]];
}
function distTo(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
