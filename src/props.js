// props.js — Chicago sidewalk life: smashable street furniture, CTA subway entrances, bus shelters and
// manhole covers, in the outline-free flat toon style.
//
//   • Smashables (hydrants, newspaper boxes, mailboxes, Loop litter baskets, street-name posts, bus shelters) are drawn
//     as one InstancedMesh per type (the newspaper boxes: one mesh, each box tinted blue / red / yellow with
//     setColorAt; tight clusters of 3–4 on the signalised corners of the Loop and River North). A spatial grid answers "what is the car touching?"; a hit hides the
//     instance and hands the prop to a pooled physics body that tumbles under gravity and settles.
//     Hydrants burst into a water geyser. Smashed props quietly reset once you're far away.
//   • Shopping carts stand in nested rows by the grocery stores' doors (shopfronts.js): light, they scatter in a heap,
//     and a whole row knocked flying counts as one Bump.
//   • CTA bus shelters are smashable too, but heavy: below ~20 km/h they stop you like a wall; faster,
//     the frame lurches off its feet and the glass bursts into shards.
//   • Static pieces (subway stairwells, manhole covers) go into the merged city geometry and register
//     clean colliders so the car slides past.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { rbox, face } from './car-heavy.js';
import { GEO, place } from './builder.js';
import { PALETTE, toon, toonThin, toonTier1 } from './materials.js';
import { nameSignMaterial, namePanel } from './street-names.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CTA, SLAB_H, inRing, mulberry32 } from './mapData.js';
import { Polyline } from './path.js';
import { groundAt } from './terrain.js';
import { drawLive } from './effects.js';
import { HydrantBursts } from './water-burst.js';
import { ontarioBlockGeometry } from './story/ontario-block.js';

// --- models ---------------------------------------------------------------------------------------
const DISC = new THREE.CylinderGeometry(1, 1, 1, 12); // manhole covers
const IRON = '#3b3944', IRON_LIGHT = '#55525f';
function pushGeo(pb, geo, color) {
  const g = (geo.index ? geo.toNonIndexed() : geo).clone();
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    pb.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    pb.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    pb.col.push(c.r, c.g, c.b);
  }
}
const cyl = (pb, x, y, z, r, h, color, seg = 8) => pushGeo(pb, new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), color);

const SILVER = '#c9ccd6', DARK = '#2a2c36';
const MODELS = {
  hydrant: { r: 0.32, h: 0.9, tier1: true, build(pb) { // Chicago red-and-silver (a fire-mode prop: Tier 1 in Filter 3)
    cyl(pb, 0, 0.04, 0, 0.24, 0.08, SILVER);
    cyl(pb, 0, 0.36, 0, 0.17, 0.56, '#d8323c');
    pb.box(0, 0.46, 0, 0.56, 0.13, 0.13, SILVER);
    pb.box(0, 0.42, 0.16, 0.16, 0.16, 0.16, SILVER);
    cyl(pb, 0, 0.69, 0, 0.2, 0.1, '#d8323c');
    cyl(pb, 0, 0.78, 0, 0.12, 0.1, SILVER);
    pb.box(0, 0.86, 0, 0.07, 0.07, 0.07, SILVER);
  } },
  news: { r: 0.3, h: 0.95, tints: ['#2f6fd6', '#d8343e', '#f2c21a'], build: (pb) => newsbox(pb) }, // white body, tinted per box
  mailbox: { r: 0.36, h: 1.2, build(pb) { // USPS blue collection box
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.box(sx * 0.2, 0.1, sz * 0.18, 0.06, 0.2, 0.06, DARK);
    pb.box(0, 0.6, 0, 0.52, 0.8, 0.48, '#2a5bb8');
    pb.taper(1.0, 1.18, { x: 0.26, z0: -0.24, z1: 0.24 }, { x: 0.26, z0: -0.1, z1: 0.1 }, '#2a5bb8');
    pb.box(0, 0.86, 0.245, 0.4, 0.06, 0.03, '#f6f6f8');
    pb.box(0, 0.6, 0.245, 0.16, 0.16, 0.03, '#e8384a');
  } },
  trash: { r: 0.36, h: 1.0, build(pb) { // dark-green Loop litter basket
    cyl(pb, 0, 0.46, 0, 0.32, 0.86, '#2c5a3a', 10);
    for (const y of [0.24, 0.66]) cyl(pb, 0, y, 0, 0.33, 0.06, '#3f7a52', 10);
    cyl(pb, 0, 0.92, 0, 0.35, 0.07, '#1f3d29', 10);
    cyl(pb, 0, 0.99, 0, 0.26, 0.08, '#1f3d29', 10);
  } },
  signpost: { r: 0.18, h: 3.5, thin: true, build(pb) { // green Chicago street-name blades on a post (their names: signpostNames)
    pb.box(0, 1.43, 0, 0.12, 2.86, 0.12, PALETTE.signalPole); // (stopping under the blades: nothing across their lettering)
    pb.box(0, 2.88, 0, 0.16, 0.05, 0.16, PALETTE.signalPole); // its cap, the lower blade's bracket
    for (const [y, along] of [[3.28, 'z'], [3.0, 'x']]) {
      const sx = along === 'x' ? 1.45 : 0.05, sz = along === 'z' ? 1.45 : 0.05;
      pb.box(0, y, 0, sx, 0.27, sz, PALETTE.streetSign);
    }
    pb.box(0, 3.14, 0, 0.07, 0.04, 0.07, PALETTE.signalPole); // the bracket between the blades
  } },
  cart: { r: 0.3, h: 1.08, circles: [-0.2, 0.22], build(pb) { // a shopping cart, basket forward (+z), handle at the back
    const WIRE = '#b9bec8', FRAME = '#6e737d', CASTOR = '#2a2c32';
    for (const x of [-0.2, 0.2]) for (const z of [-0.3, 0.36]) pb.box(x, 0.055, z, 0.05, 0.11, 0.09, CASTOR); // castors
    pb.box(0, 0.16, 0.03, 0.4, 0.04, 0.78, FRAME); // the bottom rack
    for (const x of [-0.19, 0.19]) pb.box(x, 0.33, -0.33, 0.035, 0.36, 0.035, FRAME); // the back legs up to the basket
    pb.taper(0.5, 0.95, { x: 0.22, z0: -0.3, z1: 0.36 }, { x: 0.27, z0: -0.42, z1: 0.5 }, WIRE); // the basket
    pb.box(0, 0.955, 0.04, 0.46, 0.012, 0.84, FRAME); // its open top (dark: you look down into the wire)
    for (const x of [-0.25, 0.25]) pb.box(x, 1.0, -0.46, 0.03, 0.13, 0.07, FRAME); // the handle's brackets
    pb.box(0, 1.06, -0.49, 0.56, 0.05, 0.05, '#c23a32'); // the handle
  } },
};
/** The signpost's names, both faces of both blades (street-names.js: slot 0 the upper blade, along local z; slot 1
 *  the lower, along x): the street each runs along. */
function signpostNames() {
  const parts = [];
  namePanel(parts, new THREE.Matrix4().makeRotationY(-Math.PI / 2), 0, 3.28, 1.45, 0.27, 0.0262, 0);
  namePanel(parts, new THREE.Matrix4(), 0, 3.0, 1.45, 0.27, 0.0262, 1);
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}
// CTA bus shelter: a slim steel frame, a gently curved canopy with a blue fascia on its street edge, framed tinted glass
// at the back and the ends, an ad panel, a bench. Long axis = local z, the street side +x. (car-heavy.js's toolkit:
// rounded edges, smooth-shaded, no fuss.)
const SHELTER = { L: 4.6, D: 1.6, H: 2.55 };
MODELS.shelter = { r: 0.95, h: 2.7, heavy: true, circles: [-1.55, 0, 1.55], build(pb) {
  const { L, D, H } = SHELTER, STEEL = '#59616e', GLASS = '#8fb3c9', ROOF = '#3d434e';
  for (const z of [-L / 2, L / 2]) for (const x of [-D / 2, D / 2]) rbox(pb, x, H / 2, z, 0.11, H, 0.11, 0.035, STEEL); // the posts
  for (const x of [-D / 2, D / 2]) rbox(pb, x, H - 0.05, 0, 0.1, 0.1, L, 0.03, STEEL); // the top rails
  for (const z of [-L / 2, L / 2]) rbox(pb, 0, H - 0.05, z, D, 0.1, 0.1, 0.03, STEEL);
  // the canopy: a shallow arch across the depth, overhanging all round, run the length of the shelter
  const w = D / 2 + 0.3, top = [], bot = [];
  for (let i = 0; i <= 8; i++) { const x = -w + (2 * w * i) / 8, k = 1 - (x / w) ** 2; bot.push([x, H + 0.02 + 0.07 * k, 0]); top.push([x, H + 0.11 + 0.07 * k, 0]); }
  face(pb, [...bot, ...top.reverse()], -L / 2 - 0.25, L + 0.5, ROOF, { bevel: 0.03, segs: 1 });
  rbox(pb, w - 0.02, H + 0.12, 0, 0.06, 0.2, L + 0.4, 0.02, PALETTE.ctaBlue); // the fascia on its street edge
  // the glass: the back and the two ends (to the shelter's middle), each in a thin frame on a kick rail
  const pane = (x, z, w2, d2) => {
    rbox(pb, x, 1.35, z, w2, 1.9, d2, 0.01, GLASS);
    rbox(pb, x, 0.36, z, w2 + 0.03, 0.06, d2 + 0.03, 0.02, STEEL);
    rbox(pb, x, 2.33, z, w2 + 0.03, 0.06, d2 + 0.03, 0.02, STEEL);
  };
  pane(-D / 2, 0, 0.04, L - 0.12);
  for (const z of [-L / 6, L / 6]) rbox(pb, -D / 2, 1.35, z, 0.06, 2.0, 0.06, 0.02, STEEL); // the back's mullions
  for (const z of [-L / 2, L / 2]) pane(-D / 4, z, D / 2 - 0.06, 0.04);
  // the ad panel at the end, and the bench along the back
  rbox(pb, D / 4, 1.32, L / 2 - 0.06, D / 2 - 0.1, 1.64, 0.14, 0.03, STEEL);
  rbox(pb, D / 4, 1.32, L / 2 - 0.06, D / 2 - 0.2, 1.5, 0.15, 0.02, '#f4efe2');
  rbox(pb, -(D / 2 - 0.33), 0.47, 0, 0.42, 0.07, L - 1.2, 0.025, '#8d97a6');
  for (const z of [-1.2, 1.2]) rbox(pb, -(D / 2 - 0.33), 0.23, z, 0.34, 0.46, 0.07, 0.02, STEEL);
} };
/** A small coin-op newspaper box: white body (the instance colour tints it), dark window, lid and coin slot. */
function newsbox(pb) {
  pb.box(0, 0.06, 0, 0.38, 0.12, 0.32, DARK);
  pb.box(0, 0.52, 0, 0.5, 0.8, 0.44, '#ffffff');
  pb.box(0, 0.69, 0.225, 0.4, 0.3, 0.03, '#59616c'); // the window (stays dark under any tint)
  pb.box(0, 0.94, 0, 0.53, 0.06, 0.47, DARK);
  pb.box(0.15, 0.4, 0.23, 0.1, 0.09, 0.03, DARK);
}
function modelGeometry(kind) {
  const pb = new PartBuilder();
  MODELS[kind].build(pb);
  return pb.build().geometry;
}

