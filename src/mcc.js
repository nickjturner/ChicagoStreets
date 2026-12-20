// mcc.js — the Metropolitan Correctional Center (Harry Weese, 1975) on Clark at Van Buren: the triangular concrete
// tower of the federal jail. Its right angle on the Clark / south corner (OSM way 73729265), the long side facing the
// little plaza toward Van Buren and Federal. The tan precast walls carry the slit windows (the facade shader's
// style 0.75: storey-high panels, slits scattered punch-card fashion, the row of deep square niches a third of the way
// up, the rooftop yard's screened slot under the parapet; about half the cells lit after dark), so the pattern costs
// no geometry. The bottom two storeys stand flush with the tower: solid corner piers, and between them on each face a
// glass front two storeys tall (concrete mullions, a band at the floor line; lit after dark). A short covered bridge
// runs from the south face to the parking garage. It stays an ordinary OSM building (city.js buildBuildings calls in
// by id): its collider, occluder and stand-in keep the full triangle. About 150 triangles in all.
export const MCC_ID = 73729265;
export const MCC_WALL = '#c8a882'; // the tan precast concrete
const STYLE = 0.75; // (materials.js: slit-windowed precast, laid out per face)
// the triangle: north-west (acute, on Clark), south-west (the right angle, Clark / south), south-east (acute)
const CORNERS = [[-360.2, 998.0], [-359.8, 1029.7], [-328.3, 1029.4]];
const PIER = [8, 5.5, 8]; // how far each corner's pier runs along its faces (m)
const BASE_H = 7.7, NICHE_Y = 30.7, MULLION = 3.2; // the glazed base's height, the niche row's height, mullion spacing
const GLASS = '#363d4b', GLASS_LIT = '#c99d5c';

/** The tower on its glazed base, the wall's top at `top`; returns that top. */
export function buildMCC(B, top, wall) {
  const cx = CORNERS.reduce((s, p) => s + p[0] / 3, 0), cz = CORNERS.reduce((s, p) => s + p[1] / 3, 0);
  const faces = CORNERS.map((p, i) => {
    const q = CORNERS[(i + 1) % 3], L = Math.hypot(q[0] - p[0], q[1] - p[1]), tx = (q[0] - p[0]) / L, tz = (q[1] - p[1]) / L;
    let nx = tz, nz = -tx;
    if ((p[0] + q[0]) / 2 * nx + (p[1] + q[1]) / 2 * nz < cx * nx + cz * nz) { nx = -nx; nz = -nz; } // outward
    const at = (a, d = 0) => [p[0] + tx * a + nx * d, p[1] + tz * a + nz * d]; // a along the face, d out from it
    return { p, q, L, n: [nx, nz], at, a0: PIER[i], a1: L - PIER[(i + 1) % 3] };
  });
  // the tower: three slit-windowed walls from the top of the base
  for (const f of faces) B.facadeQuad(f.p, f.q, BASE_H, top, f.n, STYLE, wall, { z: NICHE_Y - BASE_H });
  // the base, flush with it: the corner piers in plain concrete (style 0), glass between them
  for (const f of faces) {
    const n = [f.n[0], 0, f.n[1]];
    B.facadeQuad(f.p, f.at(f.a0), 0, BASE_H, f.n, 0, wall);
    B.facadeQuad(f.at(f.a1), f.q, 0, BASE_H, f.n, 0, wall);
    const pane = (a0, a1, y0, y1, d, color, opts) => {
      const [ax, az] = f.at(a0, d), [bx, bz] = f.at(a1, d);
      B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], n, color, { cast: true, size: f.a1 - f.a0, ...opts });
    };
    pane(f.a0, f.a1, 0, BASE_H, 0, GLASS, { lit: GLASS_LIT });
    // concrete mullions and the band at the floor line, just proud of the glass
    pane(f.a0, f.a1, 3.6, 4.1, 0.03, wall);
    const k = Math.max(2, Math.round((f.a1 - f.a0) / MULLION));
    for (let j = 1; j < k; j++) {
      const a = f.a0 + ((f.a1 - f.a0) * j) / k;
      pane(a - 0.12, a + 0.12, 0, BASE_H, 0.03, wall);
    }
  }
  // the covered bridge from the south face to the parking garage
  B.box(-346.3, BASE_H + 0.4, 1029.4, -343.3, BASE_H + 3.4, 1034.3, wall, { size: 5 });
  return top;
}
