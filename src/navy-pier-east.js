// navy-pier-east.js — the east end of Navy Pier rebuilt from reference photos: Festival Hall under its three copper
// barrel vaults, the lake-side hotel, West Terminal, Lakeview Terrace (its roof garden under white tent peaks and its
// twin brick towers), the domed Grand Ballroom, and the little lake pavilions under wavy steel canopies.
// Walls are smooth; openings, glazing and lettering are painted on Dress skins (facade-kit.js). No brand names.
import * as THREE from 'three';
import {
  C, S, atlas, fill, label, glassGrad, glow, archWindow, sash, south, north, west, east, wallOn,
  rectRing, parapetRect, barrelVaultX, domeEllipse, cupola, Dress, rectPts, wall, GEO, place,
} from './navy-pier-kit.js';

const LINE = 'rgba(74,60,40,0.55)';
const HASH = (i) => { const u = Math.sin((i + 1) * 12.9898) * 43758.5453; return u - Math.floor(u); };
const mkDress = (name, W, H, defs, paint, bg = C.cream) => new Dress({ name, W, H, regions: atlas(W, H, defs), paint, glow: 0.5, bg });

/** Bounds of a ring. */
function bboxOf(o) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
}
/** A painted stone string course: light band, highlight over, shadow under. */
function course(g, x0, x1, y0, y1, c = C.light) {
  fill(g, LINE, x0, y0 - 0.07, x1 - x0, 0.07);
  fill(g, c, x0, y0, x1 - x0, y1 - y0);
  fill(g, 'rgba(255,250,238,0.55)', x0, y1 - 0.06, x1 - x0, 0.06);
}
/** Paint for a cut-stone plaque with centred lettering (region mw × mh, y0 = 0). */
const plaque = (text, mw, mh, { col = '#4f3f2a', bg = '#e9dfc8' } = {}) => (g, emit) => {
  if (emit) return;
  fill(g, bg, 0, 0, mw, mh);
  g.strokeStyle = 'rgba(90,72,44,0.55)'; g.lineWidth = 0.07; g.strokeRect(0.14, 0.14, mw - 0.28, mh - 0.28);
  fill(g, 'rgba(70,55,35,0.3)', 0, mh - 0.13, mw, 0.13);
  label(g, text, mw / 2, mh / 2, mh * 0.46, col, { spacing: 0.1 });
};
/** Skin a whole wall rectangle from (t0, y0) to (t0 + len, y1); region measures mw across and y0 = 0. */
function skinWall(W, region, t0, len, y0, y1, mw, color, { n0 = -0.25, n1 = 0.07 } = {}) {
  const k = mw / len;
  W.skin(region, (t, y) => [(t - t0) * k, y], rectPts(t0 + len / 2, len, y0, y1), [], n0, n1, color);
}
/** Place a label region on a wall: centred at t, from y to y + mh (the region's y0 is 0). */
function plaqueOn(W, region, t, y, mw, mh, color = C.cream, n1 = 0.25) {
  W.skin(region, (x, v) => [x - t + mw / 2, v - y], rectPts(t, mw, y, y + mh), [], 0.02, n1, color);
}

// --- Festival Hall -----------------------------------------------------------------------------------------------------
const FH = { ID: 752904676, x0: 1742, x1: 2112, z0: -710, z1: -629.5, E: 11.0, W: 370, D: 80.5, cutX: 2088.3, cutBX: 2100.5, cutZ: -639.8 }; // (south-east corner cut back to the loop road bend)

/** Long stone wall: a rhythm of pilasters and tall round-headed windows, frieze and dentilled cornice. */
function paintHall(g, emit, L) {
  const BAY = 9.25, n = Math.max(1, Math.round(L / BAY)), x0 = (L - n * BAY) / 2;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, FH.E);
    fill(g, C.base, -1, 0, L + 2, 2.2); fill(g, 'rgba(255,248,232,0.5)', -1, 2.1, L + 2, 0.12);
    fill(g, C.light, -1, 8.6, L + 2, 1.55); fill(g, LINE, -1, 8.53, L + 2, 0.08);
    fill(g, C.light, -1, 10.15, L + 2, 0.75); fill(g, LINE, -1, 10.09, L + 2, 0.08);
    fill(g, 'rgba(255,250,238,0.5)', -1, 10.84, L + 2, 0.05);
    for (let x = 0.4; x < L; x += 1.85) fill(g, C.stone, x, 10.24, 0.85, 0.34); // dentils
    fill(g, C.shade, -1, 10.9, L + 2, 0.1);
  }
  for (let i = 0; i < n; i++) {
    const c = x0 + i * BAY, cx = c + BAY / 2, r = HASH(i + L + 2);
    if (!emit) {
      fill(g, C.light, c - 0.5, 2.2, 1.0, 6.4);
      fill(g, C.light, c - 0.66, 8.1, 1.32, 0.5);
      fill(g, C.stone, c - 0.66, 2.2, 1.32, 0.7);
      fill(g, 'rgba(70,55,35,0.32)', c + 0.38, 2.2, 0.12, 6.4);
    }
    archWindow(g, emit, cx, 3.4, 2.7, 6.1, { frame: '#e6dcc5', f: 0.2 + 0.5 * r, lit: r > 0.3, bar: 0.09 });
  }
}

