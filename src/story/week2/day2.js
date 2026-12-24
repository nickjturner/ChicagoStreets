// day2.js — Week 2, Day 2 (Fire Engine: Tailgate Parking Lot Fire), built on Fire Dispatch.
// Reuses Fire Dispatch's turret controls, water stream, tank, hydrant refill and fire particles. The
// Sunday tailgate props/crowd are forced ON in the South Stadium Lot (parked cars, canopies, grills,
// smoke) and a 2-alarm tailgate fire burns a grill setup + parked car, with a latent car ready to
// spread. Arriving at the lot triggers the CPD / Officer Lawson banner; putting every hotspot out
// completes Day 2 after the player firefighter reply.
import * as THREE from 'three';
import { FireDispatch } from '../../modes/fire.js';
import { buildCarModel, PartBuilder } from '../../car.js';
import { lampLevels, vehicleMaterial } from '../../materials.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY2_PHONE_SCRIPT } from './day2-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, surfaceY } from './stadium.js';
import { previewCard } from './common.js';

const DAY_ID = 'w2-d2';
const WEEK_ID = 'week-2';
const DAY2_WATER = 1.25; // of a full tank for the whole tailgate fire (so a hydrant refill may be needed)
const ARRIVAL_R = 55; // m from the tailgate fire: the CPD arrival banner fires once
const REPORT_DELAY = 1500; // ms after the last flame is out before the reply phone opens

export class StoryWeek2Day2 extends FireDispatch {
  constructor(deps) {
    super(deps);
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.returnTimer = null;
    this.reportTimer = null;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.arrived = false;
    this.movedHydrant = null;
    this.hydrantOld = null;

    this.crash = { site: { x: STADIUM.tailgateFire.x, z: STADIUM.tailgateFire.z } };

    // the firehouse nearest the stadium south tailgate lot
    let best = null, bd = Infinity;
    for (const st of this.stations) {
      const d = Math.hypot(st.f.x - this.crash.site.x, st.f.z - this.crash.site.z);
      if (d < bd) { bd = d; best = st; }
    }
    this.station = best;
  }

  /** Relocate the hydrant nearest the stadium to the tailgate lot entrance (reverted in stop). */
  moveHydrantNearLot() {
    this.restoreHydrant();
    const props = this.city.props;
    if (!props?.moveProp) return;
    const spot = STADIUM.hydrantSpot;
    let best = null, bd = Infinity;
    for (const h of this.hydrants) {
      if (!h || h.kind !== 'hydrant') continue;
      const d = Math.hypot(h.x - spot.x, h.z - spot.z);
      if (d > 1 && d < bd) { bd = d; best = h; }
    }
    if (!best) return;
    const old = props.moveProp(best, spot.x, spot.z, 0);
    if (old) { this.movedHydrant = best; this.hydrantOld = old; }
  }

  restoreHydrant() {
    if (this.movedHydrant && this.hydrantOld) {
      this.city.props?.moveProp?.(this.movedHydrant, this.hydrantOld.x, this.hydrantOld.z, this.hydrantOld.rot);
    }
    this.movedHydrant = null;
    this.hydrantOld = null;
  }

