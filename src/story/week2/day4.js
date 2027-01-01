// day4.js — Week 2, Day 4 (Taxi: Dwayne Nelson VIP Pickup from 520 S Michigan).
// Taxi Dispatch VIP fare: Dwayne Nelson (casual hoodie) waits outside 520 S Michigan Ave. Pull up under
// 5 mph and he climbs in; his banner fires as he boards. A tight timer starts for the run to the
// separate Players' / VIP side gate on the stadium's west wall (away from the fan entrance). A second
// Dwayne banner fires on the stadium approach; his full-screen drop-off message completes Day 4: he gets out and walks in through the gate's doors under the card.
import { groundAt } from '../../terrain.js';
import { createDwayne } from '../characters/index.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY4_PHONE_SCRIPT } from './day4-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildLobbyEntrance, buildBackDoor, buildPlayersGate } from './stadium.js';
import { buildNewsBlockade } from './news-van.js';
import { ease, makeRing, curbStopNear, mph, previewCard, mmss, hideHotelLayby, restoreHotelLayby } from './common.js';

const DAY_ID = 'w2-d4';
const WEEK_ID = 'week-2';
const PICKUP_R = 9; // m: stop in the pickup marker at 520 S Michigan (front, then the back alley)
const DROP_R = 12; // m: stop inside the Players' / VIP side gate ring
const SLOW = mph(5); // 5 mph in m/s
const WALK_SPEED = 2.8; // m/s: Dwayne walking to the cab
const GATE_SPEED = 2.4; // m/s: Dwayne from the cab to the gate's doors
const MIDWAY_DIST = 470; // m from the players' gate when Dwayne's mid-drive banner fires
const TIME_LIMIT = 72; // s: tight pre-game arrival timer once Dwayne is in the cab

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
    this.rerouted = false;

    const decks = traffic.decks;
    // the front entrance pickup at 520 S Michigan (blocked at the start by the media blockade)
    this.frontPickup = curbStopNear(map, decks, 157.5, STADIUM.pickup520.z, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.pickup520.x, z: STADIUM.pickup520.z, ux: 0.015, uz: 1, rx: -1, rz: 0.015 };
    this.pickup = this.frontPickup;
    this.alleyPickup = { x: STADIUM.alley520.x, z: STADIUM.alley520.z };
    // start a block north on S Michigan Ave, facing south toward 520 S Michigan
    this.origin = curbStopNear(map, decks, this.frontPickup.x, this.frontPickup.z - 90, (e) => /S Michigan Ave/i.test(e.name ?? ''))
      ?? { x: STADIUM.taxiStart.x, z: STADIUM.taxiStart.z, ux: this.frontPickup.ux, uz: this.frontPickup.uz };
    // separate Players' / VIP side gate on the stadium's west wall, away from the main fan entrance
    this.dest = { x: STADIUM.vipEntrance.x, z: STADIUM.vipEntrance.z };
    // Dwayne comes out of the back (alley) doorway when the taxi reaches the rerouted marker
    this.dwayneSpot = { x: STADIUM.backDoor520.x - 0.15, z: STADIUM.backDoor520.z };

    this.pickupRing = makeRing(scene, PICKUP_R, '#ffd23f', 'week2-day4-pickup');
    this.dropRing = makeRing(scene, DROP_R, '#3ddc84', 'week2-day4-dropoff');

    // the real 520 S Michigan lobby doorway, its alley back door, and the Players' / VIP side gate
    this.lobby = buildLobbyEntrance(city);
    this.lobby.group.visible = false;
    scene.add(this.lobby.group);
    this.backDoor = buildBackDoor(city);
    this.backDoor.group.visible = false;
    scene.add(this.backDoor.group);
    this.blockade = buildNewsBlockade(city);
    this.blockade.group.visible = false;
    scene.add(this.blockade.group);
    this.gate = buildPlayersGate(city);
    this.gate.group.visible = false;
    scene.add(this.gate.group);
  }

  setBlockade(on) {
    for (const c of this.blockade?.colliders ?? []) c.off = !on;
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
    this.walk = this.gateWalk = null;
    this.arcade = null;
    this.rerouted = false;
    this.pickup = this.frontPickup;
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
    this.backDoor.group.visible = false;
    this.gate.group.visible = true;
    this.blockade.group.visible = true;
    this.setBlockade(true);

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

    // Dwayne stays inside the hotel until the taxi reaches the back-alley marker
    this.removeDwayne();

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
    this.backDoor.group.visible = false;
    this.gate.group.visible = false;
    this.blockade.group.visible = false;
    this.setBlockade(false);
    this.rerouted = false;
    this.pickup = this.frontPickup;
    if (this.pickupRing) this.pickupRing.visible = false;
    if (this.dropRing) this.dropRing.visible = false;
    this.arcade = null;
    this.restoreLayby();
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    this.walk = this.gateWalk = null;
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
    const contacts = WEEK2_DAY4_PHONE_SCRIPT.contacts;
    const messages = trig.messages
      ? trig.messages.map((m) => (typeof m === 'string' ? m : {
        ...m,
        sender: typeof m.sender === 'string' ? (contacts[m.sender] ?? { name: m.sender }) : m.sender,
      }))
      : null;
    this.phone.receive({
      sender, message: trig.message, messages, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE',
      card, onContinue, thread: trig.thread ?? null, revealMs: trig.revealMs,
    });
  }

  /** Stopped at the blocked front entrance: the alley reroute texts open and the pickup marker moves. */
  beginReroute() {
    if (this.rerouted) return;
    this.rerouted = true;
    this.pickup = this.alleyPickup;
    if (this.pickupRing) {
      this.pickupRing.position.set(this.pickup.x, surfaceY(this.city, this.pickup.x, this.pickup.z) + 0.05, this.pickup.z);
      this.pickupRing.visible = true;
    }
    this.backDoor.group.visible = true;
    // full-screen phone: you text from outside, then Dwayne sends the alley reroute; hold the cab
    this.input.cutscene = true;
    this.phoneTrigger('reroute', {
      onContinue: () => {
        if (!this.active || this.state !== 'waiting') return;
        this.input.cutscene = false;
      },
    });
  }

  /** The taxi has pulled into the alley marker: Dwayne comes out the back door and walks to the cab. */
  beginAlleyPickup() {
    this.removeDwayne();
    const d = (this.dwayne = createDwayne({ variant: 'casual' }));
    d.setState('idleWalk');
    const y = surfaceY(this.city, this.dwayneSpot.x, this.dwayneSpot.z);
    d.group.position.set(this.dwayneSpot.x, y, this.dwayneSpot.z);
    d.group.rotation.y = Math.atan2(this.player.pos.x - this.dwayneSpot.x, this.player.pos.z - this.dwayneSpot.z);
    d.update(0, 0);
    d.group.name = 'week2-dwayne-casual';
    this.scene.add(d.group);
    this.beginBoarding();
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

  /** Dwayne is in the cab: start the arrival timer, show his banner, then head for the VIP gate. */
  boardDwayne() {
    this.state = 'driving';
    this.input.cutscene = false;
    if (this.dropRing) this.dropRing.visible = true;
    this.arcade = { timeLeft: TIME_LIMIT, finished: false };
    this.phoneTrigger('pickup');
    this.hudUpdate();
  }

  /** Count down the arrival timer. No bonus time or points of any kind. */
  updateArcade(dt) {
    const A = this.arcade;
    if (!A || A.finished) return;
    A.timeLeft -= dt;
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
    this.input.cutscene = true; // the cab waits while Dwayne walks in
    this.player.vel.set(0, 0);
    const walkT = this.startGateWalk();
    if (this.arcade) this.arcade.finished = true;
    storeWeekDayProgress(WEEK_ID, completeWeekDay(loadWeekDayProgress(WEEK_ID), WEEK_ID, DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 4 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, Math.max(4200, (walkT + 0.9) * 1000));
  }

  /** Out of the cab on the stadium side, and across to the players' gate. Returns how long it takes (s). */
  startGateWalk() {
    const d = this.dwayne, P = this.player, g = STADIUM.vipGate;
    if (!d) return 0;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (g.x - P.pos.x) * fz - (g.z - P.pos.z) * fx >= 0 ? 1 : -1;
    const door = this.doorAt(side), half = P.half ?? 2.3;
    const pts = [door];
    // the gate off past the nose or the tail: clear of the cab's corner first
    const along = (g.x - door[0]) * fx + (g.z - door[1]) * fz, out = (g.x - door[0]) * fz * side - (g.z - door[1]) * fx * side;
    if (Math.abs(along) > half && out < 1.2) pts.push([door[0] + fx * Math.sign(along) * (half + 0.8), door[1] + fz * Math.sign(along) * (half + 0.8)]);
    pts.push([g.x - 1.6, g.z], [g.x + 0.3, g.z]); // square to the doors, and in
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.gateWalk = { pts, cum, s: 0 };
    d.setState('idleWalk');
    d.group.visible = true;
    this.updateGateWalk(0);
    return cum[cum.length - 1] / GATE_SPEED;
  }

  updateGateWalk(dt) {
    const w = this.gateWalk, d = this.dwayne;
    if (!w || !d) return;
    const len = w.cum[w.cum.length - 1];
    w.s = Math.min(len, w.s + GATE_SPEED * dt);
    let i = 1;
    while (i < w.pts.length - 1 && w.cum[i] < w.s) i++;
    const a = w.pts[i - 1], b = w.pts[i], k = (w.s - w.cum[i - 1]) / (w.cum[i] - w.cum[i - 1] || 1);
    const x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k, yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    d.group.position.set(x, surfaceY(this.city, x, z), z);
    const r = d.group.rotation;
    r.y = dt ? r.y + Math.atan2(Math.sin(yaw - r.y), Math.cos(yaw - r.y)) * Math.min(1, dt * 8) : yaw; // (round the turns)
    d.update(dt, GATE_SPEED);
    if (w.s >= len) { d.group.visible = false; this.gateWalk = null; } // in through the doors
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
    if (this.blockade.group.visible) this.blockade.update?.(dt); // press cameras flash outside the hotel
    const P = this.player, speed = Math.abs(P.speed);
    if (this.pickupRing?.visible) this.pickupRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
    if (this.dropRing?.visible) this.dropRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    if (this.state === 'waiting') {
      this.dwayne?.update(dt, 0);
      if (!this.rerouted) {
        // wait until the taxi has stopped in the front pickup area before opening the phone
        if (Math.hypot(P.pos.x - this.frontPickup.x, P.pos.z - this.frontPickup.z) < PICKUP_R && speed < SLOW) this.beginReroute();
      } else if (Math.hypot(P.pos.x - this.pickup.x, P.pos.z - this.pickup.z) < PICKUP_R && speed < SLOW) {
        this.beginAlleyPickup();
      }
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
    } else if (this.state === 'done') {
      this.updateGateWalk(dt);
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
      this.hud.setMission({ timer: 'DAY 4 COMPLETE' });
    } else if (this.state === 'failed') {
      this.hud.setMission({ timer: 'TIME UP', tank: 'Day 4' });
    } else if (this.state === 'driving' && this.arcade) {
      this.hud.setMission({
        timer: mmss(this.arcade.timeLeft), urgent: this.arcade.timeLeft <= 15,
      });
    } else if (this.state !== 'idle') {
      this.hud.setMission({ timer: 'The Rookie', tank: 'Day 4' });
    }
  }
}