function festivalHall(B, b, ctx) {
  const { x0, x1, z0, z1, E, W, D, cutX, cutBX, cutZ } = FH;
  const ring = [[x0, z0], [x1, z0], [x1, cutZ], [cutBX, cutZ], [cutX, z1], [x0, z1]]; // the south-east corner is cut back
  const cutS = x1 - cutBX, cutD = Math.hypot(cutBX - cutX, cutZ - z1), Dw = z1 - z0, De = cutZ - z0;
  const dress = mkDress('festival-hall-dress', 4096, 1024, [
    ['north', W, E, 0, 8], ['west', D, E, 0, 8], ['east', D, E, 0, 8], ['south', cutX - x0, E, 0, 8], ['label', 20, 1.5, 0, 30], ['cutS', cutS, E, 0, 8], ['cutD', cutD, E, 0, 8],
  ], {
    north: (g, e) => paintHall(g, e, W), west: (g, e) => paintHall(g, e, D), east: (g, e) => paintHall(g, e, D), south: (g, e) => paintHall(g, e, cutX - x0),
    cutS: (g, e) => paintHall(g, e, cutS), cutD: (g, e) => paintHall(g, e, cutD),
    label: plaque('FESTIVAL HALL', 20, 1.5),
  }, C.cream);
  // the hall block (roof colour on top, cream walls behind the painted fronts)
  B.extrude({ outer: ring, holes: [] }, S, E, C.roof, C.cream);
  // painted walls: the E Grand front, the west end, the shortened east end and the two faces of the cut corner
  const Fn = north(x0, x1, z0, z0 + 8), Wn = wall(B, Fn, dress);
  skinWall(Wn, 'north', 0, W, S, E, W, C.cream, { n1: 0.08 });
  plaqueOn(Wn, 'label', W / 2, 8.65, 20, 1.5);
  const Fw = west(x0, z0, z1, x0 + 8), Ww = wall(B, Fw, dress);
  skinWall(Ww, 'west', 0, Dw, S, E, Dw, C.cream, { n1: 0.08 });
  const Fe = east(x1, z0, cutZ, x1 - 8), We = wall(B, Fe, dress);
  skinWall(We, 'east', 0, De, S, E, De, C.cream, { n1: 0.08 });
  const Fcs = south(cutBX, x1, cutZ, cutZ - 8), Wcs = wall(B, Fcs, dress);
  skinWall(Wcs, 'cutS', 0, cutS, S, E, cutS, C.cream, { n1: 0.08 });
  const A = [cutX, z1], Bp = [cutBX, cutZ], Fcd = wallOn(A, Bp, [cutX - 8, cutZ - 8]), Wcd = wall(B, Fcd, dress); // (inside hint: the hall is west of the cut)
  skinWall(Wcd, 'cutD', 0, cutD, S, E, cutD, C.cream, { n1: 0.08 });
  const Fs = south(x0, cutX, z1, z1 - 8), Ws = wall(B, Fs, dress);
  skinWall(Ws, 'south', 0, cutX - x0, S, E, cutX - x0, C.cream, { n1: 0.08 });
  // eaves cornice along the front, both ends, the south wall and the cut corner
  B.box(x0 - 0.12, 10.55, z0 - 0.32, x1 + 0.12, 11.0, z0 + 0.12, C.light, { cast: false });
  B.box(x0 - 0.32, 10.55, z0 - 0.3, x0 + 0.12, 11.0, z1 + 0.3, C.light, { cast: false });
  B.box(x1 - 0.12, 10.55, z0 - 0.3, x1 + 0.32, 11.0, cutZ + 0.1, C.light, { cast: false });
  B.box(cutBX - 0.28, 10.55, cutZ - 0.12, x1 + 0.28, 11.0, cutZ + 0.32, C.light, { cast: false });
  B.box(x0 + 0.12, 10.55, z1 - 0.12, cutX - 0.14, 11.0, z1 + 0.28, C.light, { cast: false });
  B.beam(A[0], 10.75, A[1], Bp[0], 10.75, Bp[1], 0.3, C.light, { cast: false });
  // raised clerestory over the centre bay, and the three copper barrel vaults with skylight strips (the south vault
  // stops short of the cut corner)
  B.box(x0, E, -681, x1, 12.4, -657, C.cream);
  B.box(x0 - 0.06, 12.05, -681.35, x1 + 0.06, 12.42, -656.65, C.light, { cast: false });
  barrelVaultX(B, x0, x1, -696, 12, E, 3.4, C.copper, { n: 10, ribs: 18, ribW: 0.32, ribCol: C.copperD, skylight: 4.2, skylit: '#ffe2ad' });
  barrelVaultX(B, x0, x1, -669, 12, 12.3, 4.1, C.copper, { n: 10, ribs: 18, ribW: 0.34, ribCol: C.copperD, skylight: 4.6, skylit: '#ffe2ad' });
  barrelVaultX(B, x0, 2084, -642, 12, E, 3.4, C.copper, { n: 10, ribs: 18, ribW: 0.32, ribCol: C.copperD, skylight: 4.2, skylit: '#ffe2ad' });
  ctx.dynamic?.push(dress.build());
  ctx.world?.addPolygon?.(ring, 'tall'); // the collider follows the block as built, clear of the road bend
  return { top: 16.7, solid: 11 };
}

// --- Hotel (three lake-side blocks, one OSM relation id; the builder runs once for each block) ------------------------------
const HOT = { ID: 17503969, W: 70, H: 23.6, top: 24.0 };

/** The lake front of a block: brick base of two storeys, four stone floors, bracketed cornice and parapet. */
function paintHotel(g, emit, L) {
  const n = Math.max(1, Math.round(L / 3.6)), bw = L / n, H = HOT.H, SPL = 8.5;
  if (!emit) {
    fill(g, '#9b624f', -1, 0, L + 2, SPL);
    for (let i = 0; i < 26; i++) fill(g, 'rgba(255,228,202,0.05)', HASH(i + 3) * (L - 3), HASH(i + 17) * (SPL - 1.4), 1.2 + HASH(i + 9) * 2.4, 0.55);
    fill(g, C.cream, -1, SPL, L + 2, H - SPL);
    for (const x of [0, L - 1.35]) { // brick quoins at the corners
      fill(g, C.brickL, x, SPL, 1.35, 12.4);
      for (let y = SPL + 0.55; y < 20.7; y += 1.7) fill(g, 'rgba(255,242,224,0.4)', x, y, 1.35, 0.14);
    }
    fill(g, C.light, -1, SPL - 0.15, L + 2, 0.5); fill(g, LINE, -1, SPL - 0.23, L + 2, 0.08);
    fill(g, C.light, -1, 15.2, L + 2, 0.3); fill(g, LINE, -1, 15.14, L + 2, 0.06);
    fill(g, C.light, -1, 21.3, L + 2, 1.25); fill(g, LINE, -1, 21.23, L + 2, 0.09);
    fill(g, 'rgba(255,250,238,0.6)', -1, 22.5, L + 2, 0.08);
    for (let x = 0.5; x < L; x += 1.9) fill(g, C.stone, x, 21.4, 0.9, 0.5); // brackets under the cornice
    fill(g, C.cream, -1, 22.55, L + 2, H - 22.55); fill(g, 'rgba(255,250,238,0.55)', -1, H - 0.18, L + 2, 0.18);
  }
  for (let i = 0; i < n; i++) {
    const x = i * bw, cx = x + bw / 2, r = HASH(i + 11), r2 = HASH(i + 41);
    // ground floor: shop glass, a door in some bays, a coloured awning
    if (emit) { if (r > 0.15) glow(g, x + 0.55, 0.5, bw - 0.8, 2.8, 0.3 + 0.45 * r); }
    else {
      fill(g, '#262a31', x + 0.42, 0.2, bw - 0.55, 3.2);
      glassGrad(g, x + 0.55, 0.45, bw - 0.8, 2.85, '#26313d', '#637c8e');
      fill(g, '#262a31', cx - 0.05, 0.45, 0.1, 2.85);
      if (r > 0.55) { fill(g, '#3a2f28', cx - 0.55, 0.2, 1.1, 2.55); fill(g, '#d9b25a', cx + 0.36, 1.45, 0.07, 0.5); }
      fill(g, ['#22395c', '#2f8086', '#8f3236', '#7a6a4f'][i % 4], x + 0.42, 3.42, bw - 0.55, 0.42);
      fill(g, 'rgba(255,255,255,0.22)', x + 0.42, 3.78, bw - 0.55, 0.08);
      fill(g, 'rgba(20,16,12,0.35)', x + 0.42, 3.33, bw - 0.55, 0.09);
    }
    // second floor in the brick, then four stone floors of sashes
    sash(g, emit, cx - 1.05, 5.45, 2.1, 2.15, { frame: '#efe7d6', f: r2 > 0.4 ? 0.3 + 0.4 * r2 : 0, cols: 2, rows: 2 });
    for (let f = 0; f < 4; f++) {
      const rr = HASH(i * 7.1 + f * 13.3 + 5);
      sash(g, emit, cx - 1.0, 9.6 + f * 3.02, 2.0, 2.05, { frame: '#e7e0cf', f: rr > 0.48 ? 0.25 + 0.45 * rr : 0, cols: 2, rows: 2, blind: 0.22 });
    }
  }
}

