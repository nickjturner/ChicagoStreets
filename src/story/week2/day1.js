// day1.js — Week 2, Day 1 (Tour Coach: Game-Day Fan Shuttle from the Hilton).
// Uses the Dave Matthews Band easter-egg tour coach from Orleans St (shared src/tour-coach.js) and the
// standard heavy-bus handling (no custom bus controller).
// Down S Michigan, past the press camped outside the hotel at 520 (the same news vans and photographers as Day 4:
// news-van.js), to the Hilton's doors: a group of fans comes out under the canopy and walks aboard, filling the coach. Then drive them to the S Special Olympics Dr drop-off beside
// the stadium tailgate at a relaxed pre-game pace. The HUD is the standard driving HUD only (no comfort
// gauge, no kickoff countdown).
import { SLAB_H, mulberry32 } from '../../mapData.js';
import { groundAt } from '../../terrain.js';
import { vehicleMaterial } from '../../materials.js';
import { walkingPerson } from '../../easter-eggs.js';
import { strideAt } from '../../crowd.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY1_PHONE_SCRIPT } from './day1-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildLobbyEntrance } from './stadium.js';
import { buildNewsBlockade } from './news-van.js';
import { makeRing, curbStopNear, mph, previewCard, hideHotelLayby, restoreHotelLayby } from './common.js';

const DAY_ID = 'w2-d1';
const WEEK_ID = 'week-2';
const PICKUP_R = 13; // m: pull up in front of the Hilton
const DROP_R = 14; // m: stop inside the S Special Olympics Dr drop-off ring beside the stadium tailgate
const SLOW = mph(5); // 5 mph in m/s
const MIDWAY_DIST = 470; // m from the stadium tailgate when the mid-drive banner fires
const FAN_COUNT = 16; // fans boarding at the Hilton
// Waypoints in the tailgate lot where groups of fans head after leaving the coach.
const DROP_GROUPS = [
  { x: 766, z: 2035 }, // west of the lot, near the ramp
  { x: 789, z: 2060 }, // south bay
  { x: 787, z: 2019 }, // north bay
  { x: 812, z: 2042 }, // east side of the tailgate
];
// Every fan wears an orange or navy blue top, matching the tailgate crowd; other colours vary per fan.
const FAN_OUTFITS = [
  { coat: '#14264a', legs: '#262a36', shoes: '#1a1b22', skin: '#e7b48f', hair: '#2a1d16', hood: true },
  { coat: '#f27a24', legs: '#34363f', shoes: '#22232b', skin: '#8b5a3c', hair: '#1f1815', hood: false },
  { coat: '#1b3160', legs: '#2a2f42', shoes: '#1a1b22', skin: '#c98e69', hair: '#4a3426', hood: true },
  { coat: '#e86a1c', legs: '#3a3d47', shoes: '#2b2c33', skin: '#6b4630', hair: '#111017', hood: false },
  { coat: '#0f1e3d', legs: '#262a36', shoes: '#1f2027', skin: '#f0c3a0', hair: '#6b4a2a', hood: true },
  { coat: '#d95d12', legs: '#2f3346', shoes: '#22232b', skin: '#9c6742', hair: '#241a14', hood: false },
  { coat: '#14264a', legs: '#343a35', shoes: '#1a1b22', skin: '#d7a17d', hair: '#3b2a1e', hood: true },
  { coat: '#f07f2a', legs: '#2a2f42', shoes: '#2b2c33', skin: '#7a4d31', hair: '#141218', hood: false },
  { coat: '#1b3160', legs: '#262a36', shoes: '#1f2027', skin: '#e7b48f', hair: '#5a3c22', hood: true },
  { coat: '#f27a24', legs: '#34363f', shoes: '#22232b', skin: '#b47a55', hair: '#1f1815', hood: false },
  { coat: '#0f1e3d', legs: '#2f3346', shoes: '#1a1b22', skin: '#6b4630', hair: '#101014', hood: true },
  { coat: '#e86a1c', legs: '#2a2f42', shoes: '#2b2c33', skin: '#f0c3a0', hair: '#8a5a32', hood: false },
  { coat: '#14264a', legs: '#262a36', shoes: '#1f2027', skin: '#c98e69', hair: '#2a1d16', hood: true },
  { coat: '#d95d12', legs: '#34363f', shoes: '#1a1b22', skin: '#8b5a3c', hair: '#1f1815', hood: false },
  { coat: '#1b3160', legs: '#2f3346', shoes: '#22232b', skin: '#d7a17d', hair: '#4a3426', hood: true },
  { coat: '#f07f2a', legs: '#2a2f42', shoes: '#2b2c33', skin: '#9c6742', hair: '#241a14', hood: false },
];

