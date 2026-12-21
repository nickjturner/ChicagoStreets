// poles.js — smashable street poles: the cream lamp posts, the twin-globe lamps on Michigan / State / Wacker
// and the traffic-signal poles (mast arm, street-name blade, signal heads and lenses).
//
// They're built into the merged static city like everything else (no extra draw calls): while a pole is
// being emitted the builder tags its vertices with the pole's id (a `pid` attribute, −1 for the rest of the
// bucket), and the twin lamps, their light pools and the signal lenses are instances (props.js PropSet). Smashing one copies its vertices out into a small debris mesh
// on the same materials, collapses the originals to a point (a partial buffer update), and switches its
// collider off. The debris gets a forward / upward kick and a tumble, then is gone after ~2.5 s. Smashed
// poles quietly come back once you're well away from them.
import * as THREE from 'three';
import { groundAt } from './terrain.js';

const LIFE = 2.5; // s a knocked-off pole flies before it's gone
const SHRINK = 0.35; // s it takes to shrink away at the end
const MAX_DEBRIS = 12;
const RESTORE_AFTER = 30, RESTORE_DIST = 150; // s, m
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _axis = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Shrink a pole's vertex run in its merged mesh to a point (its positions kept in r.saved, for restore). */
function collapse(r) {
  const pos = r.mesh.geometry.getAttribute('position'), a = pos.array;
  r.saved = a.slice(r.start * 3, r.end * 3);
  const x0 = a[r.start * 3], y0 = a[r.start * 3 + 1], z0 = a[r.start * 3 + 2];
  for (let k = r.start; k < r.end; k++) { a[k * 3] = x0; a[k * 3 + 1] = y0; a[k * 3 + 2] = z0; }
  pos.addUpdateRange(r.start * 3, (r.end - r.start) * 3);
  pos.needsUpdate = true;
}

export class Poles {
  constructor(world) {
    this.world = world;
    this.list = []; // { x, z, kind, col, runs: [{ mesh, start, end, saved }], inst: [{ mesh, i, pool }], h, smashed, t }
    this.debris = [];
    this.time = 0;
    this.group = new THREE.Group();
    this.group.name = 'pole-debris';
  }

  /** A new pole at (x, z): returns its id (set `B.pid` to it while emitting its parts). */
  add(x, z, kind, h) {
    this.list.push({ x, z, kind, h, col: null, runs: [], inst: [], smashed: false, t: 0 });
    return this.list.length - 1;
  }

  /** Its collider (tagged so the player's car can tell it's a pole). */
  collider(id, r) {
    const p = this.list[id];
    p.col = this.world.addCircle(p.x, p.z, r, { pole: id });
    return p.col;
  }

  /** After the city is built: find every pole's vertex runs in the merged meshes under `root` (but not under `skip`).
   *  Streamed meshes (mesh-stream.js) come one at a time as they land: a pole already knocked down by then has the
   *  new run collapsed straight away, so it comes back with the rest of it. */
  index(root, skip = null) {
    const visit = (o) => {
      if (o === skip) return;
      const ids = o.isMesh && !o.isInstancedMesh ? o.geometry.getAttribute('pid') : null;
      if (ids) {
        const a = ids.array;
        let run = null;
        for (let i = 0; i <= a.length; i++) {
          const id = i < a.length ? a[i] : -1;
          if (run && id === run.id) continue;
          const p = run ? this.list[run.id] : null;
          if (p) {
            const r = { mesh: o, start: run.start, end: i, pool: !!o.userData.pool };
            p.runs.push(r);
            if (p.smashed) collapse(r);
          }
          run = id >= 0 ? { id, start: i } : null;
        }
      }
      for (const c of o.children) visit(c);
    };
    visit(root);
  }

