// south-loop.js — the South Loop's heroes (positions / OSM footprints from the bake → map.landmarks):
//   • River City (Bertrand Goldberg) on the South Branch: the serpentine concrete block with a scalloped balcony
//     lip at every floor, stepping back in terraces near the top, and its marina along the river
//   • Dearborn Station at the foot of Printer's Row: red-brick Romanesque hall under its clock tower at Polk
//   • the Union Station power plant across the river: brick turbine hall, two stacks and a fenced transformer yard
//   • the Hilton Chicago on Michigan at Balbo: the great buff-brick E-plan block, mansard roofline and pavilions
//   • Grant Park's skate plaza and Abakanowicz's "Agora" (106 headless walking iron figures) by Michigan & Roosevelt
// Plus Printer's Row itself: the lofts along Dearborn (brick, from the bake) get striped awnings, blade signs and a
// few café tables at street level. All static geometry through the shared builder; no lights.
import { GEO, place } from './builder.js';
import { inRing, inPoly, mulberry32 } from './mapData.js';

const CONCRETE = '#d9d4cf', CONCRETE_DK = '#bdb6b0', LIP = '#f1eee9', GLASS = '#6d7a92';
const BRICK = '#a9523f', BRICK_DK = '#8a4033', TRIM = '#e4d6ba', ROOF_DK = '#5d4a48';

const centroid = (ring) => { let x = 0, z = 0; for (const p of ring) { x += p[0]; z += p[1]; } return [x / ring.length, z / ring.length]; };
const bbox = (ring) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { x0, x1, z0, z1 }; };
const signedArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };

