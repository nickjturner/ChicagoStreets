// bridge-lift.js — a rare dynamic city event: a Chicago River bascule bridge lifts for a passing boat.
//
//   • the warning bell dings, the traffic brakes and queues at the bridge entrance, the two leaves swing up
//     and stand for 20–30 s, then come back down and the traffic runs on again. No gates, no barriers.
//   • while the leaves are still shallow the deck makes a ramp: hit it fast and the car flies the gap
//     (a Blues Brothers bridge jump). Fall short — or drive into the open gap — and the car goes into the
//     river with a splash, then turns up again on the road on the bank it came from.
//   • a jump across is the only thing that adds to Free Drive's Bridge jumps stat (a plain crossing does not).
//
// The Kinzie St bridge is left alone (it is the one that stands open for good), and so are the 'L'-carrying
// spans, the Ida B. Wells / Eisenhower crossing and the high bridges over the slips.
//
// Like the crane drop, the lift is memoryless: gaps come from an exponential with a mean of MEAN_GAP of
// play (5 min), so it can happen at any moment after the first MIN_GAP seconds. Once the gap is up it waits
// for the player to come within NEAR of a river bridge, and lifts the one they're heading for — a bridge
// ahead of them (or close by) rather than one behind — so they see it go up. Preview: ?bridge=1 lifts the
// nearest eligible bridge about six seconds in; ?lift=<seconds> sets the gap (playtest).
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { vehicleMaterial } from './materials.js';
import { lBridges } from './bridges.js';
import { WATER_Y, inPoly } from './mapData.js';
import { groundAt } from './terrain.js';
import { beam } from './easter-eggs.js';
import { logEvent } from './event-log.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const FORCED = params.get('bridge') === '1' || params.get('bridgelift') === '1';
const LIFT_ARG = Number.parseFloat(params.get('lift') ?? '');
const TEST_GAP = Number.isFinite(LIFT_ARG) && LIFT_ARG > 0 ? LIFT_ARG : params.has('lift') ? 30 : 0;

const MEAN_GAP = 300; // s of play between lifts: 5 min on average, drawn from an exponential
const MIN_GAP = 45; // s: never in the first 45 s of play, nor straight after the last one
const NEAR = 420; // m: a bridge this close to the player is the one that lifts
const WARN = 3.6; // s of bell before the leaves start to move
const RAISE = 6.5; // s: deck to fully up
const LOWER = 6.5; // s: fully up back to deck
const MAX_TILT = (62 * Math.PI) / 180; // a bascule leaf never stands right up
const DRIVE_MAX = (30 * Math.PI) / 180; // steeper than this the leaf is a wall, not a ramp
const BELL_GAP = 2.1; // s between the warning bell's rings
const HINGE = [0.12, 0.88]; // where the leaves hinge along the span (as the open Eisenhower does)
const LEAF_SPAN = 0.38; // each leaf reaches this far along the span, so the two meet at its middle
const WALK = 3; // m: walkway either side, as bridges.js builds them
const NOT_LIFT = /kinzie/i; // the Kinzie St bridge stands open for good: never touched
const DECK_Y = 0.04; // top of the grated deck (bridges.js)

const rectRing = (x, z, rot, hx, hz) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

