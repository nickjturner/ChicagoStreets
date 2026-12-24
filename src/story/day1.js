// day1.js — Week 1, Day 1 (Taxi) greybox mission.
//
// The player's cab starts on W Ohio St at the 1960 motel. Rob waits on the sidewalk in his
// idle/walk state. Pull up beside him under 5 mph and he climbs in; the GPS route and minimap
// drop-off marker then point at the Wabash Jewelers Center sign's curb on S Wabash Ave. Stop in
// that drop-off ring under 5 mph, read Rob's message, then he gets out and walks into the Jewelers
// Center. That saves Day 1 complete and runs the Day 2 unlock flow through story-progress.js. The
// cell phone script (start, pickup, midway bridge, drop-off) is in day1-phone-script.js.
import * as THREE from 'three';
import { SLAB_H } from '../mapData.js';
import { groundAt } from '../terrain.js';
import { landmarkStop } from '../modes/taxi.js';
import { hitTier, KNOCK } from '../modes/collisions.js';
import { createCharacter } from './characters/index.js';
import { CellPhone } from './cell-phone.js';
import { DAY1_PHONE_SCRIPT } from './day1-phone-script.js';
import { STORY_WEEK, completeDay, loadDayProgress, storeDayProgress, unlockedDayIds } from './story-progress.js';

const DAY_ID = 'w1-d1';
const PICKUP_R = 9; // m: pull up near Rob and the motel pickup zone
const DROP_R = 7; // m: stop inside the Jewelers Center drop-off ring
const SLOW = 5 / 2.237; // 5 mph in m/s
const WALK_SPEED = 2.8; // m/s: Rob's walk speed, both to the cab and to the Jewelers Center door
const ROB_IN = 3.2; // m: Rob's sidewalk spot, inward from the curb stop
const ROUGH_SCORE = 0.08; // score per second of sliding, handbraking or slamming the pedals

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

/** Nearest drivable curb-lane stop to (x, z) accepted by `accept`, on the accepted street's side of the point. */
function curbStopNear(map, decks, x, z, accept, lo = 0.15, hi = 0.85, maxDist = 140) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || e.br || e.closed || !accept(e)) continue;
    if (decks?.byEdge?.get(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2);
        best = { d, e, px, pz, ux: dx / L, uz: dz / L };
      }
    }
  }
  if (!best || best.d > maxDist) return null;
  let rx = -best.uz, rz = best.ux; // centre line → the point's side of the street
  if ((x - best.px) * rx + (z - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = best.e.w / 2 - 1.8;
  return { x: best.px + rx * off, z: best.pz + rz * off, edge: best.e, ux: best.ux, uz: best.uz, rx, rz };
}

/** A glowing ground ring, yellow for the pickup and green for the drop-off. */
function makeRing(scene, radius, color, name) {
  const g = new THREE.Group();
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.24, 6, 44).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
  ring.position.y = 0.2;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, opacity: 0.22, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...add }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius, 7, 32, 1, true).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ color, opacity: 0.12, side: THREE.DoubleSide, ...add }));
  g.add(ring, disc, beam);
  g.name = name;
  g.visible = false;
  scene.add(g);
  return g;
}

