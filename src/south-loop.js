// south-loop.js — the South Loop's heroes (positions / OSM footprints from the bake → map.landmarks):
//   • River City (Bertrand Goldberg) on the South Branch: the serpentine concrete block with a scalloped balcony
//     lip at every floor, stepping back in terraces near the top, and its marina along the river
//   • Dearborn Station at the foot of Printer's Row: red-brick Romanesque hall under its clock tower at Polk
//   • the Union Station power plant across the river, just north of Roosevelt: brick turbine hall and two stacks
//   • the Hilton Chicago on Michigan at Balbo: the great buff-brick E-plan block, mansard roofline and pavilions
//   • Grant Park's skate plaza and Abakanowicz's "Agora" (106 headless walking iron figures) by Michigan & Roosevelt
// Plus Printer's Row itself: the lofts along Dearborn (brick, from the bake) get striped awnings, blade signs and a
// few café tables at street level. All static geometry through the shared builder; no lights.
import { GEO, place } from './builder.js';
import { unionPowerHouse } from './union-power.js';
import { openingOn, STONE, ROUND } from './churches.js';
import { inRing, inPoly, mulberry32, SLAB_H } from './mapData.js';
import { buildIntlSchool } from './intl-school.js';

const CONCRETE = '#d9d4cf', CONCRETE_DK = '#bdb6b0', LIP = '#f1eee9', GLASS = '#6d7a92';
const BRICK = '#a9523f', BRICK_DK = '#8a4033', TRIM = '#e4d6ba', ROOF_DK = '#5d4a48';

const centroid = (ring) => { let x = 0, z = 0; for (const p of ring) { x += p[0]; z += p[1]; } return [x / ring.length, z / ring.length]; };
const bbox = (ring) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { x0, x1, z0, z1 }; };
const signedArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };

/** A band round a ring's outside (cornices, string courses, balcony lips): a ribbon, never a filled slab. `flush`: it
 *  ends at or under the wall's top, so its inner side is always inside the wall and gets no face. */
function band(B, ring, out, y0, y1, color, opts = { cast: false }, flush = false) {
  const n = ring.length, [ax, az] = ring[0], [bx, bz] = ring[1 % n], L = Math.hypot(bx - ax, bz - az) || 1;
  const leftIn = inRing((ax + bx) / 2 - ((bz - az) / L) * 0.3, (az + bz) / 2 + ((bx - ax) / L) * 0.3, ring); // is +lateral inside?
  B.sweep(ring.flat(), true, leftIn ? -out : -0.05, leftIn ? 0.05 : out, y0, y1, color, flush ? { ...opts, buried: leftIn ? 'l1' : 'l0' } : opts);
}
/** Sutherland–Hodgman: the part of a ring where f(p) ≥ 0 (f linear). */
function clipRing(ring, f) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
/** Drop points closer than `d` to the last kept one (keeps the sweeps light on 100+ point outlines). */
const thin = (ring, d) => ring.filter((p, i) => i === 0 || Math.hypot(p[0] - ring[i - 1][0], p[1] - ring[i - 1][1]) >= d || i === ring.length - 1);
/** `outer` less `inner`, for an inner ring lying wholly inside the outer one and sharing whole edges with it (both
 *  outlines from the same OSM nodes): the outer ring's own edges plus the inner ring's that aren't on the outer one
 *  (run backwards), chained into loops. Null when they don't close into the area expected (no shared vertices). */
function ringMinus(outer, inner) {
  const K = (p) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
  const O = signedArea(outer) > 0 ? outer : outer.slice().reverse(), I = signedArea(inner) > 0 ? inner : inner.slice().reverse();
  const keys = (r) => new Set(r.map((p, i) => [K(p), K(r[(i + 1) % r.length])].sort().join('|')));
  const onO = keys(O), onI = keys(I), edges = [];
  O.forEach((p, i) => { const q = O[(i + 1) % O.length]; if (!onI.has([K(p), K(q)].sort().join('|'))) edges.push([p, q]); });
  I.forEach((p, i) => { const q = I[(i + 1) % I.length]; if (!onO.has([K(p), K(q)].sort().join('|'))) edges.push([q, p]); });
  const from = new Map(), used = new Set(), loops = [];
  for (const e of edges) (from.get(K(e[0])) ?? from.set(K(e[0]), []).get(K(e[0]))).push(e);
  for (const e0 of edges) {
    if (used.has(e0)) continue;
    const loop = [];
    for (let e = e0; e && !used.has(e); e = (from.get(K(e[1])) ?? []).find((f) => !used.has(f))) { used.add(e); loop.push(e[0]); }
    if (loop.length >= 3) loops.push(loop);
  }
  const want = Math.abs(signedArea(O)) - Math.abs(signedArea(I)), got = loops.reduce((a, l) => a + signedArea(l), 0);
  return loops.length && Math.abs(got - want) < want * 0.01 ? loops : null;
}

