// river-north.js — River North's tourist strip along Ohio St (positions / OSM footprints from the bake → map.landmarks):
//   • the jungle café on the NE corner of Ohio & Clark: a green two-storey block on a faux-rock base, oversized jungle
//     leaves spilling over its parapets and fanning up at its far corners, giant mushrooms by the door, and a giant
//     low-poly red-eyed tree frog (8 m, nose to toes) sitting on the roof over the corner
//   • a 1950s Googie drive-in on the Ontario & Clark corner of the old flagship burger block: red-and-white striped
//     tile walls under a glass clerestory, an angled cantilevered roof rising to its glass front, two red parabolic
//     arches through the roof, a walk-up forecourt with picnic tables, and a low-poly burger turning on a tall retro
//     pole on the corner (the bake gives the rest of the block, west and south of it, to its parking lot)
//   • the 1960 motel on the NW corner of Ohio & LaSalle: two storeys of rooms facing the parking courtyard, the upper
//     walkway under a canopy whose fascia is a row of diamonds (the diamond roofline), rough stone end walls with steel
//     lettering toward LaSalle, a diamond sign hung over Ohio St, the diamond-lattice fence along Ohio, and the coffee
//     shop on the corner
// Static geometry through the shared builder; the burger is the one moving part. After dark the arches, the signs and
// the windows light up. No brand names anywhere (user rule): the motel's signs say MOTEL and COFFEE SHOP; the café and
// the drive-in have no words at all (the frog and the burger say it).
import { buildContemporaryArt } from './contemporary-art.js';
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { toonLit } from './materials.js';

const ICO1 = new THREE.IcosahedronGeometry(1, 1); // the frog's faceted bulges
const CYL12 = new THREE.CylinderGeometry(1, 1, 1, 12);
const RED = '#d8343a', NEON_RED = '#ff3a32', WHITE = '#f6f2ea', TURQ = '#2fa3a8', STEEL = '#cdd1d8';
const GLASS = '#6f84a6', WARM = '#f2c878';

const centroid = (ring) => { let x = 0, z = 0; for (const p of ring) { x += p[0]; z += p[1]; } return [x / ring.length, z / ring.length]; };
const signedArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };

// --- frames ------------------------------------------------------------------------------------------------------
/**
 * A local frame on the ground: (a, b) → world, a along (ux, uz), b along (vx, vz). Boxes keep their local x on a
 * (obox's rotation), so a box is given by its a / b / y extents.
 */
export function frame(x, z, ux, uz, vx, vz) {
  const F = {
    ux, uz, vx, vz,
    rot: Math.atan2(-uz, ux),
    at: (a, b) => [x + ux * a + vx * b, z + uz * a + vz * b],
    p: (a, y, b) => [x + ux * a + vx * b, y, z + uz * a + vz * b],
    box(B, a0, a1, b0, b1, y0, y1, color, opts) {
      const [cx, cz] = F.at((a0 + a1) / 2, (b0 + b1) / 2);
      B.obox(cx, (y0 + y1) / 2, cz, Math.abs(a1 - a0), Math.abs(y1 - y0), Math.abs(b1 - b0), F.rot, color, opts);
    },
    /** A vertical face on the plane a = const, facing ±a (s), spanning b0..b1 × y0..y1. */
    faceA(B, a, b0, b1, y0, y1, s, color, opts) {
      B.face(F.p(a, y0, b0), F.p(a, y0, b1), F.p(a, y1, b1), F.p(a, y1, b0), [ux * s, 0, uz * s], color, opts);
    },
    /** A vertical face on the plane b = const, facing ±b (s), spanning a0..a1 × y0..y1. */
    faceB(B, b, a0, a1, y0, y1, s, color, opts) {
      B.face(F.p(a0, y0, b), F.p(a1, y0, b), F.p(a1, y1, b), F.p(a0, y1, b), [vx * s, 0, vz * s], color, opts);
    },
    /** A flat decal on the ground (up-facing). */
    flat(B, a0, a1, b0, b1, y, color, opts) {
      B.face(F.p(a0, y, b0), F.p(a1, y, b0), F.p(a1, y, b1), F.p(a0, y, b1), [0, 1, 0], color, opts);
    },
  };
  return F;
}
/** The frame of a bake oriented box {cx, cz, rot, hw, hd} (a along its hw side); s = −1 turns it round. */
const obbFrame = (o, s = 1) => frame(o.cx, o.cz, Math.cos(o.rot) * s, -Math.sin(o.rot) * s, Math.sin(o.rot) * s, Math.cos(o.rot) * s);

/** Long edges of a ring with outward normals: [{x, z, nx, nz, tx, tz, half}]. */
export function outerEdges(ring, minLen) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < minLen) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inRing(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
    out.push({ x: mx, z: mz, nx, nz, tx: -nz, tz: nx, half: L / 2 });
  }
  return out;
}

/** Distance from (x, z) to the nearest real street's kerb (alleys and driveways don't count). */
function streetDist(map, x, z) {
  let best = Infinity;
  for (const e of map.edges) {
    if (e.cls === 'service') continue;
    const p = e.pts;
    for (let i = 1; i < p.length; i++) {
      const [ax, az] = p[i - 1], [bx, bz] = p[i], dx = bx - ax, dz = bz - az;
      if (Math.min(ax, bx) > x + best + 20 || Math.max(ax, bx) < x - best - 20 || Math.min(az, bz) > z + best + 20 || Math.max(az, bz) < z - best - 20) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - e.w / 2);
    }
  }
  return best;
}

// --- shapes ----------------------------------------------------------------------------------------------------------
/**
 * A rhombus panel standing in a vertical plane: centre (x, y, z), its width w along the horizontal (tx, tz), height
 * h, `thick` deep. (A unit box sheared so its corners land on the four points: the Googie diamond.)
 */
function rhombus(B, x, y, z, tx, tz, w, h, thick, color, opts) {
  const X = new THREE.Vector3((tx * w) / 2, h / 2, (tz * w) / 2), Y = new THREE.Vector3((-tx * w) / 2, h / 2, (-tz * w) / 2);
  const Z = new THREE.Vector3().crossVectors(X, Y).normalize(); // right-handed, so the box never turns inside out
  B.mbox(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(x, y, z), 1, 1, thick, color, opts);
}

/** A striped patio umbrella: an 8-panel cone of radius r rising h from its rim at y, panels alternating c1 / c2. */
function umbrella(B, x, y, z, r, h, c1, c2) {
  const N = 8, nl = Math.hypot(h, r);
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2, top = [x, y + h, z];
    B.face([x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], top, top,
      [(Math.cos(am) * h) / nl, r / nl, (Math.sin(am) * h) / nl], i % 2 ? c1 : c2, { cast: true });
  }
}