  start() {
    clearTimeout(this.returnTimer);
    clearTimeout(this.reportTimer);
    this.returnTimer = null;
    this.reportTimer = null;
    this.active = true;
    this.clock = 0;
    if (this.rig) this.rig.noOrbit = true;
    this.release();
    this.clearFire();
    this.tank = 1;
    this.refilling = false;
    this.sprayOn = false;
    this.refillRing.visible = false;
    this.siren = false;
    this.alert = 0;
    this.deployed = false;
    this.turretYaw = 0;
    this.turretVel = 0;
    this.rearmAt = 0;
    this.emptyWarned = false;
    this.timer = Infinity;
    this.arrived = false;
    this.input.cutscene = true; // hold the engine until the CFD dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // force the Sunday tailgate props, parked cars, canopies, grills and fans ON for the story call
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(true); // fire/smoke effects are active on Day 2 only
    // move an existing hydrant close to the tailgate lot entrance so the engine can hook up near the blaze
    this.moveHydrantNearLot();

    // outside the nearest firehouse, on the street by its bay, facing out
    if (this.station) {
      const f = this.station.f;
      this.player.placeOnRoad(this.map, f.x + f.nx * 9, f.z + f.nz * 9, Math.atan2(f.tx, f.tz));
      this.player.vel.set(0, 0);
      this.rig?.snap?.(this.player);
    } else {
      this.player.placeOnRoad(this.map, 710, 2039, Math.PI / 2);
      this.player.vel.set(0, 0);
      this.rig?.snap?.(this.player);
    }

    this.fire = this.tailgateFire();
    this.state = 'intro';
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'fire';
        this.input.cutscene = false;
        this.hudUpdate();
      },
    });
  }

  stop() {
    clearTimeout(this.returnTimer);
    clearTimeout(this.reportTimer);
    this.returnTimer = null;
    this.reportTimer = null;
    super.stop();
    this.restoreHydrant();
    this.input.cutscene = false;
    this.phone?.reset();
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY2_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY2_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const c = this.crash.site;
      card = previewCard(this.hud, trig.card, { x: c.x, z: c.z }, trig.card.mapRadius ?? 220, [
        { x: c.x, z: c.z, zone: true, r: 52 },
      ]);
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    this.phone.receive({
      sender, message: trig.message, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE',
      card, onContinue, thread: trig.thread ?? null, revealMs: trig.revealMs, outbound: trig.outbound ?? false,
    });
  }

  /** The South Stadium Lot tailgate fire: a burning parked SUV, a grill setup and a latent parked car. */
  tailgateFire() {
    const cx = STADIUM.tailgateFire.x, cz = STADIUM.tailgateFire.z;
    const lotY = (x, z) => surfaceY(this.city, x, z);

    // burning parked SUV in the central east-west aisle (clear of the tailgate event's stall cars)
    const car = buildCarModel('suv', '#8a2a2a');
    car.beam.visible = false;
    const carX = cx - 6, carZ = cz - 1;
    const carY = lotY(carX, carZ);
    car.root.position.set(carX, carY + 0.08, carZ);
    car.root.rotation.y = Math.PI / 2; // nose toward the lot centre
    this.scene.add(car.root);
    const carCol = this.city.world?.addCircle ? this.city.world.addCircle(carX, carZ, 1.7) : { off: true };

    // latent second parked car across the aisle, ignites if the fire is left alone
    const lat = buildCarModel('sedan', '#d6d0c4');
    lat.beam.visible = false;
    const latX = cx + 6, latZ = cz;
    const latY = lotY(latX, latZ);
    lat.root.position.set(latX, latY + 0.08, latZ);
    lat.root.rotation.y = -Math.PI / 2;
    this.scene.add(lat.root);
    const latCol = this.city.world?.addCircle ? this.city.world.addCircle(latX, latZ, 1.6) : { off: true };

    // torched tailgate grill setup beside the burning car, clear of the parked stalls
    const grillX = cx - 11, grillZ = cz + 2;
    const gp = new PartBuilder();
    gp.box(0, 0.82, 0, 0.9, 0.26, 0.6, '#2c2e36'); // grill body
    gp.box(0, 1.02, 0, 0.94, 0.1, 0.64, '#3a3d47'); // lid
    for (const sx of [-0.34, 0.34]) for (const sz of [-0.2, 0.2]) gp.box(sx, 0.38, sz, 0.07, 0.7, 0.07, '#22242b');
    gp.box(0, 0.9, 0.34, 0.92, 0.88, 0.06, '#1f2128'); // folded side shelf / lid rest
    const grill = new THREE.Mesh(gp.build().geometry, vehicleMaterial());
    grill.castShadow = true;
    grill.position.set(grillX, lotY(grillX, grillZ), grillZ);
    grill.rotation.y = 0.5;
    this.scene.add(grill);
    const grillCol = this.city.world?.addCircle ? this.city.world.addCircle(grillX, grillZ, 0.55) : { off: true };
    const hot = [
      this.hotspot({ x: carX, z: carZ, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.95, carX, carZ),
      this.hotspot({ x: grillX, z: grillZ, r: 0.8, y0: 1.15, y1: 1.65 }, 1.5, 0.85, grillX, grillZ),
    ];
    const latent = [this.hotspot({ x: latX, z: latZ, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.9, latX, latZ)];
    // lift hotspots onto the lot slab (tailgate lot sits at ~0.42 m above grade)
    for (const h of [...hot, ...latent]) h.y = lotY(h.x, h.z);
    latent[0].intensity = 0;
    latent[0].out = 0;
    latent[0].label = 'HEAT IGNITED A PARKED CAR';

    const mx = hot.reduce((a, h) => a + h.x / hot.length, 0);
    const mz = hot.reduce((a, h) => a + h.z / hot.length, 0);
    const fire = {
      kind: 'tailgate', label: 'Stadium south tailgate lot', x: mx, z: mz, hot, latent,
      meshes: [car.root, lat.root, grill], cols: [carCol, latCol, grillCol], spreadDelay: 6, spreadT: 0, reignite: 0,
    };
    fire.cost = DAY2_WATER;
    fire.nodeCost = fire.cost / (hot.length + latent.length);
    fire.left = 3600;
    return fire;
  }

  /** All hotspots out: hold, show the CFD Dispatch thread reply, then complete Day 2 when dismissed. */
  extinguished() {
    this.release();
    this.clearFire();
    this.state = 'report';
    this.siren = false;
    this.timer = Infinity;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.hudUpdate();
    clearTimeout(this.reportTimer);
    this.reportTimer = setTimeout(() => {
      this.reportTimer = null;
      if (!this.active || this.state !== 'report') return;
      this.phoneTrigger('extinguished', {
        onContinue: () => {
          if (!this.active || this.state !== 'report') return;
          this.input.cutscene = false;
          this.finishDay();
        },
      });
    }, REPORT_DELAY);
  }

  finishDay() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    storeWeekDayProgress(WEEK_ID, completeWeekDay(loadWeekDayProgress(WEEK_ID), WEEK_ID, DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 2 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200);
  }

  update(dt) {
    super.update(dt);
    if (!this.active || this.state !== 'fire' || this.arrived) return;
    const p = this.player.pos;
    if (Math.hypot(p.x - this.crash.site.x, p.z - this.crash.site.z) <= ARRIVAL_R) {
      this.arrived = true;
      this.phoneTrigger('arrival'); // CPD / Officer Lawson thread top banner
    }
  }

  hudUpdate() {
    if (!this.active) return;
    const water = { meter: this.tank, meterLabel: this.tank > 0 ? `WATER ${Math.round(this.tank * 100)}%` : 'TANK EMPTY', meterColor: this.tank > 0 ? '#4aa8ff' : '#ff5a4a' };
    if (this.state === 'intro' || this.state === 'report' || (this.state === 'fire' && this.fire)) {
      this.hud.setMission({ timer: 'The Rookie', tank: 'Day 2', stack: !!this.deployed, ...water });
    } else if (this.state === 'done') {
      this.hud.setMission({ timer: 'DAY 2 COMPLETE', ...water });
    }
  }
}
