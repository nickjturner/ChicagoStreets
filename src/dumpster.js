// dumpster.js — the steel commercial dumpster and the trash in it. Fire Dispatch sets one alight at the curb
// (dumpsterModel: lid flung open, front scorched); the sanitation stop (ambient.js) stands one on the sidewalk
// beside the garbage truck's hopper, lids shut, a bag or two left out beside it (DumpsterStop). That one can be
// hit. It is a loose body in the traffic (`parked`, `prop`): traffic.js slides it on its casters, off walls and
// into cars, and the traffic brakes for it wherever it ends up — but the player meets it like street furniture
// (contact: a Bump and a clang, never a crash), and a hard enough hit tips it over on its side. The first real
// knock flings its lids open and the trash bursts out (TrashPile): black, green and white bags and loose litter
// tumbling across the sidewalk and into the street, where any car's bumper sends them skidding on again.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { vehicleMaterial, toon } from './materials.js';
import { groundAt } from './terrain.js';
import { SLAB_H } from './mapData.js';

const GREEN = '#2f5d3a', DARK = '#1d2622', LID = '#25282e';
export const BIN = { L: 1.96, D: 1.2, H: 1.31 }; // the body: length (along the curb), depth across it, height to the rim
const MASS = 0.12; // against the traffic (sedans 1, the player's car 0.4): a hit costs about a third of the closing speed
const BOUNCE = 0.35; // a dull, unbouncy steel thump
const HOLD = 1.6; // m/s: creeping into it, it holds like a wall
const SPILL = 2.2; // m/s of shove that bursts its lids (and, through traffic.impulse, knocks it loose)
const TIP = 8; // m/s of shove that sends it over on its side
const MAX_KICK = 13; // m/s: the fastest it leaves a hit (a fire engine at full tilt doesn't fire it down the block)
const LID_MAX = 2.3; // rad: flung back over the top and down against the back of the bin
const BAG_COLS = ['#22242a', '#22242a', '#2a2c33', '#22242a', '#2f4a36', '#22242a', '#e4e2da', '#2f4a36', '#2a2c33'];
const LITTER_COLS = ['#f2efe6', '#f2efe6', '#b48a5a', '#b48a5a', '#9aa1ad', '#d84a3a', '#3a6fd0', '#e8d9a8'];
const N_BAGS = BAG_COLS.length, N_LITTER = 18;

/** The body of a steel commercial dumpster (base at y 0, long side along x): bin, rim, fork sleeves, casters. */
function binBody(pb) {
  pb.box(0, 0.72, 0, 1.9, 1.04, 1.15, GREEN); // the bin
  pb.box(0, 1.27, 0, 1.96, 0.08, 1.2, DARK); // rim
  for (const sx of [-1, 1]) {
    pb.box(sx * 1.0, 0.92, 0, 0.12, 0.2, 0.9, DARK); // fork sleeves
    for (const sz of [-1, 1]) pb.box(sx * 0.78, 0.1, sz * 0.42, 0.16, 0.2, 0.16, DARK); // casters
  }
}

/** Fire Dispatch's burning dumpster (base at y 0, long side along x): lid thrown open at the back, front scorched. */
export function dumpsterModel() {
  const pb = new PartBuilder();
  binBody(pb);
  pb.box(0, 1.7, -0.64, 1.9, 0.82, 0.06, LID); // the lid, flung up against the back
  pb.box(0, 0.72, 0.58, 1.2, 0.5, 0.02, '#1c3a25'); // scorched front panel
  return new THREE.Mesh(pb.build().geometry, vehicleMaterial());
}

/** The sanitation stop's dumpster body: the same bin, clean, with the hauler's white decal on the front. */
function cleanBody() {
  const pb = new PartBuilder();
  binBody(pb);
  pb.box(0, 0.86, 0.585, 0.78, 0.3, 0.02, '#eeeee8'); // hauler's decal
  pb.box(0, 0.86, 0.598, 0.6, 0.07, 0.01, '#2f5d3a');
  return pb.build().geometry;
}

