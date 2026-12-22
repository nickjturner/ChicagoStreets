// pedestrian.js — roadside pedestrians who step out of the way of traffic.
//
// One manager tracks every pedestrian that stands or waits near a street (the ambient officer at a traffic
// stop, the passers-by at a medical call, the breakdown's driver, taxi hailers and dropped-off fares) and
// moves them clear of any vehicle heading at them. Detection is by closest approach in time, not distance,
// so a fast car is seen just as many seconds ahead as a slow one. A threatened pedestrian sidesteps to the
// nearest free spot off the car's path — legs and arms swinging when it is a walkingPerson rig — waits for
// the vehicle to pass, then walks back to their spot.
import { groundAt } from './terrain.js';

export const STEP = {
  horizon: 3.0, // s ahead of a vehicle's path that is checked for a collision
  body: 0.35, // m: a pedestrian's own radius
  clearance: 0.55, // m: room kept beyond a vehicle's half-width and the pedestrian's radius
  margin: 0.35, // m: extra room kept beyond the clearance when stepping
  maxStep: 2.8, // m: furthest a single sidestep goes
  walkSpeed: 2.4, // m/s: a brisk step aside
  returnSpeed: 2.0, // m/s: walking back to the spot
  maxSpeed: 5.2, // m/s: sprint when a fast car is almost on them
  accel: 18, // m/s²: how fast they get up to speed
  turn: 9, // rad/s: how fast they turn toward the way they step
  hold: 0.45, // s: waiting at the side after the vehicle has passed
  led: 0.35, // m: body clearance for a target spot
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Turn angle `a` toward `b` by at most `maxStep` radians, the short way round. */
function turnToward(a, b, maxStep) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + clamp(d, -maxStep, maxStep);
}

export class Pedestrians {
  constructor({ player, traffic, city }) {
    this.player = player;
    this.traffic = traffic;
    this.city = city;
    this.list = []; // every tracked pedestrian
    this._byObj = new Map(); // their root object → entry (for release)
  }

  /** Where a pedestrian's feet stand at (x, z): the street grade plus any sidewalk / deck under them. */
  groundY(x, z) {
    return groundAt(x, z) + (this.city?.surface?.heightAt?.(x, z) ?? 0);
  }

  /**
   * Track a pedestrian: `obj` is the root to move (a walkingPerson's group for a rigged figure, or a plain
   * mesh), `rig` the walkingPerson (with stride / steps) when there is one, and (x, z, yaw) the spot they
   * belong to. `armAmp` lets a figure keep a posed arm still (a waving fare).
   */
  add({ obj, rig = null, x, z, yaw = obj?.rotation?.y ?? 0, armAmp = 0.34 }) {
    if (!obj) return null;
    let p = this._byObj.get(obj);
    if (!p) {
      p = { obj, rig, armAmp, state: 'idle', tx: x, tz: z, speed: 0, walked: 0, swing: 0, hold: 0, y: null };
      this.list.push(p);
      this._byObj.set(obj, p);
    }
    Object.assign(p, { rig: rig ?? p.rig, armAmp, homeX: x, homeZ: z, homeYaw: yaw, x, z, yaw, tx: x, tz: z, state: 'idle', speed: 0, hold: 0 });
    p.y = this.groundY(x, z);
    return p;
  }

  /** Stop tracking the pedestrian whose root is `obj` (they are being removed or walked by their owner). */
  release(obj) {
    const p = this._byObj.get(obj);
    if (!p) return;
    this._byObj.delete(obj);
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }

