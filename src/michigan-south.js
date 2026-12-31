// michigan-south.js — three fronts on Michigan Avenue south of the Art Institute, drawn by id (signature.js) after photos:
//   • the Auditorium Building (Adler & Sullivan, 1889; OSM way 124873917): a dark granite base, three broad low arches
//     under a columned loggia on Michigan, then pale limestone — a giant arcade four storeys tall, a storey-and-a-half of
//     twin arches, a row of little openings under the cornice — round Michigan, Ida B. Wells and Wabash, and the square
//     tower over the theatre's door. The walk on the Ida B. Wells side stays in the bake's arcade (arcades.js);
//   • the Fine Arts Building (the old Studebaker, 1885; OSM way 124873922): five bays, three great arches filled with green
//     metal oriels between red granite columns, limestone over them, then brownstone under a flaring copper cornice;
//   • the Blackstone (1910; OSM way 147077312): a pink granite and white terracotta base of tall arched windows, red brick
//     floors with white window frames, a white and red crown under a green mansard.
// Openings are cut through a skin of wall and the detail painted (facade-kit.js); walls are smooth, with no joints; no
// names or signs. Above the first few storeys the detail is broad and plain: the camera only sees it from afar.
import * as THREE from 'three';
import { buildArcade } from './arcades.js';
import { Dress, archPts, band, brackets, carved, eggs, fan, fill, frameOn, garland, lathe, moulding, rectPts, sashes, wall } from './facade-kit.js';

const LINE = 'rgba(70,58,46,0.6)', SOFT = 'rgba(70,58,46,0.3)', IRON = '#2b2c30', LAMP = '#ffdf9e';
const SHAFT = new THREE.CylinderGeometry(0.44, 0.5, 1, 12).translate(0, 0.5, 0), FOOT = lathe([[0.66, 0], [0.66, 0.18], [0.54, 0.34], [0.5, 0.4]], 12), CUSHION = lathe([[0.46, 0], [0.5, 0.1], [0.72, 0.5], [0.72, 0.6]], 12);
const GLOBE = new THREE.SphereGeometry(0.2, 7, 4);
/** A stout column with a carved cushion cap. */
function column(W, t, n, y0, y1, r, shaft, cap) {
  W.geo(FOOT, t, y0, n, cap, undefined, [r, r, r]); W.geo(SHAFT, t, y0 + 0.4 * r, n, shaft, undefined, [r, y1 - y0 - 1.2 * r, r]);
  W.geo(CUSHION, t, y1 - 0.8 * r, n, cap, undefined, [r, r, r]); W.box(t - 0.76 * r, t + 0.76 * r, y1 - 0.2 * r, y1, n - 0.76 * r, n + 0.76 * r, cap, { cast: false });
}
const lantern = (W, t, y, n) => { W.box(t - 0.05, t + 0.05, y, y + 0.5, n, n + 0.12, IRON, { cast: false }); W.box(t - 0.04, t + 0.04, y + 0.4, y + 0.48, n, n + 0.42, IRON, { cast: false }); W.geo(GLOBE, t, y + 0.18, n + 0.38, '#f4ecd8', { cast: false, lit: LAMP }); };
/** A bay's uv: metres from its left side in a region mw wide, its middle kept true. */
const from = (x, p, mw) => (t, y) => [((t - x) / p) * mw, y];

