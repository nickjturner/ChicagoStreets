// casino.js — the old Medinah Temple (600 N Wabash, 1912; OSM way 210680454), a casino today: it stays an ordinary
// OSM building (collider, occluder, stand-in), drawn here by id (signature.js), after the user's photos of it as a
// casino. Warm golden-brown brick, Moorish revival, the same on all four corners:
//   • a square tower on every corner, rising well over the rest to a deep cornice and a gold dome; on each street face
//     the tiled entrance (its horseshoe arch, the lattice in it, glass doors), a balcony on corbels with an iron
//     railing and three arched windows behind it, two windows over those, two more, and a framed group of three little
//     arches under the cornice; a tall red banner hung down the face beside the entrance, a lamp over it;
//   • the long fronts between the towers on Wabash and Ontario: brick piers between the bays, pointed shop windows on
//     the street floor under black awnings (posters behind the glass), a dark string course over them carrying the
//     sign — "Casino" in raised red script, lit after dark (the operator's script sign's place; the word, not the
//     name or the logo) — pairs of arched windows under cream hoods, smaller windows over them, the deep cornice on
//     its corbel table;
//   • on Ohio between the towers, the grand portal: the tall tiled frame, the great arch, the row of little arches
//     over it, the marquee over the doors; the lower west wing behind.
// The masses, windows and trim are merged into the static city (windows painted: materials.js style 0.66); the domes,
// the tiled entrances, the banners, the script signs and the marquee's face are high-resolution painted / shaped
// pieces in their own group (casino-dress.js). On the shop fronts' overhang list (no scaffold through the signs,
// marquee or awnings); the walk under the marquee and the awnings is kept clear of lamps and props.
import { groundFrame, rect, mass, fbox, opening, ROUND, SHOP } from './churches.js';
import { WINTER } from './calendar.js';
import { casinoDress } from './casino-dress.js';

export const CASINO_ID = 210680454;
const BRICK = '#b88a55', CORNICE = '#5e3e2c', FRIEZE = '#7a5238', STRING = '#6a4a36', CREAM = '#dcc6a2', TERRA = '#c27a50';
const STEEL = '#2d2b2e', MARQUEE = '#231416', AWNING = '#1d1c21';
const TOP = 22, PL = 0.6, TOWER = 29.4; // m: the main cornice, the granite base course, the towers' cornice

/**
 * Things on one face of the frame ('-a': the Wabash side, looking east; '+b' Ontario, north; '-b' Ohio, south; '+a' the
 * west side): its plane at at(s) for s along it (the footprint's walls lean a little). box(s, d0, d1, y0, y1, len) = a
 * box on it d0..d1 m out from the wall, len along it; open(c, w, y0, y1, kind, wall, d) = a painted opening d m out;
 * P(s, d) = a point d m out; out / tan = the world normal and the direction s runs; spot(s, d) = { x, z, nx, nz }.
 */
function faceOn(B, F, side, at) {
  const onA = side[1] === 'a', sg = side[0] === '-' ? -1 : 1;
  const out = onA ? [F.ux * sg, F.uz * sg] : [F.vx * sg, F.vz * sg], tan = onA ? [F.vx, F.vz] : [F.ux, F.uz];
  const P = (s, d = 0) => (onA ? F.P(at(s) + sg * d, s) : F.P(s, at(s) + sg * d));
  return {
    out, tan, P,
    spot(s, d = 0) { const [x, z] = P(s, d); return { x, z, nx: out[0], nz: out[1] }; },
    box(s, d0, d1, y0, y1, len, color, opts) {
      const dm = at(s) + (sg * (d0 + d1)) / 2;
      if (onA) fbox(B, F, dm, s, y0, y1, d1 - d0, len, color, opts);
      else fbox(B, F, s, dm, y0, y1, len, d1 - d0, color, opts);
    },
    open(c, w, y0, y1, kind, wall, d = 0) { opening(B, F, side, at(c) + sg * d, c - w / 2, c + w / 2, y0, y1, kind, wall); },
  };
}

