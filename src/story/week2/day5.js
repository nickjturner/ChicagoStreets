// day5.js — Week 2, Day 5 (Ambulance: Dwayne Nelson Stretcher Transport), built on Medevac.
//
// Reuses Medevac's EMT loading/unloading sequences, Star of Life beacon, doors, patient stability HUD
// and hospital bays, with a Day 5 pickup: the players' gate on the stadium's west side, where Day 4 dropped him
// off. Dwayne (navy blue jersey with orange trim) stays hidden inside until the ambulance stops at the
// gate; the stadium medical team carries him out through the players' doors
// on a stretcher and loads him into the back of the ambulance. Once he is aboard, EMS Dispatch sends
// the transport banner. The hospital handover uses Dwayne (jersey) and opens the EMS Dispatch
// drop-off message, which completes Week 2.
import * as THREE from 'three';
import { Medevac } from '../../modes/medevac.js';
import { createDwayne } from '../characters/index.js';
import { lampLevels } from '../../materials.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY5_PHONE_SCRIPT } from './day5-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildPlayersGate } from './stadium.js';
import { previewCard } from './common.js';

const DAY_ID = 'w2-d5';
const WEEK_ID = 'week-2';
const SPAWN = { x: 699.4, z: 2034.5, heading: Math.PI }; // off S Special Olympics Dr, facing north up the stadium's west side to the gate
const OUT = 1.6; // m: the stretcher's first stop, out in front of the gate's doors
const LIE_HALF = 1.16; // m from a lying figure's feet to mid-body (centres Dwayne on the stretcher)
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

export class StoryWeek2Day5 extends Medevac {
  constructor(deps) {
    super(deps);
    this.rig = deps.rig;
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.returnTimer = null;
    this.lowStabSeen = false;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.gate = buildPlayersGate(deps.city);
    this.gate.group.visible = false;
    deps.scene.add(this.gate.group);
    this.loadedBanner = false;
    this.jerseyPatient = null;
  }

  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.siren = false;
    this.clock = 0;
    this.state = 'intro';
    this.timer = 0;
    this.lowStabSeen = false;
    this.loadedBanner = false;
    this.score = 0;
    this.done = 0;
    this.saved = 0;
    this.lost = 0;
    this.usedHosp.clear();
    this.lastHosp = -1;
    this.lastCall = null;
    this.inc = null;
    this.dest = null;
    this.run = null;
    this.input.cutscene = true; // hold the ambulance until the EMS dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke only on Day 2
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(false);

    this.clearIncident();
    this.dropHandover();
    this.crew.visible = false;
    this.hcrew.visible = false;
    this.setDoors(0);
    for (const h of this.hospitals) h.glow.material.opacity = 0;

    this.gate.group.visible = true;

    // ambulance by the perimeter road, facing up the stadium's west side to the players' gate
    this.player.reset(SPAWN.x, SPAWN.z, SPAWN.heading); // (not placeOnRoad: that turns it along the road)
    this.player.vel.set(0, 0);
    this.rig?.snap?.(this.player);

