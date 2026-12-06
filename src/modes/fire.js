// fire.js — Fire Dispatch: the player drives the CFD engine. A call comes in for a building fire or a
// burning car at a Loop intersection (banner, the firehouses' red dispatch lights flash), with a
// countdown set by how far away it is. Pull up close and slow down and the roof deck gun swings round
// and sprays; the fire shrinks out in ~2.5 s. The tank holds enough for two fires, then it's back to
// the nearest firehouse to refill, which starts the next pair of calls.
//
// Everything is emissive / flat: flames, smoke and water are pooled instanced low-poly pieces (three
// draw calls in all), the lightbar and station lights are lamp tags and an unlit material. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, getGradientMap } from '../materials.js';
import { inRing, SLAB_H } from '../mapData.js';
import { buildCarModel } from '../car.js';
import { groundAt } from '../terrain.js';

const TANK = 2; // fires per tank
const SPRAY_RANGE = 30; // m from the truck to the fire
const SPRAY_SPEED = 4; // m/s: slow enough to work the gun
const KNOCKDOWN = 2.5; // seconds of spraying to put a fire out
const N_FLAME = 56, N_SMOKE = 40, N_WATER = 44;

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();
const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const SMOKE0 = new THREE.Color('#3a3640'), SMOKE1 = new THREE.Color('#9a95a2'), STEAM0 = new THREE.Color('#e6eaf0'), STEAM1 = new THREE.Color('#ffffff');
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();

