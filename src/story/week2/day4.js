// day4.js — Week 2, Day 4 (Taxi: Dwayne Nelson VIP Pickup from 520 S Michigan).
// Taxi Dispatch VIP fare: Dwayne Nelson (casual hoodie) waits outside 520 S Michigan Ave. Pull up under
// 5 mph and he climbs in; his banner fires as he boards. A tight arcade timer starts for the run to the
// separate Players' / VIP side gate on the stadium's west wall (away from the fan entrance). Near misses,
// drifts, and fast alley / side-street shortcuts add score and bonus time. A second Dwayne banner fires on
// the stadium approach; his full-screen drop-off message completes Day 4.
import { groundAt } from '../../terrain.js';
import { createDwayne } from '../characters/index.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY4_PHONE_SCRIPT } from './day4-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildLobbyEntrance, buildPlayersGate } from './stadium.js';
import { ease, makeRing, curbStopNear, mph, previewCard, mmss, hideHotelLayby, restoreHotelLayby } from './common.js';

const DAY_ID = 'w2-d4';
const WEEK_ID = 'week-2';
const PICKUP_R = 9; // m: pull up near Dwayne outside 520 S Michigan
const DROP_R = 12; // m: stop inside the Players' / VIP side gate ring
const SLOW = mph(5); // 5 mph in m/s
const WALK_SPEED = 2.8; // m/s: Dwayne walking to the cab
const MIDWAY_DIST = 470; // m from the players' gate when Dwayne's mid-drive banner fires
const TIME_LIMIT = 72; // s: tight pre-game arrival timer once Dwayne is in the cab
const TIME_CAP = 150; // s: bonus time never builds past this
const NEAR_SPEED = 12; // m/s: fast enough for a near miss to count
const NEAR_SCORE = 150, NEAR_TIME = 1.2, NEAR_COOLDOWN = 4; // s before the same car can score again
const DRIFT_STEP = 0.8, DRIFT_SCORE = 120, DRIFT_TIME = 0.55; // s of drift per bonus
const SIDE_STEP = 1.0, SIDE_SCORE = 100, SIDE_TIME = 0.65; // s of fast side-street / alley driving per bonus