/** The end wall of a hotel block: brick below, stone above, three bays of windows. */
function paintHotelEnd(g, emit, L) {
  const H = HOT.H, SPL = 8.5;
  if (!emit) {
    fill(g, '#9b624f', -1, 0, L + 2, SPL); fill(g, C.cream, -1, SPL, L + 2, H - SPL);
    fill(g, C.stone, -1, 0, L + 2, 1.3);
    fill(g, C.light, -1, SPL - 0.15, L + 2, 0.5); fill(g, LINE, -1, SPL - 0.23, L + 2, 0.08);
    fill(g, C.light, -1, 15.2, L + 2, 0.3); fill(g, LINE, -1, 15.14, L + 2, 0.06);
    fill(g, C.light, -1, 21.3, L + 2, 1.25); fill(g, LINE, -1, 21.23, L + 2, 0.09);
    for (let x = 0.5; x < L; x += 1.9) fill(g, C.stone, x, 21.4, 0.9, 0.5);
    fill(g, C.cream, -1, 22.55, L + 2, H - 22.55); fill(g, 'rgba(255,250,238,0.55)', -1, H - 0.18, L + 2, 0.18);
  }
  const n = 3, bw = L / n;
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * bw, r = HASH(i + L + 7);
    sash(g, emit, cx - 0.95, 5.45, 1.9, 2.15, { frame: '#efe7d6', f: r > 0.5 ? 0.35 + 0.35 * r : 0, cols: 2, rows: 2 });
    for (let f = 0; f < 4; f++) {
      const rr = HASH(i * 3.3 + f * 9.7 + 2);
      sash(g, emit, cx - 0.95, 9.6 + f * 3.02, 1.9, 2.05, { frame: '#e7e0cf', f: rr > 0.55 ? 0.3 + 0.4 * rr : 0, cols: 2, rows: 2, blind: 0.2 });
    }
  }
}

function hotel(B, b, ctx) {
  const { x0, x1, z0, z1 } = bboxOf(b.o), L = x1 - x0, D = z1 - z0, H = HOT.H;
  const dress = mkDress('hotel-dress', 2048, 1024, [['south', HOT.W, H, 0, 12], ['end', 16, H, 0, 12]], {
    south: (g, e) => paintHotel(g, e, HOT.W), end: (g, e) => paintHotelEnd(g, e, 16),
  }, C.cream);
  B.extrude({ outer: rectRing(x0, z0, x1, z1), holes: [] }, S, H, C.roof, C.cream);
  const Fs = south(x0, x1, z1, z1 - 5), Ws = wall(B, Fs, dress);
  skinWall(Ws, 'south', 0, L, S, H, HOT.W, C.brick, { n1: 0.08 });
  const Fw = west(x0, z0, z1, x0 + 5), Ww = wall(B, Fw, dress);
  skinWall(Ww, 'end', 0, D, S, H, 16, C.brick, { n1: 0.06 });
  const Fe = east(x1, z0, z1, x1 - 5), We = wall(B, Fe, dress);
  skinWall(We, 'end', 0, D, S, H, 16, C.brick, { n1: 0.06 });
  // a real cornice ledge along the lake front, the roof parapet and a set-back penthouse
  B.box(x0 - 0.35, 21.3, z1, x1 + 0.35, 22.55, z1 + 0.45, C.light);
  parapetRect(B, x0, z0, x1, z1, H, HOT.top, 0.38, C.light);
  B.box(x0 + 9, HOT.top, z0 + 4, x1 - 9, 25.7, z1 - 4.5, '#c8bba3');
  B.box(x0 + 8.6, 25.7, z0 + 3.6, x1 - 8.6, 25.95, z1 - 4.1, '#b5a992', { cast: false });
  for (const u of [0.3, 0.62]) B.box(x0 + 9 + (L - 18) * u - 1.4, 25.95, z0 + 6, x0 + 9 + (L - 18) * u + 1.4, 27.0, z0 + 8.6, '#9aa0a8');
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  ctx.dynamic?.push(dress.build());
  return { top: 27.0, solid: 23.8 };
}

// --- West Terminal --------------------------------------------------------------------------------------------------------
const WT = { ID: 753752385, x0: 2095.5, x1: 2114.5, z0: -711.5, z1: -641.2, E: 12.3, N: 19 }; // (set 4 m back from the loop road)

/** Cream stone front: tall arches at the doors, smaller arched lights above, frieze and cornice. */
function paintTerminal(g, emit, L) {
  const H = WT.E, BAY = 8.8, n = Math.max(1, Math.round(L / BAY)), x0 = (L - n * BAY) / 2;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, H); fill(g, C.base, -1, 0, L + 2, 1.9);
    fill(g, 'rgba(255,248,232,0.5)', -1, 1.8, L + 2, 0.12);
    fill(g, C.light, -1, H - 2.3, L + 2, 1.45); fill(g, LINE, -1, H - 2.37, L + 2, 0.08);
    course(g, -1, L + 1, H - 0.85, H, C.light);
    fill(g, C.light, -1, 6.35, L + 2, 0.4); fill(g, LINE, -1, 6.29, L + 2, 0.07);
  }
  for (let i = 0; i < n; i++) {
    const c = x0 + i * BAY, cx = c + BAY / 2, r = HASH(i + L + 3), r2 = HASH(i + L + 29);
    if (!emit) {
      fill(g, C.light, c - 0.42, 1.9, 0.84, H - 4.3); fill(g, 'rgba(70,55,35,0.3)', c + 0.32, 1.9, 0.1, H - 4.3);
      fill(g, C.stone, c - 0.58, 1.9, 1.16, 1.1);
      fill(g, C.light, cx - 2.0, 7.15, 4.0, 0.2);
    }
    archWindow(g, emit, cx, 3.0, 2.3, 4.6, { frame: '#e7ddc6', f: 0.25 + 0.45 * r, lit: r > 0.35, bar: 0.09 });
    archWindow(g, emit, cx, 1.8, 7.5, 8.5, { frame: '#e7ddc6', f: 0.2 + 0.5 * r2, lit: r2 > 0.4, bar: 0.06 });
  }
}

