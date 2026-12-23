// day4.js — Week 1, Day 4 (Ambulance) greybox medical mission, built on Medevac.
//
// Reuses the Medevac mission and its EMT sequences: the pulsing Star of Life beacon, the ambulance doors,
// the two EMTs with the stretcher loading the patient, the patient-stability HUD and the hospital crew
// unloading handover. Only the call is replaced: the ambulance starts three blocks from the Ontario St
// grocery crash site from Day 2, with the GPS route set to Rob lying flat on the sidewalk beside the
// wrecked suspect car. Load Rob, drive to the nearest hospital drop-off, and complete the handover. The
// cell phone script (EMS start alert, CPD pickup banners, CPD drop-off message) is in day4-phone-script.js.
// That saves Day 4 complete and unlocks Day 5 after the player closes the drop-off thread.
import * as THREE from 'three';
import { Medevac } from '../modes/medevac.js';
import { GROCERS } from '../groceries.js';
import { groundAt } from '../terrain.js';
import { buildCarModel } from '../car.js';
import { createRob } from './characters/rob.js';
import { createLawson } from './characters/index.js';
import { lampLevels } from '../materials.js';
import { CellPhone } from './cell-phone.js';
import { DAY4_PHONE_SCRIPT } from './day4-phone-script.js';
import { STORY_WEEK, completeDay, loadDayProgress, storeDayProgress } from './story-progress.js';

const DAY_ID = 'w1-d4';
const SPAWN_BLOCKS = 3;

/** Closest point on an accepted drivable street to (x, z), or null. */
function nearestStreetPoint(map, x, z, accept) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || e.closed || !e.ai || !accept(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2) || 1;
        best = { x: px, z: pz, d, ux: dx / L, uz: dz / L, w: e.w ?? 12 };
      }
    }
  }
  return best;
}

/** A parked police car in the curb lane near the crash site, on the grocery's block. */
function parkedPoliceSpot(map, wall, normal) {
  const road = nearestStreetPoint(map, wall.x, wall.z, (e) => /Ontario/i.test(e.name ?? ''))
    ?? nearestStreetPoint(map, wall.x, wall.z, () => true);
  if (!road) return { x: wall.x + normal.x * 10, z: wall.z + normal.z * 10, heading: 0 };
  const off = (road.w ?? 12) / 2 - 1.9;
  const along = 14;
  return {
    x: road.x + road.ux * along - normal.x * off,
    z: road.z + road.uz * along - normal.z * off,
    heading: Math.atan2(road.ux, road.uz),
  };
}

export class StoryDay4 extends Medevac {
  constructor(deps) {
    super(deps);
    this.rig = deps.rig;
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.returnTimer = null;
    this.siteCars = []; // blue suspect car and police car: stay on the block after the patient is loaded
    this.siteCols = [];
    this.lowStabSeen = false;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();

    // the Ontario St grocery crash site (same wall/door as Days 2 and 3)
    const store = GROCERS.find((s) => s.name === 'Ontario St') ?? GROCERS[0];
    const front = store?.fronts?.[0];
    if (front) {
      const [px, pz] = front.p, [qx, qz] = front.q, t = front.door ?? 0.5;
      const wallX = px + (qx - px) * t, wallZ = pz + (qz - pz) * t;
      const road = nearestStreetPoint(this.map, wallX, wallZ, (e) => /Ontario/i.test(e.name ?? ''));
      let nx = 0, nz = 1;
      if (road) {
        const vx = road.x - wallX, vz = road.z - wallZ, L = Math.hypot(vx, vz) || 1;
        nx = vx / L; nz = vz / L;
      }
      const L = Math.hypot(qx - px, qz - pz) || 1;
      this.crash = {
        wall: { x: wallX, z: wallZ },
        normal: { x: nx, z: nz },
        tangent: { x: (qx - px) / L, z: (qz - pz) / L },
        site: { x: wallX + nx * 8, z: wallZ + nz * 8 },
      };
    } else {
      this.crash = {
        wall: { x: 3.04, z: -851.1 }, normal: { x: 0, z: 1 }, tangent: { x: 1, z: 0 }, site: { x: 3.04, z: -843.1 },
      };
    }

    this.police = parkedPoliceSpot(this.map, this.crash.wall, this.crash.normal);
    this.spawn = this.findSpawn();
  }