// --- the Auditorium ---------------------------------------------------------------------------------------------------------
const LIME = '#d3c8b0', LIME_LT = '#e4dbc6', LIME_DK = '#a99d84', GRAN = '#958e85', GRAN_LT = '#aaa399', GRAN_DK = '#6f6962', SASH = '#4b423a';
const AY = { g: 7.4, base: 12.7, four: 16.2, arc: 29.7, twin: 37, top: 41, cor: 43 }, AB = 5.15, AA = { w: 3.7, y0: 16.7, ys: 27 };
const AUD_R = {
  dent: { x: 322, y: 772, w: 206, h: 33, mw: 4.12, y0: 0, mh: 0.65 },
  gran: { x: 4, y: 4, w: 310, h: 764, mw: AB, y0: 0, mh: AY.base },
  four: { x: 322, y: 4, w: 206, h: 140, mw: AB, y0: AY.base, mh: AY.four - AY.base },
  arc: { x: 322, y: 152, w: 206, h: 540, mw: AB, y0: AY.four, mh: AY.arc - AY.four },
  upper: { x: 536, y: 4, w: 206, h: 452, mw: AB, y0: AY.arc, mh: AY.cor - 2 - AY.arc },
  inner: { x: 536, y: 464, w: 148, h: 495, mw: AA.w, y0: AA.y0, mh: 12.4 },
  shop: { x: 750, y: 4, w: 200, h: 190, mw: 3.6, y0: 0, mh: 3.4 },
  pair: { x: 750, y: 202, w: 200, h: 160, mw: 3.4, y0: 0, mh: 2.7 },
  low: { x: 692, y: 464, w: 324, h: 300, mw: 6.6, y0: 0, mh: 6 },
  loggia: { x: 692, y: 772, w: 300, h: 246, mw: AB, y0: 0, mh: 4.2 },
  plain: { x: 322, y: 700, w: 60, h: 60, mw: 2, y0: 0, mh: 2 },
};
const arcHood = (g, c, w, y0, ys, d, light) => { for (const [o, l, col] of [[d / 2, d, light], [0.03, 0.06, LINE], [d * 0.55, 0.05, SOFT], [d, 0.07, LINE]]) { const r = w / 2 + o; g.strokeStyle = col; g.lineWidth = l; g.beginPath(); g.moveTo(c - r, y0); g.lineTo(c - r, ys); g.arc(c, ys, r, Math.PI, 0, true); g.lineTo(c + r, y0); g.stroke(); } };
const AUD_P = {
  dent: brackets(4, 4.12, 0.65, LIME_LT, '#b3a78d'),
  plain(g, emit) { if (!emit) fill(g, LIME, -1, -1, 4, 4); },
  gran(g, emit) { // the granite: a bay of the base, its ground window and the pair over it
    if (emit) return;
    fill(g, GRAN, -1, -1, 8, 15); fill(g, GRAN_DK, -1, -1, 8, 1.8); moulding(g, -1, 7, 0.75, 0.9, GRAN_LT);
    fill(g, SOFT, 0.55, 0.9, AB - 1.1, 3.95); fill(g, GRAN_LT, 0.62, 4.3, AB - 1.24, 0.5);
    moulding(g, -1, 7, 6.9, 7.3, GRAN_LT); fill(g, GRAN_LT, 0.68, 8.05, AB - 1.36, 0.25); fill(g, GRAN_LT, 0.68, 11, AB - 1.36, 0.42); moulding(g, -1, 7, 12.2, 12.7, GRAN_LT);
  },
  four(g, emit) { fill(g, emit ? '#000' : LIME, -1, 12, 8, 6); for (const x of [1.0, 2.15, 3.3]) { if (!emit) { fill(g, LIME_LT, x - 0.12, 13.15, 1.12, 0.16); fill(g, LINE, x - 0.05, 13.3, 0.98, 2.15); } sashes(g, emit, { x, y: 13.35, w: 0.88, h: 2.05, rows: 2, frame: SASH, f: x === 2.15 ? 0.7 : 0.25 }); } if (!emit) moulding(g, -1, 7, 15.85, 16.2, LIME_LT); },
  arc(g, emit) { if (emit) return; fill(g, LIME, -1, 15, 8, 17); arcHood(g, AB / 2, AA.w, AA.y0, AA.ys, 0.5, LIME_LT); for (const s of [-1, 1]) { const x = AB / 2 + s * 2.3; fill(g, LIME_LT, x - 0.5, 26.7, 1, 0.3); } moulding(g, -1, 7, 29.25, 29.7, LIME_LT); },
  upper(g, emit) { // twin arches two floors tall, three little openings between colonnettes, the bed of the cornice
    fill(g, emit ? '#000' : LIME, -1, 28, 8, 16);
    for (const c of [1.55, 3.6]) { if (!emit) { arcHood(g, c, 1.3, 30.4, 35.2, 0.22, LIME_LT); } g.save(); g.beginPath(); g.moveTo(c - 0.65, 30.4); g.lineTo(c - 0.65, 35.2); g.arc(c, 35.2, 0.65, Math.PI, 0, true); g.lineTo(c + 0.65, 30.4); g.closePath(); g.clip(); sashes(g, emit, { x: c - 0.65, y: 30.4, w: 1.3, h: 5.5, rows: 4, frame: SASH, f: c < 2 ? 0.55 : 0.3 }); fill(g, emit ? '#000' : LIME_DK, c - 0.7, 32.5, 1.4, 0.7); g.restore(); }
    if (!emit) { moulding(g, -1, 7, 36.6, 37.0, LIME_LT); fill(g, LIME_DK, 0.5, 37.7, AB - 1, 2.2); }
    for (const x of [0.75, 2.0, 3.25]) sashes(g, emit, { x, y: 37.8, w: 1.1, h: 2, rows: 2, frame: SASH, f: x === 2 ? 0.2 : 0.5 });
    if (!emit) for (const x of [0.55, 1.93, 3.18, 4.42]) { fill(g, LIME_LT, x, 37.7, 0.2, 2.2); }
  },
  inner(g, emit) { // inside a giant arch: three floors of paired windows between a colonnette, a round head
    const w = AA.w, c = w / 2;
    if (!emit) fill(g, LIME_DK, -1, 16, 6, 14); else fill(g, '#000', -1, 16, 6, 14);
    for (let k = 0; k < 3; k++) for (const s of [0, 1]) sashes(g, emit, { x: 0.22 + s * 1.76, y: 17.2 + k * 3.3, w: 1.5, h: 2.25, rows: 2, frame: SASH, f: [0.7, 0.25, 0.5, 0.65, 0.2, 0.55][k * 2 + s], blind: k === 1 ? 0.4 : 0 });
    if (!emit) for (let k = 0; k < 3; k++) { fill(g, LIME_LT, 0.1, 17.02 + k * 3.3, w - 0.2, 0.16); fill(g, SOFT, 0.1, 19.5 + k * 3.3, w - 0.2, 0.06); }
    g.save(); g.beginPath(); g.arc(c, 27.1, 1.62, 0, Math.PI); g.closePath(); g.clip(); sashes(g, emit, { x: 0.2, y: 27.1, w: w - 0.4, h: 1.7, cols: 3, rows: 1, frame: SASH, f: 0.6 }); g.restore(); if (!emit) fan(g, emit, c, 27.1, 1.62, 2, SASH);
    if (!emit) { fill(g, LIME_LT, c - 0.12, 17, 0.24, 9.7); fill(g, LIME_LT, 0, 26.7, w, 0.36); }
  },
  shop(g, emit) { sashes(g, emit, { w: 3.6, h: 3.4, cols: 3, rows: 1, frame: IRON, f: 0.8 }); fill(g, emit ? '#000' : IRON, 0, 2.6, 3.6, 0.12); },
  pair(g, emit) { sashes(g, emit, { w: 3.4, h: 2.7, cols: 2, rows: 2, frame: SASH, f: 0.6 }); fill(g, emit ? '#000' : GRAN_LT, 1.5, 0, 0.4, 2.7); },
  low(g, emit) { // a broad low arch's glass: doors in the middle, a fan over them
    sashes(g, emit, { w: 6.6, h: 6, cols: 1, rows: 1, frame: '#54402c', f: 1 }); const F = emit ? '#000' : '#54402c', br = emit ? '#000' : '#c39a52';
    for (let k = 1; k < 6; k++) fill(g, F, k * 1.1 - 0.08, 0, 0.16, 2.7); fill(g, F, 0, 2.6, 6.6, 0.28); for (let k = 1; k < 9; k++) { const a = (k / 9) * Math.PI; g.strokeStyle = F; g.lineWidth = 0.09; g.beginPath(); g.moveTo(3.3 + Math.cos(a) * 0.9, 2.8 + Math.sin(a) * 0.9); g.lineTo(3.3 + Math.cos(a) * 3.6, 2.8 + Math.sin(a) * 3.6); g.stroke(); } g.beginPath(); g.arc(3.3, 2.8, 0.9, 0, Math.PI); g.stroke();
    for (const x of [2.95, 3.45, 1.9, 4.5]) fill(g, br, x, 0.95, 0.07, 0.7); fill(g, F, 0, 0, 6.6, 0.3);
  },
  loggia(g, emit) { sashes(g, emit, { w: AB, h: 4.2, cols: 2, rows: 1, frame: SASH, bar: 0.14, f: 0.9, top: '#3a5670', foot: '#86a9c4' }); fill(g, emit ? '#000' : SASH, 0, 3.1, AB, 0.12); },
};
/** One limestone bay from x, p wide, from y0 up: the fourth floor, the giant arch, the twin arches. */
function limeBay(W, x, p) {
  const c = x + p / 2, uv = from(x, p, AB), e = { edges: false }, head = archPts(c, AA.w, AA.y0, AA.ys, 8);
  W.skin('four', uv, rectPts(c, p, AY.base, AY.four), [], null, 0);
  W.skin('arc', uv, rectPts(c, p, AY.four, AY.arc), [head], -0.75, 0, LIME, e);
  W.skin('inner', (t, y) => [t - c + AA.w / 2, y], head, [], null, -0.7);
  W.archivolt(c, AA.w, AA.ys, 0.34, 0, 0.2, LIME_LT, 8, true);
  W.sill(c - AA.w / 2 - 0.1, c + AA.w / 2 + 0.1, AA.y0 - 0.3, AA.y0, 0, 0.26, LIME_LT);
  W.skin('upper', uv, rectPts(c, p, AY.arc, AY.top), [], null, 0);
}
/** One granite bay: a ground window (from the street up: 'full', else only the pair over the arcade). */
function granBay(W, x, p, full) {
  const c = x + p / 2, uv = from(x, p, AB), y0 = full ? 0 : AY.g, holes = [rectPts(c, 3.4, 8.3, 11)];
  if (full) holes.push(rectPts(c, 3.6, 0.9, 4.3));
  W.skin('gran', uv, rectPts(c, p, y0, AY.base), holes, -0.7, 0, GRAN, { edges: false });
  W.skin('pair', (t, y) => [t - c + 1.7, y - 8.3], holes[0], [], null, -0.5); W.sill(c - 1.85, c + 1.85, 8.05, 8.3, 0, 0.25, GRAN_LT);
  if (full) W.skin('shop', (t, y) => [t - c + 1.8, y - 0.9], holes[1], [], null, -0.4);
}
function auditorium(B, b, ctx) {
  const SE = [142.1, 1102.3], NE = [140.7, 1050.8], SW = [32.6, 1105.5], NW = [31.2, 1057.1], inn = [90, 1078];
  const dress = new Dress({ name: 'auditorium-dress', W: 1024, H: 1024, regions: AUD_R, paint: AUD_P, glow: 0.5, bg: LIME });
  const fE = frameOn(SE, NE, inn), fS = frameOn(SW, SE, inn), fW = frameOn(NW, SW, inn), E = wall(B, fE, dress), S = wall(B, fS, dress), Wb = wall(B, fW, dress);
  // the covered walk on Ida B. Wells and the ground floor behind it (kept back of the fronts' cuts)
  const arc = b.arc, g = [[139.4, 1050.9], [139.8, 1098.02], [34, 1101.02], [32.7, 1057.1], [89.4, 1055.9], [89.2, 1047.5], [134.1, 1046.1], [134.3, 1051.1]];
  const arcade = arc ? buildArcade(B, { ...b, arc: { ...arc, g } }, GRAN, { style: 1, color: '#39414d' }, GRAN_DK) : null;
  const y0 = arc ? AY.g : 0;
  B.building({ outer: [[139.4, 1050.9], [140.1, 1101], [33.8, 1104.1], [32.7, 1057.1], [89.4, 1055.9], [89.2, 1047.5], [134.1, 1046.1], [134.3, 1051.1]], holes: [] }, y0, AY.cor, LIME, { style: 1, color: '#5b6472' }, '#8d877b');
  E.box(fE.len - 0.3, fE.len, 0, AY.cor, -1.6, -0.02, LIME); // (the front's end over the light court)
  // the limestone round the three streets
  for (const [W, L] of [[E, fE.len], [S, fS.len], [Wb, fW.len]]) { const k = Math.round(L / AB), p = L / k; for (let i = 0; i < k; i++) limeBay(W, i * p, p); W.cove('dent', 0, L, AY.top + 0.1, AY.top + 0.75, 0.05, 0.7, 4.12); }
  { const L = fS.len, k = Math.round(L / AB), p = L / k; for (let i = 0; i < k; i++) granBay(S, i * p, p, !arc); }
  { const L = fW.len, k = Math.round(L / AB), p = L / k; for (let i = 0; i < k; i++) granBay(Wb, i * p, p, i < k - 1 || !arc); if (arc) openEnd(Wb, L - p, p, true); }
  // --- Michigan: two bays, the entrance under its loggia, two bays ---
  const p = fE.len / 10, c0 = 2 * p, c1 = 8 * p, OUT = 1.45;
  for (const i of [0, 1, 8, 9]) { granBay(E, i * p, p, !(arc && i === 0)); if (arc && i === 0) openEnd(E, 0, p, false); }
  const big = (c1 - c0) / 3, uvG = (x) => (t, y) => [Math.min(0.3, Math.abs(t - x) * 0.05), y];
  for (let i = 0; i < 3; i++) {
    const c = c0 + (i + 0.5) * big, w = 6.6, hole = archPts(c, w, 0.001, 2.5, 14);
    E.skin('gran', uvG(c), rectPts(c, big, 0, 6.4), [hole], -0.7, OUT, GRAN, { edges: false });
    E.skin('low', (t, y) => [t - c + 3.3, y], hole, [], null, -0.5);
    E.archivolt(c, w, 2.5, 0.6, OUT, OUT + 0.24, GRAN_LT, 14);
    E.slab([[c - 0.3, 5.75], [c + 0.3, 5.75], [c + 0.4, 6.4], [c - 0.4, 6.4]], [], OUT, OUT + 0.4, GRAN_LT, { cast: false });
  }
  for (const s of [c0, c1]) E.box(s - (s === c0 ? 0 : 0.5), s + (s === c0 ? 0.5 : 0), 0, 6.4, -0.6, OUT, GRAN);
  for (let i = 0; i <= 3; i++) lantern(E, c0 + i * big + (i ? (i === 3 ? -0.55 : 0) : 0.55), 3.2, OUT);
  E.box(c0 - 0.15, c1 + 0.15, 6.4, 6.95, -0.6, OUT + 0.18, GRAN_LT); // the loggia: a parapet, columns, the windows behind
  E.box(c0, c1, 6.95, 7.7, OUT - 0.4, OUT, GRAN); E.box(c0, c1, 7.7, 7.9, OUT - 0.5, OUT + 0.1, GRAN_LT);
  for (let i = 0; i < 6; i++) { const x = c0 + i * p; E.skin('loggia', (t, y) => [((t - x) / p) * AB, y - 7], rectPts(x + p / 2, p, 7, 11.2), [], null, -0.4); }
  for (let i = 0; i <= 6; i++) { const t = c0 + i * p; if (i % 6) column(E, t, OUT - 0.55, 7.9, 11.2, 0.72, GRAN_LT, LIME_LT); else E.box(t - (i ? 0.9 : 0), t + (i ? 0 : 0.9), 6.95, 11.2, -0.6, OUT, GRAN); }
  E.box(c0, c1, 11.2, 12.1, -0.6, OUT, GRAN); E.box(c0 - 0.15, c1 + 0.15, 12.1, 12.5, -0.6, OUT + 0.25, GRAN_LT); E.dentils(c0 + 0.3, c1 - 0.3, 11.75, 12.1, OUT, OUT + 0.2, 0.9, GRAN_LT);
  // the courses and the cornice, right round the three streets
  const ring = [fE.at(0, 0), fE.at(fE.len, 0), fW.at(0, 0), fS.at(0, 0)], skip = [1];
  band(B, ring, 0.22, AY.base - 0.35, AY.base + 0.1, GRAN_LT, { skip }); band(B, ring, 0.26, AY.four - 0.3, AY.four, LIME_LT, { skip }); band(B, ring, 0.26, AY.arc - 0.4, AY.arc, LIME_LT, { skip }); band(B, ring, 0.22, AY.twin - 0.35, AY.twin, LIME_LT, { skip });
  band(B, ring, 0.02, AY.top, AY.cor, LIME, { skip }); band(B, ring, 0.95, AY.top + 0.75, AY.cor, LIME_LT, { skip });
  // the tower over the theatre's door on Ida B. Wells
  const t0 = 27, t1 = 48, T = [fS.at(t0, -0.5), fS.at(t1, -0.5), fS.at(t1, -14), fS.at(t0, -14)];
  B.building({ outer: T, holes: [] }, AY.cor - 0.5, 72, LIME, { style: 1, color: '#5b6472' }, '#8d877b'); band(B, T, 0.4, 60, 60.8, LIME_LT); band(B, T, 0.4, 66.5, 67.2, LIME_LT); band(B, T, 0.9, 71, 72.2, LIME_LT);
  ctx.dynamic?.push(dress.build());
  return { top: AY.cor, solid: arc ? 0 : 41, arcade, boxes: [{ ring: T, top: 72 }] };
}
/** The covered walk's end on the cross street: an open granite arch over the walk (it lies at the bay's south side). */
function openEnd(W, x, p, right) {
  const w = 3.2, c = right ? x + p - 2.45 : x + 2.45, uv = from(x, p, AB);
  W.skin('gran', (t, y) => [Math.min(0.3, uv(t, y)[0] * 0.05), y], rectPts(x + p / 2, p, 0, AY.g), [archPts(c, w, 0.001, 4.9, 12)], -0.9, 0, GRAN, { edges: false });
  W.archivolt(c, w, 4.9, 0.4, 0, 0.16, GRAN_LT, 12);
}