function westTerminal(B, b, ctx) {
  const { x0, x1, z0, z1, E, N } = WT, W = z1 - z0; // (the west front runs the full depth)
  const dress = mkDress('west-terminal-dress', 2048, 512, [['west', W, E, 0, 12], ['north', N, E, 0, 12], ['label', 13, 1.3, 0, 28]], {
    west: (g, e) => paintTerminal(g, e, W), north: (g, e) => paintTerminal(g, e, N), label: plaque('WEST TERMINAL', 13, 1.3),
  }, C.cream);
  B.extrude({ outer: rectRing(x0, z0, x1, z1), holes: [] }, S, E, C.roof, C.cream);
  const Fw = west(x0, z0, z1, x0 + 6), Ww = wall(B, Fw, dress);
  skinWall(Ww, 'west', 0, W, S, E, W, C.cream, { n1: 0.08 });
  plaqueOn(Ww, 'label', W / 2, E - 2.2, 13, 1.3);
  const Fn = north(x0, x1, z0, z0 + 6), Wn = wall(B, Fn, dress);
  skinWall(Wn, 'north', 0, N, S, E, N, C.cream, { n1: 0.08 });
  plaqueOn(Wn, 'label', N / 2, E - 2.2, 13, 1.3); // (the west wall stands against Festival Hall, so the plaque goes on the north face)
  // cornice, parapet and a low roof house
  B.box(x0 - 0.32, E - 0.8, z0 - 0.3, x0 + 0.12, E - 0.35, z1 + 0.25, C.light, { cast: false });
  parapetRect(B, x0, z0, x1, z1, E, E + 0.5, 0.32, C.light);
  B.box(x0 + 3, E, z0 + 8, x1 - 3, E + 1.1, z1 - 8, C.roofD);
  // glass canopy on steel brackets over the west doors
  const cg = '#a9cfdd', cf = '#eef3f6';
  B.box(x0 - 2.4, 3.34, -681.5, x0, 3.5, -665.5, cg, { cast: false });
  B.box(x0 - 2.5, 3.28, -681.6, x0, 3.62, -681.4, cf, { cast: false });
  B.box(x0 - 2.5, 3.28, -665.6, x0, 3.62, -665.4, cf, { cast: false });
  B.box(x0 - 2.55, 3.52, -681.6, x0, 3.64, -665.4, cf, { cast: false });
  for (const z of [-681.5, -673.5, -665.5]) {
    B.beam(x0, 3.3, z, x0 - 2.4, 3.3, z, 0.1, cf, { cast: false });
    B.beam(x0 - 2.3, S, z, x0 - 2.3, 3.3, z, 0.11, cf, { cast: false });
  }
  ctx.world?.addBox?.(x0 - 2.45, -681.7, x0 - 2.15, -665.3);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall'); // the block as built
  ctx.keepClear?.push({ x0: x0 - 2.9, x1: x0, z0: -682.2, z1: -664.8 });
  ctx.dynamic?.push(dress.build());
  return { top: E + 0.8, solid: 12.4 };
}

// --- Lakeview Terrace: paintings and small roof-garden helpers ----------------------------------------------------------
const LV = {
  ID: 752904679, x0: 2117, x1: 2196, z0: -707, z1: -665, E: 10.8, deck: 10.98,
  px0: 2168, px1: 2200, pz0: -663, pz1: -645.5, pE: 15.2,
  tx: [2172.6, 2195.9], tz: -648.5, thw: 4.1, tTop: 21.8,
  gx0: 2178, gx1: 2190, gz: -644.9, gzb: -650.6, gE: 17.6, gTop: 21.2,
  label: 'LAKEVIEW TERRACE',
};

/** Main-block front: round-headed ground windows, a mezzanine sash over each, frieze and cornice. */
function paintTerrace(g, emit, L) {
  const H = LV.E, BAY = 7, n = Math.max(1, Math.round(L / BAY)), x0 = (L - n * BAY) / 2;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, H); fill(g, C.base, -1, 0, L + 2, 1.7);
    fill(g, 'rgba(255,248,232,0.5)', -1, 1.6, L + 2, 0.1);
    fill(g, C.light, -1, 8.3, L + 2, 1.25); fill(g, LINE, -1, 8.24, L + 2, 0.08);
    fill(g, C.light, -1, 9.55, L + 2, 0.95); fill(g, LINE, -1, 9.49, L + 2, 0.08);
    fill(g, 'rgba(255,250,238,0.5)', -1, 10.44, L + 2, 0.05);
    fill(g, C.shade, -1, 10.5, L + 2, 0.3);
  }
  for (let i = 0; i < n; i++) {
    const c = x0 + i * BAY, cx = c + BAY / 2, r = HASH(i + L + 21);
    if (!emit) { fill(g, C.light, c - 0.32, 1.7, 0.64, 6.6); fill(g, 'rgba(70,55,35,0.3)', c + 0.22, 1.7, 0.1, 6.6); }
    archWindow(g, emit, cx, 3.2, 2.2, 4.4, { frame: '#e8dfc8', f: 0.3 + 0.45 * r, lit: r > 0.25, bar: 0.09 });
    sash(g, emit, cx - 0.9, 6.7, 1.8, 1.15, { frame: '#e8dfc8', f: 0.2 + 0.5 * HASH(i + 5), cols: 2, rows: 1, blind: 0.15 });
  }
}

/** Pavilion front: two storeys, tall round-headed windows with a small upper light over each. */
function paintPavilion(g, emit, L) {
  const H = LV.pE, BAY = 8, n = Math.max(1, Math.round(L / BAY)), x0 = (L - n * BAY) / 2;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, H); fill(g, C.base, -1, 0, L + 2, 3.0);
    fill(g, 'rgba(255,248,232,0.5)', -1, 2.9, L + 2, 0.14);
    fill(g, C.light, -1, 13.6, L + 2, 0.95); fill(g, LINE, -1, 13.54, L + 2, 0.08);
    fill(g, C.light, -1, 14.55, L + 2, 0.65); fill(g, LINE, -1, 14.49, L + 2, 0.08);
    fill(g, C.shade, -1, 15.05, L + 2, 0.15);
  }
  for (let i = 0; i < n; i++) {
    const c = x0 + i * BAY, cx = c + BAY / 2, r = HASH(i + L + 17), r2 = HASH(i + L + 47);
    if (!emit) {
      fill(g, C.light, c - 0.45, 3.0, 0.9, 10.5); fill(g, 'rgba(70,55,35,0.3)', c + 0.35, 3.0, 0.1, 10.5);
      fill(g, C.stone, c - 0.62, 3.0, 1.24, 1.2);
      fill(g, C.light, cx - 2.4, 11.9, 4.8, 0.24);
    }
    archWindow(g, emit, cx, 4.0, 4.1, 8.9, { frame: '#e8dfc8', f: 0.3 + 0.45 * r, lit: r > 0.25, bar: 0.11 });
    archWindow(g, emit, cx, 1.8, 12.25, 12.45, { frame: '#e8dfc8', f: 0.15 + 0.45 * r2, lit: r2 > 0.4, bar: 0.07 });
  }
}

/** One face of a brick tower: stone base and quoins, lancet lights below, a lit round-headed belfry opening. */
function paintTower(g, emit) {
  const W = 8.2, H = LV.tTop;
  if (!emit) {
    fill(g, C.brick, -1, 0, W + 2, H);
    for (let i = 0; i < 18; i++) fill(g, 'rgba(255,224,198,0.045)', HASH(i + 2) * (W - 2), HASH(i + 29) * (H - 2), 1 + HASH(i + 7) * 2, 0.55);
    fill(g, C.stone, -1, 0, W + 2, 2.4); fill(g, 'rgba(255,248,232,0.45)', -1, 2.3, W + 2, 0.1);
    for (const x of [0, W - 0.85]) {
      fill(g, C.light, x, 2.4, 0.85, H - 5.6);
      for (let y = 3.2; y < 16; y += 1.6) fill(g, 'rgba(90,70,45,0.25)', x, y, 0.85, 0.1);
    }
    fill(g, C.light, -1, 15.1, W + 2, 0.6); fill(g, LINE, -1, 15.04, W + 2, 0.08);
    fill(g, C.shade, -1, H - 0.45, W + 2, 0.45);
    for (const [y, h] of [[6.0, 3.4], [10.8, 3.0]]) { // lancet lights
      fill(g, '#2b3642', 4.1 - 0.95, y, 1.9, h); fill(g, C.light, 4.1 - 1.15, y - 0.2, 2.3, 0.2);
      fill(g, C.light, 4.1 - 0.05, y, 0.1, h);
    }
  }
  archWindow(g, emit, 4.1, 3.4, 16.1, 18.6, { frame: C.light, f: 0.85, lit: true, bar: 0.1 });
  if (emit) { glow(g, 3.2, 6.05, 1.8, 3.3, 0.28); glow(g, 3.2, 10.85, 1.8, 2.9, 0.22); }
}