export const SOUTH_LOOP_BUILDERS = {
  intlschool: buildIntlSchool, // the international school on 9th, its roof garden and its pitch on Wells (intl-school.js)

  // River City: the serpentine block on its podium, stepping up in terraced bands toward the middle, a scalloped
  // balcony lip along every floor, and a marina on the river.
  rivercity({ B, world, occluders, map, keepClear }, lm) {
    const rings = (lm.outlines ?? []).filter((r) => r.length >= 6).sort((a, b) => Math.abs(signedArea(a)) - Math.abs(signedArea(b)));
    if (!rings.length) return;
    const ring = rings[0], FL = 3.2; // the apartments: the smaller outline (the larger takes in the garage and atrium)
    // the garage and atrium podium: the larger outline less the apartments' (the two share the S's outer walls, and a
    // podium drawn over the whole outline put its walls on the apartments' own: they flickered through each other up
    // its three floors). It stands 15 cm over the apartments' third-floor lip, so that lip is buried in it, not flush
    // with its roof.
    const PODIUM = FL * 3 + 0.15;
    for (const r of rings.slice(1)) for (const p of ringMinus(r, ring) ?? [r]) {
      B.building({ outer: p, holes: [] }, 0, PODIUM, CONCRETE_DK, { style: 1, color: GLASS }, '#c9c3bd');
      band(B, p, 0.5, PODIUM - 0.5, PODIUM, LIP, undefined, true);
    }
    // terraced bands along the building's length (taller toward the middle), cut end to end (overlapped, their walls
    // doubled up in a strip at each step)
    const bb0 = bbox(ring), alongZ = bb0.z1 - bb0.z0 >= bb0.x1 - bb0.x0, a0 = alongZ ? bb0.z0 : bb0.x0, a1 = alongZ ? bb0.z1 : bb0.x1;
    const FLOORS = [7, 10, 13, 10, 7], nb = FLOORS.length;
    for (let k = 0; k < nb; k++) {
      const lo = k ? a0 + ((a1 - a0) * k) / nb : a0 - 1, hi = k < nb - 1 ? a0 + ((a1 - a0) * (k + 1)) / nb : a1 + 1;
      let r = clipRing(ring, (p) => (alongZ ? p[1] : p[0]) - lo);
      r = clipRing(r, (p) => hi - (alongZ ? p[1] : p[0]));
      if (r.length < 3 || Math.abs(signedArea(r)) < 30) continue;
      const H = FLOORS[k] * FL;
      B.building({ outer: r, holes: [] }, 0, FL * 2, CONCRETE_DK, { style: 1, color: GLASS }, CONCRETE_DK);
      B.building({ outer: r, holes: [] }, FL * 2, H, CONCRETE, { style: 1, color: GLASS }, '#cfc9c3');
      const rl = thin(r, 2.5);
      for (let f = 2; f <= FLOORS[k]; f++) band(B, rl, f === FLOORS[k] ? 0.9 : 0.75, f * FL - (f === FLOORS[k] ? 1.0 : 0.22), f * FL, LIP, undefined, true); // lips; a parapet on top
    }
    const H = Math.max(...FLOORS) * FL;
    for (const r of rings) world.addPolygon(r);
    const bb = bbox(ring);
    occluders.push({ minX: bb.x0, maxX: bb.x1, minY: 0, maxY: H, minZ: bb.z0, maxZ: bb.z1 });
    // the marina: a pontoon along the river edge west of the building, finger piers and a few moored boats
    const wet = (x, z) => map.water.some((w) => inPoly(x, z, w));
    let px = bb.x0 - 6;
    while (px > bb.x0 - 80 && !wet(px, (bb.z0 + bb.z1) / 2)) px -= 2;
    if (wet(px - 6, (bb.z0 + bb.z1) / 2)) {
      const x = px - 6, Y = -4.4, rng = mulberry32(31);
      const z0 = bb.z0 + 8, z1 = bb.z1 - 8;
      const ok = (zz) => wet(x, zz) && wet(x - 12, zz);
      for (let z = z0; z < z1; z += 4) if (ok(z)) B.box(x - 1.2, Y, z - 2.05, x + 1.2, Y + 0.4, z + 2.05, '#d9d3c6', { cast: false });
      for (let z = z0 + 6; z < z1 - 4; z += 14) {
        if (!ok(z)) continue;
        B.box(x - 11, Y, z - 0.6, x - 1.2, Y + 0.35, z + 0.6, '#d9d3c6', { cast: false });
        if (rng() < 0.7) { // a little cruiser alongside
          const bz = z + 4.2, hull = ['#f4f2f6', '#2f63c9', '#f4f2f6', '#c8323c'][Math.floor(rng() * 4)];
          B.box(x - 10, Y - 0.4, bz - 1.3, x - 2.5, Y + 0.6, bz + 1.3, hull);
          B.box(x - 8, Y + 0.6, bz - 0.9, x - 4.5, Y + 1.6, bz + 0.9, '#e9edf3');
        }
      }
    }
    keepClear.push({ x0: bb.x0 - 4, x1: bb.x1 + 4, z0: bb.z0 - 4, z1: bb.z1 + 4 });
  },

  // Dearborn Station (1885): the brick hall, its hipped roof, and the clock tower over the Polk St front.
  dearborn({ B, world, occluders }, lm) {
    const ring = lm.outlines?.[0];
    if (!ring) return;
    const bb = bbox(ring), H = 13;
    B.building({ outer: ring, holes: [] }, 0, H, BRICK, { style: 1, color: '#4f5a70' }, ROOF_DK);
    for (const y of [4.2, 9]) band(B, ring, 0.25, y, y + 0.45, TRIM); // stone string courses
    band(B, ring, 0.5, H - 0.6, H + 0.15, TRIM); // the cornice
    // the roof: a low hip over the hall
    const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
    B.geometry(GEO.pyramid, place(cx, H + 2.5, cz, (bb.x1 - bb.x0) * 0.98, 5, (bb.z1 - bb.z0) * 0.98), ROOF_DK);
    // the clock tower, mid-front on Polk (the north face)
    const tx = cx, tz = bb.z0 + 4.5, W = 8.5, TH = 38;
    B.box(tx - W / 2, 0, tz - W / 2, tx + W / 2, TH, tz + W / 2, BRICK);
    for (const y of [H, 22, TH - 1.2]) B.box(tx - W / 2 - 0.35, y, tz - W / 2 - 0.35, tx + W / 2 + 0.35, y + 0.6, tz + W / 2 + 0.35, TRIM, { cast: false });
    for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { // the four clock faces
      const fx = tx + nx * (W / 2 + 0.06), fz = tz + nz * (W / 2 + 0.06);
      B.geometry(GEO.cyl16, place(fx, TH - 6, fz, 2.6, 0.12, 2.6, Math.atan2(nx, nz), Math.PI / 2), '#f6f2e6', { cast: false });
      B.geometry(GEO.cyl16, place(fx + nx * 0.05, TH - 6, fz + nz * 0.05, 0.25, 0.14, 0.25, Math.atan2(nx, nz), Math.PI / 2), '#2a2630', { cast: false });
      B.obox(fx + nx * 0.08, TH - 5.2, fz + nz * 0.08, nz ? 0.14 : 0.05, 1.6, nx ? 0.14 : 0.05, 0, '#2a2630', { cast: false }); // the hands
      for (let k = 0; k < 3; k++) B.obox(tx + nx * (W / 2 + 0.05) + (nz ? (k - 1) * 2.4 : 0), 26, tz + nz * (W / 2 + 0.05) + (nx ? (k - 1) * 2.4 : 0), nz ? 1.1 : 0.06, 3.2, nx ? 1.1 : 0.06, 0, '#3a3f52', { cast: false }); // belfry openings
    }
    B.geometry(GEO.pyramid, place(tx, TH + 5, tz, W + 1.2, 10, W + 1.2), ROOF_DK); // the steep hipped cap
    B.box(tx - 0.12, TH + 10, tz - 0.12, tx + 0.12, TH + 13, tz + 0.12, '#2a2630');
    world.addPolygon(ring);
    world.addBox(tx - W / 2, tz - W / 2, tx + W / 2, tz + W / 2);
    occluders.push({ minX: bb.x0, maxX: bb.x1, minY: 0, maxY: TH + 10, minZ: Math.min(bb.z0, tz - W / 2), maxZ: bb.z1 });
    urgentCare(B, world, urgentCareDoor(lm));
  },

  // The Union Station power plant (the 1931 boiler house): brick turbine hall with tall arched windows, two stacks.
  // The power station by the rail corridor (user: the classic one, not the modern switchyard there).
  powerplant({ B, world, occluders }, lm) {
    const ring = lm.outlines?.[0];
    if (!ring) return;
    const bb = bbox(ring), top = unionPowerHouse(B, ring); // (union-power.js: after photos of the real one)
    world.addPolygon(ring);
    occluders.push({ minX: bb.x0, maxX: bb.x1, minY: 0, maxY: top, minZ: bb.z0, maxZ: bb.z1 });
  },

  // The Hilton Chicago: a buff-brick E-plan block on Michigan, mansard roofline, two little rooftop pavilions.
  hilton({ B, world, occluders, keepClear }) {
    const X0 = 40, X1 = 150, Z0 = 1408, Z1 = 1534, BUFF = '#d8c8ad', BUFF_DK = '#c4b394', MANSARD = '#6f7a86';
    const glass = { style: 1, color: '#55607a' };
    const rect = (x0, z0, x1, z1) => ({ outer: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [] });
    B.building(rect(X0, Z0, X1, Z1), 0, 30, BUFF_DK, glass, BUFF_DK); // the podium (ballrooms, lobby)
    // the tower: a spine on the alley side and three wings reaching to Michigan (the E's arms)
    const spine = [X0 + 2, Z0 + 2, X0 + 40, Z1 - 2], wings = [[Z0 + 2, Z0 + 34], [Z0 + 47, Z0 + 79], [Z1 - 34, Z1 - 2]];
    const H = 88;
    B.building(rect(...spine), 30, H, BUFF, glass, MANSARD);
    for (const [z0, z1] of wings) B.building(rect(X0 + 40, z0, X1 - 4, z1), 30, H, BUFF, glass, MANSARD);
    // cornice and the mansard roofline (a sloped band round each block) with its dormers
    const blocks = [[spine[0], spine[1], spine[2], spine[3]], ...wings.map(([z0, z1]) => [X0 + 40, z0, X1 - 4, z1])];
    for (const [x0, z0, x1, z1] of blocks) {
      B.box(x0 - 0.6, H - 1, z0 - 0.6, x1 + 0.6, H, z1 + 0.6, '#efe5d1', { cast: false });
      B.taperedBuilding((x0 + x1) / 2, (z0 + z1) / 2, 0, (x1 - x0) / 2, (z1 - z0) / 2, (x1 - x0) / 2 - 2.2, (z1 - z0) / 2 - 2.2, H, H + 6, MANSARD, { style: 0, color: MANSARD }, '#5f6874');
    }
    for (const z of [Z0 + 18, Z1 - 18]) { // the two rooftop pavilions on the Michigan wings
      B.box(X1 - 30, H + 6, z - 7, X1 - 16, H + 13, z + 7, BUFF);
      B.geometry(GEO.pyramid, place(X1 - 23, H + 16, z, 15, 6, 15), MANSARD);
    }
    // the Michigan front at street level: a coursed stone base two storeys high, arched windows along it, the long
    // canopy over the entrance (its fascia, lit soffit, tie rods), lit glass doors under it, flags over it
    B.building({ outer: [[X1, Z0 + 1], [X1 + 0.45, Z0 + 1], [X1 + 0.45, Z1 - 1], [X1, Z1 - 1]], holes: [] }, 0, 10, '#cdbfa5', { style: STONE, color: '#3a3f4c' }, '#cdbfa5');
    B.box(X1 - 0.1, 10, Z0 + 0.5, X1 + 0.85, 10.7, Z1 - 0.5, '#e6dcc6', { cast: false }); // (its cornice)
    for (let z = Z0 + 6; z < Z1 - 4; z += 7.5) if (z < Z0 + 47 || z > Z0 + 79) openingOn(B, [X1 + 0.45, z - 1.6], [X1 + 0.45, z + 1.6], [1, 0], 1.0, 8.6, ROUND, '#cdbfa5');
    const C0 = Z0 + 50, C1 = Z0 + 76, CD = 4.2, CY = 4.6;
    keepClear?.push({ x0: X1, x1: X1 + CD + 0.8, z0: C0 - 2, z1: C1 + 2 }); // (no lamp or prop under the canopy)
    B.box(X1 + 0.45, CY, C0, X1 + 0.45 + CD, CY + 1.1, C1, '#2a2630'); // the canopy
    B.box(X1 + 0.45 + CD - 0.02, CY + 0.15, C0, X1 + 0.47 + CD, CY + 0.95, C1, '#b89a5a', { cast: false }); // (its brass fascia line)
    for (let z = C0 + 1.5; z < C1 - 1; z += 3) B.face([X1 + 1, CY - 0.01, z - 0.4], [X1 + CD, CY - 0.01, z - 0.4], [X1 + CD, CY - 0.01, z + 0.4], [X1 + 1, CY - 0.01, z + 0.4], [0, -1, 0], '#f4ecd8', { cast: false, lit: '#fff1cf' });
    for (const z of [C0 + 2, (C0 + C1) / 2, C1 - 2]) B.beam(X1 + 0.45, CY + 4.2, z, X1 + 0.4 + CD, CY + 1.1, z, 0.08, '#2a2630');
    B.face([X1 + 0.47, SLAB_H, C0 + 3], [X1 + 0.47, SLAB_H, C1 - 3], [X1 + 0.47, CY - 0.4, C1 - 3], [X1 + 0.47, CY - 0.4, C0 + 3], [1, 0, 0], '#3b4150', { lit: '#f2d9a6' });
    for (let z = C0 + 3; z <= C1 - 3 + 0.01; z += 2.5) B.box(X1 + 0.47, SLAB_H, z - 0.08, X1 + 0.6, CY - 0.4, z + 0.08, '#6b5232', { cast: false });
    for (const [z, flag] of [[C0 + 4, 'us'], [(C0 + C1) / 2, 'city'], [C1 - 4, 'us']]) {
      const px = X1 + 0.45, py = 12.5, ex = px + 3.6, ey = py + 2.6;
      B.beam(px, py, z, ex, ey, z, 0.12, '#d9d6cf');
      const fy = ey - 0.2, fx = ex - 0.2; // (the flag hangs from the pole's end, out over the walk)
      if (flag === 'us') {
        for (let k = 0; k < 5; k++) B.box(fx - 0.04, fy - 1.6 + k * 0.32, z, fx + 0.04, fy - 1.6 + (k + 1) * 0.32, z + 2.4, k % 2 ? '#f2f0ea' : '#c8323c', { cast: false });
        B.box(fx - 0.05, fy - 0.64, z, fx + 0.05, fy, z + 1.0, '#2b3f7a', { cast: false });
      } else {
        B.box(fx - 0.04, fy - 1.6, z, fx + 0.04, fy, z + 2.4, '#f2f0ea', { cast: false });
        for (const y of [fy - 0.45, fy - 1.35]) B.box(fx - 0.05, y - 0.13, z, fx + 0.05, y + 0.13, z + 2.4, '#7fbfe6', { cast: false });
        for (let k = 0; k < 4; k++) B.box(fx - 0.06, fy - 0.95, z + 0.4 + k * 0.5, fx + 0.06, fy - 0.75, z + 0.6 + k * 0.5, '#d5262d', { cast: false });
      }
    }
    world.addBox(X0, Z0, X1, Z1);
    occluders.push({ minX: X0, maxX: X1, minY: 0, maxY: H + 16, minZ: Z0, maxZ: Z1 });
  },

  // Grant Park's skate plaza: a concrete pad with quarter pipes, a funbox, ledges, a rail and a small bowl.
  skatepark({ B, world, keepClear }, lm) {
    const { x, z } = lm, W = 34, L = 92, y0 = 0.36, CON = '#cfcad6', CON_DK = '#b3adbf', COP = '#8b8899';
    B.box(x - W / 2, 0.25, z - L / 2, x + W / 2, y0, z + L / 2, CON, { cast: false });
    // quarter pipes at both ends (tilted slabs on a back wall)
    for (const s of [-1, 1]) {
      const ez = z + s * (L / 2 - 3);
      B.mbox(place(x, y0 + 1.1, ez - s * 1.4, 1, 1, 1, 0, s * 0.62), W - 6, 0.5, 4.4, CON_DK);
      B.box(x - W / 2 + 3, y0, ez - 0.5, x + W / 2 - 3, y0 + 2.6, ez + 0.5 * s + 0.5, CON_DK);
      B.box(x - W / 2 + 3, y0 + 2.6, ez - 0.25, x + W / 2 - 3, y0 + 2.75, ez + 0.25, COP);
      world.addBox(x - W / 2 + 3, Math.min(ez, ez - s * 3.6), x + W / 2 - 3, Math.max(ez, ez - s * 3.6));
    }
    // the funbox: a flat-topped block with ramps either side
    B.box(x - 4, y0, z - 12, x + 4, y0 + 1, z - 4, CON_DK);
    for (const s of [-1, 1]) B.mbox(place(x, y0 + 0.45, z - 8 + s * 6, 1, 1, 1, 0, -s * 0.25), 8, 0.3, 4.2, CON);
    world.addBox(x - 4, z - 16, x + 4, z);
    // ledges and a rail
    B.box(x - 12, y0, z + 4, x - 10.6, y0 + 0.55, z + 20, CON_DK);
    B.box(x - 12.05, y0 + 0.55, z + 4, x - 10.55, y0 + 0.62, z + 20, COP);
    world.addBox(x - 12, z + 4, x - 10.6, z + 20);
    B.box(x + 10.9, y0 + 0.75, z + 6, x + 11.1, y0 + 0.82, z + 22, '#d6d2e0');
    for (const pz of [z + 7, z + 21]) B.box(x + 10.95, y0, pz - 0.06, x + 11.05, y0 + 0.78, pz + 0.06, '#d6d2e0');
    // a small bowl: a ring of low curved walls
    const bz = z + 30, R = 6.5;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, wx = x + Math.cos(a) * R, wz = bz + Math.sin(a) * R;
      B.obox(wx, y0 + 0.6, wz, 3.2, 1.2, 0.5, -a + Math.PI / 2, CON_DK);
      B.obox(wx, y0 + 1.25, wz, 3.2, 0.12, 0.6, -a + Math.PI / 2, COP, { cast: false });
    }
    world.addCircle(x, bz, R + 0.5);
    // a splash of graffiti colour on the quarter-pipe backs
    for (const [dx, c] of [[-9, '#e85a8a'], [0, '#3fa7d6'], [9, '#f2c94c']]) B.box(x + dx - 3, y0 + 0.6, z - L / 2 + 2.45, x + dx + 3, y0 + 2.2, z - L / 2 + 2.5, c, { cast: false });
    keepClear.push({ x0: x - W / 2 - 2, x1: x + W / 2 + 2, z0: z - L / 2 - 2, z1: z + L / 2 + 2 });
  },

  // "Agora": 106 headless, armless cast-iron figures walking every which way across a gravel field.
  agora({ B, world, keepClear }, lm) {
    const { x, z } = lm, W = 54, D = 42, rng = mulberry32(106), y0 = 0.36;
    B.box(x - W / 2, 0.25, z - D / 2, x + W / 2, y0, z + D / 2, '#c9b8a3', { cast: false }); // the gravel
    const IRON = '#6e4a3c', IRON_DK = '#573a30';
    const placed = [];
    for (let n = 0, tries = 0; n < 106 && tries < 4000; tries++) {
      const px = x + (rng() - 0.5) * (W - 3), pz = z + (rng() - 0.5) * (D - 3);
      if (placed.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 2.2)) continue;
      placed.push([px, pz]);
      n++;
      const rot = rng() * Math.PI * 2, fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx, s = 0.95 + rng() * 0.1;
      // mid-stride legs (one forward, one back), the hollow trunk shell leaning a touch forward
      for (const [side, step] of [[-1, 0.28], [1, -0.28]]) {
        const lx = px + rx * side * 0.16 + fx * step, lz = pz + rz * side * 0.16 + fz * step;
        B.mbox(place(lx, y0 + 0.62 * s, lz, 1, 1, 1, rot, -step * 0.55), 0.26, 1.24 * s, 0.3, IRON_DK);
      }
      B.mbox(place(px + fx * 0.05, y0 + 1.75 * s, pz + fz * 0.05, 1, 1, 1, rot, 0.06), 0.62, 1.15 * s, 0.34, IRON);
      B.mbox(place(px + fx * 0.07, y0 + 2.4 * s, pz + fz * 0.07, 1, 1, 1, rot, 0.06), 0.46, 0.22, 0.28, IRON); // the open neck
      world.addCircle(px, pz, 0.45);
    }
    keepClear.push({ x0: x - W / 2, x1: x + W / 2, z0: z - D / 2, z1: z + D / 2 });
  },
};