/** Its two black plastic lids, shut, hinged along the back of the rim (local z 0 = the hinge), a lip at the front. */
function lidParts(pb, oy = 0, oz = 0) {
  const D = BIN.D + 0.04, drop = 0.06; // (each lid slopes a touch down to the front)
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? 0.02 : -0.98, x1 = sx > 0 ? 0.98 : -0.02, c = [];
    for (let i = 0; i < 8; i++) c.push([i & 1 ? x1 : x0, oy + (i & 2 ? 0.07 : 0) - (i & 4 ? drop : 0), oz + (i & 4 ? D : 0)]);
    pb.hexa(c, LID);
    pb.box(sx * 0.5, oy - drop, oz + D - 0.02, 0.5, 0.1, 0.06, '#1b1d22'); // the lip you lift it by
  }
}
function lidGeometry() {
  const pb = new PartBuilder();
  lidParts(pb);
  return pb.build().geometry;
}

/**
 * A DumpsterStop's bin standing still, lids shut, as one mesh (an alley's sleeping dumpster: alley-dumpsters.js
 * instances it). Built in the frame of a stop's root with `street` +1: long side along z, its front to +x.
 */
export function dormantDumpsterGeometry() {
  const pb = new PartBuilder();
  binBody(pb);
  pb.box(0, 0.86, 0.585, 0.78, 0.3, 0.02, '#eeeee8'); // hauler's decal (as cleanBody)
  pb.box(0, 0.86, 0.598, 0.6, 0.07, 0.01, '#2f5d3a');
  lidParts(pb, BIN.H, -BIN.D / 2);
  return pb.build().geometry.rotateY(Math.PI / 2);
}

/**
 * The spilled trash: bags and loose litter, each a pooled piece that flies, bounces, tumbles and settles, and is
 * kicked on again by any car that runs into it. Two instanced meshes (bags, litter) drawn only while some are
 * out, shared by every sanitation stop (only one is ever out at a time).
 */
