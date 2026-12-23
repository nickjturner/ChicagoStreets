// jewelers.js — the Jewelers Center sign on Wabash: the Mallers Building (5 S Wabash, at Madison, OSM way
// 147478105) stays an ordinary OSM building; this hangs its tall blade sign off the Wabash front, out over the
// sidewalk: a dark panel with JEWELERS CENTER stacked down both faces in red neon, a red neon line round each face's
// edge, and the blue diamond on top. The sign's small print is left off. Neon and diamond glow day and night; after
// dark a red halo rings the letters and a blue one the diamond. Merged into the static city (no draw calls), no
// collider (it hangs high over the walk), and listed as an overhang so no construction scaffold goes up through it.
// About 700 triangles, a third of them the night halos.
import * as THREE from 'three';
import { SLAB_H, inRing } from './mapData.js';
import { FONT } from './landmarks.js';

export const JEWELERS_ID = 147478105;
const WORDS = ['JEWELERS', 'CENTER'];
const AT = 0.4; // where along the Wabash front, as a share of it from the Madison end
const OUT = 0.35, DEPTH = 1.9, THICK = 0.6; // the panel: its stand-off from the wall, its reach out over the walk, its thickness
const BOTTOM = 8.6; // m: the panel's foot above the walk (over the shop fronts' sign bands and blade signs)
const CX = 0.3, CY = 0.2; // a font cell (m): five rows of 0.2 m, wide and squat like the real letters
const PITCH = 1.2, GAP = 0.5, MARGIN = 0.45; // letter to letter, extra between the words, panel ends
const NEON = '#ff4a3a', HALO_RED = '#4c0f0b', HALO_BLUE = '#0f3058', HALO_PAD = 0.05; // (pad: under a quarter of a cell, so the letters' gaps stay dark)
const BODY = '#221d1e', STEEL = '#3a3c42';
const GEM = { table: '#d8f2ff', crown: ['#94d6ff', '#58b2f4'], pav: ['#3d95e8', '#2569c9'] };
const GEM_R = 0.95, GEM_SQUASH = 0.55; // the diamond: girdle radius (m), and how flat it is across the sign
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3();

/** The longest ring edge looking most along (dx, dz), outward: { ax, az, bx, bz, nx, nz, L }, or null. */
function wallFacing(ring, dx, dz) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 12) continue;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inRing((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
    if (nx * dx + nz * dz < 0.9 || (best && best.L > L)) continue;
    best = { ax, az, bx, bz, nx, nz, L };
  }
  return best;
}

/**
 * Hang the sign and build its ground-floor doorway (once the buildings are built and the shop fronts planned: its
 * overhang goes on their list, which the construction sites read). Returns its spot { x, z, nx, nz }, or null if the
 * building isn't on the map.
 */