let leafGeo = null;
/**
 * An oversized jungle leaf, 1 m long down +z and folded along its midrib (the halves dip away from it), drooping a
 * little toward the tip; both faces drawn (so it reads from under the parapet too).
 */
function leafGeometry() {
  if (leafGeo) return leafGeo;
  const T = [0, 0.1, 0.3, 0.55, 0.78, 0.93, 1], W = [0.03, 0.15, 0.22, 0.21, 0.15, 0.07, 0];
  const pos = [];
  const mid = (i) => [0, -0.2 * T[i] * T[i], T[i]];
  const edge = (i, s) => [s * W[i], -0.2 * T[i] * T[i] - W[i] * 0.45, T[i]];
  const tri = (a, b, c) => { pos.push(...a, ...b, ...c, ...a, ...c, ...b); }; // (and its back face)
  for (let i = 0; i < T.length - 1; i++) for (const s of [-1, 1]) {
    tri(mid(i), edge(i, s), edge(i + 1, s));
    tri(mid(i), edge(i + 1, s), mid(i + 1));
  }
  leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return leafGeo;
}
/** A leaf `len` long from (x, y, z): heading `yaw` (0 = +z), tipped down by `pitch` (negative = rising), `wide` × its width. */
function leaf(B, x, y, z, yaw, pitch, len, wide, color) {
  B.geometry(leafGeometry(), place(x, y, z, len * wide, len * 0.8, len, yaw, pitch), color);
}

// --- blocky lettering (geometry, no textures) ------------------------------------------------------------------------
const FONT = {
  A: ['.##.', '#..#', '####', '#..#', '#..#'],
  B: ['###.', '#..#', '###.', '#..#', '###.'],
  C: ['.###', '#...', '#...', '#...', '.###'],
  D: ['###.', '#..#', '#..#', '#..#', '###.'],
  E: ['####', '#...', '###.', '#...', '####'],
  F: ['####', '#...', '###.', '#...', '#...'],
  G: ['.###', '#...', '#.##', '#..#', '.###'],
  H: ['#..#', '#..#', '####', '#..#', '#..#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  K: ['#..#', '#.#.', '##..', '#.#.', '#..#'],
  L: ['#...', '#...', '#...', '#...', '####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  P: ['###.', '#..#', '###.', '#...', '#...'],
  R: ['###.', '#..#', '###.', '#.#.', '#..#'],
  S: ['.###', '#...', '.##.', '...#', '###.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#..#', '#..#', '#..#', '#..#', '.##.'],
  V: ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
  ' ': ['..', '..', '..', '..', '..'],
  // price-board digits (gas-stations.js)
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '..#', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
  '.': ['.', '.', '.', '.', '#'],
};
export const wordWidth = (text, cell) => ([...text].reduce((s, ch) => s + (FONT[ch]?.[0].length ?? 3) + 1, -1)) * cell;
/** A word centred on (x, y, z) on a vertical plane facing (nx, nz), `cell` m per dot; returns its width. */
export function word(B, text, x, y, z, nx, nz, cell, color, opts) {
  const rx = nz, rz = -nx; // the viewer's right, facing the word
  const total = wordWidth(text, cell);
  let a = -total / 2;
  for (const ch of text) {
    const rows = FONT[ch] ?? FONT[' '];
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '#') continue;
        let e = c;
        while (e + 1 < row.length && row[e + 1] === '#') e++;
        const a0 = a + c * cell, a1 = a + (e + 1) * cell, y1 = y + (2.5 - r) * cell, y0 = y1 - cell;
        B.face([x + rx * a0, y0, z + rz * a0], [x + rx * a1, y0, z + rz * a1], [x + rx * a1, y1, z + rz * a1], [x + rx * a0, y1, z + rz * a0], [nx, 0, nz], color, opts);
        c = e;
      }
    });
    a += (rows[0].length + 1) * cell;
  }
  return total;
}
/** Night bloom behind lit lettering: an additive pool the size of the word plus `pad`. */
export function halo(B, x, y, z, nx, nz, w, h, color) {
  const rx = nz, rz = -nx;
  B.face([x - rx * w / 2, y - h / 2, z - rz * w / 2], [x + rx * w / 2, y - h / 2, z + rz * w / 2], [x + rx * w / 2, y + h / 2, z + rz * w / 2], [x - rx * w / 2, y + h / 2, z - rz * w / 2], [nx, 0, nz], color, { pool: true });
}

// --- the drive-in's parabolic arch -----------------------------------------------------------------------------------
/**
 * A parabolic arch standing in the frame's a–y plane at b: feet at a0 and a1 on the ground, `peak` m high, its section
 * w across × d deep (along b). Built as one continuous band (no joints to notch the curve).
 */
function parabolicArch(B, F, a0, a1, b, peak, w, d, color, opts) {
  const N = 26, P = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, da = a1 - a0, dy = 4 * peak * (1 - 2 * t), l = Math.hypot(da, dy);
    P.push({ a: a0 + da * t, y: 4 * peak * t * (1 - t), na: -dy / l, ny: da / l }); // (na, ny): the in-plane normal, outward
  }
  const pt = (q, off, side) => F.p(q.a + q.na * off, q.y + q.ny * off, b + side * d / 2);
  const o = { cast: true, ...opts };
  for (let i = 0; i < N; i++) {
    const q = P[i], r = P[i + 1], na = (q.na + r.na) / 2, ny = (q.ny + r.ny) / 2;
    const out = [F.ux * na, ny, F.uz * na];
    B.face(pt(q, w / 2, -1), pt(r, w / 2, -1), pt(r, w / 2, 1), pt(q, w / 2, 1), out, color, o); // outer
    B.face(pt(q, -w / 2, -1), pt(r, -w / 2, -1), pt(r, -w / 2, 1), pt(q, -w / 2, 1), out.map((v) => -v), color, o); // inner
    for (const s of [-1, 1]) B.face(pt(q, -w / 2, s), pt(r, -w / 2, s), pt(r, w / 2, s), pt(q, w / 2, s), [F.vx * s, 0, F.vz * s], color, o);
  }
}

// --- the frog ----------------------------------------------------------------------------------------------------------
/**
 * The giant red-eyed tree frog, sitting at (x, y, z) facing (fx, fz): faceted green body and head, cream throat, blue
 * flanks, big red eyes with black slit pupils, orange toe pads; about 8.3 m from its folded hind feet to its snout.
 */
