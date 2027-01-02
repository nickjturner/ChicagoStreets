// riverwalk.js — the Chicago Riverwalk: a stone promenade at river level along the south bank of the
// Main Branch from Lake Shore Drive to the confluence, then round the corner and down the South Branch's
// east bank (the Confluence) to the Lake St bridge, passing under every bascule bridge, with clad
// retaining walls, an edge curb, benches / planters / lanterns, and its themed "rooms":
//   River Theater (terraced seating) · Marina Plaza (café) · The Cove (kayak dock)
//   Water Plaza (splash fountain + water-taxi stop) · The Jetty (finger piers) · the east (taxi stop)
// Cars never get down here: the street-level railings along Wacker keep them up top.
import { GEO, place } from './builder.js';
import { inPoly, WATER_Y } from './mapData.js';
import { WINTER } from './calendar.js';
import { BARE, bareCrown, fallLeaves } from './trees.js';

export const RW_Y = WATER_Y + 1.1; // promenade level, a step above the water
const PAVE = '#d9cdb5', PAVE_SIDE = '#b9ab92', WALL = '#cbbfa8', WALL_BASE = '#a99b84', CURB = '#ebe3d1';
const WOOD = '#a06c44', PLANTER = '#cfc4ad', SHRUB = '#4f7f36', SHRUB2 = '#6b9a40', LAMP = '#2f3340', LANTERN = '#fff2c6';
const UMBRELLA = ['#e8505b', '#f2c94c', '#3fa7d6', '#f08a4b'];
const KAYAK = ['#ff6a3d', '#ffd23f', '#3fc1c9', '#9b6fd6'];

const inside = (x, z, polys) => polys.some((p) => inPoly(x, z, p));

export function buildRiverwalk(ctx) {
  const { map, B } = ctx;
  const rw = map.riverwalk;
  if (!rw?.polys?.length) return;
  const polys = rw.polys;
  const onLand = (x, z) => map.land.some((p) => inPoly(x, z, p));
  const underBridge = (x, z) => map.bridges.some((b) => distTo(x, z, b.pts) < b.w / 2 + 5);

  // promenade slab (paving pattern on top), down into the water
  for (const p of polys) B.extrude(p, WATER_Y - 0.6, RW_Y, PAVE, PAVE_SIDE, { cast: false, surface: 'paving' }, { cast: false });

  // edges: clad retaining wall where the promenade meets the bank, a stone curb along the water
  const wallLines = [];
  for (const p of polys) {
    for (const ring of [p.outer, ...p.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.3) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        let nx = -uz, nz = ux;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (!inPoly(mx + nx * 0.3, mz + nz * 0.3, p)) { nx = -nx; nz = -nz; } // n points into the promenade
        const land = onLand(mx - nx * 0.8, mz - nz * 0.8);
        const rot = Math.atan2(ux, uz);
        if (land) {
          const o = 0.06;
          B.face([ax + nx * o, RW_Y, az + nz * o], [bx + nx * o, RW_Y, bz + nz * o], [bx + nx * o, 0.02, bz + nz * o], [ax + nx * o, 0.02, az + nz * o], [nx, 0, nz], WALL);
          B.face([ax + nx * 0.08, RW_Y, az + nz * 0.08], [bx + nx * 0.08, RW_Y, bz + nz * 0.08], [bx + nx * 0.08, RW_Y + 0.55, bz + nz * 0.08], [ax + nx * 0.08, RW_Y + 0.55, az + nz * 0.08], [nx, 0, nz], WALL_BASE);
          wallLines.push({ ax, az, bx, bz, nx, nz, ux, uz, L });
        } else {
          B.obox(mx + nx * 0.2, RW_Y + 0.18, mz + nz * 0.2, 0.38, 0.36, L + 0.04, rot, CURB);
        }
      }
    }
  }

  // furniture along the retaining wall, kept clear under the bridges
  const kinds = ['bench', 'planter', 'lamp', 'bench', 'tree', 'lamp'];
  let k = 0, carry = 6;
  for (const w of wallLines) {
    for (let s = carry; s < w.L; s += 13) {
      const x = w.ax + w.ux * s + w.nx * 2.2, z = w.az + w.uz * s + w.nz * 2.2;
      if (!inside(x, z, polys) || underBridge(x, z)) continue;
      furniture(B, kinds[k++ % kinds.length], x, z, Math.atan2(w.ux, w.uz));
    }
    carry = Math.max(0, 13 - (w.L % 13));
  }

  // for the summer patios (street-dining.js): the land-side walls, the promenade, the rooms to keep clear
  ctx.riverwalk = { walls: wallLines, polys, rooms: rw.rooms ?? [], underBridge };

  // the rooms
  ctx.taxiDocks = [];
  for (const r of rw.rooms ?? []) room(ctx, r, polys);
}

