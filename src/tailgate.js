// tailgate.js — the South Stadium Lot, directly south of Soldier Field (Museum Campus / Lake Shore Drive):
//   • a long oval surface parking lot (its long axis north-south): painted bays in north-south rows between
//     clear drivable aisles, a perimeter kerb, planted islands outside the oval, and a ramp up from the road in
//     (S Special Olympics Dr: a baked street, Roosevelt Rd carried on east across the Drive) on the west. All static
//     geometry goes through StaticBuilder (merged into
//     the city's meshes, culled with them by draw-distance.js / occlusion.js).
//     A path runs north from the lot and loops tightly round Soldier Field.
//   • Sunday football tailgates from September 1 through New Year's Day (calendar.js isTailgateTime): parked
//     SUVs / sedans / pickups fill the bays, tailgate clusters of charcoal grills, folding camp chairs and
//     coolers sit behind them with seated and standing fans, and pairs toss a football back and forth in
//     random directions. Shirts, hoodies and knit hats are plain navy blue and orange (generic, no logos).
//   • outside the window only a handful of routine Museum Campus cars stay in the lot; the event's cars,
//     props and fans are hidden and their colliders switched off.
// Lightweight props knock and scatter (grills smother their smoke), parked tailgate cars use the city's
// ParkedCars set (solid, wakeable), and the fans are tracked by pedestrian.js so they dodge vehicles.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { PALETTE, vehicleMaterial, toon } from './materials.js';
import { GEO, place } from './builder.js';
import { SLAB_H, mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { pushGeo } from './street-dining.js';
import { isTailgateTime } from './calendar.js';
import { pickSkin } from './easter-eggs.js';
import { PARKED } from './street-parking.js';
import { BARE, bareCrown, fallLeaves } from './trees.js';

// --- layout constants ----------------------------------------------------------------------------------
export const LOT = {
  cx: 792, cz: 2040, // centre: south of Soldier Field (792, 1806); apron ends near z 1974, map ends near z 2096
  rx: 40, rz: 52, // oval half-axes: the long axis runs north-south
  y: 0.42, // lot surface height (just over the campus grass slab)
  power: 2.6, // superellipse exponent: a long rounded loop
};
// the ramp up from S Special Olympics Dr (the baked road in, 10 m wide, on the lot's centre line from x 728) onto the lot
const RAMP = { x0: 734, hw: 5 };
const STALL_W = 2.8, STALL_D = 5.4;
const ROW_OUTER = 31.2; // outer edge of the outermost car row from the lot centre line
// Soldier Field and the half-axes of the path loop round it: a rounded box (superellipse, exponent 8) just clear of
// its walls (the stone bases' street fronts 90 m out east and west, their corners 80 m north and south)
const SF = { x: 792, z: 1806, rx: 96, rz: 110 };
const NAVY = ['#14264a', '#1b3160', '#0f1e3d'];
const ORANGE = ['#e86a1c', '#f07f2a', '#d95d12'];
const FAN_TOP = [...NAVY, ...ORANGE];
const GRASS = '#5f8c3a', SHRUB = ['#4f7f36', '#6a9a3e', '#3f6b33'];

/** Inside the oval (scaled by k about its centre)? */
function inOval(x, z, k = 1) {
  const ax = Math.abs(x - LOT.cx) / (LOT.rx * k), az = Math.abs(z - LOT.cz) / (LOT.rz * k);
  return ax ** LOT.power + az ** LOT.power <= 1;
}
/** Oval outline as a closed polyline of [x, z] points. */
function ovalRing(n = 80, k = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    out.push([
      LOT.cx + Math.sign(c) * Math.abs(c) ** (2 / LOT.power) * LOT.rx * k,
      LOT.cz + Math.sign(s) * Math.abs(s) ** (2 / LOT.power) * LOT.rz * k,
    ]);
  }
  return out;
}

// --- stall grid ----------------------------------------------------------------------------------------
/** Every painted bay: centre, yaw (nose-in), row index. Rows run north-south; clear of the aisles and driveways. */
function makeStalls() {
  const { cx, cz, rz } = LOT;
  // four nose-to-nose pairs north-south (eight car rows), with 6.4 m aisles between them:
  // [-31.2..-20.4] | aisle | [-14.0..-3.2] | centre aisle | [+3.2..+14.0] | aisle | [+20.4..+31.2]
  // each pair is nose-to-nose so the cars' tails face the aisles where the tailgates open
  const rows = [
    { x0: cx - 31.2, head: 1 },
    { x0: cx - 25.8, head: -1 },
    { x0: cx - 14.0, head: 1 },
    { x0: cx - 8.6, head: -1 },
    { x0: cx + 3.2, head: 1 },
    { x0: cx + 8.6, head: -1 },
    { x0: cx + 20.4, head: 1 },
    { x0: cx + 25.8, head: -1 },
  ];
  const stalls = [];
  rows.forEach((r, ri) => {
    const xc = r.x0 + STALL_D / 2;
    for (let z = cz - rz + 8 + STALL_W / 2; z < cz + rz - 8; z += STALL_W) {
      // central east-west aisle (wider west half for the way in from the west)
      if (Math.abs(z - cz) < (r.x0 < cx ? 6.4 : 3.4)) continue;
      const corners = [[r.x0 + 0.15, z - STALL_W / 2], [r.x0 + STALL_D - 0.15, z - STALL_W / 2], [r.x0 + STALL_D - 0.15, z + STALL_W / 2], [r.x0 + 0.15, z + STALL_W / 2]];
      if (!corners.every(([px, pz]) => inOval(px, pz, 0.93))) continue;
      stalls.push({ x: xc, z, yaw: r.head > 0 ? Math.PI / 2 : -Math.PI / 2, head: r.head, row: ri, x0: r.x0 });
    }
  });
  return stalls;
}