  /**
   * The most urgent vehicle heading for (px, pz): one whose straight path, over `horizon` seconds, comes
   * inside its half-width plus clearance. `extra` widens the clearance (used to hold a sidestep until the
   * vehicle has really gone past). Returns the threat or null.
   */
  threatAt(px, pz, extra = 0, horizon = STEP.horizon) {
    let best = null;
    const consider = (cx, cz, vx, vz, width) => {
      const sp = Math.hypot(vx, vz);
      if (sp < 0.6) return;
      const ux = vx / sp, uz = vz / sp;
      const rx = px - cx, rz = pz - cz;
      const t = (rx * ux + rz * uz) / sp; // s to closest approach (positive: the vehicle is still coming)
      if (t < -0.15 || t > horizon) return;
      const lat = rx * -uz + rz * ux; // signed perpendicular distance from the vehicle's path
      const clear = width / 2 + STEP.body + STEP.clearance + extra;
      if (Math.abs(lat) >= clear) return;
      const urgency = Math.max(0, t);
      if (!best || urgency < best.t) best = { cx, cz, ux, uz, lat, clear, t: urgency };
    };
    const P = this.player;
    if (P) consider(P.pos.x, P.pos.z, P.vel.x, P.vel.y, P.model?.width ?? 2.3);
    for (const c of this.traffic?.cars ?? []) {
      if (!c.model?.root?.visible) continue;
      let vx = 0, vz = 0;
      if (c.knock) { vx = c.knock.vx; vz = c.knock.vz; }
      if (Math.hypot(vx, vz) < 0.6) { const s = c.speed ?? 0; vx = c.pos.dx * s; vz = c.pos.dz * s; }
      consider(c.pos.x, c.pos.z, vx, vz, c.model?.width ?? 2.3);
    }
    return best;
  }

  /** Is (x, z) free of walls, stationary vehicles and other pedestrians? */
  blocked(p, x, z) {
    if (this.city?.world?.hits?.(x, z, STEP.led)) return true;
    const P = this.player;
    if (P && Math.hypot(P.vel.x, P.vel.y) < 1.5) {
      const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
      for (const c of P.circles ?? []) {
        if (Math.hypot(P.pos.x + fx * c.off - x, P.pos.z + fz * c.off - z) < (c.r ?? 1.15) + STEP.led) return true;
      }
    }
    for (const c of this.traffic?.cars ?? []) {
      if (!c.model?.root?.visible || !(c.path || c.parked)) continue;
      let sp = c.parked ? 0 : Math.abs(c.speed ?? 0);
      if (c.knock) sp = Math.hypot(c.knock.vx, c.knock.vz);
      if (sp > 1.5) continue; // moving cars are handled by the path prediction
      for (const cc of c.circles ?? []) if (Math.hypot(cc.x - x, cc.z - z) < cc.r + STEP.led) return true;
    }
    for (const q of this.list) if (q !== p && Math.hypot(q.x - x, q.z - z) < 0.55) return true;
    return false;
  }

