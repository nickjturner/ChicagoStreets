// alley-dumpsters.js — steel dumpsters down the alleys: the same bin the sanitation stop leaves on the sidewalk
// (dumpster.js), standing back to a building wall in about half the alleys (where: alley-dumpster-spots.js, picked
// offline by scripts/find-alley-dumpster-spots.js). Asleep, a bin is only an instance (props.js PropSet: drawn near
// and far round the camera, dropped under a pixel) with no physics at all. The ones the player comes near wake as a
// live DumpsterStop — a loose body in the traffic: hit it and it slides or goes over, its lids fly open and its
// trash bursts out across the alley (a Bump and a clang, never a crash). Untouched, it goes back to sleep once the
// player has moved on (it looks just the same). Knocked about, it stays where it ended up, trash and all, until the
// player is well away and none of it is in shot; then it's back against its wall, lids shut, the trash gone.
import * as THREE from 'three';
import { DumpsterStop, TrashPile, dormantDumpsterGeometry } from './dumpster.js';
import { vehicleMaterial } from './materials.js';
import { PropSet } from './props.js';
import { groundAt } from './terrain.js';
import { ALLEY_BINS } from './alley-dumpster-spots.js';

const WAKE = 34; // m: the player this near (plus WAKE_LEAD s of their speed) wakes a bin
const WAKE_LEAD = 0.5;
const SLEEP = 50; // m: an untouched bin this far away goes back to sleep
const HOME = 150; // m: a knocked one goes back to its wall once the player is this far from it and none of it is in shot
const LIVE = 8; // untouched bins awake at once, at most (the nearest)
const LID_MAX = 1.68; // rad: the lids fly back to just past upright, short of the wall behind the bin
const CHECK = 0.25; // s between looks for bins to wake or put back

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _Y = new THREE.Vector3(0, 1, 0), HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export class AlleyDumpsters {
  /**
   * The bins at their spots, standing on the asphalt or the sidewalk strip there; a spot something the city has
   * since put there would collide with (an 'L' column, a post, a street prop) is left empty.
   */
  constructor(ctx, props = null, spots = ALLEY_BINS) {
    this.world = { world: ctx.world, surface: ctx.surface }; // (what the trash bounces off and lies on)
    this.bins = [];
    for (const s of spots) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      if ([0.45, -0.45].some((o) => ctx.world.hits(s.x + fx * o, s.z + fz * o, 0.45))) continue;
      if (props?.occupied?.(s.x, s.z, 1.5)) continue;
      const y = groundAt(s.x, s.z) + (ctx.surface.heightAt(s.x, s.z) ?? 0);
      this.bins.push({ x: s.x, z: s.z, yaw: s.yaw, street: s.street, y, i: this.bins.length, live: null });
    }
    this.group = new THREE.Group();
    this.group.name = 'alley-dumpsters';
    this.set = null;
    if (this.bins.length) {
      this.set = new PropSet(dormantDumpsterGeometry(), vehicleMaterial(), this.bins, 'alley-dumpsters');
      for (const b of this.bins) this.set.setMatrixAt(b.i, this.pose(b));
      this.group.add(this.set.near, this.set.far);
    }
    this.awake = [];
    this.piles = []; // trash piles put by, for the next bin to wake
    this.clock = 0;
    this.traffic = null;
    this.scene = null;
    this.sight = null;
  }

  /** A sleeping bin's instance matrix: at its spot, turned along its wall, its front to the alley. */
  pose(b) {
    _q.setFromAxisAngle(_Y, b.yaw + (b.street > 0 ? 0 : Math.PI)); // (the instanced bin fronts its root's +x)
    return _m.compose(_p.set(b.x, b.y, b.z), _q, _one);
  }

  /** Hook up to the scene, the traffic (after traffic.init) and the camera's sight lines. */
  attach(scene, traffic, sight) {
    Object.assign(this, { scene, traffic, sight });
  }

  /** Only the instances near enough to make out are drawn (main.js, every frame). */
  cull(camera, minAngle) {
    if (!this.set) return;
    const e = camera.matrixWorld.elements;
    this.set.cull(e[12], e[14], minAngle);
  }

  /** Every frame: the awake bins (their lids, tipping, trash), then a few times a second who wakes and who sleeps. */
  step(dt, player) {
    if (!this.traffic || !this.set) return;
    for (const b of this.awake) b.live.update(dt, player);
    if ((this.clock -= dt) > 0) return;
    this.clock = CHECK;
    const px = player.pos.x, pz = player.pos.z;
    for (let i = this.awake.length - 1; i >= 0; i--) {
      const b = this.awake[i], L = b.live, d = Math.hypot(b.x - px, b.z - pz);
      if (!this.touched(b)) { if (d > SLEEP) this.sleep(b, i); continue; }
      // knocked about: back to its wall only well away and out of shot (its home, where it lies, its trash)
      if (d > HOME && Math.hypot(L.car.pos.x - px, L.car.pos.z - pz) > HOME && !this.inShot(b)) this.sleep(b, i);
    }
    if (Math.abs(player.elev ?? 0) > 2) return; // (up on a deck: no alley below to reach)
    const reach = WAKE + Math.abs(player.speed ?? 0) * WAKE_LEAD;
    let room = LIVE - this.awake.filter((b) => !this.touched(b)).length;
    if (room <= 0) return;
    const near = [];
    for (const b of this.bins) {
      if (b.live) continue;
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d < reach) near.push([d, b]);
    }
    near.sort((a, c) => a[0] - c[0]);
    for (const [, b] of near) { if (room-- <= 0) break; this.wake(b); }
  }

  /** Has it been knocked (it's off its spot, or its trash is out)? */
  touched(b) {
    return !!(b.live.car.knock || b.live.spilled);
  }

  /** Any of it in shot: its spot, where it lies now, its bags? */
  inShot(b) {
    if (!this.sight) return false;
    const L = b.live;
    if (this.sight.sees(b.x, b.z, { h: 2, r: 2 }) || this.sight.sees(L.car.pos.x, L.car.pos.z, { h: 2, r: 2 })) return true;
    for (const p of L.pile.items) if (p.bag && this.sight.sees(p.x, p.z, { h: 1, r: 1 })) return true;
    return false;
  }

  /** The instance gives way to a live DumpsterStop, in the traffic as a loose body. */
  wake(b) {
    const pile = this.piles.pop() ?? new TrashPile(this.scene, this.world);
    b.live = new DumpsterStop({ scene: this.scene, traffic: this.traffic, pile },
      { x: b.x, z: b.z, yaw: b.yaw, street: b.street, y: b.y, bags: false, lidMax: LID_MAX, id: `alley-dumpster-${b.i}` });
    this.set.setMatrixAt(b.i, HIDDEN);
    this.awake.push(b);
  }

  /** Back to an instance at its spot (lids shut, trash cleared); its trash pile is put by for the next one. */
  sleep(b, i) {
    const pile = b.live.pile;
    b.live.dispose();
    this.piles.push(pile);
    b.live = null;
    this.set.setMatrixAt(b.i, this.pose(b));
    this.awake.splice(i, 1);
  }

  /** The player's car against the awake bins (main.js, after the car has moved): new hits worth a Bump. */
  contact(player) {
    let hits = 0;
    for (const b of this.awake) hits += b.live.contact(player);
    return hits;
  }

  /**
   * Is a knocked bin (wherever the knock left it) within `r` m of (x, z)? A moving-truck stop keeps clear. (The
   * spots keep clear of every bin at home already: scripts/find-moving-truck-spots.js.)
   */
  near(x, z, r) {
    for (const b of this.awake) if (this.touched(b) && Math.hypot(b.live.car.pos.x - x, b.live.car.pos.z - z) < r + 1.2) return true;
    return false;
  }
}
