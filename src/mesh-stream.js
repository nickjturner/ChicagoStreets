// mesh-stream.js — the static city's meshes, streamed in from the mesh worker (mesh-worker.js) nearest first.
//
// Merging the city (draping it onto the ground, cutting it into map squares, packing each mesh) is a couple of
// seconds of work on a phone. So it's done off the main thread, a ring of map squares at a time round the player's
// start: the splash waits only for ring 0 (what's in sight, short of the fog), and the farther rings come in a few
// squares a frame once you're playing (step). Until its square is in, a far block stands as a plain stand-in mass
// (city.js buildStandIns), so an open view never shows a hole; the square's meshes and the stand-in's removal land
// in the same frame. A square comes out of its ring's pass exactly as it would from one pass over the lot
// (mesh-work.js), so the finished city is the same as one built in one go.
//
// Everything that wants the meshes as they land (the poles' vertex runs, the draw-distance culling) hooks onMesh.
// Every shader class gets a one-point stand-in mesh from the start (warm), so a class first seen far off doesn't
// compile its shader mid-drive; those go once the last square is in.
import * as THREE from 'three';
import { runPass, ringOf, CHUNK } from './mesh-work.js';
import { dropWhenUploaded } from './free-array.js';
import { fogSilhouetteMaterial } from './materials.js';

/** m: the rings of map squares round the start, by how close each square comes: ring 0 holds the splash (~20% of
 *  the city from the Chicago Theatre), the next ~1 km (~30% more), then the rest. */
export const RADII = [450, 1000, Infinity];
// vertices a frame takes in from the worker (whole squares, at least one a frame)
const BUDGET = { desktop: 1_200_000, mobile: 500_000 };

/** A static-city mesh from its worked arrays (mesh-work.js runPass) and its shader class (builder.js classOf). */
export function staticMesh(m, classes) {
  const cls = classes.get(m.cls);
  const mesh = new THREE.Mesh(geometryOf(m), cls.material());
  // (anything that glows is never cut for size, as a bright speck still shows: the lamp heads and lit
  // windows down a long road at dusk — nor are the flower beds' blooms, which tint the beds in aggregate)
  mesh.userData.feat = m.feat;
  mesh.userData.part = m.part; // 'low' / 'high' (taller than TALL over the ground) / 'global' (giant triangles)
  mesh.userData.cell = m.cell;
  mesh.userData.key = m.key; // (shader class # square, tall, small)
  mesh.castShadow = cls.cast;
  mesh.receiveShadow = cls.receive;
  mesh.matrixAutoUpdate = false;
  if (cls.pool) mesh.userData.pool = true; // (a smashed pole's light pool just goes; it doesn't fly)
  return mesh;
}

