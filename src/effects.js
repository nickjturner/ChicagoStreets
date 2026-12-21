// effects.js — flat tyre skid marks (ring buffer, one draw call) and puffy low-poly drift smoke
// (instanced icosahedra, one draw call).
import * as THREE from 'three';
import { PALETTE, tagTier1, getGradientMap } from './materials.js';

/**
 * A particle pool's draw: only its slots up to the last live one (`top` = that slot + 1), so an idle pool draws
 * nothing, and only that range is uploaded — plus the slots that went out this frame (zeroed). Once all are gone
 * the ring starts again at slot 0, which keeps the next burst's range short. `dirty`: a matrix was written.
 */
export function drawLive(pool, top, dirty = true) {
  const mesh = pool.mesh, A = mesh.instanceMatrix, hi = Math.max(top, mesh.count);
  if (!top) pool.next = 0;
  mesh.count = top;
  if (!dirty || !hi) return;
  A.clearUpdateRanges();
  A.addUpdateRange(0, hi * 16);
  A.needsUpdate = true;
}

export class SkidMarks {
  constructor(scene, max = 4000) {
    this.max = max;
    this.positions = new Float32Array(max * 18);
    this.geometry = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.positions, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.attr);
    this.geometry.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: PALETTE.skid,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'skid-marks';
    scene.add(this.mesh);
    this.head = 0;
    this.count = 0;
    this.dirtyLo = Infinity;
    this.dirtyHi = -1;
  }

  add(ax, az, bx, bz, y, width) {
    const dx = bx - ax, dz = bz - az;
    const L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * width * 0.5, nz = (dx / L) * width * 0.5;
    const p = this.positions;
    let i = this.head * 18;
    const v = [ax + nx, az + nz, ax - nx, az - nz, bx - nx, bz - nz, ax + nx, az + nz, bx - nx, bz - nz, bx + nx, bz + nz];
    for (let k = 0; k < 12; k += 2) {
      p[i++] = v[k];
      p[i++] = y;
      p[i++] = v[k + 1];
    }
    this.dirtyLo = Math.min(this.dirtyLo, this.head);
    this.dirtyHi = Math.max(this.dirtyHi, this.head);
    this.head = (this.head + 1) % this.max;
    this.count = Math.min(this.count + 1, this.max);
  }

  flush() {
    if (this.dirtyHi < 0) return;
    this.attr.clearUpdateRanges();
    this.attr.addUpdateRange(this.dirtyLo * 18, (this.dirtyHi - this.dirtyLo + 1) * 18);
    this.attr.needsUpdate = true;
    this.geometry.setDrawRange(0, this.count * 6);
    this.dirtyLo = Infinity;
    this.dirtyHi = -1;
  }
}

/** Hot sparks off a police hit: short bright streaks that arc, bounce and fade (one instanced draw call). */
export class Sparks {
  constructor(scene, max = 90) {
    const geo = new THREE.BoxGeometry(0.055, 0.055, 1); // (stretched along its own flight)
    geo.translate(0, 0, 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffd27a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'sparks';
    scene.add(this.mesh);
    this.max = max;
    this.items = Array.from({ length: max }, () => ({ life: 0, age: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.next = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._fw = new THREE.Vector3(0, 0, 1);
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this._zero);
  }

  /** A burst at a point, thrown off to the side `dir` (±1) and back along the hit. */
  burst(x, y, z, dir = 1, n = 16) {
    for (let i = 0; i < n; i++) {
      const p = this.items[this.next];
      this.next = (this.next + 1) % this.max;
      const side = dir * (0.8 + Math.random() * 3.6);
      Object.assign(p, {
        x, y, z, vx: side, vy: 1.2 + Math.random() * 3.4, vz: (Math.random() * 2 - 1) * 2.6,
        age: 0, life: 0.26 + Math.random() * 0.34,
      });
    }
  }

  update(dt) {
    const { _m, _q, _p, _s, _d, _fw } = this;
    let top = 0, dirty = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.age >= p.life) {
        if (p.life > 0) {
          this.mesh.setMatrixAt(i, this._zero);
          p.life = 0;
          dirty = true;
        }
        continue;
      }
      top = i + 1;
      dirty = true;
      p.age += dt;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.06) { p.y = 0.06; p.vy = Math.abs(p.vy) * 0.3; p.vx *= 0.55; p.vz *= 0.55; }
      const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
      _d.set(p.vx / sp, p.vy / sp, p.vz / sp);
      _q.setFromUnitVectors(_fw, _d);
      const fade = Math.max(0.15, 1 - p.age / p.life);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(fade, fade, 0.2 + sp * 0.035));
      this.mesh.setMatrixAt(i, _m);
    }
    drawLive(this, top, dirty); // (none flying: nothing drawn)
  }
}

export class Smoke {
  constructor(scene, max = 420) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geo, tagTier1(new THREE.MeshToonMaterial({ color: PALETTE.smoke, gradientMap: getGradientMap() })), max); // (smoke: Tier 1, same ink as in Filter 2)
    this.mesh.frustumCulled = false;
    this.mesh.name = 'drift-smoke';
    scene.add(this.mesh);
    this.max = max;
    this.items = Array.from({ length: max }, () => ({ life: 0, age: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, rot: 0 }));
    this.next = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this._zero);
  }

  spawn(x, y, z, vx, vy, vz, size, life = 0.9 + Math.random() * 0.6) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    Object.assign(p, { x, y, z, vx, vy, vz, size, age: 0, life, rot: Math.random() * 6.28 });
  }

  update(dt) {
    const { _m, _q, _p, _s, _e } = this;
    let top = 0, dirty = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.age >= p.life) {
        if (p.life > 0) {
          this.mesh.setMatrixAt(i, this._zero);
          p.life = 0;
          dirty = true;
        }
        continue;
      }
      top = i + 1;
      dirty = true;
      p.age += dt;
      const damp = Math.exp(-2.2 * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp + 0.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = Math.min(1, p.age / p.life);
      const grow = t < 0.2 ? t / 0.2 : 1 - ((t - 0.2) / 0.8) ** 2;
      const s = p.size * (0.5 + t * 1.4) * Math.max(0, grow);
      _e.set(p.rot, p.rot * 0.7 + t, 0);
      _q.setFromEuler(_e);
      // squashed and slightly wider than tall, so near puffs merge into one cloud instead of reading as balls
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(s * 1.15, s * 0.72, s * 1.15));
      this.mesh.setMatrixAt(i, _m);
    }
    drawLive(this, top, dirty); // (no drift: nothing drawn)
  }
}