// --- docked rental bikes (bright cyan, unbranded) ------------------------------------------------
// One low-poly bike, local +z forward (its front wheel sits in the dock at the kerb) and one dock
// module. Both are drawn as an InstancedMesh; a hit only detaches the bikes it touches.
const _tq = new THREE.Quaternion(), _td = new THREE.Vector3(), _tup = new THREE.Vector3(0, 1, 0);
function tube(pb, a, b, r, color, seg = 5) {
  _td.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _td.length() || 0.001;
  _tq.setFromUnitVectors(_tup, _td.divideScalar(len));
  const m = new THREE.Matrix4().makeRotationFromQuaternion(_tq);
  m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  pushGeo(pb, new THREE.CylinderGeometry(r, r, len, seg).applyMatrix4(m), color);
}
function bikeModel(pb) {
  const TIRE = '#232732', RIM = '#b9c0cc', DARK = '#2b2f3a';
  for (const z of [0.52, -0.52]) { // wheels (axle across local x)
    pushGeo(pb, new THREE.CylinderGeometry(0.33, 0.33, 0.07, 10).rotateZ(Math.PI / 2).translate(0, 0.33, z), TIRE);
    pushGeo(pb, new THREE.CylinderGeometry(0.23, 0.23, 0.075, 10).rotateZ(Math.PI / 2).translate(0, 0.33, z), RIM);
    pushGeo(pb, new THREE.CylinderGeometry(0.055, 0.055, 0.1, 6).rotateZ(Math.PI / 2).translate(0, 0.33, z), DARK);
  }
  // frame in white: the instance colour tints it bright cyan / blue
  tube(pb, [0, 0.35, -0.02], [0, 0.74, 0.44], 0.05, '#ffffff'); // down tube
  tube(pb, [0, 0.9, 0.42], [0, 0.9, -0.16], 0.045, '#ffffff'); // top tube
  tube(pb, [0, 0.35, -0.02], [0, 0.94, -0.2], 0.045, '#ffffff'); // seat tube
  for (const x of [-0.055, 0.055]) {
    tube(pb, [x, 0.35, -0.02], [x, 0.33, -0.52], 0.03, '#ffffff'); // chain stays
    tube(pb, [x, 0.92, -0.2], [x, 0.33, -0.52], 0.028, '#ffffff'); // seat stays
    tube(pb, [x, 0.62, 0.45], [x, 0.33, 0.52], 0.03, '#ffffff'); // fork
  }
  tube(pb, [0, 0.62, 0.45], [0, 1.0, 0.4], 0.042, '#ffffff'); // steerer
  pushGeo(pb, new THREE.CylinderGeometry(0.034, 0.034, 0.52, 6).rotateZ(Math.PI / 2).translate(0, 1.0, 0.4), '#ffffff'); // handlebar
  for (const x of [-0.23, 0.23]) pb.box(x, 1.0, 0.4, 0.09, 0.08, 0.08, DARK); // grips
  pb.box(0, 0.98, -0.2, 0.15, 0.06, 0.3, DARK); // saddle
  pb.box(0, 0.34, -0.02, 0.09, 0.13, 0.26, DARK); // crank case
  pb.box(0, 0.8, 0.62, 0.4, 0.24, 0.3, '#ffffff'); // front basket
}
function rackModel(pb) {
  const STEEL = '#313846', CYAN = '#16c4e6';
  pb.box(0, 0.035, 0, 0.86, 0.07, 0.62, STEEL); // base plate on the sidewalk
  for (const x of [-0.2, 0.2]) {
    pb.box(x, 0.4, 0.06, 0.07, 0.8, 0.07, CYAN); // dock uprights
    pb.box(x, 0.82, 0.06, 0.13, 0.09, 0.16, STEEL); // clamps round the front wheel
  }
  pb.box(0, 0.52, -0.24, 0.6, 0.46, 0.05, CYAN); // cyan back panel
  pb.box(0, 0.52, -0.27, 0.4, 0.26, 0.02, '#e8fbff'); // plain light panel (no branding)
}

// --- static pieces: subway entrances, bus shelters, manholes -----------------------------------------
const IDENT = new THREE.Matrix4(), M4 = new THREE.Matrix4();
function subwayEntrance(ctx, s) {
  const { B, world } = ctx;
  const ux = s.ux, uz = s.uz, rx = -uz, rz = ux;
  const W = 2.5, LEN = 7.4, at = (a, l) => [s.x + ux * a + rx * l, s.z + uz * a + rz * l];
  const rot = Math.atan2(ux, uz);
  const CONC = '#bdb6a8', RAIL = '#3f5a4c', lineColor = CTA[s.line] ?? CTA.red;
  // stairwell walls (inside the carved hole), descending steps, landing and the dark station doorway
  for (const [a, l, sx, sz] of [[0, -W / 2 + 0.06, 0.12, LEN], [0, W / 2 - 0.06, 0.12, LEN], [LEN / 2 - 0.06, 0, W, 0.12], [-LEN / 2 + 0.06, 0, W, 0.12]]) {
    const [cx, cz] = at(a, l);
    B.obox(cx, (SLAB_H - 3.6) / 2, cz, sx, SLAB_H + 3.6, sz, rot, CONC, { cast: false });
  }
  const STEPS = 12, run = (LEN - 1.4) / STEPS;
  for (let i = 0; i < STEPS; i++) {
    const yTop = SLAB_H - (i + 1) * 0.28;
    const [cx, cz] = at(-LEN / 2 + run * (i + 0.5), 0);
    B.obox(cx, (yTop - 3.7) / 2, cz, W - 0.2, yTop + 3.7, run, rot, i % 2 ? '#cfc8b9' : '#c4bdad', { cast: false });
  }
  const [lx, lz] = at(LEN / 2 - 0.7, 0);
  B.obox(lx, -3.4, lz, W - 0.2, 0.6, 1.4, rot, '#c4bdad', { cast: false });
  const [dx, dz] = at(LEN / 2 - 0.15, 0);
  B.obox(dx, -2.0, dz, 1.7, 2.4, 0.06, rot, '#121318', { cast: false, glow: true });
  // the guardrail round the stairwell, open at the stair mouth: one continuous handrail and a mid rail (round tube, the
  // corners bent round), round posts with domed caps; a framed glass canopy over the top flight on four round posts
  const xy = (a, l, y) => { const [x, z] = at(a, l); return new THREE.Vector3(x, SLAB_H + y, z); };
  const gw = W / 2 + 0.12, aEnd = LEN / 2 + 0.12, rc = 0.25;
  const rail = (y, r) => {
    const path = new THREE.CurvePath();
    path.add(new THREE.LineCurve3(xy(-LEN / 2, -gw, y), xy(aEnd - rc, -gw, y)));
    path.add(new THREE.QuadraticBezierCurve3(xy(aEnd - rc, -gw, y), xy(aEnd, -gw, y), xy(aEnd, -gw + rc, y)));
    path.add(new THREE.LineCurve3(xy(aEnd, -gw + rc, y), xy(aEnd, gw - rc, y)));
    path.add(new THREE.QuadraticBezierCurve3(xy(aEnd, gw - rc, y), xy(aEnd, gw, y), xy(aEnd - rc, gw, y)));
    path.add(new THREE.LineCurve3(xy(aEnd - rc, gw, y), xy(-LEN / 2, gw, y)));
    const g = new THREE.TubeGeometry(path, 40, r, 8, false);
    B.geometry(g, IDENT, RAIL);
    g.dispose();
  };
  rail(1.05, 0.045);
  rail(0.55, 0.03);
  const POST = new THREE.CylinderGeometry(0.04, 0.045, 1.05, 8), CAP = new THREE.SphereGeometry(0.055, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const post = (a, l) => { const [px, pz] = at(a, l); B.geometry(POST, M4.makeTranslation(px, SLAB_H + 0.525, pz), RAIL); B.geometry(CAP, M4.makeTranslation(px, SLAB_H + 1.05, pz), RAIL); };
  for (const l of [-gw, gw]) for (let a = -LEN / 2; a <= LEN / 2 - 0.4; a += 1.23) post(a, l);
  for (const l of [-gw, 0, gw]) post(aEnd, l);
  const [qx, qz] = at(-LEN / 2 + 1.6, 0);
  B.obox(qx, SLAB_H + 2.75, qz, W + 0.5, 0.06, 3.4, rot, '#6f95b0', { cast: false }); // tinted glass canopy
  for (const l of [-(W + 0.5) / 2, (W + 0.5) / 2]) { const [fx2, fz2] = at(-LEN / 2 + 1.6, l); B.obox(fx2, SLAB_H + 2.75, fz2, 0.08, 0.12, 3.44, rot, RAIL); } // its frame
  for (const a of [-LEN / 2 - 0.1, -LEN / 2 + 3.3]) { const [fx2, fz2] = at(a, 0); B.obox(fx2, SLAB_H + 2.75, fz2, W + 0.58, 0.12, 0.08, rot, RAIL); }
  const TALL = new THREE.CylinderGeometry(0.055, 0.065, 2.75, 10);
  for (const a of [-LEN / 2 + 0.1, -LEN / 2 + 3.1]) for (const l of [-gw, gw]) { const [px, pz] = at(a, l); B.geometry(TALL, M4.makeTranslation(px, SLAB_H + 1.375, pz), RAIL); }
  // CTA sign pylon at the mouth: logo tile, line colour, station name strip
  const [sx, sz] = at(-LEN / 2 - 0.6, W / 2 + 0.4);
  B.box(sx - 0.07, SLAB_H, sz - 0.07, sx + 0.07, SLAB_H + 3.3, sz + 0.07, PALETTE.ctaPost);
  B.obox(sx, SLAB_H + 2.75, sz, 0.12, 0.9, 0.9, rot, PALETTE.ctaBlue);
  B.obox(sx, SLAB_H + 2.9, sz, 0.14, 0.32, 0.55, rot, PALETTE.signText, { cast: false, glow: true });
  B.obox(sx, SLAB_H + 2.42, sz, 0.14, 0.2, 0.75, rot, lineColor, { cast: false, glow: true });
  // the car slides round it, never into the stairwell
  const hl = LEN / 2 + 0.35, hw = W / 2 + 0.35;
  world.addPolygon([at(-hl - 0.9, -hw), at(hl, -hw), at(hl, hw + 0.6), at(-hl - 0.9, hw + 0.6)]);
}

// --- particles ---------------------------------------------------------------------------------------
class Particles {
  constructor(group, max, { color, colors, gravity = 0, lift = 0, drag = 0, grow }) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), toon(color ?? '#ffffff'), max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.max = max;
    this.colors = colors?.map((c) => new THREE.Color(c));
    this.items = Array.from({ length: max }, () => ({ life: 0, age: 1 }));
    Object.assign(this, { gravity, lift, drag, grow });
    this.next = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, this._zero);
      if (this.colors) this.mesh.setColorAt(i, this.colors[i % this.colors.length]);
    }
    group.add(this.mesh);
  }
  spawn(x, y, z, vx, vy, vz, size, life) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    Object.assign(p, { x, y, z, vx, vy, vz, size, life, age: 0, rot: Math.random() * 6.28, floor: y - 0.2 });
  }
  update(dt) {
    const { _m, _q, _p, _s, _e } = this;
    let any = false, top = 0;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.age >= p.life) {
        if (p.life > 0) { this.mesh.setMatrixAt(i, this._zero); p.life = 0; any = true; }
        continue;
      }
      any = true;
      top = i + 1;
      p.age += dt;
      const damp = Math.exp(-this.drag * dt);
      p.vx *= damp; p.vz *= damp;
      p.vy = p.vy * damp + (this.lift - this.gravity) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (this.gravity && p.y < p.floor) p.age = p.life; // droplet lands
      const t = Math.min(1, p.age / p.life);
      const s = p.size * this.grow(t);
      _e.set(p.rot, p.rot * 0.7 + t, 0);
      _q.setFromEuler(_e);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(s, s, s));
      this.mesh.setMatrixAt(i, _m);
    }
    drawLive(this, top, any); // (no geyser or burst glass: nothing drawn)
  }
}