export class StoryDay1 {
  constructor({ traffic, hud, map, scene, player, camera, city, input, onStoryProgress = null, onReturnFreeDrive = null }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input, onStoryProgress, onReturnFreeDrive });
    this.returnTimer = null;
    this.active = false;
    this.siren = false;
    this.clock = 0;
    this.state = 'idle'; // idle · intro · waiting · boarding · pickupMsg · riding · dropoff · alighting · done
    this.day2Unlocked = false;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.midwayDone = false;
    this.drive = { score: 0, majors: 0, minors: 0, bumps: 0, bumpMark: 0, rough: 0, lastHit: -9, lastSpeed: 0 };

    const decks = traffic.decks;
    const motel = map.landmarks?.find((l) => l.kind === 'motel');
    this.pickup = motel ? landmarkStop(map, decks, 'motel', 180, /Ohio/) : null;
    this.origin = landmarkStop(map, decks, 'wrigley', 180, /Michigan/); // the Wrigley Building layby

    // the Jewelers Center sign sits on the Wabash wall of 5 S Wabash; the drop-off is the Wabash curb in front
    const sign = city.jewelersSign ?? (() => {
      const b = map.buildings?.find((q) => q.id === 147478105);
      if (!b) return null;
      const xs = b.o.map((p) => p[0]), zs = b.o.map((p) => p[1]);
      return { x: Math.min(...xs), z: (Math.min(...zs) + Math.max(...zs)) / 2, nx: -1, nz: 0 };
    })();
    this.entrance = sign ? { x: sign.x, z: sign.z, nx: sign.nx ?? -1, nz: sign.nz ?? 0 } : null;
    this.dest = sign ? curbStopNear(map, decks, sign.x, sign.z, (e) => /Wabash/i.test(e.name ?? '')) : null;
    if (this.dest) this.dropRing = makeRing(scene, DROP_R, '#3ddc84', 'story-day1-dropoff');
    if (this.pickup) this.pickupRing = makeRing(scene, PICKUP_R, '#ffd23f', 'story-day1-pickup');

    // Rob's waiting spot on the sidewalk beside the motel curb, clear of buildings and street furniture
    this.robSpot = null;
    if (this.pickup) {
      const base = this.pickup;
      for (const inward of [ROB_IN, ROB_IN + 0.8, ROB_IN - 0.8, ROB_IN + 1.6]) {
        for (const along of [0, 1.4, -1.4, 2.8, -2.8]) {
          const x = base.x + base.rx * inward + base.ux * along;
          const z = base.z + base.rz * inward + base.uz * along;
          if (city.surface.heightAt(x, z) < SLAB_H - 0.01) continue;
          if (city.world.hits(x, z, 0.6)) continue;
          this.robSpot = { x, z };
          break;
        }
        if (this.robSpot) break;
      }
      if (!this.robSpot) this.robSpot = { x: base.x + base.rx * ROB_IN, z: base.z + base.rz * ROB_IN };
    }
    this.rob = null;
    this.walk = null;
    this.exitWalk = null;
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.clock = 0;
    this.day2Unlocked = false;
    this.midwayDone = false;
    this.resetDrive();
    this.phone?.reset();
    this.state = 'intro';
    this.input.cutscene = true; // hold the cab until the dispatch message is dismissed
    this.hud.card(null);

    if (this.rob) { this.scene.remove(this.rob.group); this.rob.dispose?.(); this.rob = null; }
    this.exitWalk = null;

    // the taxi starts parked in the layby at the Wrigley Building, facing southbound along Michigan Ave
    if (this.origin) {
      const s = this.origin;
      this.player.reset(s.x, s.z, Math.atan2(s.ux, s.uz));
      this.player.vel.set(0, 0);
    }
    // Rob waits at the Ohio motel pickup zone with a yellow ring
    if (this.pickup && this.pickupRing) {
      this.pickupRing.position.set(this.pickup.x, groundAt(this.pickup.x, this.pickup.z) + 0.05, this.pickup.z);
      this.pickupRing.visible = true;
    }
    if (this.dest) {
      this.dropRing.position.set(this.dest.x, groundAt(this.dest.x, this.dest.z) + 0.05, this.dest.z);
      this.dropRing.visible = false;
    }
    if (this.robSpot) {
      const rob = (this.rob = createCharacter('rob'));
      rob.setState('idleWalk');
      const y = groundAt(this.robSpot.x, this.robSpot.z) + this.city.surface.heightAt(this.robSpot.x, this.robSpot.z);
      rob.group.position.set(this.robSpot.x, y, this.robSpot.z);
      if (this.pickup) rob.group.rotation.y = Math.atan2(this.pickup.x - this.robSpot.x, this.pickup.z - this.robSpot.z); // face the curb
      rob.update(0, 0);
      rob.group.name = 'story-rob';
      this.scene.add(rob.group);
    }
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'waiting';
        this.input.cutscene = false;
        this.hudUpdate();
      },
    });
  }

  stop() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = false;
    this.state = 'idle';
    this.input.cutscene = false;
    this.midwayDone = false;
    this.phone?.reset();
    if (this.rob) { this.scene.remove(this.rob.group); this.rob.dispose?.(); this.rob = null; }
    if (this.pickupRing) this.pickupRing.visible = false;
    if (this.dropRing) this.dropRing.visible = false;
    this.walk = null;
    this.exitWalk = null;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  // --- cell phone and driving score -----------------------------------------------------------------------
  resetDrive() {
    const P = this.player;
    this.drive = { score: 0, majors: 0, minors: 0, bumps: 0, bumpMark: P.bumps ?? 0, rough: 0, lastHit: -9, lastSpeed: P.speed ?? 0 };
  }

  /** Track knocks, street furniture and rough driving while Rob is in the cab. */
  trackDrive(dt) {
    const P = this.player, d = this.drive;
    const sp = Math.abs(P.speed ?? 0), acc = dt > 0 ? ((P.speed ?? 0) - d.lastSpeed) / dt : 0;
    d.lastSpeed = P.speed ?? 0;
    let rough = 0;
    if (Math.abs(P.slip ?? 0) > 3) rough += Math.min(1, sp / 6);
    if (this.input.handbrake && sp > 5) rough += 1;
    rough += Math.max(0, -acc - 18) / 12 + Math.max(0, acc - 23) / 12;
    d.rough += rough * dt;
    d.score += rough * dt * ROUGH_SCORE;
    const tier = hitTier(P.impact ?? 0);
    if (tier && this.clock - d.lastHit > 1) {
      d.lastHit = this.clock;
      if (tier === 'major') d.majors++; else d.minors++;
      d.score += tier === 'major' ? KNOCK.major : KNOCK.minor;
    }
    const bp = P.bumps ?? 0;
    if (bp > d.bumpMark) {
      const n = bp - d.bumpMark;
      d.bumps += n;
      d.bumpMark = bp;
      d.score += n * KNOCK.bump;
    }
  }

  /** True when Rob has seen a major crash (15 mph or more): only then is the midway message the bad one. */
  isReckless() {
    return this.drive.majors > 0;
  }

  /** True when (x, z) is on a named street bridge. */
  onBridge(x, z) {
    for (const b of this.map.bridges ?? []) {
      if (!b.name || !b.pts || b.pts.length < 2) continue;
      const r = Math.max(4.5, (b.w ?? 8) / 2 + 1.5);
      for (let i = 1; i < b.pts.length; i++) {
        const [ax, az] = b.pts[i - 1], [bx, bz] = b.pts[i];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= r) return true;
      }
    }
    return false;
  }

  /** Send one scripted phone trigger: full screen for start / drop-off, banner for pickup / midway. */
  phoneTrigger(key, { variant = null, onContinue = null } = {}) {
    const trig = DAY1_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = DAY1_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    const message = variant && trig.variants ? (trig.variants[variant] ?? trig.variants.clean) : trig.message;
    let card = null;
    if (key === 'start' && trig.card && this.pickup) {
      card = { ...trig.card };
      if (this.hud?.renderMapCrop) {
        card.mapImage = this.hud.renderMapCrop(this.pickup.x, this.pickup.z, trig.card.mapRadius ?? 160, 512); // real vector map, sharp at phone size
      } else if (this.hud?.worldImage) {
        card.map = { image: this.hud.worldImage, bounds: this.map.bounds, x: this.pickup.x, z: this.pickup.z, radius: trig.card.mapRadius ?? 160 };
      }
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    this.phone.receive({ sender, message, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE', card, onContinue, thread: trig.thread ?? null, outbound: trig.outbound ?? false });
  }

  /** Out of the cab, on the kerb side, a couple of steps onto the sidewalk. */
  doorAt(side) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), half = (P.model.width ?? 2.2) / 2 + 0.45;
    return [P.pos.x + fz * side * half - fx * 0.3, P.pos.z - fx * side * half - fz * 0.3];
  }

  beginBoarding() {
    const P = this.player, rob = this.rob;
    this.state = 'boarding';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (this.pickupRing) this.pickupRing.visible = false;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (rob.group.position.x - P.pos.x) * fz - (rob.group.position.z - P.pos.z) * fx >= 0 ? 1 : -1;
    const to = this.doorAt(side);
    const from = [rob.group.position.x, rob.group.position.z];
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    this.walk = { from, to, t: 0, len, dur: Math.max(0.5, len / WALK_SPEED) };
    this.hudUpdate();
  }

  updateWalk(dt) {
    const w = this.walk, rob = this.rob;
    if (!w || !rob) {
      this.beginPickupMessage();
      return;
    }
    w.t = Math.min(1, w.t + dt / (w.dur || 1));
    const k = ease(w.t), x = w.from[0] + (w.to[0] - w.from[0]) * k, z = w.from[1] + (w.to[1] - w.from[1]) * k;
    rob.group.position.set(x, groundAt(x, z) + this.city.surface.heightAt(x, z), z);
    rob.group.rotation.y = Math.atan2(w.to[0] - w.from[0], w.to[1] - w.from[1]);
    rob.update(dt, w.len / (w.dur || 1)); // idle/walk state: stride follows the ground covered
    if (w.t < 1) return;
    rob.group.visible = false;
    this.walk = null;
    this.beginPickupMessage();
  }

  /** Rob is in the cab: show his full-screen pickup message, then drive once he confirms. */
  beginPickupMessage() {
    this.state = 'pickupMsg';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = true;
    this.hudUpdate();
    this.phoneTrigger('pickup', {
      onContinue: () => {
        if (!this.active || this.state !== 'pickupMsg') return;
        this.state = 'riding';
        this.input.cutscene = false;
        this.hudUpdate();
      },
    });
  }

  /** Parked at Jewelers Row: show Rob's full-screen message before he gets out. */
  beginDropoff() {
    this.state = 'dropoff';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    this.hudUpdate();
    this.phoneTrigger('dropoff', {
      onContinue: () => {
        if (!this.active || this.state !== 'dropoff') return;
        this.beginAlighting();
      },
    });
  }

  /** Rob gets out on the kerb side and walks across the sidewalk into the Jewelers Center. */
  beginAlighting() {
    const P = this.player, rob = this.rob, e = this.entrance;
    this.state = 'alighting';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    if (!rob || !e) { this.finishDay(); return; }
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (e.x - P.pos.x) * fz - (e.z - P.pos.z) * fx >= 0 ? 1 : -1; // the building side of the cab
    const door = this.doorAt(side);
    const pts = [
      [door[0], door[1]],
      [e.x + e.nx * 3.6, e.z + e.nz * 3.6], // onto the sidewalk under the sign
      [e.x + e.nx * 0.45, e.z + e.nz * 0.45], // into the Jewelers Center doorway (vanishes there, like the EMTs)
    ];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1];
    this.exitWalk = { pts, cum, len, dur: Math.max(0.5, len / WALK_SPEED), t: 0 };
    const y = groundAt(door[0], door[1]) + Math.max(0, this.city.surface.heightAt(door[0], door[1]));
    rob.group.visible = true;
    rob.setState('idleWalk');
    rob.group.position.set(door[0], y, door[1]);
    rob.group.rotation.y = Math.atan2(pts[1][0] - door[0], pts[1][1] - door[1]);
    rob.update(0, 0);
    this.hudUpdate();
  }

  updateExit(dt) {
    const W = this.exitWalk, rob = this.rob;
    if (!W || !rob) { this.finishDay(); return; }
    W.t = Math.min(1, W.t + dt / W.dur);
    const s = W.t * W.len;
    let i = 1;
    while (i < W.pts.length - 1 && W.cum[i] < s) i++;
    const a = W.pts[i - 1], b = W.pts[i], seg = W.cum[i] - W.cum[i - 1] || 1;
    const k = Math.max(0, Math.min(1, (s - W.cum[i - 1]) / seg));
    const x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k;
    rob.group.position.set(x, groundAt(x, z) + Math.max(0, this.city.surface.heightAt(x, z)), z);
    rob.group.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
    rob.update(dt, W.len / W.dur);
    if (W.t < 1) return;
    rob.group.visible = false;
    this.exitWalk = null;
    this.input.cutscene = false;
    this.finishDay();
  }

  /** Drop-off finished: save Day 1 complete, run the Day 2 unlock flow, show the basic completion state. */
  finishDay() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    if (this.rob) this.rob.group.visible = false;
    const progress = storeDayProgress(completeDay(loadDayProgress(), DAY_ID));
    const devMode = document.documentElement.classList.contains('debug-mode');
    this.day2Unlocked = unlockedDayIds(progress, { devMode }).includes('w1-d2');
    this.onStoryProgress?.();
    this.hud.card('DAY 1 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200); // let the completion card show, then return to Free Drive in the red car
  }

  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    const P = this.player, speed = Math.abs(P.speed);
    if (this.pickupRing?.visible) this.pickupRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
    if (this.dropRing?.visible) this.dropRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    if (this.state === 'waiting') {
      this.rob?.update(dt, 0);
      const spot = this.pickup ?? this.robSpot;
      if (spot && Math.hypot(P.pos.x - spot.x, P.pos.z - spot.z) < PICKUP_R && speed < SLOW) this.beginBoarding();
    } else if (this.state === 'boarding') {
      this.updateWalk(dt);
      if (this.state === 'riding' && this.rob) this.rob.group.visible = false;
    } else if (this.state === 'riding') {
      this.trackDrive(dt);
      if (!this.midwayDone && this.onBridge(P.pos.x, P.pos.z)) {
        this.midwayDone = true;
        this.phoneTrigger('midway', { variant: this.isReckless() ? 'reckless' : 'clean' });
      }
      const d = this.dest;
      if (d && Math.hypot(P.pos.x - d.x, P.pos.z - d.z) < DROP_R && speed < SLOW) this.beginDropoff();
    } else if (this.state === 'dropoff') {
      // waiting for the player to dismiss Rob's message; beginAlighting() runs next
    } else if (this.state === 'alighting') {
      this.updateExit(dt);
    }
    this.hudUpdate();
  }

  /** GPS waypoint: off until Rob is picked up, then the Wabash Jewelers Center drop-off. */
  gps() {
    if (!this.active || (this.state !== 'riding' && this.state !== 'pickupMsg') || !this.dest) return null;
    return { x: this.dest.x, z: this.dest.z };
  }

  /** A drop-off may fire while Rob is aboard. */
  onTask() {
    return this.active && this.state === 'riding';
  }

  /** Minimap objective: Rob/motel while waiting, then the Jewelers Center drop-off. */
  target() {
    if (!this.active) return null;
    if ((this.state === 'intro' || this.state === 'waiting') && this.pickup) return { x: this.pickup.x, z: this.pickup.z, kind: 'fare' };
    if ((this.state === 'boarding' || this.state === 'pickupMsg' || this.state === 'riding' || this.state === 'dropoff') && this.dest) return { x: this.dest.x, z: this.dest.z, kind: 'dropoff' };
    return null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'done') this.hud.setMission({ timer: 'DAY 1 COMPLETE' });
    else if (this.state !== 'idle') this.hud.setMission({ timer: STORY_WEEK.title, tank: 'Day 1' });
  }
}
