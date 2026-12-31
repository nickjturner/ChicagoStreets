// loop-kit.js — what the Loop's landmark fronts share (city-hall.js, reid-murdoch.js, loop-fronts.js, palace.js, palmer-house.js),
// on top of facade-kit.js: packing a dress's atlas, a street front with its window panes, a grid of cut windows, canted
// oriels running up a wall, giant fluted columns, shop fronts. No names or signs; walls smooth.
import * as THREE from 'three';
import { fill, frameOn, rectPts, sashes, wall } from './facade-kit.js';
import { TILE } from './shop-atlas.js';

export const LINE = 'rgba(58,46,38,0.6)', SOFT = 'rgba(58,46,38,0.28)', IRON = '#2b2c30', LAMP = '#ffdf9e', GOLD = '#c39a52';
export const hash = (i, j = 0, s = 0) => { const v = Math.sin(i * 12.9898 + j * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };

/** Regions { name: [mw, mh, px per metre, y0 = 0] } packed on shelves in a W × H atlas. */
export function pack(W, H, R) {
  const out = {}; let x = 4, y = 4, shelf = 0;
  for (const [name, [mw, mh, k, y0 = 0]] of Object.entries(R).sort((a, b) => b[1][1] * b[1][2] - a[1][1] * a[1][2])) {
    const w = Math.round(mw * k), h = Math.round(mh * k);
    if (x + w + 4 > W) { x = 4; y += shelf + 8; shelf = 0; }
    if (y + h + 4 > H || w + 8 > W) throw new Error(`atlas full at ${name}`);
    out[name] = { x, y, w, h, mw, y0, mh }; x += w + 8; shelf = Math.max(shelf, h);
  }
  return out;
}
/** The street front p → q of a building with its inside at `inn`: facade-kit's wall, its frame and length, and pane(). */
export function front(B, dress, p, q, inn) {
  const F = frameOn(p, q, inn), W = wall(B, F, dress); W.F = F; W.len = F.len;
  /** The painted glass of an opening `hole`, the region stretched to c ± w/2, y0 … y1, set back to n. */
  W.pane = (region, hole, c, w, y0, y1, n = -0.4) => { const r = dress.regions[region]; W.skin(region, (t, y) => [((t - c) / w + 0.5) * r.mw, r.y0 + ((y - y0) / (y1 - y0)) * r.mh], hole, [], null, n); };
  /** A plain painted panel over t0 … t1, y0 … y1, the region stretched to it. */
  W.panel = (region, t0, t1, y0, y1, n = 0, holes = [], depth = null, color) => { const r = dress.regions[region]; W.skin(region, (t, y) => [((t - t0) / (t1 - t0)) * r.mw, r.y0 + ((y - y0) / (y1 - y0)) * r.mh], rectPts((t0 + t1) / 2, t1 - t0, y0, y1), holes, depth, n, color, { edges: false }); };
  return W;
}
/** Cols × floors of a wall's bays, windows cut: ys = the floors' levels; wins = [{ d (from the bay's middle), w, a, b (over the floor) }];
 *  panes = region names picked by turns; sill = the colour of a sill under each (none: null);
 *  flat = the height from which windows are painted on the wall, not cut into it;
 *  glass(c, w, y0, y1, n, i) = what fills an opening instead of a painted pane (a shopFront). */
export function grid(W, { t0, t1, n, ys, region, wins, panes, wall: color, depth = 0.4, at = 0, sill = null, seed = 1, glass = null, flat = Infinity }) {
  const p = (t1 - t0) / n;
  for (let i = 0; i < n; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const x = t0 + i * p, c = x + p / 2, y = ys[j], holes = wins.map((w) => rectPts(c + w.d, w.w, y + w.a, y + w.b)), cut = holes.filter((_, k) => y + wins[k].a < flat);
    W.panel(region, x, x + p, y, ys[j + 1], at, cut, cut.length ? at - depth - 0.12 : null, color);
    wins.forEach((w, k) => { const back = y + w.a < flat ? at - depth : at + 0.03; if (glass) glass(c + w.d, w.w, y + w.a, y + w.b, back, i); else W.pane(panes[Math.floor(hash(i * 3 + k, j, seed) * panes.length)], holes[k], c + w.d, w.w, y + w.a, y + w.b, back); if (sill) W.sill(c + w.d - w.w / 2 - 0.12, c + w.d + w.w / 2 + 0.12, y + w.a - 0.2, y + w.a, at, at + 0.16, sill); });
  }
}
/** A canted oriel on the front W about t = c: w wide at the wall, d deep, its face `f` wide; floors at ys. Regions for face and sides by turns, each `tall` floors high. */
export function oriel(B, dress, W, c, w, f, d, ys, { face, side, trim, lip = 0, foot = 0.5, head = 0.4, seed = 1, tall = 1 }) {
  const P = [[-w / 2, 0], [-f / 2, d], [f / 2, d], [w / 2, 0]].map(([t, n]) => W.F.at(c + t, n)), inn = W.F.at(c, -4), S = [[0, side], [1, face], [2, side]];
  for (const [k, regs] of S) { const O = front(B, dress, P[k], P[k + 1], inn); for (let j = 0; j + 1 < ys.length; j += tall) { const m = Math.min(tall, ys.length - 1 - j), reg = regs[Math.floor(hash(j, k, seed) * regs.length)], r = dress.regions[reg], a = ys[j], z = ys[j + m]; O.skin(reg, (t, y) => [(t / O.len) * r.mw, r.y0 + (((y - a) / (z - a)) * r.mh * m) / tall], rectPts(O.len / 2, O.len, a, z), [], null, 0); } }
  const slab = (y0, y1, o) => B.extrude({ outer: [[-w / 2 - o, -0.05], [-f / 2 - o * 0.6, d + o], [f / 2 + o * 0.6, d + o], [w / 2 + o, -0.05]].map(([t, n]) => W.F.at(c + t, n)), holes: [] }, y0, y1, trim);
  slab(ys[0] - foot, ys[0], 0.12); slab(ys.at(-1), ys.at(-1) + head, 0.16);
  if (lip) for (let j = 1; j + 1 < ys.length; j++) slab(ys[j] - 0.1, ys[j] + 0.08, lip);
}

/** The part of a round shape that faces the street (its back, to the wall, is never seen). */
const ARC = [-Math.PI * 0.6, Math.PI * 1.2], turned = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n, ...ARC);
/** Such a cylinder of `segs` strips, every other edge drawn in: flutes, or a ring of leaves. */
function star(rt, rb, segs, k) {
  const g = new THREE.CylinderGeometry(rt, rb, 1, segs, 1, true, ...ARC), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if ((i % (segs + 1)) % 2) { p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  return g.translate(0, 0.5, 0);
}
const SHAFT = star(0.86, 1, 14, 0.9), BASE = turned([[1.1, 0.4], [1.0, 1.1]], 6), LEAF1 = star(1.2, 0.86, 8, 0.82), LEAF2 = star(1.36, 0.92, 8, 0.8);
/** A giant Corinthian column on the front W at t, its middle n out, foot y0 to top y1, r its radius at the foot. */
export function giant(W, t, n, y0, y1, r, shaft, light) {
  const cap = 2.3 * r;
  const q = r * 1.1; W.rib(t - q, t + q, y0, y0 + 0.45 * r, n - q, n + q, light); W.soup([[[t - q, y0 + 0.45 * r, n - q], [t + q, y0 + 0.45 * r, n - q], [t + q, y0 + 0.45 * r, n + q], [0, 1, 0]], [[t - q, y0 + 0.45 * r, n - q], [t + q, y0 + 0.45 * r, n + q], [t - q, y0 + 0.45 * r, n + q], [0, 1, 0]]], light); // (its square plinth)
  W.geo(BASE, t, y0, n, light, undefined, [r, r, r]); W.geo(SHAFT, t, y0 + 1.1 * r, n, shaft, undefined, [r, y1 - y0 - cap - 1.1 * r, r]);
  W.geo(LEAF1, t, y1 - cap, n, light, undefined, [r, r * 0.95, r]); W.geo(LEAF2, t, y1 - cap + 0.85 * r, n, light, undefined, [r, r, r]);
  for (const a of [-1, 1]) W.rib(t + a * r * 0.92 - 0.2 * r, t + a * r * 0.92 + 0.2 * r, y1 - 0.8 * r, y1 - 0.32 * r, n + r * 0.7, n + r * 1.24, light, { cast: false });
  W.rib(t - r * 1.28, t + r * 1.28, y1 - 0.34 * r, y1, n - r * 1.28, n + r * 1.28, light);
}
const GLOBE = new THREE.SphereGeometry(1, 7, 4);
/** A round lamp on a bracket. */
export const lamp = (W, t, y, n, r = 0.22) => { W.box(t - 0.05, t + 0.05, y - 0.3, y + 0.35, n, n + 0.12, IRON, { cast: false }); W.box(t - 0.05, t + 0.05, y - 0.3, y - 0.2, n, n + 0.45, IRON, { cast: false }); W.geo(GLOBE, t, y + r - 0.18, n + 0.42, '#f4ecd8', { cast: false, lit: LAMP }, [r, r, r]); };

/**
 * A shop front filling an opening c ± w/2, y0 … y1, on the plane n of the front W, built as State Street's are
 * (shopfronts.js): a stall riser, the window, a transom bar, and a glazed door in a frame at one end (door: -1 or 1; 0 none).
 * The glass looks into a room with the display set back in it (materials.js, the atlas's fine shops), lit after dark.
 */
export function shopFront(B, W, c, w, y0, y1, n, { frame, door = 0, foot = y0 + 0.5 }) {
  const a = c - w / 2, z = c + w / 2, N = [W.F.nx, W.F.nz], top = y1 - 0.14, bar = Math.min(y0 + 3.05, top - 0.5), dw = 1.25;
  const glass = (p, q, b, t, d = 0) => B.shopQuad(W.F.at(p, n + d), W.F.at(q, n + d), b, t, N, TILE.FINE, true, '#3a3a42', 0, w + 2);
  const S = [], box = (p, q, b, t, d) => S.push([p, q, b, t, n + d]); // (the frame: flat strips just off the glass)
  const g0 = door < 0 ? a + dw + 0.24 : a, g1 = door > 0 ? z - dw - 0.24 : z, wide = g1 - g0;
  box(g0, g1, y0, foot, 0.08); glass(g0, g1, foot, top); box(a, z, top, y1, 0.08); box(g0, g1, bar, bar + 0.1, 0.06);
  for (const t of [g0, g1 - 0.1]) box(t, t + 0.1, foot, top, 0.07);
  if (wide > 3.2) box((g0 + g1) / 2 - 0.045, (g0 + g1) / 2 + 0.045, foot, top, 0.06); // (one room behind both lights)
  if (door) { // the door in its frame, a light over it
    const d0 = door < 0 ? a : g1, d1 = door < 0 ? g0 : z, hx = door < 0 ? d1 - 0.26 : d0 + 0.2;
    for (const t of [d0, d1 - 0.12]) box(t, t + 0.12, y0, top, 0.1); box(d0, d1, 2.75, 2.95, 0.1); glass(d0 + 0.12, d1 - 0.12, 2.95, top);
    box(d0 + 0.12, d1 - 0.12, y0, 2.75, 0.03); glass(d0 + 0.3, d1 - 0.3, y0 + 0.35, 2.55, 0.05); W.strips([[hx, hx + 0.06, 0.95, 1.6, n + 0.1]], GOLD);
  }
  W.strips(S, frame);
}

// --- painting ----------------------------------------------------------------------------------------------------------------
/** Bronze doors w × h, `n` leaves, a lit light over them. */
export function doors(g, emit, w, h, n, frame = '#8a6a34') { sashes(g, emit, { w, h, cols: n, rows: 1, frame, bar: 0.16, f: 1 }); const F = emit ? '#000' : frame; fill(g, F, 0, 2.5, w, 0.24); fill(g, F, 0, 0, w, 0.32); for (let k = 0; k < n; k++) fill(g, emit ? '#000' : '#e0b866', ((k + (k % 2 ? 0.16 : 0.8)) * w) / n, 0.95, 0.06, 0.7); }
/** Three panes of the same window, lit differently after dark: { nameA, nameB, nameC } paints. */
export const panes = (name, o) => Object.fromEntries([['A', 0.75, 0], ['B', 0.12, 0.45], ['C', 0.4, 0.25]].map(([k, f, blind]) => [name + k, (g, emit) => sashes(g, emit, { ...o, f, blind })]));
export const paneR = (name, w, h, k) => ({ [name + 'A']: [w, h, k], [name + 'B']: [w, h, k], [name + 'C']: [w, h, k] });
export const ABC = (name) => [name + 'A', name + 'B', name + 'C'];