// --- static lot geometry -------------------------------------------------------------------------------
export function buildTailgateLot(ctx) {
  const { B, world, surface, keepClear } = ctx;
  const { cx, cz, rx, rz } = LOT;
  const y = LOT.y; // (StaticBuilder y values are relative to the terrain elevation)
  const asphalt = PALETTE.asphalt; // the city's road asphalt, read at build time (winter swaps the palette)
  const ring = ovalRing(84);
  // the oval pavement slab (merged static geometry)
  B.extrude({ outer: ring, holes: [] }, SLAB_H, y, asphalt, PALETTE.curb, { cast: false, surface: 'asphalt' }, { cast: false });
  surface.addPolygon({ outer: ring, holes: [] }, LOT.y);
  keepClear.push({ poly: ovalRing(40, 1.08) });
  // heavy tailgate chatter: the city's crowd babble cue plays loud across the lot
  const chatter = (ctx.chatter ??= []);
  for (const [x, z] of [[cx, cz], [cx, cz - 34], [cx, cz + 34]]) chatter.push({ x, z, r0: 26, r1: 100, size: 1 });
  // the way in: S Special Olympics Dr (a baked street, on from Roosevelt Rd across the Drive) runs at street level into
  // the lot's centre aisle; its last stretch rises up a gentle ramp onto the lot (which sits on the lawn), and runs on
  // hidden under the slab so the lawn is cut clear of the ramp's foot
  const ramp = { x0: RAMP.x0, x1: cx - rx + 0.4, hw: RAMP.hw };
  const rampY0 = 0.025, rampY1 = y - 0.006; // (just over the road's paint at its foot, just under the lot's top at its head)
  const rp = (x, l, h) => [x, h, cz + l];
  B.face(rp(ramp.x0, -ramp.hw, rampY0), rp(ramp.x0, ramp.hw, rampY0), rp(ramp.x1, ramp.hw, rampY1), rp(ramp.x1, -ramp.hw, rampY1), [0, 1, 0], asphalt, { cast: false, surface: 'asphalt' });
  for (const s of [-1, 1]) B.face(rp(ramp.x0, s * ramp.hw, 0), rp(ramp.x1, s * ramp.hw, 0), rp(ramp.x1, s * ramp.hw, rampY1), rp(ramp.x0, s * ramp.hw, rampY0), [0, 0, s], PALETTE.curb, { cast: false });
  surface.addSlope(ramp.x0, cz, ramp.x1, cz, ramp.hw, rampY0, rampY1);
  // put the lot on the city map (minimap, big map and route map; the road in is one of the city's streets)
  if (ctx.map) ctx.map.tailgate = { lot: ring };
  // a path straight out of the lot's north end that loops tightly round Soldier Field
  const py0 = y - 0.01, py1 = y + 0.035;
  const ringPts = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    ringPts.push(SF.x + Math.sign(c) * Math.abs(c) ** 0.25 * SF.rx, SF.z + Math.sign(s) * Math.abs(s) ** 0.25 * SF.rz);
  }
  B.sweep(ringPts, true, -3, 3, py0, py1, asphalt, { cast: false, surface: 'asphalt' });
  const pz0 = SF.z + SF.rz - 2, pz1 = cz - rz + 2; // (from the loop's south side to just inside the lot)
  B.box(cx - 3, py0, pz0, cx + 3, py1, pz1, asphalt, { cast: false, surface: 'asphalt' });
  surface.addRect(cx - 3, pz0, cx + 3, pz1, LOT.y - 0.012);
  keepClear.push({ x0: cx - 4.5, x1: cx + 4.5, z0: pz0, z1: pz1 }); // (no tree from the stadium's ring of them on it)
  // painted bays: divider line either side of each stall, a short T at the nose; merged, no shadows
  const stalls = makeStalls();
  const Y = y + 0.014;
  for (const s of stalls) {
    const x0 = s.x0 + 0.12, x1 = s.x0 + STALL_D - 0.12;
    B.quad(x0, s.z - STALL_W / 2 - 0.055, x1, s.z - STALL_W / 2 + 0.055, Y, PALETTE.laneWhite, { cast: false });
    B.quad(x0, s.z + STALL_W / 2 - 0.055, x1, s.z + STALL_W / 2 + 0.055, Y, PALETTE.laneWhite, { cast: false });
  }
  for (const x of [cx - ROW_OUTER - 0.35, cx + ROW_OUTER + 0.35]) {
    // outer aisle edge lines down the long west / east sides
    for (let z = cz - rz + 14; z < cz + rz - 14; z += 4) {
      if (inOval(x, z, 0.97) && inOval(x, z + 2.2, 0.97)) B.quad(x - 0.07, z, x + 0.07, z + 2.2, Y, PALETTE.laneWhite, { cast: false });
    }
  }
  // four planted islands just outside the oval (grass, shrub clumps, a tree each), kerbed and solid
  const beds = [[cx - rx * 1.06, cz - rz * 0.78], [cx + rx * 1.06, cz - rz * 0.78], [cx - rx * 1.06, cz + rz * 0.78], [cx + rx * 1.06, cz + rz * 0.78]];
  const rng = mulberry32(9012);
  for (const [bx, bz] of beds) {
    const hw = 4.2, hd = 11;
    B.box(bx - hw, y - 0.04, bz - hd, bx + hw, y + 0.2, bz + hd, PALETTE.curb, { cast: false });
    B.box(bx - hw + 0.4, y + 0.2, bz - hd + 0.4, bx + hw - 0.4, y + 0.28, bz + hd - 0.4, GRASS, { cast: false });
    for (let k = 0; k < 5; k++) {
      const px = bx - hw + 2 + rng() * (hw * 2 - 4), pz = bz - hd + 1.3 + rng() * (hd * 2 - 2.6);
      B.geometry(GEO.ico, place(px, y + 0.62, pz, 0.8 + rng() * 0.5, 0.55, 0.8 + rng() * 0.5, rng() * 6), SHRUB[k % SHRUB.length], { cast: false });
    }
    // one small street tree per island
    B.box(bx - 0.12, y + 0.28, bz - 0.12, bx + 0.12, y + 2.1, bz + 0.12, PALETTE.trunk, { cast: false });
    if (BARE) bareCrown(B, bx, bz, y + 0.28, 1.2, y + 4.3);
    else B.geometry(GEO.ico, place(bx, y + 2.9, bz, 1.8, 1.5, 1.8, 0.3), fallLeaves(bx, bz)?.[1] ?? PALETTE.leaf2);
    world.addBox(bx - hw, bz - hd, bx + hw, bz + hd, 'tailgate-island');
    keepClear.push({ x: bx, z: bz, r: 14 });
  }
  return new TailgateEvent(ctx, stalls);
}

// --- prop models (white where the instance colour tints them) -----------------------------------------
function modelGeo(draw) {
  const pb = new PartBuilder();
  draw(pb);
  return pb.build().geometry;
}
const GRILL_H = 0.86, CHAIR_R = 0.42, COOLER_R = 0.4;
function grillGeo() {
  return modelGeo((pb) => {
    // charcoal kettle grill: dark bowl, grate, three legs, ash tray
    pushGeo(pb, new THREE.CylinderGeometry(0.42, 0.32, 0.34, 9).translate(0, 0.56, 0), new THREE.Matrix4(), '#2c2e36');
    pushGeo(pb, new THREE.CylinderGeometry(0.4, 0.4, 0.05, 9).translate(0, 0.76, 0), new THREE.Matrix4(), '#9aa1ad');
    pushGeo(pb, new THREE.CylinderGeometry(0.28, 0.28, 0.04, 8).translate(0, 0.8, 0), new THREE.Matrix4(), '#3b3d46');
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4;
      pb.box(Math.cos(a) * 0.26, 0.25, Math.sin(a) * 0.26, 0.06, 0.5, 0.06, '#3b3d46');
    }
  });
}
function chairGeo() {
  return modelGeo((pb) => {
    // folding camp chair: fabric seat + back (white, tinted), crossed metal legs
    pb.box(0, 0.46, 0, 0.56, 0.07, 0.52, '#ffffff');
    pb.box(0, 0.83, -0.23, 0.56, 0.62, 0.07, '#ffffff');
    for (const s of [-1, 1]) {
      pb.box(s * 0.27, 0.24, 0.2, 0.05, 0.5, 0.05, '#b6bac4');
      pb.box(s * 0.27, 0.24, -0.2, 0.05, 0.5, 0.05, '#b6bac4');
      pb.box(s * 0.3, 0.62, 0.02, 0.05, 0.62, 0.05, '#b6bac4');
    }
    pb.box(0, 0.62, 0.22, 0.6, 0.05, 0.05, '#b6bac4');
  });
}
function coolerGeo() {
  return modelGeo((pb) => {
    // camping cooler: tinted body, pale lid, handle
    pb.box(0, 0.22, 0, 0.62, 0.42, 0.4, '#ffffff');
    pb.box(0, 0.46, 0, 0.66, 0.08, 0.44, '#dfe2ea');
    pb.box(0, 0.42, 0.22, 0.3, 0.05, 0.05, '#9aa1ad');
  });
}