// --- the Fine Arts Building ---------------------------------------------------------------------------------------------------
const FL = '#d0c4a9', FL_LT = '#e2d8c0', PINK = '#b38e83', PINK_LT = '#c9a89c', PINK_DK = '#80625b', BROWN = '#6d5447', BROWN_LT = '#8b6d5c', BROWN_DK = '#4c3a32', GREEN = '#33604f', GREEN_LT = '#4f8470', COPPER = '#5d9a85';
const FB = 6.34, FY = { g: 6, two: 10.3, arc: 21.8, lime: 28.8, brown: 35.3, attic: 38.4, top: 41.4 };
const FA_R = {
  street: { x: 4, y: 4, w: 380, h: 360, mw: FB, y0: 0, mh: FY.g },
  arc: { x: 4, y: 372, w: 254, h: 460, mw: FB, y0: FY.two, mh: FY.arc - FY.two },
  end: { x: 266, y: 372, w: 254, h: 460, mw: FB, y0: FY.two, mh: FY.arc - FY.two },
  floor: { x: 392, y: 4, w: 254, h: 140, mw: FB, y0: 0, mh: 3.5 },
  brown: { x: 392, y: 152, w: 254, h: 130, mw: FB, y0: 0, mh: 3.25 },
  attic: { x: 392, y: 290, w: 254, h: 74, mw: FB, y0: FY.brown, mh: FY.attic - FY.brown - 0.4 },
  oriel: { x: 528, y: 372, w: 212, h: 460, mw: 5, y0: FY.two, mh: 11 },
  store: { x: 654, y: 4, w: 300, h: 260, mw: 5, y0: 0, mh: 4.4 },
  door: { x: 748, y: 372, w: 216, h: 270, mw: 4, y0: 0, mh: 5 },
  two: { x: 748, y: 650, w: 270, h: 170, mw: 5, y0: 0, mh: 3.1 },
  cor: { x: 4, y: 840, w: 508, h: 120, mw: FB, y0: FY.attic, mh: 1.5 },
  four: { x: 528, y: 840, w: 270, h: 140, mw: 5.2, y0: 0, mh: 2.6 },
};
const FA_P = {
  street(g, emit) { if (emit) return; fill(g, PINK, -1, -1, 9, 9); fill(g, PINK_DK, -1, -1, 9, 1.6); moulding(g, -1, 8, 5.0, 5.2, PINK_LT); fill(g, PINK_DK, -1, 5.24, 9, 0.42); for (let k = 0; k < 14; k++) carved(g, () => { g.beginPath(); g.ellipse((k + 0.5) * (FB / 14), 5.45, 0.17, 0.12, 0.5, 0, Math.PI * 2); }, 0.02, PINK_LT); moulding(g, -1, 8, 5.7, 6, PINK_LT); },
  arc(g, emit) { if (emit) return; const c = FB / 2; fill(g, FL, -1, 9, 9, 14); arcHood(g, c, 5.0, 17, 18.1, 0.5, FL_LT); for (let k = 0; k < 21; k++) { const a = ((k + 0.5) / 21) * Math.PI; carved(g, () => { g.beginPath(); g.arc(c + Math.cos(a) * 2.76, 18.1 + Math.sin(a) * 2.76, 0.11, 0, Math.PI * 2); }, 0.03, FL); } moulding(g, -1, 8, 21.4, 21.8, FL_LT); },
  end(g, emit) { // an end bay: two floors of windows, a small arch over them
    fill(g, emit ? '#000' : FL, -1, 9, 9, 14); const c = FB / 2;
    if (!emit) { fill(g, SOFT, c - 1.95, 10.8, 3.9, 6.9); for (const y of [10.72, 14.3]) fill(g, FL_LT, c - 2.1, y, 4.2, 0.24); arcHood(g, c, 3.6, 17.9, 18.3, 0.4, FL_LT); moulding(g, -1, 8, 21.4, 21.8, FL_LT); }
    for (const [y, f] of [[11, 0.7], [14.55, 0.35]]) sashes(g, emit, { x: c - 1.8, y, w: 3.6, h: 2.9, cols: 2, rows: 2, frame: GREEN, f, blind: f < 0.5 ? 0.5 : 0 });
    g.save(); g.beginPath(); g.arc(c, 18.3, 1.75, 0, Math.PI); g.closePath(); g.clip(); sashes(g, emit, { x: c - 1.8, y: 18.3, w: 3.6, h: 1.8, cols: 3, rows: 1, frame: GREEN, f: 0.5 }); g.restore(); if (!emit) fan(g, emit, c, 18.3, 1.75, 4, GREEN);
  },
  floor(g, emit) { if (emit) return; fill(g, FL, -1, -1, 9, 6); fill(g, FL_LT, 0.4, 0.28, FB - 0.8, 0.2); fill(g, SOFT, 0.5, 3.12, FB - 1, 0.06); fill(g, FL_LT, 0.45, 3.18, FB - 0.9, 0.22); },
  brown(g, emit) { fill(g, emit ? '#000' : BROWN, -1, -1, 9, 6); if (!emit) { fill(g, BROWN_LT, 0.5, 0.3, FB - 1, 0.18); fill(g, BROWN_DK, 0.55, 0.48, FB - 1.1, 2.36); } for (let k = 0; k < 4; k++) sashes(g, emit, { x: 0.68 + k * 1.28, y: 0.52, w: 1.12, h: 2.26, rows: 2, frame: '#41362f', f: [0.6, 0.2, 0.5, 0.35][k], blind: k % 3 ? 0 : 0.45 }); },
  attic(g, emit) { fill(g, emit ? '#000' : BROWN, -1, 34, 9, 6); if (!emit) { fill(g, BROWN_LT, -1, 35.3, 9, 0.35); eggs(g, 0, FB, 35.36, 35.58, 0.3); } for (let k = 0; k < 5; k++) sashes(g, emit, { x: 0.62 + k * 1.05, y: 36.1, w: 0.86, h: 1.5, rows: 1, frame: '#41362f', f: k % 2 ? 0.5 : 0.2 }); },
  oriel(g, emit) { // green metal and glass in a great arch
    fill(g, emit ? '#000' : GREEN, -1, 9, 7, 14);
    for (const y of [11.2, 14.7]) { sashes(g, emit, { x: 1.1, y, w: 2.8, h: 2.75, cols: 1, rows: 1, frame: GREEN_LT, f: 0.8, top: '#4a5d70', foot: '#9db4c2' }); for (const x of [0.12, 4.02]) sashes(g, emit, { x, y, w: 0.86, h: 2.75, rows: 2, frame: GREEN_LT, f: 0.55 }); }
    if (!emit) for (const y of [10.4, 13.98, 17.5]) { fill(g, GREEN_LT, 0, y, 5, 0.1); fill(g, GREEN_LT, 0, y + 0.52, 5, 0.1); for (let k = 0; k < 10; k++) { g.strokeStyle = GREEN_LT; g.lineWidth = 0.05; g.beginPath(); g.arc(0.25 + k * 0.5, y + 0.31, 0.14, 0, Math.PI * 2); g.stroke(); } }
    g.save(); g.beginPath(); g.arc(2.5, 18.2, 2.4, 0, Math.PI); g.closePath(); g.clip(); sashes(g, emit, { x: 0, y: 18.2, w: 5, h: 2.6, cols: 3, rows: 1, frame: GREEN_LT, f: 0.7, top: '#4a5d70', foot: '#9db4c2' }); g.restore();
    g.strokeStyle = emit ? '#000' : GREEN_LT; g.lineWidth = 0.16; g.beginPath(); g.arc(2.5, 18.2, 2.36, 0, Math.PI); g.stroke();
  },
  store(g, emit) { // a shopfront: green frames, a door in the middle, prints and music in the windows
    sashes(g, emit, { w: 5, h: 4.4, cols: 1, rows: 1, frame: GREEN, f: 0.95, top: '#4c4433', foot: '#8c7a55' }); const F = emit ? '#000' : GREEN;
    for (const [x, y, w, h, c] of [[0.35, 1.1, 0.5, 0.7, '#b5432e'], [1.0, 1.0, 0.6, 0.9, '#e6c15a'], [0.5, 2.0, 0.8, 0.55, '#3d6f94'], [3.55, 1.05, 0.7, 0.95, '#7a3a5c'], [4.3, 1.2, 0.4, 0.6, '#e2ddc8'], [3.8, 2.1, 0.7, 0.45, '#4f8f5c']]) fill(g, emit ? `#${new THREE.Color(c).multiplyScalar(0.7).getHexString()}` : c, x, y, w, h);
    for (const x of [1.8, 3.2]) fill(g, F, x - 0.09, 0, 0.18, 4.4); fill(g, F, 0, 3.1, 5, 0.2); fill(g, F, 0, 0, 1.75, 0.62); fill(g, F, 3.25, 0, 1.75, 0.62); fill(g, F, 1.8, 0, 1.4, 0.24); fill(g, emit ? '#000' : '#c39a52', 2.0, 0.95, 0.07, 0.7); if (!emit) { fill(g, GREEN_LT, 0, 3.24, 5, 0.05); fill(g, GREEN_LT, 0.1, 0.5, 1.6, 0.05); fill(g, GREEN_LT, 3.3, 0.5, 1.6, 0.05); }
  },
  door(g, emit) { sashes(g, emit, { w: 4, h: 5, cols: 4, rows: 1, frame: '#5a3a26', bar: 0.2, f: 1 }); const F = emit ? '#000' : '#5a3a26'; fill(g, F, 0, 2.5, 4, 0.3); fill(g, F, 0, 0, 4, 0.4); for (const x of [0.85, 1.75, 2.2, 3.1]) fill(g, emit ? '#000' : '#c39a52', x, 0.95, 0.06, 0.7); fan(g, emit, 2, 2.8, 2, 7, '#5a3a26'); },
  two(g, emit) { sashes(g, emit, { w: 5, h: 3.1, cols: 3, rows: 1, frame: GREEN, bar: 0.13, f: 0.7 }); fill(g, emit ? '#000' : GREEN, 0, 2.2, 5, 0.1); },
  cor(g, emit) { if (emit) return; fill(g, COPPER, -1, 38, 9, 4); for (let k = 0; k < 16; k++) { fill(g, '#3f7563', (k * FB) / 16, 38.4, 0.09, 1.5); fill(g, '#7fb8a4', (k * FB) / 16 + 0.09, 38.4, 0.04, 1.5); } moulding(g, -1, 8, 39.5, 39.7, '#7fb8a4'); },
  four(g, emit) { for (let k = 0; k < 4; k++) sashes(g, emit, { x: k * 1.3, y: 0, w: 1.3, h: 2.6, rows: 2, frame: '#4a433b', f: [0.3, 0.65, 0.2, 0.5][k], blind: k === 2 ? 0.5 : 0 }); },
};
function fineArts(B, b, ctx) {
  const F = frameOn([142.3, 1045.8], [141.2, 1014.1], [110, 1030]), dress = new Dress({ name: 'fine-arts-dress', W: 1024, H: 1024, regions: FA_R, paint: FA_P, glow: 0.5, bg: FL }), W = wall(B, F, dress), L = F.len, p = L / 5, e = { edges: false };
  const o = b.o.map(([x, z]) => [x > 140 ? x - 1.5 : x, z]);
  B.building({ outer: o, holes: b.h ?? [] }, 0, 40, BROWN_LT, { style: 1, color: '#59616f' }, '#6f6a62');
  for (const s of [0, L - 0.3]) { W.box(s, s + 0.3, 0, FY.lime, -1.55, -0.02, FL); W.box(s, s + 0.3, FY.lime, 40, -1.55, -0.02, BROWN); }
  for (let i = 0; i < 5; i++) {
    const x = i * p, c = x + p / 2, uv = from(x, p, FB), end = i === 0 || i === 4;
    // the street floor: arched doorways in the end bays, shopfronts between
    const low = end ? archPts(c, 4, 0.001, 2.8, 14) : rectPts(c, 5, 0.001, 4.4);
    W.skin('street', uv, rectPts(c, p, 0, FY.g), [low], -0.9, 0, PINK, e);
    W.skin(end ? 'door' : 'store', (t, y) => [t - c + (end ? 2 : 2.5), y], low, [], null, end ? -0.8 : -0.45);
    if (end) { W.archivolt(c, 4, 2.8, 0.42, 0, 0.26, PINK_LT, 14); for (const s of [-1, 1]) lantern(W, c + s * 2.72, 2.4, 0); }
    // the second floor: wide windows between short columns
    const mid = rectPts(c, 5, FY.g + 0.6, FY.g + 3.7);
    W.skin('street', (t) => [((t - x) / p) * FB, 3], rectPts(c, p, FY.g, FY.two), [mid], -0.8, 0, PINK, e);
    W.skin('two', (t, y) => [t - c + 2.5, y - FY.g - 0.6], mid, [], null, -0.55); W.box(c - 2.6, c + 2.6, FY.g + 0.35, FY.g + 0.6, 0, 0.28, PINK_LT, { cast: false });
    // the great arches with their oriels; plain windows at the ends
    if (end) W.skin('end', uv, rectPts(c, p, FY.two, FY.arc), [], null, 0);
    else {
      const hole = archPts(c, 5, FY.two + 0.02, 18.1, 14);
      W.skin('arc', uv, rectPts(c, p, FY.two, FY.arc), [hole], -1.1, 0, FL, e);
      W.skin('oriel', (t, y) => [t - c + 2.5, y], hole, [], null, -0.95);
      const f = (n, a, z) => W.skin('oriel', (t, y) => [t - c + 2.5, y], rectPts(c, z - a, FY.two + 0.1, 17.6), [], -0.95, n, GREEN_LT, { cast: false }); f(-0.35, c - 1.5, c + 1.5);
      W.box(c - 1.6, c + 1.6, 17.6, 17.95, -0.95, -0.2, GREEN_LT, { bottom: true });
      W.archivolt(c, 5, 18.1, 0.34, 0, 0.22, FL_LT, 14);
    }
    if (i) { const t = x; column(W, t, 0.12, FY.two + 0.06, 18, 0.95, PINK, FL_LT); column(W, t, 0.1, FY.g + 0.14, FY.two - 0.3, 0.8, PINK_LT, PINK); }
    // two limestone floors, two of brownstone, the attic
    for (const y of [FY.arc, FY.arc + 3.5]) { const h = rectPts(c, 5.2, y + 0.5, y + 3.1); W.skin('floor', (t, v) => [uv(t, v)[0], v - y], rectPts(c, p, y, y + 3.5), [h], -0.5, 0, FL, e); W.skin('four', (t, v) => [t - c + 2.6, v - y - 0.5], h, [], null, -0.42); for (const k of [-1, 0, 1]) W.box(c + k * 1.3 - 0.13, c + k * 1.3 + 0.13, y + 0.5, y + 3.1, -0.42, -0.06, FL_LT, { cast: false }); }
    for (const y of [FY.lime, FY.lime + 3.25]) W.skin('brown', (t, v) => [uv(t, v)[0], v - y], rectPts(c, p, y, y + 3.25), [], null, 0);
    W.skin('attic', uv, rectPts(c, p, FY.brown, FY.attic - 0.4), [], null, 0);
    W.skin('cor', (t, v) => [uv(t, v)[0], v], [[x - (i ? 0 : 1.5), 39.9], [x + p + (i < 4 ? 0 : 1.5), 39.9], [x + p + (i < 4 ? 0 : 1.5), FY.top], [x - (i ? 0 : 1.5), FY.top]].map(([t, v]) => [t, v - 1.5]), [], null, 1.62);
  }
  W.box(0, L, FY.g - 0.12, FY.g + 0.14, 0, 0.72, PINK_LT, { cast: false }); W.box(0, L, FY.two - 0.3, FY.two + 0.06, 0, 0.84, PINK_LT); W.box(0, L, FY.arc - 0.2, FY.arc + 0.12, 0, 0.3, FL_LT, { cast: false }); W.box(0, L, FY.lime - 0.2, FY.lime + 0.1, 0, 0.36, FL_LT, { cast: false }); W.box(0, L, FY.brown - 0.15, FY.brown + 0.3, 0, 0.5, BROWN_LT);
  // the flaring copper cornice: a cove out from the wall, its lip
  W.box(0, L, FY.attic - 0.45, FY.attic, -0.4, 0.3, COPPER); W.dentils(0.1, L - 0.1, FY.attic - 0.35, FY.attic, 0.3, 1.45, 1.05, '#3f7563');
  W.slab([[-1.5, FY.attic], [L + 1.5, FY.attic], [L + 1.5, 39.9], [-1.5, 39.9]], [], -1.2, 1.62, COPPER, { front: false }); W.box(-1.75, L + 1.75, 39.9, 40.35, -1.4, 1.95, '#7fb8a4');
  ctx.dynamic?.push(dress.build());
  return { top: 40.3, solid: 38 };
}