export function buildJewelersSign(ctx) {
  const { B, map } = ctx;
  const b = map.buildings.find((q) => q.id === JEWELERS_ID);
  const w = b && wallFacing(b.o, -1, 0); // the Wabash front
  if (!w) return null;
  // t runs along the front from its Madison (north) end, n out over the walk
  const [sx, sz, ex, ez] = w.az < w.bz ? [w.ax, w.az, w.bx, w.bz] : [w.bx, w.bz, w.ax, w.az];
  const tx = (ex - sx) / w.L, tz = (ez - sz) / w.L, nx = w.nx, nz = w.nz;
  const ox = sx + tx * w.L * AT, oz = sz + tz * w.L * AT;
  const P = (t, n) => [ox + tx * t + nx * n, oz + tz * t + nz * n];
  const y0 = SLAB_H + BOTTOM;
  const letters = WORDS.join('').length, H = 2 * MARGIN + (letters - 1) * PITCH + 5 * CY + GAP * (WORDS.length - 1), y1 = y0 + H;
  const mid = OUT + DEPTH / 2, gy = y1 + 0.5 + GEM_R * 0.62; // (gy: the diamond's girdle)
  // a box in the sign's frame: centre (t, y, n), size (st, sy, sn)
  _x.set(tx, 0, tz);
  _z.set(nx, 0, nz);
  if (_x.clone().cross(_y).dot(_z) < 0) _x.negate(); // (keep the basis right-handed: a box is symmetric along t)
  const box = (t, y, n, st, sy, sn, color, opts) => {
    const [x, z] = P(t, n);
    B.mbox(_m.makeBasis(_x, _y, _z).setPosition(x, y, z), st, sy, sn, color, { size: H, ...opts });
  };
  // ground-floor entrance under the sign: dark double doorway in a brass frame, with a small lit transom
  box(0, SLAB_H + 1.35, 0.09, 2.4, 2.7, 0.18, '#2a2b32'); // the doorway
  box(-1.29, SLAB_H + 1.42, 0.11, 0.18, 2.84, 0.22, '#b08a3a'); // jambs
  box(1.29, SLAB_H + 1.42, 0.11, 0.18, 2.84, 0.22, '#b08a3a');
  box(0, SLAB_H + 2.92, 0.11, 2.76, 0.22, 0.24, '#b08a3a'); // lintel
  box(0, SLAB_H + 3.25, 0.14, 0.55, 0.55, 0.08, GEM.crown[1], { glow: true }); // blue diamond light over the door

  // the panel, its cap, and the steel arms holding it off the wall
  box(0, (y0 + y1) / 2, mid, THICK, H, DEPTH, BODY);
  box(0, y1 + 0.08, mid, THICK + 0.1, 0.16, DEPTH + 0.1, STEEL);
  for (const y of [y0 + 0.8, (y0 + y1) / 2, y1 - 0.8]) box(0, y, (OUT + 0.3) / 2, 0.14, 0.22, OUT + 0.3, STEEL);
  // each face, one looking up Wabash and one down it: the neon border, the letters top to bottom, their halos
  for (const s of [-1, 1]) {
    const fnx = tx * s, fnz = tz * s; // the face's outward normal
    const rx = fnz, rz = -fnx; // the viewer's right along it
    // a rectangle on the face: a0..a1 to the viewer's right of the sign's middle, b0..b1 up, `off` m proud of it
    const rect = (a0, a1, b0, b1, off, color, opts) => {
      const [cx, cz] = P(s * (THICK / 2 + off), mid);
      B.face([cx + rx * a0, b0, cz + rz * a0], [cx + rx * a1, b0, cz + rz * a1], [cx + rx * a1, b1, cz + rz * a1], [cx + rx * a0, b1, cz + rz * a0], [fnx, 0, fnz], color, opts);
    };
    const neon = (a0, a1, b0, b1) => {
      rect(a0, a1, b0, b1, 0.03, NEON, { glow: true });
      rect(a0 - HALO_PAD, a1 + HALO_PAD, b0 - HALO_PAD, b1 + HALO_PAD, 0.015, HALO_RED, { pool: true });
    };
    const e = DEPTH / 2 - 0.12, k = 0.08; // the border tube's centre line, half the panel less a hand's width; its width
    neon(-e - k / 2, e + k / 2, y1 - 0.12 - k, y1 - 0.12);
    neon(-e - k / 2, e + k / 2, y0 + 0.12, y0 + 0.12 + k);
    for (const side of [-1, 1]) neon(side * e - k / 2, side * e + k / 2, y0 + 0.12 + k, y1 - 0.12 - k);
    let cy = y1 - MARGIN - 2.5 * CY; // the first letter's centre
    for (const [wi, word] of WORDS.entries()) {
      if (wi) cy -= GAP;
      for (const ch of word) {
        for (const [c0, c1, r0, r1] of strokes(FONT[ch])) {
          const half = FONT[ch][0].length / 2;
          neon((c0 - half) * CX, (c1 - half) * CX, cy + (2.5 - r1) * CY, cy + (2.5 - r0) * CY);
        }
        cy -= PITCH;
      }
    }
    // the diamond's halo: its outline grown a little, behind it in the sign's mid-plane
    const [hx, hz] = P(0, mid), at = (a, y) => [hx + rx * a, y, hz + rz * a], g = 0.2, top = gy + GEM_R * 0.42 + g;
    B.face(at(-GEM_R - g, gy), at(GEM_R + g, gy), at(GEM_R * 0.56 + g, top), at(-GEM_R * 0.56 - g, top), [fnx, 0, fnz], HALO_BLUE, { pool: true });
    B.face(at(-GEM_R - g, gy), at(GEM_R + g, gy), at(0, gy - GEM_R * 1.05 - g * 1.6), at(0, gy - GEM_R * 1.05 - g * 1.6), [fnx, 0, fnz], HALO_BLUE, { pool: true });
  }
  // the blue diamond on a short post over the panel: table, crown and pavilion, flattened across the sign
  box(0, y1 + 0.16 + (0.5 - 0.16) / 2, mid, 0.18, 0.5 - 0.16 + GEM_R * 0.4, 0.18, STEEL);
  gem(B, P(0, mid), gy, tx, tz, nx, nz);
  ctx.shopfronts?.overhangs.push({ x: P(0, mid)[0], z: P(0, mid)[1], r: Math.max(1.2, DEPTH * 0.75) }); // (no scaffold up through it)
  return { x: ox, z: oz, nx: w.nx, nz: w.nz };
}