function frog(B, x, y, z, fx, fz) {
  const lx = fz, lz = -fx, yaw = Math.atan2(fx, fz);
  const P = (f, l, h) => [x + fx * f + lx * l, y + h, z + fz * f + lz * l];
  const GREEN = '#4cb82b', GREEN2 = '#5ccb34', CREAM = '#efe8b6', BLUE = '#3866c4', ORANGE = '#ff8a1f';
  const blob = (f, l, h, sl, sh, sf, pitch, color, opts) => B.geometry(ICO1, place(...P(f, l, h), sl, sh, sf, yaw, pitch), color, opts);
  blob(-0.6, 0, 1.75, 2.35, 1.55, 3.3, -0.22, GREEN); // body, nose up
  blob(2.3, 0, 2.45, 2.05, 1.25, 1.9, -0.1, GREEN2); // head
  blob(3.55, 0, 2.15, 1.5, 0.8, 1.05, 0, GREEN2); // snout
  blob(2.0, 0, 1.55, 1.6, 0.85, 1.8, -0.2, CREAM); // throat and belly
  for (const s of [-1, 1]) {
    blob(-0.8, s * 1.6, 1.5, 0.85, 1.0, 2.4, -0.2, BLUE); // blue flank
    // eyes: red balls high on the head, a black slit pupil looking out ahead and to the side
    const e = P(2.55, s * 1.15, 3.3);
    B.geometry(ICO1, place(...e, 0.82, 0.8, 0.82, yaw), '#e3262b', { lit: '#ff1a1a' });
    const ox = fx * 0.6 + lx * s * 0.55, oz = fz * 0.6 + lz * s * 0.55;
    B.geometry(ICO1, place(e[0] + ox, e[1], e[2] + oz, 0.14, 0.5, 0.14, Math.atan2(ox, oz)), '#151515');
    // front legs: shoulder → elbow → hand, four orange toe pads splayed round the hand
    B.beam(...P(1.4, s * 1.5, 1.6), ...P(1.9, s * 2.35, 0.9), 0.55, GREEN);
    B.beam(...P(1.9, s * 2.35, 0.9), ...P(2.85, s * 2.2, 0.25), 0.48, GREEN);
    for (const k of [-0.75, -0.25, 0.25, 0.75]) {
      const ang = Math.atan2(s * 0.45, 1) + k, df = Math.cos(ang) * 0.62, dl = Math.sin(ang) * 0.62;
      B.beam(...P(2.85, s * 2.2, 0.22), ...P(2.85 + df, s * 2.2 + dl, 0.16), 0.16, GREEN);
      B.geometry(ICO1, place(...P(2.85 + df * 1.15, s * 2.2 + dl * 1.15, 0.16), 0.22, 0.13, 0.22), ORANGE);
    }
    // hind legs folded under: thigh, shin back along the body, long foot forward, toe pads
    blob(-1.7, s * 2.0, 1.0, 0.95, 0.85, 2.0, 0.25, GREEN);
    B.beam(...P(-0.4, s * 2.5, 0.75), ...P(-2.9, s * 2.4, 0.35), 0.5, GREEN);
    B.beam(...P(-2.9, s * 2.4, 0.3), ...P(-1.2, s * 3.0, 0.18), 0.38, GREEN);
    for (const k of [-0.6, -0.15, 0.3]) {
      const ang = Math.atan2(s * 0.5, 1) + k, df = Math.cos(ang) * 0.7, dl = Math.sin(ang) * 0.7;
      B.beam(...P(-1.2, s * 3.0, 0.16), ...P(-1.2 + df, s * 3.0 + dl, 0.14), 0.15, GREEN);
      B.geometry(ICO1, place(...P(-1.2 + df * 1.15, s * 3.0 + dl * 1.15, 0.14), 0.22, 0.12, 0.22), ORANGE);
    }
  }
  // the wide grin round the snout
  B.beam(...P(3.35, -1.25, 1.95), ...P(4.08, 0, 1.92), 0.07, '#24361c');
  B.beam(...P(3.35, 1.25, 1.95), ...P(4.08, 0, 1.92), 0.07, '#24361c');
}