function samplePath(path, cum, s) {
  s = Math.max(0, Math.min(cum[cum.length - 1], s));
  let i = 1;
  while (i < path.length - 1 && cum[i] < s) i++;
  const seg = (cum[i] - cum[i - 1]) || 1, k = (s - cum[i - 1]) / seg;
  const a = path[i - 1], b = path[i];
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dz: b[1] - a[1] };
}

export class StoryWeek2Day1 {
  constructor({ traffic, hud, map, scene, player, camera, city, input, onStoryProgress = null, onReturnFreeDrive = null }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input, onStoryProgress, onReturnFreeDrive });
    this.returnTimer = null;
    this.active = false;
    this.siren = false;
    this.clock = 0;
    this.state = 'idle'; // idle · intro · waiting · boarding · driving · dropoffMsg · done
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.midwayDone = false;
    this.fans = [];
    this.walk = null;
    this.laybyCars = [];

    const decks = traffic.decks;
    this.pickup = curbStopNear(map, decks, STADIUM.hiltonDoor.x, STADIUM.hiltonDoor.z, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: 159.8, z: STADIUM.hiltonDoor.z, ux: 0.016, uz: 1, rx: -1, rz: 0.016 };
    // start north of 520 S Michigan, facing south: the press outside is on the way to the Hilton
    this.origin = { x: STADIUM.busStart.x, z: STADIUM.busStart.z, ux: 0.02, uz: 1 };
    // drop-off is a curb stop on S Special Olympics Dr, beside the stadium and tailgate lot entrance
    this.dest = curbStopNear(map, decks, STADIUM.fanDropoff.x, STADIUM.fanDropoff.z, (e) => /Special Olympics/i.test(e.name ?? ''))
      ?? { x: STADIUM.fanDropoff.x, z: STADIUM.fanDropoff.z };

    this.pickupRing = makeRing(scene, PICKUP_R, '#ffd23f', 'week2-day1-pickup');
    this.dropRing = makeRing(scene, DROP_R, '#3ddc84', 'week2-day1-dropoff');

    // the press outside 520 S Michigan, and the lobby doorway they're watching (as on Day 4)
    this.blockade = buildNewsBlockade(city);
    this.blockade.group.visible = false;
    scene.add(this.blockade.group);
    this.lobby = buildLobbyEntrance(city);
    this.lobby.group.visible = false;
    scene.add(this.lobby.group);
  }

  setPress(on) {
    this.lobby.group.visible = this.blockade.group.visible = on;
    for (const c of this.blockade.colliders) c.off = !on;
  }

  clearLayby() {
    this.restoreLayby();
    this.laybyCars = hideHotelLayby(this.city);
  }

  restoreLayby() {
    restoreHotelLayby(this.city, this.laybyCars);
    this.laybyCars = [];
  }

  clearFans() {
    for (const f of this.fans) {
      this.scene.remove(f.group);
      f.group.traverse?.((o) => o.geometry?.dispose?.());
    }
    this.fans = [];
    this.walk = null;
  }

  /** Spawn the fan group hidden inside the Hilton; they come out only once the bus stops. */
  spawnFans() {
    this.clearFans();
    this.rng = mulberry32(0x51a7f00d);
    const lx = STADIUM.hiltonDoor.x, lz = STADIUM.hiltonDoor.z;
    for (let i = 0; i < FAN_COUNT; i++) {
      const rig = walkingPerson({ ...FAN_OUTFITS[i % FAN_OUTFITS.length], arms: 'down' }, vehicleMaterial());
      // loose crowd inside the lobby: no grid, no fixed lanes
      const x = lx - 0.5 - this.rng() * 1.9, z = lz + (this.rng() - 0.5) * 2.5;
      rig.group.position.set(x, surfaceY(this.city, x, z), z);
      rig.group.visible = false;
      rig.stride(0, 0.42, 0.34);
      rig.group.name = `week2-day1-fan-${i}`;
      this.scene.add(rig.group);
      this.fans.push({
        rig, group: rig.group, homeX: x, homeZ: z,
        speed: 1.6 + this.rng() * 0.8, // m/s, every fan walks at their own (brisk) pace
        delay: this.rng() * 2.4, // s, fans mill about before leaving
        path: null, cum: null, len: 0, done: false,
      });
    }
  }

  /** Give each fan their own route and walking speed for the next walk. */
  startWalk(buildPath, delayFor, speedFor) {
    for (let i = 0; i < this.fans.length; i++) {
      const f = this.fans[i];
      const path = buildPath(f, i);
      const cum = [0];
      for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
      f.path = path; f.cum = cum; f.len = cum[cum.length - 1]; f.done = false;
      f.offAt = cum[Math.min(1, cum.length - 1)]; // distance at which the fan is out of the coach / doorway
      f.off = false;
      f.delay = delayFor(f, i);
      f.speed = speedFor(f, i);
      f.group.visible = false;
    }
    this.allOff = false;
    this.walk = { t: 0 };
  }

  /** Advance every fan along their path; keep them at the end point when `hideAtEnd` is false. */
  advanceWalk(dt, hideAtEnd, onDone, onAllOff = null) {
    const w = this.walk;
    if (!w || !this.fans.length) { this.walk = null; onDone(); return; }
    w.t += dt;
    let done = 0, offCount = 0;
    for (const f of this.fans) {
      if (f.done) {
        done++;
        if (f.len >= f.offAt) f.off = true;
        if (f.off) offCount++;
        continue;
      }
      const elapsed = w.t - f.delay;
      if (elapsed < 0) continue;
      f.group.visible = true;
      const s = Math.min(f.len, elapsed * f.speed);
      if (s >= f.offAt) f.off = true;
      if (f.off) offCount++;
      const p = samplePath(f.path, f.cum, s);
      f.group.position.set(p.x, surfaceY(this.city, p.x, p.z), p.z);
      f.group.rotation.y = Math.atan2(p.dx, p.dz);
      const e = f.rig.ease(s, f.len);
      f.rig.stride(s, 0.42 * e, 0.34 * e, strideAt(f.speed)); // (the stride for their pace: the feet don't slide)
      if (s >= f.len) { f.done = true; done++; if (hideAtEnd) f.group.visible = false; }
    }
    if (onAllOff && !this.allOff && offCount >= this.fans.length) {
      this.allOff = true;
      onAllOff();
    }
    if (done >= this.fans.length) { this.walk = null; onDone(); }
  }

  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.clock = 0;
    this.state = 'intro';
    this.midwayDone = false;
    this.walk = null;
    this.input.cutscene = true;
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke only on Day 2
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(false);
    // the press vans take the hotel layby in front of 520 S Michigan: no guests' cars in it
    this.clearLayby();

    this.setPress(true);
    this.spawnFans();

    const o = this.origin;
    this.player.reset(o.x, o.z, Math.atan2(o.ux, o.uz));
    this.player.vel.set(0, 0);

    if (this.pickupRing) {
      this.pickupRing.position.set(this.pickup.x, groundAt(this.pickup.x, this.pickup.z) + 0.05, this.pickup.z);
      this.pickupRing.visible = true;
    }
    if (this.dropRing) {
      this.dropRing.position.set(this.dest.x, surfaceY(this.city, this.dest.x, this.dest.z) + 0.05, this.dest.z);
      this.dropRing.visible = false;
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
    this.phone?.reset();
    this.clearFans();
    this.setPress(false);
    if (this.pickupRing) this.pickupRing.visible = false;
    if (this.dropRing) this.dropRing.visible = false;
    this.restoreLayby();
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY1_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY1_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      // GPS preview centred on the Hilton
      card = previewCard(this.hud, trig.card, { x: this.pickup.x, z: this.pickup.z }, trig.card.mapRadius ?? 450, [
        { x: this.pickup.x, z: this.pickup.z, color: '#e2574c' },
      ]);
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    this.phone.receive({
      sender, message: trig.message, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE',
      card, onContinue, thread: trig.thread ?? null, revealMs: trig.revealMs,
    });
  }

  /** The tour coach front kerb-side entry door in world coordinates (model local x = -W/2, z = L/2 - 2.4). */
  frontDoorAt() {
    const P = this.player, h = P.heading, fx = Math.sin(h), fz = Math.cos(h);
    const L = P.model.length ?? 12, W = P.model.width ?? 2.55;
    const along = L / 2 - 2.4, side = -W / 2;
    return { x: P.pos.x + fx * along + Math.cos(h) * side, z: P.pos.z + fz * along - Math.sin(h) * side };
  }

  beginBoarding() {
    const P = this.player;
    this.state = 'boarding';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (this.pickupRing) this.pickupRing.visible = false;
    const door = this.frontDoorAt();
    const lx = STADIUM.hiltonDoor.x, lz = STADIUM.hiltonDoor.z;
    const walkOutX = Math.min(door.x - 2.2, this.pickup.x - 4.5);
    const rng = this.rng;
    this.startWalk(
      (f) => [
        [f.homeX, f.homeZ], // inside the lobby, from their own spot in the crowd
        [lx + 0.4 + rng() * 0.9, lz + (rng() - 0.5) * 2.5], // through the doorway, loosely
        [walkOutX - 2.0 + rng() * 4.0, lz + (rng() - 0.5) * 5.0], // scattered across the sidewalk
        [door.x - 1.5 - rng() * 2.5, door.z + (rng() - 0.5) * 4.5], // milling around near the coach
        [door.x - 1.1 + (rng() - 0.5) * 0.8, door.z + (rng() - 0.5) * 1.4], // closing in on the bus door
        [door.x - 0.5 + (rng() - 0.5) * 0.3, door.z + (rng() - 0.5) * 0.4], // at the bus door
      ],
      (f) => f.delay,
      (f) => f.speed,
    );
    this.hudUpdate();
  }

  updateBoarding(dt) {
    this.advanceWalk(dt, true, () => this.beginDriving());
  }

  beginDriving() {
    this.state = 'driving';
    this.input.cutscene = false;
    if (this.dropRing) this.dropRing.visible = true;
    this.hudUpdate();
  }

  beginDropoff() {
    this.state = 'dropoff';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    // fans leave the coach in four groups and walk east towards the tailgate, along S Special Olympics Dr
    const door = this.frontDoorAt();
    const P = this.player, h = P.heading;
    const sideX = -Math.cos(h), sideZ = Math.sin(h); // the coach's door side, out from the bus
    const frontX = P.pos.x + Math.sin(h) * ((P.model.length ?? 12) / 2 + 2.5);
    const rng = this.rng;
    const perGroup = Math.ceil(this.fans.length / DROP_GROUPS.length);
    this.startWalk(
      (f, i) => {
        const t = DROP_GROUPS[i % DROP_GROUPS.length];
        return [
          [door.x - 0.5 + (rng() - 0.5) * 0.4, door.z + (rng() - 0.5) * 0.5], // off the coach
          [door.x + sideX * (2.0 + rng() * 1.2), door.z + sideZ * (2.0 + rng() * 1.2)], // step clear of the coach
          [Math.max(door.x, frontX) + 6 + rng() * 5, 2040 + (rng() - 0.5) * 4], // east along S Special Olympics Dr toward the ramp
          [734 + rng() * 8, 2040 + (rng() - 0.5) * 5], // up the ramp into the lot
          [752 + rng() * 8, 2040 + (rng() - 0.5) * 6], // through the lot entrance
          [t.x + (rng() - 0.5) * 3.0, t.z + (rng() - 0.5) * 3.0], // their part of the tailgate
        ];
      },
      (f, i) => Math.floor(i / perGroup) * 1.8 + rng() * 0.5, // groups leave one after another
      () => 1.6 + rng() * 0.8,
    );
    this.hudUpdate();
  }

  updateDropoffWalk(dt) {
    // the final text message opens as soon as every fan is out of the coach; the fans keep walking to the tailgate
    this.advanceWalk(
      dt, false,
      () => { if (this.state === 'dropoff') this.showDropoffMessage(); },
      () => { if (this.state === 'dropoff') this.showDropoffMessage(); },
    );
  }

  showDropoffMessage() {
    this.state = 'dropoffMsg';
    this.hudUpdate();
    this.phoneTrigger('end', {
      onContinue: () => {
        if (!this.active || this.state !== 'dropoffMsg') return;
        this.input.cutscene = false;
        this.finishDay();
      },
    });
  }

  finishDay() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    storeWeekDayProgress(WEEK_ID, completeWeekDay(loadWeekDayProgress(WEEK_ID), WEEK_ID, DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 1 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200);
  }

  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    if (this.state === 'waiting' || this.state === 'intro') this.blockade.update(dt); // the press cameras flash as the coach goes by
    const P = this.player, speed = Math.abs(P.speed);
    if (this.pickupRing?.visible) this.pickupRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
    if (this.dropRing?.visible) this.dropRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    if (this.state === 'waiting') {
      if (Math.hypot(P.pos.x - this.pickup.x, P.pos.z - this.pickup.z) < PICKUP_R && speed < SLOW) this.beginBoarding();
    } else if (this.state === 'boarding') {
      this.updateBoarding(dt);
    } else if (this.state === 'dropoff' || this.state === 'dropoffMsg' || this.state === 'done') {
      // keep the fans walking to the tailgate even after the final message is closed
      this.updateDropoffWalk(dt);
    } else if (this.state === 'driving') {
      if (!this.midwayDone && Math.hypot(P.pos.x - this.dest.x, P.pos.z - this.dest.z) < MIDWAY_DIST) {
        this.midwayDone = true;
        this.phoneTrigger('midway');
      }
      if (Math.hypot(P.pos.x - this.dest.x, P.pos.z - this.dest.z) < DROP_R && speed < SLOW) this.beginDropoff();
    }
    this.hudUpdate();
  }

  gps() {
    if (!this.active) return null;
    if (this.state === 'intro' || this.state === 'waiting' || this.state === 'boarding') return { x: this.pickup.x, z: this.pickup.z };
    if (this.state === 'driving' || this.state === 'dropoff' || this.state === 'dropoffMsg') return { x: this.dest.x, z: this.dest.z };
    return null;
  }

  onTask() {
    return this.active && this.state === 'driving';
  }

  target() {
    if (!this.active) return null;
    if (this.state === 'intro' || this.state === 'waiting') return { x: this.pickup.x, z: this.pickup.z, kind: 'fare' };
    if (this.state === 'boarding' || this.state === 'driving' || this.state === 'dropoff' || this.state === 'dropoffMsg') return { x: this.dest.x, z: this.dest.z, kind: 'dropoff' };
    return null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'done') this.hud.setMission({ timer: 'DAY 1 COMPLETE' });
    else if (this.state !== 'idle') this.hud.setMission({ timer: 'The Rookie', tank: 'Day 1' });
  }
}
