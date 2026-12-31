// chase-tower.js — Chase Tower (the First National Bank Building, C. F. Murphy Associates / Perkins & Will, 1969; OSM way
// 230613007), drawn by id (signature.js) after photos: 60 storeys whose long fronts, on Madison and on the sunken plaza
// (chase-plaza.js), sweep in as they rise. Eight granite piers a front carry the curve; between them, set back, a tall glass
// lobby, a floor of blank granite panels, ribbon windows, two more blank floors on the way up and louvres at the top. The
// ends on Dearborn and Clark: a flat granite shaft standing forward with two lines of slot windows, the floors showing
// between it and the curved corner piers. Flat canopies over the Madison doors. The curve is geometry, the floors are
// painted. No name on it.
import { Dress, fill } from './facade-kit.js';
import { front, hash, pack } from './loop-kit.js';

const ID = 230613007, GR = '#c6c0b6', LT = '#d6d1c8', DK = '#a39d94', BRZ = '#332c27', SLOT = '#26282d';
const SW = [-365.7, 489.1], SE = [-279, 488.1], NE = [-279.8, 428.4], NW = [-366.4, 429.6], INN = [-322.7, 458.8];
const TOP = 259, SWEEP = 13.6, CURVE = 220, F4 = 15.6; // (the fronts lean in by SWEEP over the first CURVE metres; four floors)
const PIERS = [-364.85, -353, -340.85, -328.55, -316.5, -304.65, -292, -279.85], PW = 0.8, DEEP = 2.6, SET = 1.3; // piers' x, half-width; how far back the lobby and the floors sit
const FLANK = 15.7, SHAFT = 10.3, OUT = 5, EDGE = 2.6; // the ends: half-widths of the flat wall and the shaft, how far it stands out, the corner pier's width
/** How far in from its foot a front stands at height y (0 or less). */
const lean = (y) => -SWEEP * (1 - (1 - Math.min(1, y / CURVE)) ** 2);
// what each stretch of the height shows: [region(s), its top]
const LEVELS = (() => {
  const L = [['lobby', 13.8], ['panel', 19.6]], up = (r, n, h) => { for (let k = 0; k < n; k++) L.push([r, L.at(-1)[1] + h]); };
  up('fl', 6, F4); up('mech', 1, 7); up('fl', 4, F4); up('mech', 1, 7); up('fl', 3, F4); L.push(['louvre', (L.at(-1)[1] + TOP) / 2], ['louvre', TOP]);
  return L.map(([r, y1], k) => [r, k ? L[k - 1][1] : 0, y1]);
})();
const W = 10.6;
const REGION = pack(1024, 1536, { flA: [W, F4, 30], flB: [W, F4, 30], flC: [W, F4, 30], lobby: [W, 13.8, 30], doors: [W, 13.8, 30], panel: [W, 5.8, 30], mech: [W, 7, 30], louvre: [W, 11.3, 30], core: [2 * SHAFT, F4, 15], foot: [2 * SHAFT, F4, 15] });
/** Four floors: a ribbon of seven dark panes a floor between granite spandrels; after dark, offices lit in runs. */
const floors = (s) => (g, emit) => {
  fill(g, emit ? '#000' : GR, -1, -1, W + 2, F4 + 2);
  for (let j = 0; j < 4; j++) {
    const y = j * 3.9 + 1.3, h = 2.2;
    if (!emit) { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#5f6f84'); q.addColorStop(1, '#2c333f'); fill(g, q, -1, y, W + 2, h); fill(g, 'rgba(10,12,20,0.5)', -1, y + h - 0.35, W + 2, 0.35); fill(g, LT, -1, y - 0.2, W + 2, 0.2); fill(g, DK, -1, y + h, W + 2, 0.14); }
    for (let k = 0; k < 7; k++) { const x = (k * W) / 7, on = hash(Math.floor((k + s) / 2), j, s) < 0.52; if (emit) fill(g, on ? (hash(k, j, s) < 0.3 ? '#b98a4c' : '#f3c67c') : '#1a1712', x + 0.08, y + 0.05, W / 7 - 0.16, h - 0.25); else if (hash(k, j, s + 5) < 0.3) fill(g, 'rgba(190,205,220,0.22)', x, y, W / 7, h); }
    for (let k = 0; k <= 7; k++) fill(g, emit ? '#000' : BRZ, (k * W) / 7 - 0.06, y, 0.12, h);
  }
};
/** The lobby's glass wall, 13 m of it in a bronze grid under a granite lintel, its ceiling lights showing; doors at its foot if asked. */
const lobby = (door) => (g, emit) => {
  const q = g.createLinearGradient(0, 0, 0, 13); for (const [k, c] of emit ? [[0, '#e8b468'], [0.4, '#d79f58'], [1, '#8a6232']] : [[0, '#4a4540'], [0.45, '#5b5a5c'], [1, '#6e7f95']]) q.addColorStop(k, c);
  fill(g, q, -1, 0, W + 2, 13); for (const y of [5.7, 9.4, 12.1]) for (let k = 0; k < 3; k++) fill(g, emit ? '#ffe9b8' : 'rgba(240,205,140,0.55)', 0.9 + k * 3.4 + (y > 9 ? 0.5 : 0), y, 2.1, 0.22); // (rows of ceiling lights)
  if (!emit) { g.fillStyle = 'rgba(205,220,235,0.16)'; g.beginPath(); g.moveTo(1, 4.8); g.lineTo(4.6, 13); g.lineTo(7.6, 13); g.lineTo(4, 4.8); g.closePath(); g.fill(); }
  const B = emit ? '#000' : BRZ; for (let k = 0; k <= 6; k++) { const w = k % 2 ? 0.1 : 0.2; fill(g, B, (k * W) / 6 - w / 2, 0, w, 13); } for (const [y, h] of [[0, 0.3], [4.5, 0.5], [7.3, 0.14], [10.2, 0.14], [12.9, 0.2]]) fill(g, B, -1, y, W + 2, h);
  if (door) { fill(g, B, W / 6, 0, (W * 4) / 6, 3.1); for (let k = 0; k < 4; k++) { const x = W / 6 + 0.16 + (k * W * 4) / 24; fill(g, emit ? '#f0c078' : '#7b7466', x, 0.25, W / 6 - 0.32, 2.6); fill(g, emit ? '#000' : '#c9b07a', x + (k % 2 ? 0.12 : W / 6 - 0.52), 0.9, 0.08, 0.9); } }
  fill(g, emit ? '#000' : GR, -1, 13, W + 2, 2); if (!emit) fill(g, DK, -1, 13, W + 2, 0.12);
};
/** Blank granite, jointed, a dark slot down each side of it. */
const blank = (h) => (g, emit) => { if (emit) return; fill(g, GR, -1, -1, W + 2, h + 2); fill(g, SLOT, -1, 0.75, W + 2, h - 1.5); fill(g, LT, 1.3, 0.75, W - 2.6, h - 1.5); fill(g, 'rgba(20,18,26,0.3)', 1.3, h - 1.15, W - 2.6, 0.4); for (let k = 1; k < 5; k++) fill(g, DK, 1.3 + (k * (W - 2.6)) / 5, 0.75, 0.07, h - 1.5); fill(g, DK, 1.3, h / 2, W - 2.6, 0.07); };
/** The end shafts: plain granite in big slabs, two lines of slot windows. */
const shaft = (foot) => (g, emit) => {
  if (!emit) { fill(g, LT, -1, -1, 24, 18); for (const y of [0, 3.9, 7.8, 11.7]) fill(g, 'rgba(90,82,84,0.22)', -1, y, 24, 0.09); for (const x of [2.1, 10.3, 18.5]) fill(g, 'rgba(90,82,84,0.22)', x, -1, 0.1, 18); }
  for (const x of [5.6, 13.8]) { if (foot) { fill(g, emit ? '#3a2c18' : SLOT, x, 0, 1.2, F4); continue; } for (let j = 0; j < 4; j++) { const lit = hash(x, j, 3) < 0.5; fill(g, emit ? (lit ? '#d9a860' : '#15120e') : '#4b586a', x, j * 3.9 + 1.1, 1.2, 2.3); } }
};
const PAINT = {
  flA: floors(1), flB: floors(2), flC: floors(5), lobby: lobby(false), doors: lobby(true), panel: blank(5.8), mech: blank(7),
  louvre(g, emit) { if (emit) return; fill(g, SLOT, -1, -1, W + 2, 14); for (let k = 0; k < 12; k++) { fill(g, GR, -1, k * 0.94, W + 2, 0.42); fill(g, LT, -1, k * 0.94 + 0.34, W + 2, 0.1); } },
  core: shaft(false), foot: shaft(true),
};

function tower(B, b, ctx) {
  const dress = new Dress({ name: 'chase-dress', W: 1024, H: 1536, regions: REGION, paint: PAINT, glow: 0.5, bg: GR });
  const S = front(B, dress, SW, SE, INN), N = front(B, dress, NE, NW, INN);
  const V = (F, t, y, n) => { const p = F.at(t, n); return [p[0], y, p[1]]; };
  /** A painted quad (corners [t, y, n], anticlockwise from the front or not: it's turned to face m). */
  const paint = (F, C, region, U, up = 0) => {
    const m = [F.nx, up, F.nz], P = C.map((c) => V(F, ...c));
    for (const T of [[0, 1, 2], [0, 2, 3]]) {
      const [a, c, d] = T.map((k) => P[k]), u = c.map((v, i) => v - a[i]), v = d.map((w, i) => w - a[i]);
      const f = (u[1] * v[2] - u[2] * v[1]) * m[0] + (u[2] * v[0] - u[0] * v[2]) * m[1] + (u[0] * v[1] - u[1] * v[0]) * m[2], Q = f < 0 ? [T[0], T[2], T[1]] : T;
      dress.tri(Q.map((k) => P[k]), m, region, Q.map((k) => U[k]));
    }
  };
  const pick = (r, i, k) => (r === 'fl' ? 'fl' + 'ABC'[Math.floor(hash(i, k, 7) * 3)] : r);

  // --- the two long fronts ---
  for (const [w, north] of [[S, 0], [N, 1]]) {
    const F = w.F, ts = PIERS.map((x) => (north ? NE[0] - x : x - SW[0])).sort((a, c) => a - c);
    LEVELS.forEach(([r, y0, y1], k) => {
      const n0 = lean(y0), n1 = lean(y1), d = r === 'lobby' ? DEEP : SET, up = (n0 - n1) / (y1 - y0), R = (name) => REGION[name];
      for (let i = 0; i < 7; i++) {
        const a = ts[i] + PW, z = ts[i + 1] - PW, name = r === 'lobby' && north && i > 1 && i < 5 ? 'doors' : pick(r, i + north * 9, k);
        paint(F, [[a, y0, n0 - d], [z, y0, n0 - d], [z, y1, n1 - d], [a, y1, n1 - d]], name, [[0, 0], [W, 0], [W, R(name).mh], [0, R(name).mh]], up);
        if (r === 'lobby') B.face(V(F, a, y1, n1 - DEEP), V(F, z, y1, n1 - DEEP), V(F, z, y1, n1 - SET), V(F, a, y1, n1 - SET), [0, -1, 0], DK);
      }
      ts.forEach((t, i) => { // the piers: their faces and both cheeks
        B.face(V(F, t - PW, y0, n0), V(F, t + PW, y0, n0), V(F, t + PW, y1, n1), V(F, t - PW, y1, n1), [F.nx, up, F.nz], LT, { size: 60 });
        for (const s of [-1, 1]) if (!(i === 0 && s < 0) && !(i === 7 && s > 0)) B.face(V(F, t + s * PW, y0, n0), V(F, t + s * PW, y0, n0 - d - 0.1), V(F, t + s * PW, y1, n1 - d - 0.1), V(F, t + s * PW, y1, n1), [F.tx * s, 0, F.tz * s], GR, { size: 60 });
      });
    });
    if (north) for (let i = 2; i < 5; i++) { // the canopies over the Madison doors
      const a = ts[i] + PW - 0.5, z = ts[i + 1] - PW + 0.5, Q = [F.at(a, 0.1), F.at(z, 0.1), F.at(z, 2), F.at(a, 2)], xs = Q.map((q) => q[0]), zs = Q.map((q) => q[1]);
      w.box(ts[i] + PW, ts[i + 1] - PW, 4.55, 5, -DEEP - 0.6, 0.12, BRZ, { bottom: true }); w.box(a, z, 4.55, 5, 0.1, 2, BRZ, { bottom: true });
      ctx.overheads?.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: 4.55, maxY: 5, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    } else for (const i of [1, 5]) w.box(ts[i] + PW - 0.1, ts[i + 1] - PW + 0.1, -0.4, 0.17, -4, -0.06, GR, { cast: false }); // (over the edges of the plaza's pit, which run in under these bays)
  }

  // --- the ends: the shaft, the flat wall either side of it, the floors and the curved corner pier ---
  for (const w of [front(B, dress, SE, NE, INN), front(B, dress, NW, SW, INN)]) {
    const F = w.F, c = w.len / 2;
    w.box(c - FLANK, c + FLANK, 0, TOP - 5, -2.6, 0, GR); w.box(c - SHAFT, c + SHAFT, 0, TOP + 1.5, -0.5, OUT, LT);
    LEVELS.forEach(([r, y0, y1], k) => {
      const h0 = c + lean(y0), h1 = c + lean(y1), i0 = Math.max(FLANK, h0 - EDGE), i1 = Math.max(FLANK, h1 - EDGE), d = r === 'lobby' ? 1.8 : 0.9;
      w.panel(r === 'lobby' ? 'foot' : 'core', c - SHAFT, c + SHAFT, y0, y1, OUT + 0.08);
      for (const s of [-1, 1]) {
        const T = (h) => c + s * h, name = pick(r, s + 20, k), mh = REGION[name].mh, u = (h) => ((h - FLANK) * W) / 12.4;
        B.face(V(F, T(i0), y0, 0), V(F, T(h0), y0, 0), V(F, T(h1), y1, 0), V(F, T(i1), y1, 0), [F.nx, 0, F.nz], LT, { size: 60 });
        if (i0 <= FLANK && i1 <= FLANK) continue;
        paint(F, [[T(FLANK), y0, -d], [T(i0), y0, -d], [T(i1), y1, -d], [T(FLANK), y1, -d]], name, [[0, 0], [u(i0), 0], [u(i1), mh], [0, mh]]);
        B.face(V(F, T(i0), y0, 0), V(F, T(i0), y0, -d - 0.1), V(F, T(i1), y1, -d - 0.1), V(F, T(i1), y1, 0), [-F.tx * s, 0, -F.tz * s], GR, { size: 60 });
        if (r === 'lobby') B.face(V(F, T(FLANK), y1, -1.8), V(F, T(i1), y1, -1.8), V(F, T(i1), y1, -0.9), V(F, T(FLANK), y1, -0.9), [0, -1, 0], DK);
      }
    });
  }
  // the roof, and a plain body inside it all (no light through the joints)
  const slice = (y, d) => { const n = lean(y) - d; return { outer: [S.F.at(d, n), S.F.at(S.len - d, n), N.F.at(d, n), N.F.at(N.len - d, n)], holes: [] }; };
  B.extrude(slice(TOP, 0.02), TOP - 0.5, TOP, DK, GR);
  for (const [y0, y1] of [[0, 40], [40, 90], [90, 150], [150, TOP - 0.6]]) { B.extrude(slice(y1, 3.1), y0, y1, DK, DK); B.solids?.push({ o: slice(y1, 3.1).outer, y1 }); }
  ctx.dynamic?.push(dress.build());
  return { top: TOP, solid: 12 };
}
// its rough shape for the far stand-in: the bake's parts put a pyramid on it
const tier = (m, H) => { const n = -lean((m + H) / 2); return { m, H, o: [[SW[0], SW[1] - n], [SE[0], SE[1] - n], [NE[0], NE[1] + n], [NW[0], NW[1] + n]] }; };
const PARTS = [tier(0, 50), tier(50, 110), tier(110, TOP), { H: TOP, o: [[-274.7, 447.2], [-371.7, 448.6], [-371, 469.3], [-274.2, 468]] }];
export const CHASE = [[ID, { id: ID, wall: GR, fam: 'stone', H: TOP, parts: PARTS, noShops: true, build: tower }]];
