// lion-wreath.js — the Art Institute lions' holiday wreaths (December, as the real ones wear them: aic-lions.js): a big
// evergreen wreath round each lion's neck, resting on the mane — high on the shoulders behind, hanging low on the chest
// in front — with a red bow and its two tails on the lion's outer flank. The ring is fitted to the lion's own surface
// (its distance field, lion-sculpt.js), so it lies on the mane wherever the sculpture swells; its boughs are a
// jagged six-sided section, painted leaf by leaf in greens. One mesh a lion (~450 triangles), in the lion's frame and material.
import * as THREE from 'three';
import { lionField, merge } from './lion-sculpt.js';

const RING = 28, AROUND = 6; // (the ring's segments, and round its section)
const THICK = 0.21; // the wreath's half-thickness (m): the real ones are fat, a good 0.4 m through
const C = (hex) => new THREE.Color(hex);
const GREEN = { deep: C('#173a22'), mid: C('#245230'), tip: C('#3b7a45') }, RED = C('#c41f2b');

/** A three.js geometry → { pos, nrm, col, idx } in one colour, moved by matrix m. */
function part(geo, color, m) {
  geo.applyMatrix4(m);
  const pos = Float32Array.from(geo.getAttribute('position').array), nrm = Float32Array.from(geo.getAttribute('normal').array);
  const col = new Float32Array(pos.length);
  for (let i = 0; i < col.length; i += 3) { col[i] = color.r; col[i + 1] = color.g; col[i + 2] = color.b; }
  const idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.length / 3 }, (_, i) => i);
  geo.dispose();
  return { pos, nrm, col, idx };
}

/** The bow, in its own frame (x across, y up, z out from the wreath): two loops, the knot, two notched tails. */
function bow(frame) {
  const parts = [], M = new THREE.Matrix4(), S = new THREE.Matrix4(), R = new THREE.Matrix4();
  const at = (local) => new THREE.Matrix4().multiplyMatrices(frame, local);
  for (const s of [-1, 1]) {
    // a loop: a flattened ring out to each side, tipped up a little
    M.makeTranslation(s * 0.27, 0.05, 0.04).multiply(R.makeRotationZ(s * 0.22)).multiply(S.makeScale(1, 0.64, 0.55));
    parts.push(part(new THREE.TorusGeometry(0.23, 0.08, 4, 8), RED, at(M)));
    // a tail: a ribbon hanging from the knot, splayed out, its end cut in a V
    const w = 0.19, L = 0.78, shape = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, -L], [0, -L + 0.1], [-w / 2, -L]].map(([x, y]) => new THREE.Vector2(x, y)));
    const tail = new THREE.ShapeGeometry(shape); // (flat, seen from outside: the wreath is behind it)
    M.makeTranslation(s * 0.05, -0.03, 0.035).multiply(R.makeRotationZ(s * 0.32)).multiply(new THREE.Matrix4().makeRotationX(-0.12));
    parts.push(part(tail, RED, at(M)));
  }
  M.makeTranslation(0, 0.01, 0.09).multiply(S.makeScale(0.13, 0.115, 0.1)); // the knot
  parts.push(part(new THREE.IcosahedronGeometry(1, 0), RED, at(M)));
  return parts;
}

/**
 * The wreath for a lion in `pose`, its bow on the lion's right (side +1) or left (−1) → arrays for a mesh in the
 * lion's frame (lion-sculpt.js: x forward, y up from the base's top, z to its right).
 */