// --- spectator models (cut-down low-poly fans, white where tinted) --------------------------------------
function standBodyGeo() {
  return modelGeo((pb) => {
    pb.box(0, 1.2, 0, 0.44, 0.62, 0.27, '#ffffff'); // torso / hoodie (arms are separate meshes so throwers can swing them)
  });
}
/** One arm, hanging from its shoulder pivot at the origin (tinted like the shirt). */
function armGeo() {
  return modelGeo((pb) => {
    pb.box(0, -0.26, 0, 0.13, 0.52, 0.15, '#ffffff');
  });
}
function standLegsGeo() {
  return modelGeo((pb) => {
    for (const s of [-1, 1]) pb.box(s * 0.11, 0.45, 0, 0.17, 0.9, 0.2, '#ffffff');
  });
}
function standSkinGeo() {
  return modelGeo((pb) => {
    pb.box(0, 1.66, 0, 0.24, 0.28, 0.24, '#ffffff'); // head
    pb.box(0, 1.54, 0, 0.15, 0.09, 0.16, '#ffffff'); // neck
  });
}
function standHatGeo() {
  return modelGeo((pb) => {
    pb.box(0, 1.84, 0, 0.28, 0.16, 0.28, '#ffffff'); // knit cap
    pb.box(0, 1.77, 0, 0.3, 0.07, 0.3, '#ffffff'); // cuff
  });
}
function seatBodyGeo() {
  return modelGeo((pb) => {
    pb.box(0, 0.72, 0, 0.44, 0.56, 0.27, '#ffffff');
    for (const s of [-1, 1]) pb.box(s * 0.29, 0.72, 0.08, 0.12, 0.44, 0.15, '#ffffff');
  });
}
function seatLegsGeo() {
  return modelGeo((pb) => {
    pb.box(0, 0.47, 0.2, 0.38, 0.16, 0.46, '#ffffff');
    for (const s of [-1, 1]) pb.box(s * 0.1, 0.25, 0.42, 0.14, 0.5, 0.14, '#ffffff');
  });
}
function seatSkinGeo() {
  return modelGeo((pb) => pb.box(0, 1.12, 0, 0.24, 0.28, 0.24, '#ffffff'));
}
function seatHatGeo() {
  return modelGeo((pb) => {
    pb.box(0, 1.3, 0, 0.28, 0.16, 0.28, '#ffffff');
    pb.box(0, 1.23, 0, 0.3, 0.07, 0.3, '#ffffff');
  });
}
function ballGeo() {
  return modelGeo((pb) => pushGeo(pb, new THREE.IcosahedronGeometry(1, 1), new THREE.Matrix4(), '#c8692a'));
}
// --- 5×5 pop-up shade canopies (4 thin legs + a four-sided pyramid roof, tinted navy / orange) ------------
function tentRoofGeo() {
  const pb = new PartBuilder(), hw = 2.5, eave = 2.3, apex = 3.3;
  const c = [[-hw, eave, -hw], [hw, eave, -hw], [hw, eave, hw], [-hw, eave, hw]];
  const pos = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    pos.push(0, apex, 0, b[0], b[1], b[2], a[0], a[1], a[2]); // outer face
    pos.push(0, apex, 0, a[0], a[1], a[2], b[0], b[1], b[2]); // underside
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  pushGeo(pb, g, new THREE.Matrix4(), '#ffffff');
  return pb.build().geometry;
}
function tentLegGeo() {
  return modelGeo((pb) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.box(sx * 2.35, 1.15, sz * 2.35, 0.1, 2.3, 0.1, '#c7cbd6');
  });
}

// --- the event -----------------------------------------------------------------------------------------
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0), _xAxis = new THREE.Vector3(1, 0, 0), _zAxis = new THREE.Vector3(0, 0, 1), _col = new THREE.Color(), _e = new THREE.Euler();
const _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _m4A = new THREE.Matrix4();
const _frustum = new THREE.Frustum(), _vp = new THREE.Matrix4(), _sphere = new THREE.Sphere();
const _box = { x0: 0, x1: 0, z0: 0, z1: 0, y1: 0 };

export class TailgateEvent {
  constructor(ctx, stalls) {
    this.ctx = ctx;
    this.stalls = stalls;
    this.gy = groundAt(LOT.cx, LOT.cz) + LOT.y; // world height of the lot surface (StaticBuilder y is relative, these are world)
    this.rng = mulberry32(31337);
    const rng = this.rng;
    this.group = new THREE.Group();
    this.group.name = 'tailgate-south-lot';
    (ctx.dynamic ??= []).push(this.group);
    this.clock = 0;
    this.time = 0;
    this.clockCheck = 1;
    this.active = false;
    this._force = null; // story override: true = on, false = off, null = follow the seasonal clock
    this._smokeOn = true; // story override: grill smoke can be muted while the tailgate props stay on
    this.hits = 0;
    this.fans = []; // { proxy, kind: 'stand' | 'seat', i, x, z, yaw }
    this.tosses = [];
    this.grills = [];
    this.props = [];
    this.byType = { grill: [], chair: [], cooler: [] };
    this.debris = { grill: [], chair: [], cooler: [] };
    this.smokeAcc = 0;
    this.cellSize = 8;
    this.grid = new Map();

    // --- parked cars: a handful of routine Museum Campus cars, and the event-day fleet -------------------
    const used = new Set();
    const routineSpots = [];
    const routineCount = 8;
    const carPool = PARKED.filter(([kind]) => kind !== 'van'); // the usual parked pool, never the van
    for (let k = 0; k < routineCount * 6 && routineSpots.length < routineCount; k++) {
      const i = Math.floor(rng() * stalls.length);
      if (used.has(i) || routineSpots.some((j) => Math.abs(stalls[j].z - stalls[i].z) < 18 && stalls[j].row === stalls[i].row)) continue;
      used.add(i);
      routineSpots.push(i);
      const s = stalls[i];
      const [kind, paint] = carPool[Math.floor(rng() * carPool.length)];
      ctx.parked.add(ctx, kind, paint, s.x, s.z, s.yaw);
    }
    // open bays for football toss: a few clear bays in a row
    const byRow = new Map();
    stalls.forEach((s, i) => { if (!used.has(i)) (byRow.get(s.row) ?? byRow.set(s.row, []).get(s.row)).push(i); });
    const ballRows = [...byRow.keys()].sort((a, b) => Math.abs(a - 3.5) - Math.abs(b - 3.5));
    const ballZones = [];
    for (const ri of ballRows) {
      if (ballZones.length >= 8) break;
      const idx = byRow.get(ri);
      if (idx.length < 6) continue;
      for (let attempt = 0; attempt < 16 && ballZones.length < 8; attempt++) {
        const j = 1 + Math.floor(rng() * (idx.length - 3));
        const trio = [idx[j - 1], idx[j], idx[j + 1], idx[j + 2]].filter((v) => v != null);
        if (trio.some((v) => used.has(v))) continue;
        if (ballZones.some((bz) => bz.row === ri && Math.abs(bz.m.z - stalls[trio[1]].z) < 18)) continue;
        // keep a couple of spaces around the toss clear
        for (const v of trio) used.add(v);
        ballZones.push({ row: ri, a: stalls[trio[0]], b: stalls[trio[2]], m: stalls[trio[1]], c: stalls[trio[3] ?? trio[2]] });
        break;
      }
    }
    // fill the rest of the bays densely, leaving clear aisles and a share of empty spaces
    const eventCars = [];
    const clusters = [];
    for (let i = 0; i < stalls.length; i++) {
      if (used.has(i)) continue;
      if (rng() > 0.42) continue;
      const s = stalls[i];
      const [kind, paint] = carPool[Math.floor(rng() * carPool.length)]; // usual pool: sedan, SUV or pickup, never a van
      const c = ctx.parked.add(ctx, kind, paint, s.x, s.z, s.yaw);
      eventCars.push(c);
      if (rng() < 0.65) clusters.push(s);
    }
    this.eventCars = eventCars;
    // every parked car in the lot (routine + event), for keeping tailgate gear out of neighbouring cars
    const lotCars = (this.lotCars = ctx.parked.cars.filter((c) => Math.abs(c.x - LOT.cx) < LOT.rx + 10 && Math.abs(c.z - LOT.cz) < LOT.rz + 10));
    const carHit = (px, pz, r) => {
      for (const c of lotCars) {
        const hl = (c.kind === 'sedan' ? 4.8 : c.kind === 'suv' ? 5.0 : 5.5) / 2;
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), dx = px - c.x, dz = pz - c.z;
        // generous padding so nothing sits on or under a bumper
        if (Math.abs(dx * fx + dz * fz) < hl + r + 0.5 && Math.abs(-dx * fz + dz * fx) < 1.2 + r + 0.35) return true;
      }
      return false;
    };