// --- the system ----------------------------------------------------------------------------------------
/** The buildings Fire Dispatch's fifth alarm can burn: their streets always get a few hydrants (below). */
const FIRE_LANDMARKS = new Set(['willis', 'cbot', 'theatre', 'macys', 'library', 'opera', 'artinst', 'mart', 'watertower', 'hancock', 'dearborn', 'field', 'adler']);
/** Distance from (x, z) to the nearest edge of a landmark's outline rings. */
function ringDist(x, z, rings) {
  let best = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export function buildProps(ctx) {
  const { map, world } = ctx;
  const rng = mulberry32(31337);
  const decks = ctx.decks;

  // 1) static pieces (registered first so the smashables keep clear of them)
  for (const s of map.subway ?? []) subwayEntrance(ctx, s);
  // CTA bus shelters behind the stop signs on the avenues (smashable — registered with the props below)
  const shelterSpots = [];
  for (const bs of ctx.busStops ?? []) {
    if (!/primary|secondary|trunk/.test(bs.cls ?? '') || rng() > 0.55) continue;
    const off = 1.7; // behind the stop sign, away from the curb
    const x = bs.x - bs.dz * off * bs.side, z = bs.z + bs.dx * off * bs.side;
    const ok = [[-2.6, -1], [2.6, -1], [-2.6, 1], [2.6, 1], [0, 0]].every(([a, l]) => {
      const px = x + bs.dx * a - bs.dz * l * bs.side * 0.9, pz = z + bs.dz * a + bs.dx * l * bs.side * 0.9;
      return ctx.onSidewalk(px, pz, 0.3) && Math.abs(ctx.surface.heightAt(px, pz) - SLAB_H) < 0.02;
    });
    if (!ok) continue;
    // local +z along the street; the glass back (local −x) faces away from the curb
    const rot = Math.atan2(bs.dx, bs.dz) + (bs.side > 0 ? 0 : Math.PI);
    shelterSpots.push({ x, z, rot, dx: bs.dx, dz: bs.dz });
  }
  // cast-iron manhole covers at Loop intersections: a dark disc with the lighter lettering ring and the
  // waffle grid of a City of Chicago cover, kept flat and low-poly
  const loop = map.elevated.corners;
  const manholes = [];
  for (const n of map.nodes) {
    if (!n.signal || !loop || !inRing(n.x, n.z, loop) || rng() > 0.4) continue;
    const arm = map.adjacency[n.id].find((a) => !a.edge.minor);
    if (!arm) continue;
    const pts = arm.atStart ? arm.edge.pts : arm.edge.pts.slice().reverse();
    const [bx, bz] = pts[1], L = Math.hypot(bx - n.x, bz - n.z) || 1;
    const ux = (bx - n.x) / L, uz = (bz - n.z) / L;
    const x = n.x + ux * (n.clear * 0.55) - uz * 1.6, z = n.z + uz * (n.clear * 0.55) + ux * 1.6;
    const rot = Math.atan2(ux, uz);
    ctx.B.geometry(DISC, place(x, 0.02, z, 0.62, 0.02, 0.62, rot), IRON_LIGHT, { cast: false, offset: -3 }); // lettering ring
    ctx.B.geometry(DISC, place(x, 0.03, z, 0.47, 0.02, 0.47, rot), IRON, { cast: false, offset: -4 });
    for (const o of [-0.16, 0.16]) {
      ctx.B.obox(x + ux * o, 0.04, z + uz * o, 0.72, 0.02, 0.09, rot, IRON_LIGHT, { cast: false, offset: -5 });
      ctx.B.obox(x - uz * o, 0.04, z + ux * o, 0.09, 0.02, 0.72, rot, IRON_LIGHT, { cast: false, offset: -5 });
    }
    manholes.push({ x, z });
  }

  // 2) smashables — placed along the curbs from the road graph, clear of everything else
  const placed = Object.fromEntries(Object.keys(MODELS).map((k) => [k, []]));
  const spots = new Map(); // spacing grid
  const near = (x, z, r) => {
    const ix = Math.floor(x / 4), iz = Math.floor(z / 4);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, pz] of spots.get(`${ix + a},${iz + b}`) ?? []) if ((px - x) ** 2 + (pz - z) ** 2 < r * r) return true;
    return false;
  };
  const bridgeBoxes = map.bridges.map((b) => {
    const xs = b.pts.map((q) => q[0]), zs = b.pts.map((q) => q[1]), pad = b.w / 2 + 14;
    return { b, x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, z0: Math.min(...zs) - pad, z1: Math.max(...zs) + pad };
  });
  const free = (x, z, r) =>
    !near(x, z, 1.7) && Math.abs(ctx.surface.heightAt(x, z) - SLAB_H) < 0.02 && ctx.onSidewalk(x, z, r + 0.45) &&
    !bridgeBoxes.some(({ b, x0, x1, z0, z1 }) => x > x0 && x < x1 && z > z0 && z < z1 && distTo(x, z, b.pts) < b.w / 2 + 14) &&
    !map.barricades.some((b) => Math.hypot(b.x - x, b.z - z) < 8) &&
    !(decks?.query(x, z).length);
  const put = (kind, x, z, rot, tint = null) => {
    if (!free(x, z, MODELS[kind].r)) return false;
    placed[kind].push({ x, z, rot, tint });
    const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    (spots.get(k) ?? spots.set(k, []).get(k)).push([x, z]);
    return true;
  };
  for (const sp of shelterSpots) {
    placed.shelter.push({ x: sp.x, z: sp.z, rot: sp.rot });
    for (let a = -2.4; a <= 2.41; a += 1.2) for (const l of [-0.8, 0.8]) {
      const px = sp.x + sp.dx * a - sp.dz * l, pz = sp.z + sp.dz * a + sp.dx * l;
      const k = `${Math.floor(px / 4)},${Math.floor(pz / 4)}`;
      (spots.get(k) ?? spots.set(k, []).get(k)).push([px, pz]);
    }
  }
  // street-name posts collected while building the junction details
  for (const s of ctx.signPosts ?? []) {
    placed.signpost.push({ x: s.x, z: s.z, rot: s.rot, cells: s.cells });
    const k = `${Math.floor(s.x / 4)},${Math.floor(s.z / 4)}`;
    (spots.get(k) ?? spots.set(k, []).get(k)).push([s.x, s.z]);
  }
  const inLoop = (x, z) => loop && inRing(x, z, loop);
  // River North: north of the Main Branch, from the North Branch to Michigan Ave, up to Chicago Ave
  const riverNorth = (x, z) => x > -760 && x < 175 && z > -1220 && z < -300;
  const newsCluster = (x0, z0, rot, n, ux, uz) => { // tight row of boxes side by side, facing the street
    const tints = MODELS.news.tints, first = Math.floor(rng() * tints.length);
    // the whole row is checked before any of it goes down (the props' spacing rule would keep the boxes apart)
    const row = Array.from({ length: n }, (_, i) => [x0 + ux * (i - (n - 1) / 2) * 0.58, z0 + uz * (i - (n - 1) / 2) * 0.58]);
    if (!row.every(([x, z]) => free(x, z, MODELS.news.r))) return false;
    row.forEach(([x, z], i) => {
      placed.news.push({ x, z, rot, tint: tints[(first + i) % tints.length] });
      const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
      (spots.get(k) ?? spots.set(k, []).get(k)).push([x, z]);
    });
    return true;
  };
  // Rental bike docks: occasional rows of bright cyan bikes on the avenues, set at the kerb so they
  // never reach the traffic lanes. They are non-lethal: a hit only scatters the bikes it touches.
  const bikeSlots = [];
  const bikeRows = [];
  {
    const BUS = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
    let tries = 0;
    for (const e of map.edges) {
      if (bikeSlots.length >= 132 || tries >= 700) break;
      if (!e.ai || !BUS.has(e.cls) || e.bridge || e.len < 55) continue;
      tries++;
      if (rng() > 0.22) continue;
      const A = map.nodes[e.a], N = map.nodes[e.b];
      const s0 = (A.clear || 0) + 12, s1 = e.len - (N.clear || 0) - 12;
      if (s1 - s0 < 10) continue;
      const pl = new Polyline(e.pts.flat());
      const side = rng() < 0.5 ? -1 : 1;
      const s = s0 + rng() * (s1 - s0);
      const t = {};
      pl.sample(s, t);
      const ux = -t.dz * side, uz = t.dx * side; // inward, away from the street
      const kerb = map.curbAt?.(e, side, t.x, t.z) ?? e.w / 2; // (behind a parking bay where there is one)
      const rx = t.x + ux * (kerb + 0.55), rz = t.z + uz * (kerb + 0.55);
      if (bikeRows.some((r) => Math.hypot(r.x - rx, r.z - rz) < 95)) continue; // occasional rows
      if ((ctx.busStops ?? []).some((b) => Math.hypot(b.x - rx, b.z - rz) < 9)) continue;
      if (!ctx.onSidewalk(rx, rz, 0.4) || !ctx.onSidewalk(rx + ux * 2, rz + uz * 2, 0.4)) continue;
      const n = 4 + Math.floor(rng() * 3); // 4–6 docks
      const rot = Math.atan2(-ux, -uz); // bikes face the kerb, front wheel in the dock
      const slots = [];
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const a = (i - (n - 1) / 2) * 0.85;
        const x = rx + t.dx * a + ux * 1.2, z = rz + t.dz * a + uz * 1.2;
        ok = free(x, z, 0.5) && ctx.onSidewalk(x + ux * 0.5, z + uz * 0.5, 0.4);
        slots.push({ x, z, rot, row: bikeRows.length });
      }
      if (!ok) continue;
      // the dock row's pivot: the middle of its dock modules (at the front wheels)
      let px = 0, pz = 0;
      for (const q of slots) { px += q.x + Math.sin(rot) * 0.52; pz += q.z + Math.cos(rot) * 0.52; }
      bikeRows.push({ x: px / n, z: pz / n, rot, start: bikeSlots.length, count: n });
      for (const q of slots) {
        bikeSlots.push(q);
        const k = `${Math.floor(q.x / 4)},${Math.floor(q.z / 4)}`;
        (spots.get(k) ?? spots.set(k, []).get(k)).push([q.x, q.z]);
      }
    }
  }
  const t = {};
  for (const e of map.edges) {
    if (e.minor || e.bridge || e.openBridge || e.len < 30) continue;
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const s0 = (A.clear || 0) + 4.5, s1 = e.len - (N.clear || 0) - 4.5;
    if (s1 - s0 < 6) continue;
    const pl = new Polyline(e.pts.flat());
    for (const side of [-1, 1]) {
      const curb = (extra) => {
        const off = side * ((map.curbAt?.(e, side, t.x, t.z) ?? e.w / 2) + extra); // (behind a parking bay where there is one)
        return [t.x - t.dz * off, t.z + t.dx * off, Math.atan2(t.dz * side, -t.dx * side)]; // faces the street
      };
      // controlled density: one "corner" slot per block side (the far-side corner of a real junction),
      // plus a sparse sprinkle mid-block
      const farNode = side > 0 ? N : A;
      for (let s = s0, k = 0; s <= s1; s += 9, k++) {
        pl.sample(s, t);
        const corner = farNode.clear > 0 && (side > 0 ? s + 9 > s1 : k === 0);
        const r = rng();
        if (corner && farNode.signal && (inLoop(t.x, t.z) || riverNorth(t.x, t.z)) && rng() < 0.5) {
          // a major corner: a tight cluster of 3–4 newspaper boxes, facing the street
          const [x0, z0, rot] = curb(1.45);
          newsCluster(x0, z0, rot, 3 + Math.floor(rng() * 2), t.dx, t.dz);
        } else if (corner) {
          if (r < 0.2) put('hydrant', ...curb(0.75));
          else if (r < 0.42) put('trash', ...curb(1.25));
          else if (r < 0.48) put('mailbox', ...curb(1.3));
        } else if (r < 0.02) put('hydrant', ...curb(0.75));
        else if (r < 0.04) put('trash', ...curb(1.25));
      }
    }
  }
  // Fire Dispatch's finale landmarks: two or three hydrants on the curbs round each one, about 35–50 m
  // from its walls (or the nearest kerb it has at all, for a museum set back on its lawn), so the dash
  // for water mid-finale is always short. Every hydrant is a prop: it fills the tank, and it smashes.
  for (const lm of map.landmarks ?? []) {
    if (!FIRE_LANDMARKS.has(lm.kind)) continue;
    const rings = lm.outlines?.length ? lm.outlines : lm.footprint?.length ? lm.footprint
      : lm.size ? [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [lm.x + (a * lm.size) / 2, lm.z + (b * lm.size) / 2])] : [];
    if (!rings.length) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    // every curb point round it, with how far that point stands from its walls
    const cands = [];
    for (const e of map.edges) {
      if (e.minor || e.closed || e.bridge || e.len < 30) continue;
      const A = map.nodes[e.a], N = map.nodes[e.b];
      let near = false;
      for (const [x, z] of e.pts) if (x > x0 - 140 && x < x1 + 140 && z > z0 - 140 && z < z1 + 140) { near = true; break; }
      if (!near) continue;
      const pl = new Polyline(e.pts.flat());
      for (let s = (A.clear || 0) + 5; s <= e.len - (N.clear || 0) - 5; s += 5) {
        pl.sample(s, t);
        const rot = Math.atan2(t.dx, t.dz);
        for (const side of [-1, 1]) {
          const off = side * ((map.curbAt?.(e, side, t.x, t.z) ?? e.w / 2) + 0.75);
          const x = t.x - t.dz * off, z = t.z + t.dx * off, d = ringDist(x, z, rings);
          if (d >= 26 && d <= 135) cands.push({ x, z, rot, d });
        }
      }
    }
    // the 35–50 m band first, then the nearest kerbs it does have (never right against the wall)
    const outOfBand = (d) => (d < 35 ? 35 - d : d > 50 ? d - 50 : 0);
    cands.sort((a, b) => outOfBand(a.d) - outOfBand(b.d));
    const got = [];
    for (const c of cands) {
      if (got.length >= 3) break;
      if (got.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 22)) continue;
      if (!put('hydrant', c.x, c.z, c.rot)) continue;
      got.push(c);
    }
  }
  // The grocery store block (E Ontario St) is closed on its east side by the story roadblock. Move one
  // hydrant from that closed stretch to the open west side of the same block and curb, so Fire can still
  // refill there while the roadblock is active.
  const ob = ontarioBlockGeometry(map);
  if (ob) {
    const list = placed.hydrant;
    let hi = -1, best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (!ob.isClosedPoint(h.x, h.z, 6)) continue;
      const d = Math.abs(h.x - ob.westX);
      if (d < best) { best = d; hi = i; }
    }
    if (hi >= 0) {
      const old = list[hi];
      const tp = {};
      let oldS = 0, oldD = Infinity;
      for (let s = 0; s <= ob.pl.length; s += 1) {
        ob.pl.sample(s, tp);
        const d = Math.hypot(tp.x - old.x, tp.z - old.z);
        if (d < oldD) { oldD = d; oldS = s; }
      }
      ob.pl.sample(oldS, tp);
      const side = ((old.x - tp.x) * -tp.dz + (old.z - tp.z) * tp.dx) >= 0 ? 1 : -1;
      const targetX = ob.westX - 9;
      let newS = oldS, newD = Infinity;
      for (let s = 0; s <= ob.pl.length; s += 1) {
        ob.pl.sample(s, tp);
        if (tp.x > ob.westX - 2) continue;
        const d = Math.abs(tp.x - targetX);
        if (d < newD) { newD = d; newS = s; }
      }
      ob.pl.sample(newS, tp);
      const off = side * ((map.curbAt?.(ob.edge, side, tp.x, tp.z) ?? ob.w / 2) + 0.75);
      const nx = tp.x - tp.dz * off, nz = tp.z + tp.dx * off;
      if (free(nx, nz, MODELS.hydrant.r)) {
        list[hi] = { x: nx, z: nz, rot: Math.atan2(tp.dz * side, -tp.dx * side), tint: old.tint ?? null };
        const k = `${Math.floor(nx / 4)},${Math.floor(nz / 4)}`;
        (spots.get(k) ?? spots.set(k, []).get(k)).push([nx, nz]);
      }
    }
  }
  // extra news boxes under the 'L' stations
  for (const st of map.elevated.stations ?? []) {
    for (const sd of [-1, 1]) for (const a of [-12, 12]) {
      const rx = -st.dz, rz = st.dx, lat = 9.5;
      const x = st.x + st.dx * a + rx * lat * sd, z = st.z + st.dz * a + rz * lat * sd;
      const rot = Math.atan2(-rx * sd, -rz * sd);
      newsCluster(x, z, rot, 2, st.dx, st.dz);
    }
  }
  // the grocery stores' carts (shopfronts.js): nested rows along the wall beside the doors (last: they keep clear of
  // the rest, and nothing else draws from the rng after them)
  for (const [row, c] of (ctx.shopfronts?.carts ?? []).entries()) {
    const rot = Math.atan2(c.ux, c.uz);
    const line = Array.from({ length: c.n }, (_, i) => [c.x + c.ux * i * 0.34, c.z + c.uz * i * 0.34]);
    if (!line.every(([x, z]) => ctx.onSidewalk(x, z, 0.3) && !near(x, z, 1.1) && !decks?.query(x, z).length)) continue;
    for (const [x, z] of line) {
      placed.cart.push({ x, z, rot, row });
      const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
      (spots.get(k) ?? spots.set(k, []).get(k)).push([x, z]);
    }
  }
  return new PropSystem(ctx, placed, manholes, { shelters: shelterSpots.length, carts: placed.cart.length }, bikeSlots, bikeRows);
}