export function sculptWreath(pose, side = 1) {
  const L = lionField(pose), f = L.field, { from: N0, to: N1 } = L.neck;
  // the ring's plane: across the neck low down, tipped forward past square so the front hangs on the chest
  const ax = N1[0] - N0[0], ay = N1[1] - N0[1], phi = Math.atan2(ay, ax) - Math.PI / 2 - 0.22;
  const c = new THREE.Vector3(N0[0] + ax * 0.22, N0[1] + ay * 0.22, 0);
  const u = new THREE.Vector3(Math.cos(phi), Math.sin(phi), 0), w = new THREE.Vector3(0, 0, 1); // (u: forward and down; w: across)
  const ringN = new THREE.Vector3().crossVectors(u, w); // (the ring's axis, up the neck)
  // how far out the mane's surface lies, all round: the last way out along each ray from the neck
  const reach = [], d = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < RING; i++) {
    const t = (i / RING) * Math.PI * 2;
    d.copy(u).multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t));
    let last = 0.5, inside = true;
    for (let s = 0.12; s <= 1.4; s += 0.025) {
      p.copy(c).addScaledVector(d, s);
      const now = f(p.x, p.y, p.z) < 0;
      if (inside && !now) { // (bisect the crossing)
        let a = s - 0.025, b = s;
        for (let k = 0; k < 6; k++) { const m = (a + b) / 2; p.copy(c).addScaledVector(d, m); if (f(p.x, p.y, p.z) < 0) a = m; else b = m; }
        last = (a + b) / 2;
      }
      inside = now;
    }
    reach.push(last);
  }
  // eased round the ring (the mane's locks would make it wobble), and lifted to sit on them rather than in them
  const R = reach.map((_, i) => { let sum = 0; for (let k = -1; k <= 1; k++) sum += reach[(i + k + RING) % RING]; return sum / 3 + THICK * 0.85; });
  const centre = (i) => { const t = (i / RING) * Math.PI * 2; return new THREE.Vector3().copy(c).addScaledVector(u, Math.cos(t) * R[(i + RING) % RING]).addScaledVector(w, Math.sin(t) * R[(i + RING) % RING]); };

  // the boughs: a six-sided tube, every other corner a paler tip standing out, the next ring's between them
  const pos = [], nrm = [], col = [], idx = [], cc = new THREE.Color(), T = new THREE.Vector3(), o = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < RING; i++) {
    const P = centre(i), th = (i / RING) * Math.PI * 2;
    T.subVectors(centre(i + 1), centre(i - 1)).normalize();
    o.subVectors(P, c); o.addScaledVector(T, -o.dot(T)).normalize(); // (out from the neck, square to the ring)
    b.crossVectors(T, o).normalize();
    for (let j = 0; j < AROUND; j++) {
      const a = (j / AROUND) * Math.PI * 2, tuft = (i + j) % 2 ? 1 : -1, clump = Math.sin(th * 17 + a * 2) * Math.sin(th * 7 - a);
      const r = THICK * (1.04 + 0.1 * tuft + 0.08 * clump);
      const ca = Math.cos(a), sa = Math.sin(a);
      pos.push(P.x + (o.x * ca + b.x * sa) * r, P.y + (o.y * ca + b.y * sa) * r, P.z + (o.z * ca + b.z * sa) * r);
      nrm.push(o.x * ca + b.x * sa, o.y * ca + b.y * sa, o.z * ca + b.z * sa);
      cc.copy(GREEN.mid).lerp(tuft > 0 ? GREEN.tip : GREEN.deep, Math.abs(tuft) * 0.8 + Math.max(0, clump) * 0.2);
      col.push(cc.r, cc.g, cc.b);
    }
  }
  for (let i = 0; i < RING; i++) for (let j = 0; j < AROUND; j++) {
    const a = i * AROUND + j, b2 = i * AROUND + ((j + 1) % AROUND), c2 = ((i + 1) % RING) * AROUND + j, d2 = ((i + 1) % RING) * AROUND + ((j + 1) % AROUND);
    if ((i + j) % 2) idx.push(a, b2, d2, a, d2, c2); else idx.push(a, b2, c2, b2, d2, c2); // (wound to face out; the diagonals join the tips in diamonds, not a twist)
  }
  const parts = [{ pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), idx }];
  // the bow on the outer flank, a little forward of the side, standing out from the wreath
  const k = Math.round((side > 0 ? 0.22 : 0.78) * RING) % RING; // (a quarter turn round from the front is straight out to the side)
  const at = centre(k), out = new THREE.Vector3().subVectors(at, c).addScaledVector(ringN, -new THREE.Vector3().subVectors(at, c).dot(ringN)).normalize();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(out, -out.y).normalize(), across = new THREE.Vector3().crossVectors(up, out);
  const frame = new THREE.Matrix4().makeBasis(across, up, out).setPosition(at.clone().addScaledVector(out, THICK * 0.95));
  parts.push(...bow(frame));
  return merge(parts);
}