// =====================================================================================================================
export const RIVER_NORTH_BUILDERS = {
  contemporaryart: buildContemporaryArt, // the Museum of Contemporary Art, its steps and its garden (contemporary-art.js)
  // The jungle café: the OSM footprint (two storeys) in deep green over a faux-rock base, the door on the corner's
  // first street front in a ring of boulders, leaves pouring over both street parapets and fanning up at their far ends,
  // three giant mushrooms on the sidewalk, and the frog on a rock perch on the roof right over the corner.
  junglecafe(ctx, lm) {
    const { B, world, occluders, keepClear, map } = ctx;
    const ring = lm.outlines?.[0], ob = lm.obbs?.[0];
    if (!ring || !ob) return;
    const H = 10, WALL = '#4a8f56', TOP = '#35703f';
    B.building({ outer: ring, holes: [] }, 0, H, WALL, { style: 0, color: GLASS }, '#6f7d55');
    const F = obbFrame(ob);
    const rng = mulberry32(605);
    // the two street fronts (Clark and Ohio): faces whose outside is right at a street
    const faces = [
      { sa: 1, sb: 0 }, { sa: -1, sb: 0 }, { sa: 0, sb: 1 }, { sa: 0, sb: -1 },
    ].map((q) => {
      const [x, z] = F.at(q.sa * (ob.hw + 7), q.sb * (ob.hd + 7));
      return { ...q, d: streetDist(map, x, z) };
    }).sort((p, q) => p.d - q.d);
    const A = faces.find((q) => q.sa) ?? faces[0], Bf = faces.find((q) => q.sb) ?? faces[1];
    const ca = A.sa, cb = Bf.sb; // the street corner: (ca·hw, cb·hd)
    // along each street front, t = metres from the corner; n = out from the wall
    const fronts = [
      { len: ob.hd * 2, P: (t, n) => F.at(ca * (ob.hw + n), cb * (ob.hd - t)), nx: F.ux * ca, nz: F.uz * ca, tx: -F.vx * cb, tz: -F.vz * cb },
      { len: ob.hw * 2, P: (t, n) => F.at(ca * (ob.hw - t), cb * (ob.hd + n)), nx: F.vx * cb, nz: F.vz * cb, tx: -F.ux * ca, tz: -F.uz * ca },
    ];
    const LEAF = ['#7cc63c', '#5fb336', '#98d248', '#3e9a34', '#6abf3a'];
    const pickLeaf = () => LEAF[Math.floor(rng() * LEAF.length)];
    const ROCK = ['#8a6b4f', '#9c7c5c', '#76593f', '#a88866'];
    fronts.forEach((fr, fi) => {
      const yawOut = Math.atan2(fr.nx, fr.nz);
      const wallBox = (t0, t1, n0, n1, y0, y1, color, opts) => {
        const [x0, z0] = fr.P(t0, n0), [x1, z1] = fr.P(t1, n1);
        B.obox((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(t1 - t0), y1 - y0, Math.abs(n1 - n0), Math.atan2(fr.nx, fr.nz), color, opts);
      };
      wallBox(0, fr.len, -0.1, 0.18, H - 0.9, H + 0.35, TOP); // a darker parapet band
      // faux-rock base: faceted boulders half sunk in the wall
      for (let t = 0.4; t < fr.len - 0.3; t += 1.1 + rng() * 0.5) {
        const [x, z] = fr.P(t, 0.1), h = 0.8 + rng() * 1.1;
        B.geometry(GEO.ico, place(x, h * 0.42, z, 0.7 + rng() * 0.45, h, 0.5 + rng() * 0.2, yawOut + (rng() - 0.5) * 0.8), ROCK[Math.floor(rng() * ROCK.length)]);
      }
      // upper windows in wooden frames, between the leaf clusters
      for (let t = 7.5; t < fr.len - 3; t += 6.5) {
        const [x, z] = fr.P(t, 0.05);
        B.obox(x, 6.4, z, 1.7, 1.9, 0.16, yawOut, '#5a3e2a');
        const [gx, gz] = fr.P(t, 0.14);
        B.obox(gx, 6.4, gz, 1.3, 1.5, 0.04, yawOut, '#33433a', { cast: false, lit: '#d4dc78' });
      }
      // leaves over the parapet (the corner itself is the frog's)
      for (let t = 7; t < fr.len - 1; t += 4 + rng() * 1.5) {
        const [x, z] = fr.P(t, -0.4);
        for (let k = 0; k < 3; k++) leaf(B, x, H + 0.25, z, yawOut + (rng() - 0.5) * 1.3, 0.55 + rng() * 0.5, 3.6 + rng() * 2.6, 1 + rng() * 0.3, pickLeaf());
      }
      // a fan of giant leaves rising at the far end of the front (the canopy over the café)
      {
        const [x, z] = fr.P(fr.len - 2.5, -2.5);
        for (let k = 0; k < 8; k++) leaf(B, x, H, z, yawOut + (k / 8 - 0.5) * 3.2 + (rng() - 0.5) * 0.3, -0.45 - rng() * 0.5, 5.5 + rng() * 2.5, 1.1, pickLeaf());
      }
      if (fi !== 0) return;
      // the way in, on the first front near the corner: a dark doorway in a ring of boulders
      const td = 5.5, [dx, dz] = fr.P(td, 0.06);
      B.obox(dx, 1.6, dz, 2.6, 3.2, 0.1, yawOut, '#2b2420', { cast: false, lit: '#6a4a26' });
      for (let k = 0; k <= 8; k++) {
        const ang = (k / 8) * Math.PI, [rx, rz] = fr.P(td + Math.cos(ang) * 1.85, 0.25);
        B.geometry(GEO.ico, place(rx, 0.2 + Math.sin(ang) * 3.4, rz, 0.75, 0.7, 0.55, yawOut + k), ROCK[k % ROCK.length]);
      }
      // giant mushrooms on the sidewalk either side of the door, planters of big leaves at their feet
      for (const [t, h, r] of [[1.6, 2.6, 1.3], [9.2, 3.5, 1.8], [10.9, 2.1, 1.1]]) {
        if (t > fr.len - 2) continue;
        const [mx, mz] = fr.P(t, 1.5);
        B.geometry(CYL12, place(mx, h / 2, mz, r * 0.28, h, r * 0.28), '#efe3c8');
        B.geometry(CYL12, place(mx, h - 0.05, mz, r * 0.92, 0.12, r * 0.92), '#c9b79a', { cast: false }); // gills
        B.geometry(GEO.dome, place(mx, h, mz, r, r * 0.62, r), '#d9452f');
        for (let k = 0; k < 6; k++) {
          const ang = k * 1.05 + rng() * 0.4, el = 0.35 + rng() * 0.6;
          B.geometry(GEO.ico, place(mx + Math.cos(ang) * Math.cos(el) * r * 0.95, h + Math.sin(el) * r * 0.6, mz + Math.sin(ang) * Math.cos(el) * r * 0.95, r * 0.16, r * 0.06, r * 0.16), '#f8f2e6', { cast: false });
        }
        world.addCircle(mx, mz, r * 0.32 + 0.1);
        keepClear.push({ x: mx, z: mz, r: r + 0.8 });
        for (let k = 0; k < 4; k++) leaf(B, mx, 0.3, mz, rng() * Math.PI * 2, -0.6 - rng() * 0.4, 1.6 + rng() * 0.8, 1.1, pickLeaf());
      }
    });
    // the frog: on a rock perch on the roof, set in from the corner and looking out over the crossing
    const [kx, kz] = F.at(ca * ob.hw, cb * ob.hd);
    let ox = F.ux * ca + F.vx * cb, oz = F.uz * ca + F.vz * cb;
    const ol = Math.hypot(ox, oz);
    ox /= ol; oz /= ol;
    const fx = kx - ox * 5.2, fz = kz - oz * 5.2;
    B.geometry(GEO.ico, place(fx, H + 0.2, fz, 3.8, 1.0, 3.6, Math.atan2(ox, oz)), '#8a6b4f');
    frog(B, fx, H + 0.75, fz, ox, oz);
    for (let k = 0; k < 6; k++) leaf(B, fx - ox * 2.8, H + 0.6, fz - oz * 2.8, Math.atan2(-ox, -oz) + (k / 6 - 0.5) * 2.6, -0.3 - rng() * 0.3, 3.5 + rng() * 1.5, 1.1, pickLeaf());
    // more of the canopy across the roof behind it
    for (const [a, b] of [[-0.45, -0.3], [0.15, -0.55], [-0.2, 0.35]]) {
      const [x, z] = F.at(ca * ob.hw * a, cb * ob.hd * b);
      for (let k = 0; k < 7; k++) leaf(B, x, H, z, (k / 7) * Math.PI * 2 + rng() * 0.6, -0.35 - rng() * 0.45, 4 + rng() * 2.5, 1.1, pickLeaf());
    }
    occluders.push({ minX: Math.min(...ring.map((p) => p[0])), maxX: Math.max(...ring.map((p) => p[0])), minY: 0, maxY: H + 4, minZ: Math.min(...ring.map((p) => p[1])), maxZ: Math.max(...ring.map((p) => p[1])) });
  },

  // The 1950s drive-in on the Ontario & Clark corner (lm.site: the block's corner, u west along Ontario, v south into
  // the block; its forecourt `pad` is paved, the rest of the block is its parking lot, from the bake). The stand faces
  // Clark.
  drivein(ctx, lm) {
    const { B, world, occluders, keepClear } = ctx;
    const s = lm.site;
    if (!s) return;
    const F = frame(s.x, s.z, s.ux, s.uz, s.uz, -s.ux);
    const [PU, PV] = s.pad, Y = SLAB_H;
    const U0 = 12, U1 = 22, V0 = 9, V1 = 31; // the stand: glass front at U0 (toward Clark), back wall at U1
    const RF = U0 - 3.2, RB = U1 + 0.8, YF = 5.6, YB = 3.9; // the roof: overhang edge in front, back edge, their top heights
    const roofY = (u) => YB + ((RB - u) / (RB - RF)) * (YF - YB);
    // the forecourt: big two-tone concrete squares from the sidewalk to the lot
    const T = 3;
    for (let u = 2.8; u < PU - 0.6; u += T) for (let v = 2.8; v < PV - 0.6; v += T) {
      const u1 = Math.min(u + T, PU - 0.4), v1 = Math.min(v + T, PV - 0.4);
      if (u >= U0 && u1 <= U1 && v >= V0 && v1 <= V1) continue; // (under the stand)
      F.flat(B, u, u1, v, v1, Y + 0.012, (Math.round((u - 2.8) / T) + Math.round((v - 2.8) / T)) % 2 ? '#dcd4ca' : '#cdc4ba', { cast: false, offset: -2 });
    }
    keepClear.push({ poly: [F.at(2.6, 2.6), F.at(PU, 2.6), F.at(PU, PV), F.at(2.6, PV)] }); // no trees, lamps or props on it
    // tile walls: white with red bands (sides and back), the glass front over a low tile base
    F.box(B, U1 - 0.3, U1, V0, V1, 0, roofY(U1) - 0.2, WHITE);
    for (const v of [V0, V1]) F.box(B, U0, U1, v - 0.15, v + 0.15, 0, 3.4, WHITE);
    F.box(B, U0, U0 + 0.3, V0, V1, 0, 0.95, WHITE);
    for (const [y0, y1] of [[0.45, 0.85], [1.25, 1.65], [2.05, 2.45], [2.85, 3.25]]) {
      F.faceB(B, V0 - 0.17, U0, U1, y0, y1, -1, RED);
      F.faceB(B, V1 + 0.17, U0, U1, y0, y1, 1, RED);
      F.faceA(B, U1 + 0.02, V0, V1, y0, Math.min(y1, roofY(U1) - 0.2), 1, RED);
      if (y1 < 0.95) F.faceA(B, U0 - 0.02, V0, V1, y0, y1, -1, RED);
    }
    const glassLit = { lit: '#ffd59a' };
    // the glass: the whole front, and a clerestory band along both sides up under the sloping roof
    F.faceA(B, U0 + 0.15, V0, V1, 0.95, roofY(U0) - 0.3, -1, '#9fb4cf', glassLit);
    for (const [v, sg] of [[V0 - 0.15, -1], [V1 + 0.15, 1]]) {
      B.face(F.p(U0, 3.4, v), F.p(U1, 3.4, v), F.p(U1, roofY(U1) - 0.3, v), F.p(U0, roofY(U0) - 0.3, v), [F.vx * sg, 0, F.vz * sg], '#9fb4cf', glassLit);
      for (let u = U0; u <= U1 + 0.01; u += 2.5) F.box(B, u - 0.06, u + 0.06, v - 0.06 * sg, v + 0.06 * sg, 3.3, roofY(u) - 0.25, WHITE);
    }
    for (let v = V0; v <= V1 + 0.01; v += (V1 - V0) / 8) F.box(B, U0 + 0.02, U0 + 0.14, v - 0.07, v + 0.07, 0.95, roofY(U0) - 0.25, WHITE); // mullions
    F.box(B, U0 + 0.02, U0 + 0.14, V0, V1, 2.65, 2.77, WHITE); // transom bar
    F.box(B, U0 - 0.45, U0, V0 + 0.3, V1 - 0.3, 1.0, 1.08, STEEL); // the walk-up counter under the service windows
    // the roof: one slab tipped up toward the front, red fascia along its edges
    {
      const len = Math.hypot(RB - RF, YF - YB), c = (RB - RF) / len, sn = (YF - YB) / len;
      const X = new THREE.Vector3(s.ux * c, -sn, s.uz * c), Yv = new THREE.Vector3(s.ux * sn, c, s.uz * sn);
      const Z = new THREE.Vector3().crossVectors(X, Yv);
      const W = V1 - V0 + 2.4;
      const slab = (dv, dy, sy, sz, color) => {
        const [x, z] = F.at((RF + RB) / 2, (V0 + V1) / 2 + dv);
        B.mbox(new THREE.Matrix4().makeBasis(X, Yv, Z).setPosition(x, (YF + YB) / 2 - 0.15 + dy, z), len, sy, sz, color);
      };
      slab(0, 0, 0.3, W, '#f3efe7');
      for (const sg of [-1, 1]) slab(sg * (W / 2 + 0.05), -0.05, 0.5, 0.14, RED);
      F.box(B, RF - 0.12, RF + 0.04, V0 - 1.25, V1 + 1.25, YF - 0.45, YF + 0.06, RED);
      F.box(B, (U0 + U1) / 2 - 1, (U0 + U1) / 2 + 1, V0 + 3, V0 + 4.4, roofY((U0 + U1) / 2), roofY((U0 + U1) / 2) + 0.9, '#c9ccd4'); // the grill's exhaust hood
    }
    // the two red parabolic arches, end to end through the roof; neon after dark
    for (const v of [V0 + 1.5, V1 - 1.5]) {
      parabolicArch(B, F, RF - 1.0, RB + 1.0, v, 11, 0.6, 0.85, RED, { lit: NEON_RED });
      for (const u of [RF - 1.0, RB + 1.0]) {
        F.box(B, u - 0.6, u + 0.6, v - 0.6, v + 0.6, 0, Y + 0.12, '#d6d0c4');
        world.addCircle(...F.at(u, v), 0.55);
      }
    }
    // picnic tables under striped umbrellas, either end of the stand
    [[15, 5], [19.5, 5], [24.5, 5.4], [15, 35], [20, 35], [25, 34.6]].forEach(([u, v], k) => {
      const [x, z] = F.at(u, v);
      B.obox(x, Y + 0.76, z, 1.9, 0.07, 0.8, F.rot, k % 2 ? RED : WHITE);
      for (const sd of [-1, 1]) { const [bx, bz] = F.at(u, v + sd * 0.62); B.obox(bx, Y + 0.44, bz, 1.9, 0.06, 0.3, F.rot, '#e8e2d6'); }
      for (const sd of [-0.75, 0.75]) { const [ax, az] = F.at(u + sd, v); B.obox(ax, Y + 0.38, az, 0.08, 0.76, 1.3, F.rot, '#7a7f8c'); }
      B.beam(x, Y + 0.8, z, x, Y + 2.55, z, 0.06, '#d8d8d8');
      umbrella(B, x, Y + 2.3, z, 1.4, 0.55, RED, WHITE);
      world.addCircle(x, z, 1.0);
    });
    // the sign on the corner: a tall white pole (red rings) in a planter, a starburst facing the crossing, and the
    // burger itself turning on top
    const [px, pz] = F.at(5.5, 5.5);
    B.geometry(CYL12, place(px, 0.3, pz, 1.1, 0.6, 1.1), '#d8d0c0');
    B.geometry(CYL12, place(px, 0.62, pz, 1.13, 0.07, 1.13), RED, { cast: false });
    B.geometry(CYL12, place(px, 5.6, pz, 0.2, 10.2, 0.2), WHITE);
    for (const y of [2.6, 3.0, 9.9]) B.geometry(CYL12, place(px, y, pz, 0.24, 0.16, 0.24), RED);
    world.addCircle(px, pz, 1.15);
    let nx = -F.ux - F.vx, nz = -F.uz - F.vz; // toward the corner
    const nl = Math.hypot(nx, nz);
    nx /= nl; nz /= nl;
    const tx = nz, tz = -nx;
    // the starburst: eight yellow spikes round a ball, square to the crossing
    B.geometry(ICO1, place(px, 9.2, pz, 0.32, 0.32, 0.32), '#ffd23a', { lit: '#ffb800' });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k % 2 ? 0.9 : 1.5;
      B.beam(px, 9.2, pz, px + tx * Math.cos(a) * r, 9.2 + Math.sin(a) * r, pz + tz * Math.cos(a) * r, 0.09, '#ffd23a', { lit: '#ffb800' });
    }
    // the burger (a moving part): bun, patty, cheese, lettuce, tomato, a sesame-seeded crown; lit a little after dark
    const facet = (g, m) => { const n = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m); n.deleteAttribute('uv'); n.deleteAttribute('normal'); n.computeVertexNormals(); return n; };
    const group = new THREE.Group();
    group.position.set(px, groundAt(px, pz) + 11.35, pz);
    const part = (geos, color, glow) => {
      const g = geos.length === 1 ? geos[0] : mergeFlat(geos);
      const m = new THREE.Mesh(g, toonLit(color, glow));
      m.castShadow = true;
      group.add(m);
    };
    const CYLB = new THREE.CylinderGeometry(1, 1, 1, 14);
    part([facet(CYLB, place(0, -0.95, 0, 1.7, 0.55, 1.7))], '#d8954a', '#4a2a0c');
    part([facet(CYLB, place(0, -0.43, 0, 1.86, 0.48, 1.86))], '#6b3a20', '#1c0e06');
    part([facet(new THREE.BoxGeometry(3.3, 0.1, 3.3), place(0, -0.14, 0, 1, 1, 1, Math.PI / 4))], '#ffc93a', '#5a440c');
    part([facet(CYLB, place(0, -0.02, 0, 1.98, 0.14, 1.98, 0.2))], '#82c341', '#20400c');
    part([facet(CYLB, place(0, 0.14, 0, 1.72, 0.18, 1.72))], '#e2432f', '#4a1208');
    part([facet(new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), place(0, 0.22, 0, 1.8, 1.25, 1.8))], '#e1a052', '#4a2c0c');
    const seeds = [];
    for (let k = 0; k < 14; k++) {
      const th = k * 2.4, el = 0.45 + (k % 3) * 0.28;
      seeds.push(facet(new THREE.BoxGeometry(0.24, 0.07, 0.13), place(Math.cos(th) * Math.cos(el) * 1.8, 0.24 + Math.sin(el) * 1.25, Math.sin(th) * Math.cos(el) * 1.8, 1, 1, 1, -th, 0, 0)));
    }
    part(seeds, '#fff1cf', '#504430');
    (ctx.dynamic ??= []).push(group);
    (ctx.animated ??= []).push({ update: (dt) => { group.rotation.y += dt * 0.5; } });
    const ring = [F.at(U0, V0), F.at(U1, V0), F.at(U1, V1), F.at(U0, V1)];
    world.addPolygon(ring);
    occluders.push({ minX: Math.min(...ring.map((p) => p[0])), maxX: Math.max(...ring.map((p) => p[0])), minY: 0, maxY: YF, minZ: Math.min(...ring.map((p) => p[1])), maxZ: Math.max(...ring.map((p) => p[1])) });
  },

  // The 1960 motel and its coffee shop (two OSM footprints: the bigger is the rooms' wing). The rooms face the parking
  // courtyard (the bake's lot); the end wall nearest a street gets the steel lettering.
  motel(ctx, lm) {
    const { B, world, occluders, map } = ctx;
    const rings = lm.outlines ?? [];
    if (!rings.length) return;
    const order = rings.map((r, i) => [Math.abs(signedArea(r)), i]).sort((p, q) => q[0] - p[0]);
    const ring = rings[order[0][1]], ob = lm.obbs[order[0][1]];
    const shop = order[1] ? rings[order[1][1]] : null;
    const lotAt = (x, z) => (map.lots ?? []).find((l) => inRing(x, z, l.outer));
    let F = obbFrame(ob);
    let lot = lotAt(...F.at(0, ob.hd + 7));
    if (!lot) { F = obbFrame(ob, -1); lot = lotAt(...F.at(0, ob.hd + 7)); } // (front = +b, toward the courtyard)
    const hw = ob.hw, hd = ob.hd, FH = 3.0, H = 6.1;
    const E = streetDist(map, ...F.at(hw + 6, 0)) < streetDist(map, ...F.at(-hw - 6, 0)) ? 1 : -1; // the street end
    const WALL = '#efe7d6', ROOF = '#d3cbbb', DOOR = '#2f8f9a', CONC = '#e4dfd4', RAIL = '#f4f1ea';
    const STONE = ['#b9a58a', '#a99377', '#cbb89c', '#9c8670'];
    const rng = mulberry32(600);
    B.building({ outer: ring, holes: [] }, 0, H, WALL, { style: 0, color: GLASS }, ROOF);
    // rooms along the front, both floors: a turquoise door, a window (lit or not, after dark), an air conditioner
    const N = Math.max(4, Math.round((2 * hw - 2) / 3.75)), W = (2 * hw - 2) / N;
    const bayA = (k) => -hw + 1 + W * (k + 0.5);
    for (const y0 of [0, FH]) for (let k = 0; k < N; k++) {
      const a = bayA(k), da = -0.95 * E; // doors toward the far end of each bay
      F.faceB(B, hd + 0.02, a + da - 0.48, a + da + 0.48, y0 + 0.04, y0 + 2.15, 1, DOOR);
      F.faceB(B, hd + 0.02, a - da * 0.6 - 0.85, a - da * 0.6 + 0.85, y0 + 1.0, y0 + 2.1, 1, '#5d6f8c', rng() < 0.55 ? { lit: WARM } : {});
      F.box(B, a - da * 0.6 - 0.34, a - da * 0.6 + 0.34, hd, hd + 0.32, y0 + 0.5, y0 + 0.92, '#dcdad2');
    }
    // the upper walkway, its diamond-lattice railing, the canopy over it on slim posts
    F.box(B, -hw, hw, hd, hd + 1.8, FH - 0.15, FH + 0.12, CONC);
    F.box(B, -hw - 0.2, hw + 0.2, hd - 0.1, hd + 2.0, H - 0.15, H + 0.15, '#f2efe8');
    for (const y of [FH + 0.22, FH + 1.02]) F.box(B, -hw, hw, hd + 1.72, hd + 1.8, y - 0.04, y + 0.04, RAIL);
    for (let a = -hw; a < hw - 0.6; a += 1.2) {
      const b = hd + 1.76, p = (aa, y) => F.p(aa, y, b);
      B.beam(...p(a, FH + 0.22), ...p(a + 1.2, FH + 1.02), 0.05, RAIL);
      B.beam(...p(a, FH + 1.02), ...p(a + 1.2, FH + 0.22), 0.05, RAIL);
    }
    for (let a = -hw + 0.3; a <= hw - 0.29; a += (2 * hw - 0.6) / Math.round((2 * hw - 0.6) / 7.5)) {
      F.box(B, a - 0.08, a + 0.08, hd + 1.72, hd + 1.88, 0, H - 0.15, RAIL);
      world.addCircle(...F.at(a, hd + 1.8), 0.2);
    }
    // the diamond roofline: a turquoise diamond per room along the canopy's edge, outlined in white (cyan neon at night)
    for (let k = 0; k < N; k++) {
      const [x, z] = F.at(bayA(k), hd + 2.1), [x2, z2] = F.at(bayA(k), hd + 2.2);
      rhombus(B, x, H + 0.25, z, F.ux, F.uz, W * 0.98, 1.9, 0.1, '#ffffff', { lit: '#3fd8d2' });
      rhombus(B, x2, H + 0.25, z2, F.ux, F.uz, W * 0.98 - 0.45, 1.45, 0.14, TURQ);
    }
    // the stair up to the walkway at the far end, out in front of the canopy posts
    {
      const top = -E * (hw - 1.2), foot = -E * (hw - 7.2), n = 14;
      for (let i = 0; i < n; i++) {
        const a = top + ((foot - top) * (i + 0.5)) / n, y = FH * (1 - i / n);
        F.box(B, a - Math.abs(foot - top) / n / 2, a + Math.abs(foot - top) / n / 2, hd + 1.95, hd + 3.0, y - 0.08, y, CONC);
      }
      F.box(B, -E * hw, top, hd + 1.8, hd + 3.0, FH - 0.15, FH + 0.12, CONC); // landing
      for (const b of [hd + 1.95, hd + 3.0]) B.beam(...F.p(top, FH, b), ...F.p(foot, 0, b), 0.12, '#8f949e');
      B.beam(...F.p(top, FH + 1.0, hd + 3.0), ...F.p(foot, 1.0, hd + 3.0), 0.06, RAIL);
      world.addPolygon([F.at(-E * hw, hd + 1.8), F.at(foot, hd + 1.8), F.at(foot, hd + 3.05), F.at(-E * hw, hd + 3.05)]);
    }
    // rough stone end walls; the street end carries the stainless steel sign, MOTEL in red neon
    for (const e of [-1, 1]) {
      F.box(B, e * hw, e * (hw + 0.18), -hd - 0.05, hd + 0.05, 0, H + 0.3, STONE[0]);
      for (let k = 0; k < 46; k++) {
        const b = -hd + rng() * 2 * hd, y = rng() * (H - 0.2), w = 0.4 + rng() * 0.6, h = 0.22 + rng() * 0.3;
        F.faceA(B, e * (hw + 0.19), Math.max(-hd, b - w / 2), Math.min(hd, b + w / 2), y, Math.min(H + 0.3, y + h), e, STONE[1 + Math.floor(rng() * 3)]);
      }
    }
    F.box(B, E * (hw + 0.18), E * (hw + 0.32), -4.7, 4.7, 3.3, 5.9, STEEL);
    {
      const [x, z] = F.at(E * (hw + 0.34), 0);
      word(B, 'MOTEL', x, 4.6, z, F.ux * E, F.uz * E, 0.34, RED, { lit: NEON_RED });
      halo(B, x - F.ux * E * 0.01, 4.6, z - F.uz * E * 0.01, F.ux * E, F.uz * E, 8.4, 2.1, '#4a1010');
    }
    for (const a of [-hw * 0.5, 0.1, hw * 0.55]) F.box(B, a - 1, a + 1, -hd * 0.45 - 0.8, -hd * 0.45 + 0.8, H, H + 1.1, '#e6e2ee'); // rooftop units
    // the coffee shop on the corner: glass storefronts toward the streets, diamonds along the fascia, the roof sign
    if (shop) {
      const SH = 3.9;
      B.building({ outer: shop, holes: [] }, 0, SH, '#f5f1e8', { style: 0, color: GLASS }, '#cfc8bb');
      const [mx, mz] = centroid(ring), [sx, sz] = centroid(shop), dl = Math.hypot(sx - mx, sz - mz) || 1;
      const fronts = outerEdges(shop, 4).filter((e) => (e.nx * (sx - mx) + e.nz * (sz - mz)) / dl > 0.2);
      for (const e of fronts) {
        const P = (t, y, n) => [e.x + e.tx * t + e.nx * n, y, e.z + e.tz * t + e.nz * n];
        const quad = (t0, t1, y0, y1, n, color, opts) => B.face(P(t0, y0, n), P(t1, y0, n), P(t1, y1, n), P(t0, y1, n), [e.nx, 0, e.nz], color, opts);
        quad(-e.half + 0.2, e.half - 0.2, 0, 0.6, 0.03, TURQ);
        quad(-e.half + 0.2, e.half - 0.2, 0.6, 2.95, 0.03, '#8fa6c4', { lit: '#ffd890' });
        const rot = Math.atan2(e.nx, e.nz);
        for (let t = -e.half + 0.25; t <= e.half - 0.24; t += (2 * e.half - 0.5) / Math.max(1, Math.round((2 * e.half - 0.5) / 1.8))) {
          const [x, , z] = P(t, 0, 0.08);
          B.obox(x, 1.8, z, 0.1, 2.4, 0.1, rot, WHITE);
        }
        const nd = Math.max(2, Math.round((2 * e.half) / 1.6));
        for (let k = 0; k < nd; k++) {
          const t = -e.half + (2 * e.half * (k + 0.5)) / nd, [x, , z] = P(t, 0, 0.1), [x2, , z2] = P(t, 0, 0.18);
          rhombus(B, x, SH + 0.05, z, e.tx, e.tz, (2 * e.half) / nd, 1.0, 0.08, '#ffffff', { lit: '#3fd8d2' });
          rhombus(B, x2, SH + 0.05, z2, e.tx, e.tz, (2 * e.half) / nd - 0.3, 0.72, 0.1, TURQ);
        }
      }
      const main = fronts.sort((p, q) => q.half - p.half)[0];
      if (main) {
        const text = 'COFFEE SHOP', cell = Math.min(0.19, (2 * main.half - 2) / (wordWidth(text, 1))), w = wordWidth(text, cell) + 0.8;
        const x = main.x - main.nx * 1.2, z = main.z - main.nz * 1.2, rot = Math.atan2(main.nx, main.nz), y = SH + 1.55; // set back on the roof
        for (const t of [-w / 2 + 0.6, w / 2 - 0.6]) B.obox(x + main.tx * t, SH + 0.5, z + main.tz * t, 0.12, 1.0, 0.12, rot, '#8f949e');
        B.obox(x, y, z, w + 0.3, cell * 5 + 0.75, 0.14, rot, RED);
        B.obox(x, y, z, w, cell * 5 + 0.4, 0.22, rot, WHITE);
        word(B, text, x + main.nx * 0.12, y, z + main.nz * 0.12, main.nx, main.nz, cell, RED, { lit: NEON_RED });
        halo(B, x + main.nx * 0.115, y, z + main.nz * 0.115, main.nx, main.nz, w - 0.2, cell * 5 + 0.3, '#4a1010');
      }
    }
    // the courtyard's front along Ohio: a diamond-lattice fence, open at the way in; the diamond sign hung beside it
    if (lot) {
      const fwd = [F.vx, F.vz], drive = lot.drives?.[0];
      const fence = outerEdges(lot.outer, 1.5).filter((e) => e.nx * fwd[0] + e.nz * fwd[1] > 0.9 &&
        !(drive && Math.abs((e.x - drive[0]) * -drive[3] + (e.z - drive[1]) * drive[2]) < 4.2) &&
        !(shop && inRing(e.x + e.nx * 3, e.z + e.nz * 3, shop)));
      for (const e of fence) {
        const P = (t, y) => [e.x + e.tx * t + e.nx * 0.25, y, e.z + e.tz * t + e.nz * 0.25];
        const L = 2 * e.half, n = Math.max(1, Math.round(L / 1.2)), step = L / n;
        for (const y of [0.3, 1.25]) B.beam(...P(-e.half, y), ...P(e.half, y), 0.06, RAIL);
        for (let i = 0; i < n; i++) {
          const t = -e.half + i * step;
          B.beam(...P(t, 0.3), ...P(t + step, 1.25), 0.045, RAIL);
          B.beam(...P(t, 1.25), ...P(t + step, 0.3), 0.045, RAIL);
          if (i % 2 === 0 || i === n - 1) for (const tt of i === n - 1 ? [t, e.half] : [t]) { const [x, , z] = P(tt, 0); B.box(x - 0.07, 0, z - 0.07, x + 0.07, 1.35, z + 0.07, RAIL); }
        }
        const [ax, , az] = P(-e.half, 0), [bx, , bz] = P(e.half, 0);
        world.addPolygon([[ax - e.nx * 0.15, az - e.nz * 0.15], [bx - e.nx * 0.15, bz - e.nz * 0.15], [bx + e.nx * 0.15, bz + e.nz * 0.15], [ax + e.nx * 0.15, az + e.nz * 0.15]]);
      }
      if (drive) {
        const [cx, cz, dx, dz] = drive, lx = -dz, lz = dx;
        const [sx, sz] = shop ? centroid(shop) : F.at(E * hw, hd);
        const side = (lx * (sx - cx) + lz * (sz - cz)) > 0 ? -1 : 1; // the side away from the coffee shop
        // the pole stands on the sidewalk just outside the fence, the diamond hangs off its arm toward the street
        const px = cx + dx * 2.0 + lx * side * 4.6, pz = cz + dz * 2.0 + lz * side * 4.6;
        const qx = px - dx * 1.7, qz = pz - dz * 1.7, Y = 6.6, DH = 4.6, DW = 3.0;
        B.geometry(CYL12, place(px, 4.8, pz, 0.16, 9.6, 0.16), STEEL);
        B.beam(px, 9.3, pz, px - dx * 3.4, 9.3, pz - dz * 3.4, 0.18, STEEL);
        for (const o of [-0.6, 0.6]) {
          const top = Y + (DH / 2) * (1 - Math.abs(o) / (DW / 2));
          B.beam(qx + dx * o, 9.25, qz + dz * o, qx + dx * o, top, qz + dz * o, 0.04, '#6b7080');
        }
        rhombus(B, qx, Y, qz, dx, dz, DW + 0.4, DH + 0.5, 0.16, '#ffffff', { lit: '#3fd8d2' });
        rhombus(B, qx, Y, qz, dx, dz, DW, DH, 0.26, TURQ);
        for (const sg of [-1, 1]) {
          const nx2 = lx * sg, nz2 = lz * sg;
          [...'MOTEL'].forEach((ch, i) => word(B, ch, qx + nx2 * 0.14, Y + (2 - i) * 0.76, qz + nz2 * 0.14, nx2, nz2, 0.12, '#fff6df', { lit: '#ffd27a' }));
          word(B, 'VACANCY', qx + nx2 * 0.12, Y - DH / 2 - 0.55, qz + nz2 * 0.12, nx2, nz2, 0.075, RED, { lit: NEON_RED });
        }
        B.beam(qx, Y - DH / 2, qz, qx, Y - DH / 2 - 0.2, qz, 0.05, '#6b7080');
        B.obox(qx, Y - DH / 2 - 0.55, qz, 3.1, 0.62, 0.2, Math.atan2(-dz, dx), WHITE); // the VACANCY bar
        world.addCircle(px, pz, 0.3);
      }
    }
    occluders.push({ minX: Math.min(...ring.map((p) => p[0])), maxX: Math.max(...ring.map((p) => p[0])), minY: 0, maxY: H + 1, minZ: Math.min(...ring.map((p) => p[1])), maxZ: Math.max(...ring.map((p) => p[1])) });
  },
};

/** Merge flat-shaded geometries (position + normal) into one. */
function mergeFlat(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}