/**
 * Dearborn Station's Polk front: the west-most and east-most of its north-facing walls (outline edges ≥ 8 m), each
 * { ax, az, bx, bz, tx, tz, nx, nz, L, mx, mz } — (nx, nz) out to Polk. The west bay holds South Loop Medical's
 * emergency entrance (modes/medevac.js), the east bay the bar with its patio (street-dining.js).
 */
export function stationFront(lm) {
  const ring = lm?.outlines?.[0];
  if (!ring) return null;
  const walls = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 8) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = tz, nz = -tx;
    if (inRing(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; } // outward
    if (nz > -0.9) continue; // facing Polk (north)
    walls.push({ ax, az, bx, bz, tx, tz, nx, nz, L, mx, mz });
  }
  if (!walls.length) return null;
  walls.sort((p, q) => p.mx - q.mx);
  return { west: walls[0], east: walls[walls.length - 1] };
}

/** South Loop Medical's entrance: the middle of the station's west bay on Polk, { x, z } on the wall, (nx, nz) out of it,
 *  (tx, tz) along it. modes/medevac.js sends its hospital crew out of this door. */
export function urgentCareDoor(lm) {
  const w = stationFront(lm)?.west;
  return w ? { x: w.mx, z: w.mz, nx: w.nx, nz: w.nz, tx: w.tx, tz: w.tz } : null;
}

