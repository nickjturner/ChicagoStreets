// effects.js — flat tyre skid marks (ring buffer, one draw call) and puffy low-poly drift smoke
// (instanced icosahedra, one draw call).
import * as THREE from 'three';
import { PALETTE, toon } from './materials.js';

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

export class Smoke {
  constructor(scene, max = 220) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geo, toon(PALETTE.smoke), max);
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

  spawn(x, y, z, vx, vy, vz, size) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    Object.assign(p, { x, y, z, vx, vy, vz, size, age: 0, life: 0.9 + Math.random() * 0.6, rot: Math.random() * 6.28 });
  }

  update(dt) {
    const { _m, _q, _p, _s, _e } = this;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.age >= p.life) {
        if (p.life > 0) {
          this.mesh.setMatrixAt(i, this._zero);
          p.life = 0;
        }
        continue;
      }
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
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(s, s, s));
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