/** A glyph's strokes as rectangles of cells [c0, c1, r0, r1) (row 0 at the top): runs across, grown down where they can. */
function strokes(rows) {
  const used = rows.map((r) => [...r].map(() => false)), out = [];
  for (let r = 0; r < rows.length; r++)
    for (let c = 0; c < rows[r].length; c++) {
      if (rows[r][c] !== '#' || used[r][c]) continue;
      let e = c + 1;
      while (e < rows[r].length && rows[r][e] === '#' && !used[r][e]) e++;
      let r1 = r + 1;
      const fits = (q) => { for (let i = c; i < e; i++) if (rows[q][i] !== '#' || used[q][i]) return false; return (c === 0 || rows[q][c - 1] !== '#') && (e === rows[q].length || rows[q][e] !== '#'); };
      while (r1 < rows.length && fits(r1)) r1++;
      for (let q = r; q < r1; q++) for (let i = c; i < e; i++) used[q][i] = true;
      out.push([c, e, r, r1]);
      c = e - 1;
    }
  return out;
}

/** The diamond: an eight-sided brilliant (girdle at y, point down), its facets in two blues each, flattened along t. */
function gem(B, [cx, cz], y, tx, tz, nx, nz) {
  const ring = (r, h) => Array.from({ length: 8 }, (_, k) => {
    const a = ((k + 0.5) * Math.PI) / 4, u = Math.cos(a) * r, v = Math.sin(a) * r * GEM_SQUASH; // u out along n, v along t
    return [cx + nx * u + tx * v, y + h, cz + nz * u + tz * v];
  });
  const girdle = ring(GEM_R, 0), table = ring(GEM_R * 0.56, GEM_R * 0.42), culet = [cx, y - GEM_R * 1.05, cz];
  const tris = { table: [], crown0: [], crown1: [], pav0: [], pav1: [] };
  const tri = (list, a, b, c) => { // wound to face out of the diamond's centre
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const out = (a[0] + b[0] + c[0]) / 3 - cx, outY = (a[1] + b[1] + c[1]) / 3 - y, outZ = (a[2] + b[2] + c[2]) / 3 - cz;
    list.push(...(n[0] * out + n[1] * outY + n[2] * outZ >= 0 ? [a, b, c] : [a, c, b]).flat());
  };
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8, crown = k % 2 ? tris.crown1 : tris.crown0, pav = k % 2 ? tris.pav1 : tris.pav0;
    tri(crown, girdle[k], girdle[j], table[j]);
    tri(crown, girdle[k], table[j], table[k]);
    tri(pav, girdle[k], culet, girdle[j]);
    if (k >= 1 && k <= 6) tri(tris.table, table[0], table[k], table[k + 1]);
  }
  const colours = { table: GEM.table, crown0: GEM.crown[0], crown1: GEM.crown[1], pav0: GEM.pav[0], pav1: GEM.pav[1] };
  for (const [key, pts] of Object.entries(tris)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    B.geometry(g, _m.identity(), colours[key], { glow: true });
  }
}