/**
 * The urgent care's entrance in the station's west bay (after the real one, user's photo 2026-12-19 — no names, no
 * crosses): burgundy double doors under a fanlight in a round stone arch, and over the sidewalk a black Victorian iron
 * canopy on two slim posts — arched ironwork under its front edge, lattice down its ends, a glass top —
 * with a white sign box standing on it (a plain lettering bar; it glows after dark, as do the fanlight and the canopy's
 * downlights). Part of the station: there in every mode, merged into the static city.
 */
function urgentCare(B, world, D) {
  if (!D) return;
  const Y0 = SLAB_H, IRON = '#2a2d35', GLASS = '#3d4558', WARM = '#ffd9a0', DOOR = '#7b2732', DOOR_DK = '#5c1d26';
  const rot = Math.atan2(D.nx, D.nz);
  const P = (a, l) => [D.x + D.tx * a + D.nx * l, D.z + D.tz * a + D.nz * l]; // a along the wall, l out of it
  const box = (a, l, y, sa, sy, sl, color, opts) => { const [x, z] = P(a, l); B.obox(x, y, z, sa, sy, sl, rot, color, opts); };
  const beam = (a0, l0, y0, a1, l1, y1, w, color = IRON) => { const [x0, z0] = P(a0, l0), [x1, z1] = P(a1, l1); B.beam(x0, y0, z0, x1, y1, z1, w, color); };
  // the doorway: a dark reveal, the double doors with tall glass lites, the fanlight over them, the round stone arch
  // (under the station's stone string course)
  const R = 1.3, SPRING = Y0 + 2.45;
  box(0, 0.04, (Y0 + SPRING) / 2, 2 * R, SPRING - Y0, 0.08, '#24262e');
  for (const s of [-1, 1]) {
    box(s * 0.6, 0.1, Y0 + 1.2, 1.12, 2.4, 0.06, DOOR);
    box(s * 0.6, 0.14, Y0 + 1.5, 0.5, 1.3, 0.03, GLASS, { lit: WARM });
    box(s * 0.6, 0.14, Y0 + 0.45, 0.8, 0.5, 0.03, DOOR_DK, { cast: false });
  }
  const [fx, fz] = P(0, 0.09);
  B.geometry(GEO.cyl16, place(fx, SPRING, fz, R - 0.12, 0.06, R - 0.12, rot, Math.PI / 2), GLASS, { lit: WARM });
  box(0, 0.12, SPRING, 2 * R, 0.12, 0.08, IRON, { cast: false }); // the fanlight's transom bar
  for (const s of [-1, 1]) box(s * R, 0.12, (Y0 + SPRING) / 2, 0.3, SPRING - Y0, 0.24, TRIM); // the jambs
  for (let k = 0; k < 9; k++) { // the arch
    const p = (k / 9) * Math.PI, q = ((k + 1) / 9) * Math.PI;
    beam(Math.cos(p) * R, 0.12, SPRING + Math.sin(p) * R, Math.cos(q) * R, 0.12, SPRING + Math.sin(q) * R, 0.3, TRIM);
  }
  // the iron canopy: a glass-topped roof meeting the wall at the string course, a fascia, two posts at the front
  const CW = 6.2, CD = 3.4, TOP = Y0 + 4.45, PA = CW / 2 - 0.2, PL = CD - 0.15;
  box(0, CD / 2, TOP, CW, 0.14, CD, IRON);
  box(0, CD / 2 + 0.05, TOP + 0.09, CW - 0.4, 0.04, CD - 0.5, '#9fb3c4', { cast: false });
  box(0, CD - 0.05, TOP - 0.12, CW, 0.34, 0.1, IRON);
  for (const s of [-1, 1]) {
    const [x, z] = P(s * PA, PL);
    B.box(x - 0.08, Y0, z - 0.08, x + 0.08, TOP, z + 0.08, IRON);
    B.box(x - 0.16, Y0, z - 0.16, x + 0.16, Y0 + 0.3, z + 0.16, IRON); // its base
    B.geometry(GEO.cyl8, place(x, TOP + 0.12, z, 0.12, 0.2, 0.12), IRON); // a finial cap
    world.addCircle(x, z, 0.2);
    // the end: a bottom chord from the wall to the post, zig-zag lattice up to the roof
    const LO = TOP - 0.85;
    beam(s * PA, 0.05, LO, s * PA, PL, LO, 0.08);
    for (let k = 0; k < 4; k++) {
      const l0 = 0.05 + (k / 4) * (PL - 0.05), l1 = 0.05 + ((k + 1) / 4) * (PL - 0.05);
      beam(s * PA, l0, k % 2 ? TOP - 0.08 : LO, s * PA, l1, k % 2 ? LO : TOP - 0.08, 0.05);
    }
  }
  // the shallow arch of ironwork under the front edge, post to post, with its little hangers
  const ARCH = 9;
  for (let k = 0; k < ARCH; k++) {
    const s0 = k / ARCH, s1 = (k + 1) / ARCH, y = (s) => TOP - 0.85 + 0.55 * Math.sin(Math.PI * s);
    beam(-PA + 2 * PA * s0, PL, y(s0), -PA + 2 * PA * s1, PL, y(s1), 0.07);
    if (k) beam(-PA + 2 * PA * s0, PL, y(s0), -PA + 2 * PA * s0, PL, TOP - 0.3, 0.035);
  }
  for (const a of [-1.4, 1.4]) box(a, CD / 2, TOP - 0.1, 0.7, 0.05, 0.35, '#fff3d6', { lit: WARM }); // downlights
  // the sign box standing on the canopy's front edge: white, lit after dark, a plain dark lettering bar
  box(0, CD - 0.3, TOP + 0.55, CW - 1.4, 0.85, 0.22, '#f4f4f0', { lit: '#fff6e0' });
  box(0, CD - 0.18, TOP + 0.55, (CW - 1.4) * 0.62, 0.2, 0.03, '#3b3f4f', { cast: false });
  for (const s of [-1, 1]) box(s * (CW / 2 - 1.2), CD - 0.3, TOP + 0.12, 0.08, 0.14, 0.08, IRON); // its feet
}

