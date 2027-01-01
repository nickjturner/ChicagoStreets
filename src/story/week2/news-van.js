// news-van.js — the media blockade at the front of 520 S Michigan Ave (Week 2: driven past on Day 1, in Dwayne's way on Day 4).
// Three stationary news vans (each a different livery) block the kerb lane, and a fenced pen on
// the sidewalk in front of the hotel entrance holds seven photographers. They face the hotel
// entrance and their press cameras flash like the Photo Op in the Tour Bus mode.
import * as THREE from 'three';
import { PartBuilder } from '../../car.js';
import { vehicleMaterial } from '../../materials.js';
import { walkingPerson } from '../../easter-eggs.js';
import { STADIUM, surfaceY } from './stadium.js';

export const NEWS_VAN_STYLES = Object.freeze([
  Object.freeze({ body: '#f4f4f0', stripe: '#c8202a', trim: '#1b1c22', logo: '#c8202a' }),
  Object.freeze({ body: '#1f4fa3', stripe: '#ffd23f', trim: '#f4f4f0', logo: '#ffd23f' }),
  Object.freeze({ body: '#2f8a57', stripe: '#f4f4f0', trim: '#1b1c22', logo: '#f4f4f0' }),
]);

const TYRE = '#24252c';
const GLASS = '#a9c7dd';
const CHROME = '#c9ccd6';

