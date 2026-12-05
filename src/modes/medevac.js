// medevac.js — Medevac: the player drives the CFD ambulance. A call comes in for a medical emergency at a
// Loop intersection — someone down on the sidewalk, a patient by a building entrance, or a crash with the
// driver beside the smoking car — marked by a pulsing red-cross beacon. Pull up and stop: the rear doors
// swing open, two EMTs carry the stretcher out, load the patient and walk back in, the doors shut (about
// 3½ s, driving locked, "Loading Patient…" on the HUD). Then it's a timed run to the nearest hospital's
// glowing drop-off bay (Northwestern Memorial or Lurie Children's, Streeterville).
//
// Figures, stretcher, beacon and bay are a handful of small meshes on the shared vehicle toon material;
// glows are emissive lamp tags / unlit materials. Smoke is a tiny instanced pool. No lights.
import * as THREE from 'three';
import { lampLevels, vehicleMaterial, getGradientMap } from '../materials.js';
import { inRing, SLAB_H } from '../mapData.js';
import { buildCarModel, PartBuilder, LAMP } from '../car.js';
import { person, SKIN } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';

const PICKUP_R = 13; // m from the patient to stop and load
const STOP_SPEED = 1.3; // m/s
const DROP_R = 8; // m into the hospital bay
const LOAD_T = 3.5; // s
// hospital emergency entrances (lat, lon), projected like the bake (fixed origin)
const HOSPITALS = [
  ['Northwestern Memorial', 41.89406, -87.62124],
  ["Lurie Children's", 41.89648, -87.62141],
];
const LAT0 = 41.88575, LON0 = -87.62625, RAD = Math.PI / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * LAT0 * RAD) + 1.175 * Math.cos(4 * LAT0 * RAD);
const M_LON = 111412.84 * Math.cos(LAT0 * RAD) - 93.5 * Math.cos(3 * LAT0 * RAD);
const proj = (lat, lon) => [(lon - LON0) * M_LON, (LAT0 - lat) * M_LAT];

const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();
const mesh = (pb) => { const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial()); m.castShadow = true; return m; };
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;