/**
 * One type of street prop across the whole city, drawn as InstancedMeshes holding only the instances that count from
 * where the camera is this frame:
 *   • `shown`: in sight, out to where the prop is under a pixel — drawn, never casting itself;
 *   • `farLod`: in sight and far off, for a type with a far model (below) — drawn as that instead;
 *   • `caster`: inside the shadow reach (draw-distance.js shadowNear), in sight or not — the sun's shadow pass only
 *     (layer 1, as draw-distance.js does), so a prop just out of frame still throws its shadow into it. A type with a
 *     far model casts with that, or its `lod.shadow`: the shadow map's squares are ~20 cm, so the full model's rounding never shows in it.
 * The rest aren't drawn at all. In sight = its box is in the view frustum, not past the fog's end against the ground
 * (draw-distance.js groundBehind) and not hidden by the buildings. The picks are made afresh every frame (cull: ~5k
 * instances city-wide, by map square: a square out of sight is passed over whole) and uploaded only when they change;
 * setMatrixAt / setColorAt write the master copy and the drawn one. A collapsed (zero-size) instance — a smashed
 * prop, a bike knocked loose, a pole's lamp knocked off (poles.js) — isn't drawn.
 * Options: `cast` false — never in the shadow pass (no `caster`); `feat` — the size (m) that must be over a
 * pixel for it to be drawn (default: the model's; Infinity: never cut for size, as a lit lamp still shows as a speck).
 */
