// wave-wall.js — Navy Pier's Wave Wall and grand stair (nARCHITECTS, 2016), from the architects' plan and photos: a
// bell-shaped bite out of the terrace, on the wheel's axis, whose steps all run from one pinched corner to the other.
// Timber down the middle with a landing half way, pale steel on the flanks outside the two curved glass guards; past the
// corners the same lines carry on as silver louvres on a wall that leans out over the promenade, with a wedge of shop glass
// rising under it. One set of levels makes the steps and the louvres, so they meet at the corners.
import { PALETTE } from './materials.js';

const XC = 1558.7, W = 18.3, FOOT_Z = -615.5, D = 16; // the stair: its axis (the wheel's), half width, foot line and depth (m)
const X0 = 1498.5, X1 = 1616.2, R = 3.2; // the wall's west and east ends and the radius they turn back at
const N = 26, LAND = 11, LAND_W = 2.6; // steps, the one before the landing, and the landing's depth in treads
const LEAN = 1.1, WEDGE = 2.75; // how far the wall's top leans out, and how high the shop glass rises under it (m)
export const WAVE = { x0: XC - W, x1: XC + W, foot: FOOT_Z, west: [X0, -618.5], east: [X1, -628.3] };

const clamp = (v) => Math.min(1, Math.max(0, v)), ease = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
/** How deep the bite is at s (−1 … 1 corner to corner; past them the wall swings out towards the road), 1 at the axis. */
const bell = (s) => { const a = Math.min(1.343, Math.abs(s)); return 1.18 * (0.5 + 0.5 * Math.cos(2.339 * a)) - 0.18; };
const along = (k) => (k + (k > LAND ? LAND_W : 0)) / (N + LAND_W); // step edge k's way down the stair (0 top … 1 foot)
const guard = (u) => 0.42 + 0.11 * Math.max(0, 1 - u / 0.35) ** 2 + 0.33 * Math.max(0, (u - 0.55) / 0.45) ** 2; // the glass guards' line: how far out, at u
const MID = 8, FLANK = 4;
/** The stations across step edge k: 4 steel, 8 timber, 4 steel. */
const stations = (u) => { const g = guard(u), s = []; for (let i = 0; i < FLANK; i++) s.push(-1 + ((1 - g) * i) / FLANK); for (let i = 0; i <= MID; i++) s.push(-g + (2 * g * i) / MID); for (let i = 1; i <= FLANK; i++) s.push(g + ((1 - g) * i) / FLANK); return s; };
const plan = (s, u) => [XC + s * W, FOOT_Z - D * bell(s) * (1 - u)];

/** One wing of the wall, from the stair's corner to where it turns back into the building: points [x, z, out x, out z, d]. */
function wing(side) {
  const P = [], prow = FOOT_Z - D * bell(2), xe = side < 0 ? X0 : X1, end = side < 0 ? WAVE.west : WAVE.east;
  for (let i = 0; i <= 5; i++) { const s = 1 + (0.343 * i) / 5; P.push([XC + side * s * W, FOOT_Z - D * bell(s)]); }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); P.push([xe - side * R * (1 - Math.sin(a)), prow - R * (1 - Math.cos(a))]); }
  P.push(end);
  let d = 0;
  return P.map((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (i) d += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]);
    return [p[0], p[1], (-(b[1] - a[1]) / l) * side, ((b[0] - a[0]) / l) * side, d];
  });
}
const WINGS = { w: wing(-1), e: wing(1) };
/** The point d metres along a wing. */
function pointAt(P, d) {
  let i = 1; while (i < P.length - 1 && P[i][4] < d) i++;
  const a = P[i - 1], b = P[i], t = clamp((d - a[4]) / (b[4] - a[4]));
  return a.map((v, k) => v + (b[k] - v) * t);
}
const ends = (P, d) => ease(d / 7) * ease((P[P.length - 1][4] - d) / 5); // (upright at the corner and where it meets the building)
const wedge = (d) => WEDGE * clamp((d - 5) / 17);
/** The terrace's edge over a wing: its foot, leaned out. */
const topEdge = (P) => P.map(([x, z, nx, nz, d]) => [x + nx * LEAN * ends(P, d), z + nz * LEAN * ends(P, d)]);