/** A band round a ring's outside (cornices, string courses, balcony lips): a ribbon, never a filled slab. */
function band(B, ring, out, y0, y1, color, opts = { cast: false }) {
  const n = ring.length, [ax, az] = ring[0], [bx, bz] = ring[1 % n], L = Math.hypot(bx - ax, bz - az) || 1;
  const leftIn = inRing((ax + bx) / 2 - ((bz - az) / L) * 0.3, (az + bz) / 2 + ((bx - ax) / L) * 0.3, ring); // is +lateral inside?
  B.sweep(ring.flat(), true, leftIn ? -out : -0.05, leftIn ? 0.05 : out, y0, y1, color, opts);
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

export const SOUTH_LOOP_BUILDERS = {
  // River City: the serpentine block on its podium, stepping up in terraced bands toward the middle, a scalloped
  // balcony lip along every floor, and a marina on the river.
  rivercity({ B, world, occluders, map, keepClear }, lm) {
    const rings = (lm.outlines ?? []).filter((r) => r.length >= 6).sort((a, b) => Math.abs(signedArea(a)) - Math.abs(signedArea(b)));
    if (!rings.length) return;
    const ring = rings[0], FL = 3.2; // the apartments: the smaller outline (the larger takes in the garage and atrium)
    for (const r of rings.slice(1)) { B.building({ outer: r, holes: [] }, 0, FL * 3, CONCRETE_DK, { style: 1, color: GLASS }, '#c9c3bd'); band(B, r, 0.5, FL * 3 - 0.5, FL * 3, LIP); }
    // terraced bands along the building's length (taller toward the middle)
    const bb0 = bbox(ring), alongZ = bb0.z1 - bb0.z0 >= bb0.x1 - bb0.x0, a0 = alongZ ? bb0.z0 : bb0.x0, a1 = alongZ ? bb0.z1 : bb0.x1;
    const FLOORS = [7, 10, 13, 10, 7], nb = FLOORS.length;
    for (let k = 0; k < nb; k++) {
      const lo = a0 + ((a1 - a0) * k) / nb - 0.05, hi = a0 + ((a1 - a0) * (k + 1)) / nb + 0.05;
      let r = clipRing(ring, (p) => (alongZ ? p[1] : p[0]) - lo);
      r = clipRing(r, (p) => hi - (alongZ ? p[1] : p[0]));
      if (r.length < 3 || Math.abs(signedArea(r)) < 30) continue;
      const H = FLOORS[k] * FL;
      B.building({ outer: r, holes: [] }, 0, FL * 2, CONCRETE_DK, { style: 1, color: GLASS }, CONCRETE_DK);
      B.building({ outer: r, holes: [] }, FL * 2, H, CONCRETE, { style: 1, color: GLASS }, '#cfc9c3');
      const rl = thin(r, 2.5);
      for (let f = 2; f <= FLOORS[k]; f++) band(B, rl, f === FLOORS[k] ? 0.9 : 0.75, f * FL - (f === FLOORS[k] ? 1.0 : 0.22), f * FL, LIP); // lips; a parapet on top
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
  },

  // The Union Station power plant: brick turbine hall with tall arched windows, two stacks, a transformer yard.
  powerplant({ B, world, occluders, map, insideBuilding }, lm) {
    const ring = lm.outlines?.[0];
    if (!ring) return;
    const bb = bbox(ring), H = 24;
    B.building({ outer: ring, holes: [] }, 0, H, '#9c5a45', { style: 1, color: '#3f4658' }, '#6d5550');
    band(B, ring, 0.5, H - 0.7, H + 0.15, '#d8c7a9');
    // tall arched windows down the long sides
    const long = bb.z1 - bb.z0 > bb.x1 - bb.x0;
    for (let a = 4; a < (long ? bb.z1 - bb.z0 : bb.x1 - bb.x0) - 3; a += 5.5) for (const sd of [0, 1]) {
      const wx = long ? (sd ? bb.x1 + 0.06 : bb.x0 - 0.06) : bb.x0 + a, wz = long ? bb.z0 + a : sd ? bb.z1 + 0.06 : bb.z0 - 0.06;
      B.box(wx - (long ? 0.05 : 1.1), 5, wz - (long ? 1.1 : 0.05), wx + (long ? 0.05 : 1.1), 17, wz + (long ? 1.1 : 0.05), '#3f4658', { cast: false });
      B.geometry(GEO.cyl8, place(wx, 17, wz, 1.1, long ? 0.1 : 0.1, 1.1, long ? Math.PI / 2 : 0, Math.PI / 2), '#3f4658', { cast: false });
    }
    // the stacks (a little apart at the inland end), banded near the top
    const [cx, cz] = centroid(ring);
    for (const k of [-1, 1]) {
      const sx = cx + (long ? 0 : k * 7), sz = cz + (long ? k * 7 : 0);
      B.geometry(GEO.cyl16, place(sx, 30, sz, 2.4, 60, 2.4), '#8f5544');
      B.geometry(GEO.cyl16, place(sx, 56, sz, 2.6, 1.2, 2.6), '#d8c7a9');
      B.geometry(GEO.cyl16, place(sx, 60.2, sz, 2.5, 0.6, 2.5), '#3a3436');
    }
    world.addPolygon(ring);
    occluders.push({ minX: bb.x0, maxX: bb.x1, minY: 0, maxY: 61, minZ: bb.z0, maxZ: bb.z1 });
    // the transformer yard: the first free patch beside the hall (dry, clear of tracks, streets and buildings)
    const wet = (x, z) => map.water.some((w) => inPoly(x, z, w));
    const nearRail = (x, z) => (map.rails ?? []).some((r) => r.pts.some(([px, pz]) => Math.abs(px - x) < 14 && Math.abs(pz - z) < 14));
    const nearRoad = (x, z) => map.edges.some((e) => !e.minor && e.pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < e.w / 2 + 12));
    const W = 26, D = 18;
    const cands = [[bb.x1 + 4 + W / 2, cz], [cx, bb.z0 - 4 - D / 2], [cx, bb.z1 + 4 + D / 2], [bb.x0 - 4 - W / 2, cz]];
    const spot = cands.find(([x, z]) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].every(([a, c]) => {
      const px = x + (a * W) / 2, pz = z + (c * D) / 2;
      return !wet(px, pz) && !nearRail(px, pz) && !insideBuilding(px, pz, 1) && !nearRoad(px, pz);
    }));
    if (spot) {
      const [x, z] = spot;
      B.box(x - W / 2, 0.25, z - D / 2, x + W / 2, 0.32, z + D / 2, '#b9b2a6', { cast: false }); // the gravel
      for (let k = 0; k < 3; k++) { // transformers: grey boxes with radiator fins and bushings
        const tx = x - W / 2 + 5 + k * 8, tz = z;
        B.box(tx - 1.8, 0.3, tz - 1.4, tx + 1.8, 3.2, tz + 1.4, '#8d93a0');
        for (const f of [-1.2, -0.4, 0.4, 1.2]) B.box(tx + f - 0.12, 0.6, tz - 1.9, tx + f + 0.12, 2.8, tz + 1.9, '#7c8290');
        for (const f of [-1, 0, 1]) B.box(tx + f - 0.1, 3.2, tz - 0.1, tx + f + 0.1, 4.6, tz + 0.1, '#c9a76f');
      }
      for (const sx of [-1, 1]) for (const k of [0, 1]) B.box(x + sx * (W / 2 - 1) - 0.15, 0.3, z - D / 2 + 2 + k * (D - 4) - 0.15, x + sx * (W / 2 - 1) + 0.15, 9, z - D / 2 + 2 + k * (D - 4) + 0.15, '#6c7280'); // gantry posts
      for (const k of [0, 1]) B.box(x - W / 2 + 1, 8.7, z - D / 2 + 2 + k * (D - 4) - 0.15, x + W / 2 - 1, 9, z - D / 2 + 2 + k * (D - 4) + 0.15, '#6c7280');
      // the chain-link fence round it
      for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
        B.beam(x + (ax * W) / 2, 2.2, z + (az * D) / 2, x + (bx * W) / 2, 2.2, z + (bz * D) / 2, 0.06, '#8b8899', { cast: false });
        const L = Math.hypot(((bx - ax) * W) / 2, ((bz - az) * D) / 2);
        for (let s = 0; s <= L; s += 3) { const t = s / L, px = x + ((ax + (bx - ax) * t) * W) / 2, pz = z + ((az + (bz - az) * t) * D) / 2; B.box(px - 0.05, 0.25, pz - 0.05, px + 0.05, 2.3, pz + 0.05, '#8b8899', { cast: false }); }
      }
      world.addBox(x - W / 2, z - D / 2, x + W / 2, z + D / 2);
    }
  },

  // The Hilton Chicago: a buff-brick E-plan block on Michigan, mansard roofline, two little rooftop pavilions.
  hilton({ B, world, occluders }) {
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
    B.box(X1 - 0.2, 4, Z0 + 50, X1 + 3.5, 4.6, Z0 + 76, '#2a2630'); // the Michigan Ave canopy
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

/** Printer's Row: striped awnings, blade signs and a few café tables along the Dearborn St fronts. */
export function buildPrintersRow(ctx) {
  const { map, B, world } = ctx;
  const dear = map.edges.filter((e) => /\bDearborn St\b/.test(e.name ?? '') && e.pts.some(([, z]) => z > 1230 && z < 1530));
  if (!dear.length) return 0;
  const xAt = (z) => { // Dearborn's centreline x at z
    let best = null, bd = Infinity;
    for (const e of dear) for (const [px, pz] of e.pts) { const d = Math.abs(pz - z); if (d < bd) { bd = d; best = px; } }
    return best;
  };
  const AWN = [['#2f6b4a', '#f1ece2'], ['#8c2f3a', '#f1ece2'], ['#1f3f6e', '#f1ece2'], ['#c8862a', '#3a2a24']];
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
    const [c0, c1] = AWN[Math.floor(rng() * AWN.length)];
    // storefront awnings in bays (stripes), with the shop's sign board above
    for (let z = z0 + 2; z < z1 - 4; z += 7) {
      const za = z, zb = Math.min(z1 - 1.5, z + 5.5);
      for (let k = 0, zz = za; zz < zb - 0.01; k++, zz += 0.9) B.mbox(place(fx + side * 0.9, 3.35, Math.min(zb, zz + 0.45), 1, 1, 1, 0, 0, -side * 0.42), 1.9, 0.08, Math.min(0.9, zb - zz), k % 2 ? c1 : c0, { cast: false });
      B.box(Math.min(fx, fx + side * 0.12), 4.1, za + 0.5, Math.max(fx, fx + side * 0.12), 4.8, zb - 0.5, '#2a2630', { cast: false });
    }
    // a blade sign at the corner of the frontage
    const bz = z0 + 3;
    B.box(Math.min(fx, fx + side * 1.6), 5.2, bz - 0.06, Math.max(fx, fx + side * 1.6), 7.4, bz + 0.06, c0);
    B.box(Math.min(fx, fx + side * 1.4), 5.4, bz - 0.08, Math.max(fx, fx + side * 1.4), 7.2, bz + 0.08, '#f4efe2', { cast: false });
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
      if (!(ctx.chatter ?? []).some((c) => Math.hypot(c.x - tx, c.z - tz) < 25)) ctx.chatter?.push({ x: tx, z: tz, r0: 8, r1: 40 }); // the diners' chatter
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

// --- the ComEd Taylor St substation: the power station on the rail corridor, between the Amtrak yard and the
// river, from Polk St down toward Taylor and Roosevelt (OSM way 95357393, power=substation, 138–345 kV) ----------
// An outdoor switchyard on a gravel pad inside a security fence: rows of galvanized steel gantries carrying the
// busbars, transformers with their radiator fins and bushings, insulator stacks, round its real control
// buildings (they come from the bake). Static geometry, the fence collides.
const TAYLOR_SUB = [[-938, 1543.3], [-798.6, 1537.6], [-792.9, 1592.2], [-792.5, 1603.4], [-786.4, 1667], [-774.5, 1748.8], [-781, 1750.1], [-791, 1752.5], [-816.3, 1758.4], [-897.8, 1760.8], [-925.2, 1723.7], [-933.6, 1649.7], [-941.5, 1587.4], [-940.1, 1564.2]];

export function buildTaylorSubstation(ctx) {
  const { map, B, world, keepClear } = ctx;
  const ring = TAYLOR_SUB;
  // only where the model has it: on dry land, clear of the yard's tracks
  if (!ring.every(([x, z]) => x > map.bounds.minX && z < map.bounds.maxZ)) return null;
  const STEEL = '#a9aebb', STEEL_DK = '#8b91a0', XF = '#6f7484', FIN = '#5f6474', PORC = '#d9cfbd', GRAVEL = '#948ea3', FENCE = '#7d7a8c';
  B.extrude({ outer: ring, holes: [] }, 0.2, 0.32, GRAVEL, GRAVEL, { cast: false }, { cast: false });
  const bld = map.buildings.filter((b) => b.o.some(([x, z]) => inRing(x, z, ring)) || inRing(...centroid(b.o), ring)).map((b) => b.o);
  const nearRail = (x, z) => (map.rails ?? []).some((r) => r.pts.some(([px, pz], i) => i && segDist(x, z, r.pts[i - 1][0], r.pts[i - 1][1], px, pz) < 6));
  const free = (x, z, r) => inRing(x, z, ring) && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => inRing(x + dx, z + dz, ring) && !bld.some((o) => inRing(x + dx, z + dz, o))) &&
    !bld.some((o) => o.some(([px, pz]) => Math.hypot(px - x, pz - z) < r + 3)) && !nearRail(x, z);
  // the bays: a gantry (two lattice posts and a beam) across each, insulators and a transformer under every other
  let bays = 0, xfs = 0;
  const BAY_X = 16, BAY_Z = 24;
  for (let z = 1556; z < 1752; z += BAY_Z) {
    const rowPosts = [];
    for (let x = -930; x < -785; x += BAY_X) {
      const cx = x + BAY_X / 2;
      if (!free(cx, z, 9)) continue;
      bays++;
      for (const sd of [-1, 1]) {
        const px = cx + sd * 6;
        B.box(px - 0.3, 0.32, z - 0.3, px + 0.3, 13, z + 0.3, STEEL); // the lattice post (as a slim column)
        for (let y = 2; y < 12.5; y += 2.6) B.beam(px - 0.3, y, z, px + 0.3, y + 1.3, z, 0.08, STEEL_DK, { cast: false }); // a hint of lacing
      }
      B.box(cx - 6.4, 12.4, z - 0.35, cx + 6.4, 13.2, z + 0.35, STEEL); // the beam
      for (const k of [-1, 0, 1]) { // the three phases: insulator strings hanging off the beam, post insulators below
        B.box(cx + k * 3.4 - 0.12, 10.6, z - 0.12, cx + k * 3.4 + 0.12, 12.4, z + 0.12, PORC, { cast: false });
        B.box(cx + k * 3.4 - 0.18, 0.32, z + 5 - 0.18, cx + k * 3.4 + 0.18, 3.6, z + 5 + 0.18, PORC, { cast: false });
      }
      if ((bays & 1) && free(cx, z + 11, 4)) { // a transformer: tank, radiator fins, bushings on top
        const tz = z + 11;
        B.box(cx - 3, 0.32, tz - 2.2, cx + 3, 4.4, tz + 2.2, XF);
        for (const f of [-2.2, -1.1, 0, 1.1, 2.2]) B.box(cx + f - 0.15, 0.8, tz - 2.9, cx + f + 0.15, 3.9, tz + 2.9, FIN, { cast: false });
        for (const f of [-1.6, 0, 1.6]) B.box(cx + f - 0.18, 4.4, tz - 0.18, cx + f + 0.18, 6.6, tz + 0.18, PORC, { cast: false });
        world.addBox(cx - 3, tz - 2.9, cx + 3, tz + 2.9);
        xfs++;
      }
      rowPosts.push(cx);
    }
    // the busbars: the bay beams in a row strung together at the beam height
    for (let i = 1; i < rowPosts.length; i++) if (rowPosts[i] - rowPosts[i - 1] < BAY_X + 1) B.beam(rowPosts[i - 1] + 6.4, 12.8, z, rowPosts[i] - 6.4, 12.8, z, 0.12, STEEL_DK, { cast: false });
  }
  // the security fence, with a barbed top strand
  let fence = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const n = Math.max(1, Math.round(L / 3.5));
    for (let k = 0; k <= n; k++) { const t = k / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; B.box(px - 0.06, 0.2, pz - 0.06, px + 0.06, 3.0, pz + 0.06, FENCE, { cast: false }); }
    for (const y of [1.5, 2.85, 3.1]) B.beam(ax, y, az, bx, y, bz, 0.05, FENCE, { cast: false });
    const nx = (-(bz - az) / L) * 0.15, nz = ((bx - ax) / L) * 0.15;
    world.addPolygon([[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]], 'tall');
    fence += L;
  }
  keepClear.push({ poly: ring });
  return { bays, transformers: xfs, fence: Math.round(fence) };
}