/** A black awning over a shop window: c along the face, w wide, from the wall at y1 down to y0 `out` m over the walk. */
function awning(B, Fc, c, w, y1 = 5.2, y0 = 4.65, out = 1.1) {
  const [ax, az] = Fc.P(c - w / 2, 0), [bx, bz] = Fc.P(c + w / 2, 0), ox = Fc.out[0] * out, oz = Fc.out[1] * out;
  const n = [Fc.out[0] * 0.45, 0.9, Fc.out[1] * 0.45];
  B.face([ax, y1, az], [bx, y1, bz], [bx + ox, y0, bz + oz], [ax + ox, y0, az + oz], n, AWNING, { cast: true });
  B.face([ax, y1, az], [bx, y1, bz], [bx + ox, y0, bz + oz], [ax + ox, y0, az + oz], [-n[0], -n[1], -n[2]], AWNING); // (its underside)
  B.face([ax + ox, y0, az + oz], [bx + ox, y0, bz + oz], [bx + ox, y0 - 0.3, bz + oz], [ax + ox, y0 - 0.3, az + oz], [Fc.out[0], 0, Fc.out[1]], AWNING);
  for (const [px, pz, sg] of [[ax, az, -1], [bx, bz, 1]]) B.face([px, y1, pz], [px + ox, y0, pz + oz], [px + ox, y0 - 0.3, pz + oz], [px, y0 - 0.3, pz], [Fc.tan[0] * sg, 0, Fc.tan[1] * sg], AWNING);
}

/**
 * The casino on its footprint b. Returns { top, solid, boxes, overhangs }; pushes the walk it keeps clear and the
 * marquee's overhead onto ctx, and its dressing (casino-dress.js) onto ctx.dynamic.
 */
