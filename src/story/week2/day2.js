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
import { STADIUM, TAILGATE_FIRE_ZONE, surfaceY } from './stadium.js';
import { previewCard } from './common.js';

const DAY_ID = 'w2-d2';
const WEEK_ID = 'week-2';
const DAY2_WATER = 1.6; // of a full tank for both tailgate fires (so the hydrant refill is needed)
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
    this.eventStarted = false;
    this.fledBanner = false;
    this.escape = null;
    this.escapeCar = null;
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
    this.eventStarted = false;
    this.fledBanner = false;
    this.clearEscape();
    this.input.cutscene = true; // hold the engine until the CFD dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // force the Sunday tailgate props, parked cars, canopies, grills and fans ON for the story call
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(true); // fire/smoke effects are active on Day 2 only
    // fans near the fires stand well back on the far side of the lot; the rest keep tailgating
    this.city.tailgate?.setFireSafeZone?.(TAILGATE_FIRE_ZONE);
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
    this.clearEscape();
    super.stop();
    this.restoreHydrant();
    this.input.cutscene = false;
    this.phone?.reset();
    this.city.tailgate?.setFireSafeZone?.(null);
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

  /** The South Stadium Lot tailgate fire: a burning parked SUV and a torched grill setup. */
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

    // torched tailgate grill setup beside the burning car, clear of the parked stalls
    const grillX = cx - 11, grillZ = cz + 2;
    const grill = this.buildGrill(grillX, grillZ, 0.5);
    this.scene.add(grill);
    const grillCol = this.city.world?.addCircle ? this.city.world.addCircle(grillX, grillZ, 0.55) : { off: true };
    const hot = [
      this.hotspot({ x: carX, z: carZ, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.95, carX, carZ),
      this.hotspot({ x: grillX, z: grillZ, r: 0.8, y0: 1.15, y1: 1.65 }, 1.5, 0.85, grillX, grillZ),
    ];
    for (const h of hot) h.y = lotY(h.x, h.z);

    const mx = hot.reduce((a, h) => a + h.x / hot.length, 0);
    const mz = hot.reduce((a, h) => a + h.z / hot.length, 0);
    const fire = {
      kind: 'tailgate', label: 'Stadium south tailgate lot', x: mx, z: mz, hot, latent: [],
      meshes: [car.root, grill], cols: [carCol, grillCol], spreadDelay: 0, spreadT: 0, reignite: 0,
    };
    fire.cost = DAY2_WATER;
    fire.nodeCost = fire.cost / 4; // two hotspots per fire, four in all
    fire.left = 3600;
    return fire;
  }

  /** One tailgate grill prop at (x, z), turned by yaw. */
  buildGrill(x, z, yaw = 0) {
    const gp = new PartBuilder();
    gp.box(0, 0.82, 0, 0.9, 0.26, 0.6, '#2c2e36'); // grill body
    gp.box(0, 1.02, 0, 0.94, 0.1, 0.64, '#3a3d47'); // lid
    for (const sx of [-0.34, 0.34]) for (const sz of [-0.2, 0.2]) gp.box(sx, 0.38, sz, 0.07, 0.7, 0.07, '#22242b');
    gp.box(0, 0.9, 0.34, 0.92, 0.88, 0.06, '#1f2128'); // folded side shelf / lid rest
    const grill = new THREE.Mesh(gp.build().geometry, vehicleMaterial());
    grill.castShadow = true;
    grill.position.set(x, surfaceY(this.city, x, z), z);
    grill.rotation.y = yaw;
    return grill;
  }

  /**
   * Once the player starts putting water on the first fire, the rival fan's muscle car peels out,
   * slams into a second tailgate grill and parked car (igniting the second fire) and flees onto the street.
   */
  startRivalEscape() {
    this.eventStarted = true;
    const cx = STADIUM.tailgateFire.x, cz = STADIUM.tailgateFire.z;
    const car = buildCarModel('sport', '#c8323c');
    car.beam.visible = false;
    const lotY = (x, z) => surfaceY(this.city, x, z);
    const idle = STADIUM.rivalIdle;
    // idles by the west lot exit, clips the one tailgate grill and parked car in the clear exit aisle,
    // then drives straight out down the ramp (no other parked cars on the line)
    const path = [
      { x: idle.x, z: idle.z, v: 0 },
      { x: cx - 23.5, z: cz + 1, v: 18 },
      { x: cx - 26.8, z: cz - 1.4, v: 23, crash: true },
      { x: cx - 31, z: cz, v: 25 },
      { x: cx - 40, z: cz, v: 27 },
      { x: cx - 48, z: cz - 0.5, v: 28 },
      { x: cx - 72, z: cz - 5, v: 29 },
      { x: cx - 102, z: cz - 8, v: 29 },
    ];
    const x0 = path[0].x, z0 = path[0].z;
    car.root.position.set(x0, lotY(x0, z0) + 0.08, z0);
    car.root.rotation.y = Math.atan2(path[1].x - x0, path[1].z - z0);
    this.scene.add(car.root);
    this.escapeCar = car.root;
    this.escape = { car, path, i: 1, speed: 0, crashed: false, t: 0 };
  }

  clearEscape() {
    if (this.escapeCar) {
      this.scene.remove(this.escapeCar);
      this.escapeCar.traverse?.((o) => o.geometry?.dispose?.());
    }
    this.escapeCar = null;
    this.escape = null;
  }

  /** The muscle car crash: build the second grill + parked car and add their two hotspots to the live fire. */
  igniteSecondFire() {
    const f = this.fire;
    if (!f) return;
    const cx = STADIUM.tailgateFire.x, cz = STADIUM.tailgateFire.z;
    const lotY = (x, z) => surfaceY(this.city, x, z);
    const cc = STADIUM.rivalCrashCar;
    const carX = cc.x, carZ = cc.z;
    const car = buildCarModel('sedan', '#556b8a');
    car.beam.visible = false;
    car.root.position.set(carX, lotY(carX, carZ) + 0.08, carZ);
    car.root.rotation.y = cc.yaw;
    this.scene.add(car.root);
    const carCol = this.city.world?.addCircle ? this.city.world.addCircle(carX, carZ, 1.6) : { off: true };

    const gg = STADIUM.rivalCrashGrill;
    const grillX = gg.x, grillZ = gg.z;
    const grill = this.buildGrill(grillX, grillZ, gg.yaw);
    this.scene.add(grill);
    const grillCol = this.city.world?.addCircle ? this.city.world.addCircle(grillX, grillZ, 0.55) : { off: true };

    const h1 = this.hotspot({ x: carX, z: carZ, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.95, carX, carZ);
    const h2 = this.hotspot({ x: grillX, z: grillZ, r: 0.8, y0: 1.15, y1: 1.65 }, 1.5, 0.85, grillX, grillZ);
    for (const h of [h1, h2]) { h.y = lotY(h.x, h.z); h.intensity = 1; h.out = 0; }
    f.hot.push(h1, h2);
    f.meshes.push(car.root, grill);
    f.cols.push(carCol, grillCol);
    f.nodeCost = f.cost / 4;
  }

  updateRivalEscape(dt) {
    const e = this.escape;
    if (!e) return;
    const lotY = (x, z) => surfaceY(this.city, x, z);
    e.t += dt;
    const wp = e.path[e.i];
    const target = wp.v;
    e.speed = Math.min(target, e.speed + 16 * dt);
    let move = e.speed * dt;
    const cur = e.car.root.position;
    while (move > 0 && e.i < e.path.length) {
      const w = e.path[e.i];
      const dx = w.x - cur.x, dz = w.z - cur.z, d = Math.hypot(dx, dz);
      if (d > 0.001) e.car.root.rotation.y = Math.atan2(dx, dz);
      if (d <= move) {
        cur.x = w.x; cur.z = w.z; cur.y = lotY(w.x, w.z) + 0.08;
        move -= d;
        if (w.crash && !e.crashed) { e.crashed = true; this.igniteSecondFire(); }
        if (!this.fledBanner && w.x <= STADIUM.tailgateFire.x - 28) {
          this.fledBanner = true;
          this.phoneTrigger('fled');
        }
        e.i++;
        if (e.i >= e.path.length) break;
        const nxt = e.path[e.i];
        e.speed = Math.min(nxt.v, e.speed + 5);
      } else {
        cur.x += (dx / d) * move; cur.z += (dz / d) * move;
        cur.y = lotY(cur.x, cur.z) + 0.08;
        move = 0;
      }
    }
    if (e.i >= e.path.length) this.clearEscape();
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
    if (!this.active) return;
    if (this.escape) this.updateRivalEscape(dt);
    if (this.state !== 'fire') return;
    const p = this.player.pos;
    if (!this.arrived && Math.hypot(p.x - this.crash.site.x, p.z - this.crash.site.z) <= ARRIVAL_R) {
      this.arrived = true;
      this.phoneTrigger('arrival'); // CPD / Officer Lawson thread top banner
    }
    // the moment water starts knocking down the first fire, the rival fan bolts from the lot
    if (!this.eventStarted && this.fire && this.fire.hot.some((h) => h.intensity < 0.999)) {
      this.startRivalEscape();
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