function furniture(B, kind, x, z, rot) {
  const y = RW_Y;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const at = (a, l) => [x + sn * a + cs * l, z + cs * a - sn * l]; // a along the wall, l across
  if (kind === 'bench') {
    B.obox(x, y + 0.45, z, 0.5, 0.1, 1.9, rot, WOOD);
    const [bx, bz] = at(0, -0.22);
    B.obox(bx, y + 0.75, bz, 0.08, 0.5, 1.9, rot, WOOD); // backrest
    for (const a of [-0.8, 0.8]) { const [px, pz] = at(a, 0); B.obox(px, y + 0.22, pz, 0.42, 0.44, 0.1, rot, LAMP); }
  } else if (kind === 'planter' || kind === 'tree') {
    B.obox(x, y + 0.4, z, 1.6, 0.8, 1.6, rot, PLANTER);
    if (kind === 'tree') {
      B.box(x - 0.12, y + 0.8, z - 0.12, x + 0.12, y + 3.2, z + 0.12, '#6a4a3a');
      if (BARE) bareCrown(B, x, z, y + 0.8, 0.95, y + 4.8, rot);
      else B.geometry(GEO.ico, place(x, y + 3.6, z, 1.3, 1.2, 1.3), fallLeaves(x, z)?.[1] ?? SHRUB2);
    } else B.geometry(GEO.ico, place(x, y + 1.15, z, 0.85, 0.55, 0.85), SHRUB);
    if (WINTER && kind !== 'tree') B.geometry(GEO.ico, place(x, y + 1.42, z, 0.7, 0.32, 0.7), '#f1f3f8'); // a cap of snow
  } else if (kind === 'lamp') {
    B.box(x - 0.07, y, z - 0.07, x + 0.07, y + 3.4, z + 0.07, LAMP);
    B.box(x - 0.2, y + 3.4, z - 0.2, x + 0.2, y + 3.85, z + 0.2, LANTERN, { glow: true, cast: false });
    B.box(x - 0.26, y + 3.85, z - 0.26, x + 0.26, y + 3.95, z + 0.26, LAMP);
  }
}

