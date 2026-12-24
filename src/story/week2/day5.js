// day5.js — Week 2, Day 5 (Ambulance: Dwayne Nelson Stretcher Transport), built on Medevac.
//
// Reuses Medevac's EMT loading/unloading sequences, Star of Life beacon, doors, patient stability HUD
// and hospital bays. Pickup: the Stadium Medical Bay on the stadium's south wall. Dwayne (navy blue
// jersey with orange trim) stays hidden inside the stadium until the ambulance stops in the medical
// pickup zone; the EMTs bring him out on a stretcher and load him into the back. Once the stretcher is
// loaded, EMS Dispatch sends the transport banner. The hospital handover uses Dwayne (jersey) and opens
// the EMS Dispatch drop-off message, which completes Week 2.
import * as THREE from 'three';
import { Medevac } from '../../modes/medevac.js';
import { createDwayne } from '../characters/index.js';
import { lampLevels } from '../../materials.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY5_PHONE_SCRIPT } from './day5-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY, buildMedicalBay } from './stadium.js';
import { previewCard } from './common.js';

const DAY_ID = 'w2-d5';
const WEEK_ID = 'week-2';
const SPAWN = { x: 710, z: 2036, heading: Math.PI / 2 }; // on S Special Olympics Dr, facing the lot / medical bay

export class StoryWeek2Day5 extends Medevac {
  constructor(deps) {
    super(deps);
    this.rig = deps.rig;
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.returnTimer = null;
    this.lowStabSeen = false;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.medicalBay = buildMedicalBay(deps.city);
    this.medicalBay.group.visible = false;
    deps.scene.add(this.medicalBay.group);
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

    this.medicalBay.group.visible = true;

    // ambulance on the perimeter road by the lot ramp, facing the stadium medical bay
    this.player.placeOnRoad(this.map, SPAWN.x, SPAWN.z, SPAWN.heading);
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
    this.medicalBay.group.visible = false;
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    this.loadedBanner = false;
    this.jerseyPatient = null;
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY5_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY5_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const pick = { x: STADIUM.patient.x, z: STADIUM.patient.z };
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

  /** Dwayne in his navy & orange jersey: hidden inside the medical bay until the EMTs bring him out on the stretcher. */
  medicalIncident() {
    const px = STADIUM.patient.x, pz = STADIUM.patient.z;
    const d = createDwayne({ variant: 'jersey' });
    d.group.rotation.order = 'YXZ';
    d.group.rotation.y = Math.PI; // feet toward the medical bay, head toward the arriving ambulance
    d.group.position.set(px, surfaceY(this.city, px, pz), pz);
    d.setState('knockedDown');
    d.update(0, 0); // lying flat on his back
    d.group.name = 'week2-dwayne-jersey';
    d.group.visible = false; // stays hidden inside until the ambulance stops in the medical pickup zone
    this.scene.add(d.group);
    this.scene3.push(d.group);
    this.jerseyPatient = d;
    this.smokeAt = null;
    return { x: px, z: pz, patient: d.group, kind: 'sidewalk', label: 'Stadium Medical Bay' };
  }

  clearIncident() {
    super.clearIncident();
    this.jerseyPatient = null;
    this.smokeAt = null;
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
    this.medicalBay.group.visible = false;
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