/** The gable bay between the towers: a big central arch, two narrow lights, frieze (under the plaque) and cornice. */
function paintGable(g, emit) {
  const W = 12, H = LV.gE;
  if (!emit) {
    fill(g, C.cream, -1, 0, W + 2, H); fill(g, C.base, -1, 0, W + 2, 2.2);
    fill(g, 'rgba(255,248,232,0.5)', -1, 2.1, W + 2, 0.12);
    for (const x of [0, W - 0.9]) { fill(g, C.light, x, 2.2, 0.9, H - 2.9); fill(g, 'rgba(70,55,35,0.3)', x === 0 ? x + 0.8 : x + 0.1, 2.2, 0.1, H - 2.9); }
    fill(g, C.light, -1, 14.9, W + 2, 1.5); fill(g, LINE, -1, 14.84, W + 2, 0.08);
    fill(g, C.light, -1, 16.45, W + 2, 0.85); fill(g, LINE, -1, 16.39, W + 2, 0.08);
    fill(g, 'rgba(255,250,238,0.5)', -1, 17.24, W + 2, 0.05);
    fill(g, C.shade, -1, 17.3, W + 2, 0.3);
  }
  archWindow(g, emit, 6, 4.6, 4.6, 9.6, { frame: '#e7ddc6', f: 0.8, lit: true, bar: 0.11 });
  for (const x of [2.05, 9.95]) archWindow(g, emit, x, 1.5, 6.2, 8.6, { frame: '#e7ddc6', f: 0.45, lit: true, bar: 0.06 });
}

/** A glass balustrade round a roof rectangle: pale-blue panels, white top rail and slim posts. */
function glassRail(B, x0, z0, x1, z1, y, h = 1.12) {
  const t = 0.06;
  for (const [a, b, c, d] of [[x0, z0, x1, z0 + t], [x0, z1 - t, x1, z1], [x0, z0, x0 + t, z1], [x1 - t, z0, x1, z1]])
    B.box(a, y + 0.12, b, c, y + h - 0.07, d, '#a9cfdd', { cast: false });
  for (const [a, b, c, d] of [[x0 - t, z0 - t, x1 + t, z0 + t * 1.7], [x0 - t, z1 - t * 1.7, x1 + t, z1 + t], [x0 - t, z0 - t, x0 + t * 1.7, z1 + t], [x1 - t * 1.7, z0 - t, x1 + t, z1 + t]])
    B.box(a, y + h - 0.07, b, c, y + h, d, '#eef4f7', { cast: false });
  for (let k = 0; k <= 5; k++) {
    const x = x0 + ((x1 - x0) * k) / 5;
    B.box(x - 0.05, y, z0 - 0.05, x + 0.05, y + h, z0 + 0.05, '#dfe7ec', { cast: false });
    B.box(x - 0.05, y, z1 - 0.05, x + 0.05, y + h, z1 + 0.05, '#dfe7ec', { cast: false });
  }
  for (let k = 1; k < 5; k++) {
    const z = z0 + ((z1 - z0) * k) / 5;
    B.box(x0 - 0.05, y, z - 0.05, x0 + 0.05, y + h, z + 0.05, '#dfe7ec', { cast: false });
    B.box(x1 - 0.05, y, z - 0.05, x1 + 0.05, y + h, z + 0.05, '#dfe7ec', { cast: false });
  }
}
/** A sagging string of small warm bulbs from (x0, z0) to (x1, z1). */
function stringLights(B, x0, z0, x1, z1, ya, yb, sag, n) {
  let px = 0, py = 0, pz = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = ya + (yb - ya) * t - sag * 4 * t * (1 - t);
    if (i) B.beam(px, py, pz, x, y, z, 0.05, '#4c4c54', { cast: false });
    if (i > 0 && i < n) B.box(x - 0.07, y - 0.24, z - 0.07, x + 0.07, y - 0.08, z + 0.07, '#ffdf9a', { cast: false, lit: '#ffd98e' });
    px = x; py = y; pz = z;
  }
}