  /** Knock pole `id` off its footing, flying the way `vel` (x, z m/s) goes. False if it's already down. */
  smash(id, vel) {
    const p = this.list[id];
    if (!p || p.smashed) return false;
    p.smashed = true;
    p.t = this.time;
    if (p.col) p.col.off = true;
    const base = new THREE.Vector3(p.x, groundAt(p.x, p.z), p.z), mid = p.h / 2;
    const body = new THREE.Group();
    body.position.set(base.x, base.y + mid, base.z); // tumbles about its middle
    // merged-mesh parts: copy the vertices out (into body space), then collapse the originals
    for (const r of p.runs) {
      const g = r.mesh.geometry;
      if (!r.pool) {
        const part = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(g.attributes)) {
          if (name === 'pid') continue;
          const s = attr.itemSize, arr = attr.array.slice(r.start * s, r.end * s);
          if (name === 'position') for (let k = 0; k < arr.length; k += 3) { arr[k] -= base.x; arr[k + 1] -= base.y + mid; arr[k + 2] -= base.z; }
          part.setAttribute(name, new THREE.BufferAttribute(arr, s, attr.normalized)); // (colours and normals are packed bytes)
        }
        const m = new THREE.Mesh(part, r.mesh.material);
        m.castShadow = r.mesh.castShadow;
        m.userData.own = true; // (its geometry goes with it)
        body.add(m);
      }
      collapse(r);
    }
    // instanced parts (the twin-globe lamps, a signal's lenses): a copy of the instance flies, the instance hides
    for (const it of p.inst) {
      it.mesh.getMatrixAt(it.i, _m);
      it.saved = _m.clone();
      if (!it.pool) {
        const m = new THREE.Mesh(it.mesh.geometry, it.mesh.material);
        _m.decompose(m.position, m.quaternion, m.scale);
        m.position.sub(body.position);
        m.castShadow = it.mesh.cast !== false; // (a lens never casts)
        body.add(m);
      }
      it.mesh.setMatrixAt(it.i, ZERO); // (a PropSet uploads its own; a plain instanced mesh needs telling)
      if (it.mesh.instanceMatrix) it.mesh.instanceMatrix.needsUpdate = true;
    }
    // the kick: thrown on ahead of the truck and up, toppling away from it with a little wobble
    const sp = Math.hypot(vel.x, vel.z) || 1, ux = vel.x / sp, uz = vel.z / sp, fwd = sp * 1.08 + 3;
    const d = {
      body, life: 0,
      v: new THREE.Vector3(ux * fwd + (Math.random() - 0.5) * 2, 5 + sp * 0.12 + Math.random() * 2, uz * fwd + (Math.random() - 0.5) * 2),
      w: new THREE.Vector3(-uz, 0, ux).multiplyScalar(-(2.5 + sp * 0.12)).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.2)),
    };
    this.group.add(body);
    this.debris.push(d);
    while (this.debris.length > MAX_DEBRIS) this.drop(this.debris.shift());
    return true;
  }

  drop(d) {
    this.group.remove(d.body);
    d.body.traverse((o) => { if (o.userData.own) o.geometry.dispose(); });
  }

  /** Per frame: flying debris, and smashed poles put back once you're well away. */
  update(dt, player) {
    this.time += dt;
    let live = 0;
    for (const d of this.debris) {
      d.life += dt;
      if (d.life >= LIFE) { this.drop(d); continue; }
      const b = d.body;
      d.v.y -= 20 * dt;
      b.position.addScaledVector(d.v, dt);
      const wl = d.w.length();
      if (wl > 1e-3) { _q.setFromAxisAngle(_axis.copy(d.w).divideScalar(wl), wl * dt); b.quaternion.premultiply(_q); }
      const floor = groundAt(b.position.x, b.position.z) + 0.4;
      if (b.position.y < floor) { // down on the street: a dull bounce, then it skids to a stop
        b.position.y = floor;
        if (d.v.y < -3) { d.v.y *= -0.25; d.v.x *= 0.75; d.v.z *= 0.75; d.w.multiplyScalar(0.6); }
        else { d.v.y = 0; const f = Math.exp(-4 * dt); d.v.x *= f; d.v.z *= f; d.w.multiplyScalar(Math.exp(-5 * dt)); }
      }
      const k = Math.min(1, (LIFE - d.life) / SHRINK);
      b.scale.setScalar(Math.max(0.001, k));
      this.debris[live++] = d;
    }
    this.debris.length = live;
    // put smashed poles back (out of sight, out of mind)
    if ((this.restoreClock = (this.restoreClock ?? 0) - dt) <= 0) {
      this.restoreClock = 1;
      for (const p of this.list) {
        if (!p.smashed || this.time - p.t < RESTORE_AFTER) continue;
        if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < RESTORE_DIST) continue;
        this.restore(p);
      }
    }
  }

  restore(p) {
    p.smashed = false;
    if (p.col) p.col.off = false;
    for (const r of p.runs) {
      if (!r.saved) continue;
      const pos = r.mesh.geometry.getAttribute('position');
      pos.array.set(r.saved, r.start * 3);
      pos.addUpdateRange(r.start * 3, r.saved.length);
      pos.needsUpdate = true;
      r.saved = null;
    }
    for (const it of p.inst) {
      if (!it.saved) continue;
      it.mesh.setMatrixAt(it.i, it.saved);
      if (it.mesh.instanceMatrix) it.mesh.instanceMatrix.needsUpdate = true;
      it.saved = null;
    }
  }
}
