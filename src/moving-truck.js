// moving-truck.js — the Moving Truck RTE: a lightweight static scene cluster tucked into a pre-mapped
// alley spot. A white-and-orange U-Haul style box truck stands flush against the designated building
// wall with its hazard lamps blinking, the rear roll-up door open, the loading ramp down, and boxes
// stacked halfway inside the cargo bay. Two movers (reusing the shared crowd idle bob / "jig" shader
// via easter-eggs person/dance and dancerMaterial) stand behind the ramp holding one shared box.
// The car-width side gap next to the truck holds a pile of loose cardboard boxes and packing crates
// (instanced, light physics): drive through it and they scatter with almost no speed loss.
//
// The cluster is NOT a moving AI vehicle and does not scan the map: it is placed from the static
// TRUCK_SPOTS list (moving-truck-spots.js, generated offline from the map's building footprints), its
// truck adds temporary circle colliders to the city collision world, and the whole cluster (truck,
// ramp, NPCs, shared box, colliders and scattered box debris) is disposed the moment the player is
// farther than clearDist (100 m by default). Tuning is exported and mutable on ambient.truckTuning.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { vehicleMaterial, dancerMaterial, toon } from './materials.js';
import { groundAt } from './terrain.js';
import { person, pickSkin, HAIR, OUTFITS, dance } from './easter-eggs.js';

export const MOVING_TRUCK_TUNING = {
  truckLen: 7.2, // m (matches the spot list: moving-truck-spots.js)
  truckWid: 2.45,
  flush: 0.22,
  minGap: 3,
  wallClear: 0.16,
  spawnMin: 50, // m: nearest distance from the player a spot may spawn
  spawnMax: 95, // m: farthest (kept inside clearDist so a new cluster never self-despawns)
  spawnAhead: 0.02, // fraction of the distance that must be ahead of the player's heading
  clearDist: 100, // m: the whole cluster despawns immediately past this distance
  cardboard: 12, // loose cardboard boxes in the side-gap pile
  crates: 4, // packing crates in the side-gap pile
  boxDrag: 0.992, // player speed kept per box scattered (light: minimal speed loss)
  idleBounce: 0.09, // m: mover crowd idle bob
  idleSway: 0.055, // lean per m of height
  idleFreq: 1.15, // beats a second
};

export const TRUCK_COLLIDER_OFFSETS = [-2.38, -0.79, 0.79, 2.38];
export const TRUCK_COLLIDER_R = MOVING_TRUCK_TUNING.truckWid / 2;