/** The river crossings that can lift: standard single-deck bascules over the water. */
function candidates(map) {
  const { wells, lake } = lBridges(map);
  const skip = new Set([...wells, ...lake]); // the Wells / Lake spans carry the 'L' tracks on top
  const out = [];
  (map.bridges ?? []).forEach((b, i) => {
    const name = b.name ?? '';
    if (!name || skip.has(b) || NOT_LIFT.test(name)) return;
    if (b.h != null) return; // a high bridge over a slip, not a bascule
    if (!b.sides?.[0] || !b.sides?.[1]) return; // a twin-carriageway half deck has no room for two leaves
    if (!(b.w >= 6.5)) return;
    const e = map.edges[b.edge];
    if (!e || e.closed || e.openBridge || e.minor) return;
    const pts = b.pts;
    if (pts.length < 2) return;
    const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 40 || len > 110) return;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    if (!(map.water ?? []).some((w) => inPoly(mx, mz, w))) return; // it has to span the river itself
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    out.push({
      i,
      edge: e,
      x0, z0, len, ux, uz,
      // the deck is level over the water: its own height is the mean of the two abutments, so the street
      // meets it with no more than a road-iron lip where the approach grades up to it
      deckY: (groundAt(x0 + ux * (len * HINGE[0]), z0 + uz * (len * HINGE[0])) + groundAt(x0 + ux * (len * HINGE[1]), z0 + uz * (len * HINGE[1]))) / 2,
      rot: Math.atan2(ux, uz),
      hw: b.w / 2,
      outer: b.w / 2 + WALK,
      hinge: [len * HINGE[0], len * HINGE[1]],
      leafLen: len * LEAF_SPAN,
      steel: ['#8b929c', '#58705f', '#9a5040'][i % 3],
    });
  });
  return out;
}

/**
 * One bascule leaf's deck, in its own frame: the hinge at the origin, the tip up local +z, the walkways
 * out along local x. Built to sit flush with the street when it is closed.
 */
function leafGeom(len, hw, outer, steel) {
  const pb = new PartBuilder();
  const w = outer * 2;
  // the steel box under the roadway and its plate, flush with the grate
  pb.box(0, -0.72, len / 2, w, 1.36, len, '#5f6772');
  pb.box(0, -0.02, len / 2, w - 0.08, 0.1, len - 0.08, '#77808e');
  for (let x = -hw + 0.4; x < hw - 0.25; x += 0.55) pb.box(x, 0.035, len / 2, 0.14, 0.02, len - 0.6, '#9aa3b2'); // grating ribs
  for (const s of [-1, 1]) {
    pb.box((s * (hw + outer)) / 2, 0.0, len / 2, outer - hw - 0.25, 0.24, len - 0.2, '#c3bda9'); // walkway
    pb.box(s * (hw + 0.08), 0.3, len / 2, 0.14, 0.4, len - 0.2, '#8b929c'); // kerb rail
  }
  // side trusses: deep at the trunnion, shallow where the leaves meet
  const top = (z) => 6.2 - 4.8 * (z / len);
  for (const s of [-1, 1]) {
    const l = s * (outer + 0.4);
    beam(pb, [l, 0.45, 0], [l, 0.45, len], 0.5, steel);
    beam(pb, [l, top(0), 0], [l, top(len), len], 0.55, steel);
    const n = Math.max(3, Math.round(len / 5.5));
    for (let i = 0; i <= n; i++) {
      const z = (len * i) / n;
      beam(pb, [l, 0.45, z], [l, top(z), z], 0.3, steel);
      if (i === n) break;
      const z2 = (len * (i + 1)) / n;
      if (i < n / 2) beam(pb, [l, 0.45, z], [l, top(z2), z2], 0.24, steel);
      else beam(pb, [l, 0.45, z2], [l, top(z), z], 0.24, steel);
    }
  }
  return pb.build().geometry;
}

export class BridgeLift {
  constructor({ map, city, traffic, effects, player, canFire, rng = Math.random } = {}) {
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.effects = effects ?? null;
    this.player = player ?? null;
    this.canFire = canFire ?? null; // may the lift fire now? (the main loop says when)
    this.avoidOf = null; // zones to keep out of ([{ x, z, r }]): a race's gates, for one
    this.stats = null; // FreeDriveStats: a made jump counts as a bridge crossing
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'bridge-lift';
    this.list = candidates(map).map((c) => this.make(c));
    this.state = 'idle';
    this.angle = 0;
    this.t = 0;
    this.cool = FORCED ? 6 : this.nextGap();
    this.scan = 0;
    this.bell = 0;
    this.hold = 0;
    this.bridge = null;
    this.entry = null;
    this.obstacles = null;
    this.splashCool = 0;
    this.wasFlying = false;
    this.air = null;
    if (player) {
      // the car rides the live leaves, and the river gap takes it (car.js asks these every frame)
      player.rampAt = (x, z) => this.leafAt(x, z);
      player.onWater = (x, z) => this.wet(x, z);
      player.splash = () => this.splash();
    }
  }