/**
 * Printer's Row: a few café tables along the Dearborn St fronts. (The fronts themselves — windows, awnings, blade
 * signs — are shopfronts.js's, with the rest of the city's shops and restaurants: these buildings carry `pr`.)
 */
export function buildPrintersRow(ctx) {
  const { map, B, world } = ctx;
  const dear = map.edges.filter((e) => /\bDearborn St\b/.test(e.name ?? '') && e.pts.some(([, z]) => z > 1230 && z < 1530));
  if (!dear.length) return 0;
  const xAt = (z) => { // Dearborn's centreline x at z
    let best = null, bd = Infinity;
    for (const e of dear) for (const [px, pz] of e.pts) { const d = Math.abs(pz - z); if (d < bd) { bd = d; best = px; } }
    return best;
  };
  const rng = mulberry32(1871);
  let n = 0;
  for (const bld of map.buildings) {
    if (!bld.pr) continue;
    const ring = bld.o, [cx, cz] = centroid(ring), sx = xAt(cz);
    if (sx == null) continue;
    const side = cx < sx ? 1 : -1; // the face toward Dearborn looks +x (west side of the street) or −x
    // the ring's edge most nearly facing the street
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 8 || Math.abs(bz - az) < L * 0.7) continue; // a north–south edge
      const mx = (ax + bx) / 2;
      if (!best || (mx - cx) * side > (best.mx - cx) * side) best = { ax, az, bx, bz, L, mx };
    }
    if (!best) continue;
    const z0 = Math.min(best.az, best.bz), z1 = Math.max(best.az, best.bz), fx = (best.ax + best.bx) / 2 + side * 0.05;
    rng(); // (the draw that picked its old awning colours: the tables stay where they were)
    // a couple of café tables on the sidewalk in front, where there's room
    for (let z = z0 + 5; z < z1 - 3; z += 9) {
      if (rng() < 0.45) continue;
      const tx = fx + side * 2.2, tz = z + rng() * 2;
      if (!ctx.onSidewalk(tx, tz, 0.9)) continue;
      B.geometry(GEO.cyl8, place(tx, 1.0, tz, 0.4, 0.05, 0.4), '#f1ece2');
      B.box(tx - 0.04, 0.25, tz - 0.04, tx + 0.04, 1.0, tz + 0.04, '#2a2630', { cast: false });
      for (const dz of [-0.6, 0.6]) B.box(tx - 0.18, 0.25, tz + dz - 0.18, tx + 0.18, 0.7, tz + dz + 0.18, '#3a3f52', { cast: false });
      world.addCircle(tx, tz, 0.6);
      n++;
      if (!(ctx.chatter ?? []).some((c) => Math.hypot(c.x - tx, c.z - tz) < 25)) ctx.chatter?.push({ x: tx, z: tz, r0: 8, r1: 40, size: 0.25 }); // the diners' chatter
    }
  }
  return n;
}