export class FireDispatch {
  constructor({ traffic, hud, map, scene, player, camera, city, rig }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, rig });
    this.active = false;
    this.siren = false; // lights on (a live call): traffic pulls over
    this.state = 'idle'; // idle (next call soon) · fire (one burning) · refill (tank empty)
    this.tank = TANK;
    this.timer = 0;
    this.clock = 0;
    this.alert = 0; // seconds of flashing station lights left
    this.prompt = 0; // seconds until the "return to a fire station" prompt
    this.fire = null;
    // Loop intersections with two named streets: where calls come in
    const loop = map.elevated.corners;
    this.calls = [];
    for (const n of map.nodes) {
      if (!loop || !inRing(n.x, n.z, loop) || map.freight?.wallDist?.(n.x, n.z) < BOUNDARY_CLEAR) continue; // (a block clear of the boundary track)
      const adj = (map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor);
      const names = [...new Set(adj.map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length >= 2) this.calls.push({ node: n, label: `${names[0]} & ${names[1]}`, adj });
    }
    // the firehouses: dispatch lights over the doors, a bay in front to refill
    this.stations = map.landmarks.filter((l) => l.kind === 'firehouse' && l.front).map((l) => {
      const f = l.front;
      return { lm: l, f, bay: [f.x + f.nx * 7, f.z + f.nz * 7], name: l.name ?? 'the firehouse' };
    });
    this.lightMat = new THREE.MeshBasicMaterial({ color: '#4a1414' });
    const lampGeo = new THREE.BoxGeometry(1.0, 0.65, 0.3);
    for (const st of this.stations) {
      const { f } = st;
      for (const t of [-Math.min(f.w / 2 - 0.9, 4.2), Math.min(f.w / 2 - 0.9, 4.2)]) { // either side of the company sign
        const lamp = new THREE.Mesh(lampGeo, this.lightMat);
        const x = f.x + f.tx * t + f.nx * 0.4, z = f.z + f.tz * t + f.nz * 0.4;
        lamp.position.set(x, groundAt(x, z) + 6.15, z);
        lamp.rotation.y = Math.atan2(f.nx, f.nz);
        lamp.name = 'firehouse-dispatch-light';
        scene.add(lamp);
      }
    }
    // pooled particles: flames (unlit cones), smoke (toon puffs), water (unlit streaks)
    const inst = (geo, mat, n, name) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, _c.set('#ffffff'));
      m.count = 0;
      m.frustumCulled = false;
      m.name = name;
      scene.add(m);
      return m;
    };
    this.flames = inst(new THREE.ConeGeometry(0.5, 1.5, 5).translate(0, 0.75, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), N_FLAME, 'fire-flames');
    this.smoke = inst(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap() }), N_SMOKE, 'fire-smoke');
    this.water = inst(new THREE.CylinderGeometry(0.11, 0.16, 1, 5).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d4efff' }), N_WATER, 'fire-water');
    this.fp = Array.from({ length: N_FLAME }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, spin: 0 }));
    this.sp = Array.from({ length: N_SMOKE }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 1, steam: false }));
    this.wp = Array.from({ length: N_WATER }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.spawnF = 0;
    this.spawnS = 0;
    this.spawnW = 0;
  }

  // --- mode lifecycle ---------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.tank = TANK;
    this.state = 'idle';
    this.timer = 2.5;
    // parked outside the nearest firehouse, on the street
    const st = this.nearestStation();
    if (st) {
      const { f } = st;
      this.player.placeOnRoad(this.map, f.x + f.nx * 9, f.z + f.nz * 9, Math.atan2(f.tx, f.tz));
      this.rig?.snap(this.player);
    }
    this.hudUpdate();
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.clearFire();
    this.state = 'idle';
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.lightMat.color.set('#4a1414');
    this.alert = 0;
    for (const m of [this.flames, this.smoke, this.water]) m.count = 0;
    this.hud.toast(null);
    this.hud.setMission(null);
  }

  nearestStation() {
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const st of this.stations) {
      const d = Math.hypot(st.bay[0] - p.x, st.bay[1] - p.z);
      if (d < bd) { bd = d; best = st; }
    }
    return best;
  }

  // --- calls ----------------------------------------------------------------------------------------------
  dispatch() {
    const p = this.player.pos;
    const pool = this.calls.filter((c) => { const d = Math.hypot(c.node.x - p.x, c.node.z - p.z); return d > 160 && d < 750; });
    const list = pool.length ? pool : this.calls;
    for (let k = 0; k < 10 && list.length; k++) {
      const call = list[Math.floor(Math.random() * list.length)];
      const fire = Math.random() < 0.5 ? this.buildingFire(call) : this.carFire(call);
      if (!fire) continue;
      this.fire = fire;
      const d = Math.hypot(fire.x - p.x, fire.z - p.z);
      fire.limit = Math.round(22 + d / 9); // seconds, by distance
      fire.left = fire.limit;
      this.state = 'fire';
      this.alert = 4;
      this.hud.toast(`DISPATCH: ${fire.kind === 'car' ? 'Car' : 'Building'} fire reported at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2;
  }

  /** Flames out of the ground-floor windows of the building on the corner, smoke pouring up its face. */
  buildingFire(call) {
    const { node } = call;
    let best = null;
    for (const b of this.map.buildings) {
      if (b.m || (b.H ?? 0) < 8) continue;
      const r = b.o;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 8) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(0.2, Math.min(0.8, ((node.x - ax) * dx + (node.z - az) * dz) / (L * L)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - node.x, pz - node.z);
        if (d > 45 || (best && d >= best.d)) continue;
        let nx = dz / L, nz = -dx / L;
        if ((px - node.x) * nx + (pz - node.z) * nz > 0) { nx = -nx; nz = -nz; } // facing the junction
        best = { d, px, pz, nx, nz, tx: dx / L, tz: dz / L, H: b.H };
      }
    }
    if (!best) return null;
    const w = 7, x = best.px + best.nx * 0.4, z = best.pz + best.nz * 0.4;
    return {
      kind: 'building', x, z, y: groundAt(x, z), intensity: 1,
      emit: { ax: x - best.tx * w / 2, az: z - best.tz * w / 2, bx: x + best.tx * w / 2, bz: z + best.tz * w / 2, y0: 0.8, y1: Math.min(9, best.H * 0.5), nx: best.nx, nz: best.nz },
      aimY: 3.5,
    };
  }

  /** A car that's caught fire, nosed into the curb a few metres from the junction. */
  carFire(call) {
    const opts = call.adj.filter((a) => a.edge.len > 30 && !a.edge.closed && !this.traffic.decks?.byEdge?.get?.(a.edge));
    if (!opts.length) return null;
    const a = opts[Math.floor(Math.random() * opts.length)], e = a.edge;
    const pts = e.a === call.node.id ? e.pts : e.pts.slice().reverse();
    // walk down the block (past the junction and its crosswalks) and pull over the curb on the right
    let s = Math.min((call.node.clear ?? 8) + 12, e.len * 0.55), i = 1, seg = 0;
    for (; i < pts.length; i++) {
      seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (s <= seg || i === pts.length - 1) break;
      s -= seg;
    }
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], ux = (x1 - x0) / (seg || 1), uz = (z1 - z0) / (seg || 1);
    s = Math.min(s, seg);
    const off = e.w / 2 + 0.3;
    const x = x0 + ux * s - uz * off, z = z0 + uz * s + ux * off;
    if (this.city.world.hits(x, z, 1.2)) return null;
    const car = buildCarModel('sedan', '#3b3638');
    car.beam.visible = false;
    car.root.position.set(x, groundAt(x, z) + 0.08, z);
    car.root.rotation.y = Math.atan2(ux, uz) + 0.25;
    car.root.rotation.z = 0.05;
    this.scene.add(car.root);
    const col = this.city.world.addCircle(x, z, 1.6);
    return { kind: 'car', x, z, y: groundAt(x, z), intensity: 1, car, col, emit: { x, z, r: 1.3, y0: 1.0, y1: 1.9 }, aimY: 1.4 };
  }

  clearFire() {
    const f = this.fire;
    if (!f) return;
    if (f.car) { this.scene.remove(f.car.root); f.car.root.traverse((o) => o.geometry?.dispose()); }
    if (f.col) f.col.off = true;
    this.fire = null;
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    // the engine's lightbar: red / white alternating flashes — only on the way to a live call
    this.siren = this.state === 'fire' && !!this.fire;
    const t = (this.clock * 3) % 1, on = this.siren;
    lampLevels.polR.value = on && t < 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    lampLevels.polW.value = on && t >= 0.5 ? (t % 0.25 < 0.15 ? 1 : 0.1) : 0.06;
    // the firehouses' dispatch lights flash when a call comes in
    if (this.alert > 0) {
      this.alert -= dt;
      this.lightMat.color.set((this.clock * 4) % 1 < 0.5 ? '#ff2a2a' : '#5a1616');
      if (this.alert <= 0) this.lightMat.color.set('#4a1414');
    }
    const P = this.player;
    if (this.state === 'idle' && (this.timer -= dt) <= 0) this.dispatch();
    else if (this.state === 'refill') {
      if (this.prompt > 0 && (this.prompt -= dt) <= 0) this.hud.toast('TANK EMPTY — RETURN TO A FIRE STATION TO REFILL', 4500, 'dispatch');
      const st = this.nearestStation();
      if (st && Math.hypot(st.bay[0] - P.pos.x, st.bay[1] - P.pos.z) < 14) {
        this.tank = TANK;
        this.hud.toast('TANK REFILLED', 2000, 'caught');
        this.state = 'idle';
        this.timer = 1.5;
      }
    }
    let spraying = false;
    const f = this.fire;
    if (this.state === 'fire' && f) {
      f.left -= dt;
      const d = this.distToFire(f);
      if (d < SPRAY_RANGE && Math.abs(P.speed) < SPRAY_SPEED && this.tank > 0) {
        spraying = true;
        if (this.aimed) f.intensity = Math.max(0, f.intensity - dt / KNOCKDOWN); // once the gun is on target
        if (f.intensity <= 0) {
          this.tank -= 1;
          f.out = true;
          this.steamBurst(f);
          this.clearFire();
          if (this.tank > 0) {
            this.hud.toast('FIRE EXTINGUISHED!', 2600, 'caught');
            this.state = 'idle';
            this.timer = 4 + Math.random() * 3;
          } else {
            this.hud.toast('FIRE EXTINGUISHED!', 2400, 'caught');
            this.state = 'refill';
            this.prompt = 2.6; // then: back to the firehouse
          }
        }
      } else if (f.left <= 0) {
        this.hud.toast('FIRE OUT OF CONTROL!', 2800, 'lost');
        this.clearFire();
        this.state = this.tank > 0 ? 'idle' : 'refill';
        this.prompt = this.tank > 0 ? 0 : 3;
        this.timer = 4;
      }
    }
    this.spraying = spraying; // (the hose's water sound)
    this.aimTurret(spraying, dt);
    this.updateParticles(dt, spraying);
    this.hudUpdate();
  }

  distToFire(f) {
    const p = this.player.pos;
    if (f.emit.ax == null) return Math.hypot(f.x - p.x, f.z - p.z);
    const { ax, az, bx, bz } = f.emit, dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - ax - dx * t, p.z - az - dz * t);
  }

  /** Swing the deck gun towards the fire while spraying, otherwise back to stowed. */
  aimTurret(on, dt) {
    const m = this.player.model, tur = m.turret;
    if (!tur) return;
    let want = 0;
    if (on && this.fire) want = Math.atan2(this.fire.x - this.player.pos.x, this.fire.z - this.player.pos.z) - this.player.heading;
    const cur = tur.rotation.y, d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    tur.rotation.y = cur + d * Math.min(1, dt * (on ? 6 : 2.5));
    this.aimed = on && Math.abs(d) < 0.35;
  }

  hudUpdate() {
    if (!this.active) return;
    const tank = this.tank > 0 ? `TANK ${this.tank}/${TANK}` : 'TANK EMPTY';
    if (this.state === 'fire' && this.fire) {
      const s = Math.max(0, Math.ceil(this.fire.left));
      this.hud.setMission({ timer: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, urgent: s <= 10, tank });
    } else this.hud.setMission({ timer: this.state === 'refill' ? 'REFILL' : null, tank });
  }

  /** Minimap objective: the fire, or the nearest firehouse when the tank is empty. */
  target() {
    if (!this.active) return null;
    if (this.state === 'fire' && this.fire) return { x: this.fire.x, z: this.fire.z, kind: 'fire' };
    if (this.state === 'refill') { const st = this.nearestStation(); return st ? { x: st.bay[0], z: st.bay[1], kind: 'station' } : null; }
    return null;
  }

  // --- particles ------------------------------------------------------------------------------------------
  steamBurst(f) {
    for (let k = 0; k < 10; k++) this.emitSmoke(f, true);
  }

  emitPoint(f) {
    const e = f.emit;
    if (e.ax != null) {
      const u = Math.random();
      return [e.ax + (e.bx - e.ax) * u + e.nx * Math.random() * 0.6, f.y + e.y0 + Math.random() * (e.y1 - e.y0) * 0.6, e.az + (e.bz - e.az) * u + e.nz * Math.random() * 0.6];
    }
    const a = Math.random() * Math.PI * 2, r = Math.random() * e.r;
    return [e.x + Math.cos(a) * r, f.y + e.y0 + Math.random() * (e.y1 - e.y0), e.z + Math.sin(a) * r];
  }

  emitSmoke(f, steam = false) {
    const p = this.sp.find((q) => q.age >= q.life);
    if (!p) return;
    const [x, y, z] = this.emitPoint(f);
    Object.assign(p, { age: 0, life: steam ? 2.2 : 3.6 + Math.random(), x, y: y + (f.kind === 'building' ? 1.5 : 0.8), z, vy: steam ? 3.5 : 2.6 + Math.random() * 1.4, size: steam ? 1.0 : 0.8 + Math.random() * 0.5, steam });
  }

  updateParticles(dt, spraying) {
    const f = this.fire, I = f ? f.intensity : 0;
    // spawn
    if (f) {
      for (this.spawnF += dt * 60 * (0.25 + 0.75 * I); this.spawnF >= 1; this.spawnF--) {
        const p = this.fp.find((q) => q.age >= q.life);
        if (!p) break;
        const [x, y, z] = this.emitPoint(f);
        Object.assign(p, { age: 0, life: 0.45 + Math.random() * 0.45, x, y, z, vy: 1.6 + Math.random() * 1.6, size: (f.kind === 'car' ? 0.9 : 1.3) * (0.7 + Math.random() * 0.6), spin: Math.random() * 6 });
      }
      for (this.spawnS += dt * 9 * (0.35 + 0.65 * I); this.spawnS >= 1; this.spawnS--) this.emitSmoke(f, spraying && Math.random() < 0.5);
    }
    // flames
    let n = 0;
    for (const p of this.fp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      const k = p.age / p.life, grow = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7, sz = p.size * Math.max(0.05, grow) * (0.35 + 0.65 * I);
      _q.setFromAxisAngle(_up, p.spin + p.age * 3);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 1.35, sz));
      this.flames.setMatrixAt(n, _m);
      this.flames.setColorAt(n, FLAME_COLS[Math.min(4, Math.floor(k * 5))]);
      n++;
    }
    this.flames.count = n;
    this.flames.instanceMatrix.needsUpdate = true;
    if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true;
    // smoke (and steam)
    n = 0;
    for (const p of this.sp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      p.x += 0.9 * dt; // a lake breeze
      const k = p.age / p.life, sz = p.size * (1 + k * 2.4);
      _q.setFromAxisAngle(_up, p.age * 0.6);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 0.85, sz));
      this.smoke.setMatrixAt(n, _m);
      this.smoke.setColorAt(n, _c.copy(p.steam ? STEAM0 : SMOKE0).lerp(p.steam ? STEAM1 : SMOKE1, k));
      n++;
    }
    this.smoke.count = n;
    this.smoke.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
    // water: streaks on a ballistic arc from the nozzle to the fire
    const m = this.player.model;
    if (spraying && f && m.turret && this.aimed) {
      const from = m.turret.localToWorld(_p.copy(m.nozzle));
      const tx = f.x, ty = f.y + f.aimY, tz = f.z, T = 0.85, g = 9.8;
      const vx = (tx - from.x) / T, vy = (ty - from.y + 0.5 * g * T * T) / T, vz = (tz - from.z) / T;
      for (this.spawnW += dt * 52; this.spawnW >= 1; this.spawnW--) {
        const p = this.wp.find((q) => q.age >= q.life);
        if (!p) break;
        const j = 0.06;
        Object.assign(p, { age: 0, life: T, x: from.x, y: from.y, z: from.z, vx: vx * (1 + (Math.random() - 0.5) * j), vy: vy * (1 + (Math.random() - 0.5) * j), vz: vz * (1 + (Math.random() - 0.5) * j) });
      }
    }
    n = 0;
    for (const p of this.wp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      _dir.set(p.vx, p.vy, p.vz);
      const sp = _dir.length();
      _q.setFromUnitVectors(_s.set(0, 0, 1), _dir.divideScalar(sp || 1));
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(1, 1, Math.min(1.6, sp * 0.06)));
      this.water.setMatrixAt(n, _m);
      n++;
    }
    this.water.count = n;
    this.water.instanceMatrix.needsUpdate = true;
  }
}