const SHOWN = 1, SHADOW_ONLY = 2; // layer masks (draw-distance.js): drawn / the sun's shadow camera only
const _frustum = new THREE.Frustum(), _vp = new THREE.Matrix4(), _box = { x0: 0, x1: 0, z0: 0, z1: 0, y1: 0 };
const SQUARE = 96; // m: PropSet files its instances by map square, and tests a square before the things in it
class Square {
  constructor() {
    this.ids = [];
    this.x0 = this.y0 = this.z0 = Infinity;
    this.x1 = this.y1 = this.z1 = -Infinity;
  }

  /** Grow to take in the box at B[k …] (centre, half extents). */
  take(B, k) {
    this.x0 = Math.min(this.x0, B[k] - B[k + 3]); this.x1 = Math.max(this.x1, B[k] + B[k + 3]);
    this.y0 = Math.min(this.y0, B[k + 1] - B[k + 4]); this.y1 = Math.max(this.y1, B[k + 1] + B[k + 4]);
    this.z0 = Math.min(this.z0, B[k + 2] - B[k + 5]); this.z1 = Math.max(this.z1, B[k + 2] + B[k + 5]);
  }
}

export class PropSet {
  constructor(geometry, material, homes, name, colors = false, { cast = true, feat = null } = {}) {
    const n = (this.n = homes.length);
    this.geometry = geometry; // (a knocked-off pole's lamp flies as a copy: poles.js)
    this.material = material;
    this.cast = cast;
    this.m = new Float32Array(n * 16);
    this.c = colors ? new Float32Array(n * 3).fill(1) : null;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    this.size = 2 * geometry.boundingSphere.radius;
    this.feat = feat ?? this.size; // m: under a pixel past feat / (radians a pixel spans)
    const bb = geometry.boundingBox; // (an instance's world box: this box through its matrix)
    this.lc = bb.getCenter(new THREE.Vector3()).toArray();
    this.le = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5).toArray();
    // a far model (geometry.userData.lod = { geometry, feat }): the copies in sight past the shadow reach, once `feat` (m,
    // the full model's finest rounding) spans under a pixel, are drawn with it — a few prisms and boxes in the same
    // colours and lamp tags, where hundreds of lathed and bevelled models a frame were a phone's triangles for nothing
    const lod = geometry.userData.lod ?? null;
    this.lodFeat = lod ? lod.feat : 0;
    const make = (geo, casts) => {
      const m = new THREE.InstancedMesh(geo, material, n);
      m.count = 0;
      m.frustumCulled = false; // (only the picked ones are in it)
      m.castShadow = casts;
      m.receiveShadow = true;
      m.layers.mask = casts ? SHADOW_ONLY : SHOWN;
      m.userData.ownLayers = true; // (its layers are its own: draw-distance.js leaves them be)
      m.name = name;
      if (colors) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      return m;
    };
    this.shown = make(geometry, false);
    this.farLod = lod ? make(lod.geometry, false) : null;
    this.caster = cast ? make(lod?.shadow ?? lod?.geometry ?? geometry, true) : null;
    this.meshes = [this.shown, this.farLod, this.caster].filter(Boolean);
    // what each mesh draws: `picks` slot by slot, `at` each instance's slot in it (−1: not in it), `next` this
    // frame's picks until they're compared. (An instance can be in two: drawn, and casting.)
    const sets = this.meshes.map((mesh) => ({ mesh, picks: new Int32Array(n), next: new Int32Array(n), at: new Int32Array(n).fill(-1), count: 0 }));
    this._sets = sets;
    this._shown = sets[0];
    this._far = lod ? sets[1] : null;
    this._cast = cast ? sets[sets.length - 1] : null;
  }

  getMatrixAt(i, m) {
    return m.fromArray(this.m, i * 16);
  }

  setMatrixAt(i, m) {
    m.toArray(this.m, i * 16);
    if (this._squares) { // (its square's box grows to take in wherever it's gone)
      this._boxOf(i);
      if (this.b[i * 6 + 3] >= 0) this._squareAt[i].take(this.b, i * 6);
    }
    for (const { mesh, at } of this._sets) {
      const a = mesh.instanceMatrix, s = at[i];
      if (s < 0) continue;
      a.array.set(this.m.subarray(i * 16, i * 16 + 16), s * 16);
      a.addUpdateRange(s * 16, 16);
      a.needsUpdate = true;
    }
  }

  /** Instance i's world box: its centre and half extents (this.b), from the geometry's box turned through its matrix. */
  _boxOf(i) {
    const M = this.m, o = i * 16, B = this.b, k = i * 6, [lx, ly, lz] = this.lc, [hx, hy, hz] = this.le;
    const m0 = M[o], m1 = M[o + 1], m2 = M[o + 2], m4 = M[o + 4], m5 = M[o + 5], m6 = M[o + 6], m8 = M[o + 8], m9 = M[o + 9], m10 = M[o + 10];
    if (m0 === 0 && m1 === 0 && m2 === 0) { B[k + 3] = -1; return; } // (collapsed: smashed or knocked loose)
    B[k] = m0 * lx + m4 * ly + m8 * lz + M[o + 12]; B[k + 1] = m1 * lx + m5 * ly + m9 * lz + M[o + 13]; B[k + 2] = m2 * lx + m6 * ly + m10 * lz + M[o + 14];
    B[k + 3] = Math.abs(m0) * hx + Math.abs(m4) * hy + Math.abs(m8) * hz;
    B[k + 4] = Math.abs(m1) * hx + Math.abs(m5) * hy + Math.abs(m9) * hz;
    B[k + 5] = Math.abs(m2) * hx + Math.abs(m6) * hy + Math.abs(m10) * hz;
  }

  /** The instances filed by SQUARE m of the map, each square with the box round them: cull tests that first. */
  _file() {
    this.b = new Float32Array(this.n * 6);
    this._squareAt = new Array(this.n);
    const squares = new Map();
    for (let i = 0; i < this.n; i++) {
      this._boxOf(i);
      const o = i * 16, key = Math.floor(this.m[o + 12] / SQUARE) * 65536 + Math.floor(this.m[o + 14] / SQUARE);
      let q = squares.get(key);
      if (!q) squares.set(key, (q = new Square()));
      q.ids.push(i);
      this._squareAt[i] = q;
      if (this.b[i * 6 + 3] >= 0) q.take(this.b, i * 6);
    }
    this._squares = [...squares.values()];
  }

  setColorAt(i, color) {
    color.toArray(this.c, i * 3);
    for (const { mesh, at } of this._sets) {
      const a = mesh.instanceColor, s = at[i];
      if (s < 0) continue;
      a.array.set(this.c.subarray(i * 3, i * 3 + 3), s * 3);
      a.addUpdateRange(s * 3, 3);
      a.needsUpdate = true;
    }
  }

  /**
   * Re-pick the drawn instances for this frame's camera (world matrix, its inverse and the projection current).
   * `view`: the draw distance (draw-distance.js, updated this frame) — its minAngle (radians a pixel spans), fogFar, lost,
   * groundBehind, occlusion and shadowNear.
   */
  cull(camera, view) {
    const minAngle = view?.minAngle ?? 0, occ = view?.occlusion?.ready ? view.occlusion : null;
    const reach = minAngle > 0 ? this.feat / minAngle : Infinity, castReach = this.cast ? view?.shadowNear ?? 140 : -1;
    const lodReach = this.lodFeat > 0 && minAngle > 0 ? Math.max(castReach, this.lodFeat / minAngle) : Infinity; // (the far model past this)
    const lost = view?.lost ?? Infinity; // (past it, one whose top is within a pixel of eye level: draw-distance.js)
    const fogFar = view?.groundBehind ? view.fogFar ?? Infinity : Infinity;
    _frustum.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const P = _frustum.planes, e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14];
    const fx = -e[8], fy = -e[9], fz = -e[10]; // (the way it looks: view depth, which the fog goes by)
    const M = this.m, shown = this._shown, farther = this._far, cast = this._cast;
    if (!this._squares) this._file();
    const B = this.b;
    for (const set of this._sets) set.count = 0;
    for (const q of this._squares) {
      const qx = Math.max(q.x0 - cx, 0, cx - q.x1), qy = Math.max(q.y0 - cy, 0, cy - q.y1), qz = Math.max(q.z0 - cz, 0, cz - q.z1);
      const qd = Math.hypot(qx, qy, qz) - this.size; // (the nearest any of them could be, by its centre or its edge)
      if (qd > reach) continue;
      const near = qd <= castReach;
      let inView = true; // (any of the square in view)
      for (let k = 0; inView && k < 6; k++) {
        const nv = P[k].normal;
        if (nv.x * (nv.x > 0 ? q.x1 : q.x0) + nv.y * (nv.y > 0 ? q.y1 : q.y0) + nv.z * (nv.z > 0 ? q.z1 : q.z0) + P[k].constant < 0) inView = false;
      }
      if (inView && qd > lost && q.y1 - cy < qd * minAngle && (fx > 0 ? fx * (q.x0 - cx) : fx * (q.x1 - cx)) + (fy > 0 ? fy * (q.y0 - cy) : fy * (q.y1 - cy)) + (fz > 0 ? fz * (q.z0 - cz) : fz * (q.z1 - cz)) > lost) inView = false;
      if (inView && occ && occ.hidden(q)) inView = false;
      if (!inView && !near) continue;
      for (const i of q.ids) {
        const o = i * 6, ex = B[o + 3];
        if (ex < 0) continue; // (collapsed)
        const x = B[o], y = B[o + 1], z = B[o + 2], ey = B[o + 4], ez = B[o + 5];
        const d = Math.hypot(x - cx, y - cy, z - cz);
        if (d > reach) continue; // (under a pixel)
        let seen = inView;
        for (let k = 0; seen && k < 6; k++) {
          const nv = P[k].normal;
          if (nv.x * x + nv.y * y + nv.z * z + P[k].constant < -(Math.abs(nv.x) * ex + Math.abs(nv.y) * ey + Math.abs(nv.z) * ez)) { seen = false; break; }
        }
        if (seen) {
          _box.x0 = x - ex; _box.x1 = x + ex; _box.z0 = z - ez; _box.z1 = z + ez; _box.y1 = y + ey;
          const depth = d > lost ? fx * (x - cx) + fy * (y - cy) + fz * (z - cz) - (Math.abs(fx) * ex + Math.abs(fy) * ey + Math.abs(fz) * ez) : 0;
          if (depth > lost && y + ey - cy < d * minAngle) seen = false;
          // wholly past the fog's end (nearest corner's depth) and seen against the ground there: fog colour on fog colour
          else if (depth > fogFar && view.groundBehind(_box, cx, cy, cz)) seen = false;
          else if (occ && occ.hidden(_box)) seen = false;
        }
        if (seen) { const set = d > lodReach ? farther : shown; set.next[set.count++] = i; }
        if (d <= castReach) cast.next[cast.count++] = i;
      }
    }
    for (const set of this._sets) {
      const { mesh, picks: old, next: cur, at, count: n } = set;
      for (let s = 0; s < mesh.count; s++) at[old[s]] = -1;
      for (let s = 0; s < n; s++) at[cur[s]] = s;
      let same = n === mesh.count;
      for (let s = 0; same && s < n; s++) same = cur[s] === old[s];
      set.picks = cur;
      set.next = old;
      if (same) continue; // (setMatrixAt / setColorAt keep the drawn copies of unchanged picks current)
      mesh.count = n;
      const A = mesh.instanceMatrix, C = mesh.instanceColor;
      for (let s = 0; s < n; s++) A.array.set(M.subarray(cur[s] * 16, cur[s] * 16 + 16), s * 16);
      A.clearUpdateRanges();
      A.addUpdateRange(0, n * 16);
      A.needsUpdate = true;
      if (C) {
        for (let s = 0; s < n; s++) C.array.set(this.c.subarray(cur[s] * 3, cur[s] * 3 + 3), s * 3);
        C.clearUpdateRanges();
        C.addUpdateRange(0, n * 3);
        C.needsUpdate = true;
      }
    }
  }
}