export class TrashPile {
  constructor(scene, { world, surface }) {
    this.world = world;
    this.surface = surface;
    // a bag: a squashed faceted blob with the tied neck on top; litter: flat bits (scaled per piece)
    const blob = new THREE.IcosahedronGeometry(0.3, 0).scale(1, 0.8, 0.92).toNonIndexed();
    const knot = new THREE.ConeGeometry(0.08, 0.18, 4).translate(0, 0.29, 0).toNonIndexed();
    for (const g of [blob, knot]) { g.deleteAttribute('uv'); g.deleteAttribute('normal'); }
    const bagGeo = mergeFlat([blob, knot]);
    const bitGeo = new THREE.BoxGeometry(1, 1, 1);
    const inst = (geo, n, name, shadow) => {
      const m = new THREE.InstancedMesh(geo, toon('#ffffff'), n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.count = 0;
      m.visible = false;
      m.name = name;
      for (let i = 0; i < n; i++) m.setColorAt(i, _c.set('#ffffff'));
      scene.add(m);
      return m;
    };
    this.bags = inst(bagGeo, N_BAGS, 'trash-bags', true);
    this.litter = inst(bitGeo, N_LITTER, 'trash-litter', false);
    this.items = [];
    this.movers = []; // (reused) the cars that can kick a piece this frame
  }

  /** Every piece gone (the stop has packed up). */
  clear() {
    this.items.length = 0;
    this.bags.count = this.litter.count = 0;
    this.bags.visible = this.litter.visible = false;
  }

  /** A bag (or, `bag` false, a bit of litter) at (x, y, z) moving at (vx, vy, vz); `rest`: lying still already. */
  add(bag, x, y, z, vx, vy, vz, rest = false) {
    const mesh = bag ? this.bags : this.litter, i = this.items.filter((p) => p.bag === bag).length;
    if (i >= (bag ? N_BAGS : N_LITTER)) return null;
    const s = bag ? 0.75 + Math.random() * 0.3 : 1;
    const kind = (Math.random() * 3) | 0; // litter: a sheet of paper, a flattened carton or a can
    const size = bag ? [s, s, s] : kind === 0 ? [0.3, 0.015, 0.22] : kind === 1 ? [0.46, 0.05, 0.34] : [0.08, 0.13, 0.08];
    const p = {
      bag, mesh, i, x, y, z, vx, vy, vz, size,
      h: bag ? 0.24 * s : size[1] / 2, r: bag ? 0.27 * s : 0.16, // floor offset, radius
      yaw: Math.random() * 6.283, pitch: rest ? 0 : Math.random() * 6.283, roll: rest ? (Math.random() - 0.5) * 0.4 : Math.random() * 6.283,
      wy: 0, wp: 0, wr: 0, settled: rest, t: 0, kickT: rest ? 0 : 0.4, // (a burst of trash flies clear of the car that set it off first)
    };
    if (!rest) this.spin(p, 4 + Math.random() * 4);
    mesh.setColorAt(i, _c.set(bag ? BAG_COLS[i % BAG_COLS.length] : LITTER_COLS[(Math.random() * LITTER_COLS.length) | 0]));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.count = Math.max(mesh.count, i + 1);
    mesh.visible = true;
    this.items.push(p);
    this.draw(p);
    return p;
  }

  spin(p, w) {
    p.wy = (Math.random() - 0.5) * w;
    p.wp = (Math.random() - 0.5) * w * (p.bag ? 1 : 1.6);
    p.wr = (Math.random() - 0.5) * w * (p.bag ? 1 : 1.6);
  }

  /** Where a piece rests at (x, z): on the sidewalk slab or the road. */
  floor(p) {
    return groundAt(p.x, p.z) + (this.surface?.heightAt?.(p.x, p.z) ?? 0) + p.h;
  }

  /**
   * Per frame: kicks from the cars running into a piece (`movers`: { x, z, r, vx, vz } — the player's car's
   * circles and the traffic's), then gravity, bounces, walls and the standing truck (`solids`: circles), and the
   * pieces settling.
   */
  update(dt, movers, solids) {
    if (!this.items.length) return;
    for (const p of this.items) {
      p.kickT = Math.max(0, p.kickT - dt);
      if (!p.kickT) for (const m of movers) {
        const dx = p.x - m.x, dz = p.z - m.z, rr = m.r + p.r;
        if (dx * dx + dz * dz > rr * rr || Math.abs(p.y - m.y) > 2) continue;
        const sp = Math.hypot(m.vx, m.vz);
        if (sp < 0.8) continue;
        const d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d, k = p.bag ? 0.55 : 0.7; // (a bag soaks up the hit; litter flicks off)
        p.x = m.x + nx * rr;
        p.z = m.z + nz * rr;
        p.vx = m.vx * k * (0.85 + Math.random() * 0.3) + nx * 1.5 + (Math.random() - 0.5) * 1.5;
        p.vz = m.vz * k * (0.85 + Math.random() * 0.3) + nz * 1.5 + (Math.random() - 0.5) * 1.5;
        p.vy = (p.bag ? 1.2 : 1.6) + sp * (p.bag ? 0.08 : 0.12) + Math.random();
        this.spin(p, 3 + sp * 0.5);
        p.settled = false;
        p.t = 0;
        p.kickT = 0.25;
        break;
      }
      if (p.settled) continue;
      p.t += dt;
      const air = Math.exp(-(p.bag ? 0.2 : 1.4) * dt); // paper flutters and drifts down; a bag drops
      p.vx *= air;
      p.vz *= air;
      p.vy -= (p.bag ? 18 : 11) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.yaw += p.wy * dt;
      p.pitch += p.wp * dt;
      p.roll += p.wr * dt;
      const floor = this.floor(p);
      if (p.y < floor) {
        p.y = floor;
        if (p.vy < -1.5) { // a bounce: a bag slumps, litter hardly at all
          p.vy *= p.bag ? -0.22 : -0.1;
          const f = p.bag ? 0.6 : 0.5;
          p.vx *= f; p.vz *= f; p.wy *= f; p.wp *= f; p.wr *= f;
        } else { // sliding to a stop; litter lies down flat
          p.vy = 0;
          const f = Math.exp(-(p.bag ? 5 : 8) * dt), g = Math.exp(-7 * dt);
          p.vx *= f; p.vz *= f; p.wy *= g; p.wp *= g; p.wr *= g;
          if (!p.bag) { const q = Math.exp(-14 * dt); p.pitch = flat(p.pitch, q); p.roll = flat(p.roll, q); }
        }
      }
      // walls and buildings, and the standing truck
      const res = this.world.resolveCircle(p.x, p.z, p.r, _res, TALL);
      if (res.hit) bounceOff(p, res.x, res.z, res.nx, res.nz);
      for (const c of solids) {
        const dx = p.x - c.x, dz = p.z - c.z, rr = c.r + p.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || p.y > c.top) continue;
        const d = Math.sqrt(d2) || 1, nx = dx / d, nz = dz / d;
        bounceOff(p, c.x + nx * rr, c.z + nz * rr, nx, nz);
      }
      if (p.t > 0.5 && p.y <= floor + 0.01 && p.vx * p.vx + p.vz * p.vz < 0.03 && Math.abs(p.wp) + Math.abs(p.wr) < 0.3) {
        p.settled = true;
        p.vx = p.vy = p.vz = 0;
        if (!p.bag) { p.pitch = flat(p.pitch, 0); p.roll = flat(p.roll, 0); }
      }
      this.draw(p);
    }
    this.bags.instanceMatrix.needsUpdate = true;
    this.litter.instanceMatrix.needsUpdate = true;
  }

