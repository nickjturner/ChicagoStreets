// union-power.js — the Union Station Power House (Graham, Anderson, Probst & White, 1931), west of the South Branch
// by Roosevelt Rd, after photos of it from the Roosevelt Rd bridge and the yard: an Art Deco box of buff brick on a
// pale stone base, ~37 m to a flat top under a plain cornice and a stepped parapet; on every face the tall window
// strips in their deep vertical recesses, in groups of three between broad brick piers, a small square panel over each
// strip near the top; two tall black steel stacks on the roof, a thin black flue up each landward corner and a rusty
// pipe up the yard face. Built on the bake's footprint (south-loop.js hands it here); about 1.3k triangles.
import * as THREE from 'three';
import { mass } from './churches.js';
import { place } from './builder.js';

const BUFF = '#c9b68f', BUFF_DK = '#b6a27b', STONE = '#d9ceb5', GLASS = '#323743', PANEL = '#3d3b3f', STEEL = '#2a2b30', RUST = '#7a3e27';
const TOP = 37, BASE = 3.6;
const STACK = new THREE.CylinderGeometry(0.86, 1, 1, 16), PIPE = new THREE.CylinderGeometry(1, 1, 1, 10);

/** The faces of a ring, wound outward: { p, q, L, t: [tx, tz], n: [nx, nz], at(s, d) → [x, z] } for each edge. */
function faces(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
  const sg = area > 0 ? 1 : -1;
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), tx = (q[0] - p[0]) / L, tz = (q[1] - p[1]) / L;
    const nx = sg * tz, nz = -sg * tx;
    return { p, q, L, t: [tx, tz], n: [nx, nz], at: (s, d = 0) => [p[0] + tx * s + nx * d, p[1] + tz * s + nz * d] };
  });
}

/** The power house on its footprint `ring` (four corners); returns its top (the stacks' tops). */
export function unionPowerHouse(B, ring) {
  const fs = faces(ring);
  // a box on a face: s0..s1 along it, d0..d1 out from it, y0..y1 up
  const box = (f, s0, s1, d0, d1, y0, y1, color, opts) => {
    const [ax, az] = f.at((s0 + s1) / 2, (d0 + d1) / 2), rot = Math.atan2(-f.t[1], f.t[0]);
    B.obox(ax, (y0 + y1) / 2, az, s1 - s0, y1 - y0, d1 - d0, rot, color, { size: Math.max(s1 - s0, y1 - y0), ...opts });
  };
  // a flat pane on a face, a hair out
  const pane = (f, s0, s1, y0, y1, d, color, opts) => {
    const [ax, az] = f.at(s0, d), [bx, bz] = f.at(s1, d);
    B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [f.n[0], 0, f.n[1]], color, { cast: false, ...opts });
  };
  mass(B, ring, 0, TOP, BUFF, '#8f877a');
  for (const f of fs) {
    box(f, -0.35, f.L + 0.35, 0, 0.35, 0, BASE, STONE); // the stone base
    box(f, -0.35, f.L + 0.35, 0, 0.3, BASE, BASE + 0.35, STONE, { cast: false }); // (its coping)
    box(f, -0.5, f.L + 0.5, 0, 0.55, TOP - 1.4, TOP - 0.5, STONE); // the cornice
    box(f, -0.2, f.L + 0.2, 0, 0.2, TOP - 0.5, TOP + 1.1, BUFF_DK, { cast: false }); // the parapet
    box(f, f.L * 0.3, f.L * 0.7, 0, 0.22, TOP + 1.1, TOP + 2.3, BUFF_DK); // its stepped middle
    // the window strips: groups of three, between broad piers standing proud of the wall
    const groups = 3, strip = 0.95, gap = 0.55, gw = 3 * strip + 2 * gap, pier = (f.L - groups * gw) / (groups + 1);
    for (let g = 0; g < groups; g++) {
      const s0 = pier * (g + 1) + gw * g;
      for (let k = 0; k < 3; k++) {
        const a = s0 + k * (strip + gap);
        pane(f, a, a + strip, BASE + 2.2, TOP - 6.2, 0.02, GLASS, { lit: '#7a6a50' });
        for (let y = BASE + 4.5; y < TOP - 6.5; y += 2.3) pane(f, a, a + strip, y, y + 0.12, 0.03, '#59606e'); // (the glazing bars)
        pane(f, a + 0.08, a + strip - 0.08, TOP - 5.0, TOP - 4.05, 0.02, PANEL); // the square panel over it
        if (k < 2) box(f, a + strip, a + strip + gap, 0, 0.22, BASE + 1.6, TOP - 3.6, BUFF, { cast: false }); // (the slim piers between)
      }
    }
    for (let g = 0; g <= groups; g++) { // the broad piers between the groups, and at the corners
      const s0 = g === 0 ? -0.3 : pier * g + gw * g, s1 = g === groups ? f.L + 0.3 : pier * (g + 1) + gw * g;
      box(f, s0 + (g === 0 ? 0 : 0.25), s1 - (g === groups ? 0 : 0.25), 0, 0.5, BASE + 0.35, TOP - 1.4, BUFF_DK);
    }
  }
  // the stacks: two tall black steel ones from the roof (along the long axis, either side of the middle), a band
  // near each top; thin black flues up the two landward corners; a rusty pipe up the yard face
  const long = fs[1].L > fs[0].L ? 1 : 0, lf = fs[long], [cx, cz] = ring.reduce((a, [x, z]) => [a[0] + x / 4, a[1] + z / 4], [0, 0]);
  for (const k of [-1, 1]) {
    const x = cx + lf.t[0] * k * 6, z = cz + lf.t[1] * k * 6;
    B.geometry(STACK, place(x, TOP + 13, z, 2.1, 26, 2.1), STEEL);
    B.geometry(PIPE, place(x, TOP + 24, z, 1.95, 0.7, 1.95), '#4a4b52');
    B.geometry(PIPE, place(x, TOP + 0.6, z, 2.5, 1.2, 2.5), '#55524f');
  }
  // the landward side: the long face furthest from the river (the one looking west)
  const land = fs.reduce((a, f) => (f.n[0] < a.n[0] ? f : a));
  for (const s of [0.6, land.L - 0.6]) {
    const [x, z] = land.at(s, 0.9);
    B.geometry(PIPE, place(x, 23.5, z, 0.62, 47, 0.62), STEEL);
  }
  {
    const [x, z] = land.at(land.L * 0.42, 0.55);
    B.geometry(PIPE, place(x, 17, z, 0.42, 34, 0.42), RUST);
  }
  // a small penthouse on the roof
  const [px, pz] = [cx - lf.t[0] * 11, cz - lf.t[1] * 11];
  B.obox(px, TOP + 1.6, pz, 5, 3.2, 4, Math.atan2(-lf.t[1], lf.t[0]), BUFF_DK);
  return TOP + 26;
}