class PropSystem {
  constructor(ctx, placed, manholes, stats, bikeSlots = [], bikeRows = []) {
    this.city = ctx;
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.surface = ctx.surface;
    this.world = ctx.world;
    const mat = toon('#ffffff', { vertexColors: true });
    const thinMat = toonThin('#ffffff', { vertexColors: true }); // (thin street furniture: light ink, see comic.js)
    const tier1Mat = toonTier1('#ffffff', { vertexColors: true }); // (hydrants: Tier 1, a full crisp ink in Filter 3)
    this.types = {};
    this.props = [];
    this.grid = new Map();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (const [kind, list] of Object.entries(placed)) {
      if (!list.length) continue;
      const geo = modelGeometry(kind);
      const own = MODELS[kind].tier1 ? tier1Mat : MODELS[kind].thin ? thinMat : mat;
      const mesh = new PropSet(geo, own, list, `props-${kind}`, list.some((it) => it.tint));
      list.forEach((it, i) => {
        const y = groundAt(it.x, it.z) + SLAB_H;
        mesh.setMatrixAt(i, m.compose(p.set(it.x, y, it.z), q.setFromAxisAngle(up, it.rot), one));
        if (it.tint) mesh.setColorAt(i, new THREE.Color(it.tint));
        const M = MODELS[kind];
        const sn = Math.sin(it.rot), cs = Math.cos(it.rot);
        const circles = (M.circles ?? [0]).map((o) => ({ x: it.x + sn * o, z: it.z + cs * o }));
        const prop = { kind, i, x: it.x, z: it.z, y, rot: it.rot, r: M.r, circles, heavy: !!M.heavy, smashed: false, t: 0, tint: it.tint, row: it.row };
        this.props.push(prop);
        const key = this.key(it.x, it.z);
        (this.grid.get(key) ?? this.grid.set(key, []).get(key)).push(prop);
      });
      this.group.add(...mesh.meshes);
      // pooled tumbling bodies (geometry re-centred on its middle so it spins about its centre); tinted
      // kinds give each body its own material so it takes the smashed box's colour
      const centred = geo.clone().translate(0, -MODELS[kind].h / 2, 0);
      const tinted = !!MODELS[kind].tints;
      const pool = Array.from({ length: 8 }, () => {
        const b = new THREE.Mesh(centred, tinted ? toon('#ffffff', { vertexColors: true }).clone() : own);
        b.castShadow = true;
        b.visible = false;
        this.group.add(b);
        return { mesh: b, prop: null, vel: new THREE.Vector3(), w: new THREE.Vector3(), settled: false, t: 0 };
      });
      this.types[kind] = { mesh, pool, h: MODELS[kind].h };
      if (kind === 'signpost') { // their names: one more set, kept in step with the posts' (place)
        const names = (this.types[kind].names = new PropSet(signpostNames(), nameSignMaterial(), list, 'props-signpost-names', true, { cast: false }));
        const C = new THREE.Color();
        list.forEach((it, i) => {
          names.setMatrixAt(i, m.compose(p.set(it.x, groundAt(it.x, it.z) + SLAB_H, it.z), q.setFromAxisAngle(up, it.rot), one));
          names.setColorAt(i, C.setRGB(it.cells?.[0] ?? 0, it.cells?.[1] ?? 0, 0));
        });
        this.group.add(...names.meshes);
      }
    }
    // Docked rental bikes: one InstancedMesh for the bikes and one for the dock modules.
    // Hit bikes come loose as pooled tumbling debris (non-lethal: a Bump, the lightest collision tier).
    this.bikes = [];
    this.rows = [];
    this.bikeGrid = new Map();
    this.bikePool = [];
    this.bikeMesh = null;
    this.rackMesh = null;
    this.bikeHits = 0;
    this.busHits = 0; // bus shelters smashed (Free Drive stats)
    if (bikeSlots.length) {
      const TINTS = ['#12c8e6', '#28b2ea', '#3f8ee8'];
      const bikePB = new PartBuilder();
      bikeModel(bikePB);
      const geo = bikePB.build().geometry;
      const mesh = new PropSet(geo, toon('#ffffff', { vertexColors: true }), bikeSlots, 'props-bikes', true);
      const rackPB = new PartBuilder();
      rackModel(rackPB);
      const rack = new PropSet(rackPB.build().geometry, toon('#ffffff', { vertexColors: true }), bikeSlots, 'props-bike-racks');
      this.rackMesh = rack;
      // one body per dock row: when a row is hit it comes loose as a whole
      this.rows = bikeRows.map((r) => ({
        x: r.x, z: r.z, y: groundAt(r.x, r.z) + SLAB_H, rot: r.rot,
        slots: [], locals: [], detached: false, settled: false, t: 0,
        pos: new THREE.Vector3(r.x, groundAt(r.x, r.z) + SLAB_H, r.z),
        quat: new THREE.Quaternion().setFromAxisAngle(up, r.rot),
        vel: new THREE.Vector3(), w: new THREE.Vector3(),
      }));
      bikeSlots.forEach((s, i) => {
        const y = groundAt(s.x, s.z) + SLAB_H;
        const tint = TINTS[Math.floor(i / 5) % TINTS.length];
        const mx = s.x + Math.sin(s.rot) * 0.52, mz = s.z + Math.cos(s.rot) * 0.52; // the dock module (under the front wheel)
        mesh.setMatrixAt(i, m.compose(p.set(s.x, y, s.z), q.setFromAxisAngle(up, s.rot), one));
        mesh.setColorAt(i, new THREE.Color(tint));
        rack.setMatrixAt(i, m.compose(p.set(mx, y, mz), q.setFromAxisAngle(up, s.rot), one));
        const bk = { i, x: s.x, z: s.z, mx, mz, y, rot: s.rot, r: 0.7, tint, row: s.row, detached: false, t: 0, debris: null };
        this.bikes.push(bk);
        this.rows[s.row].slots.push(bk);
        const key = this.key(s.x, s.z);
        (this.bikeGrid.get(key) ?? this.bikeGrid.set(key, []).get(key)).push(bk);
      });
      for (const r of this.rows) { // each dock module's place in the row's own frame, for tumbling
        const inv = new THREE.Quaternion().setFromAxisAngle(up, r.rot).invert();
        for (const bk of r.slots) r.locals.push(new THREE.Vector3(bk.mx - r.x, 0, bk.mz - r.z).applyQuaternion(inv));
      }
      this.group.add(...mesh.meshes, ...rack.meshes);
      this.bikeMesh = mesh;
      const centred = geo.clone().translate(0, -0.55, 0);
      this.bikePool = Array.from({ length: 10 }, () => {
        const b = new THREE.Mesh(centred, toon('#ffffff', { vertexColors: true }));
        b.castShadow = true;
        b.visible = false;
        this.group.add(b);
        return { mesh: b, bike: null, vel: new THREE.Vector3(), w: new THREE.Vector3(), settled: false, t: 0 };
      });
    }
    this.manholes = manholes;
    this.typeList = Object.values(this.types);
    this.glass = new Particles(this.group, 160, { colors: ['#cfe8f4', '#9cc7dd', '#ffffff'], gravity: 18, drag: 0.6, grow: (t) => 1 - t * 0.6 });
    this.rowHit = new Map(); // cart row → when it was last hit
    this.bursts = new HydrantBursts(this.group, { surface: this.surface, stubMaterial: tier1Mat }); // smashed hydrants' water (water-burst.js)
    this.time = 0;
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._m = m; this._q = q; this._p = p; this._one = one; this._up = up;
    this._dq = new THREE.Quaternion(); this._axis = new THREE.Vector3(); this._res = {}; this._v = new THREE.Vector3();
    this.stats = { ...stats, smashables: this.props.length, bikes: this.bikes.length, manholes: manholes.length, subway: (ctx.map.subway ?? []).length };
  }