  /** Seconds until the next lift: exponential, mean MEAN_GAP, never under MIN_GAP. */
  nextGap() {
    if (TEST_GAP) return TEST_GAP * (0.85 + this.rng() * 0.3);
    return Math.max(MIN_GAP, -Math.log(1 - this.rng()) * MEAN_GAP);
  }

  /** Build one bridge's two leaves (flush with the deck) and the walls a steep leaf makes. */
  make(c) {
    const e = { c, tilt: [], wall: [], node: new THREE.Group() };
    e.node.name = `bridge-lift-leaves-${c.i}`;
    const geo = leafGeom(c.leafLen, c.hw, c.outer, c.steel);
    for (const s of [0, 1]) {
      const along = c.hinge[s];
      const pivot = new THREE.Group();
      pivot.name = `bridge-leaf-${c.i}-${s}`;
      pivot.position.set(c.x0 + c.ux * along, c.deckY, c.z0 + c.uz * along);
      pivot.rotation.y = c.rot + (s ? Math.PI : 0); // local +z always runs up the leaf toward mid-river
      const tilt = new THREE.Group();
      const mesh = new THREE.Mesh(geo, vehicleMaterial());
      mesh.name = `bridge-leaf-mesh-${c.i}-${s}`;
      mesh.castShadow = mesh.receiveShadow = true;
      tilt.add(mesh);
      pivot.add(tilt);
      e.node.add(pivot);
      e.tilt.push(tilt);
      // a raised leaf is a wall, not a ramp: switched on once it stands up steeply
      const wall = this.city.world.addPolygon(rectRing(pivot.position.x, pivot.position.z, c.rot, c.outer + 0.6, 0.5));
      if (wall) wall.off = true;
      e.wall.push(wall);
    }
    this.group.add(e.node);
    return e;
  }

  // --- per frame -----------------------------------------------------------------------------------
  update(dt, player) {
    this.player = player ?? this.player;
    if (this.splashCool > 0) this.splashCool -= dt;
    if (this.state === 'idle') {
      if ((this.cool -= dt) > 0) return;
      if (!this.canFire?.()) return;
      if ((this.scan -= dt) > 0) return;
      this.scan = 2;
      const e = this.pick(player.pos.x, player.pos.z);
      if (e) this.start(e);
      else this.cool = 4; // no bridge near enough: look again soon
      return;
    }
    this.t += dt;
    this.lifted = (this.lifted ?? 0) + dt;
    const a = this.stepState(dt);
    if (this.state === 'idle') return; // finish() has just put everything back
    this.setAngle(a);
    this.track(player);
  }

  /** The cycle: bell, leaves up, a 20–30 s hold, leaves down. Returns the leaf angle. */
  stepState(dt) {
    if (this.state === 'warn' || this.state === 'raise') {
      if ((this.bell -= dt) <= 0) { this.bell = BELL_GAP; this.ring(); }
    }
    if (this.state === 'warn') {
      if (this.t >= WARN) { this.state = 'raise'; this.t = 0; }
      return 0;
    }
    if (this.state === 'raise') {
      const k = Math.min(1, this.t / RAISE);
      if (k >= 1) { this.state = 'hold'; this.t = 0; }
      return MAX_TILT * (k * k * (3 - 2 * k));
    }
    if (this.state === 'hold') {
      if (this.t >= this.hold) { this.state = 'lower'; this.t = 0; }
      return MAX_TILT;
    }
    const k = Math.min(1, this.t / LOWER);
    if (k >= 1) {
      this.finish();
      return 0;
    }
    return MAX_TILT * (1 - k * k * (3 - 2 * k));
  }