/** The south edge of the terrace floor, east → west; `inset`: of the building under it, back behind the glass. */
export function waveEdge(inset = false) {
  const rim = stations(0).map((s) => plan(s, 0)).slice(1, -1).reverse();
  const e = inset ? WINGS.e.map(([x, z, nx, nz]) => [x - nx * 0.6, z - nz * 0.6]) : topEdge(WINGS.e), w = inset ? WINGS.w.map(([x, z, nx, nz]) => [x - nx * 0.6, z - nz * 0.6]) : topEdge(WINGS.w);
  return [...e.slice().reverse(), ...rim, ...w];
}
/** The foot of the wall and the stair, east → west: where the promenade's paving runs to. */
export const waveFoot = () => [...WINGS.e.map((p) => [p[0], p[1]]).reverse(), ...WINGS.w.map((p) => [p[0], p[1]])];

export const STEEL_R = '#b3bbc2'; // the louvres, and the edge of the floor over them
const STEEL = '#d9dee2', GAP = '#56616b', TIMBER = '#aa957b', TIMBER_R = '#8f7b65', GLASS = '#c9e3e9', RAIL = '#eef1f4';

/** Builds it between the promenade (`low`) and the terrace floor (`top`), heights over level ground. */
export function buildWaveWall(B, { top, low }) {
  const rise = (top - low) / N, flat = { cast: false };
  const level = (k) => top - k * rise, at = ([x, z], y) => [x, y, z];
  // --- the steps
  for (let k = 0; k < N; k++) {
    const S0 = stations(along(k)), A = S0.map((s) => plan(s, along(k))), C = stations(along(k + 1)).map((s) => plan(s, along(k + 1))), y1 = level(k), y0 = level(k + 1);
    for (let i = 0; i + 1 < A.length; i++) {
      const wood = i >= FLANK && i < FLANK + MID, a = A[i], b = A[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l, 0, (b[0] - a[0]) / l];
      if (wood) B.face(at(a, y0), at(b, y0), at(b, y1), at(a, y1), n, TIMBER_R, { cast: false, lit: '#7d5a32' }); // (the light strip under each tread)
      else { const ym = y0 + rise * 0.4; B.face(at(a, ym), at(b, ym), at(b, y1), at(a, y1), n, STEEL_R, flat); B.face(at(a, y0), at(b, y0), at(b, ym), at(a, ym), n, GAP, flat); }
      B.face(at(a, y0), at(b, y0), at(C[i + 1], y0), at(C[i], y0), [0, 1, 0], wood ? TIMBER : STEEL, flat);
    }
  }
  // --- the wall either side: louvres on a dark bed, over the wedge of glass (the top one is the edge of the terrace floor)
  for (const P of [WINGS.w, WINGS.e]) {
    const len = P[P.length - 1][4], put = (q, y, off = 0) => { const o = off * clamp(q[4] / 1.5) + LEAN * ends(P, q[4]) * ((y - low) / (top - low)); return [q[0] + q[2] * o, y, q[1] + q[3] * o]; };
    const over = (y) => (y - low >= WEDGE ? len : 5 + (17 * (y - low)) / WEDGE); // how far out the wall comes down to height y
    const run = (d1) => [...P.filter((p) => p[4] < d1 - 0.05), pointAt(P, d1)];
    const strip = (Q, f) => { for (let i = 0; i + 1 < Q.length; i++) f(Q[i], Q[i + 1], [(Q[i][2] + Q[i + 1][2]) / 2, 0, (Q[i][3] + Q[i + 1][3]) / 2]); };
    for (let k = 1; k < N; k++) strip(run(over(level(k + 1) + rise * 0.4)), (a, b, n) => B.face(put(a, level(k + 1) + rise * 0.4), put(b, level(k + 1) + rise * 0.4), put(b, level(k)), put(a, level(k)), n, STEEL_R, flat));
    const fine = [...P, pointAt(P, 22), pointAt(P, 5)].sort((a, b) => a[4] - b[4]);
    strip(fine, (a, b, n) => {
      const ya = low + wedge(a[4]), yb = low + wedge(b[4]);
      B.face(put(a, ya, -0.14), put(b, yb, -0.14), put(b, top, -0.14), put(a, top, -0.14), n, GAP);
      if (yb - low < 0.05) return;
      B.face(put(a, low, -0.45), put(b, low, -0.45), put(b, yb, -0.45), put(a, ya, -0.45), n, '#33526c', { cast: false, lit: '#c08a48' }); // the shop glass
      B.face(put(a, ya, -0.45), put(b, yb, -0.45), put(b, yb), put(a, ya), [0, -1, 0], GAP, flat); // the soffit over it
      B.face(put(a, ya, 0.03), put(b, yb, 0.03), put(b, yb + 0.16, 0.03), put(a, ya + 0.16, 0.03), n, STEEL, flat); // the steel edge along the wedge
    });
    for (let d = 10; d < len - 1; d += 4) { const q = pointAt(P, d), a = put(q, low, -0.4), b = put(q, low + wedge(d), -0.4); B.beam(...a, ...b, 0.1, '#c5ced6', flat); } // its mullions
  }
  // --- the glass guard: along the wall's top, round the rim and down the stair between the steel and the timber
  const glassRun = (Q) => { // (the rail is a band in the glass's own plane: proud of it, its edge breaks into dots from the road)
    for (let i = 0; i + 1 < Q.length; i++) {
      const a = Q[i], b = Q[i + 1], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, n = [-(b[2] - a[2]) / l, 0, (b[0] - a[0]) / l], up = (p, h) => [p[0], p[1] + h, p[2]];
      for (const s of [1, -1]) for (const [h0, h1, col] of [[0, 0.98, GLASS], [0.98, 1.1, RAIL]]) B.face(up(a, h0), up(b, h0), up(b, h1), up(a, h1), [n[0] * s, 0, n[2] * s], col, flat);
    }
  };
  const railRun = (Q) => Q.forEach((a, i) => {
    B.box(a[0] - 0.035, a[1], a[2] - 0.035, a[0] + 0.035, a[1] + 1.0, a[2] + 0.035, RAIL, flat);
    if (i + 1 < Q.length) { const b = Q[i + 1]; B.beam(a[0], a[1] + 1.03, a[2], b[0], b[1] + 1.03, b[2], 0.08, RAIL, flat); }
  });
  for (const side of [-1, 1]) {
    const P = side < 0 ? WINGS.w : WINGS.e, g0 = guard(0);
    const edge = topEdge(P).map(([x, z]) => [x, top, z]).reverse(), rim = Array.from({ length: FLANK }, (_, i) => { const [x, z] = plan(side * (1 + ((g0 - 1) * (i + 1)) / FLANK), 0); return [x, top, z]; });
    glassRun([...edge, ...rim]);
    // (down the stair it's posts and a rail, so the steps behind it show)
    railRun(Array.from({ length: 10 }, (_, i) => { const k = Math.round((i * N) / 9), u = along(k), [x, z] = plan(side * guard(u), u); return [x, level(k), z]; }));
  }
  // --- three steel handrails down the timber, each broken at the landing
  for (const dx of [-2.3, 0, 2.3]) for (const [k0, k1] of [[0, LAND], [LAND + 1, N]]) {
    const p = (k, h) => { const u = along(k), [, z] = plan(dx / W, u); return [XC + dx, level(k) + h, z]; };
    B.beam(...p(k0, 0.95), ...p(k1, 0.95), 0.07, '#e2e7eb', flat);
    for (const k of [k0, Math.round((k0 + k1) / 2), k1]) { const q = p(k, 0); B.box(q[0] - 0.035, q[1] - rise, q[2] - 0.035, q[0] + 0.035, q[1] + 0.95, q[2] + 0.035, '#dde3e8', flat); }
  }
}
/** The planted beds on the terrace either side of the stair, as in the plan: rounded at the stair's end, tapering away from it. */
export const WAVE_BEDS = [-1, 1].map((m) => [[14, -626], [16, -628.4], [19.5, -628], [26, -622.5], [34, -618.6], [34, -616.2], [25.5, -616.4], [19, -620]].map(([dx, z]) => [XC + m * dx, z]));
export const BED_GREEN = PALETTE.grass ?? '#6d9a55';