  key(x, z) { return this.cellKey(Math.floor(x / 10), Math.floor(z / 10)); }
  cellKey(ix, iz) { return (ix + 4096) * 8192 + (iz + 4096); } // numeric: no per-frame string garbage

  /** Is any street prop (a hydrant, news box, shelter, docked bike …) standing within r of (x, z)? */
  occupied(x, z, r) {
    const ix = Math.floor(x / 10), iz = Math.floor(z / 10), span = Math.ceil(r / 10);
    for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) {
      for (const pr of this.grid.get(this.cellKey(ix + a, iz + b)) ?? []) {
        for (const q of pr.circles) if (Math.hypot(q.x - x, q.z - z) < r + pr.r) return true;
      }
      for (const bk of this.bikeGrid.get(this.cellKey(ix + a, iz + b)) ?? []) if (Math.hypot(bk.x - x, bk.z - z) < r + bk.r) return true;
    }
    return false;
  }

  /** Compile the debris / geyser shader variants up front so the first smash never hitches. */
  prewarm(renderer, scene, camera) {
    const shown = [...Object.values(this.types).map((T) => T.pool[0].mesh), ...(this.bikePool.length ? [this.bikePool[0].mesh] : [])];
    for (const m of shown) m.visible = true;
    this.bursts.prewarm(renderer, scene, camera);
    renderer.compile(scene, camera);
    for (const m of shown) m.visible = false;
  }

  /** Per frame, once the camera is placed: draw only the props in sight and big enough to make out, and cast only
   *  near ones (PropSet). `view`: the draw distance (draw-distance.js, updated this frame). */
  cull(camera, view) {
    for (const T of this.typeList) { T.mesh.cull(camera, view); T.names?.cull(camera, view); }
    this.bikeMesh?.cull(camera, view);
    this.rackMesh?.cull(camera, view);
  }

  /** Per frame: car hits, tumbling debris, geysers, quiet resets. Returns the number of new hits. */
  update(dt, player) {
    this.time += dt;
    let hits = 0;
    // 1) the player's car against nearby props (ignored while up on a raised deck)
    if (player.elev < 1.5) {
      const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
      const speed = Math.hypot(player.vel.x, player.vel.y);
      for (const c of player.circles) {
        const cx = player.pos.x + fx * c.off, cz = player.pos.z + fz * c.off;
        const ix = Math.floor(cx / 10), iz = Math.floor(cz / 10);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const cell = this.grid.get(this.cellKey(ix + a, iz + b));
          if (!cell) continue;
          for (const pr of cell) {
            if (pr.smashed) continue;
            const rr = c.r + pr.r;
            let hit = null, best = rr * rr;
            for (const q of pr.circles) {
              const dx = q.x - cx, dz = q.z - cz, d2 = dx * dx + dz * dz;
              if (d2 < best) { best = d2; hit = q; }
            }
            if (!hit) continue;
            const dx = hit.x - cx, dz = hit.z - cz;
            if (speed > (pr.heavy ? 5.5 : 1.5)) {
              this.smash(pr, player, speed);
              // (a row of carts scattered is one Bump, not one a cart)
              if (pr.row == null || !(this.time - (this.rowHit.get(pr.row) ?? -Infinity) < 3)) hits++;
              if (pr.row != null) this.rowHit.set(pr.row, this.time);
            }
            else { // creeping: the prop holds — push the car back out and stop it going further in
              const d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
              player.pos.x -= nx * (rr - d);
              player.pos.z -= nz * (rr - d);
              const vn = player.vel.x * nx + player.vel.y * nz;
              if (vn > 0) { player.vel.x -= nx * vn; player.vel.y -= nz * vn; }
            }
          }
        }
      }
    }
    // 1b) the car against the docked rental bikes: they come loose and tumble, the car hardly feels it
    // (the dock row counts as one Bump via bikeHits, never as a Major hit, and costs no speed)
    if (this.bikeMesh && player.elev < 1.5) this.updateBikes(dt, player);
    // 2) tumbling debris: gravity, bounces off the ground and walls, settles
    for (const T of this.typeList) {
      for (const b of T.pool) {
        if (!b.prop) continue;
        b.t += dt;
        if (!b.settled) {
          const m = b.mesh;
          b.vel.y -= 20 * dt;
          m.position.addScaledVector(b.vel, dt);
          const wl = b.w.length();
          if (wl > 1e-3) { this._dq.setFromAxisAngle(this._axis.copy(b.w).divideScalar(wl), wl * dt); m.quaternion.premultiply(this._dq); }
          const floor = groundAt(m.position.x, m.position.z) + this.surface.heightAt(m.position.x, m.position.z) + Math.min(T.h / 2, b.prop.r + 0.05);
          if (m.position.y < floor) {
            m.position.y = floor;
            if (b.vel.y < -1.2) { b.vel.y *= -0.3; b.vel.x *= 0.72; b.vel.z *= 0.72; b.w.multiplyScalar(0.65); }
            else { b.vel.y = 0; const f = Math.exp(-5 * dt); b.vel.x *= f; b.vel.z *= f; b.w.multiplyScalar(Math.exp(-4 * dt)); }
          }
          const res = this.world.resolveCircle(m.position.x, m.position.z, b.prop.r, this._res, (it) => it.tag === 'tall');
          if (res.hit) {
            m.position.x = res.x; m.position.z = res.z;
            const vn = b.vel.x * res.nx + b.vel.z * res.nz;
            if (vn < 0) { b.vel.x -= res.nx * vn * 1.4; b.vel.z -= res.nz * vn * 1.4; }
          }
          if (b.t > 0.6 && b.vel.lengthSq() < 0.04 && b.w.lengthSq() < 0.05 && m.position.y <= floor + 0.01) b.settled = true;
        }
      }
    }
    // 3) smashed hydrants' water: column, foam crown, drops, splashes and the pool round it (water-burst.js)
    this.bursts.update(dt, player);
    this.glass.update(dt);
    // 4) quietly reset smashed props once they are well out of view
    for (const pr of this.props) {
      if (!pr.smashed || this.time - pr.t < 20) continue;
      if (Math.hypot(pr.x - player.pos.x, pr.z - player.pos.z) < 120) continue;
      this.restore(pr);
    }
    return hits;
  }

  /** Detach the bikes the car clips, tumble them, and quietly dock them again once nobody is near. */
  updateBikes(dt, player) {
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    const speed = Math.hypot(player.vel.x, player.vel.y);
    for (const c of player.circles) {
      const cx = player.pos.x + fx * c.off, cz = player.pos.z + fz * c.off;
      const ix = Math.floor(cx / 10), iz = Math.floor(cz / 10);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const cell = this.bikeGrid.get(this.cellKey(ix + a, iz + b));
        if (!cell) continue;
        for (const bk of cell) {
          if (bk.detached) continue;
          const rr = c.r + bk.r, dx = bk.x - cx, dz = bk.z - cz;
          if (dx * dx + dz * dz < rr * rr) this.smashRow(this.rows[bk.row], player, speed);
        }
      }
    }
    for (const b of this.bikePool) {
      if (!b.bike) continue;
      b.t += dt;
      if (b.settled) continue;
      const m = b.mesh;
      b.vel.y -= 20 * dt;
      m.position.addScaledVector(b.vel, dt);
      const wl = b.w.length();
      if (wl > 1e-3) { this._dq.setFromAxisAngle(this._axis.copy(b.w).divideScalar(wl), wl * dt); m.quaternion.premultiply(this._dq); }
      const floor = groundAt(m.position.x, m.position.z) + this.surface.heightAt(m.position.x, m.position.z) + 0.55; // the debris is centred on the bike's middle
      if (m.position.y < floor) {
        m.position.y = floor;
        if (b.vel.y < -1.2) { b.vel.y *= -0.3; b.vel.x *= 0.7; b.vel.z *= 0.7; b.w.multiplyScalar(0.6); }
        else { b.vel.y = 0; const f = Math.exp(-5 * dt); b.vel.x *= f; b.vel.z *= f; b.w.multiplyScalar(Math.exp(-4 * dt)); }
      }
      const res = this.world.resolveCircle(m.position.x, m.position.z, 0.55, this._res, (it) => it.tag === 'tall');
      if (res.hit) {
        m.position.x = res.x; m.position.z = res.z;
        const vn = b.vel.x * res.nx + b.vel.z * res.nz;
        if (vn < 0) { b.vel.x -= res.nx * vn * 1.4; b.vel.z -= res.nz * vn * 1.4; }
      }
      if (b.t > 0.6 && b.vel.lengthSq() < 0.04 && b.w.lengthSq() < 0.05 && m.position.y <= floor + 0.01) b.settled = true;
    }
    // the loosened dock rows tumble as one piece, carrying their dock modules with them
    for (const r of this.rows) {
      if (!r.detached || r.settled) continue;
      r.vel.y -= 20 * dt;
      r.pos.addScaledVector(r.vel, dt);
      const wl = r.w.length();
      if (wl > 1e-3) { this._dq.setFromAxisAngle(this._axis.copy(r.w).divideScalar(wl), wl * dt); r.quat.premultiply(this._dq); }
      const floor = groundAt(r.pos.x, r.pos.z) + this.surface.heightAt(r.pos.x, r.pos.z) + 0.25;
      if (r.pos.y < floor) {
        r.pos.y = floor;
        if (r.vel.y < -1.2) { r.vel.y *= -0.3; r.vel.x *= 0.7; r.vel.z *= 0.7; r.w.multiplyScalar(0.6); }
        else { r.vel.y = 0; const f = Math.exp(-5 * dt); r.vel.x *= f; r.vel.z *= f; r.w.multiplyScalar(Math.exp(-4 * dt)); }
      }
      const res = this.world.resolveCircle(r.pos.x, r.pos.z, 1.0, this._res, (it) => it.tag === 'tall');
      if (res.hit) {
        r.pos.x = res.x; r.pos.z = res.z;
        const vn = r.vel.x * res.nx + r.vel.z * res.nz;
        if (vn < 0) { r.vel.x -= res.nx * vn * 1.4; r.vel.z -= res.nz * vn * 1.4; }
      }
      if (r.vel.lengthSq() < 0.04 && r.w.lengthSq() < 0.05 && r.pos.y <= floor + 0.01) r.settled = true;
      this.updateRow(r);
    }
    for (const r of this.rows) {
      if (!r.detached || this.time - r.t < 25) continue;
      if (Math.hypot(r.x - player.pos.x, r.z - player.pos.z) < 110) continue;
      this.restoreRow(r);
    }
  }

  /** Put a dock row's tumbling modules where the row body is. */
  updateRow(r) {
    for (let k = 0; k < r.slots.length; k++) {
      this._v.copy(r.locals[k]).applyQuaternion(r.quat).add(r.pos);
      this.rackMesh.setMatrixAt(r.slots[k].i, this._m.compose(this._v, r.quat, this._one));
    }
  }

  /** A dock row is hit: the whole dock comes loose and tumbles, and every bike spills out. */
  smashRow(r, player, speed) {
    if (r.detached) return;
    r.detached = true;
    r.t = this.time;
    r.settled = false;
    r.pos.set(r.x, r.y + 0.25, r.z);
    r.quat.setFromAxisAngle(this._up, r.rot);
    r.vel.set(player.vel.x * 0.55 + (Math.random() - 0.5) * 2, 2 + speed * 0.1, player.vel.y * 0.55 + (Math.random() - 0.5) * 2);
    r.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1.2 + speed * 0.12);
    for (const bk of r.slots) this.detachBike(bk, player, speed);
    this.updateRow(r);
    player.vel.multiplyScalar(0.99); // a light clip: the car hardly feels it
    this.bikeHits++; // one Bump (main.js adds it to player.bumps)
  }

  detachBike(bk, player, speed) {
    bk.detached = true;
    bk.t = this.time;
    this.bikeMesh.setMatrixAt(bk.i, this._zero);
    let b = this.bikePool.find((q) => !q.bike) ?? this.bikePool.reduce((a2, q) => (q.t > a2.t ? q : a2));
    if (b.bike) b.bike.debris = null;
    b.bike = bk;
    bk.debris = b;
    b.t = 0;
    b.settled = false;
    const m = b.mesh;
    m.material.color.set(bk.tint);
    m.visible = true;
    m.position.set(bk.x, bk.y + 0.55, bk.z);
    m.quaternion.setFromAxisAngle(this._up, bk.rot);
    b.vel.set(player.vel.x * 0.85 + (Math.random() - 0.5) * 2.5, 2.6 + speed * 0.16 + Math.random(), player.vel.y * 0.85 + (Math.random() - 0.5) * 2.5);
    b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(3.5 + speed * 0.3);
  }

  restoreRow(r) {
    r.detached = false;
    r.settled = false;
    r.pos.set(r.x, r.y, r.z);
    r.quat.setFromAxisAngle(this._up, r.rot);
    r.vel.set(0, 0, 0);
    r.w.set(0, 0, 0);
    for (const bk of r.slots) this.restoreBike(bk);
    for (const bk of r.slots) this.rackMesh.setMatrixAt(bk.i, this._m.compose(this._p.set(bk.mx, bk.y, bk.mz), this._q.setFromAxisAngle(this._up, r.rot), this._one));
  }

  restoreBike(bk) {
    bk.detached = false;
    if (bk.debris) { bk.debris.mesh.visible = false; bk.debris.bike = null; bk.debris = null; }
    this.bikeMesh.setMatrixAt(bk.i, this._m.compose(this._p.set(bk.x, bk.y, bk.z), this._q.setFromAxisAngle(this._up, bk.rot), this._one));
  }

  smash(pr, player, speed) {
    const T = this.types[pr.kind];
    pr.smashed = true;
    pr.t = this.time;
    T.mesh.setMatrixAt(pr.i, this._zero);
    T.names?.setMatrixAt(pr.i, this._zero);
    // a free tumbling body (or recycle the one that has lain longest)
    let b = T.pool.find((q) => !q.prop) ?? T.pool.reduce((a, q) => (q.t > a.t ? q : a));
    if (b.prop) b.prop.debris = null;
    b.prop = pr;
    pr.debris = b;
    b.t = 0;
    b.settled = false;
    const m = b.mesh;
    if (pr.tint) m.material.color.set(pr.tint);
    m.visible = true;
    m.position.set(pr.x, pr.y + T.h / 2, pr.z);
    m.quaternion.setFromAxisAngle(this._up, pr.rot);
    // the car's momentum goes into a forward + upward kick with a lively spin; the car barely slows
    // (a whole bus shelter is heavier: it lurches off its feet, sheds its glass and costs real speed)
    const k = pr.heavy ? 0.6 : pr.kind === 'signpost' ? 0.8 : pr.kind === 'cart' ? 1.25 : 1.15;
    b.vel.set(player.vel.x * k + (Math.random() - 0.5) * 2, (pr.heavy ? 2.2 : 3.5) + speed * (pr.heavy ? 0.1 : 0.22), player.vel.y * k + (Math.random() - 0.5) * 2);
    b.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.6, Math.random() - 0.5).normalize().multiplyScalar((pr.heavy ? 1.6 : 4) + speed * (pr.heavy ? 0.12 : 0.35));
    player.vel.multiplyScalar(pr.heavy ? 0.8 : pr.kind === 'signpost' ? 0.97 : pr.kind === 'cart' ? 0.985 : 0.93); // (a cart hardly slows you)
    if (pr.heavy) {
      for (let n = 0; n < 70; n++) {
        const a = (Math.random() - 0.5) * SHELTER.L, h = 0.5 + Math.random() * 1.9;
        const sx = pr.x + Math.sin(pr.rot) * a, sz = pr.z + Math.cos(pr.rot) * a;
        this.glass.spawn(sx, pr.y + h, sz, player.vel.x * 0.5 + (Math.random() - 0.5) * 5, 2 + Math.random() * 4, player.vel.y * 0.5 + (Math.random() - 0.5) * 5, 0.06 + Math.random() * 0.08, 1.4 + Math.random() * 0.6);
      }
    }
    if (pr.kind === 'shelter') this.busHits++; // one bus stop smashed (Free Drive stats)
    if (pr.kind === 'hydrant') this.bursts.spawn(pr.x, pr.y, pr.z, pr, player.pos);
  }

  restore(pr) {
    const T = this.types[pr.kind];
    if (pr.burst) this.bursts.end(pr.burst); // (a leaking hydrant's water stops: its slot goes back to the pool)
    pr.smashed = false;
    if (pr.debris) { pr.debris.mesh.visible = false; pr.debris.prop = null; pr.debris = null; }
    T.mesh.setMatrixAt(pr.i, this._m.compose(this._p.set(pr.x, pr.y, pr.z), this._q.setFromAxisAngle(this._up, pr.rot), this._one));
    T.names?.setMatrixAt(pr.i, this._m);
  }

  /** Story override: relocate a street prop (e.g., a hydrant moved nearer a fire scene). Returns its old spot. */
  moveProp(pr, x, z, rot = pr.rot) {
    if (!pr) return null;
    const old = { x: pr.x, z: pr.z, y: pr.y, rot: pr.rot };
    const oldKey = this.key(pr.x, pr.z), newKey = this.key(x, z);
    const cell = this.grid.get(oldKey);
    if (cell) { const i = cell.indexOf(pr); if (i >= 0) cell.splice(i, 1); }
    pr.x = x; pr.z = z; pr.rot = rot;
    pr.y = groundAt(x, z) + SLAB_H;
    const offs = MODELS[pr.kind]?.circles ?? [0];
    pr.circles = offs.map((o) => ({ x: x + Math.sin(rot) * o, z: z + Math.cos(rot) * o }));
    (this.grid.get(newKey) ?? this.grid.set(newKey, []).get(newKey)).push(pr);
    if (pr.smashed) this.restore(pr);
    else {
      const T = this.types[pr.kind];
      T?.mesh.setMatrixAt(pr.i, this._m.compose(this._p.set(pr.x, pr.y, pr.z), this._q.setFromAxisAngle(this._up, rot), this._one));
      T?.names?.setMatrixAt(pr.i, this._m);
    }
    return old;
  }
}

function distTo(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
