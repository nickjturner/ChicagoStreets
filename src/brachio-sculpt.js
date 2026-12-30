// brachio-sculpt.js — the shapes of the Field Museum's bronze Brachiosaurus (brachiosaurus.js places it), after
// photos of the cast on the museum's north-west terrace: ~12.5 m to the top of the head, ~15 m nose to tail. The neck
// rises steeply from high shoulders, the head bent forward and down at the top; the front legs are longer than the
// hind ones, so the back falls from the shoulders to the hips; the tail sags to ~3.7 m and its whip curls up at the end.
// Long hanging ribs, big blade scapulae with round coracoids at the shoulders, broad ilia over the hips, column legs
// on horseshoe forefeet and clawed hind feet, a serrated tail of spines and chevrons, a knobbly neck.
//
// Built from bones, not boxes: every bone is a smooth swept tube, a flat plate or a blob, so the cel shading bands
// cleanly and the comic ink finds each one. Local frame: x forward (the way it faces), y up, z to its right; the
// origin on the ground under the shoulders. Two levels: 0 the detailed one (~11k triangles), 1 the plain one seen from
// afar (~3.5k: fewer sides, no small processes, the tail tip in one piece, single-column feet).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);

/** The vertex / triangle lists a level is gathered in. */
class Kit {
  constructor() { this.p = []; this.n = []; this.i = []; }
  vert(P, N) { this.p.push(P.x, P.y, P.z); this.n.push(N.x, N.y, N.z); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }

  /**
   * A bone swept through `rings` [{ c, a, b }]: an ellipse round each centre c, half-width a along `ref` (made square to
   * the bone) and b across it; n sides; each end closed by a dome pushed `cap0` / `cap1` m out past its ring.
   */
  tube(rings, n, ref, cap0 = 0, cap1 = 0) {
    const m = rings.length, ids = [], T = V(), U = V(), W = V(), P = V(), N = V();
    const tan = [];
    for (let j = 0; j < m; j++) {
      T.subVectors(rings[Math.min(m - 1, j + 1)].c, rings[Math.max(0, j - 1)].c).normalize();
      tan.push(T.clone());
      U.copy(ref).addScaledVector(T, -ref.dot(T));
      if (U.lengthSq() < 1e-6) U.copy(Math.abs(T.y) < 0.9 ? Y : X).addScaledVector(T, -(Math.abs(T.y) < 0.9 ? T.y : T.x));
      U.normalize();
      W.crossVectors(T, U);
      const { c, a, b } = rings[j], row = [];
      for (let s = 0; s < n; s++) {
        const th = (s / n) * Math.PI * 2 + Math.PI / n, cs = Math.cos(th), sn = Math.sin(th);
        P.copy(c).addScaledVector(U, cs * a).addScaledVector(W, sn * b);
        N.copy(U).multiplyScalar(cs / a).addScaledVector(W, sn / b).normalize();
        row.push(this.vert(P, N));
      }
      ids.push(row);
    }
    for (let j = 0; j < m - 1; j++) for (let s = 0; s < n; s++) {
      const s2 = (s + 1) % n;
      this.quad(ids[j][s], ids[j][s2], ids[j + 1][s2], ids[j + 1][s]);
    }
    for (const [j, out, sd] of [[0, cap0, -1], [m - 1, cap1, 1]]) {
      const t = tan[j], tip = this.vert(P.copy(rings[j].c).addScaledVector(t, sd * out), N.copy(t).multiplyScalar(sd));
      for (let s = 0; s < n; s++) this.tri(ids[j][s], ids[j][(s + 1) % n], tip);
    }
  }

  /** A straight bone from a to b: [u (0–1 along it), a, b] stations; `ref` the way its a half-widths lie. */
  bone(A, B, stations, n, ref, cap0 = 0.04, cap1 = 0.04) {
    this.tube(stations.map(([u, a, b]) => ({ c: A.clone().lerp(B, u), a, b })), n, ref, cap0, cap1);
  }