    // --- tailgate clusters: grill, camp chairs, cooler, seated and standing fans -------------------------
    const placeProps = [];
    const standingSpots = [], seatedSpots = [];
    const addProp = (kind, x, z, yaw, tint, r, h) => {
      const pr = { kind, x, z, y: this.gy, yaw, tint, r, h, smashed: false, t: 0, i: this.byType[kind].length, debris: null };
      this.byType[kind].push(pr);
      placeProps.push(pr);
      return pr;
    };
    let clusterNo = 0;
    const camps = [];
    for (const s of clusters) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw); // nose direction
      const tx = s.x - fx * 4.25, tz = s.z - fz * 4.25; // clear behind the tailgate, in the aisle
      if (!inOval(tx, tz, 0.9)) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const gx = tx + fz * side * 0.9, gz = tz - fx * side * 0.9;
      if (!inOval(gx, gz, 0.9) || carHit(gx, gz, 0.42)) continue;
      camps.push({ x: gx, z: gz });
      // only every other camp spot has a grill (half as many grills, same crowd of people)
      if (clusterNo++ % 2 === 0) {
        const grill = addProp('grill', gx, gz, rng() * 6.28, '#2c2e36', 0.52, GRILL_H);
        this.grills.push(grill);
      }
      // cooler beside the grill
      const cx2 = tx - fz * side * 1.15, cz2 = tz + fx * side * 1.15;
      if (inOval(cx2, cz2, 0.9) && !carHit(cx2, cz2, 0.35)) addProp('cooler', cx2, cz2, rng() * 6.28, [...NAVY, ...ORANGE, '#f4f1f6'][Math.floor(rng() * 7)], COOLER_R, 0.55);
      // 2–4 folding chairs in a loose arc facing the grill
      const nChairs = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < nChairs; k++) {
        const a = (k / nChairs) * Math.PI * 1.7 + rng() * 0.3 + 0.25;
        const cd = 1.15 + rng() * 0.4;
        const px = gx + Math.cos(a) * cd, pz = gz + Math.sin(a) * cd;
        if (!inOval(px, pz, 0.9) || carHit(px, pz, 0.42)) continue;
        const faceG = Math.atan2(gx - px, gz - pz);
        const chair = addProp('chair', px, pz, faceG, FAN_TOP[Math.floor(rng() * FAN_TOP.length)], CHAIR_R, 0.95);
        if (rng() < 0.9) seatedSpots.push({ x: px, z: pz, yaw: faceG, chair });
      }
      // 1–3 standing fans around the grill
      const nStand = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < nStand; k++) {
        const a = rng() * Math.PI * 2, d = 0.95 + rng() * 0.8;
        const px = gx + Math.cos(a) * d, pz = gz + Math.sin(a) * d;
        if (!inOval(px, pz, 0.88) || carHit(px, pz, 0.35) || Math.hypot(px - gx, pz - gz) < 0.85) continue;
        standingSpots.push({ x: px, z: pz, yaw: Math.atan2(gx - px, gz - pz) + (rng() - 0.5) * 0.8 });
      }
    }
    // two fans tossing a football back and forth, facing each other at a random angle (not all north-south)
    for (const z of ballZones) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const ang = rng() * Math.PI, dx = Math.cos(ang), dz = Math.sin(ang);
        const d = (6.4 + rng() * 2.0) / 2; // twice as far apart as before
        const ax = z.m.x - dx * d, az = z.m.z - dz * d, bx = z.m.x + dx * d, bz = z.m.z + dz * d;
        if (!inOval(ax, az, 0.88) || !inOval(bx, bz, 0.88) || carHit(ax, az, 0.35) || carHit(bx, bz, 0.35)) continue;
        const iA = standingSpots.length;
        standingSpots.push(
          { x: ax, z: az, yaw: Math.atan2(bx - ax, bz - az) },
          { x: bx, z: bz, yaw: Math.atan2(ax - bx, az - bz) },
        );
        const flight = 0.85 + rng() * 0.3, hold = 0.5; // the catcher holds the ball for 0.5 s before throwing back
        this.tosses.push({ a: iA, b: iA + 1, flight, hold, period: flight + hold, phase: rng() });
        break;
      }
    }
    this.props = placeProps;

    // --- a handful of 5×5 pop-up shade canopies over the main tailgate camps, clear of the cars ---------
    const tents = [];
    const TENT_TINTS = [NAVY[0], ORANGE[0], NAVY[1], ORANGE[1]];
    const footprintClear = (x, z) => {
      for (const dx of [-2.6, 0, 2.6]) for (const dz of [-2.6, 0, 2.6]) {
        if (!inOval(x + dx, z + dz, 0.96)) return false; // the whole canopy inside the lot
        if (carHit(x + dx, z + dz, 0.3)) return false; // the whole canopy (legs and roof edge) clear of cars
      }
      return true;
    };
    for (const g of camps) {
      if (tents.length >= 6) break;
      // try the camp centre, then nudge it along the aisle until the whole 5×5 canopy is clear of cars
      let spot = null;
      for (const [ox, oz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 2.2], [0, -2.2], [3.0, 0], [-3.0, 0]]) {
        const x = g.x + ox, z = g.z + oz;
        if (footprintClear(x, z)) { spot = { x, z }; break; }
      }
      if (!spot || tents.some((t) => Math.hypot(t.x - spot.x, t.z - spot.z) < 12)) continue;
      tents.push({ x: spot.x, z: spot.z, yaw: (rng() - 0.5) * 0.16, tint: TENT_TINTS[tents.length % TENT_TINTS.length] });
    }
    this.tents = tents;
    const nTents = Math.max(1, tents.length);
    const tentRoof = new THREE.InstancedMesh(tentRoofGeo(), vehicleMaterial(), nTents);
    tentRoof.name = 'tailgate-tent-roofs';
    tentRoof.frustumCulled = true;
    tentRoof.castShadow = true;
    tentRoof.receiveShadow = false;
    const tentLegs = new THREE.InstancedMesh(tentLegGeo(), toon('#ffffff', { vertexColors: true }), nTents);
    tentLegs.name = 'tailgate-tent-legs';
    tentLegs.frustumCulled = true;
    tentLegs.castShadow = true;
    tentLegs.receiveShadow = false;
    const tentSphere = new THREE.Sphere(new THREE.Vector3(LOT.cx, this.gy + 2, LOT.cz), LOT.rx + 14);
    tentRoof.boundingSphere = tentSphere;
    tentLegs.boundingSphere = tentSphere;
    tentRoof.count = tentLegs.count = tents.length;
    tents.forEach((t, i) => {
      _m4.compose(_p.set(t.x, this.gy, t.z), _q.setFromAxisAngle(_up, t.yaw), _s.set(1, 1, 1));
      tentRoof.setMatrixAt(i, _m4);
      tentRoof.setColorAt(i, _col.set(t.tint));
      tentLegs.setMatrixAt(i, _m4);
    });
    tentRoof.instanceMatrix.needsUpdate = true;
    tentLegs.instanceMatrix.needsUpdate = true;
    if (tentRoof.instanceColor) tentRoof.instanceColor.needsUpdate = true;
    this.group.add(tentRoof, tentLegs);

    // --- prop instanced meshes: one per kind, picked per frame by cull() (frustum, occlusion, shadow distance) --
    const propDefs = [['grill', grillGeo(), false], ['chair', chairGeo(), true], ['cooler', coolerGeo(), true]];
    this.propMeshes = {};
    for (const [kind, geo, tinted] of propDefs) {
      const list = this.byType[kind];
      const n = Math.max(1, list.length);
      const mesh = new THREE.InstancedMesh(geo, vehicleMaterial(), n);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // (this mesh holds only the picked instances: see cull)
      mesh.count = 0;
      mesh.name = `tailgate-${kind}`;
      if (tinted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      this.group.add(mesh);
      list.forEach((pr, i) => {
        pr.i = i;
        pr.cy = pr.y + (kind === 'grill' ? 0.45 : 0.5);
        pr.cr = kind === 'grill' ? 0.55 : 0.7;
        pr.feat = kind === 'grill' ? 0.4 : 0.35;
        const key = this.propKey(pr.x, pr.z);
        (this.grid.get(key) ?? this.grid.set(key, []).get(key)).push(pr);
      });
      this.propMeshes[kind] = { mesh, tinted, list };
      // pooled tumbling bodies (one material each so a scattered piece keeps its colour)
      const centred = geo.clone().translate(0, -(kind === 'grill' ? GRILL_H / 2 : 0.5), 0);
      for (let k = 0; k < 6; k++) {
        // each tumbling piece needs its own material: the toon cache would otherwise share one colour across all debris
        const m = new THREE.Mesh(centred, toon('#ffffff', { vertexColors: true }).clone());
        m.castShadow = true;
        m.visible = false;
        this.group.add(m);
        this.debris[kind].push({ mesh: m, prop: null, vel: new THREE.Vector3(), w: new THREE.Vector3(), settled: false, t: 0 });
      }
    }

    // --- spectator instanced meshes (navy / orange shirts, hoodies and knit hats) -----------------------
    // Every fan has a slot in the standing mesh (seated fans stand up and move when a car comes close) and
    // seated fans also have a slot in the sitting mesh.
    const look = (legs) => ({ shirt: FAN_TOP[Math.floor(rng() * FAN_TOP.length)], legs, skin: pickSkin(rng), hat: FAN_TOP[Math.floor(rng() * FAN_TOP.length)] });
    standingSpots.forEach((s) => { s.look = look('#2f3445'); });
    seatedSpots.forEach((s) => { s.look = look('#262a38'); });
    const allSpots = [...standingSpots, ...seatedSpots];
    this.stand = this.makeFanMeshes(allSpots, 'stand');
    this.seat = this.makeFanMeshes(seatedSpots, 'seat');
    for (let i = standingSpots.length; i < allSpots.length; i++) for (const m of this.stand.meshes) m.setMatrixAt(i, ZERO_M);
    let si = 0, qi = 0;
    for (const [kind, spots] of [['stand', standingSpots], ['seat', seatedSpots]]) {
      for (const s of spots) {
        const proxy = new THREE.Object3D();
        proxy.position.set(s.x, this.gy, s.z);
        proxy.rotation.y = s.yaw;
        this.fans.push({ proxy, x: s.x, z: s.z, yaw: s.yaw, ph: rng() * 6.28, sp: 0.6 + rng() * 0.9, amp: 0.03 + rng() * 0.03, armR: 0, chair: s.chair ?? null, kind, si: si++, qi: kind === 'seat' ? qi++ : -1, standing: kind === 'stand' });
      }
    }
    this.standSpots = standingSpots;
    this.seatSpots = seatedSpots;
    this._standFans = this.fans.filter((f) => f.kind === 'stand');
    this.pedestrians = null;
    this._fanHome = null; // story override: each fan's tailgate spot (x, z, yaw), saved on first use
    this._tossOff = new Set(); // football tosses paused because one of the pair stepped back from the fire

    // --- footballs for the toss animation (one per pair) ------------------------------------------------
    const balls = Math.max(1, this.tosses.length);
    this.ballMesh = new THREE.InstancedMesh(ballGeo(), vehicleMaterial(), balls);
    this.ballMesh.count = this.tosses.length;
    this.ballMesh.frustumCulled = true;
    this.ballMesh.castShadow = false;
    this.ballMesh.name = 'tailgate-footballs';
    this.ballMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(LOT.cx, this.gy + 2.5, LOT.cz), LOT.rx + 10);
    this.group.add(this.ballMesh);

    this.group.visible = false;
    this.setActive(isTailgateTime());
  }

  /** Instanced fans of one pose: shirt (tinted), trousers, skin, knit hat. */
  makeFanMeshes(spots, kind) {
    const n = spots.length;
    if (!n) return { meshes: [], n: 0 };
    const geos = kind === 'stand'
      ? [standBodyGeo(), standLegsGeo(), standSkinGeo(), standHatGeo(), armGeo(), armGeo()]
      : [seatBodyGeo(), seatLegsGeo(), seatSkinGeo(), seatHatGeo()];
    const names = kind === 'stand' ? ['shirt', 'legs', 'skin', 'hat', 'armL', 'armR'] : ['shirt', 'legs', 'skin', 'hat'];
    const keys = kind === 'stand' ? ['shirt', 'legs', 'skin', 'hat', 'shirt', 'shirt'] : ['shirt', 'legs', 'skin', 'hat'];
    const meshes = geos.map((geo) => {
      const m = new THREE.InstancedMesh(geo, vehicleMaterial(), n);
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = true;
      return m;
    });
    meshes.forEach((m, k) => {
      m.name = `tailgate-fans-${kind}-${names[k]}`;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(LOT.cx, this.gy + 1, LOT.cz), LOT.rx + 12);
      for (let i = 0; i < n; i++) {
        const s = spots[i];
        _m4.compose(_p.set(s.x, this.gy, s.z), _q.setFromAxisAngle(_up, s.yaw), _s.set(1, 1, 1));
        m.setMatrixAt(i, _m4);
        m.setColorAt(i, _col.set(s.look[keys[k]]));
      }
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.group.add(m);
    });
    return { meshes, n };
  }

  /** Register every fan with the city's pedestrian vehicle-avoidance manager. */
  attachPedestrians(ped) {
    this.pedestrians = ped;
    for (const f of this.fans) ped.add({ obj: f.proxy, x: f.x, z: f.z, yaw: f.yaw });
  }

  /** Is (x, z) on or right beside a parked car in the lot? */
  fanOnCar(x, z, pad = 0.45) {
    for (const c of this.lotCars ?? []) {
      const hl = (c.kind === 'sedan' ? 4.8 : c.kind === 'suv' ? 5.0 : 5.5) / 2;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx * fx + dz * fz) < hl + pad + 0.5 && Math.abs(-dx * fz + dz * fx) < 1.2 + pad + 0.35) return true;
    }
    return false;
  }

  /** Move one fan (its home spot, proxy and pedestrian slot) to (x, z) facing yaw. */
  placeFan(f, x, z, yaw) {
    f.x = x; f.z = z; f.yaw = yaw;
    f.proxy.position.set(x, this.gy, z);
    f.proxy.rotation.y = yaw;
    this.pedestrians?.add({ obj: f.proxy, x, z, yaw });
  }

  /**
   * Story override (Days 2 & 3): fans near the fire spots stand well back on the far side of the lot,
   * watching the fire; fans elsewhere keep at their tailgates. Pass null to restore everyone.
   */
  setFireSafeZone(points, clearR = 26) {
    if (!this._fanHome) this._fanHome = this.fans.map((f) => ({ x: f.x, z: f.z, yaw: f.yaw }));
    this._tossOff.clear();
    // start from every fan's own tailgate spot
    this.fans.forEach((f, i) => {
      const h = this._fanHome[i];
      f.away = false;
      f.standing = f.kind === 'stand';
      this.placeFan(f, h.x, h.z, h.yaw);
    });
    const pts = points?.length ? points : null;
    if (!pts) return;
    const near = (x, z) => pts.some((p) => Math.hypot(x - p.x, z - p.z) < clearR);
    const moved = new Set(), fixed = [];
    this.fans.forEach((f, i) => {
      const h = this._fanHome[i];
      if (near(h.x, h.z)) moved.add(f); else fixed.push(h);
    });
    if (!moved.size) return;
    // pause football tosses to or from a fan who has stepped back
    this.tosses.forEach((to, t) => {
      if (moved.has(this._standFans[to.a]) || moved.has(this._standFans[to.b])) this._tossOff.add(t);
    });
    let ax = 0, az = 0;
    for (const p of pts) { ax += p.x; az += p.z; }
    ax /= pts.length; az /= pts.length;
    // clear spots on the far (east) side of the lot, away from the fire and the parked cars
    const spots = [];
    const free = (x, z) => {
      if (!inOval(x, z, 0.84)) return false;
      if (pts.some((p) => Math.hypot(x - p.x, z - p.z) < clearR + 1.5)) return false;
      if (this.fanOnCar(x, z, 0.45)) return false;
      for (const pr of this.props) if (!pr.smashed && Math.hypot(pr.x - x, pr.z - z) < 0.85) return false;
      for (const h of fixed) if (Math.hypot(h.x - x, h.z - z) < 1.2) return false;
      for (const s of spots) if (Math.hypot(s.x - x, s.z - z) < 1.15) return false;
      return true;
    };
    const rng = mulberry32(0x5afe20);
    for (let r = clearR + 4; r <= 100 && spots.length < moved.size; r += 2.3) {
      const step = 1.35 / r;
      for (let a = -Math.PI / 2; a <= Math.PI / 2 && spots.length < moved.size; a += step) {
        const jr = r + (rng() - 0.5) * 1.6, ja = a + (rng() - 0.5) * step * 0.6;
        const x = ax + Math.cos(ja) * jr, z = az + Math.sin(ja) * jr;
        if (free(x, z)) spots.push({ x, z, yaw: Math.atan2(ax - x, az - z) });
      }
    }
    let k = 0;
    for (const f of moved) {
      const s = spots[k++];
      if (!s) break;
      f.away = true;
      f.standing = true;
      this.placeFan(f, s.x, s.z, s.yaw);
    }
  }

  propKey(x, z) {
    const c = this.cellSize;
    return (Math.floor(x / c) + 4096) * 8192 + (Math.floor(z / c) + 4096);
  }

  /** Story override: keep the scene props on but the grill smoke off outside Day 2. */
  setSmoke(on) {
    this._smokeOn = on !== false;
  }

  /** Story override: hold the tailgate props on / off regardless of the seasonal clock (null releases it). */
  setForce(on) {
    this._force = on == null ? null : !!on;
    const want = this._force ?? isTailgateTime();
    if (want !== this.active) this.setActive(want);
    else if (this._init) this.group.visible = want;
  }

  /** Turn the Sunday tailgate on / off (event cars, props, fans, balls). */
  setActive(on) {
    on = !!on;
    if (this.active === on && this._init) return;
    this._init = true;
    this.active = on;
    this.group.visible = on;
    this.ctx.parked.setHidden(this.eventCars, !on);
    if (!on) this.restoreAll();
  }

  restoreProp(pr) {
    if (!pr.smashed) return;
    pr.smashed = false;
    if (pr.debris) { pr.debris.mesh.visible = false; pr.debris.prop = null; pr.debris = null; }
  }
  restoreAll() {
    for (const pr of this.props) this.restoreProp(pr);
    for (const kind in this.debris) for (const b of this.debris[kind]) { b.mesh.visible = false; b.prop = null; }
  }

  /** Knock a lightweight prop loose; a grill smothers its smoke. */
  smash(pr, vx, vz, speed, player = null) {
    if (pr.smashed) return;
    pr.smashed = true;
    pr.t = this.time;
    this.hits++;
    const pool = this.debris[pr.kind];
    let b = pool.find((q) => !q.prop) ?? pool.reduce((a, q) => (q.t > a.t ? q : a));
    if (b.prop) b.prop.debris = null;
    b.prop = pr;
    pr.debris = b;
    b.t = 0;
    b.settled = false;
    const m = b.mesh;
    m.material.color.set(pr.kind === 'grill' ? '#ffffff' : pr.tint);
    m.visible = true;
    m.position.set(pr.x, pr.y + (pr.kind === 'grill' ? GRILL_H / 2 : 0.5), pr.z);
    m.quaternion.setFromAxisAngle(_up, pr.yaw);
    const k = pr.kind === 'grill' ? 0.85 : 1.05;
    b.vel.set(vx * k + (Math.random() - 0.5) * 2, 2.6 + speed * 0.18, vz * k + (Math.random() - 0.5) * 2);
    b.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.6, Math.random() - 0.5).normalize().multiplyScalar(3.5 + speed * 0.3);
    if (player) player.vel.multiplyScalar(0.985); // light: the car barely feels it
    if (pr.kind === 'grill') {
      // puff out what was in the bowl: the puffs start on the tumbling grill and carry its speed
      const smoke = this.effects?.smoke;
      if (smoke) for (let n = 0; n < 7; n++) smoke.spawn(m.position.x + (Math.random() - 0.5) * 0.4, m.position.y + 0.3, m.position.z + (Math.random() - 0.5) * 0.4, b.vel.x * 0.9 + (Math.random() - 0.5) * 0.25, 0.4 + Math.random() * 0.5, b.vel.z * 0.9 + (Math.random() - 0.5) * 0.25, 0.16 + Math.random() * 0.12, 0.9 + Math.random() * 0.6);
    }
  }

  /** Check a moving body's circle (cx, cz, r) against nearby props. */
  hitProps(cx, cz, r, vx, vz, speed, player = null) {
    const c = this.cellSize, ix = Math.floor(cx / c), iz = Math.floor(cz / c);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = this.grid.get((ix + a + 4096) * 8192 + (iz + b + 4096));
      if (!cell) continue;
      for (const pr of cell) {
        if (pr.smashed) continue;
        const dx = pr.x - cx, dz = pr.z - cz, rr = r + pr.r;
        if (dx * dx + dz * dz < rr * rr) this.smash(pr, vx, vz, speed, player);
      }
    }
  }

  /** Per simulation step. Called after pedestrians.update so fan proxies have moved. */
  update(dt, { player = null, traffic = null, camera = null, effects = null } = {}) {
    this.effects = effects ?? this.effects;
    if ((this.clockCheck -= dt) <= 0) {
      this.clockCheck = 1;
      const on = this._force ?? isTailgateTime();
      if (on !== this.active) this.setActive(on);
    }
    if (!this.active) return 0;
    this.time += dt;
    const hits0 = this.hits;

    // 1) player car and traffic (incl. police pursuits) scatter lightweight props
    if (player && Math.abs(player.elev ?? 0) < 1.5) {
      const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
      const vx = player.vel.x, vz = player.vel.y, speed = Math.hypot(vx, vz);
      if (speed > 0.7) {
        for (const c of player.circles) {
          const cx = player.pos.x + fx * c.off, cz = player.pos.z + fz * c.off;
          if (Math.abs(cx - LOT.cx) > LOT.rx + 12 || Math.abs(cz - LOT.cz) > LOT.rz + 12) continue;
          this.hitProps(cx, cz, c.r ?? 1.1, vx, vz, speed, player);
        }
      }
    }
    if (traffic) {
      for (const car of traffic.cars) {
        const px = car.knock?.x ?? car.pos?.x, pz = car.knock?.z ?? car.pos?.z;
        if (px == null || Math.abs(px - LOT.cx) > LOT.rx + 16 || Math.abs(pz - LOT.cz) > LOT.rz + 16) continue;
        let vx = 0, vz = 0;
        if (car.knock) { vx = car.knock.vx; vz = car.knock.vz; }
        if (Math.hypot(vx, vz) < 0.7) { const s = car.speed ?? 0; vx = (car.pos?.dx ?? 0) * s; vz = (car.pos?.dz ?? 0) * s; }
        const speed = Math.hypot(vx, vz);
        if (speed < 0.7) continue;
        for (const cc of car.circles ?? []) this.hitProps(cc.x, cc.z, cc.r ?? 1.1, vx, vz, speed, null);
      }
    }

    // 2) tumbling scattered props
    for (const kind in this.debris) {
      for (const b of this.debris[kind]) {
        if (!b.prop) continue;
        b.t += dt;
        if (b.settled) continue;
        const m = b.mesh;
        b.vel.y -= 20 * dt;
        m.position.addScaledVector(b.vel, dt);
        const wl = b.w.length();
        if (wl > 1e-3) { _q.setFromAxisAngle(_p.copy(b.w).divideScalar(wl), wl * dt); m.quaternion.premultiply(_q); }
        const floor = groundAt(m.position.x, m.position.z) + (this.ctx.surface?.heightAt?.(m.position.x, m.position.z) ?? 0) + (kind === 'grill' ? 0.35 : 0.42);
        if (m.position.y < floor) {
          m.position.y = floor;
          if (b.vel.y < -1.2) { b.vel.y *= -0.3; b.vel.x *= 0.72; b.vel.z *= 0.72; b.w.multiplyScalar(0.65); }
          else { b.vel.y = 0; const f = Math.exp(-5 * dt); b.vel.x *= f; b.vel.z *= f; b.w.multiplyScalar(Math.exp(-4 * dt)); }
        }
        if (b.t > 0.6 && b.vel.lengthSq() < 0.04 && b.w.lengthSq() < 0.05 && m.position.y <= floor + 0.01) b.settled = true;
      }
    }
    // quiet restore of scattered props once the player is well away
    if (player) {
      for (const pr of this.props) {
        if (!pr.smashed || this.time - pr.t < 25) continue;
        if (Math.hypot(pr.x - player.pos.x, pr.z - player.pos.z) < 130) continue;
        this.restoreProp(pr);
      }
    }

    // 3) footballs on their periodic arcs between the toss fans (sets the throwers' arm angles)
    this.updateBalls();

    // 4) fans: copy the pedestrian manager's sidestepped positions into the instanced meshes
    this.syncFans();

    // 5) light cooking wisps from the grills (distance + view culling, paused when knocked over)
    this.updateSmoke(dt, camera, player);
    return this.hits - hits0;
  }

  syncFans() {
    const sm = this.stand.meshes, tm = this.seat.meshes;
    for (const f of this.fans) {
      const o = f.proxy;
      if (f.kind === 'seat' && !f.away) {
        if (f.chair?.smashed) {
          f.standing = true; // the chair is wrecked: stay on their feet (no sitting back down)
        } else {
          // a seated fan gets up as soon as the pedestrian AI steps them off their chair, and sits back down on return
          const d = Math.hypot(o.position.x - f.x, o.position.z - f.z);
          if (!f.standing && d > 0.12) f.standing = true;
          else if (f.standing && d < 0.04) f.standing = false;
        }
      }
      // small idle shuffle: a light side-to-side step and sway so the crowd is never frozen
      const sw = Math.sin(this.time * f.sp + f.ph), sw2 = Math.sin(this.time * f.sp * 1.7 + f.ph * 2.1);
      const yaw = o.rotation.y + sw * 0.14, bx = o.position.x + sw * f.amp, by = o.position.y, bz = o.position.z + sw2 * f.amp * 0.8;
      _q.setFromAxisAngle(_up, yaw);
      _m4.compose(_p.set(bx, by, bz), _q, _s.set(1, 1, 1));
      if (f.standing) {
        for (let k = 0; k < 4; k++) sm[k].setMatrixAt(f.si, _m4);
        if (sm.length >= 6) {
          // the two arms swing from the shoulders: the right arm throws (f.armR), the left hangs slightly out
          const cy = Math.cos(yaw), sy = Math.sin(yaw);
          for (const sgn of [-1, 1]) {
            const theta = sgn > 0 ? f.armR : 0.06;
            _q2.setFromAxisAngle(_xAxis, theta).multiply(_q3.setFromAxisAngle(_zAxis, sgn * 0.14));
            _q3.copy(_q).multiply(_q2);
            _m4A.compose(_p.set(bx + sgn * 0.3 * cy, by + 1.4, bz - sgn * 0.3 * sy), _q3, _s.set(1, 1, 1));
            sm[sgn > 0 ? 5 : 4].setMatrixAt(f.si, _m4A);
          }
        }
      } else if (f.kind === 'seat') for (const m of sm) m.setMatrixAt(f.si, ZERO_M); // no standing ghost over the chair
      if (f.kind === 'seat') for (const m of tm) m.setMatrixAt(f.qi, f.standing ? ZERO_M : _m4);
    }
    for (const m of sm) m.instanceMatrix.needsUpdate = true;
    for (const m of tm) m.instanceMatrix.needsUpdate = true;
  }

  updateBalls() {
    if (!this.tosses.length) return;
    let nmesh = 0;
    for (let t = 0; t < this.tosses.length; t++) {
      const to = this.tosses[t];
      const A = this._standFans[to.a], B = this._standFans[to.b];
      if (!A || !B) continue;
      if (this._tossOff.has(t)) { A.armR = 0; B.armR = 0; continue; }
      const cyc = ((this.time / to.period + to.phase) % 1 + 1) % 1;
      const half = cyc < 0.5 ? 0 : 1; // first half A → B, second half B → A
      const tl = (cyc < 0.5 ? cyc : cyc - 0.5) * 2 * to.period; // seconds into this half (0 … period)
      const T = to.period, F = to.flight, H = to.hold;
      const thrower = half === 0 ? A : B, catcher = half === 0 ? B : A;
      const tp = thrower.proxy.position, cp = catcher.proxy.position;
      let x, y, z;
      if (tl < F) {
        // the ball flies from the thrower to the catcher
        const leg = tl / F;
        x = tp.x + (cp.x - tp.x) * leg;
        z = tp.z + (cp.z - tp.z) * leg;
        y = this.gy + 1.35 + 3.4 * leg * (1 - leg);
        _e.set(this.time * 7 + t, this.time * 3, 0);
        _q.setFromEuler(_e);
      } else {
        // the catcher holds the ball (at least 0.3 s) before winding up for the return throw
        const dx = tp.x - cp.x, dz = tp.z - cp.z, dl = Math.hypot(dx, dz) || 1;
        x = cp.x + (dx / dl) * 0.38; z = cp.z + (dz / dl) * 0.38; y = this.gy + 1.3;
        _e.set(0.3, this.time * 2 + t, 0);
        _q.setFromEuler(_e);
      }
      _m4.compose(_p.set(x, y, z), _q, _s.set(0.15, 0.15, 0.24));
      this.ballMesh.setMatrixAt(nmesh++, _m4);
      // overarm throwing action: release at tl = 0, wind-up in the last 0.34 s of the hold
      let thArm;
      if (tl < 0.2) thArm = 2.2 + (-1.3 - 2.2) * (tl / 0.2); // shoulder snaps forward and down
      else if (tl < 0.8) thArm = -1.3 * (1 - (tl - 0.2) / 0.6); // follow-through, arm relaxes
      else thArm = 0;
      let caArm;
      const raise = 0.36, wind = 0.34;
      if (tl < F - raise) caArm = 0;
      else if (tl < F) caArm = -1.2 * ((tl - (F - raise)) / raise); // reach up to catch
      else if (tl < T - wind) caArm = -1.2 + 0.45 * Math.min(1, (tl - F) / 0.12); // pull the ball in to the chest
      else caArm = -0.75 + (2.2 + 0.75) * ((tl - (T - wind)) / wind); // wind up over the shoulder
      thrower.armR = thArm;
      catcher.armR = caArm;
    }
    this.ballMesh.count = nmesh;
    this.ballMesh.instanceMatrix.needsUpdate = true;
  }

  updateSmoke(dt, camera, player) {
    if (!this._smokeOn) return;
    const smoke = this.effects?.smoke;
    if (!smoke) return;
    const cam = camera?.position;
    const cx = cam?.x ?? player?.pos?.x ?? 0, cz = cam?.z ?? player?.pos?.z ?? 0;
    const fx = cam ? -camera.matrixWorld.elements[8] : 0, fz = cam ? -camera.matrixWorld.elements[10] : 0;
    let emitters = 0;
    for (const g of this.grills) {
      let ex, ey, ez, vx = 0, vz = 0, rate = 7.5;
      if (g.smashed) {
        // a knocked-over grill keeps smoking from where it is; the puffs move with it while it slides or tumbles
        const m = g.debris?.mesh;
        if (!m || !m.visible) continue;
        ex = m.position.x; ey = m.position.y + 0.3; ez = m.position.z;
        vx = g.debris.vel.x * 0.95; vz = g.debris.vel.z * 0.95;
        if (Math.hypot(vx, vz) > 0.6) rate = 16; // more smoke while it is still moving
      } else {
        ex = g.x; ey = this.gy + 0.92; ez = g.z;
      }
      const dx = ex - cx, dz = ez - cz, d = Math.hypot(dx, dz);
      if (d > 120) continue; // distance culling
      if (cam && d > 4 && dx * fx + dz * fz < -6) continue; // behind the camera
      if (emitters >= 24) break;
      emitters++;
      let n = dt * rate;
      while (n > 0) {
        if (Math.random() < n) smoke.spawn(ex + (Math.random() - 0.5) * 0.34, ey, ez + (Math.random() - 0.5) * 0.34, vx + (Math.random() - 0.5) * 0.4 + 0.1, 0.55 + Math.random() * 0.6, vz + (Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.16, 1.8 + Math.random() * 1.1);
        n -= 1;
      }
    }
  }

  /** Per drawn frame: per-instance frustum / occlusion / shadow-distance culling and matrix write-out. */
  cull(camera, view) {
    if (!this.active) return;
    const minAngle = view?.minAngle ?? 0, occ = view?.occlusion?.ready ? view.occlusion : null;
    const shadowNear = view?.shadowNear ?? 140;
    _frustum.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const e = camera.matrixWorld.elements;
    const cx = e[12], cy = e[13], cz = e[14];
    const camToLot = Math.hypot(cx - LOT.cx, cy - this.gy, cz - LOT.cz);
    for (const kind in this.propMeshes) {
      const { mesh, tinted, list } = this.propMeshes[kind];
      mesh.castShadow = camToLot - 8 <= shadowNear;
      let n = 0;
      for (const pr of list) {
        if (pr.smashed) continue;
        const d = Math.hypot(pr.x - cx, pr.cy - cy, pr.z - cz);
        if (minAngle > 0 && d > 1 && pr.feat <= d * minAngle) continue; // under a pixel
        _p.set(pr.x, pr.cy, pr.z);
        if (!_frustum.intersectsSphere(_sphere.set(_p, pr.cr))) continue; // off screen
        if (occ) {
          _box.x0 = pr.x - pr.cr; _box.x1 = pr.x + pr.cr; _box.z0 = pr.z - pr.cr; _box.z1 = pr.z + pr.cr; _box.y1 = pr.cy + pr.cr;
          if (occ.hidden(_box)) continue; // behind a building
        }
        _m4.compose(_p.set(pr.x, pr.y, pr.z), _q.setFromAxisAngle(_up, pr.yaw), _s.set(1, 1, 1));
        mesh.setMatrixAt(n, _m4);
        if (tinted) mesh.setColorAt(n, _col.set(pr.tint));
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (tinted && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  get stats() {
    return { stalls: this.stalls.length, eventCars: this.eventCars.length, grills: this.grills.length, chairs: this.byType.chair.length, coolers: this.byType.cooler.length, fans: this.fans.length, tosses: this.tosses.length };
  }
}

