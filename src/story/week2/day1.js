// day1.js — Week 2, Day 1 (Tour Coach: Game-Day Fan Shuttle from 520 S Michigan).
// Uses the Dave Matthews Band easter-egg tour coach from Orleans St (shared src/tour-coach.js) and the
// standard heavy-bus handling (no custom bus controller).
// Pull into the cleared 520 S Michigan hotel layby pickup zone: a group of fans comes out of the building
// lobby and walks aboard, filling the coach. Then drive them to the S Special Olympics Dr drop-off beside
// the stadium tailgate at a relaxed pre-game pace. The HUD is the standard driving HUD only (no comfort
// gauge, no kickoff countdown).
import { SLAB_H } from '../../mapData.js';
import { groundAt } from '../../terrain.js';
import { vehicleMaterial } from '../../materials.js';
import { walkingPerson } from '../../easter-eggs.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY1_PHONE_SCRIPT } from './day1-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildLobbyEntrance } from './stadium.js';
import { makeRing, curbStopNear, mph, previewCard, hideHotelLayby, restoreHotelLayby } from './common.js';

const DAY_ID = 'w2-d1';
const WEEK_ID = 'week-2';
const PICKUP_R = 13; // m: pull up near the fan group at 520 S Michigan
const DROP_R = 14; // m: stop inside the S Special Olympics Dr drop-off ring beside the stadium tailgate
const SLOW = mph(5); // 5 mph in m/s
const MIDWAY_DIST = 470; // m from the stadium tailgate when the mid-drive banner fires
const WALK_SPEED = 3.2; // m/s: fans coming out of the lobby and climbing aboard
const FAN_COUNT = 8;
const FAN_TOPS = ['#14264a', '#f27a24', '#1b3160', '#e86a1c'];
const FAN_SKINS = ['#e7b48f', '#8b5a3c', '#c98e69', '#6b4630'];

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
    this.board = null;
    this.laybyCars = [];

    const decks = traffic.decks;
    this.pickup = curbStopNear(map, decks, 157.5, STADIUM.pickup520.z, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.pickup520.x, z: STADIUM.pickup520.z, ux: 0.015, uz: 1, rx: -1, rz: 0.015 };
    // start a block north on S Michigan Ave, facing south toward 520 S Michigan
    this.origin = curbStopNear(map, decks, this.pickup.x, this.pickup.z - 90, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.busStart.x, z: STADIUM.busStart.z, ux: this.pickup.ux, uz: this.pickup.uz };
    // drop-off is a curb stop on S Special Olympics Dr, beside the stadium and tailgate lot entrance
    this.dest = curbStopNear(map, decks, STADIUM.fanDropoff.x, STADIUM.fanDropoff.z, (e) => /Special Olympics/i.test(e.name ?? ''))
      ?? { x: STADIUM.fanDropoff.x, z: STADIUM.fanDropoff.z };

    this.pickupRing = makeRing(scene, PICKUP_R, '#ffd23f', 'week2-day1-pickup');
    this.dropRing = makeRing(scene, DROP_R, '#3ddc84', 'week2-day1-dropoff');

    // the real 520 S Michigan lobby doorway the fans walk out of
    this.lobby = buildLobbyEntrance(city);
    this.lobby.group.visible = false;
    scene.add(this.lobby.group);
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
  }

  /** Spawn the fan group hidden inside the 520 S Michigan building; they come out only once the bus stops. */
  spawnFans() {
    this.clearFans();
    const lx = STADIUM.lobby520.x, lz = STADIUM.lobby520.z;
    for (let i = 0; i < FAN_COUNT; i++) {
      const rig = walkingPerson({
        coat: FAN_TOPS[i % FAN_TOPS.length], legs: '#262a36', shoes: '#1a1b22', hood: true,
        skin: FAN_SKINS[i % FAN_SKINS.length], hair: '#2a1d16', arms: 'down',
      }, vehicleMaterial());
      const x = lx - 1.1, z = lz + (i - (FAN_COUNT - 1) / 2) * 0.42;
      rig.group.position.set(x, surfaceY(this.city, x, z), z);
      rig.group.visible = false;
      rig.stride(0, 0.42, 0.34);
      rig.group.name = `week2-day1-fan-${i}`;
      this.scene.add(rig.group);
      this.fans.push({ rig, group: rig.group, delay: i * 0.34, path: null, cum: null, len: 0, done: false });
    }
  }

  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.clock = 0;
    this.state = 'intro';
    this.midwayDone = false;
    this.board = null;
    this.input.cutscene = true;
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke only on Day 2
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(false);
    // keep the Congress Plaza Hotel layby in front of 520 S Michigan empty for the coach pickup
    this.clearLayby();

    this.lobby.group.visible = true;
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
    this.lobby.group.visible = false;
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
      // GPS preview centred on 520 S Michigan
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
    const lx = STADIUM.lobby520.x, lz = STADIUM.lobby520.z;
    for (let i = 0; i < this.fans.length; i++) {
      const f = this.fans[i];
      const zOff = (i - (this.fans.length - 1) / 2) * 0.5;
      const path = [
        [lx - 1.1, lz + zOff * 0.8], // inside the lobby
        [lx + 0.35, lz + zOff * 0.9], // through the doorway
        [Math.min(door.x - 2.2, this.pickup.x - 4.5), door.z + zOff], // out on the sidewalk
        [door.x - 0.55, door.z + zOff * 0.18], // at the bus door
      ];
      const cum = [0];
      for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
      f.path = path; f.cum = cum; f.len = cum[cum.length - 1]; f.done = false;
      f.group.visible = false;
    }
    this.board = { t: 0 };
    this.hudUpdate();
  }

  updateBoarding(dt) {
    const b = this.board;
    if (!b || !this.fans.length) { this.board = null; this.beginDriving(); return; }
    b.t += dt;
    let done = 0;
    for (const f of this.fans) {
      if (f.done) { done++; continue; }
      const elapsed = b.t - f.delay;
      if (elapsed < 0) continue;
      f.group.visible = true;
      const s = Math.min(f.len, elapsed * WALK_SPEED);
      const p = samplePath(f.path, f.cum, s);
      const x = p.x, z = p.z;
      f.group.position.set(x, surfaceY(this.city, x, z), z);
      f.group.rotation.y = Math.atan2(p.dx, p.dz);
      f.rig.stride(s, 0.42, 0.34);
      if (s >= f.len) { f.done = true; f.group.visible = false; done++; }
    }
    if (done >= this.fans.length) {
      this.board = null;
      this.beginDriving();
    }
  }

  beginDriving() {
    this.state = 'driving';
    this.input.cutscene = false;
    if (this.dropRing) this.dropRing.visible = true;
    this.hudUpdate();
  }

  beginDropoff() {
    this.state = 'dropoffMsg';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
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
    const P = this.player, speed = Math.abs(P.speed);
    if (this.pickupRing?.visible) this.pickupRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
    if (this.dropRing?.visible) this.dropRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    if (this.state === 'waiting') {
      if (Math.hypot(P.pos.x - this.pickup.x, P.pos.z - this.pickup.z) < PICKUP_R && speed < SLOW) this.beginBoarding();
    } else if (this.state === 'boarding') {
      this.updateBoarding(dt);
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
    if (this.state === 'driving' || this.state === 'dropoffMsg') return { x: this.dest.x, z: this.dest.z };
    return null;
  }

  onTask() {
    return this.active && this.state === 'driving';
  }

  target() {
    if (!this.active) return null;
    if (this.state === 'intro' || this.state === 'waiting') return { x: this.pickup.x, z: this.pickup.z, kind: 'fare' };
    if (this.state === 'boarding' || this.state === 'driving' || this.state === 'dropoffMsg') return { x: this.dest.x, z: this.dest.z, kind: 'dropoff' };
    return null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'done') this.hud.setMission({ timer: 'DAY 1 COMPLETE' });
    else if (this.state !== 'idle') this.hud.setMission({ timer: 'The Rookie', tank: 'Day 1' });
  }
}