  /** An ellipsoid round c: radii ra, rb, rc along U, V, W; nu around, nv pole to pole. */
  blob(c, U, Vv, W, ra, rb, rc, nu = 6, nv = 4) {
    const P = V(), N = V(), rows = [];
    const top = this.vert(P.copy(c).addScaledVector(Vv, rb), Vv);
    for (let j = 1; j < nv; j++) {
      const ph = (j / nv) * Math.PI, sp = Math.sin(ph), cp = Math.cos(ph), row = [];
      for (let s = 0; s < nu; s++) {
        const th = (s / nu) * Math.PI * 2, ct = Math.cos(th), st = Math.sin(th);
        P.copy(c).addScaledVector(U, ra * sp * ct).addScaledVector(W, rc * sp * st).addScaledVector(Vv, rb * cp);
        N.copy(U).multiplyScalar((sp * ct) / ra).addScaledVector(W, (sp * st) / rc).addScaledVector(Vv, cp / rb).normalize();
        row.push(this.vert(P, N));
      }
      rows.push(row);
    }
    const bot = this.vert(P.copy(c).addScaledVector(Vv, -rb), N.copy(Vv).negate());
    for (let s = 0; s < nu; s++) {
      const s2 = (s + 1) % nu;
      this.tri(top, rows[0][s], rows[0][s2]);
      for (let j = 0; j < rows.length - 1; j++) this.quad(rows[j][s], rows[j + 1][s], rows[j + 1][s2], rows[j][s2]);
      this.tri(bot, rows[rows.length - 1][s2], rows[rows.length - 1][s]);
    }
  }

  /** A flat bone: the outline [[u, v]…] in the plane through o along U and Vv, t thick; its rim rounded off. */
  plate(outline, o, U, Vv, t) {
    const W = V().crossVectors(U, Vv).normalize(), P = V(), N = V(), n = outline.length;
    const faces = THREE.ShapeUtils.triangulateShape(outline.map(([u, v]) => new THREE.Vector2(u, v)), []);
    let area = 0;
    for (let k = 0; k < n; k++) { const [u0, v0] = outline[k], [u1, v1] = outline[(k + 1) % n]; area += u0 * v1 - u1 * v0; }
    const at = (k, sd) => P.copy(o).addScaledVector(U, outline[k][0]).addScaledVector(Vv, outline[k][1]).addScaledVector(W, (sd * t) / 2);
    for (const sd of [1, -1]) {
      N.copy(W).multiplyScalar(sd);
      const base = this.p.length / 3;
      for (let k = 0; k < n; k++) this.vert(at(k, sd), N);
      for (const [a, b, c] of faces) this.tri(base + a, base + b, base + c);
    }
    // the rim: each outline point's outward normal in the plane (the mean of its two edges'), tipped to each face
    const rim = [];
    for (let k = 0; k < n; k++) {
      const [ua, va] = outline[(k + n - 1) % n], [ub, vb] = outline[k], [uc, vc] = outline[(k + 1) % n];
      let du = (vb - va) + (vc - vb), dv = -(ub - ua) - (uc - ub);
      if (area < 0) { du = -du; dv = -dv; }
      const out = V().addScaledVector(U, du).addScaledVector(Vv, dv).normalize();
      rim.push([1, -1].map((sd) => this.vert(at(k, sd), N.copy(out).addScaledVector(W, sd * 0.45).normalize())));
    }
    for (let k = 0; k < n; k++) { const a = rim[k], b = rim[(k + 1) % n]; this.quad(a[0], b[0], b[1], a[1]); }
  }
}

// --- the spine: one line from the tail's tip to the back of the skull, in the midplane (x, y) --------------------------
const CTRL = [
  [-11.4, 4.95], [-11.12, 4.38], [-10.62, 3.97], [-9.9, 3.73], [-9.0, 3.68], [-8.0, 3.85], [-7.0, 4.15], [-6.1, 4.55], // tail
  [-5.25, 4.9], [-4.1, 5.1], // sacrum
  [-3.3, 5.35], [-2.4, 5.6], [-1.4, 5.85], [-0.4, 6.02], // back
  [0.5, 6.15], [1.02, 6.8], [1.52, 7.68], [1.93, 8.66], [2.2, 9.66], [2.42, 10.6], [2.64, 11.38], [3.0, 11.95], // neck
];
const SACRUM = 8, BACK = 9, NECK = 14;

/** The control line smoothed (Catmull–Rom, `sub` steps a span) → points and their arc lengths, and each control's. */
function spineLine(sub = 10) {
  const pts = [], at = [], s = [];
  const P = (i) => CTRL[Math.max(0, Math.min(CTRL.length - 1, i))];
  for (let i = 0; i < CTRL.length - 1; i++) {
    at.push(pts.length);
    const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const f = (j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3);
      pts.push(V(f(0), f(1), 0));
    }
  }
  at.push(pts.length);
  pts.push(V(...CTRL[CTRL.length - 1], 0));
  for (let i = 0; i < pts.length; i++) s.push(i ? s[i - 1] + pts[i].distanceTo(pts[i - 1]) : 0);
  return { pts, s, ctrl: at.map((i) => s[i]) };
}