  /**
   * The bridge the player is heading for: the nearest one ahead of them (within a broad cone of their
   * heading), or failing that one close by (within 160 m) whichever way it lies — never one well behind them.
   */
  pick(px, pz) {
    const zones = this.avoidOf?.() ?? null;
    const h = this.player?.heading ?? 0, hx = Math.sin(h), hz = Math.cos(h);
    let best = null, bd = Infinity;
    for (const e of this.list) {
      const c = e.c;
      const mx = c.x0 + c.ux * c.len * 0.5, mz = c.z0 + c.uz * c.len * 0.5;
      if (this.spanT(c, px, pz) != null) continue; // never lift it under the player
      const d = Math.hypot(mx - px, mz - pz);
      if (d > NEAR) continue;
      const ahead = ((mx - px) * hx + (mz - pz) * hz) / (d || 1);
      if (ahead < 0.35 && d > 160) continue; // off behind or well to the side
      if (zones?.some((a) => Math.hypot(a.x - mx, a.z - mz) < a.r)) continue;
      const score = d * (ahead > 0.35 ? 1 : 1.6);
      if (score < bd) { bd = score; best = e; }
    }
    return best;
  }

  /** The lifting bridge (for the radar and the ?events panel), or null. */
  marker() {
    const c = this.bridge;
    if (this.state === 'idle' || !c) return null;
    return { kind: 'bridge', x: c.x0 + c.ux * c.len * 0.5, z: c.z0 + c.uz * c.len * 0.5, street: c.edge?.name, age: this.lifted ?? 0 };
  }

  start(e) {
    const c = e.c;
    this.bridge = c;
    this.entry = e;
    this.state = 'warn';
    this.t = 0;
    this.angle = 0;
    this.bell = 0;
    this.hold = 20 + this.rng() * 10;
    this.air = null;
    this.wasFlying = false;
    this.setAngle(0);
    // ambient traffic brakes and queues at each bridge entrance: no gates, just a stopped road
    this.obstacles = [0, 1].map((s) => {
      const along = s === 0 ? c.hinge[0] - 5 : c.hinge[1] + 5;
      return { x: c.x0 + c.ux * along, z: c.z0 + c.uz * along, ux: c.ux, uz: c.uz, hw: c.outer + 1, hd: 1.2 };
    });
    this.traffic?.obstacles?.push(...this.obstacles);
    this.traffic?.clearEdges?.([c.edge]); // nothing left standing on the leaves
    this.ring();
    this.lifted = 0;
    const p = this.player?.pos;
    logEvent('spawn', 'bridge', { street: c.edge?.name, dist: p ? Math.hypot(c.x0 + c.ux * c.len * 0.5 - p.x, c.z0 + c.uz * c.len * 0.5 - p.z) : null });
  }

  /** Swing the active bridge's leaves to `a` radians and wall them off once they stand up. */
  setAngle(a) {
    this.angle = a;
    const e = this.entry;
    if (!e) return;
    e.tilt[0].rotation.x = -a;
    e.tilt[1].rotation.x = -a;
    const walled = a > DRIVE_MAX;
    for (const w of e.wall) if (w) w.off = !walled;
  }

  finish() {
    if (this.bridge) logEvent('clear', 'bridge', { street: this.bridge.edge?.name, age: Math.round(this.lifted ?? 0) });
    this.setAngle(0);
    this.state = 'idle';
    this.cool = FORCED ? 25 : this.nextGap();
    for (const o of this.obstacles ?? []) {
      const i = this.traffic?.obstacles?.indexOf(o) ?? -1;
      if (i >= 0) this.traffic.obstacles.splice(i, 1);
    }
    this.obstacles = null;
    this.air = null;
    this.bridge = null;
    this.entry = null;
  }

  /** The warning bell, quieter the further the player is from it. */
  ring() {
    const c = this.bridge, p = this.player?.pos;
    if (!c || !p || !this.audio?.sfx?.bridgeBell) return;
    const d = Math.hypot(c.x0 + c.ux * c.len * 0.5 - p.x, c.z0 + c.uz * c.len * 0.5 - p.z);
    this.audio.sfx.bridgeBell(d);
  }