// --- the Blackstone -----------------------------------------------------------------------------------------------------------
const BRICK = '#94523f', TERRA = '#e9e3d4', TERRA_LT = '#f6f2e7', TERRA_DK = '#b8b09d', ROSE = '#b89388', ROSE_LT = '#ccaca1', VERDE = '#7fb59b', VERDE_DK = '#5b937a', DARKG = '#2d3136';
const BB = 4.1, WB = 6, BY = { pink: 3.7, arc: 14.2, frz: 16.4, five: 21, brick: 70, crown: 80.5, top: 88.4 }, NA = { w: 2.7, y0: 4.9, ys: 10.7 }, WA = { w: 4.7, y0: 4.9, ys: 9.9 };
const BL_R = {
  arc: { x: 4, y: 4, w: 205, h: 525, mw: BB, y0: BY.pink, mh: BY.arc - BY.pink },
  wide: { x: 217, y: 4, w: 300, h: 525, mw: WB, y0: BY.pink, mh: BY.arc - BY.pink },
  pink: { x: 525, y: 4, w: 246, h: 222, mw: BB, y0: 0, mh: BY.pink },
  frz: { x: 525, y: 234, w: 246, h: 132, mw: BB, y0: BY.arc, mh: BY.frz - BY.arc },
  five: { x: 525, y: 374, w: 205, h: 230, mw: BB, y0: BY.frz, mh: BY.five - BY.frz },
  brick: { x: 779, y: 4, w: 164, h: 140, mw: BB, y0: 0, mh: 3.5 },
  brick2: { x: 779, y: 152, w: 164, h: 140, mw: BB, y0: 0, mh: 3.5 },
  trio: { x: 779, y: 300, w: 240, h: 140, mw: WB, y0: 0, mh: 3.5 },
  crown: { x: 779, y: 448, w: 164, h: 140, mw: BB, y0: 0, mh: 3.5 },
  awin: { x: 4, y: 537, w: 162, h: 440, mw: NA.w, y0: NA.y0, mh: 7.3 },
  wwin: { x: 174, y: 537, w: 282, h: 440, mw: WA.w, y0: WA.y0, mh: 7.5 },
  shop: { x: 464, y: 612, w: 176, h: 200, mw: 2.6, y0: 0, mh: 3 },
  doors: { x: 648, y: 612, w: 300, h: 200, mw: 4.6, y0: 0, mh: 3 },
  trioW: { x: 600, y: 820, w: 240, h: 140, mw: WB, y0: 0, mh: 3.5 },
  plain: { x: 464, y: 820, w: 60, h: 60, mw: 2, y0: 0, mh: 2 }, red: { x: 532, y: 820, w: 60, h: 60, mw: 2, y0: 0, mh: 2 },
};
const brickBay = (f) => (g, emit) => { fill(g, emit ? '#000' : BRICK, -1, -1, 7, 6); const w = 1.75, x = (BB - w) / 2; if (!emit) { fill(g, 'rgba(40,14,10,0.4)', x - 0.2, 0.42, w + 0.5, 2.55); fill(g, TERRA, x - 0.22, 0.52, w + 0.44, 2.5); fill(g, TERRA_LT, x - 0.32, 0.4, w + 0.64, 0.2); fill(g, TERRA_LT, BB / 2 - 0.16, 2.9, 0.32, 0.3); } sashes(g, emit, { x, y: 0.7, w, h: 2.1, cols: 2, rows: 2, frame: DARKG, f, blind: f < 0.3 ? 0.5 : 0 }); };
const trio = (wall) => (g, emit) => { fill(g, emit ? '#000' : wall, -1, -1, 9, 6); for (const [x, w, f] of [[0.7, 0.8, 0.3], [2.0, 2.0, 0.7], [4.5, 0.8, 0.3]]) { if (!emit) { fill(g, TERRA, x - 0.18, 0.52, w + 0.36, 2.45); fill(g, TERRA_LT, x - 0.26, 0.42, w + 0.52, 0.18); } sashes(g, emit, { x, y: 0.7, w, h: 2.1, cols: w > 1 ? 2 : 1, rows: 2, frame: DARKG, f }); } };
const BL_P = {
  plain(g, emit) { if (!emit) fill(g, TERRA, -1, -1, 4, 4); }, red(g, emit) { if (!emit) fill(g, BRICK, -1, -1, 4, 4); },
  arc(g, emit) { if (emit) return; fill(g, TERRA, -1, 3, 7, 13); arcHood(g, BB / 2, NA.w, NA.y0, NA.ys, 0.36, TERRA_LT); fill(g, TERRA_LT, -1, 4.55, 7, 0.24); fill(g, '#6f5750', BB / 2 - NA.w / 2 - 0.1, 3.8, NA.w + 0.2, 0.92); for (const s of [0, BB]) { carved(g, () => { g.beginPath(); g.arc(s, 12.9, 0.34, 0, Math.PI * 2); }, 0.04, TERRA_LT); } moulding(g, -1, 6, 13.85, 14.2, TERRA_LT); },
  wide(g, emit) { if (emit) return; fill(g, TERRA, -1, 3, 9, 13); arcHood(g, WB / 2, WA.w, WA.y0, WA.ys, 0.5, TERRA_LT); fill(g, TERRA_LT, -1, 4.55, 9, 0.24); fill(g, '#6f5750', WB / 2 - WA.w / 2 - 0.1, 3.8, WA.w + 0.2, 0.92); moulding(g, -1, 8, 13.85, 14.2, TERRA_LT); },
  pink(g, emit) { if (emit) return; fill(g, ROSE, -1, -1, 7, 6); fill(g, '#94736a', -1, -1, 7, 1.55); moulding(g, -1, 6, 0.5, 0.62, ROSE_LT); moulding(g, -1, 6, 3.35, 3.7, ROSE_LT); fill(g, SOFT, BB / 2 - 1.42, 0, 2.84, 3.12); },
  frz(g, emit) { if (emit) return; fill(g, TERRA, -1, 13, 7, 5); fill(g, LINE, 0.62, 14.62, BB - 1.24, 1.2); fill(g, ROSE_LT, 0.68, 14.68, BB - 1.36, 1.08); garland(g, 0.95, BB - 0.95, 15.6, 0.4, 0.12, TERRA_LT); eggs(g, 0, BB, 16.05, 16.35, 0.29); },
  five(g, emit) { fill(g, emit ? '#000' : TERRA, -1, 15, 7, 8); const c = BB / 2; if (!emit) { for (const s of [-1, 1]) { fill(g, LINE, c + s * 1.62 - 0.36, 17.2, 0.72, 2.3); fill(g, BRICK, c + s * 1.62 - 0.3, 17.26, 0.6, 2.18); } fill(g, TERRA_LT, c - 1.16, 17, 2.32, 2.55); moulding(g, -1, 6, 16.5, 16.75, TERRA_LT); moulding(g, -1, 6, 20.7, 21, TERRA_LT); } sashes(g, emit, { x: c - 0.95, y: 17.2, w: 1.9, h: 2.25, cols: 2, rows: 2, frame: DARKG, f: 0.6 }); },
  brick: brickBay(0.65), brick2: brickBay(0.14),
  trio: trio(BRICK), trioW: trio(TERRA),
  crown(g, emit) { fill(g, emit ? '#000' : TERRA, -1, -1, 7, 6); if (!emit) { for (const s of [0.1, BB - 0.72]) fill(g, BRICK, s, 0.35, 0.62, 2.8); fill(g, TERRA_LT, 0.9, 0.35, BB - 1.8, 2.9); fill(g, TERRA_DK, 0.9, 0.3, BB - 1.8, 0.08); } sashes(g, emit, { x: BB / 2 - 0.85, y: 0.7, w: 1.7, h: 2.1, cols: 2, rows: 2, frame: DARKG, f: 0.5 }); },
  awin(g, emit) { sashes(g, emit, { y: NA.y0, w: NA.w, h: 7.3, cols: 2, rows: 1, frame: DARKG, bar: 0.12, f: 0.95 }); for (const y of [6.6, 8.6, 10.7]) fill(g, emit ? '#000' : DARKG, 0, y - 0.06, NA.w, 0.12); chandelier(g, emit, NA.w / 2, 9.4, 0.5); g.strokeStyle = emit ? '#000' : DARKG; g.lineWidth = 0.16; g.beginPath(); g.arc(NA.w / 2, NA.ys, NA.w / 2 - 0.07, 0, Math.PI); g.stroke(); },
  wwin(g, emit) { sashes(g, emit, { y: WA.y0, w: WA.w, h: 7.5, cols: 4, rows: 1, frame: DARKG, bar: 0.12, f: 0.95 }); for (const y of [6.6, 8.3, 9.9]) fill(g, emit ? '#000' : DARKG, 0, y - 0.06, WA.w, 0.12); chandelier(g, emit, WA.w / 2, 9.0, 0.9); g.strokeStyle = emit ? '#000' : DARKG; g.lineWidth = 0.18; g.beginPath(); g.arc(WA.w / 2, WA.ys, WA.w / 2 - 0.08, 0, Math.PI); g.stroke(); },
  shop(g, emit) { sashes(g, emit, { w: 2.6, h: 3, cols: 2, rows: 1, frame: DARKG, bar: 0.12, f: 0.8 }); fill(g, emit ? '#000' : DARKG, 0, 2.3, 2.6, 0.1); },
  doors(g, emit) { sashes(g, emit, { w: 4.6, h: 3, cols: 4, rows: 1, frame: '#8a6a34', bar: 0.14, f: 1 }); fill(g, emit ? '#000' : '#8a6a34', 0, 2.3, 4.6, 0.14); fill(g, emit ? '#000' : '#8a6a34', 0, 0, 4.6, 0.26); for (const x of [1.0, 2.1, 2.42, 3.5]) fill(g, emit ? '#000' : '#e0b866', x, 0.95, 0.06, 0.7); },
};
/** A chandelier: a stem and two tiers of lights, seen through the glass after dark (faint by day). */
function chandelier(g, emit, x, y, r) { g.fillStyle = emit ? '#fff6d8' : 'rgba(240,216,148,0.45)'; g.fillRect(x - 0.02, y, 0.04, 1.1); for (const [v, n, w] of [[0, 5, 1], [0.32, 3, 0.55]]) for (let k = 0; k < n; k++) { g.beginPath(); g.arc(x + ((k / (n - 1)) * 2 - 1) * r * w, y + v, 0.055, 0, Math.PI * 2); g.fill(); } }
/** The base and floors on one street: narrow bays' middles `N`, the wide one's `C`, wall length L. */
function hotelFront(W, L, N, C, sign) {
  const e = { edges: false }, wx0 = C - WB / 2, wx1 = C + WB / 2, cells = [...N.map((c) => [c - BB / 2, c + BB / 2, c, false]), [wx0, wx1, C, true]].sort((a, b) => a[0] - b[0]);
  const gaps = []; let at = 0; for (const [a, z] of cells) { if (a - at > 0.02) gaps.push([at, a]); at = z; } if (L - at > 0.02) gaps.push([at, L]);
  for (const [a, z] of gaps) { const c = (a + z) / 2, w = z - a, u = (t, y) => [(t - a) * 0.05, y]; W.skin('pink', u, rectPts(c, w, 0, BY.pink), [], null, 0); W.skin('plain', () => [1, 1], rectPts(c, w, BY.pink, BY.five), [], null, 0); W.skin('red', () => [1, 1], rectPts(c, w, BY.five, BY.brick), [], null, 0); W.skin('plain', () => [1, 1], rectPts(c, w, BY.brick, BY.crown), [], null, 0); }
  cells.forEach(([a, z, c, wide], i) => {
    const A = wide ? WA : NA, mw = wide ? WB : BB, uv = (t, y) => [t - a, y], hole = archPts(c, A.w, A.y0, A.ys, wide ? 16 : 12), dw = wide ? 4.6 : 2.6, door = rectPts(c, dw, 0.001, 3), sq = (y) => (t, v) => [((t - a) / mw) * BB, v - y];
    W.skin('pink', (t, y) => [((t - a) / mw) * BB, y], rectPts(c, mw, 0, BY.pink), [door], -0.7, 0, ROSE, e); W.skin(wide ? 'doors' : 'shop', (t, y) => [t - c + dw / 2, y], door, [], null, -0.5);
    W.skin(wide ? 'wide' : 'arc', uv, rectPts(c, mw, BY.pink, BY.arc), [hole], -0.8, 0, TERRA, e); W.skin(wide ? 'wwin' : 'awin', (t, y) => [t - c + A.w / 2, y], hole, [], null, -0.6);
    W.archivolt(c, A.w, A.ys, 0.28, 0, 0.2, TERRA_LT, wide ? 16 : 12);
    const top = A.ys + A.w / 2; W.slab([[c - 0.24, top - 0.05], [c + 0.24, top - 0.05], [c + 0.36, top + 1.1], [c - 0.36, top + 1.1]], [], 0, 0.44, TERRA_LT, { cast: false });
    if (wide) { // a cartouche over the wide arch: a shield, scrolls and leaves about it
      W.slab([[-0.62, 13.75], [-0.3, 13.95], [0, 13.8], [0.3, 13.95], [0.62, 13.75], [0.6, 13], [0.36, 12.5], [0, 12.2], [-0.36, 12.5], [-0.6, 13]].map(([x, y]) => [c + x, y]), [], 0, 0.62, TERRA_LT, { cast: false }); W.slab([[-0.36, 13.5], [0.36, 13.5], [0.34, 13], [0, 12.55], [-0.34, 13]].map(([x, y]) => [c + x, y]), [], 0.62, 0.72, TERRA_DK, { cast: false });
      for (const s of [-1, 1]) { for (const [d, y, r] of [[0.92, 13.5, 0.3], [0.86, 12.72, 0.24]]) W.geo(SCROLL, c + s * d, y, 0.28, TERRA_LT, { cast: false }, [r, r, 0.5]); W.slab([[0.9, 13.1], [1.5, 13.45], [2.3, 13.3], [1.7, 13.0], [1.1, 12.8]].map(([x, y]) => [c + s * x, y]), [], 0, 0.3, TERRA, { cast: false }); } }
    // the balustrade under the arch
    W.box(c - A.w / 2 - 0.2, c + A.w / 2 + 0.2, 4.72, 4.9, -0.1, 0.4, ROSE_LT, { cast: false }); const k = Math.round(A.w / 0.3); for (let j = 0; j < k; j++) { const x = c - A.w / 2 + ((j + 0.5) * A.w) / k; W.box(x - 0.065, x + 0.065, 3.9, 4.72, 0.14, 0.32, ROSE_LT, { cast: false }); }
    // the frieze and its paired brackets, the fifth floor and its pediments
    W.skin('frz', sq(0), rectPts(c, mw, BY.arc, BY.frz), [], null, 0); for (const s of [a + 0.28, z - 0.28]) W.box(s - 0.17, s + 0.17, 14.5, BY.frz, 0, 0.55, TERRA_LT, { cast: false });
    if (wide) { W.skin('trioW', (t, y) => [t - a, y - 16.8], rectPts(c, mw, 16.8, 20.3), [], null, 0); W.skin('plain', () => [1, 1], rectPts(c, mw, 16.4, 16.8), [], null, 0); W.skin('plain', () => [1, 1], rectPts(c, mw, 20.3, BY.five), [], null, 0); } else W.skin('five', uv, rectPts(c, mw, BY.frz, BY.five), [], null, 0);
    if (wide || (i + (sign > 0 ? 0 : 1)) % 2) { const w = wide ? 1.7 : 1.3; W.slab([[c - w, 19.75], [c + w, 19.75], [c + w, 19.95], [c, 20.75], [c - w, 19.95]], [], 0, 0.45, TERRA_LT, { cast: false }); }
    for (let r = 0; r < 14; r++) { const y = BY.five + r * 3.5; W.skin(wide ? 'trio' : (i * 7 + r * 5 + ((i * r) % 3)) % 5 < 2 ? 'brick' : 'brick2', (t, v) => [t - a, v - y], rectPts(c, mw, y, y + 3.5), [], null, 0); }
    for (let r = 0; r < 3; r++) { const y = BY.brick + r * 3.5; W.skin('crown', sq(y), rectPts(c, mw, y, y + 3.5), [], null, 0); }
    if (wide) { W.box(c - 1.7, c + 1.7, 24.4, 24.7, 0, 1.0, TERRA_LT); W.box(c - 1.7, c + 1.7, 25.4, 25.6, 0.75, 1.0, TERRA_LT, { cast: false }); for (let j = 0; j < 8; j++) W.box(c - 1.55 + j * 0.443 - 0.07, c - 1.55 + j * 0.443 + 0.07, 24.7, 25.4, 0.8, 0.95, TERRA, { cast: false }); }
  });
}
const SCROLL = new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2);
function blackstone(B, b, ctx) {
  const SE = [147.5, 1388], NE = [147, 1363.4], SW = [95, 1389.6], NW = [94.7, 1364.8], inn = [120, 1376];
  const dress = new Dress({ name: 'blackstone-dress', W: 1024, H: 1024, regions: BL_R, paint: BL_P, glow: 0.5, bg: TERRA }), fE = frameOn(SE, NE, inn), fS = frameOn(SW, SE, inn), E = wall(B, fE, dress), S = wall(B, fS, dress), LE = fE.len, LS = fS.len;
  B.building({ outer: [fE.at(1.2, -1.2), fE.at(LE, -1.2), NW, fS.at(0, -1.2)], holes: [] }, 0, BY.crown, BRICK, { style: 1, color: '#5b6472' }, '#7a746c');
  E.box(LE - 0.3, LE, 0, BY.crown, -1.25, -0.02, BRICK); S.box(0, 0.3, 0, BY.crown, -1.25, -0.02, BRICK);
  const cE = LE / 2, cS = LS / 2, k = BB; hotelFront(E, LE, [cE - 3 - k * 1.5, cE - 3 - k / 2, cE + 3 + k / 2, cE + 3 + k * 1.5], cE, 1);
  const n = Array.from({ length: 5 }, (_, i) => 3 + (i + 0.5) * 4.2); hotelFront(S, LS, [...n.map((d) => cS - d), ...n.map((d) => cS + d)], cS, -1);
  const ring = [fE.at(0, 0), fE.at(LE, 0), NW, fS.at(0, 0)], skip = [1, 2];
  band(B, ring, 0.3, 3.4, 3.72, ROSE_LT, { skip }); band(B, ring, 0.36, BY.arc - 0.25, BY.arc + 0.1, TERRA_LT, { skip }); band(B, ring, 0.62, BY.frz - 0.05, BY.frz + 0.35, TERRA_LT, { skip }); band(B, ring, 0.4, BY.five - 0.2, BY.five + 0.2, TERRA_LT, { skip }); band(B, ring, 0.5, BY.brick - 0.3, BY.brick + 0.3, TERRA_LT, { skip }); band(B, ring, 0.6, BY.crown - 0.3, BY.crown + 0.3, TERRA_LT);
  { // the green mansard, dormers along both streets
    const y0 = BY.crown + 0.3, y1 = BY.top, top = [fE.at(3.2, -3.2), fE.at(LE - 3.2, -3.2), [NW[0] + 3.2, NW[1] + 3.2], fS.at(3.2, -3.2)], P = (p, y) => [p[0], y, p[1]];
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4], a = top[i], z = top[(i + 1) % 4], m = [(p[0] + q[0]) / 2 - inn[0], (p[1] + q[1]) / 2 - inn[1]], l = Math.hypot(...m); B.face(P(p, y0), P(q, y0), P(z, y1), P(a, y1), [(m[0] / l) * 0.93, 0.37, (m[1] / l) * 0.93], VERDE, { cast: true }); });
    B.extrude({ outer: top, holes: [] }, y1 - 0.6, y1, VERDE_DK); B.extrude({ outer: [fE.at(7, -7), fE.at(LE - 7, -7), fS.at(9, -LE + 7), fS.at(9, -7)], holes: [] }, y1, y1 + 2.6, BRICK);
    for (const [W, L, m] of [[E, LE, 5], [S, LS, 9]]) for (let i = 0; i < m; i++) { const t = ((i + 0.5) * L) / m, big = i === (m - 1) / 2; W.box(t - (big ? 1.5 : 0.9), t + (big ? 1.5 : 0.9), y0, y0 + (big ? 5.4 : 3.2), -3, -0.3, TERRA_LT); W.box(t - (big ? 0.9 : 0.55), t + (big ? 0.9 : 0.55), y0 + 0.6, y0 + (big ? 4 : 2.5), -0.4, -0.12, '#46536a', { cast: false }); }
  }
  // the canopies over the doors, lanterns at the corners
  for (const [W, c, out] of [[E, cE, 1.5], [S, cS, 2.2]]) { W.box(c - 3, c + 3, 3.72, 4.1, -0.1, out, DARKG); W.box(c - 2.8, c + 2.8, 3.68, 3.72, 0.1, out - 0.15, '#f4e6c0', { cast: false, lit: LAMP }); W.box(c - 3.04, c + 3.04, 3.86, 3.94, out, out + 0.05, '#c39a52', { cast: false }); }
  for (const [W, ts] of [[E, [0.8, LE - 0.8]], [S, [LS - 0.8, cS - 3.6, cS + 3.6]]]) for (const t of ts) lantern(W, t, 6.6, 0);
  ctx.dynamic?.push(dress.build());
  return { top: BY.top, solid: 78 };
}

export const MICHIGAN_SOUTH = [
  [124873917, { id: 124873917, wall: LIME, fam: 'stone', H: AY.cor, noShops: true, build: auditorium }],
  [124873922, { id: 124873922, wall: BROWN_LT, fam: 'brick', H: 40.3, noShops: true, build: fineArts }],
  [147077312, { id: 147077312, wall: BRICK, fam: 'brick', H: 86, noShops: true, build: blackstone }],
];