/** The point and headward tangent at arc length `d` along the line; D, the dorsal side (the tangent turned up). */
function sampler({ pts, s }) {
  return (d) => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i++;
    const t = Math.max(0, Math.min(1, (d - s[i - 1]) / (s[i] - s[i - 1] || 1)));
    const p = pts[i - 1].clone().lerp(pts[i], t), T = V().subVectors(pts[i], pts[i - 1]).normalize();
    return { p, T, D: V(-T.y, T.x, 0) };
  };
}

/**
 * Sculpt a level (0 detailed, 1 plain). → { position, normal, index } in the local frame, plus `part`: one byte a vertex
 * (0 bone, 1 skull's dark hollows) for the paint.
 */
export function sculptBrachio(lod = 0) {
  const K = new Kit(), near = lod === 0;
  const line = spineLine(), at = sampler(line), [sTip, , , , , , , , sSac, sBack, , , , , sNeck] = line.ctrl, sEnd = line.s[line.s.length - 1];
  const nC = near ? 6 : 4, nL = near ? 8 : 5, nR = near ? 4 : 3, nS = near ? 5 : 4; // sides: centra, long bones, ribs, small bones
  const dark = []; // (the skull's hollows: [first vertex, last vertex) runs)

  /** A vertebra's body from d0 to d1 along the line: r round, waisted in the middle. */
  const centrum = (d0, d1, r, n = nC) => {
    const a = at(d0), b = at(d1), m = at((d0 + d1) / 2);
    K.tube([{ c: a.p, a: r, b: r * 1.05 }, { c: m.p, a: r * 0.72, b: r * 0.75 }, { c: b.p, a: r, b: r * 1.05 }], n, m.D, r * 0.35, r * 0.35);
  };
  /** A spine plate in the midplane off the vertebra at d: base from d − back to d + fwd at r up, rising h, leaning `lean`
   *  (m along the line at the top), its summit `top` wide. */
  const spine = (d, r, back, fwd, h, lean, top, t) => {
    const { p, T, D } = at(d);
    K.plate([[-back, r * 0.7], [fwd, r * 0.7], [fwd * 0.6 + lean + top / 2, r * 0.7 + h], [lean - top / 2, r * 0.7 + h * 0.96]], p, T, D, t);
  };

  // --- the tail: caudals from the hips back, shrinking to the whip; spines above and chevrons below the first ones ---
  {
    let d = sSac, l = 0.27, k = 0;
    const tailEnd = near ? sTip + 0.02 : sTip + 1.6;
    while (d - l > tailEnd) {
      const r = 0.035 + 0.135 * Math.pow((d - sTip) / (sSac - sTip), 1.25);
      centrum(d - l * 0.94, d - l * 0.06, r, k < 14 ? nC : 4);
      if (k < 22) spine(d - l * 0.5, r, l * 0.32, l * 0.2, 0.42 * Math.pow(1 - k / 22, 1.2) + 0.04, -0.14 * (1 - k / 22) - 0.03, 0.08 * (1 - k / 22) + 0.03, 0.06 * (1 - k / 30));
      if (k > 0 && k < (near ? 26 : 18)) { // the chevron hangs from the joint in front, raked back
        const { p, T, D } = at(d - l * 0.04), h = 0.38 * Math.pow(1 - k / 26, 1.1) + 0.03;
        K.plate([[-0.03, -r * 0.6], [l * 0.12, -r * 0.6], [-h * 0.45 + 0.02, -r * 0.6 - h], [-h * 0.5 - 0.03, -r * 0.6 - h * 0.92]], p, T, D, 0.05);
      }
      if (near && k < 9) for (const sd of [-1, 1]) { // the first caudals' ribs, short and swept back
        const { p, T } = at(d - l * 0.5), w = 0.32 * (1 - k / 9) + 0.06;
        K.bone(p.clone().addScaledVector(Z, sd * r * 0.6), p.clone().addScaledVector(Z, sd * (r + w)).addScaledVector(T, -w * 0.35), [[0, 0.05, 0.03], [1, 0.025, 0.018]], 4, Y, 0.01, 0.02);
      }
      d -= l; l = Math.max(0.1, l * 0.968); k++;
    }
    if (!near) { // the whip in one piece
      const rings = [];
      for (let q = 0; q <= 6; q++) { const dd = d + (sTip + 0.02 - d) * (q / 6), r = 0.035 + 0.135 * Math.pow((dd - sTip) / (sSac - sTip), 1.25); rings.push({ c: at(dd).p, a: r, b: r }); }
      K.tube(rings, 4, Y, 0.01, 0.02);
    }
  }

  // --- the sacrum: five fused vertebrae under one low ridge, braced out to the ilia ------------------------------------
  {
    const rings = [];
    for (let q = 0; q <= 3; q++) { const dd = sSac + (sBack - sSac) * (q / 3); rings.push({ c: at(dd).p, a: 0.22, b: 0.26 }); }
    K.tube(rings, nC, at((sSac + sBack) / 2).D, 0.08, 0.08);
    spine((sSac + sBack) / 2, 0.22, (sBack - sSac) * 0.48, (sBack - sSac) * 0.48, 0.46, -0.05, (sBack - sSac) * 0.8, 0.1);
    for (const u of near ? [0.2, 0.5, 0.8] : [0.5]) for (const sd of [-1, 1]) {
      const { p } = at(sSac + (sBack - sSac) * u);
      K.bone(p.clone().addScaledVector(Z, sd * 0.2), p.clone().addScaledVector(Z, sd * 0.74).addScaledVector(Y, -0.05), [[0, 0.08, 0.06], [1, 0.11, 0.06]], nS, X, 0.02, 0.02);
    }
  }

  // --- the back: eleven dorsals, tall spines rising toward the shoulders, the transverse processes out to the ribs --
  const RIB_L = [1.9, 2.45, 2.62, 2.62, 2.5, 2.32, 2.08, 1.82, 1.52, 1.2, 0.85], RIB_W = [0.9, 0.98, 1, 1, 0.99, 0.96, 0.92, 0.88, 0.83, 0.77, 0.7];
  {
    const nD = 11, step = (sNeck - sBack) / nD;
    for (let k = 0; k < nD; k++) { // k = 0 at the hips
      const d0 = sBack + step * k, d1 = d0 + step, dm = (d0 + d1) / 2, r = 0.19;
      centrum(d0 + 0.02, d1 - 0.02, r);
      const f = k / (nD - 1);
      spine(dm, r, step * 0.3, step * 0.22, 0.56 + 0.32 * Math.sin(f * 2.4), -0.06, 0.2, 0.1);
      const { p, D } = at(dm), i = nD - 1 - k; // (i: the rib's number counted from the front)
      for (const sd of [-1, 1]) {
        const root = p.clone().addScaledVector(D, r * 0.9), tipP = root.clone().addScaledVector(D, 0.12).addScaledVector(Z, sd * 0.45);
        K.bone(root.clone().addScaledVector(Z, sd * 0.1), tipP, [[0, 0.07, 0.05], [1, 0.05, 0.04]], nS, X, 0.02, 0.03);
        // the rib: out from the process's tip, round the chest, down and back, and in a little at the foot
        const L = RIB_L[i], w = RIB_W[i], y0 = tipP.y, x0 = tipP.x;
        const path = [[x0, y0, 0.45], [x0 - 0.04, y0 - 0.06, 0.88], [x0 - 0.12, y0 - 0.3 * L, 1.18 * w], [x0 - 0.22, y0 - 0.62 * L, 1.2 * w], [x0 - 0.32, y0 - 0.88 * L, 1.05 * w], [x0 - 0.38, y0 - L, 0.88 * w]];
        const rings = [], nr = near ? 9 : 5;
        for (let q = 0; q < nr; q++) {
          const u = (q / (nr - 1)) * (path.length - 1), j = Math.min(path.length - 2, Math.floor(u)), t = u - j;
          const c = V(...path[j]).lerp(V(...path[j + 1]), t);
          c.z *= sd;
          const taper = 1 - 0.5 * (q / (nr - 1));
          rings.push({ c, a: 0.075 * taper, b: 0.034 * taper + 0.008 });
        }
        K.tube(rings, nR, X, 0.02, 0.03);
      }
    }
  }

  // --- the neck: thirteen long cervicals, low ridged spines, knobbed joints, the lateral flanges and their thin ribs --
  {
    const W8 = [0.8, 0.9, 1, 1.05, 1.1, 1.1, 1.1, 1.05, 1, 0.95, 0.85, 0.75, 0.6], tot = W8.reduce((a, b) => a + b, 0);
    let d = sNeck;
    W8.forEach((w, k) => {
      const l = ((sEnd - sNeck) * w) / tot, d0 = d, d1 = d + l, dm = (d0 + d1) / 2, f = k / (W8.length - 1);
      const r = 0.2 - 0.12 * f;
      centrum(d0 + 0.015, d1 - 0.015, r);
      spine(dm, r, l * 0.36, l * 0.3, 0.1 + 0.12 * (1 - f), -0.02, l * 0.35, 0.07);
      const { p, T, D } = at(d1 - l * 0.12);
      if (near) for (const sd of [-1, 1]) {
        // the joint's knobs (zygapophyses), up on the dorsal side
        K.blob(p.clone().addScaledVector(D, r * 0.9).addScaledVector(Z, sd * r * 0.62), T, D, Z, r * 0.5, r * 0.36, r * 0.34, 6, 3);
        // the flange out and down from the front of the body, and the cervical rib running back from it under the neck
        const fl = p.clone().addScaledVector(D, -r * 0.55).addScaledVector(Z, sd * (r + 0.12 + 0.06 * (1 - f)));
        K.bone(p.clone().addScaledVector(D, -r * 0.2).addScaledVector(Z, sd * r * 0.5), fl, [[0, 0.06, 0.04], [1, 0.035, 0.03]], 4, T, 0.01, 0.02);
        K.bone(fl, fl.clone().addScaledVector(T, -l * 1.15).addScaledVector(D, -0.03).addScaledVector(Z, -sd * 0.04), [[0, 0.03, 0.022], [0.5, 0.022, 0.018], [1, 0.012, 0.01]], 3, D, 0.01, 0.03);
      }
      d = d1;
    });
  }

  // --- the skull: cranium, the high arched nasal crest, a broad blunt snout, the lower jaw, eyes and nostrils dark ------
  {
    const J = at(sEnd).p.clone(), h = V(1, -0.42, 0).normalize(), hu = V(0.42, 1, 0).normalize();
    const P = (s, t, z = 0) => J.clone().addScaledVector(h, s).addScaledVector(hu, t).addScaledVector(Z, z);
    K.blob(P(0.16, 0.03), h, hu, Z, 0.21, 0.18, 0.16, near ? 8 : 6, near ? 5 : 4); // the braincase
    K.blob(P(0.38, 0.15), h, hu, Z, 0.17, 0.14, 0.11, near ? 7 : 5, 4); // the nasal arch
    K.tube([{ c: P(0.26, 0.02), a: 0.15, b: 0.14 }, { c: P(0.56, -0.02), a: 0.12, b: 0.13 }, { c: P(0.82, -0.05), a: 0.085, b: 0.12 }], near ? 7 : 5, hu, 0.02, 0.05); // the snout
    K.tube([{ c: P(0.1, -0.13), a: 0.055, b: 0.12 }, { c: P(0.45, -0.17), a: 0.06, b: 0.12 }, { c: P(0.8, -0.16), a: 0.045, b: 0.1 }], near ? 6 : 4, hu, 0.03, 0.04); // the jaw
    const v0 = K.p.length / 3;
    for (const sd of [-1, 1]) {
      K.blob(P(0.2, 0.06, sd * 0.15), h, hu, Z, 0.065, 0.06, 0.05, 6, 3); // the eye
      if (near) K.blob(P(0.44, 0.2, sd * 0.075), h, hu, Z, 0.07, 0.04, 0.04, 5, 3); // the nostril, high on the crest
    }
    dark.push([v0, K.p.length / 3]);
  }

  // --- the shoulders: scapula blades along the ribs, round coracoids at their feet --------------------------------
  for (const sd of [-1, 1]) {
    const G = V(0.32, 4.9, sd * 1.33); // (the shoulder socket)
    const U = V(-2.4, 1.12, -sd * 0.18).normalize(), Vv = V().crossVectors(V(0, 0, sd), U).normalize();
    K.plate([[-0.05, -0.36], [0.35, -0.3], [0.95, -0.16], [1.6, -0.17], [2.22, -0.34], [2.6, -0.2], [2.66, 0.14], [2.44, 0.42], [1.7, 0.24], [0.95, 0.19], [0.36, 0.3], [-0.06, 0.2]].map(([u, v]) => [u, v * sd]), G, U, Vv, 0.09);
    const cU = V(0.35, -0.55, 0).normalize(), cV = V().crossVectors(V(0.25, 0, sd).normalize(), cU).normalize();
    const ring = [];
    for (let q = 0; q < (near ? 10 : 7); q++) { const a = (q / (near ? 10 : 7)) * Math.PI * 2; ring.push([Math.cos(a) * 0.4, Math.sin(a) * 0.34]); }
    K.plate(ring, G.clone().add(V(0.22, -0.34, sd * 0.02)), cU, cV, 0.08);
  }

  // --- the forelegs: humerus, radius and ulna, the wrist, the metacarpals stood in a horseshoe, the thumb claw --------
  for (const sd of [-1, 1]) {
    const z = (v) => sd * v;
    K.bone(V(0.34, 4.86, z(1.36)), V(0.2, 2.74, z(1.27)), [[0, 0.26, 0.13], [0.12, 0.24, 0.12], [0.36, 0.125, 0.11], [0.66, 0.125, 0.11], [0.88, 0.21, 0.13], [1, 0.19, 0.12]], nL, X, 0.1, 0.06);
    K.bone(V(0.28, 2.6, z(1.2)), V(0.25, 1.02, z(1.17)), [[0, 0.1, 0.09], [0.15, 0.08, 0.07], [0.5, 0.06, 0.055], [0.85, 0.075, 0.065], [1, 0.09, 0.08]], nS, X, 0.03, 0.03); // radius
    K.bone(V(0.08, 2.66, z(1.31)), V(0.12, 1.0, z(1.27)), [[0, 0.12, 0.1], [0.15, 0.09, 0.08], [0.5, 0.065, 0.06], [0.85, 0.08, 0.07], [1, 0.1, 0.085]], nS, X, 0.05, 0.03); // ulna
    K.blob(V(0.18, 0.95, z(1.22)), X, Y, Z, 0.2, 0.065, 0.17, near ? 7 : 5, 3); // the wrist
    if (near) {
      for (const deg of [-80, -40, 0, 40, 80]) {
        const a = (deg * Math.PI) / 180, c = V(0.17 + Math.cos(a) * 0.15, 0, z(1.22 + Math.sin(a) * 0.15 * -1));
        K.bone(c.clone().setY(0.9), c.clone().setY(-0.02), [[0, 0.065, 0.055], [0.15, 0.05, 0.045], [0.8, 0.048, 0.044], [1, 0.062, 0.055]], nS, X, 0.01, 0.0);
      }
      const base = V(0.34, 0.07, z(1.22 - 0.13)); // the thumb claw, on the inside, hooked down and in
      K.tube([{ c: base, a: 0.06, b: 0.045 }, { c: base.clone().add(V(0.12, -0.02, z(-0.05))), a: 0.04, b: 0.03 }, { c: base.clone().add(V(0.21, -0.07, z(-0.09))), a: 0.012, b: 0.01 }], 4, Y, 0.01, 0.01);
    } else K.bone(V(0.17, 0.9, z(1.22)), V(0.17, -0.02, z(1.22)), [[0, 0.17, 0.16], [0.5, 0.15, 0.15], [1, 0.18, 0.17]], 5, X, 0.02, 0);
  }

  // --- the hips: broad ilia, pubis forward and ischium back, down toward the midline -----------------------------
  for (const sd of [-1, 1]) {
    const ilium = [[0.95, 0.05], [0.86, 0.36], [0.5, 0.56], [0, 0.62], [-0.5, 0.52], [-0.8, 0.32], [-0.86, 0.05], [-0.62, -0.25], [-0.28, -0.52], [0.26, -0.5], [0.58, -0.24]];
    const U = V(1, 0, 0), Vv = V(0, 1, sd * -0.18).normalize();
    K.plate(near ? ilium : ilium.filter((_, q) => q % 2 === 0), V(-4.62, 4.95, sd * 0.8), U, Vv, 0.1);
    K.bone(V(-4.3, 4.42, sd * 0.74), V(-3.72, 3.56, sd * 0.3), [[0, 0.09, 0.06], [0.5, 0.075, 0.05], [0.85, 0.15, 0.05], [1, 0.17, 0.05]], nS, V(1, 0.5, 0), 0.04, 0.05); // pubis
    K.bone(V(-4.95, 4.42, sd * 0.72), V(-5.58, 3.76, sd * 0.26), [[0, 0.09, 0.06], [0.5, 0.07, 0.05], [1, 0.12, 0.05]], nS, V(1, -0.6, 0), 0.04, 0.05); // ischium
  }

  // --- the hind legs: femur, tibia and fibula, the ankle, five metatarsals splayed forward, claws on the inner toes ---
  for (const sd of [-1, 1]) {
    const z = (v) => sd * v;
    K.bone(V(-4.56, 4.36, z(0.88)), V(-4.42, 2.4, z(0.94)), [[0, 0.16, 0.24], [0.12, 0.14, 0.22], [0.4, 0.11, 0.15], [0.7, 0.11, 0.15], [0.9, 0.15, 0.23], [1, 0.14, 0.22]], nL, X, 0.08, 0.06);
    K.blob(V(-4.56, 4.42, z(0.68)), X, Y, Z, 0.13, 0.13, 0.13, near ? 6 : 5, 4); // its head, in the socket
    K.bone(V(-4.4, 2.3, z(0.86)), V(-4.5, 1.02, z(0.88)), [[0, 0.14, 0.12], [0.15, 0.1, 0.09], [0.5, 0.075, 0.07], [0.85, 0.09, 0.08], [1, 0.12, 0.1]], nS, X, 0.04, 0.03); // tibia
    K.bone(V(-4.54, 2.28, z(1.05)), V(-4.62, 1.0, z(1.05)), [[0, 0.08, 0.07], [0.5, 0.05, 0.045], [1, 0.08, 0.07]], nS, X, 0.03, 0.03); // fibula
    K.blob(V(-4.54, 0.93, z(0.95)), X, Y, Z, 0.19, 0.09, 0.19, near ? 7 : 5, 3); // the ankle
    if (near) {
      [-0.15, -0.075, 0, 0.075, 0.15].forEach((o, q) => {
        const top = V(-4.5, 0.86, z(0.95 + o)), toe = V(-4.12 - 0.03 * q, 0.05, z(0.95 + o * 1.9));
        K.bone(top, toe, [[0, 0.06, 0.05], [0.2, 0.045, 0.04], [0.85, 0.045, 0.04], [1, 0.058, 0.05]], nS, X, 0.01, 0.02);
        if (q < 3) { // the inner three toes' big claws, raking forward and out
          const c1 = toe.clone().add(V(0.12, -0.01, z(0.03 * (q - 1)))), c2 = toe.clone().add(V(0.3 - 0.03 * q, -0.045, z(0.06 + 0.04 * (q - 1))));
          K.tube([{ c: toe.clone().add(V(0.03, 0, 0)), a: 0.05, b: 0.05 }, { c: c1, a: 0.05, b: 0.035 }, { c: c2, a: 0.01, b: 0.008 }], 4, Y, 0.01, 0.01);
        }
      });
    } else K.bone(V(-4.5, 0.86, z(0.95)), V(-4.2, -0.02, z(0.97)), [[0, 0.18, 0.18], [0.6, 0.16, 0.2], [1, 0.2, 0.24]], 5, X, 0.02, 0);
  }

  return finish(K, dark);
}

/** Wind every triangle to face out along its vertices' normals; pack the arrays. */
function finish(K, dark) {
  const p = K.p, n = K.n, idx = K.i;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const mx = n[a] + n[b] + n[c], my = n[a + 1] + n[b + 1] + n[c + 1], mz = n[a + 2] + n[b + 2] + n[c + 2];
    if (fx * mx + fy * my + fz * mz < 0) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  }
  const count = p.length / 3, part = new Uint8Array(count);
  for (const [v0, v1] of dark) part.fill(1, v0, v1);
  return { position: new Float32Array(p), normal: new Float32Array(n), index: count > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), part };
}

/** Where the four feet stand (local x, z) and how big a post each makes for the car. */
export const BRACHIO_FEET = [[0.17, 1.22, 0.42], [0.17, -1.22, 0.42], [-4.32, 0.97, 0.5], [-4.32, -0.97, 0.5]];
/** The body's middle along its length, nose to tail tip (local x). */
export const BRACHIO_MID = -3.7;