const PAINT = {
  white: '#f4f2ec', orange: '#f07a2a', dark: '#2a2b32', glass: '#27303f',
  steel: '#9aa1ad', chrome: '#c9ccd4', tire: '#1d1d24', cargo: '#bdb7aa',
  card: ['#b98a5a', '#c99c6a', '#a9774d', '#d3b07a', '#c49a6c', '#b98a5a'],
  crate: ['#3f6fae', '#e8e4dc', '#3a7a5a', '#8a5a3a'],
  tape: '#e2cf9e',
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler(), _c = new THREE.Color(), _res = {};
const TALL_ONLY = (it) => it.tag === 'tall';

// --- truck model ----------------------------------------------------------------------------------
/** The box truck body in local space (+z forward, rear door open at −z), cargo, raised roll-up door. */
function buildTruckBody() {
  const { truckLen: L, truckWid: W } = MOVING_TRUCK_TUNING;
  const pb = new PartBuilder();
  const { white, orange, dark, glass, steel, chrome, tire, cargo } = PAINT;
  const wheelR = 0.52, wheelX = 1.0, rearWZ = -2.15, frontWZ = 2.78;

  pb.box(0, 0.62, 0, W - 0.45, 0.3, L - 0.55, dark); // chassis
  for (const sx of [-1, 1]) {
    for (const sz of [rearWZ, frontWZ]) pb.wheel(sx * wheelX, wheelR, sz, wheelR, 0.36, tire);
    pb.box(sx * (W / 2 - 0.28), 0.42, rearWZ - 0.55, 0.34, 0.1, 0.5, tire); // rear mud flap
  }

  // classic U-Haul cutaway cab (local +z is the nose): a van body, raked windscreen and roof, then a
  // short sloping hood with fenders, grille, lamps and chrome bumper — not a flat brick face.
  const cabW = W - 0.17, hw = cabW / 2; // 2.28 wide
  const cabRear = 1.6, cowlZ = 2.88, beltY = 1.88, cabRoofY = 2.90, roofFrontZ = 2.28, cabBaseY = 0.55;
  // a thin convex slab from a base corner along +x (e1), up (e2) and forward (e3); keeps normals outward
  const slab = (base, e1, e2, e3, color, lamp = 0) => {
    const c = [base];
    for (let i = 1; i < 8; i++) {
      const a = i & 1 ? 1 : 0, b = i & 2 ? 1 : 0, d = i & 4 ? 1 : 0;
      c[i] = [0, 1, 2].map((k) => base[k] + a * e1[k] + b * e2[k] + d * e3[k]);
    }
    pb.hexa(c, color, lamp);
  };
  // lower cab: doors and sills from the cab floor up to the belt line
  pb.box(0, (cabBaseY + beltY) / 2, (cabRear + cowlZ) / 2, cabW - 0.06, beltY - cabBaseY, cowlZ - cabRear, white);
  // upper cab: narrows toward the roof and its front pulls back, raking the windscreen
  const xb = 1.12, xt = 1.02;
  pb.hexa([
    [-xb, beltY, cabRear], [xb, beltY, cabRear], [-xt, cabRoofY, cabRear], [xt, cabRoofY, cabRear],
    [-xb, beltY, cowlZ], [xb, beltY, cowlZ], [-xt, cabRoofY, roofFrontZ], [xt, cabRoofY, roofFrontZ],
  ], white);
  // windscreen glass, proud of the raked face, with a centre divider
  const wy = cabRoofY - beltY, wz = roofFrontZ - cowlZ, ws0 = 0.12, ws1 = 0.86;
  const wBase = (s, x0) => [x0, beltY + wy * s, cowlZ + wz * s];
  const wSlope = [0, wy * (ws1 - ws0), wz * (ws1 - ws0)];
  slab(wBase(ws0, -0.92), [1.84, 0, 0], wSlope, [0, 0.02, 0.05], glass);
  slab(wBase(ws0, -0.03), [0.06, 0, 0], wSlope, [0, 0.022, 0.06], white);
  // short sloping hood from the cowl down to the nose
  const hoodRearZ = 2.86, hoodNoseZ = 3.58, hoodBaseY = 0.80, hoodRearY = 1.86, hoodNoseY = 1.52;
  pb.hexa([
    [-1.10, hoodBaseY, hoodRearZ], [1.10, hoodBaseY, hoodRearZ],
    [-1.10, hoodRearY, hoodRearZ], [1.10, hoodRearY, hoodRearZ],
    [-1.01, hoodBaseY, hoodNoseZ], [1.01, hoodBaseY, hoodNoseZ],
    [-1.01, hoodNoseY, hoodNoseZ], [1.01, hoodNoseY, hoodNoseZ],
  ], white);
  // front fenders over the wheels, grille with chrome bars, headlights, turn signals and bumper
  pb.box(0, 1.15, hoodNoseZ + 0.005, 0.92, 0.40, 0.04, chrome); // grille surround
  pb.box(0, 1.15, hoodNoseZ + 0.035, 0.82, 0.30, 0.04, dark); // grille inset
  for (const gy of [1.07, 1.15, 1.23]) pb.box(0, gy, hoodNoseZ + 0.06, 0.80, 0.03, 0.02, chrome);
  pb.box(0, 0.62, L / 2 + 0.04, W - 0.1, 0.28, 0.22, chrome); // front bumper
  for (const s of [-1, 1]) {
    pb.box(s * 0.68, 1.20, hoodNoseZ + 0.03, 0.28, 0.20, 0.06, '#fffbe6', LAMP.head); // headlight
    pb.box(s * 0.68, 1.02, hoodNoseZ + 0.025, 0.24, 0.07, 0.04, '#f0a030'); // turn signal
    pb.box(s * 1.10, 1.08, frontWZ, 0.20, 0.16, 0.70, white); // front fender cap
    pb.box(s * 1.10, 0.92, frontWZ + 0.52, 0.20, 0.20, 0.22, white); // fender front stub
    pb.box(s * 1.10, 0.92, frontWZ - 0.52, 0.20, 0.20, 0.22, white); // fender rear stub
    pb.box(s * 1.115, 1.36, 2.24, 0.03, 0.38, 1.24, orange); // orange cab stripe
    slab([s > 0 ? 1.085 : -1.12, 1.28, 2.90], [0.035, 0, 0], [0, 0.16, 0], [-0.08, 0, 0.64], orange); // hood stripe
    pb.box(s * (hw - 0.035), 2.24, 2.12, 0.04, 0.46, 0.66, glass); // side window
    pb.box(s * 1.115, 1.66, 2.0, 0.035, 0.05, 0.18, dark); // door handle
    pb.box(s * (hw + 0.08), 2.12, 2.66, 0.14, 0.07, 0.07, dark); // mirror arm
    pb.box(s * (hw + 0.20), 2.12, 2.64, 0.08, 0.34, 0.18, dark); // mirror head
  }
  pb.box(0, 0.66, L / 2 + 0.17, 0.42, 0.2, 0.02, '#f2f0ea'); // front plate

  // cargo box: floor, roof, side walls, front wall — rear left open for the roll-up door
  const rear = -L / 2, front = L / 2 - 2.0, len = front - rear, mid = (front + rear) / 2;
  const floorY = 1.12, roofY = 3.32, wallH = roofY - floorY, wallMidY = (floorY + roofY) / 2;
  pb.box(0, floorY, mid, W - 0.04, 0.1, len, cargo); // cargo floor
  pb.box(0, roofY, mid, W, 0.14, len, white); // roof
  pb.box(0, wallMidY, front - 0.045, W - 0.16, wallH, 0.09, '#d9d4c8'); // front inner wall
  for (const s of [-1, 1]) {
    pb.box(s * (W / 2 - 0.035), wallMidY, mid, 0.07, wallH, len, white); // side wall
    pb.box(s * (W / 2 + 0.006), 2.05, mid, 0.02, 0.62, len - 0.16, orange); // orange livery band
    pb.box(s * (W / 2 + 0.006), 1.36, mid, 0.02, 0.14, len - 0.1, '#d9d5cc'); // lower trim
    pb.box(s * (W / 2 - 0.2), 1.0, rear - 0.02, 0.24, 0.16, 0.05, '#ff3046', LAMP.tail); // tail lamp
    pb.box(s * (W / 2 - 0.08), wallMidY, rear, 0.13, wallH, 0.12, white); // rear frame post
  }
  pb.box(0, roofY - 0.11, rear, W, 0.22, 0.13, white); // rear header
  pb.box(0, roofY - 0.11, rear - 0.07, W - 0.1, 0.11, 0.02, orange);
  pb.box(0, floorY - 0.02, rear, W - 0.24, 0.08, 0.14, steel); // rear sill

  // the roll-up door, raised up under the roof (open): pale slatted panel inside the opening's top
  const doorBot = roofY - 0.7, doorTop = roofY - 0.2;
  pb.box(0, (doorBot + doorTop) / 2, rear + 0.09, W - 0.32, doorTop - doorBot, 0.07, '#d6d8de');
  for (let y = doorBot + 0.1; y < doorTop - 0.03; y += 0.14) pb.box(0, y, rear + 0.05, W - 0.34, 0.025, 0.02, '#aeb2bc');
  for (const s of [-1, 1]) pb.box(s * (W / 2 - 0.2), (doorBot + doorTop) / 2, rear + 0.02, 0.05, doorTop - doorBot, 0.05, steel); // roll guides

  // cargo stacked halfway inside the open bay (rear half, up to about half the bay's height)
  const addBox = (x, base, z, sx, sy, sz, c) => pb.box(x, base + sy / 2, z, sx, sy, sz, c);
  const fy = floorY + 0.05;
  addBox(-0.72, fy, -2.86, 0.78, 0.62, 0.72, '#b98a5a');
  addBox(0.1, fy, -2.9, 0.7, 0.55, 0.65, '#c99c6a');
  addBox(0.82, fy, -2.82, 0.62, 0.7, 0.7, '#3f6fae');
  addBox(-0.78, fy, -2.02, 0.66, 0.72, 0.7, '#a9774d');
  addBox(-0.02, fy, -2.08, 0.82, 0.64, 0.74, '#d3b07a');
  addBox(0.78, fy, -2.02, 0.68, 0.56, 0.66, '#c99c6a');
  addBox(-0.72, fy, -1.25, 0.74, 0.6, 0.66, '#c99c6a');
  addBox(0.06, fy, -1.25, 0.68, 0.74, 0.68, '#e8e4dc');
  addBox(-0.66, fy + 0.62, -2.84, 0.66, 0.52, 0.6, '#c99c6a');
  addBox(0.16, fy + 0.55, -2.86, 0.66, 0.55, 0.62, '#b98a5a');
  addBox(-0.1, fy + 0.64, -2.06, 0.7, 0.5, 0.62, '#a9774d');
  addBox(0.72, fy + 0.7, -2.02, 0.52, 0.48, 0.54, '#d3b07a');
  addBox(-0.56, fy + 0.6, -1.25, 0.62, 0.52, 0.58, '#a9774d');
  addBox(-0.34, fy + 1.14, -2.8, 0.55, 0.44, 0.55, '#d3b07a');
  addBox(0.16, fy + 1.1, -2.1, 0.52, 0.42, 0.5, '#b98a5a');
  addBox(0.14, fy + 0.55, -2.9, 0.6, 0.04, 0.14, '#e2cf9e'); // packing tape on a visible box
  addBox(-0.72, fy + 0.62, -2.86, 0.6, 0.03, 0.14, '#e2cf9e');

  return pb;
}

/** The lowered loading ramp: a ribbed plate with side rails, built along z for rotation at the sill. */
function buildRamp(run, drop) {
  const RW = 0.92, RL = Math.hypot(run, drop);
  const pb = new PartBuilder();
  pb.box(0, 0, 0, RW, 0.06, RL, '#b8bdc7');
  for (let z = -RL / 2 + 0.16; z < RL / 2 - 0.05; z += 0.26) pb.box(0, 0.036, z, RW - 0.14, 0.02, 0.05, '#8e949f');
  for (const sx of [-1, 1]) pb.box(sx * (RW / 2 - 0.02), 0.045, 0, 0.05, 0.1, RL, '#5f6470');
  pb.box(0, -0.015, -RL / 2 - 0.05, RW, 0.05, 0.14, '#8e949f'); // foot lip
  return { pb, length: RL, width: RW };
}

/** Two movers facing each other with one shared box between them, with the crowd idle "jig" attributes. */
function buildMovers() {
  const pb = new PartBuilder();
  const T = MOVING_TRUCK_TUNING;
  const step = { bounce: T.idleBounce, sway: T.idleSway, freq: T.idleFreq };
  const people = [
    { x: -0.72, rot: Math.PI / 2, phase: 0.35 },
    { x: 0.72, rot: -Math.PI / 2, phase: 2.25 },
  ];
  for (const { x, rot, phase } of people) {
    const coat = OUTFITS[(Math.random() * OUTFITS.length) | 0] ?? '#2f6fd6';
    const skin = pickSkin();
    const p = person({ coat, legs: '#2f3d5c', shoes: '#22222a', skin, hair: HAIR[(Math.random() * HAIR.length) | 0] });
    // Forearms out to the shared box (person() arms hang at the sides by default).
    for (const s of [-1, 1]) {
      p.box(s * 0.3, 1.18, 0.32, 0.13, 0.13, 0.5, coat);
      p.box(s * 0.26, 1.16, 0.58, 0.12, 0.12, 0.12, skin);
    }
    dance(pb, p, x, 0, 0.02, rot, { phase, ...step });
  }
  // the single shared box held between them (static within the merged mesh)
  const bx = 0.58, by = 0.62, bz = 0.74, bc = 1.14;
  pb.box(0, bc, 0.06, bx, by, bz, '#b98a5a');
  pb.box(0, bc + by / 2 + 0.012, 0.06, bx + 0.02, 0.03, 0.15, PAINT.tape);
  pb.box(0, bc, 0.06 + bz / 2 + 0.012, 0.15, by, 0.025, PAINT.tape);
  pb.box(0.14, bc - 0.04, 0.06 + bz / 2 + 0.028, 0.2, 0.16, 0.02, '#f2efe6'); // shipping label
  return pb;
}

/** Turn a PartBuilder with dance() ranges into a dancerMaterial mesh (same attributes as easter-eggs mesh()). */
function dancerMesh(pb) {
  const g = pb.build().geometry;
  if (pb.dances?.length) {
    const n = g.getAttribute('position').count, A = new Float32Array(n * 4), X = new Float32Array(n * 3);
    for (const d of pb.dances) for (let i = d.start; i < d.end; i++) {
      A[i * 4] = d.phase; A[i * 4 + 1] = d.bounce; A[i * 4 + 2] = d.sway; A[i * 4 + 3] = d.base;
      X[i * 3] = d.ax; X[i * 3 + 1] = d.az; X[i * 3 + 2] = d.freq;
    }
    g.setAttribute('anim', new THREE.BufferAttribute(A, 4));
    g.setAttribute('animAxis', new THREE.BufferAttribute(X, 3));
  }
  const m = new THREE.Mesh(g, dancerMaterial());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// --- loose box pile in the side gap -----------------------------------------------------------------
function mergeFlat(geos) {
  const n = geos.reduce((s, g) => s + g.getAttribute('position').count, 0), pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.getAttribute('position').array, o); o += g.getAttribute('position').count * 3; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}
/** A slatted packing crate in unit space (1×1×1) for instancing. */
function crateGeometry() {
  const parts = [new THREE.BoxGeometry(0.92, 0.92, 0.92).toNonIndexed()];
  for (const y of [-0.34, 0, 0.34]) parts.push(new THREE.BoxGeometry(1, 0.08, 0.025).translate(0, y, 0.5).toNonIndexed(), new THREE.BoxGeometry(1, 0.08, 0.025).translate(0, y, -0.5).toNonIndexed());
  for (const x of [-0.42, 0.42]) parts.push(new THREE.BoxGeometry(0.09, 1, 0.025).translate(x, 0, 0.5).toNonIndexed(), new THREE.BoxGeometry(0.09, 1, 0.025).translate(x, 0, -0.5).toNonIndexed());
  for (const g of parts) { g.deleteAttribute('uv'); g.deleteAttribute('normal'); }
  return mergeFlat(parts);
}
function snapQuarter(a, q) {
  const step = Math.PI / 2, t = Math.round(a / step) * step;
  return t + (a - t) * q;
}
function bounceOff(p, x, z, nx, nz) {
  p.x = x; p.z = z;
  const vn = p.vx * nx + p.vz * nz;
  if (vn < 0) { p.vx -= nx * vn * 1.35; p.vz -= nz * vn * 1.35; }
}

class BoxPile {
  constructor(scene, city, traffic, spot) {
    this.scene = scene; this.city = city; this.traffic = traffic;
    const T = MOVING_TRUCK_TUNING;
    this.items = [];
    this.movers = [];
    this.solids = [];
    this.x = spot.x; this.z = spot.z;
    this.clock = 0;

    const cardGeo = new THREE.BoxGeometry(1, 1, 1);
    const crateGeo = crateGeometry();
    this.geos = [cardGeo, crateGeo];
    const make = (geo, n, name) => {
      const m = new THREE.InstancedMesh(geo, toon('#ffffff'), n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.count = 0;
      m.visible = false;
      m.name = name;
      for (let i = 0; i < n; i++) m.setColorAt(i, _c.set('#ffffff'));
      scene.add(m);
      return m;
    };
    this.cardMesh = make(cardGeo, T.cardboard, 'moving-truck-boxes');
    this.crateMesh = make(crateGeo, T.crates, 'moving-truck-crates');

    // world frame of the spot: local +x = right of travel (yaw), local +z = forward
    const yaw = spot.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.yaw = yaw; this.fx = fx; this.fz = fz; this.rx = rx; this.rz = rz;
    const toWorld = (lx, lz) => [spot.x + rx * lx + fx * lz, spot.z + rz * lx + fz * lz];
    const dir = -spot.wallSide; // local x direction from the truck toward the gap
    const gap = spot.gap;
    const usable = Math.max(0.8, gap - 0.78);
    const span = Math.min(usable, 3.6);
    const cols = Math.max(2, Math.min(4, Math.round(span / 0.78)));
    const rows = 3;
    const cellW = span / cols;
    const rowZ = [-0.84, 0, 0.84];
    const pileStart = 0.39; // m from the truck's gap-side flank
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push([c, r]);

    const total = T.cardboard + T.crates;
    const stackTop = new Array(cells.length).fill(0);
    for (let i = 0; i < total; i++) {
      const isCrate = i % 4 === 3 && this.items.filter((q) => q.crate).length < T.crates;
      const cell = cells[i % cells.length];
      const [c, r] = cell;
      const jx = (Math.random() - 0.5) * 0.14, jz = (Math.random() - 0.5) * 0.14;
      const lx = dir * (pileStart + (c + 0.5) * cellW + jx);
      const lz = rowZ[r] + (Math.random() - 0.5) * 0.16;
      const [wx, wz] = toWorld(lx, lz);
      const sx = isCrate ? 0.64 + Math.random() * 0.14 : 0.58 + Math.random() * 0.16;
      const sy = isCrate ? 0.48 + Math.random() * 0.16 : 0.44 + Math.random() * 0.16;
      const sz = isCrate ? 0.6 + Math.random() * 0.14 : 0.52 + Math.random() * 0.16;
      const ground = groundAt(wx, wz) + (this.city.surface?.heightAt?.(wx, wz) ?? 0);
      // stack on the previous box in this cell (or the ground for the first layer)
      const ci = cells.indexOf(cell);
      const base = stackTop[ci] > 0 ? stackTop[ci] : ground;
      const cy = base + sy / 2;
      stackTop[ci] = cy + sy / 2;
      const mesh = isCrate ? this.crateMesh : this.cardMesh;
      const idx = this.items.filter((q) => q.crate === isCrate).length;
      const colors = isCrate ? PAINT.crate : PAINT.card;
      mesh.setColorAt(idx, _c.set(colors[(Math.random() * colors.length) | 0]));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.count = Math.max(mesh.count, idx + 1);
      mesh.visible = true;
      const p = {
        crate: isCrate, mesh, idx, sx, sy, sz, x: wx, y: cy, z: wz,
        vx: 0, vy: 0, vz: 0, yaw: yaw + (Math.random() - 0.5) * 0.7, pitch: 0, roll: 0,
        wy: 0, wp: 0, wr: 0, h: sy / 2, r: 0.5 * Math.hypot(sx, sz) * 0.82,
        settled: true, t: 0, kickT: 0,
      };
      this.items.push(p);
      this.draw(p);
    }
    this.cardMesh.instanceMatrix.needsUpdate = true;
    this.crateMesh.instanceMatrix.needsUpdate = true;
  }

  floorAt(x, z) {
    return groundAt(x, z) + (this.city.surface?.heightAt?.(x, z) ?? 0);
  }

  spin(p, w) {
    p.wy = (Math.random() - 0.5) * w;
    p.wp = (Math.random() - 0.5) * w * 1.2;
    p.wr = (Math.random() - 0.5) * w * 1.2;
  }

  wakeNear(p) {
    for (const q of this.items) {
      if (q === p || !q.settled) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (dx * dx + dz * dz > 1.96 || Math.abs(q.y - p.y) > 1.5) continue;
      q.settled = false; q.t = 0; q.kickT = 0.12;
      q.vx = (Math.random() - 0.5) * 0.8; q.vz = (Math.random() - 0.5) * 0.8; q.vy = 0.2;
      this.spin(q, 1.5);
    }
  }

  draw(p) {
    _e.set(p.pitch, p.yaw, p.roll, 'YXZ');
    _m.compose(_p.set(p.x, p.y, p.z), _q.setFromEuler(_e), _s.set(p.sx, p.sy, p.sz));
    p.mesh.setMatrixAt(p.idx, _m);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Per frame: light physics, kicked by the player's car and the traffic, bouncing off walls and the truck. */
  update(dt, player, solids) {
    this.clock += dt;
    if (!this.items.length) return;
    const movers = this.movers;
    movers.length = 0;
    let n = 0;
    const mover = (x, z, y, r, vx, vz) => {
      const m = movers[n] ?? (movers[n] = {});
      m.x = x; m.z = z; m.y = y; m.r = r; m.vx = vx; m.vz = vz;
      n++;
    };
    if (player.elev < 1.5 && (player.pos.x - this.x) ** 2 + (player.pos.z - this.z) ** 2 < 3600) {
      const fx = Math.sin(player.heading), fz = Math.cos(player.heading), y = player.pos.y ?? 0;
      for (const c of player.circles) mover(player.pos.x + fx * c.off, player.pos.z + fz * c.off, y, c.r, player.vel.x, player.vel.y);
    }
    const v = this._v ?? (this._v = {});
    for (const car of this.traffic.cars) {
      if ((car.pool && !car.path) || (car.pos.x - this.x) ** 2 + (car.pos.z - this.z) ** 2 > 3600) continue;
      this.traffic.velocityOf(car, v);
      if (v.x * v.x + v.z * v.z < 0.5) continue;
      const y = car.model.root.position.y;
      for (const c of car.circles) mover(c.x, c.z, y, c.r, v.x, v.z);
    }
    movers.length = n;

    let any = false;
    for (const p of this.items) {
      p.kickT = Math.max(0, p.kickT - dt);
      if (!p.kickT) {
        for (const m of movers) {
          const dx = p.x - m.x, dz = p.z - m.z, rr = m.r + p.r;
          if (dx * dx + dz * dz > rr * rr || Math.abs(p.y - m.y) > 2.6) continue;
          const sp = Math.hypot(m.vx, m.vz);
          if (sp < 0.45) continue;
          const d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d, k = 0.86;
          p.x = m.x + nx * rr; p.z = m.z + nz * rr;
          p.vx = m.vx * k + nx * 1.2 + (Math.random() - 0.5) * 0.8;
          p.vz = m.vz * k + nz * 1.2 + (Math.random() - 0.5) * 0.8;
          p.vy = 1.1 + sp * 0.08 + Math.random() * 0.5;
          this.spin(p, 2.5 + sp * 0.35);
          p.settled = false; p.t = 0; p.kickT = 0.22;
          this.wakeNear(p);
          any = true;
          break;
        }
      }
      if (p.settled) continue;
      any = true;
      p.t += dt;
      const air = Math.exp(-0.85 * dt);
      p.vx *= air; p.vz *= air;
      p.vy -= 16 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.yaw += p.wy * dt; p.pitch += p.wp * dt; p.roll += p.wr * dt;
      const floor = this.floorAt(p.x, p.z) + p.h;
      if (p.y < floor) {
        p.y = floor;
        if (p.vy < -1.8) {
          p.vy *= -0.24;
          const f = 0.62;
          p.vx *= f; p.vz *= f; p.wy *= f; p.wp *= f; p.wr *= f;
        } else {
          p.vy = 0;
          const f = Math.exp(-5 * dt), g = Math.exp(-8 * dt);
          p.vx *= f; p.vz *= f; p.wy *= g; p.wp *= g; p.wr *= g;
          const q = Math.exp(-12 * dt);
          p.pitch = snapQuarter(p.pitch, q); p.roll = snapQuarter(p.roll, q);
        }
      }
      // buildings / walls (tall colliders only, like the trash pile) and the standing truck
      const res = this.city.world.resolveCircle(p.x, p.z, p.r, _res, TALL_ONLY);
      if (res.hit) bounceOff(p, res.x, res.z, res.nx, res.nz);
      for (const c of solids) {
        const dx = p.x - c.x, dz = p.z - c.z, rr = c.r + p.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || p.y - p.h > c.top) continue;
        const d = Math.sqrt(d2) || 1, nx = dx / d, nz = dz / d;
        bounceOff(p, c.x + nx * rr, c.z + nz * rr, nx, nz);
      }
      if (p.t > 0.4 && p.y <= floor + 0.01 && p.vx * p.vx + p.vz * p.vz < 0.04 && Math.abs(p.wp) + Math.abs(p.wr) < 0.5) {
        p.settled = true;
        p.vx = p.vy = p.vz = 0; p.wp = p.wr = p.wy = 0;
        p.pitch = snapQuarter(p.pitch, 0); p.roll = snapQuarter(p.roll, 0);
      }
      this.draw(p);
    }
    if (any) {
      this.cardMesh.instanceMatrix.needsUpdate = true;
      this.crateMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** The player's car through the box pile: scatter boxes with almost no speed loss. Returns new hits. */
  contact(player) {
    const p = player.pos;
    if (player.elev > 1.5 || (p.x - this.x) ** 2 + (p.z - this.z) ** 2 > 3600) return 0;
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    const sp = Math.hypot(player.vel.x, player.vel.y);
    let hits = 0;
    for (const c of player.circles) {
      const cx = p.x + fx * c.off, cz = p.z + fz * c.off;
      for (const box of this.items) {
        if (box.kickT > 0) continue;
        const dx = box.x - cx, dz = box.z - cz, rr = c.r + box.r;
        if (dx * dx + dz * dz >= rr * rr) continue;
        const d = Math.hypot(dx, dz) || 1e-4, nx = dx / d, nz = dz / d;
        if (sp < 0.3) { box.x += nx * 0.02; box.z += nz * 0.02; this.draw(box); continue; }
        box.x = cx + nx * rr; box.z = cz + nz * rr;
        const k = 0.88;
        box.vx = player.vel.x * k + nx * (0.8 + sp * 0.04) + (Math.random() - 0.5) * 0.8;
        box.vz = player.vel.y * k + nz * (0.8 + sp * 0.04) + (Math.random() - 0.5) * 0.8;
        box.vy = 1.0 + sp * 0.09 + Math.random() * 0.5;
        this.spin(box, 2.5 + sp * 0.35);
        box.settled = false; box.t = 0; box.kickT = 0.28;
        this.wakeNear(box);
        // a light cardboard box barely slows the car: minimal speed loss per box
        player.vel.x *= MOVING_TRUCK_TUNING.boxDrag;
        player.vel.y *= MOVING_TRUCK_TUNING.boxDrag;
        hits++;
      }
    }
    return hits;
  }

  clear() {
    this.items.length = 0;
    this.cardMesh.count = this.crateMesh.count = 0;
    this.cardMesh.visible = this.crateMesh.visible = false;
  }

  dispose() {
    this.clear();
    this.scene.remove(this.cardMesh, this.crateMesh);
    for (const g of this.geos) g.dispose();
  }
}

// --- the whole static cluster ------------------------------------------------------------------------
export class MovingTruckStop {
  constructor({ scene, city, traffic, spot, amber, hazardGeo }) {
    this.scene = scene; this.city = city; this.traffic = traffic; this.spot = spot;
    this.x = spot.x; this.z = spot.z;
    this.clock = 0;
    const T = MOVING_TRUCK_TUNING;
    const L = T.truckLen, W = T.truckWid;
    const yaw = spot.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);

    const root = new THREE.Group();
    root.name = 'moving-truck-cluster';
    root.position.set(spot.x, groundAt(spot.x, spot.z), spot.z);
    root.rotation.order = 'YXZ';
    root.rotation.y = yaw;
    scene.add(root);
    this.root = root;
    this.geos = [];

    // truck body, cargo and raised roll-up door (one vertex-coloured mesh)
    const bodyMesh = new THREE.Mesh(buildTruckBody().build().geometry, vehicleMaterial());
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    root.add(bodyMesh);
    this.geos.push(bodyMesh.geometry);

    // lowered loading ramp at the rear sill, sloping to the alley floor
    const rearZ = -L / 2, sillY = 1.17, run = 2.34, drop = sillY - 0.06;
    const ramp = buildRamp(run, drop);
    const rampMesh = new THREE.Mesh(ramp.pb.build().geometry, vehicleMaterial());
    rampMesh.castShadow = true;
    rampMesh.position.set(0, (sillY + 0.06) / 2, rearZ - run / 2);
    rampMesh.rotation.x = -Math.atan2(drop, run);
    root.add(rampMesh);
    this.geos.push(rampMesh.geometry);

    // blinking hazard lamps on the truck corners (shared ambient amber material)
    const lamps = [
      [-W / 2 + 0.14, 1.42, rearZ - 0.03], [W / 2 - 0.14, 1.42, rearZ - 0.03],
      [-0.86, 0.93, L / 2 + 0.03], [0.86, 0.93, L / 2 + 0.03],
    ];
    for (const [lx, ly, lz] of lamps) {
      const m = new THREE.Mesh(hazardGeo, amber);
      m.position.set(lx, ly, lz);
      m.scale.set(1.1, 1.1, 1.1);
      root.add(m);
    }

    // two movers with one shared box, standing behind the ramp foot
    const movers = dancerMesh(buildMovers());
    movers.position.set(0, 0, rearZ - run - 0.55);
    root.add(movers);
    this.movers = movers;
    this.geos.push(movers.geometry);

    // static temporary circle colliders for the truck body (solid to the player and box debris)
    this.colliders = TRUCK_COLLIDER_OFFSETS.map((o) => city.world.addCircle(spot.x + fx * o, spot.z + fz * o, TRUCK_COLLIDER_R, 'truck'));

    // the loose box pile in the car-width side gap next to the truck
    this.pile = new BoxPile(scene, city, traffic, spot);
    this.solids = TRUCK_COLLIDER_OFFSETS.map((o) => ({ x: spot.x + fx * o, z: spot.z + fz * o, r: TRUCK_COLLIDER_R, top: root.position.y + 3.5 }));
  }

  /** Per frame: light physics for the boxes, kicked by the player and traffic. */
  update(dt, player) {
    this.clock += dt;
    this.pile.update(dt, player, this.solids);
  }

  /** Player car through the gap's box pile. Returns new scatter hits. */
  contactBoxes(player) {
    return this.pile.contact(player);
  }

  /** Remove the entire cluster: colliders, truck, ramp, hazard lamps, movers, shared box and box debris. */
  dispose() {
    for (const c of this.colliders) this.city.world.remove(c);
    this.colliders.length = 0;
    this.scene.remove(this.root);
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    this.pile.dispose();
  }
}