// --- Dearborn Park: the walled-in community behind Dearborn Station ---------------------------------------------
// A continuous brick wall (user spec) runs round the superblock behind the station: down Clark St from Polk,
// along Roosevelt to State, up State to Polk with its one opening at 9th St, and back along Polk, where the only
// ways in are the streets either side of the station — Plymouth Ct, and the drive north of S Park Terrace by the
// Ferd Kramer garden. The station itself fronts Polk unwalled (it is the gateway; its forecourt holds the South
// Loop Medical bay). The wall stands on the sidewalk a couple of metres in from the curb, wherever a building
// leaves room; it never touches the roads, so traffic, the GPS and the missions are unchanged.
const DP = {
  corners: [[-362, 1499], [-114, 1494], [-110, 2036], [-354, 2040]], // Clark & Polk, State & Polk, State & Roosevelt, Clark & Roosevelt
  streets: /\b(Polk|Clark|Roosevelt|State)\b/,
  // openings on the Polk side (x ranges): the drive north of S Park Terrace, the station's frontage up to Plymouth
  open: [[-288.5, -201.5]],
  inset: 2.2, H: 2.1,
};
/** Distance from (x, z) to segment a→b, and the parameter along it. */
const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

export function buildDearbornParkWall(ctx) {
  const { map, B, world, keepClear } = ctx;
  const dsSt = map.landmarks?.find((l) => l.kind === 'dearborn');
  if (!dsSt) return null;
  // the perimeter streets' segments near the superblock
  const segs = [];
  for (const e of map.edges) {
    if (!DP.streets.test(e.name ?? '') || e.minor) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      if (Math.max(ax, bx) < -400 || Math.min(ax, bx) > -80 || Math.max(az, bz) < 1470 || Math.min(az, bz) > 2070) continue;
      segs.push([ax, az, bx, bz, e.w / 2]);
    }
  }
  const facesStreet = (mx, mz, ux, uz) => segs.some(([ax, az, bx, bz, hw]) => {
    const L = Math.hypot(bx - ax, bz - az) || 1;
    return Math.abs(((bx - ax) * ux + (bz - az) * uz) / L) > 0.8 && segDist(mx, mz, ax, az, bx, bz) < hw + 1.2;
  });
  const rings = [...map.buildings.map((b) => b.o), ...(map.landmarks ?? []).flatMap((l) => l.outlines ?? [])]
    .filter((o) => o.some(([x, z]) => x > -400 && x < -80 && z > 1470 && z < 2070));
  const inBuilding = (x, z, r) => rings.some((o) => inRing(x, z, o) || [[r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => inRing(x + dx, z + dz, o)));
  const open = (x, z) => z < 1530 && DP.open.some(([a, b]) => x > a && x < b);
  // walk every block inside the superblock; along each edge that faces a perimeter street, step in from the curb
  const runs = [];
  for (const blk of map.blocks) {
    const ring = blk.outer;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= ring.length; cz /= ring.length;
    if (!inRing(cx, cz, DP.corners)) continue;
    let run = [];
    const flush = () => { if (run.length >= 2) runs.push(run); run = []; };
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      let nx = -uz, nz = ux; // a normal; turned to point into the block
      if (!inPoly((ax + bx) / 2 + nx * 0.6, (az + bz) / 2 + nz * 0.6, blk)) { nx = -nx; nz = -nz; }
      if (!facesStreet((ax + bx) / 2, (az + bz) / 2, ux, uz)) { flush(); continue; }
      for (let s = 0; s < L; s += 2) {
        const x = ax + ux * s, z = az + uz * s;
        // in from the curb by the inset, or less where a building stands close (never closer than 0.9 m)
        let d = DP.inset;
        while (d > 0.9 && inBuilding(x + nx * d, z + nz * d, 0.5)) d -= 0.3;
        const px = x + nx * d, pz = z + nz * d;
        if (inBuilding(px, pz, 0.35) || open(px, pz) || !inPoly(px, pz, blk)) { flush(); continue; }
        run.push([px, pz]);
      }
    }
    flush();
  }
  // down Clark, S Park Terrace runs hard against the curb for a block (the two streets' asphalt meets): there the
  // wall threads between them, midway from Clark's outer lane to Park Terrace's (traffic keeps its lanes)
  const clark = map.edges.filter((e) => /\bClark\b/.test(e.name ?? '') && e.w >= 10), pt = map.edges.find((e) => /Park Terrace/.test(e.name ?? '') && e.pts.some(([x, z]) => x < -330 && z > 1850));
  const xAt = (e, z) => { for (let i = 1; i < e.pts.length; i++) { const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i]; if ((az - z) * (bz - z) <= 0 && az !== bz) return ax + ((bx - ax) * (z - az)) / (bz - az); } return null; };
  const lanes = (e) => (e.one ? Array.from({ length: Math.max(1, e.lanes) }, (_, i) => (i - (Math.max(1, e.lanes) - 1) / 2) * Math.min(3.7, e.w / Math.max(1, e.lanes))) : [-1, 1].map((sd) => sd * 0.5 * Math.min(3.7, e.w / 2 / Math.max(1, Math.floor(e.lanes / 2)))));
  if (pt) {
    const thread = [];
    for (let z = 1832; z <= 1916; z += 4) {
      const xp = xAt(pt, Math.min(z, 1905)), cs = clark.map((e) => [e, xAt(e, z)]).filter(([, x]) => x != null).sort((a, b) => b[1] - a[1])[0];
      if (xp == null || !cs) continue;
      const [ce, xc] = cs, left = xc + Math.max(...lanes(ce)) + 1.0, right = xp + Math.min(...lanes(pt)) - 1.0;
      thread.push([(left + right) / 2, z]);
    }
    if (thread.length >= 2) runs.push(thread);
  }
  // runs whose ends nearly meet join up (a street stub on the far side of State clipped the sidewalk; the
  // corners): the real openings are all much wider
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < runs.length && !joined; i++) for (let j = i + 1; j < runs.length && !joined; j++) {
      const a = runs[i], b = runs[j];
      for (const [ra, rb] of [[false, false], [false, true], [true, false], [true, true]]) {
        const A = ra ? a.slice().reverse() : a, Bq = rb ? b.slice().reverse() : b;
        const [ex, ez] = A[A.length - 1], [sx, sz] = Bq[0];
        if (Math.hypot(ex - sx, ez - sz) > 14 || open((ex + sx) / 2, (ez + sz) / 2)) continue;
        runs[i] = [...A, ...Bq];
        runs.splice(j, 1);
        joined = true;
        break;
      }
    }
  }
  // the wall itself: brick between piers, a stone coping, a pier at every end and corner
  const BR = '#9b4a3a', BR_DK = '#7e3c30', CAP = '#e4d6ba', T = 0.4, H = DP.H;
  let length = 0, piers = 0;
  for (const run of runs) {
    // drop near-duplicate points, keep corners crisp
    const pts = run.filter((p, i) => i === 0 || Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) > 0.5);
    if (pts.length < 2) continue;
    const flat = pts.flat();
    B.sweep(flat, false, -T / 2, T / 2, 0, H, BR);
    B.sweep(flat, false, -T / 2 - 0.08, T / 2 + 0.08, H, H + 0.14, CAP, { cast: false });
    let acc = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const corner = i > 0 && i < pts.length - 1 && (() => {
        const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
        const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
        return Math.abs(u[0] * v[1] - u[1] * v[0]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1) > 0.35;
      })();
      if (i === 0 || i === pts.length - 1 || corner || acc >= 8) {
        const [x, z] = pts[i];
        B.box(x - 0.36, 0, z - 0.36, x + 0.36, H + 0.35, z + 0.36, BR_DK);
        B.box(x - 0.44, H + 0.35, z - 0.44, x + 0.44, H + 0.5, z + 0.44, CAP, { cast: false });
        piers++;
        acc = 0;
      }
    }
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / L) * (T / 2 + 0.05), nz = ((bx - ax) / L) * (T / 2 + 0.05);
      const it = world.addPolygon([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]], 'tall');
      if (it) it.wall = true; // (a patient or a fare is never put on the far side of it: collision.js crosses)
      keepClear.push({ poly: [[ax + nx * 3, az + nz * 3], [bx + nx * 3, bz + nz * 3], [bx - nx * 3, bz - nz * 3], [ax - nx * 3, az - nz * 3]] }); // no lamp or hydrant in it
      length += L;
    }
  }
  return { runs: runs.length, length: Math.round(length), piers };
}