  draw(p) {
    _e.set(p.pitch, p.yaw, p.roll, 'YXZ');
    _m.compose(_p.set(p.x, p.y, p.z), _q.setFromEuler(_e), _s.set(p.size[0], p.size[1], p.size[2]));
    p.mesh.setMatrixAt(p.i, _m);
    p.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * One sanitation stop's dumpster: built on the sidewalk at (x, z), its long side along the curb (`yaw`: the
 * truck's heading), its front to the street (`street`: +1 the street is on its left, −1 on its right), and put
 * into the traffic as a loose body. `truck` is the standing garbage truck (the trash bounces off it). An alley's
 * (alley-dumpsters.js) gives its own base height `y` (the asphalt, or a sidewalk strip), no bags left out beside
 * it (`bags` false), and `lidMax`: how far its lids may fly back before they meet the wall behind it.
 */
export class DumpsterStop {
  constructor({ scene, traffic, pile }, { x, z, yaw, street, truck = null, y = null, bags = true, lidMax = LID_MAX, id = 'ambient-dumpster' }) {
    Object.assign(this, { scene, traffic, pile, truck, lidMax });
    this.clock = 0;
    // root (placed and turned by traffic.js once it's loose) → pivot (the edge it tips over) → inner (the bin
    // itself, long side along the root's z, its front to the street) → the lids, hinged at the back of the rim
    const root = new THREE.Group();
    root.name = 'dumpster';
    root.position.set(x, y ?? groundAt(x, z) + SLAB_H, z);
    root.rotation.order = 'YXZ';
    root.rotation.y = yaw;
    this.pivot = new THREE.Group();
    this.inner = new THREE.Group();
    this.inner.rotation.y = street * Math.PI / 2;
    const bodyGeo = cleanBody(), lidGeo = lidGeometry();
    const body = new THREE.Mesh(bodyGeo, vehicleMaterial());
    body.castShadow = true;
    this.lid = new THREE.Mesh(lidGeo, vehicleMaterial());
    this.lid.castShadow = true;
    this.lid.position.set(0, BIN.H, -BIN.D / 2);
    this.inner.add(body, this.lid);
    this.pivot.add(this.inner);
    root.add(this.pivot);
    scene.add(root);
    this.root = root;
    this.geos = [bodyGeo, lidGeo];
    this.lidA = 0; // how far open the lids are (rad): 0 shut … ~2.3 flung back against the bin
    this.lidW = 0;
    this.tip = null; // going over: { s (which way, along the root's x), a (angle), w }
    this.spilled = false;
    this.hitMag = 0;
    // its place in the traffic: a light loose body on two circles along the curb (traffic.js slides it, the
    // traffic brakes for it), handled by contact() for the player's car (`prop`: car.js leaves it alone)
    const fx = Math.sin(yaw), fz = Math.cos(yaw), offsets = [0.45, -0.45];
    this.car = {
      id, kind: 'dumpster', parked: true, prop: true, mass: MASS, half: BIN.L / 2, offsets,
      model: { root, brake: { visible: false }, length: BIN.L, width: BIN.D }, elev: 0, caught: false, path: null, speed: 0, yaw,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x, z, dx: fx, dz: fz }, circles: offsets.map((o) => ({ x: x + fx * o, z: z + fz * o, r: 0.62 })),
      onHit: (mag) => { this.hitMag = Math.max(this.hitMag, mag); }, // (traffic.impulse: a knock from anything)
    };
    traffic.cars.push(this.car);
    // a bag or two that didn't fit, left out on the walk beside it
    const rx = Math.cos(yaw), rz = -Math.sin(yaw); // the root's own x: across the walk
    for (const end of bags ? [-1, 1] : []) {
      if (end > 0 && Math.random() < 0.5) continue;
      const a = end * (BIN.L / 2 + 0.32), o = (Math.random() - 0.5) * 0.4;
      const bx = x + fx * a + rx * o, bz = z + fz * a + rz * o;
      const p = pile.add(true, bx, 0, bz, 0, 0, 0, true);
      if (p) { p.y = pile.floor(p); pile.draw(p); }
    }
    this.marks = [this.car.pos]; // what the camera might see of it (ambient eventSeen): the bin, then the bags
  }

  /** Where the bags are, for the event's in-shot check (the bin first). */
  get seenMarks() {
    this.marks.length = 1;
    for (const p of this.pile.items) if (p.bag) this.marks.push(p);
    return this.marks;
  }

  /**
   * The player's car against the bin (after the car has moved, like the street props): creeping into it, it
   * holds; anything more shoves it (a momentum exchange: light bin, dull bounce) and knocks it loose into
   * traffic.js's slide. Returns 1 for a hit worth a Bump (and a clang), else 0.
   */
  contact(player) {
    const car = this.car, k0 = car.knock, px = player.pos.x, pz = player.pos.z;
    if (player.elev > 1.5 || (car.pos.x - px) ** 2 + (car.pos.z - pz) ** 2 > 100) return 0;
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading), MP = player.phys?.mass ?? 0.4;
    let hits = 0;
    for (const c of player.circles) {
      const cx = px + fx * c.off, cz = pz + fz * c.off;
      for (const q of car.circles) {
        const dx = q.x - cx, dz = q.z - cz, rs = c.r + q.r, d2 = dx * dx + dz * dz;
        if (d2 >= rs * rs) continue;
        const d = Math.sqrt(d2) || 1e-4, nx = dx / d, nz = dz / d, depth = rs - d;
        const k = car.knock, vbx = k ? k.vx : 0, vbz = k ? k.vz : 0;
        const share = k ? MP / (MP + MASS) : 0, mx = nx * depth * share, mz = nz * depth * share;
        if (share && !this.pinned(q.x + mx, q.z + mz, q.r)) { // a loose bin takes most of the shove out of the overlap …
          k.x += mx; k.z += mz;
          player.pos.x -= nx * depth * (1 - share); player.pos.z -= nz * depth * (1 - share);
        } else { player.pos.x -= nx * depth; player.pos.z -= nz * depth; } // … one standing, or pinned, holds
        const closing = (player.vel.x - vbx) * nx + (player.vel.y - vbz) * nz;
        if (closing <= 0) continue;
        if (!k && closing < HOLD) { player.vel.x -= nx * closing; player.vel.y -= nz * closing; continue; } // it holds
        const J = ((1 + BOUNCE) * closing) / (1 / MP + 1 / MASS);
        player.vel.x -= (J / MP) * nx;
        player.vel.y -= (J / MP) * nz;
        const kick = Math.min(MAX_KICK, J / MASS) / ((J / MASS) || 1);
        this.traffic.impulse(car, (J / MASS) * nx * kick, (J / MASS) * nz * kick, q.x - nx * q.r, q.z - nz * q.r);
        if (closing > 3 && this.clock - (this.lastHit ?? -9) > 0.8) { this.lastHit = this.clock; hits = 1; }
      }
    }
    if (!k0 && car.knock) hits = 1; // the knock that set it loose always counts
    return hits;
  }