function lakeview(B, b, ctx) {
  const { x0, x1, z0, z1, E, deck, px0, px1, pz0, pz1, pE, gx0, gx1, gz, gzb, gE, gTop, tz, thw, tx, tTop } = LV;
  const dress = mkDress('lakeview-dress', 2048, 1024, [
    ['north', 79, E, 0, 10], ['west', 42, E, 0, 14], ['south', 79, E, 0, 10], ['pavS', 32, pE, 0, 14], ['pavE', 17.5, pE, 0, 14],
    ['tower', 8.2, tTop, 0, 16], ['gable', 12, gE, 0, 16], ['label', 11, 1.5, 0, 28],
  ], {
    north: (g, e) => paintTerrace(g, e, 79), west: (g, e) => paintTerrace(g, e, 42), south: (g, e) => paintTerrace(g, e, 79),
    pavS: (g, e) => paintPavilion(g, e, 32), pavE: (g, e) => paintPavilion(g, e, 17.5),
    tower: paintTower, gable: paintGable, label: plaque(LV.label, 11, 1.5),
  }, C.cream);

  // --- the main block and its painted fronts ---
  B.extrude({ outer: rectRing(x0, z0, x1, z1), holes: [] }, S, E, C.roof, C.cream);
  const Fw = west(x0, z0, z1, x0 + 6), Ww = wall(B, Fw, dress);
  skinWall(Ww, 'west', 0, 42, S, E, 42, C.cream, { n1: 0.08 });
  plaqueOn(Ww, 'label', 21, 8.35, 11, 1.5);
  const Fn = north(x0, x1, z0, z0 + 8), Wn = wall(B, Fn, dress);
  skinWall(Wn, 'north', 0, 79, S, E, 79, C.cream, { n1: 0.08 });
  plaqueOn(Wn, 'label', 39.5, 8.35, 11, 1.5);
  const Fs = south(x0, x1, z1, z1 - 6), Ws = wall(B, Fs, dress);
  skinWall(Ws, 'south', 0, 79, S, E, 79, C.cream, { n1: 0.08 });
  const Fe = east(x1, z0, z1, x1 - 6), We = wall(B, Fe, dress);
  skinWall(We, 'west', 0, 42, S, E, 42, C.cream, { n1: 0.08 });

  // --- the roof terrace: paver deck, glass rail, white tent peaks, bar kiosk, tables, string lights ---
  B.box(x0 + 0.3, E, z0 + 0.3, x1 - 0.3, deck, z1 - 0.3, '#cdbfa2', { cast: false });
  glassRail(B, x0 + 0.4, z0 + 0.4, x1 - 0.4, z1 - 0.4, deck);
  for (const zc of [-692, -679]) for (const xc of [2132, 2155, 2178]) {
    B.geometry(GEO.pyramid, place(xc, deck + 2.2, zc, 10, 4.4, 10), C.light);
    B.beam(xc, deck, zc, xc, deck + 4.8, zc, 0.13, '#e4e7ea', { cast: false });
  }
  B.box(2186.6, deck, -694.6, 2193.4, deck + 2.0, -688, '#e8dcc2');
  B.box(2186.2, deck, -694.8, 2186.7, deck + 1.0, -687.8, '#8a6a4d');
  B.box(2186.05, deck + 1.0, -695.0, 2186.75, deck + 1.2, -687.6, C.wood);
  B.box(2186.0, deck + 2.0, -695.0, 2194.0, deck + 2.25, -687.6, '#f4f1e9', { cast: false });
  for (const [i, ux] of [2128, 2144, 2160, 2176].entries()) {
    const z = -669.8;
    B.beam(ux, deck, z, ux, deck + 0.72, z, 0.09, '#5b5b62', { cast: false });
    B.geometry(GEO.cyl16, place(ux, deck + 0.75, z, 0.62, 0.06, 0.62), '#f0ece2');
    B.beam(ux, deck + 0.78, z, ux, deck + 2.55, z, 0.07, '#e6e2d8', { cast: false });
    B.geometry(GEO.cone12, place(ux, deck + 2.52, z, 1.95, 0.72, 1.95), ['#f3efe4', '#2f8086', '#f3efe4', '#b8383c'][i % 4]);
    for (const o of [[0.85, 0.25], [-0.6, -0.6]]) B.geometry(GEO.cyl8, place(ux + o[0], deck + 0.23, z + o[1], 0.21, 0.46, 0.21), '#4f5560');
  }
  const P = [[2119.6, -704.5], [2144, -704.5], [2168, -704.5], [2193, -704.5], [2119.6, -690], [2119.6, -675.5], [2119.6, -667]];
  for (const [x, z] of P) B.box(x - 0.07, deck, z - 0.07, x + 0.07, 13.9, z + 0.07, '#4c4c54');
  for (let i = 0; i < 3; i++) stringLights(B, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], 13.85, 13.85, 0.55, 8);
  for (let i = 0; i < 3; i++) stringLights(B, P[i ? i + 3 : 0][0], P[i ? i + 3 : 0][1], P[i + 4][0], P[i + 4][1], 13.85, 13.85, 0.55, i ? 6 : 4);

  // --- the south-east pavilion block: painted front, east and west walls, parapet ---
  B.extrude({ outer: rectRing(px0, pz0, px1, pz1), holes: [] }, S, pE, C.roof, C.cream);
  const Fp = south(px0, px1, pz1, pz1 - 6), Wp = wall(B, Fp, dress);
  skinWall(Wp, 'pavS', 0, 32, S, pE, 32, C.cream, { n1: 0.08 });
  const Fpe = east(px1, pz0, pz1, px1 - 5), Wpe = wall(B, Fpe, dress);
  skinWall(Wpe, 'pavE', 0, 17.5, S, pE, 17.5, C.cream, { n1: 0.08 });
  const Fpw = west(px0, pz0, pz1, px0 + 5), Wpw = wall(B, Fpw, dress);
  skinWall(Wpw, 'pavE', 0, 17.5, S, pE, 17.5, C.cream, { n1: 0.08 });
  parapetRect(B, px0, pz0, px1, pz1, pE, pE + 0.45, 0.36, C.light);
  B.box(px0 + 4, pE + 0.2, pz0 + 3, px0 + 9, pE + 1.3, pz0 + 7.5, '#b9b0a0');

  // --- the twin brick towers ---
  for (const tcx of tx) {
    const bx0 = tcx - thw, bx1 = tcx + thw, bz0 = tz - thw, bz1 = tz + thw;
    B.box(bx0, S, bz0, bx1, tTop, bz1, C.brick);
    B.box(bx0 - 0.1, 15.15, bz0 - 0.1, bx1 + 0.1, 15.75, bz1 + 0.1, C.light);
    B.box(bx0 - 0.12, 20.55, bz0 - 0.12, bx1 + 0.12, 21.35, bz1 + 0.12, C.light);
    B.box(bx0 - 0.22, tTop, bz0 - 0.22, bx1 + 0.22, tTop + 0.45, bz1 + 0.22, C.cream);
    const Ft = south(bx0, bx1, bz1, bz1 - 5), Wt = wall(B, Ft, dress);
    skinWall(Wt, 'tower', 0, 8.2, S, tTop, 8.2, C.brick, { n1: 0.08 });
    const Ftw = west(bx0, bz0, bz1, bx0 + 5), Wtw = wall(B, Ftw, dress);
    skinWall(Wtw, 'tower', 0, 8.2, S, tTop, 8.2, C.brick, { n1: 0.06 });
    const Fte = east(bx1, bz0, bz1, bx1 - 5), Wte = wall(B, Fte, dress);
    skinWall(Wte, 'tower', 0, 8.2, S, tTop, 8.2, C.brick, { n1: 0.06 });
    // cream belfry with dark twin openings, its cornice, copper pyramid cap and gold finial
    B.box(tcx - 3.45, tTop + 0.45, tz - 3.45, tcx + 3.45, 27.4, tz + 3.45, C.cream);
    B.box(tcx - 3.95, 27.0, tz - 3.95, tcx + 3.95, 27.7, tz + 3.95, C.light);
    for (const s of [-1, 1]) {
      for (const o of [-1.15, 1.15]) B.box(tcx + o - 0.5, 23.0, tz + s * 3.4, tcx + o + 0.5, 26.0, tz + s * 3.55, '#33414c', { cast: false });
      for (const o of [-1.15, 1.15]) B.box(tcx + s * 3.4, 23.0, tz + o - 0.5, tcx + s * 3.55, 26.0, tz + o + 0.5, '#33414c', { cast: false });
    }
    B.geometry(GEO.pyramid, place(tcx, 30.4, tz, 8.6, 5.4, 8.6), C.copper);
    B.geometry(GEO.ico, place(tcx, 33.36, tz, 0.36, 0.36, 0.36), C.gold, { cast: false });
    B.beam(tcx, 33.2, tz, tcx, 34.7, tz, 0.09, C.gold, { cast: false });
  }

  // (the main block, the south pavilion, and the tower fronts and gable bay that stand a little proud of it)
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall'); ctx.world?.addPolygon?.(rectRing(px0, pz0, px1, pz1), 'tall');
  for (const tcx of tx) ctx.world?.addPolygon?.(rectRing(tcx - thw, tz - thw, tcx + thw, tz + thw), 'tall');
  ctx.world?.addPolygon?.(rectRing(gx0, gzb, gx1, gz + 0.1), 'tall');

  // --- the gable bay between the towers ---
  B.box(gx0, S, gzb, gx1, gE, gz, C.stone);
  const Fg = south(gx0, gx1, gz, gz - 4), Wg = wall(B, Fg, dress);
  skinWall(Wg, 'gable', 0, 12, S, gE, 12, C.stone, { n1: 0.08 });
  plaqueOn(Wg, 'label', 6, 14.9, 11, 1.5);
  B.box(gx0 - 0.25, gE - 0.1, gz, gx1 + 0.25, gE + 0.35, gz + 0.32, C.light, { cast: false });
  const gw = (gx1 - gx0) / 2, gr = (gTop - gE) / gw, gn = [-gr / Math.hypot(gr, 1), 1 / Math.hypot(gr, 1), 0]; // roof pitch normal
  B.face([gx0, gE, gz], [gx1, gE, gz], [2184, gTop, gz], [2184, gTop, gz], [0, 0, 1], C.stone);
  B.face([gx1, gE, gzb], [gx0, gE, gzb], [2184, gTop, gzb], [2184, gTop, gzb], [0, 0, -1], C.stone);
  B.face([gx0, gE, gzb], [gx0, gE, gz], [2184, gTop, gz], [2184, gTop, gzb], gn, C.copper, { cast: false });
  B.face([gx1, gE, gz], [gx1, gE, gzb], [2184, gTop, gzb], [2184, gTop, gz], [-gn[0], gn[1], 0], C.copper, { cast: false });
  B.beam(2184, gTop + 0.05, gzb, 2184, gTop + 0.05, gz + 0.08, 0.24, C.copperD, { cast: false });
  B.geometry(GEO.cyl16, place(2184, gE + 1.75, gz + 0.03, 1.32, 0.08, 1.32, 0, Math.PI / 2, 0), C.light, { cast: false });
  B.geometry(GEO.cyl16, place(2184, gE + 1.75, gz + 0.09, 1.02, 0.08, 1.02, 0, Math.PI / 2, 0), '#33414c', { cast: false });

  ctx.dynamic?.push(dress.build());
  return { top: 15.4, solid: 15.2, boxes: [{ ring: [[px0, tz - thw], [px1, tz - thw], [px1, gz + 0.9], [px0, gz + 0.9]], top: 34.8 }] };
}