export class StoryWeek2Day4 {
  constructor({ traffic, hud, map, scene, player, camera, city, input, onStoryProgress = null, onReturnFreeDrive = null }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input, onStoryProgress, onReturnFreeDrive });
    this.returnTimer = null;
    this.active = false;
    this.siren = false;
    this.clock = 0;
    this.state = 'idle'; // idle · intro · waiting · boarding · driving · dropoffMsg · failed · done
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.midwayDone = false;
    this.dwayne = null;
    this.walk = null;
    this.arcade = null;
    this.laybyCars = [];

    const decks = traffic.decks;
    this.pickup = curbStopNear(map, decks, 157.5, STADIUM.pickup520.z, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.pickup520.x, z: STADIUM.pickup520.z, ux: 0.015, uz: 1, rx: -1, rz: 0.015 };
    // start a block north on S Michigan Ave, facing south toward 520 S Michigan
    this.origin = curbStopNear(map, decks, this.pickup.x, this.pickup.z - 90, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.taxiStart.x, z: STADIUM.taxiStart.z, ux: this.pickup.ux, uz: this.pickup.uz };
    // separate Players' / VIP side gate on the stadium's west wall, away from the main fan entrance
    this.dest = { x: STADIUM.vipEntrance.x, z: STADIUM.vipEntrance.z };
    this.dwayneSpot = { x: STADIUM.lobby520.x + 2.6, z: STADIUM.lobby520.z + 0.1 };

    this.pickupRing = makeRing(scene, PICKUP_R, '#ffd23f', 'week2-day4-pickup');
    this.dropRing = makeRing(scene, DROP_R, '#3ddc84', 'week2-day4-dropoff');

    // the real 520 S Michigan lobby doorway and the clean, flush Players' / VIP side gate
    this.lobby = buildLobbyEntrance(city);
    this.lobby.group.visible = false;
    scene.add(this.lobby.group);
    this.gate = buildPlayersGate(city);
    this.gate.group.visible = false;
    scene.add(this.gate.group);
  }

  clearLayby() {
    this.restoreLayby();
    this.laybyCars = hideHotelLayby(this.city);
  }

  restoreLayby() {
    restoreHotelLayby(this.city, this.laybyCars);
    this.laybyCars = [];
  }

  removeDwayne() {
    if (this.dwayne) {
      this.scene.remove(this.dwayne.group);
      this.dwayne.dispose?.();
      this.dwayne = null;
    }
  }

  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.clock = 0;
    this.midwayDone = false;
    this.walk = null;
    this.arcade = null;
    this.state = 'intro';
    this.input.cutscene = true;
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke only on Day 2
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(false);
    // keep the Congress Plaza Hotel layby in front of 520 S Michigan empty for Dwayne's pickup
    this.clearLayby();

    this.lobby.group.visible = true;
    this.gate.group.visible = true;

    // taxi starts on S Michigan Ave north of 520, facing south toward the pickup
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

    this.removeDwayne();
    const d = (this.dwayne = createDwayne({ variant: 'casual' }));
    d.setState('idleWalk');
    const y = surfaceY(this.city, this.dwayneSpot.x, this.dwayneSpot.z);
    d.group.position.set(this.dwayneSpot.x, y, this.dwayneSpot.z);
    d.group.rotation.y = Math.atan2(this.pickup.x - this.dwayneSpot.x, this.pickup.z - this.dwayneSpot.z);
    d.update(0, 0);
    d.group.name = 'week2-dwayne-casual';
    this.scene.add(d.group);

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
    this.removeDwayne();
    this.lobby.group.visible = false;
    this.gate.group.visible = false;
    if (this.pickupRing) this.pickupRing.visible = false;
    if (this.dropRing) this.dropRing.visible = false;
    this.arcade = null;
    this.restoreLayby();
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    this.walk = null;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY4_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY4_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      // GPS preview showing 520 S Michigan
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

  doorAt(side) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), half = (P.model.width ?? 2.2) / 2 + 0.45;
    return [P.pos.x + fz * side * half - fx * 0.3, P.pos.z - fx * side * half - fz * 0.3];
  }

  beginBoarding() {
    const P = this.player, d = this.dwayne;
    if (!d) { this.beginDriving(); return; }
    this.state = 'boarding';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (this.pickupRing) this.pickupRing.visible = false;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (d.group.position.x - P.pos.x) * fz - (d.group.position.z - P.pos.z) * fx >= 0 ? 1 : -1;
    const to = this.doorAt(side);
    const from = [d.group.position.x, d.group.position.z];
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    this.walk = { from, to, t: 0, len, dur: Math.max(0.45, len / WALK_SPEED) };
    this.hudUpdate();
  }

  updateWalk(dt) {
    const w = this.walk, d = this.dwayne;
    if (!w || !d) { this.boardDwayne(); return; }
    w.t = Math.min(1, w.t + dt / (w.dur || 1));
    const k = ease(w.t), x = w.from[0] + (w.to[0] - w.from[0]) * k, z = w.from[1] + (w.to[1] - w.from[1]) * k;
    d.group.position.set(x, surfaceY(this.city, x, z), z);
    d.group.rotation.y = Math.atan2(w.to[0] - w.from[0], w.to[1] - w.from[1]);
    d.update(dt, w.len / (w.dur || 1));
    if (w.t < 1) return;
    d.group.visible = false;
    this.walk = null;
    this.boardDwayne();
  }

  /** Dwayne is in the cab: start the arcade timer, show his banner, then head for the VIP gate. */
  boardDwayne() {
    this.state = 'driving';
    this.input.cutscene = false;
    if (this.dropRing) this.dropRing.visible = true;
    this.arcade = {
      timeLeft: TIME_LIMIT, score: 0, drift: 0, side: 0, sideEdge: null, sideT: 0,
      near: new Map(), lastToast: {}, finished: false,
    };
    this.phoneTrigger('pickup');
    this.hudUpdate();
  }

  // --- arcade scoring: near misses, drifts, side-street shortcuts --------------------------------------
  arcadeBonus(type, label, score, time) {
    const A = this.arcade;
    if (!A || A.finished) return;
    A.score += score;
    A.timeLeft = Math.min(TIME_CAP, A.timeLeft + time);
    const wait = type === 'near' ? 0.4 : 1.25;
    if (this.clock - (A.lastToast[type] ?? -9) < wait) return;
    A.lastToast[type] = this.clock;
    this.hud.toast(`${label} +${score} · +${time.toFixed(1)}s`, 1400, 'caught');
  }

  nearestRoadEdge(x, z) {
    let best = null, bd = 16 * 16;
    for (const e of this.map.edges) {
      if (!e.pts || e.pts.length < 2) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1], b = e.pts[i];
        const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
        const px = a[0] + dx * t, pz = a[1] + dz * t;
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 < bd) { bd = d2; best = e; }
      }
    }
    return best;
  }

  isSideStreet(e) {
    if (!e) return false;
    if (e.cls === 'motorway' || e.cls === 'motorway_link' || e.cls === 'trunk' || e.cls === 'trunk_link') return false;
    if (e.minor) return true; // alley / service lane
    if (e.cls === 'tertiary' || e.cls === 'residential' || e.cls === 'living_street' || e.cls === 'unclassified' || e.cls === 'service') return true;
    return (e.w ?? 99) <= 10; // narrow side street
  }

  updateArcade(dt) {
    const A = this.arcade, P = this.player;
    if (!A || A.finished) return;
    A.timeLeft -= dt;
    const sp = Math.abs(P.speed ?? 0);

    // near misses: pass close to moving traffic at speed without touching it
    if (sp > NEAR_SPEED) {
      for (const car of this.traffic.cars ?? []) {
        if (!car || car.parked || car.knock || !car.model?.root?.visible) continue;
        if (Math.abs(car.speed ?? 0) < 3) continue;
        const d = Math.hypot(car.pos.x - P.pos.x, car.pos.z - P.pos.z);
        const clearance = (P.model.width + (car.model?.width ?? 2.2)) / 2 + 2.0;
        if (d > clearance || d < 2.0) continue;
        if (P.impact > 0.2) continue; // contact is not a near miss
        if (this.clock - (A.near.get(car) ?? -99) < NEAR_COOLDOWN) continue;
        A.near.set(car, this.clock);
        this.arcadeBonus('near', 'NEAR MISS', NEAR_SCORE, NEAR_TIME);
      }
    }

    // drifts / slides at speed
    if ((P.drifting || Math.abs(P.slip ?? 0) > 3.5) && sp > 8) {
      A.drift += dt;
      while (A.drift >= DRIFT_STEP) {
        A.drift -= DRIFT_STEP;
        this.arcadeBonus('drift', 'DRIFT', DRIFT_SCORE, DRIFT_TIME);
      }
    } else A.drift = 0;

    // fast alley / side-street shortcuts
    if ((A.sideT = (A.sideT ?? 0) - dt) <= 0) {
      A.sideT = 0.2;
      A.sideEdge = this.nearestRoadEdge(P.pos.x, P.pos.z);
    }
    if (this.isSideStreet(A.sideEdge) && sp > NEAR_SPEED) {
      A.side += dt;
      while (A.side >= SIDE_STEP) {
        A.side -= SIDE_STEP;
        this.arcadeBonus('shortcut', 'SHORTCUT', SIDE_SCORE, SIDE_TIME);
      }
    } else A.side = 0;
  }

  beginDropoff() {
    this.state = 'dropoffMsg';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    if (this.arcade) this.arcade.finished = true;
    this.hudUpdate();
    this.phoneTrigger('dropoff', {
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
    if (this.dwayne) this.dwayne.group.visible = false;
    if (this.arcade) this.arcade.finished = true;
    storeWeekDayProgress(WEEK_ID, completeWeekDay(loadWeekDayProgress(WEEK_ID), WEEK_ID, DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 4 COMPLETE', this.arcade ? [`SCORE ${this.arcade.score}`] : [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200);
  }

  failDay() {
    if (this.state !== 'driving') return;
    this.state = 'failed';
    if (this.arcade) this.arcade.finished = true;
    this.input.cutscene = true;
    this.phone?.reset();
    this.player.vel.set(0, 0);
    if (this.dropRing) this.dropRing.visible = false;
    this.hud.card("TIME'S UP", ['Dwayne missed team warmups'], 4800);
    this.hud.cue('fail');
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'failed') this.onReturnFreeDrive?.();
    }, 4800);
  }

  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    const P = this.player, speed = Math.abs(P.speed);
    if (this.pickupRing?.visible) this.pickupRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
    if (this.dropRing?.visible) this.dropRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    if (this.state === 'waiting') {
      this.dwayne?.update(dt, 0);
      if (Math.hypot(P.pos.x - this.pickup.x, P.pos.z - this.pickup.z) < PICKUP_R && speed < SLOW) this.beginBoarding();
    } else if (this.state === 'boarding') {
      this.updateWalk(dt);
    } else if (this.state === 'driving') {
      this.updateArcade(dt);
      if (this.state !== 'driving') { this.hudUpdate(); return; }
      if (this.arcade && this.arcade.timeLeft <= 0) { this.failDay(); this.hudUpdate(); return; }
      if (!this.midwayDone && Math.hypot(P.pos.x - this.dest.x, P.pos.z - this.dest.z) < MIDWAY_DIST) {
        this.midwayDone = true;
        this.phoneTrigger('midway');
      }
      if (Math.hypot(P.pos.x - this.dest.x, P.pos.z - this.dest.z) < DROP_R && speed < SLOW) this.beginDropoff();
    } else if (this.state === 'failed') {
      this.player.vel.set(0, 0);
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
    if (this.state === 'done') {
      this.hud.setMission({ timer: 'DAY 4 COMPLETE', tank: this.arcade ? `SCORE ${this.arcade.score}` : null });
    } else if (this.state === 'failed') {
      this.hud.setMission({ timer: 'TIME UP', tank: 'Day 4' });
    } else if (this.state === 'driving' && this.arcade) {
      this.hud.setMission({
        timer: mmss(this.arcade.timeLeft), urgent: this.arcade.timeLeft <= 15,
        tank: `SCORE ${this.arcade.score}`, stack: true,
      });
    } else if (this.state !== 'idle') {
      this.hud.setMission({ timer: 'The Rookie', tank: 'Day 4' });
    }
  }
}