  /** Would the bin's circle at (x, z) run into something it can't shove: a wall, a post, the truck, a car? */
  pinned(x, z, r) {
    if (this.pile.world.hits(x, z, r)) return true;
    for (const o of this.traffic.cars) {
      if (o === this.car || o.prop || (o.pool && !o.path) || (o.pos.x - x) ** 2 + (o.pos.z - z) ** 2 > 100) continue;
      for (const c of o.circles) if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + r) ** 2) return true;
    }
    return false;
  }

  /** Per frame: its lids, its tipping over, the trash flying, and the cars that kick it about. */
  update(dt, player) {
    this.clock += dt;
    const car = this.car, k = car.knock;
    if (this.hitMag > SPILL && !this.spilled) this.spill();
    if (this.hitMag > TIP && !this.tip && k) this.goOver(k);
    this.hitMag = 0;
    // the lids: flung open, over the top and down against the back (gravity shuts them under 90°, opens them past it)
    if (this.lidW || this.lidA) {
      this.lidW -= 14 * Math.cos(this.lidA) * dt;
      this.lidA += this.lidW * dt;
      if (this.lidA > this.lidMax) { this.lidA = this.lidMax; this.lidW = this.lidW > 1 ? -this.lidW * 0.3 : 0; }
      if (this.lidA < 0) { this.lidA = 0; this.lidW = this.lidW < -1 ? -this.lidW * 0.25 : 0; }
      this.lid.rotation.x = -this.lidA;
    }
    // going over: it rocks up onto the edge it's tipping on and drops onto its side
    const T = this.tip;
    if (T && !T.done) {
      T.w += 15 * dt;
      T.a += T.w * dt;
      if (T.a >= Math.PI / 2) {
        T.a = Math.PI / 2;
        if (T.w > 1.5) T.w = -T.w * 0.2; // a little bounce
        else this.settleTip(T);
      }
      this.pivot.rotation.z = -T.s * T.a;
    } else if (T?.s && k) { // down on its side, it scrapes to a stop (on top of the slide's own scrub: traffic.js)
      const sp = Math.hypot(k.vx, k.vz);
      if (sp > 1e-3) { const dec = Math.min(sp, 7 * dt); k.vx -= (k.vx / sp) * dec; k.vz -= (k.vz / sp) * dec; }
      k.w *= Math.exp(-3 * dt);
    }
    // the trash: kicked on by the player's car and the traffic, bouncing off the walls and the truck
    if (!this.pile.items.length) return;
    const movers = this.pile.movers;
    movers.length = 0;
    let n = 0;
    const mover = (x, z, y, r, vx, vz) => {
      const m = movers[n] ?? (movers[n] = {});
      m.x = x; m.z = z; m.y = y; m.r = r; m.vx = vx; m.vz = vz;
      n++;
    };
    const cx = car.pos.x, cz = car.pos.z;
    if (player.elev < 1.5 && (player.pos.x - cx) ** 2 + (player.pos.z - cz) ** 2 < 900) {
      const fx = Math.sin(player.heading), fz = Math.cos(player.heading), y = player.pos.y;
      for (const c of player.circles) mover(player.pos.x + fx * c.off, player.pos.z + fz * c.off, y, c.r, player.vel.x, player.vel.y);
    }
    const v = this._v ?? (this._v = {});
    for (const o of this.traffic.cars) {
      if (o === car || o === this.truck || (o.pool && !o.path) || (o.pos.x - cx) ** 2 + (o.pos.z - cz) ** 2 > 900) continue;
      this.traffic.velocityOf(o, v);
      if (v.x * v.x + v.z * v.z < 0.6) continue;
      const y = o.model.root.position.y;
      for (const c of o.circles) mover(c.x, c.z, y, c.r, v.x, v.z);
    }
    movers.length = n;
    const solids = this._solids ?? (this._solids = []);
    solids.length = 0;
    if (this.truck?.model.root.parent) for (const c of this.truck.circles) solids.push({ x: c.x, z: c.z, r: c.r, top: this.truck.model.root.position.y + 3.4 });
    this.pile.update(dt, movers, solids);
  }

  /** The lids fly open and the trash bursts out over the rim, carried the way the bin was shoved. */
  spill() {
    this.spilled = true;
    this.lidW = 8.5 + Math.random() * 2;
    const k = this.car.knock, r = this.root.position, kvx = k ? k.vx : 0, kvz = k ? k.vz : 0;
    const sp = Math.hypot(kvx, kvz), y = r.y + BIN.H + 0.1;
    for (let i = 0; i < N_BAGS + N_LITTER; i++) {
      const bag = i < 6, a = Math.random() * 6.283, out = (bag ? 1.2 : 1.6) + Math.random() * (bag ? 2.2 : 3.2);
      const carry = (bag ? 0.55 : 0.7) * (0.6 + Math.random() * 0.6);
      this.pile.add(bag, r.x + (Math.random() - 0.5) * 1.2, y + Math.random() * 0.3, r.z + (Math.random() - 0.5) * 1.2,
        kvx * carry + Math.cos(a) * out, (bag ? 2.6 : 3.2) + Math.random() * 2 + sp * 0.12, kvz * carry + Math.sin(a) * out);
    }
  }

  /** Hit hard: it rocks over onto its side the way it was shoved (it digs in, so it slides less far). */
  goOver(k) {
    // which way: across the walk the way it was shoved, if there's room for it to lie there (not into the
    // truck, a wall or a post), else the other way; with no room either side it stays on its wheels
    const cx = Math.cos(k.yaw), cz = -Math.sin(k.yaw), fx = Math.sin(k.yaw), fz = Math.cos(k.yaw); // its own x (across), z (along)
    const across = k.vx * cx + k.vz * cz, first = Math.abs(across) > 0.3 ? Math.sign(across) : Math.random() < 0.5 ? -1 : 1;
    const lie = BIN.D / 2 - 0.02 + BIN.H / 2; // how far its middle moves, lying down
    const room = (s) => [-0.45, 0.45].every((o) => !this.pinned(k.x + cx * s * lie + fx * o, k.z + cz * s * lie + fz * o, 0.6));
    const s = room(first) ? first : room(-first) ? -first : 0;
    if (!s) { this.tip = { done: true }; return; }
    this.tip = { s, a: 0, w: 2.4, done: false };
    this.pivot.position.x = s * (BIN.D / 2 - 0.02); // the bottom edge it goes over on
    this.inner.position.x = -this.pivot.position.x;
    k.vx *= 0.55;
    k.vz *= 0.55;
  }

  /** Down on its side: move the body's centre (and its circles, through the knock) to where it now lies. */
  settleTip(T) {
    T.done = true;
    T.w = 0;
    const k = this.car.knock;
    if (!k) return;
    const d = T.s * (BIN.D / 2 - 0.02 + BIN.H / 2), ox = Math.cos(k.yaw) * d, oz = -Math.sin(k.yaw) * d;
    k.x += ox; k.z += oz;
    this.root.position.x += ox; this.root.position.z += oz;
    this.pivot.position.x -= d;
  }

  /** Packed up: out of the traffic and the scene, the trash cleared away. */
  dispose() {
    const i = this.traffic.cars.indexOf(this.car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    this.root.parent?.remove(this.root);
    for (const g of this.geos) g.dispose();
    this.pile.clear();
  }
}

const TALL = (it) => it.tag === 'tall';
const _res = {}, _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler();

/** An angle eased toward the nearest multiple of π (lying flat, either face up) by factor q (0: there). */
function flat(a, q) {
  const t = Math.round(a / Math.PI) * Math.PI;
  return t + (a - t) * q;
}

/** A piece pushed out of something to (x, z), its motion into it turned back off the surface normal. */
function bounceOff(p, x, z, nx, nz) {
  p.x = x;
  p.z = z;
  const vn = p.vx * nx + p.vz * nz;
  if (vn < 0) { p.vx -= nx * vn * 1.4; p.vz -= nz * vn * 1.4; }
}

/** Non-indexed position-only geometries merged into one, flat-shaded. */
function mergeFlat(geos) {
  const n = geos.reduce((s, g) => s + g.getAttribute('position').count, 0), pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.getAttribute('position').array, o); o += g.getAttribute('position').count * 3; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}