// --- Grand Ballroom -------------------------------------------------------------------------------------------------------
const BL = { ID: 151989533, x0: 2198, x1: 2232.5, z0: -706.6, z1: -648.6, E: 16.8, cx: 2232, cz: -677.6, R: 29, SW: 34.5, D: 58, AP: 10 };

/** Ballroom front: tall round-headed windows between pilasters, a frieze (under the plaque), deep cornice and attic. */
function paintBallroom(g, emit, L) {
  const H = BL.E, BAY = 7.5, n = Math.max(1, Math.round(L / BAY)), x0 = (L - n * BAY) / 2;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, H); fill(g, C.base, -1, 0, L + 2, 2.6);
    fill(g, 'rgba(255,248,232,0.5)', -1, 2.5, L + 2, 0.14);
    fill(g, C.light, -1, 12.3, L + 2, 1.8); fill(g, LINE, -1, 12.24, L + 2, 0.1);
    fill(g, C.light, -1, 14.1, L + 2, 1.4); fill(g, LINE, -1, 14.04, L + 2, 0.1);
    fill(g, 'rgba(255,250,238,0.55)', -1, 15.44, L + 2, 0.06);
    for (let x = 0.5; x < L; x += 2.0) fill(g, C.stone, x, 14.18, 0.95, 0.62); // dentils
    fill(g, C.shade, -1, 15.5, L + 2, 1.3);
    fill(g, C.light, -1, 16.55, L + 2, 0.25); fill(g, 'rgba(255,250,238,0.55)', -1, 16.74, L + 2, 0.06);
  }
  for (let i = 0; i < n; i++) {
    const c = x0 + i * BAY, cx = c + BAY / 2, r = HASH(i + L + 31);
    if (!emit) {
      fill(g, C.light, c - 0.5, 2.6, 1.0, 9.7); fill(g, 'rgba(70,55,35,0.32)', c + 0.38, 2.6, 0.12, 9.7);
      fill(g, C.stone, c - 0.68, 2.6, 1.36, 1.0); fill(g, C.stone, c - 0.68, 11.5, 1.36, 0.8);
      fill(g, C.light, cx - 2.2, 2.95, 4.4, 0.22);
    }
    archWindow(g, emit, cx, 3.8, 3.3, 7.6, { frame: '#e8dec7', f: 0.35 + 0.5 * r, lit: r > 0.2, bar: 0.11 });
  }
}

/** One 12 m bay of the rounded apse: the same order as the straight fronts. */
function paintApse(g, emit) {
  const L = 12, H = BL.E;
  if (!emit) {
    fill(g, C.cream, -1, 0, L + 2, H); fill(g, C.base, -1, 0, L + 2, 2.6);
    fill(g, 'rgba(255,248,232,0.5)', -1, 2.5, L + 2, 0.14);
    fill(g, C.light, -1, 12.3, L + 2, 1.8); fill(g, LINE, -1, 12.24, L + 2, 0.1);
    fill(g, C.light, -1, 14.1, L + 2, 1.4); fill(g, LINE, -1, 14.04, L + 2, 0.1);
    fill(g, 'rgba(255,250,238,0.55)', -1, 15.44, L + 2, 0.06);
    fill(g, C.shade, -1, 15.5, L + 2, 1.3);
    for (const x of [0, L - 1.0]) {
      fill(g, C.light, x, 2.6, 1.0, 9.7); fill(g, 'rgba(70,55,35,0.32)', x + 0.88, 2.6, 0.12, 9.7);
      fill(g, C.stone, x - 0.1, 2.6, 1.2, 1.0); fill(g, C.stone, x - 0.1, 11.5, 1.2, 0.8);
    }
    fill(g, C.light, 6 - 2.2, 2.95, 4.4, 0.22);
  }
  archWindow(g, emit, 6, 3.8, 3.3, 7.6, { frame: '#e8dec7', f: 0.55, lit: true, bar: 0.11 });
}