/** One stationary TV news van (local +z forward), built from the shared vehicle prop builder. */
export function buildNewsVan(style) {
  const pb = new PartBuilder();
  const W = 2.2, L = 5.8;
  pb.box(0, 0.52, 0, W + 0.06, 0.42, L + 0.04, TYRE); // sill + bumpers
  pb.box(0, 1.05, 0.62, W, 0.95, 2.45, style.body); // nose + cab
  pb.box(0, 1.22, -1.05, W + 0.12, 1.55, 3.25, style.body); // cargo box
  pb.box(0, 1.18, -1.05, W + 0.16, 0.46, 3.28, style.stripe); // livery band
  pb.box(0, 1.2, 0.62, W + 0.04, 0.42, 2.48, style.stripe); // cab stripe
  pb.taper(1.52, 2.02, { x: W / 2 - 0.08, z0: 1.2, z1: 2.0 }, { x: W / 2 - 0.2, z0: 1.2, z1: 1.55 }, GLASS); // windshield
  pb.box(0, 1.96, 0.5, W - 0.34, 0.12, 1.7, style.body); // cab roof
  pb.box(0, 2.02, 0.75, W - 0.5, 0.4, 0.08, style.logo); // roof sign panel
  for (const s of [-1, 1]) {
    pb.box(s * (W / 2 + 0.005), 1.75, 0.8, 0.02, 0.5, 0.8, GLASS); // cab side glass
    pb.box(s * 0.62, 0.78, L / 2 + 0.03, 0.34, 0.2, 0.05, '#fffbe6'); // headlights
    pb.box(s * 0.72, 0.85, -L / 2 - 0.03, 0.3, 0.2, 0.05, '#c8202a'); // tail lights
  }
  for (const sx of [-1, 1]) for (const sz of [1.85, -1.8]) pb.wheel(sx * (W / 2 - 0.06), 0.4, sz, 0.4, 0.28, TYRE);
  pb.box(0, 2.2, -1.35, 0.09, 0.55, 0.09, CHROME); // roof camera mast
  pb.box(0, 2.5, -1.35, 0.5, 0.16, 0.34, style.trim); // microwave dish base
  pb.box(0, 2.38, -1.05, 0.18, 0.18, 0.54, style.trim); // roof camera
  pb.box(0, 2.38, -0.76, 0.12, 0.12, 0.12, '#16171d'); // lens
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Fenced photographers' pen in front of the hotel entrance. */
function buildFencePen(city, group) {
  const x0 = 145.8, x1 = 149.6, z0 = 1164.4, z1 = 1183.6;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const pb = new PartBuilder();
  const FENCE = '#5b606c';
  const bx0 = x0 - cx, bx1 = x1 - cx, bz0 = z0 - cz, bz1 = z1 - cz;
  const railY = [0.48, 1.08];
  const rail = (ax, az, bx, bz) => {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, lx = Math.abs(bx - ax), lz = Math.abs(bz - az);
    for (const y of railY) pb.box(mx, y, mz, lx + 0.06, 0.055, lz + 0.06, FENCE);
    const n = Math.max(2, Math.round(Math.max(lx, lz) / 2.0));
    for (let i = 0; i <= n; i++) {
      const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      pb.box(px, 0.62, pz, 0.09, 1.24, 0.09, '#3d414b'); // posts
    }
    const bars = Math.max(2, Math.round(Math.max(lx, lz) / 0.46));
    for (let i = 0; i <= bars; i++) {
      const t = i / bars, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      pb.box(px, 0.77, pz, 0.03, 0.62, 0.03, '#7b8290'); // wire mesh bars
    }
  };
  rail(bx0, bz0, bx1, bz0);
  rail(bx1, bz0, bx1, bz1);
  rail(bx1, bz1, bx0, bz1);
  rail(bx0, bz1, bx0, bz0);
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(cx, surfaceY(city, cx, cz), cz);
  mesh.name = 'week2-news-fence';
  group.add(mesh);
}

/**
 * Build the media blockade at the front of 520 S Michigan Ave.
 * Returns { group, colliders, dispose() }. Colliders start switched off until the day starts.
 */
export function buildNewsBlockade(city) {
  const group = new THREE.Group();
  group.name = 'week2-news-blockade';
  const colliders = [];
  const addCircle = (x, z, r) => {
    const c = city.world?.addCircle?.(x, z, r);
    if (c) { c.off = true; colliders.push(c); }
  };

  // three stationary news vans, each with a different livery: parked at sloppy angles with their
  // kerb-side wheels up on the sidewalk
  const vanSpots = [
    { x: 152.55, z: 1158.7, rot: 0.21 },
    { x: 152.8, z: 1169.5, rot: -0.15 },
    { x: 152.45, z: 1180.2, rot: 0.27 },
  ];
  vanSpots.forEach((s, i) => {
    const van = buildNewsVan(NEWS_VAN_STYLES[i]);
    van.name = `week2-news-van-${i}`;
    van.position.set(s.x, surfaceY(city, s.x, s.z), s.z);
    van.rotation.y = s.rot;
    group.add(van);
    const fx = Math.sin(s.rot) * 1.45, fz = Math.cos(s.rot) * 1.45;
    addCircle(s.x, s.z, 1.45);
    addCircle(s.x - fx, s.z - fz, 1.35);
    addCircle(s.x + fx, s.z + fz, 1.35);
  });

  // fenced pen on the sidewalk, with photographers clustered inside
  buildFencePen(city, group);
  const poly = city.world?.addPolygon?.([[145.8, 1164.4], [149.6, 1164.4], [149.6, 1183.6], [145.8, 1183.6]]);
  if (poly) { poly.off = true; colliders.push(poly); }

  // seven photographers scattered inside the pen, all looking west at the hotel entrance
  const coats = ['#2c3442', '#6b3a2a', '#344e3c', '#4a3a5c', '#4f4f55', '#7a3b34', '#2a5560'];
  const skins = ['#e7b48f', '#8b5a3c', '#c98e69', '#6b4630', '#dca57c', '#f0c3a0', '#7a4d31'];
  const hairs = ['#241b16', '#3b2a1e', '#111017', '#5a3c22', '#1f1815', '#6b4a2a', '#2a1d16'];
  const REPORT_R = 7;
  const spots = [];
  for (let k = 0; k < 400 && spots.length < REPORT_R; k++) {
    const x = 146.9 + Math.random() * 2.2, z = 1166.2 + Math.random() * 15.5;
    if (spots.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.15)) continue;
    spots.push([x, z]);
  }
  while (spots.length < REPORT_R) spots.push([147.5, 1167 + spots.length * 1.9]); // (fallback, never needed)
  const reporters = [];
  for (let i = 0; i < REPORT_R; i++) {
    const [x, z] = spots[i];
    const yaw = -Math.PI / 2 + (Math.random() - 0.5) * 0.5; // facing west, at the hotel entrance
    const rig = walkingPerson({
      coat: coats[i % coats.length], legs: '#252932', shoes: '#17181d', skin: skins[i % skins.length],
      hair: hairs[i % hairs.length], arms: 'down',
      decorate: (pb) => {
        pb.box(0, 1.42, 0.25, 0.34, 0.22, 0.2, '#18191f'); // press camera
        pb.box(0, 1.42, 0.39, 0.14, 0.14, 0.1, '#0c0d11'); // lens
        pb.box(0.22, 1.52, 0.27, 0.14, 0.1, 0.12, '#e7e9ef'); // flash
      },
    }, vehicleMaterial());
    const y = surfaceY(city, x, z);
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = yaw;
    rig.stride(0, 0.42, 0.2);
    rig.group.name = `week2-photographer-${i}`;
    group.add(rig.group);
    reporters.push({
      x: x + Math.sin(yaw) * 0.48, y: y + 1.56, z: z + Math.cos(yaw) * 0.48, // flash at the lens
      next: 0.1 + Math.random() * 1.1,
    });
  }

  // camera-flash glints (same look as the Tour Bus photo op): quick white pops that shrink away
  const FLASH_T = 0.14, MAX_FLASHES = 14;
  const glints = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), MAX_FLASHES);
  glints.count = 0;
  glints.frustumCulled = false;
  glints.name = 'week2-press-flashes';
  group.add(glints);
  const flashes = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let flashClock = 0;
  const update = (dt) => {
    flashClock += dt;
    for (const r of reporters) {
      r.next -= dt;
      if (r.next > 0 || flashes.length >= MAX_FLASHES) continue;
      r.next = 0.25 + Math.random() * 1.4;
      flashes.push({ x: r.x, y: r.y, z: r.z, t: FLASH_T });
    }
    for (let i = flashes.length - 1; i >= 0; i--) if ((flashes[i].t -= dt) <= 0) flashes.splice(i, 1);
    flashes.forEach((f, i) => {
      const k = 0.6 + (f.t / FLASH_T) * 0.9; // a quick bright pop that shrinks away
      glints.setMatrixAt(i, M.compose(P3.set(f.x, f.y, f.z), Q.setFromAxisAngle(UP, flashClock * 20), S3.set(k, k, k)));
    });
    glints.count = flashes.length;
    if (flashes.length) glints.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    group.removeFromParent();
    group.traverse((o) => o.geometry?.dispose?.());
    for (const c of colliders) city.world?.remove?.(c);
  };
  return { group, colliders, dispose, update };
}

export { STADIUM };