export class Medevac {
  constructor({ traffic, hud, map, scene, player, camera, city, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input });
    this.active = false;
    this.siren = false;
    this.state = 'idle'; // idle · enroute (to the patient) · loading · transport (to hospital)
    this.timer = 0;
    this.clock = 0;
    const loop = map.elevated.corners;
    this.calls = [];
    for (const n of map.nodes) {
      if (!loop || !inRing(n.x, n.z, loop)) continue;
      const adj = (map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor);
      const names = [...new Set(adj.map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length >= 2) this.calls.push({ node: n, label: `${names[0]} & ${names[1]}`, adj });
    }
    this.hospitals = HOSPITALS.map(([name, lat, lon]) => this.makeBay(name, ...proj(lat, lon))).filter(Boolean);
    // the crew: two EMTs carrying a stretcher (one group, walked about as a unit)
    this.crew = new THREE.Group();
    this.crew.name = 'emt-crew';
    const emt = () => {
      const pb = person({ coat: '#22314f', legs: '#22314f', shirt: '#f2f2ee', cap: '#22314f', skin: SKIN[Math.floor(Math.random() * 4)] });
      pb.box(0, 1.25, 0.18, 0.62, 0.06, 0.02, '#f2d24a'); // reflective band
      pb.box(0, 1.25, -0.18, 0.62, 0.06, 0.02, '#f2d24a');
      return mesh(pb);
    };
    this.emts = [emt(), emt()];
    this.emts[0].position.set(0, 0, 1.25);
    this.emts[1].position.set(0, 0, -1.25);
    this.emts[1].rotation.y = 0; // both face the walking direction (+z)
    const sb = new PartBuilder();
    sb.box(0, 0.62, 0, 0.62, 0.06, 1.9, '#9aa0ad'); // frame
    sb.box(0, 0.72, 0, 0.6, 0.14, 1.85, '#f4f4f0'); // mattress
    for (const sx of [-0.26, 0.26]) for (const sz of [-0.8, 0.8]) { sb.box(sx, 0.33, sz, 0.04, 0.58, 0.04, '#9aa0ad'); sb.box(sx, 0.08, sz, 0.08, 0.14, 0.14, '#2a2b32'); }
    this.stretcher = mesh(sb);
    this.crew.add(this.emts[0], this.emts[1], this.stretcher);
    this.crew.visible = false;
    scene.add(this.crew);
    // the pulsing red-cross beacon over the scene
    this.beacon = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.14, 12).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const bar = new THREE.MeshBasicMaterial({ color: '#e8262f' });
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.7, 0.2), bar), h = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 0.2), bar);
    v.position.z = h.position.z = 0.04;
    const back = v.clone(), back2 = h.clone();
    back.position.z = back2.position.z = -0.04;
    this.beacon.add(disc, v, h, back, back2);
    this.beacon.visible = false;
    scene.add(this.beacon);
    // smoke for the crash scene (a tiny instanced pool)
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 0), new THREE.MeshToonMaterial({ color: '#7a7682', gradientMap: getGradientMap() }), 14);
    this.smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    this.puffs = Array.from({ length: 14 }, (_, i) => ({ age: i * 0.25, life: 3.5 }));
    this.scene3 = []; // incident meshes to clear afterwards
  }

  /** A hospital drop-off bay on the street nearest the emergency entrance: glowing pad + an H sign. */
  makeBay(name, hx, hz) {
    let best = null;
    for (const e of this.map.edges) {
      if (e.minor || !e.ai || this.traffic.decks?.byEdge?.get(e)) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0.15, Math.min(0.85, ((hx - ax) * dx + (hz - az) * dz) / L2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - hx, pz - hz);
        if (!best || d < best.d) best = { d, px, pz, ux: dx / Math.sqrt(L2), uz: dz / Math.sqrt(L2), w: e.w };
      }
    }
    if (!best || best.d > 160) return null;
    // the bay sits in the curb lane on the hospital's side of the street
    let rx = -best.uz, rz = best.ux;
    if ((hx - best.px) * rx + (hz - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
    const off = best.w / 2 - 1.8, x = best.px + rx * off, z = best.pz + rz * off;
    const pb = new PartBuilder(), L = 9, W = 3.4;
    pb.box(0, 0.03, 0, W, 0.04, L, '#f4f4f0');
    for (let k = 0; k < 5; k++) pb.box(0, 0.055, -L / 2 + 0.9 + k * 1.8, W - 0.4, 0.02, 0.5, '#d42a30'); // red chevrons
    for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) pb.box(sx * (W / 2 - 0.1), 0.08, -L / 2 + 0.75 + k * 1.5, 0.18, 0.08, 0.5, '#ff6a5a', LAMP.tail); // edge lights
    const sx = W / 2 + 1.6; // the H sign on a post at the curb
    pb.box(sx, 1.6, 0, 0.12, 3.2, 0.12, '#cfd2da');
    pb.box(sx, 3.3, 0, 0.12, 1.2, 1.2, '#2a5ac8', LAMP.sign);
    pb.box(sx + 0.07, 3.3, -0.3, 0.02, 0.8, 0.16, '#ffffff');
    pb.box(sx + 0.07, 3.3, 0.3, 0.02, 0.8, 0.16, '#ffffff');
    pb.box(sx + 0.07, 3.3, 0, 0.02, 0.16, 0.6, '#ffffff');
    const m = mesh(pb);
    m.position.set(x, groundAt(x, z), z);
    m.rotation.y = Math.atan2(rx, rz) + Math.PI / 2; // long side along the street; the sign on the curb side
    m.receiveShadow = true;
    m.name = 'hospital-bay';
    this.scene.add(m);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(W + 1.2, L + 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff4a5a', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    glow.position.set(0, 0.09, 0);
    m.add(glow);
    return { name, x, z, mesh: m, glow };
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.state = 'idle';
    this.timer = 2;
    this.hudUpdate();
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.state = 'idle';
    this.clearIncident();
    this.crew.visible = false;
    this.input.cutscene = false;
    lampLevels.polR.value = lampLevels.polW.value = 0;
    for (const h of this.hospitals) h.glow.material.opacity = 0;
    this.setDoors(0);
    this.hud.toast(null);
    this.hud.setMission(null);
  }

  clearIncident() {
    for (const m of this.scene3) { this.scene.remove(m); m.traverse?.((o) => o.geometry?.dispose()); }
    this.scene3 = [];
    if (this.crashCol) { this.crashCol.off = true; this.crashCol = null; }
    this.beacon.visible = false;
    this.smoke.count = 0;
    this.inc = null;
  }

  // --- calls ----------------------------------------------------------------------------------------------
  dispatch() {
    const p = this.player.pos;
    const pool = this.calls.filter((c) => { const d = Math.hypot(c.node.x - p.x, c.node.z - p.z); return d > 160 && d < 750; });
    const list = pool.length ? pool : this.calls;
    for (let k = 0; k < 12 && list.length; k++) {
      const call = list[Math.floor(Math.random() * list.length)];
      const kinds = ['sidewalk', 'building', 'crash'], kind = kinds[Math.floor(Math.random() * 3)];
      const inc = kind === 'crash' ? this.crashScene(call) : kind === 'building' ? this.buildingScene(call) : this.sidewalkScene(call);
      if (!inc) continue;
      this.inc = { ...inc, kind, label: call.label };
      this.beacon.visible = true;
      this.state = 'enroute';
      this.hud.toast(`DISPATCH: Medical emergency at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2;
  }

  /** A clear spot on the sidewalk round the junction corner. */
  cornerSpot(call, rMin = 8, rMax = 15) {
    const free = (x, z) => this.city.surface.heightAt(x, z) >= SLAB_H - 0.01 && !this.city.world.hits(x, z, 0.9);
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const x = call.node.x + Math.cos(a) * r, z = call.node.z + Math.sin(a) * r;
      if (free(x, z) && free(x + 0.9, z) && free(x - 0.9, z) && free(x, z + 0.9) && free(x, z - 0.9)) return [x, z];
    }
    return null;
  }

  addPatient(x, z, yaw, y = SLAB_H) {
    const pb = person({ coat: ['#c8323c', '#2f6fd6', '#6b4a32', '#e0b33a'][Math.floor(Math.random() * 4)], legs: '#2e3a5c', skin: SKIN[Math.floor(Math.random() * 4)] });
    const m = mesh(pb);
    m.rotation.order = 'YXZ';
    m.rotation.set(-Math.PI / 2, yaw, 0); // lying on their back
    m.position.set(x, groundAt(x, z) + y + 0.18, z);
    this.scene.add(m);
    this.scene3.push(m);
    return m;
  }

  addBystander(x, z, faceX, faceZ) {
    const pb = person({ coat: ['#2f7a4a', '#7b3fa0', '#24242c', '#d86a2c'][Math.floor(Math.random() * 4)], skin: SKIN[Math.floor(Math.random() * 4)], hair: '#3b2a1e' });
    pb.box(0.38, 2.0, 0.05, 0.16, 0.62, 0.18, '#7b3fa0'); // an arm up, waving the ambulance over
    const m = mesh(pb);
    m.position.set(x, groundAt(x, z) + SLAB_H, z);
    m.rotation.y = Math.atan2(faceX - x, faceZ - z);
    this.scene.add(m);
    this.scene3.push(m);
  }

  sidewalkScene(call) {
    const s = this.cornerSpot(call);
    if (!s) return null;
    const patient = this.addPatient(s[0], s[1], Math.random() * 6.28);
    this.addBystander(s[0] + 1.4, s[1] + 0.6, call.node.x, call.node.z);
    return { x: s[0], z: s[1], patient };
  }

  /** At a building wall facing the junction: a doorway, the patient on the sidewalk in front of it. */
  buildingScene(call) {
    const { node } = call;
    let best = null;
    for (const b of this.map.buildings) {
      if (b.m || (b.H ?? 0) < 6) continue;
      const r = b.o;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 7) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(0.25, Math.min(0.75, ((node.x - ax) * dx + (node.z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - node.x, pz - node.z);
        if (d > 32 || (best && d >= best.d)) continue;
        let nx = dz / L, nz = -dx / L;
        if ((px - node.x) * nx + (pz - node.z) * nz > 0) { nx = -nx; nz = -nz; }
        const sx = px + nx * 1.6, sz = pz + nz * 1.6;
        if (this.city.surface.heightAt(sx, sz) < SLAB_H - 0.01 || this.city.world.hits(sx, sz, 0.6)) continue;
        best = { d, px, pz, nx, nz, tx: dx / L, tz: dz / L };
      }
    }
    if (!best) return null;
    const door = new PartBuilder();
    door.box(0, 1.35, 0.06, 2.0, 2.7, 0.12, '#2a2b32');
    door.box(0, 2.95, 0.5, 2.8, 0.14, 1.0, '#8c2a32'); // canopy
    const dm = mesh(door);
    dm.position.set(best.px, groundAt(best.px, best.pz) + SLAB_H, best.pz);
    dm.rotation.y = Math.atan2(best.nx, best.nz);
    this.scene.add(dm);
    this.scene3.push(dm);
    const x = best.px + best.nx * 1.7, z = best.pz + best.nz * 1.7;
    const patient = this.addPatient(x, z, Math.atan2(best.tx, best.tz));
    this.addBystander(x + best.tx * 1.5, z + best.tz * 1.5, x, z);
    return { x, z, patient };
  }

  /** A car crashed into the curb near the junction, smoking, the driver down beside it. */
  crashScene(call) {
    const opts = call.adj.filter((a) => a.edge.len > 30 && !a.edge.closed && !this.traffic.decks?.byEdge?.get?.(a.edge));
    if (!opts.length) return null;
    const e = opts[Math.floor(Math.random() * opts.length)].edge;
    const pts = e.a === call.node.id ? e.pts : e.pts.slice().reverse();
    let s = Math.min((call.node.clear ?? 8) + 9, e.len * 0.5), i = 1, seg = 0;
    for (; i < pts.length; i++) { seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (s <= seg || i === pts.length - 1) break; s -= seg; }
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], ux = (x1 - x0) / (seg || 1), uz = (z1 - z0) / (seg || 1);
    s = Math.min(s, seg);
    const off = e.w / 2 - 0.4, x = x0 + ux * s - uz * off, z = z0 + uz * s + ux * off;
    if (this.city.world.hits(x, z, 1.2)) return null;
    const car = buildCarModel('sedan', ['#8f9aaa', '#c8323c', '#2f6fd6', '#e0b33a'][Math.floor(Math.random() * 4)]);
    car.beam.visible = false;
    car.root.position.set(x, groundAt(x, z) + 0.12, z);
    car.root.rotation.order = 'YXZ';
    car.root.rotation.set(0.06, Math.atan2(ux, uz) + 0.45, 0.12); // nosed into the curb, tilted
    this.scene.add(car.root);
    this.scene3.push(car.root);
    this.crashCol = this.city.world.addCircle(x, z, 1.7);
    // the driver on the road beside the open door (street side)
    const px = x + uz * 1.9, pz = z - ux * 1.9;
    const patient = this.addPatient(px, pz, Math.atan2(ux, uz) + 1.2, 0);
    this.smokeAt = [x + ux * 1.6, groundAt(x, z) + 1.1, z + uz * 1.6];
    return { x: px, z: pz, patient, onRoad: true };
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    const P = this.player;
    this.siren = this.state === 'enroute' || this.state === 'transport';
    const t = (this.clock * 3) % 1, on = this.siren;
    lampLevels.polR.value = on && t < 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    lampLevels.polW.value = on && t >= 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;

    if (this.state === 'idle' && (this.timer -= dt) <= 0) this.dispatch();
    if (this.inc) this.animateScene(dt);
    if (this.state === 'enroute' && this.inc) {
      const d = Math.hypot(P.pos.x - this.inc.x, P.pos.z - this.inc.z);
      if (d < PICKUP_R && Math.abs(P.speed) < STOP_SPEED) this.beginLoading();
    } else if (this.state === 'loading') this.updateLoading(dt);
    else if (this.state === 'transport') {
      const h = this.dest;
      this.left -= dt;
      for (const b of this.hospitals) b.glow.material.opacity = b === h ? 0.28 + 0.14 * Math.sin(this.clock * 5) : 0;
      if (Math.hypot(P.pos.x - h.x, P.pos.z - h.z) < DROP_R) {
        this.hud.toast('PATIENT DELIVERED!', 2800, 'caught');
        this.finishRun();
      } else if (this.left <= 0) {
        this.hud.toast('TIME EXPIRED!', 2800, 'lost');
        this.finishRun();
      }
    }
    this.hudUpdate();
  }

  finishRun() {
    for (const b of this.hospitals) b.glow.material.opacity = 0;
    this.state = 'idle';
    this.timer = 4 + Math.random() * 2;
    this.dest = null;
  }

  animateScene(dt) {
    const b = this.beacon, inc = this.inc;
    if (b.visible) {
      const pulse = 1 + 0.15 * Math.sin(this.clock * 6);
      b.position.set(inc.x, groundAt(inc.x, inc.z) + 4.6 + Math.sin(this.clock * 2.4) * 0.25, inc.z);
      b.scale.setScalar(pulse);
      b.rotation.y = Math.atan2(this.camera.position.x - inc.x, this.camera.position.z - inc.z); // faces the camera
    }
    if (inc.kind === 'crash' && this.smokeAt) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
      let n = 0;
      for (const p of this.puffs) {
        p.age = (p.age + dt) % p.life;
        const k = p.age / p.life;
        ps.set(this.smokeAt[0] + k * 1.2, this.smokeAt[1] + k * 5, this.smokeAt[2]);
        sc.setScalar(0.5 + k * 1.6);
        this.smoke.setMatrixAt(n++, m.compose(ps, q, sc));
      }
      this.smoke.count = n;
      this.smoke.instanceMatrix.needsUpdate = true;
    }
  }

  // --- the EMT loading sequence ------------------------------------------------------------------------------
  setDoors(open) {
    for (const d of this.player.model.doors ?? []) d.rotation.y = -d.userData.side * open * 1.95;
  }

  beginLoading() {
    this.state = 'loading';
    this.loadT = 0;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    this.beacon.visible = false;
    // freeze the scene's geometry for the animation
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    this.rear = [P.pos.x - fx * (P.half + 0.6), P.pos.z - fz * (P.half + 0.6)];
    this.inside = [P.pos.x - fx * (P.half - 1.5), P.pos.z - fz * (P.half - 1.5)];
    this.patientAt = [this.inc.x, this.inc.z];
    this.patientY = this.inc.patient.position.y;
    this.crew.visible = true;
  }

  updateLoading(dt) {
    const P = this.player;
    P.vel.set(0, 0);
    this.loadT += dt;
    const t = this.loadT;
    // 0–0.5 doors open · 0.5–1.3 out to the patient · 1.3–1.9 onto the stretcher · 1.9–2.9 back in · 2.9–3.5 doors shut
    this.setDoors(ease(clamp01(t / 0.5)) * (1 - ease(clamp01((t - 2.9) / 0.6))));
    const [rx, rz] = this.rear, [ix, iz] = this.inside, [qx, qz] = this.patientAt;
    const near = [qx + (rx - qx) * (1.6 / Math.max(1.6, Math.hypot(rx - qx, rz - qz))), qz + (rz - qz) * (1.6 / Math.max(1.6, Math.hypot(rx - qx, rz - qz)))]; // stretcher stops beside the patient
    let cx, cz, face;
    if (t < 0.5) { cx = ix; cz = iz; face = Math.atan2(rx - ix, rz - iz); }
    else if (t < 1.3) { const k = ease((t - 0.5) / 0.8); cx = k < 0.25 ? lerp(ix, rx, k / 0.25) : lerp(rx, near[0], (k - 0.25) / 0.75); cz = k < 0.25 ? lerp(iz, rz, k / 0.25) : lerp(rz, near[1], (k - 0.25) / 0.75); face = Math.atan2(qx - rx, qz - rz); }
    else if (t < 1.9) { cx = near[0]; cz = near[1]; face = Math.atan2(qx - rx, qz - rz); }
    else { const k = ease(clamp01((t - 1.9) / 1.0)); cx = k < 0.75 ? lerp(near[0], rx, k / 0.75) : lerp(rx, ix, (k - 0.75) / 0.25); cz = k < 0.75 ? lerp(near[1], rz, k / 0.75) : lerp(rz, iz, (k - 0.75) / 0.25); face = Math.atan2(rx - qx, rz - qz); }
    const walking = (t > 0.5 && t < 1.3) || (t > 1.9 && t < 2.9);
    const bob = walking ? Math.abs(Math.sin(t * 14)) * 0.08 : 0;
    this.crew.position.set(cx, groundAt(cx, cz) + (this.inc.onRoad ? 0 : SLAB_H * clamp01(Math.hypot(cx - rx, cz - rz) / 2)) + bob, cz);
    this.crew.rotation.y = face;
    this.crew.visible = t > 0.25 && t < 2.95;
    // the patient: lifted onto the stretcher, then carried with it
    const pt = this.inc.patient;
    if (t >= 1.3) {
      const k = ease(clamp01((t - 1.3) / 0.6));
      const sx = this.crew.position.x, sz = this.crew.position.z, sy = this.crew.position.y + 0.95;
      pt.position.set(lerp(qx, sx, k), lerp(this.patientY, sy, k), lerp(qz, sz, k));
      pt.rotation.y = lerp(pt.rotation.y, face, k);
      pt.visible = t < 2.9;
    }
    if (t >= LOAD_T) {
      this.input.cutscene = false;
      this.crew.visible = false;
      this.setDoors(0);
      this.clearIncident(); // patient aboard; the scene clears
      this.dest = this.nearestHospital();
      const d = this.dest ? Math.hypot(this.dest.x - P.pos.x, this.dest.z - P.pos.z) : 0;
      this.limit = Math.round(15 + d / 15); // seconds: a brisk drive, not a stroll
      this.left = this.limit;
      this.state = this.dest ? 'transport' : 'idle';
      this.hud.toast(`PATIENT ON BOARD — TO ${this.dest ? this.dest.name.toUpperCase() : 'HOSPITAL'}`, 3200, 'dispatch');
    }
  }

  nearestHospital() {
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const h of this.hospitals) { const d = Math.hypot(h.x - p.x, h.z - p.z); if (d < bd) { bd = d; best = h; } }
    return best;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'loading') {
      this.hud.setMission({ timer: 'LOADING PATIENT…', tank: `${Math.min(100, Math.round((this.loadT / LOAD_T) * 100))}%` });
    } else if (this.state === 'transport') {
      const s = Math.max(0, Math.ceil(this.left));
      this.hud.setMission({ timer: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, urgent: s <= 10, tank: 'PATIENT ON BOARD' });
    } else this.hud.setMission(this.state === 'enroute' ? { timer: null, tank: 'RESPOND' } : null);
  }

  /** Minimap objective: the patient, then the hospital bay. */
  target() {
    if (!this.active) return null;
    if (this.state === 'enroute' && this.inc) return { x: this.inc.x, z: this.inc.z, kind: 'medical' };
    if (this.state === 'transport' && this.dest) return { x: this.dest.x, z: this.dest.z, kind: 'hospital' };
    return null;
  }
}