  // --- the deck the car rides ----------------------------------------------------------------------
  /**
   * The height of the live leaves at (x, z): the closed deck, the leaf's rise up its slope, or the open
   * gap between the tips (no floor at all); null anywhere off the lifting bridge.
   */
  leafAt(x, z) {
    const c = this.bridge;
    if (!c) return null;
    const dx = x - c.x0, dz = z - c.z0;
    const t = dx * c.ux + dz * c.uz; // m along the span
    if (t < c.hinge[0] || t > c.hinge[1]) return null; // the fixed approach slabs have the street surface
    if (Math.abs(dx * -c.uz + dz * c.ux) > c.outer + 0.5) return null;
    const base = c.deckY + DECK_Y;
    if (this.angle < 0.004) return base;
    const reach = c.leafLen * Math.cos(this.angle);
    const rise = (s) => s * Math.tan(this.angle);
    const a = t - c.hinge[0], b = c.hinge[1] - t;
    const onA = a >= 0 && a <= reach, onB = b >= 0 && b <= reach;
    if (onA && onB) return base + Math.min(rise(a), rise(b));
    if (onA) return base + rise(a);
    if (onB) return base + rise(b);
    return WATER_Y - 1.4; // the gap: the river is below, and nothing holds the car up
  }

  /** t along a bridge's span (0…1) for a point on it, or null when the point is off that bridge. */
  spanT(c, x, z) {
    const dx = x - c.x0, dz = z - c.z0;
    const t = (dx * c.ux + dz * c.uz) / c.len;
    if (t < -0.02 || t > 1.02) return null;
    if (Math.abs(dx * -c.uz + dz * c.ux) > c.outer + 2) return null;
    return Math.max(0, Math.min(1, t));
  }

  wet(x, z) {
    return (this.map.water ?? []).some((w) => inPoly(x, z, w));
  }

  // --- the jump ------------------------------------------------------------------------------------
  /** Watch for the car leaving a leaf and coming down: a landing across the span is a jump. */
  track(player) {
    const c = this.bridge;
    const flying = !!player.flying;
    if (flying && !this.wasFlying && c) {
      const t = this.spanT(c, player.pos.x, player.pos.z);
      if (t != null && t > 0.02 && t < 0.98) this.air = { side: t < 0.5 ? 0 : 1 };
    } else if (!flying && this.wasFlying && this.air && c) {
      const t = this.spanT(c, player.pos.x, player.pos.z);
      const made = t == null ? false : this.air.side === 0 ? t > 0.5 : t < 0.5;
      if (made) this.stats?.markBridgeJump?.(); // Free Drive's Bridge jumps stat
      this.air = null;
    }
    this.wasFlying = flying;
  }

  /** The car is going into the river: a splash, then back on the road on the bank it jumped from. */
  splash() {
    if (this.splashCool > 0) return;
    this.splashCool = 2.5;
    const player = this.player;
    const x = player.pos.x, z = player.pos.z;
    this.audio?.sfx?.splash?.();
    for (let i = 0; i < 16; i++) { // spray thrown up where it went in
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.35, sp = 2.5 + Math.random() * 5;
      this.effects?.smoke?.spawn(
        x + Math.cos(a) * 1.3, WATER_Y + 0.7, z + Math.sin(a) * 1.3,
        Math.cos(a) * sp, 4 + Math.random() * 7, Math.sin(a) * sp, 0.8 + Math.random() * 0.9
      );
    }
    const c = this.bridge;
    const side = this.air?.side ?? (c ? (this.spanT(c, x, z) ?? 0.5) < 0.5 ? 0 : 1 : null);
    this.air = null;
    if (!c || side == null) {
      player.resetToRoad(this.map);
      return;
    }
    // the road by the river, on the bank the car came from, facing the bridge again
    const heading = side === 0 ? Math.atan2(c.ux, c.uz) : Math.atan2(-c.ux, -c.uz);
    const along = side === 0 ? c.hinge[0] - 9 : c.hinge[1] + 9;
    player.placeOnRoad(this.map, c.x0 + c.ux * along, c.z0 + c.uz * along, heading);
  }
}