function grandBallroom(B, b, ctx) {
  const { x0, x1, z0, z1, E, cx, cz, R, SW, D, AP } = BL;
  const dress = mkDress('grand-ballroom-dress', 2048, 1024, [
    ['south', SW, E, 0, 12], ['north', SW, E, 0, 12], ['west', D, E, 0, 10], ['apse', 12, E, 0, 14], ['label', 15, 1.5, 0, 28],
  ], {
    south: (g, e) => paintBallroom(g, e, SW), north: (g, e) => paintBallroom(g, e, SW), west: (g, e) => paintBallroom(g, e, D),
    apse: paintApse, label: plaque('GRAND BALLROOM', 15, 1.5),
  }, C.cream);
  // the straight part of the hall
  B.box(x0, S, z0, x1, E, z1, C.cream);
  B.quad(x0, z0, x1, z1, E + 0.02, C.roof);
  const Fs = south(x0, x1, z1, z1 - 6), Ws = wall(B, Fs, dress);
  skinWall(Ws, 'south', 0, SW, S, E, SW, C.cream, { n1: 0.08 });
  plaqueOn(Ws, 'label', SW / 2, 12.4, 15, 1.5);
  const Fn = north(x0, x1, z0, z0 + 6), Wn = wall(B, Fn, dress);
  skinWall(Wn, 'north', 0, SW, S, E, SW, C.cream, { n1: 0.08 });
  const Fw = west(x0, z0, z1, x0 + 6), Ww = wall(B, Fw, dress);
  skinWall(Ww, 'west', 0, D, S, E, D, C.cream, { n1: 0.08 });
  // the half-elliptical apse drum: 10 flat bays that match their painted faces
  const apts = Array.from({ length: AP + 1 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / AP; return [cx + R * Math.cos(a), cz + R * Math.sin(a)]; });
  B.extrude({ outer: apts, holes: [] }, S, E, C.roof, C.cream);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall'); ctx.world?.addPolygon?.(apts, 'tall'); // the hall and its rounded apse as built
  for (let i = 0; i < AP; i++) {
    const F = wallOn(apts[i], apts[i + 1], [cx, cz]), W = wall(B, F, dress), len = F.len;
    W.skin('apse', (t, y) => [t * (12 / len), y], rectPts(len / 2, len, S, E), [], -0.25, 0.08, C.cream);
  }
  // stone cornice and parapet round the three straight sides
  B.box(x0 - 0.25, E - 0.75, z0 - 0.25, x1, E - 0.2, z0 + 0.12, C.light, { cast: false });
  B.box(x0 - 0.25, E - 0.75, z1 - 0.12, x1, E - 0.2, z1 + 0.25, C.light, { cast: false });
  B.box(x0 - 0.25, E - 0.75, z0 - 0.12, x0 + 0.12, E - 0.2, z1 + 0.12, C.light, { cast: false });
  B.box(x0 - 0.15, E, z0 - 0.15, x1, E + 0.6, z0 + 0.4, C.light);
  B.box(x0 - 0.15, E, z1 - 0.4, x1, E + 0.6, z1 + 0.15, C.light);
  B.box(x0 - 0.15, E, z0 + 0.4, x0 + 0.4, E + 0.6, z1 - 0.4, C.light);
  // the copper dome and its cream lantern
  domeEllipse(B, cx, cz, R, R, E, 12.6, C.copper, { ribs: 12, bands: [0.52], bandCol: C.copperD, segs: 24, rings: 9 });
  const top = cupola(B, cx, cz, 28.9, { r: 2.2, drum: 2.2, cap: 2.8, color: C.cream, roof: C.copper });
  ctx.dynamic?.push(dress.build());
  return { top: E, solid: E, boxes: [{ ring: rectRing(x0, z0, cx + R + 0.4, z1), top }] };
}

// --- Lake pavilions (three small glazed kiosks under wavy steel canopies) -------------------------------------------------
const PAV_IDS = [741948225, 741948230, 741948232];

/** The glazed lake front of a pavilion: four bays of glass in dark steel frames, glowing after dark. */
function paintKiosk(g, emit, L) {
  const n = 4, bw = L / n;
  for (let i = 0; i < n; i++) {
    const x = i * bw + 0.35, w = bw - 0.62, r = HASH(i + 19);
    if (emit) { glow(g, x, 0.75, w, 2.72, 0.45 + 0.4 * r); continue; }
    fill(g, '#23262c', x - 0.1, 0.66, w + 0.2, 3.06);
    glassGrad(g, x, 0.75, w, 2.72, '#26323e', '#6f8998');
    fill(g, '#23262c', x + w / 2 - 0.05, 0.75, 0.1, 2.72);
    fill(g, 'rgba(255,255,255,0.15)', x, 2.92, w, 0.5);
    fill(g, '#23262c', x, 3.47, w, 0.25);
  }
}

function lakePavilion(B, b, ctx) {
  const bb = bboxOf(b.o); if ((b.id ?? b.ID) === 741948225) { bb.z0 += 1.8; bb.z1 += 1.8; } // (the east kiosk set back from Dock Street)
  const x0 = bb.x0 + 0.9, x1 = bb.x1 - 0.9, z0 = bb.z0 + 0.9, z1 = bb.z1 - 0.9, L = x1 - x0, D = z1 - z0;
  const dress = mkDress('lake-pavilion-dress', 512, 128, [['front', 12, 3.8, 0, 24]], { front: (g, e) => paintKiosk(g, e, 12) }, '#2b3a47');
  // plinth, glazed kiosk, flat roof slab
  B.box(bb.x0 + 0.5, S, bb.z0 + 0.5, bb.x1 - 0.5, 0.66, bb.z1 - 0.5, C.stone);
  B.box(x0, 0.66, z0, x1, 3.8, z1, '#2b3a47');
  const F = south(x0, x1, z1, z1 - 4), W = wall(B, F, dress);
  W.skin('front', (t, y) => [t * (12 / L), y], rectPts(L / 2, L, 0.66, 3.8), [], -0.25, 0.08, '#2b3a47');
  B.box(bb.x0 + 0.55, 3.8, bb.z0 + 0.55, bb.x1 - 0.55, 4.1, bb.z1 - 0.55, C.steel);
  // wavy stainless canopy: tilted plates, alternating up and down
  const n = 11, cx0 = bb.x0 + 0.4, span = bb.x1 - bb.x0 - 0.8, seg = span / n, mz = (bb.z0 + bb.z1) / 2;
  for (let i = 0; i < n; i++) {
    const cx = cx0 + (i + 0.5) * seg, up = i % 2 ? 1 : -1, a = up * 0.44, y = 4.78 + up * 0.36;
    B.mbox(new THREE.Matrix4().makeRotationZ(a).setPosition(cx, y, mz), seg * 1.16, 0.1, D * 0.72, '#dfe5ec');
    B.mbox(new THREE.Matrix4().makeRotationZ(a).setPosition(cx, y - 0.12, mz), seg * 1.04, 0.07, D * 0.56, '#b8c2cc', { cast: false });
  }
  for (const u of [0.27, 0.73]) B.box(cx0 + span * u - 0.07, 4.1, mz - 0.07, cx0 + span * u + 0.07, 4.94, mz + 0.07, '#c3ccd4');
  ctx.world?.addPolygon?.(rectRing(bb.x0 + 0.6, bb.z0 + 0.6, bb.x1 - 0.6, bb.z1 - 0.6), 'tall');
  ctx.keepClear?.push({ x0: bb.x0, x1: bb.x1, z0: bb.z0, z1: bb.z1 }); // its own footprint only: the boardwalk round it stays open to the crowd
  ctx.dynamic?.push(dress.build());
  return { top: 5.6, solid: 4.1 };
}

export const NAVY_PIER_EAST = new Map([
  [FH.ID, { id: FH.ID, wall: C.cream, fam: 'stone', H: 16.5, noShops: true, noCollider: true, build: festivalHall }],
  [HOT.ID, { id: HOT.ID, wall: '#e9dfc8', fam: 'stone', H: 23.6, noShops: true, build: hotel }],
  [WT.ID, { id: WT.ID, wall: C.cream, fam: 'stone', H: 13.0, noShops: true, build: westTerminal }],
  [LV.ID, { id: LV.ID, wall: C.cream, fam: 'stone', H: 33.5, noShops: true, build: lakeview }],
  [BL.ID, { id: BL.ID, wall: C.cream, fam: 'stone', H: 35.6, noShops: true, build: grandBallroom }],
  ...PAV_IDS.map((id) => [id, { id, wall: '#dfe5ec', fam: 'stone', H: 5.6, noShops: true, build: lakePavilion }]),
]);