  /** A road position three street blocks from the crash site, facing back toward it. */
  findSpawn() {
    const nodes = this.map.nodes ?? [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let start = null, sd = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.x - this.crash.site.x, n.z - this.crash.site.z);
      if (d < sd) { sd = d; start = n; }
    }
    if (start) {
      const prev = new Map([[start.id, null]]);
      let queue = [start.id];
      const atDepth = [start.id];
      for (let depth = 1; depth <= SPAWN_BLOCKS; depth++) {
        const next = [];
        for (const id of queue) {
          for (const a of this.map.adjacency?.[id] ?? []) {
            const e = a.edge;
            if (e.minor || e.closed) continue;
            if (prev.has(a.other) || !byId.has(a.other)) continue;
            prev.set(a.other, { from: id, edge: e });
            next.push(a.other);
            if (depth === SPAWN_BLOCKS) atDepth.push(a.other);
          }
        }
        queue = next;
        if (depth === SPAWN_BLOCKS) break;
      }
      const candidates = atDepth.slice(1).filter((id) => !this.city?.eggs?.spawnBlocked?.(byId.get(id).x, byId.get(id).z));
      let best = null, bs = Infinity;
      for (const id of candidates) {
        const n = byId.get(id);
        const d = Math.hypot(n.x - this.crash.site.x, n.z - this.crash.site.z);
        const s = Math.abs(d - 260); // (three Loop blocks are about 240–300 m)
        if (s < bs) { bs = s; best = id; }
      }
      if (best != null) {
        const n = byId.get(best);
        const step = prev.get(best);
        const p = byId.get(step.from);
        return { x: n.x, z: n.z, heading: Math.atan2(p.x - n.x, p.z - n.z) };
      }
    }
    // fallback: the street point nearest the crash site
    const fallback = nearestStreetPoint(this.map, this.crash.site.x, this.crash.site.z, () => true);
    return fallback ? { x: fallback.x, z: fallback.z, heading: 0 } : { x: this.crash.site.x, z: this.crash.site.z, heading: 0 };
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.siren = false;
    this.clock = 0;
    this.state = 'intro';
    this.timer = 0;
    this.lowStabSeen = false;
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
    this.clearSiteCars();
    this.clearIncident();
    this.dropHandover();
    this.crew.visible = false;
    this.setDoors(0);
    for (const h of this.hospitals) h.glow.material.opacity = 0;

    // the ambulance three blocks away, on the road, facing back toward the crash
    this.player.placeOnRoad(this.map, this.spawn.x, this.spawn.z, this.spawn.heading);
    this.player.vel.set(0, 0);
    this.rig?.snap?.(this.player);