    this.inc = this.medicalIncident();
    this.beacon.visible = true;
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'enroute';
        this.input.cutscene = false;
        this.hudUpdate();
      },
    });
  }

  stop() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    super.stop();
    this.input.cutscene = false;
    this.phone?.reset();
    this.gate.group.visible = false;
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    this.loadedBanner = false;
    this.jerseyPatient = null;
  }

  /** No route line to the gate: it's straight ahead up the path, and the streets would lead round by the Drive. The
   *  maps still mark it; the way to the hospital is guided as in Medevac. */
  gps() {
    return this.state === 'enroute' ? null : super.gps();
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY5_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY5_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const pick = { x: STADIUM.vipEntrance.x, z: STADIUM.vipEntrance.z };
      const h = this.nearestHospitalAt(pick.x, pick.z).h;
      const center = h ? { x: (pick.x + h.x) / 2, z: (pick.z + h.z) / 2 } : { x: pick.x, z: pick.z };
      const marks = [{ x: pick.x, z: pick.z, color: '#e2574c' }];
      if (h) marks.push({ x: h.x, z: h.z, color: '#3ddc84' });
      const dist = h ? Math.hypot(h.x - pick.x, h.z - pick.z) : 0;
      const radius = trig.card.mapRadius ?? Math.max(700, dist / 2 + 420);
      card = previewCard(this.hud, trig.card, center, radius, marks);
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

  /** Dwayne in his navy & orange jersey: hidden inside the players' gate until the EMTs bring him out on the stretcher. */
  medicalIncident() {
    const px = STADIUM.vipEntrance.x, pz = STADIUM.vipEntrance.z;
    const d = createDwayne({ variant: 'jersey' });
    d.group.rotation.order = 'YXZ';
    d.group.position.set(px, surfaceY(this.city, px, pz), pz);
    d.setState('knockedDown');
    d.update(0, 0); // lying flat on his back
    d.group.name = 'week2-dwayne-jersey';
    d.group.visible = false; // stays hidden inside until the ambulance stops at the gate
    this.scene.add(d.group);
    this.scene3.push(d.group);
    this.jerseyPatient = d;
    this.smokeAt = null;
    return { x: px, z: pz, patient: d.group, kind: 'sidewalk', label: "Stadium Players' Entrance" };
  }

  clearIncident() {
    super.clearIncident();
    this.jerseyPatient = null;
    this.smokeAt = null;
  }

  /**
   * Day 5 pickup: the stadium medical team carries Dwayne out through the players' entrance doors
   * on the stretcher, across the path and into the back of the ambulance.
   */
  beginLoading() {
    this.state = 'loading';
    this.loadT = 0;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    this.beacon.visible = false;
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), rx = fz, rz = -fx;
    const half = P.half, clear = (P.model.width ?? 2.45) / 2 + 1.1;
    const at = (a, l) => [P.pos.x + fx * a + rx * l, P.pos.z + fz * a + rz * l];
    const [qx, qz] = [STADIUM.vipGate.x - OUT, STADIUM.vipGate.z]; // just outside the doors
    const gate = STADIUM.vipGate;
    // route: from inside the gate, out through the doors, across to the ambulance, round to the rear doors
    const pts = [
      [gate.x + 2.4, gate.z], // inside the stadium
      [qx, qz],
    ];
    const qa = (qx - P.pos.x) * fx + (qz - P.pos.z) * fz, ql = (qx - P.pos.x) * rx + (qz - P.pos.z) * rz;
    const side = ql >= 0 ? 1 : -1;
    const behind = qa < -half - 0.8 && Math.abs(ql) < clear; // straight out behind: no need to go round
    if (!behind) {
      const along = Math.max(-half - 1.0, Math.min(half + 1.0, qa));
      pts.push(at(along, side * clear)); // up the flank on the gate's side
      pts.push(at(-half - 1.0, side * clear)); // the rear corner
    }
    pts.push(at(-half - 1.0, 0), at(-half + 0.9, 0)); // round the back, into the rear doors
    for (const p of pts.slice(1)) if (Math.abs(p[1] - gate.z) < 60) p[0] = Math.min(p[0], gate.x - 0.7); // (parked tight to the stadium: along its wall, not through it)
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.route = { pts, cum, len: cum[cum.length - 1] };
    const walk = Math.max(1.8, Math.min(5.5, this.route.len / 3.4));
    this.tl = { open: 0.5, carry: walk, shut: 0.7 };
    this.loadTotal = this.tl.open + this.tl.carry + this.tl.shut;
    this.pin = { x: P.pos.x, z: P.pos.z, h: P.heading }; // the ambulance holds still while the team works
    this.crew.visible = true;
    if (this.inc.patient) this.inc.patient.visible = true; // Dwayne starts on the stretcher inside the gate
  }

  /** The stadium team carries Dwayne out on the stretcher; the rear doors shut once he is aboard. */
  updateLoading(dt) {
    const P = this.player;
    P.vel.set(0, 0);
    P.pos.x = this.pin.x; P.pos.z = this.pin.z; P.heading = this.pin.h;
    this.loadT += dt;
    const t = this.loadT, T = this.tl, len = this.route.len;
    const t1 = T.open, t2 = t1 + T.carry;
    this.setDoors(ease(clamp01(t / T.open)) * (1 - ease(clamp01((t - t2) / T.shut))));
    const s = ease(clamp01(t / Math.max(0.001, t2))) * len;
    const p = this.routeAt(s);
    this.crew.userData.walk(s, len);
    const cy = surfaceY(this.city, p.x, p.z);
    this.crew.position.set(p.x, cy, p.z);
    this.crew.rotation.y = p.face;
    this.crew.visible = t < t2 + 0.15;
    const pt = this.inc.patient;
    if (pt) {
      // Dwayne lies centred on the stretcher as it is carried out and loaded
      pt.position.set(p.x + Math.sin(p.face) * LIE_HALF, cy + 0.72, p.z + Math.cos(p.face) * LIE_HALF);
      pt.rotation.y = p.face;
      pt.visible = t < t2 + 0.15;
    }
    if (t >= this.loadTotal) {
      this.input.cutscene = false;
      this.crew.visible = false;
      this.setDoors(0);
      this.clearIncident(); // Dwayne is aboard; the scene clears
      this.dest = this.nearestHospital();
      const d = this.dest ? Math.hypot(this.dest.x - P.pos.x, this.dest.z - P.pos.z) : 0;
      // no clock: the patient's stability is the clock (par only sets the speed bonus)
      this.run = { stab: 100, time: 0, par: Math.round(20 + d / 13), majors: 0, minors: 0, bumps: 0, bumpMark: P.bumps ?? 0, lastHit: -9, lastSpeed: P.speed, flash: 0 };
      this.state = this.dest ? 'transport' : 'idle';
      this.hud.toast(`PATIENT ON BOARD — TO ${this.dest ? this.dest.name.toUpperCase() : 'HOSPITAL'}`, 3200, 'dispatch');
    }
  }


  /** No Medevac "PATIENT SAVED +points" end card or shift-stat change on the story run. */
  scoreDelivery() {
    this.hud.card(null);
  }

  /** Day 5 cannot be lost: stability bottoms out at the lowest level instead of zero. */
  updateStability(dt) {
    if (!this.run) return;
    super.updateStability(dt);
    const MIN_STAB = 1;
    if (this.run.stab < MIN_STAB) this.run.stab = MIN_STAB;
    if (this.run.stab <= 10) this.lowStabSeen = true;
  }

  patientLost() {
    if (this.run) this.run.stab = Math.max(1, this.run.stab);
  }

  /** Hospital stretcher handover uses Dwayne in his navy/orange jersey, not a random patient. */
  beginUnloading() {
    super.beginUnloading();
    if (this.handPatient) {
      this.scene.remove(this.handPatient);
      this.handPatient.geometry?.dispose?.();
      this.handPatient = null;
    }
    const d = createDwayne({ variant: 'jersey' });
    d.setState('idleWalk');
    d.update(0, 0);
    const wrap = new THREE.Group();
    wrap.rotation.order = 'YXZ';
    wrap.add(d.group);
    wrap.visible = false;
    this.scene.add(wrap);
    this.handPatient = wrap;
  }

  dropHandover() {
    this.hcrew.visible = false;
    if (this.handPatient) {
      this.scene.remove(this.handPatient);
      this.handPatient.traverse?.((o) => o.geometry?.dispose?.());
      this.handPatient = null;
    }
  }

  /** Hospital handover done: show the EMS Dispatch drop-off thread, then complete Day 5 / Week 2. */
  finishRun() {
    for (const b of this.hospitals) b.glow.material.opacity = 0;
    this.dest = null;
    this.state = 'report';
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    this.hudUpdate();
    this.phoneTrigger('dropoff', {
      onContinue: () => {
        if (!this.active || this.state !== 'report') return;
        this.input.cutscene = false;
        this.finishDay();
      },
    });
  }

  finishDay() {
    for (const b of this.hospitals) b.glow.material.opacity = 0;
    this.clearIncident();
    this.dropHandover();
    this.siren = false;
    this.state = 'done';
    this.timer = Infinity;
    this.input.cutscene = false;
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.crew.visible = false;
    this.hcrew.visible = false;
    this.setDoors(0);
    this.gate.group.visible = false;
    storeWeekDayProgress(WEEK_ID, completeWeekDay(loadWeekDayProgress(WEEK_ID), WEEK_ID, DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('WEEK 2 COMPLETE', ['DAY 5 COMPLETE'], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200);
  }

  update(dt) {
    if (!this.active) return;
    if (this.state === 'report' || this.state === 'done') {
      this.hudUpdate();
      return;
    }
    super.update(dt);
    // the stretcher is loaded when transport starts: send the EMS Dispatch pickup banner now
    if (this.state === 'transport' && !this.loadedBanner) {
      this.loadedBanner = true;
      this.phoneTrigger('pickup');
    }
  }

  hudUpdate() {
    if (!this.active) return;
    if ((this.state === 'transport' || this.state === 'unloading') && this.run) {
      const k = this.run.stab / 100;
      this.hud.setMission({
        stack: true, heart: true, beat: 0.45 + k * 0.55, meter: k,
        urgent: k <= 0.25 && this.state === 'transport', meterHit: this.run.flash > 0,
        timer: 'The Rookie',
        tank: 'Day 5',
      });
    } else if (this.state === 'intro' || this.state === 'enroute' || this.state === 'loading' || this.state === 'report') {
      this.hud.setMission({ stack: true, timer: 'The Rookie', tank: 'Day 5' });
    } else if (this.state === 'done') {
      this.hud.setMission({ stack: true, timer: 'WEEK 2 COMPLETE', tank: 'DAY 5 COMPLETE' });
    } else {
      this.hud.setMission(null);
    }
  }
}