  /** A clear straight path from (x0, z0) to (x1, z1) for pedestrian `p`. */
  freePath(p, x0, z0, x1, z1) {
    const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(d / 0.3));
    for (let i = 1; i <= n; i++) if (this.blocked(p, x0 + (dx * i) / n, z0 + (dz * i) / n)) return false;
    return true;
  }

  /**
   * A spot off `threat`'s path for pedestrian `p`: straight away from the vehicle's path first, then swung
   * along the road either way, taking the nearest free spot that really clears it.
   */
  escapeFrom(p, th) {
    const { ux, uz, lat, clear } = th;
    const nx = -uz, nz = ux;
    const prefSide = lat >= 0 ? 1 : -1;
    const sides = Math.abs(lat) < 0.5 ? [prefSide, -prefSide] : [prefSide];
    let best = null;
    for (const side of sides) {
      const ax = nx * side, az = nz * side;
      const need = clear + STEP.margin + (side === prefSide ? -Math.abs(lat) : Math.abs(lat));
      if (need <= 0.1) continue;
      for (const off of [0, 0.5, -0.5, 0.95, -0.95]) {
        const c = Math.cos(off), s = Math.sin(off);
        if (c < 0.35) continue;
        const dx = ax * c + ux * s, dz = az * c + uz * s;
        const dist = Math.min(STEP.maxStep, need / c + 0.12);
        const tx = p.x + dx * dist, tz = p.z + dz * dist;
        if (Math.abs((tx - th.cx) * nx + (tz - th.cz) * nz) < clear + 0.08) continue;
        if (!this.freePath(p, p.x, p.z, tx, tz)) continue;
        const score = dist + Math.abs(off) * 0.35 + (side === prefSide ? 0 : 3);
        if (!best || score < best.score) best = { x: tx, z: tz, score };
      }
    }
    return best;
  }

  startStep(p, th) {
    const tgt = this.escapeFrom(p, th);
    if (!tgt) return false;
    p.tx = tgt.x;
    p.tz = tgt.z;
    p.state = 'step';
    p.hold = 0;
    return true;
  }

  update(dt) {
    if (!this.list.length) return;
    for (const p of this.list) {
      const th = this.threatAt(p.x, p.z);
      if (th) {
        if (p.state === 'step') { // the target must still clear the vehicle's path
          if (Math.abs((p.tx - th.cx) * -th.uz + (p.tz - th.cz) * th.ux) < th.clear) this.startStep(p, th);
        } else if (Math.abs(th.lat) < th.clear - 0.05) this.startStep(p, th);
      }
      let moving = false;
      if (p.state === 'step') {
        const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
        if (d < 0.04) {
          p.x = p.tx; p.z = p.tz; p.state = 'hold'; p.hold = STEP.hold; p.speed = 0;
        } else {
          const timeLeft = th ? Math.max(0.12, th.t - 0.05) : null;
          const want = timeLeft != null ? clamp(d / timeLeft, 1.9, STEP.maxSpeed) : STEP.walkSpeed;
          p.speed += clamp(want - p.speed, -STEP.accel * dt, STEP.accel * dt);
          const move = Math.min(d, Math.max(p.speed, 0.6) * dt);
          p.x += (dx / d) * move; p.z += (dz / d) * move;
          p.walked += move;
          p.yaw = turnToward(p.yaw, Math.atan2(dx, dz), STEP.turn * dt);
          moving = true;
        }
      } else if (p.state === 'hold') {
        if (this.threatAt(p.x, p.z, 0.9)) p.hold = STEP.hold; // still passing: stay clear
        else if ((p.hold -= dt) <= 0) { p.state = 'return'; p.speed = 0; }
      } else if (p.state === 'return') {
        const dx = p.homeX - p.x, dz = p.homeZ - p.z, d = Math.hypot(dx, dz);
        if (d < 0.04) {
          p.x = p.homeX; p.z = p.homeZ; p.state = 'idle'; p.speed = 0;
        } else {
          p.speed += clamp(STEP.returnSpeed - p.speed, -STEP.accel * dt, STEP.accel * dt);
          const move = Math.min(d, Math.max(p.speed, 0.5) * dt);
          p.x += (dx / d) * move; p.z += (dz / d) * move;
          p.walked += move;
          p.yaw = turnToward(p.yaw, Math.atan2(dx, dz), STEP.turn * dt);
          moving = true;
        }
      } else {
        p.yaw = turnToward(p.yaw, p.homeYaw, 6 * dt);
      }
      // a body leaning into a sidestep when there is no walking rig, and the stride for one that has it
      const swingWant = moving ? clamp(p.speed / STEP.walkSpeed, 0, 1.35) : 0;
      p.swing += (swingWant - p.swing) * Math.min(1, dt * 10);
      if (p.rig) {
        if (p.swing < 0.002) { if (p.legsWasSwinging) { p.rig.stride(p.walked, 0, 0); p.legsWasSwinging = false; } } else {
          p.rig.stride(p.walked, 0.42 * p.swing, p.armAmp * p.swing);
          p.legsWasSwinging = true;
        }
      } else {
        p.obj.rotation.z = -Math.sin(p.walked * 4) * 0.06 * p.swing;
      }
      const gy = this.groundY(p.x, p.z);
      p.y += (gy - p.y) * Math.min(1, dt * 14);
      p.obj.position.set(p.x, p.y, p.z);
      p.obj.rotation.y = p.yaw;
    }
  }
}