    this.inc = this.crashIncident();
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
    this.clearSiteCars();
    this.input.cutscene = false;
    this.phone?.reset();
  }

  // --- cell phone ---------------------------------------------------------------------------------------
  /** Send one scripted phone trigger: full screen for start / drop-off, banners for the pickup alert. */
  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = DAY4_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = DAY4_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const site = this.crash.site;
      card = { ...trig.card };
      if (this.hud?.renderMapCrop) {
        card.mapImage = this.hud.renderMapCrop(site.x, site.z, trig.card.mapRadius ?? 220, 512);
      } else if (this.hud?.worldImage) {
        card.map = { image: this.hud.worldImage, bounds: this.map.bounds, x: site.x, z: site.z, radius: trig.card.mapRadius ?? 220 };
      }
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    let message = trig.message, messages = trig.messages;
    if (key === 'dropoff' && this.lowStabSeen && trig.lowMessage) {
      messages = [trig.lowMessage, trig.message];
      message = null;
    }
    this.phone.receive({
      sender,
      message,
      messages,
      mode: trig.mode,
      ms: trig.ms,
      button: trig.button ?? 'CONTINUE',
      card,
      onContinue,
      thread: trig.thread ?? null,
      revealMs: trig.revealMs,
    });
  }

  /** Starting the EMT loading sequence: the two CPD pickup banners show in turn. */
  beginLoading() {
    super.beginLoading();
    this.phoneTrigger('pickup');
  }

  /** The Ontario St crash scene: the wrecked suspect sedan and Rob lying flat on the sidewalk beside it. */
  crashIncident() {
    const { wall, normal, tangent } = this.crash;
    const half = 2.3;
    const wx = wall.x + normal.x * (half + 0.35), wz = wall.z + normal.z * (half + 0.35);

    // the wrecked suspect car against the grocery wall (same pose as Days 2 and 3)
    const car = buildCarModel('sedan', '#2f6fd6');
    car.beam.visible = false;
    car.root.position.set(wx, groundAt(wx, wz) + 0.08, wz);
    car.root.rotation.order = 'YXZ';
    car.root.rotation.y = Math.atan2(-normal.x, -normal.z);
    car.root.rotation.x = -0.035;
    car.root.rotation.z = 0.055;
    this.scene.add(car.root);
    this.siteCars.push(car.root);
    if (this.city.world?.addCircle) this.siteCols.push(this.city.world.addCircle(wx, wz, 1.6));

    // a stationary police car on the block, in the curb lane near the crash site
    const police = buildCarModel('police', '#1b1c22');
    police.beam.visible = false;
    const py = groundAt(this.police.x, this.police.z) + Math.max(0, this.city.surface.heightAt(this.police.x, this.police.z));
    police.root.position.set(this.police.x, py + 0.08, this.police.z);
    police.root.rotation.y = this.police.heading;
    this.scene.add(police.root);
    this.siteCars.push(police.root);
    if (this.city.world?.addCircle) this.siteCols.push(this.city.world.addCircle(this.police.x, this.police.z, 1.7));

    // Rob in his lying-flat (knockedDown) state on the sidewalk near the storefront, clear of the car
    const rx = wall.x + normal.x * 2.2 + tangent.x * 4.2;
    const rz = wall.z + normal.z * 2.2 + tangent.z * 4.2;
    const rob = createRob();
    rob.group.rotation.order = 'YXZ';
    rob.group.rotation.y = Math.atan2(-tangent.x, -tangent.z);
    rob.group.position.set(rx, groundAt(rx, rz) + Math.max(0, this.city.surface.heightAt(rx, rz)), rz);
    rob.setState('knockedDown');
    rob.update(0, 0); // lying flat on his back
    this.scene.add(rob.group);
    this.scene3.push(rob.group);

    // Officer Lawson (CPD) standing next to the body on the sidewalk
    const officer = createLawson().group;
    const ox = rx - tangent.x * 1.3 + normal.x * 0.7;
    const oz = rz - tangent.z * 1.3 + normal.z * 0.7;
    officer.position.set(ox, groundAt(ox, oz) + Math.max(0, this.city.surface.heightAt(ox, oz)), oz);
    officer.rotation.y = Math.atan2(rx - ox, rz - oz); // facing the patient
    this.scene.add(officer);
    this.siteCars.push(officer);

    // the fire was put out in Day 3: no smoke here
    return { x: rx, z: rz, patient: rob.group, kind: 'crash', label: 'Ontario St grocery crash' };
  }

  clearIncident() {
    super.clearIncident();
    this.smokeAt = null;
    // the blue suspect car and the police car stay visible on the block; only clearSiteCars removes them
  }

  /** Remove the parked crash-scene cars (on Day restart, mode exit or completion). */
  clearSiteCars() {
    for (const col of this.siteCols ?? []) if (col) col.off = true;
    this.siteCols = [];
    for (const m of this.siteCars ?? []) {
      this.scene.remove(m);
      m.traverse?.((o) => o.geometry?.dispose?.());
    }
    this.siteCars = [];
  }

  /** No Medevac "PATIENT SAVED +points" end card on the story EMT day. */
  scoreDelivery() {
    super.scoreDelivery();
    this.hud.card(null);
  }

  /** Day 4 cannot be lost: stability bottoms out at the lowest level instead of zero. */
  updateStability(dt) {
    if (!this.run) return;
    super.updateStability(dt);
    const MIN_STAB = 1;
    if (this.run.stab < MIN_STAB) this.run.stab = MIN_STAB;
    if (this.run.stab <= 10) this.lowStabSeen = true; // last 10% of the patient bar
  }

  /** Never lose the patient in the Day 4 story run. */
  patientLost() {
    if (this.run) this.run.stab = Math.max(1, this.run.stab);
  }

  /** Use Rob (same striped shirt and beanie) for the hospital stretcher handover, not a random patient. */
  beginUnloading() {
    super.beginUnloading();
    if (this.handPatient) {
      this.scene.remove(this.handPatient);
      this.handPatient.geometry?.dispose?.();
      this.handPatient = null;
    }
    const rob = createRob();
    rob.setState('idleWalk');
    rob.update(0, 0);
    const wrap = new THREE.Group();
    wrap.rotation.order = 'YXZ';
    wrap.add(rob.group);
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

  // --- completion / retry --------------------------------------------------------------------------------
  /** Hospital handover done: show the CPD drop-off thread, then complete Day 4 when the player closes it. */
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
    this.clearSiteCars();
    this.dropHandover();
    this.siren = false;
    this.state = 'done';
    this.timer = Infinity;
    this.input.cutscene = false;
    lampLevels.polR.value = lampLevels.polW.value = 0;
    this.crew.visible = false;
    this.hcrew.visible = false;
    this.setDoors(0);
    storeDayProgress(completeDay(loadDayProgress(), DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 4 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200); // let the completion card show, then return to Free Drive in the default car
  }

  update(dt) {
    if (this.active && this.state === 'retry') {
      this.clock += dt;
      if ((this.timer -= dt) <= 0) this.start();
      this.hudUpdate();
      return;
    }
    super.update(dt);
  }

  /** Medevac's heart/stability HUD during transport, with Day 4 labels; no shift counters. */
  hudUpdate() {
    if (!this.active) return;
    if ((this.state === 'transport' || this.state === 'unloading') && this.run) {
      const k = this.run.stab / 100;
      this.hud.setMission({
        stack: true, heart: true, beat: 0.45 + k * 0.55, meter: k,
        urgent: k <= 0.25 && this.state === 'transport', meterHit: this.run.flash > 0,
        timer: STORY_WEEK.title,
        tank: 'Day 4',
      });
    } else if (this.state === 'intro' || this.state === 'enroute' || this.state === 'loading' || this.state === 'report') {
      this.hud.setMission({
        stack: true,
        timer: STORY_WEEK.title,
        tank: 'Day 4',
      });
    } else if (this.state === 'retry') {
      this.hud.setMission({ stack: true, timer: 'PATIENT LOST', tank: 'TRY AGAIN' });
    } else if (this.state === 'done') {
      this.hud.setMission({ stack: true, timer: 'DAY 4 COMPLETE' });
    } else {
      this.hud.setMission(null);
    }
  }
}
