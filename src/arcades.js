// arcades.js — the sidewalk arcades along Ida B. Wells Dr (Congress Pkwy) between Michigan and State. When the
// street was widened in the 1950s over its old sidewalks, the walks went into arcades cut through the ground floors on
// both sides: the fronts stand on a row of piers at the kerb and the sidewalk runs under the building behind them. The
// bake (fetch-chicago.js ARCADES) gives each such building piece `arc`:
//   s: 'arch' (round-arched bays: the Auditorium's granite arcade) | 'pier' (square piers under a lintel)
//   n: the front's outward normal, c: the front line (n·p), t: [t0, t1] its span along t = (−n.z, n.x)
//   h: the arcade's ceiling, d: its depth, w × pd: a pier's width × depth, p: [[t, f], …] the piers (f: the front
//   line where each stands), g: the ground floor's ring (set back d behind the front), o: the open strip's ring.
// Its colliders (the strip open, the piers solid) are baked. Very low poly: a box a pier, a lintel a bay, a
// six-segment arch, one ceiling, a lamp panel a bay; all merged into the static city (no draw calls of their own).
import * as THREE from 'three';

const shade = (hex, k) => {
  const c = new THREE.Color(hex);
  return `#${c.multiplyScalar(k).getHexString()}`;
};

/**
 * The wall a → b of building b less what lies in its arcade (the piers' front, the open ends at the corners), as
 * [ax, az, bx, bz]; null when it is all arcade. Shops and scaffolds dress what is left.
 */
export function arcadeTrim(b, ax, az, bx, bz) {
  const a = b.arc;
  if (!a) return [ax, az, bx, bz];
  const [nx, nz] = a.n, cut = a.c - a.d - 0.05;
  const da = ax * nx + az * nz - cut, db = bx * nx + bz * nz - cut;
  if (da > 0 && db > 0) return null;
  if (da <= 0 && db <= 0) return [ax, az, bx, bz];
  const k = da / (da - db), x = ax + (bx - ax) * k, z = az + (bz - az) * k;
  return da > 0 ? [x, z, bx, bz] : [ax, az, x, z];
}

/**
 * The arcade of building b: its ground floor set back behind the walk, the piers, lintels or arches at the front,
 * the ceiling with a lamp panel over each bay. The building's own walls start at arc.h (city.js).
 * Returns the camera boxes: { ground } (the ground floor's box) and { strip } (the open walk's).
 */
export function buildArcade(B, b, wall, facade, roof) {
  const a = b.arc;
  const [nx, nz] = a.n, tx = -nz, tz = nx, h = a.h;
  const P = (t, m, y) => [tx * t + nx * m, y, tz * t + nz * m];
  const rot = Math.atan2(-tz, tx); // (obox: local x runs along t)
  const stone = shade(wall, a.s === 'arch' ? 0.8 : 0.9), base = shade(wall, 0.7), ceil = shade(wall, 0.55);
  const N = [nx, 0, nz], DOWN = [0, -1, 0];

  // the ground floor behind the walk (its walls dressed as street level: lobbies and shop glass)
  B.building({ outer: a.g, holes: [] }, 0, h, wall, facade, roof);

  // the ceiling over the walk
  const ring = a.o;
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
    const p = (q) => [ring[q][0], h, ring[q][1]];
    B.face(p(i), p(j), p(k), p(k), DOWN, ceil);
  }

  const piers = a.p, mid = a.c - a.d / 2 - a.pd / 2; // (the walk's middle, between the wall and the piers' backs)
  for (const [t, f] of piers) {
    const [cx, , cz] = P(t, f - a.pd / 2, 0);
    B.obox(cx, h / 2, cz, a.w, h, a.pd, rot, stone, { cast: true });
    if (a.w >= 1.1) B.obox(cx, 0.35, cz, a.w + 0.16, 0.7, a.pd + 0.16, rot, base, { cast: false }); // its plinth
  }
  for (let i = 0; i + 1 < piers.length; i++) {
    const [ta, fa] = piers[i], [tb, fb] = piers[i + 1];
    const t0 = ta + a.w / 2, t1 = tb - a.w / 2, f = Math.min(fa, fb), tm = (t0 + t1) / 2;
    if (t1 - t0 < 0.5) continue;
    if (a.s === 'arch') {
      // a round arch: the spandrel to the ceiling line, front and back, and the arch's underside between them
      const r = (t1 - t0) / 2, yc = h - 0.45, ys = yc - r, K = 6;
      const pts = [];
      for (let k = 0; k <= K; k++) { const an = Math.PI * (1 - k / K); pts.push([tm + r * Math.cos(an), ys + r * Math.sin(an)]); }
      for (let k = 0; k < K; k++) {
        const [ua, ya] = pts[k], [ub, yb] = pts[k + 1];
        for (const [m, nn] of [[f, N], [f - a.pd, [-nx, 0, -nz]]]) B.face(P(ua, m, ya), P(ub, m, yb), P(ub, m, h), P(ua, m, h), nn, stone, { cast: true });
        const um = (ua + ub) / 2 - tm, ym = (ya + yb) / 2 - ys, l = Math.hypot(um, ym) || 1; // (faces the arch's centre)
        B.face(P(ua, f, ya), P(ub, f, yb), P(ub, f - a.pd, yb), P(ua, f - a.pd, ya), [(-um / l) * tx, -ym / l, (-um / l) * tz], shade(wall, 0.68));
      }
    } else {
      // a lintel over the bay
      const [cx, , cz] = P(tm, f - 0.2, 0);
      B.obox(cx, h - 0.35, cz, t1 - t0 + 0.02, 0.7, 0.4, rot, stone, { cast: false });
    }
    // a lamp panel in the ceiling over the bay's walk (glows after dark)
    const s = 0.45;
    B.face(P(tm - s, mid - s, h - 0.03), P(tm + s, mid - s, h - 0.03), P(tm + s, mid + s, h - 0.03), P(tm - s, mid + s, h - 0.03), DOWN, '#ece3cc', { lit: '#ffd892' });
  }

  const box = (r) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
  };
  return { ground: box(a.g), strip: box(a.o) };
}