function casino(B, b, ctx) {
  // a west from the Wabash front, b north from the Ohio front (the footprint's Wabash wall leans 0.6 m west over its
  // 66 m, its Ohio wall 0.45 m south over 44 m, its Ontario wall 0.3 m: what's on them follows the wall)
  const F = groundFrame(-51.4, -760.6, -1, 0);
  const wabA = (bb) => (0.6 * bb) / 66.1, ohioB = (a) => (-0.45 * a) / 44.1, northB = (a) => 66.1 - (0.3 * (a - 0.6)) / 45.85;
  const W = BRICK, roof = WINTER ? '#e9ebf2' : '#6b4b3a';
  const overhangs = [], keep = [], dress = { entrances: [], portals: [], banners: [], signs: [], marquee: null, domes: [] };
  mass(B, b.o, 0, PL, '#9a8f84', '#9a8f84'); // (a granite base course)
  // the main block, the lower west wing, the cornice round the top
  const main = [F.P(0.0, 0.0), F.P(44.1, -0.45), F.P(44.2, 15.2), F.P(46.3, 15.2), F.P(46.3, 47.8), F.P(46.45, 65.8), F.P(0.6, 66.1)];
  mass(B, main, PL - 0.1, TOP, W, roof);
  mass(B, [F.P(46.3, 15.15), F.P(62.75, 15.1), F.P(63.05, 47.65), F.P(46.3, 47.75)], PL - 0.1, 15, W, roof);
  fbox(B, F, 22.2, 33, TOP - 0.1, TOP + 1.0, 45.8, 67.8, CORNICE, { size: 60 });
  fbox(B, F, 22.2, 33, TOP - 0.7, TOP - 0.1, 45.0, 67.0, FRIEZE, { size: 60 });
  fbox(B, F, 54.6, 31.4, 14.9, 15.6, 17.4, 33.6, CORNICE, { size: 30 });

  // --- the four corner towers, all alike: their street faces dressed, the west sides' windows only -----------------
  const towers = [
    { a0: -0.4, a1: 12.4, b0: -0.4, b1: 12.4, faces: [['-a', 'b1'], ['-b', 'a1']] }, // Wabash & Ohio
    { a0: 31.8, a1: 44.6, b0: -0.85, b1: 11.95, faces: [['-b', 'a0'], ['+a', null]] }, // Ohio, its west end
    { a0: -0.4, a1: 12.4, b0: 53.7, b1: 66.5, faces: [['-a', 'b0'], ['+b', 'a1']] }, // Wabash & Ontario
    { a0: 34.05, a1: 46.85, b0: 53.7, b1: 66.25, faces: [['+b', 'a0'], ['+a', null]] }, // Ontario, its west end
  ];
  for (const T of towers) {
    const am = (T.a0 + T.a1) / 2, bm = (T.b0 + T.b1) / 2, wa = T.a1 - T.a0, wb = T.b1 - T.b0;
    mass(B, rect(F, T.a0, T.a1, T.b0, T.b1), PL - 0.1, TOWER, W, CORNICE);
    fbox(B, F, am, bm, TOWER - 1.3, TOWER, wa + 1.5, wb + 1.5, CORNICE, { size: wa }); // the cornice
    fbox(B, F, am, bm, TOWER - 1.9, TOWER - 1.3, wa + 0.5, wb + 0.5, FRIEZE, { size: wa }); // its frieze
    fbox(B, F, am, bm, TOP - 0.4, TOP + 0.3, wa + 0.4, wb + 0.4, STRING, { size: wa }); // (a band at the main cornice's height)
    const [dx, dz] = F.P(am, bm);
    dress.domes.push({ x: dx, z: dz, y: TOWER, r: 4.6, h: 5.2 });
    for (const [side, outer] of T.faces) {
      const at = side === '-a' ? T.a0 : side === '+a' ? T.a1 : side === '-b' ? T.b0 : T.b1;
      const Fc = faceOn(B, F, side, () => at), c = side[1] === 'a' ? bm : am;
      // (the corbel row under the cornice)
      for (let s = -5.8; s <= 5.81; s += 1.45) Fc.box(c + s, 0, 0.5, TOWER - 2.5, TOWER - 1.9, 0.42, CORNICE, { size: 2 });
      // the framed group of three little arches under the cornice; the two pairs of windows under it
      Fc.box(c, 0, 0.16, 22.6, 27.2, 5.4, TERRA, { size: 6 });
      for (const s of [-1.55, 0, 1.55]) Fc.open(c + s, 0.95, 23.3, 26.5, ROUND, TERRA, 0.16);
      for (const s of [-1.3, 1.3]) Fc.open(c + s, 0.95, 19.8, 21.7, ROUND, W);
      for (const s of [-1.4, 1.4]) Fc.open(c + s, 1.15, 16.3, 18.9, ROUND, W);
      if (!outer) { for (const s of [-1.9, 0, 1.9]) Fc.open(c + s, 1.3, 10.9, 14.6, ROUND, W); Fc.open(c, 2.6, PL + 0.4, 5.4, SHOP, W); continue; }
      // the balcony on corbels, its iron railing, three arched windows behind it
      Fc.box(c, 0, 1.1, 10.4, 10.8, 7.2, CREAM, { size: 8 });
      for (const s of [-3.1, 0, 3.1]) Fc.box(c + s, 0, 0.9, 9.7, 10.4, 0.45, CREAM, { size: 8 });
      for (const y of [10.85, 11.75]) {
        Fc.box(c, 0.98, 1.06, y - 0.04, y + 0.04, 7.1, STEEL, { size: 8 });
        for (const sd of [-1, 1]) Fc.box(c + sd * 3.52, 0.1, 1.06, y - 0.04, y + 0.04, 0.08, STEEL, { size: 8 });
      }
      for (let s = -3.3; s <= 3.31; s += 0.41) Fc.box(c + s, 1.0, 1.05, 10.8, 11.8, 0.05, STEEL, { size: 8 });
      for (const s of [-1.9, 0, 1.9]) Fc.open(c + s, 1.3, 10.9, 14.6, ROUND, W);
      // the tiled entrance (painted: casino-dress.js), in a stone surround standing a little proud of the brick
      Fc.box(c, 0, 0.3, PL, 10.2, 7.5, CREAM, { size: 10 });
      dress.entrances.push({ ...Fc.spot(c, 0.31), y: PL });
      // the banner down the face beside the entrance, toward the long front
      const sOuter = (outer === 'a0' ? T.a0 : outer === 'a1' ? T.a1 : outer === 'b0' ? T.b0 : T.b1), dir = Math.sign(sOuter - c);
      dress.banners.push({ ...Fc.spot(sOuter - dir * 1.45, 0.12), y0: 5.4, y1: 20.6, w: 1.7 });
    }
  }

  // --- the long fronts on Wabash and Ontario --------------------------------------------------------------------------
  const longFront = (side, at, s0, s1, bays, signH) => {
    const Fc = faceOn(B, F, side, at), bay = (s1 - s0) / bays;
    for (let k = 0; k <= bays; k++) Fc.box(s0 + k * bay, 0, 0.4, PL, TOP - 0.7, 1.0, W, { size: 20 });
    Fc.box((s0 + s1) / 2, 0, 0.55, 5.7, 6.4, s1 - s0, STRING, { size: s1 - s0 });
    for (let k = 0; k < bays; k++) {
      const c = s0 + (k + 0.5) * bay;
      Fc.open(c, 2.9, PL + 0.4, 5.3, SHOP, W);
      awning(B, Fc, c, 3.4);
      const [wx, wz] = Fc.P(c, 0.6);
      overhangs.push({ x: wx, z: wz, r: 1.8 });
      for (const d of [-1.1, 1.1]) Fc.open(c + d, 1.4, 9.2, 13.2, ROUND, W);
      Fc.box(c, 0, 0.25, 13.3, 13.8, 3.6, CREAM, { size: 4 });
      for (const d of [-1.0, 1.0]) Fc.open(c + d, 1.0, 14.8, 16.9, ROUND, W);
      for (const d of [-1.3, 0, 1.3]) Fc.open(c + d, 0.76, 17.9, 19.6, ROUND, W);
    }
    for (let s = s0 + 0.6; s < s1 - 0.3; s += 1.45) Fc.box(s, 0, 0.5, TOP - 1.3, TOP - 0.7, 0.42, CORNICE, { size: 2 });
    keep.push([Fc.P(s0, -0.1), Fc.P(s1, -0.1), Fc.P(s1, 1.6), Fc.P(s0, 1.6)]);
    // the sign on the string course, a pair of brackets under it
    const sc = (s0 + s1) / 2;
    dress.signs.push({ ...Fc.spot(sc, 0.56), y: 6.55, h: signH });
    for (const d of [-2.6, 2.6]) Fc.box(sc + d, 0.3, 0.6, 6.4, 6.6, 0.12, STEEL, { size: 3 });
    const [sx, sz] = Fc.P(sc, 0.6);
    overhangs.push({ x: sx, z: sz, r: 4.5 });
  };
  longFront('-a', wabA, 12.4, 53.7, 5, 2.7);
  longFront('+b', northB, 12.4, 34.05, 3, 2.4);

  // --- the grand portal on Ohio: the tall tiled frame (painted: casino-dress.js) in its stone surround, the row of
  // little arches over it, the marquee over the doors; a shop window and its awning either side ------------------------
  const O = faceOn(B, F, '-b', ohioB), pm = 22.1;
  O.box(pm, 0, 0.35, PL, 19.6, 11.4, CREAM, { size: 19 });
  O.box(pm, 0.35, 0.45, 15.3, 19.2, 10.6, TERRA, { size: 10 });
  for (let k = -2; k <= 2; k++) O.open(pm + k * 1.85, 1.1, 15.8, 18.6, ROUND, TERRA, 0.45);
  dress.portals.push({ ...O.spot(pm, 0.36), y: PL });
  const MY0 = 5.4, MY1 = 6.6, MO = 3.3, MW = 10.6;
  O.box(pm, 0.4, 0.4 + MO, MY0, MY1, MW, MARQUEE, { size: 12 });
  dress.marquee = { ...O.spot(pm, 0.4 + MO + 0.015), y0: MY0, y1: MY1, w: MW - 0.1 };
  for (const c of [14.2, 30.0]) {
    O.open(c, 2.4, PL + 0.4, 5.2, SHOP, W);
    awning(B, O, c, 2.8);
    for (const d of [-0.75, 0.75]) O.open(c + d, 1.0, 9.2, 13.2, ROUND, W);
    O.open(c, 1.0, 15.0, 17.2, ROUND, W);
  }
  for (let a = 12.9; a < 31.4; a += 1.45) O.box(a, 0, 0.5, TOP - 1.3, TOP - 0.7, 0.42, CORNICE, { size: 2 });
  // the west wing's and the back's windows
  for (const a of [16, 22, 28]) O.open(a, 0.9, 19.9, 21.0, ROUND, W, 0);

  // --- what the rest of the city has to know: nothing on the walk under the marquee or the awnings (lamps, props),
  // the car's outline shows under the marquee; and (city.js, once the shop fronts are planned) no scaffold up
  // through the signs, the marquee or the awnings
  const mq = [O.P(pm - MW / 2 - 1.5, 0), O.P(pm + MW / 2 + 1.5, 0), O.P(pm + MW / 2 + 1.5, MO + 0.7), O.P(pm - MW / 2 - 1.5, MO + 0.7)];
  for (const poly of [mq, ...keep, [O.P(12.4, -0.1), O.P(31.8, -0.1), O.P(31.8, 1.6), O.P(12.4, 1.6)]]) ctx.keepClear?.push({ poly });
  const xs = mq.map((p) => p[0]), zs = mq.map((p) => p[1]);
  ctx.overheads?.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: MY0, maxY: MY1, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  const [mx, mz] = O.P(pm, MO / 2);
  overhangs.push({ x: mx, z: mz, r: MW / 2 + 1 });
  ctx.dynamic?.push(casinoDress(dress));
  return { top: TOP + 1, solid: TOP, boxes: towers.map((T) => ({ ring: rect(F, T.a0, T.a1, T.b0, T.b1), top: TOWER + 7 })), overhangs };
}

export const CASINO = new Map([[CASINO_ID, { id: CASINO_ID, wall: BRICK, roof: '#6b4b3a', H: 22, noShops: true, build: casino }]]);