/** One themed Riverwalk room, anchored on the south bank at (r.x, r.z); the river lies to the north (−z). */
function room(ctx, r, polys) {
  const { B } = ctx;
  const y = RW_Y, x = r.x, zb = r.z, half = Math.max(10, r.half);
  const inRw = (px, pz) => inside(px, pz, polys);
  if (r.theme === 'theater') {
    // River Theater: tiers of stone seating stepping down from the wall to the water
    for (let t = 0; t < 5; t++) {
      const depth = (5 - t) * 1.15;
      B.box(x - half + 3, y, zb - depth, x + half - 3, y + 0.42 * (t + 1), zb + 0.5, t % 2 ? '#e3d8c2' : '#d8ccb3');
    }
    for (const dx of [-half + 6, half - 6]) furniture(B, 'tree', x + dx, zb - 7.5, 0);
  } else if (r.theme === 'marina' || r.theme === 'plaza') {
    // café plaza: tables under bright umbrellas between planters
    for (let i = 0; i < 4; i++) {
      const px = x - half + 5 + i * ((2 * half - 10) / 3), pz = zb - 7;
      if (!inRw(px, pz)) continue;
      B.box(px - 0.05, y, pz - 0.05, px + 0.05, y + 2.3, pz + 0.05, LAMP);
      B.geometry(GEO.cone6, place(px, y + 2.45, pz, 1.7, 0.6, 1.7), UMBRELLA[i % UMBRELLA.length]);
      B.geometry(GEO.cyl8, place(px, y + 0.75, pz, 0.6, 0.06, 0.6), '#f4efe6');
      furniture(B, 'planter', px + 2.6, zb - 3, 0);
    }
  } else if (r.theme === 'cove') {
    // The Cove: a floating kayak dock reaching into the river, kayaks tied alongside
    const z0 = zb - 13.5;
    B.box(x - 8, y - 0.55, z0 - 3.2, x + 8, y - 0.3, z0, '#b58456');
    for (let i = 0; i < 4; i++) {
      const kx = x - 6 + i * 4, kz = z0 - 4.6;
      B.obox(kx, WATER_Y + 0.15, kz, 0.7, 0.3, 3.6, 0.05 * (i - 1.5), KAYAK[i]);
      B.obox(kx, WATER_Y + 0.32, kz, 0.4, 0.06, 1.1, 0.05 * (i - 1.5), '#2f3340');
    }
  } else if (r.theme === 'waterplaza') {
    // Water Plaza: a shallow splash fountain + a water-taxi pontoon
    B.box(x - 5, y, zb - 9, x + 5, y + 0.45, zb - 4, '#e6dfcd');
    B.box(x - 4.5, y + 0.1, zb - 8.5, x + 4.5, y + 0.38, zb - 4.5, '#9ee8f2');
    for (const dx of [-2.5, 0, 2.5]) B.geometry(GEO.cone6, place(x + dx, y + 1.1, zb - 6.5, 0.35, 1.4, 0.35), '#f4fdff', { cast: false });
    taxiDock(ctx, x + half - 6, zb - 13.5);
  } else if (r.theme === 'jetty') {
    // The Jetty: wooden finger piers out over the water from the promenade's edge, with bollards
    for (const dx of [-half + 6, 0, half - 6]) {
      let ze = zb - 13; // (the edge: the furthest the promenade reaches out from the bank — its edge is ragged here)
      for (let z = zb; z > zb - 30; z -= 0.5) if (inRw(x + dx, z)) ze = z;
      B.box(x + dx - 1, y - 0.25, ze - 8, x + dx + 1, y - 0.05, ze + 0.4, '#a97d52');
      for (const dz of [-7.5, -0.6]) B.box(x + dx - 1.1, WATER_Y - 1, ze + dz - 0.2, x + dx - 0.7, y + 0.35, ze + dz + 0.2, '#6b5544');
    }
  } else if (r.theme === 'arcade') {
    taxiDock(ctx, x, zb - 13.5);
    for (const dx of [-half + 5, half - 5]) furniture(B, 'tree', x + dx, zb - 6, 0);
  }
}

/** Floating water-taxi pontoon with a yellow stop sign; boats call here. */
function taxiDock(ctx, x, z) {
  const { B } = ctx;
  B.box(x - 6, RW_Y - 0.55, z - 3, x + 6, RW_Y - 0.3, z, '#9aa0ab');
  B.box(x - 6.1, RW_Y - 0.3, z - 3.05, x + 6.1, RW_Y - 0.2, z - 2.85, '#ffcc12'); // yellow safety edge
  B.box(x + 4.6, RW_Y - 0.3, z - 0.6, x + 4.75, RW_Y + 2.4, z - 0.45, '#2f3340');
  B.box(x + 4, RW_Y + 1.6, z - 0.62, x + 5.35, RW_Y + 2.35, z - 0.43, '#ffcc12', { cast: false });
  B.box(x + 4.15, RW_Y + 1.85, z - 0.65, x + 5.2, RW_Y + 2.05, z - 0.62, '#2f3340', { cast: false });
  ctx.taxiDocks.push({ x, z: z - 5 });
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