/** A map square's fog silhouette: its tall pieces as one fog-coloured outline (draw-distance.js). */
export function silhouetteMesh(s) {
  const mesh = new THREE.Mesh(geometryOf(s), fogSilhouetteMaterial());
  mesh.name = 'fog-silhouette';
  mesh.userData.silhouette = s.cell;
  mesh.castShadow = false; // (unlit flat outline; draw-distance.js has a far square's cast in its buildings' stead)
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** (The arrays go once they're uploaded, but for the meshes with poles in them, whose vertices are moved: poles.js. So
 *  a lost graphics context can't be refilled: main.js starts the page afresh.) */
function geometryOf({ attrs, index, box, sphere }) {
  const geo = new THREE.BufferGeometry(), keep = attrs.some((a) => a.name === 'pid');
  for (const a of attrs) geo.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
  if (index) geo.setIndex(new THREE.BufferAttribute(index, 1));
  if (!keep) for (const a of [...Object.values(geo.attributes), geo.index]) a?.onUpload(dropWhenUploaded);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(box[0], box[1], box[2]), new THREE.Vector3(box[3], box[4], box[5]));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
  return geo;
}

let spawned = null; // the worker, started early: { worker, failed }
/**
 * Start the mesh worker loading while the city is still being laid out (buildCity, before its long build), so by
 * the time the buckets are ready it's known to be up — or known to have failed, and the merging stays here.
 */
export function spawnMeshWorker() {
  if (spawned || typeof Worker === 'undefined') return;
  try {
    const worker = new Worker(new URL('./mesh-worker.js', import.meta.url), { type: 'module' });
    spawned = { worker, failed: false };
    worker.onerror = (e) => {
      spawned.failed = true;
      console.warn('mesh worker unavailable, merging on the main thread:', e.message ?? e);
    };
  } catch (err) {
    console.warn('mesh worker unavailable, merging on the main thread:', err);
  }
}

/** An array that owns its whole buffer (so the buffer can be handed to the worker without taking a neighbour's). */
const own = (a) => (a.byteOffset === 0 && a.byteLength === a.buffer.byteLength ? a : a.slice());

export class MeshStream {
  /**
   * @param {Map} classes  the build's shader classes by key (builder.js classOf)
   * @param {{x:number, z:number}} focus  where the player starts: the rings are round it
   * @param {object[]} jobs  @param {{grid:object, waterY:number}} env  the work (mesh-work.js runPass)
   */
  constructor(classes, focus, jobs, env, radii = RADII) {
    this.jobs = jobs;
    this.env = env;
    this.group = new THREE.Group();
    this.group.name = 'static-city';
    this.classes = classes;
    this.focus = focus;
    this.radii = radii;
    this.listeners = [];
    this.queue = []; // squares that have come in from the worker, nearest first: { cell, meshes, silhouettes, verts }
    this.standIns = new Map(); // map square → its stand-in masses, until the square itself is in
    this.warmers = [];
    this.stats = { meshes: 0, triangles: 0, silhouettes: 0, rings: [], nearMs: 0, doneMs: 0 };
    this.received = false;
    this.finished = false;
    this.near = new Promise((resolve) => (this._near = resolve)); // ring 0 is in: the splash can go
    this.done = new Promise((resolve) => (this._done = resolve)); // every square is in
  }

  /** Which ring map square `cell` is in (0: in before the splash). */
  ringOf(cell) {
    return ringOf(cell, this.focus, this.radii);
  }

  /** Call fn(mesh) for each mesh (and fog silhouette) as it joins the group. */
  onMesh(fn) {
    this.listeners.push(fn);
  }

  /** Stand `mesh` in for map square `cell` until the square's own meshes are in. */
  addStandIn(cell, mesh) {
    this.standIns.set(cell, mesh);
    this.group.add(mesh);
  }

  /** Hand the jobs to the worker; without one (or if it can't start) do the work here, all at once (ring 0 lands
   *  straight away, so hook onMesh first). */
  start() {
    const { jobs, env } = this;
    this.jobs = this.env = null;
    this.t0 = performance.now();
    this._warm(jobs);
    spawnMeshWorker();
    const worker = spawned && !spawned.failed ? spawned.worker : null;
    spawned = null;
    if (!worker) {
      for (let ring = 0; ring < this.radii.length; ring++) this._receive({ ring, ...runPass(jobs, env, { ring, focus: this.focus, radii: this.radii }) });
      this._receive({ done: true });
      return;
    }
    this.worker = worker;
    worker.onmessage = ({ data }) => { if (!data?.ready) this._receive(data); }; // (its 'loaded' note may come after)
    worker.onerror = (e) => this._fail(e.message ?? e);
    for (const j of jobs) for (const a of j.attrs) a.array = own(a.array);
    const transfer = [...new Set(jobs.flatMap((j) => j.attrs.map((a) => a.array.buffer)))];
    worker.postMessage({ env, jobs, focus: { x: this.focus.x, z: this.focus.z }, radii: this.radii, chunk: CHUNK }, transfer);
  }

  /** Per frame: take in the next squares from the worker, nearest first, up to the frame's vertex budget. */
  step(mobile = false) {
    if (this.finished) return;
    let budget = mobile ? BUDGET.mobile : BUDGET.desktop;
    while (this.queue.length && budget > 0) {
      const sq = this.queue.shift();
      this._apply(sq);
      budget -= sq.verts;
    }
    this._settle();
  }

  /** The worker broke off: what's in stays, the stand-ins stand for the rest, and the game goes on (the splash
   *  mustn't wait for squares that won't come). */
  _fail(why) {
    console.error('mesh worker failed:', why);
    this.failed = true;
    this.worker?.terminate();
    this.worker = null;
    this.received = true;
    this._near();
    this._settle();
  }

  _receive(data) {
    if (data.error) return this._fail(data.error);
    if (data.done) {
      this.received = true;
      this.worker?.terminate();
      this.worker = null;
      return this._settle();
    }
    this.stats.rings.push({ ring: data.ring, ms: Math.round(data.ms ?? 0), triangles: data.triangles, meshes: data.meshes.length });
    this.stats.triangles += data.triangles;
    const squares = new Map(); // (in the order the meshes came: nearest square first)
    const sq = (cell) => squares.get(cell) ?? squares.set(cell, { cell, meshes: [], silhouettes: [], verts: 0 }).get(cell);
    for (const m of data.meshes) {
      const s = sq(m.cell);
      s.meshes.push(m);
      s.verts += m.attrs[0].array.length / 3;
    }
    for (const s of data.silhouettes) sq(s.cell).silhouettes.push(s);
    if (data.ring === 0) {
      for (const s of squares.values()) this._apply(s);
      this.stats.nearMs = Math.round(performance.now() - this.t0);
      this._near();
    } else this.queue.push(...squares.values());
  }

  _apply(sq) {
    for (const m of sq.meshes) this._add(staticMesh(m, this.classes));
    for (const s of sq.silhouettes) this._add(silhouetteMesh(s));
    const stand = this.standIns.get(sq.cell);
    if (stand) this._drop(stand, sq.cell);
  }

  _add(o) {
    this.group.add(o);
    if (o.userData.silhouette != null) this.stats.silhouettes++;
    else this.stats.meshes++;
    for (const fn of this.listeners) fn(o);
  }

  _drop(stand, cell) {
    this.group.remove(stand);
    stand.geometry.dispose();
    this.standIns.delete(cell);
  }

  /** Once every square is in: the shader warmers and any stand-in left over go. */
  _settle() {
    if (this.finished || !this.received || this.queue.length) return;
    this.finished = true;
    if (!this.failed) for (const [cell, stand] of this.standIns) this._drop(stand, cell);
    for (const w of this.warmers) { this.group.remove(w); w.geometry.dispose(); }
    this.warmers.length = 0;
    this.stats.doneMs = Math.round(performance.now() - this.t0);
    this._done(this.stats);
  }

  /** A one-point mesh per shader class, laid out as that class's meshes will be (the colours' four bytes decide the
   *  shader), drawn from the first frame so every class's shader is built behind the splash. */
  _warm(jobs) {
    const seen = new Set();
    for (const j of jobs) {
      if (seen.has(j.cls.key)) continue;
      seen.add(j.cls.key);
      const cls = this.classes.get(j.cls.key), geo = new THREE.BufferGeometry();
      const p = new Float32Array(9);
      for (let i = 0; i < 3; i++) { p[i * 3] = this.focus.x; p[i * 3 + 2] = this.focus.z; }
      geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9).fill(0), 3));
      if (j.cls.vc) geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
      if (j.cls.glows) geo.setAttribute('glow', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
      const mesh = new THREE.Mesh(geo, cls.material());
      mesh.castShadow = cls.cast;
      mesh.receiveShadow = cls.receive;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'shader-warmer';
      this.warmers.push(mesh);
      this.group.add(mesh);
    }
    // (and the fog silhouettes' — silhouetteMesh: position only, never in the shadows — which only come once a far
    // square is fogged, after the splash)
    const p = new Float32Array(9), geo = new THREE.BufferGeometry();
    for (let i = 0; i < 3; i++) { p[i * 3] = this.focus.x; p[i * 3 + 2] = this.focus.z; }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const sil = new THREE.Mesh(geo, fogSilhouetteMaterial());
    sil.castShadow = sil.receiveShadow = false;
    sil.frustumCulled = false;
    sil.matrixAutoUpdate = false;
    sil.name = 'shader-warmer';
    this.warmers.push(sil);
    this.group.add(sil);
  }
}
