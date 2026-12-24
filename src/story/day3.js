// day3.js — Week 1, Day 3 (Fire Engine) greybox fire mission, built on Fire Dispatch.
//
// Reuses the Fire Dispatch mission wholesale: the same fire engine turret controls, water stream and
// steam, tank level, hydrant refill ring/rate, map hydrant blips, and building/car fire hotspots and
// particles. Only the call is replaced: the engine starts at the firehouse nearest the Ontario St grocery
// crash site from Day 2, where the wrecked suspect car and the grocery storefront are burning. Put out
// both with the roof cannon (refill at a hydrant if the tank runs dry). The cell phone script (start
// alert, CPD arrival banner, player firefighter reply) is in day3-phone-script.js. All hotspots out =
// Day 3 complete and Day 4 unlocks after the player closes the reply thread.
import { FireDispatch } from '../modes/fire.js';
import { GROCERS } from '../groceries.js';
import { groundAt } from '../terrain.js';
import { buildCarModel } from '../car.js';
import { lampLevels } from '../materials.js';
import { CellPhone } from './cell-phone.js';
import { DAY3_PHONE_SCRIPT } from './day3-phone-script.js';
import { STORY_WEEK, completeDay, loadDayProgress, storeDayProgress } from './story-progress.js';

const DAY_ID = 'w1-d3';
const DAY3_WATER = 1.15; // of a full tank for the whole crash site (so one hydrant refill is needed)
const ARRIVAL_R = 45; // m from the crash site: the CPD arrival banner fires once
const REPORT_DELAY = 1500; // ms after the last flame is out before the reply phone opens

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

export class StoryDay3 extends FireDispatch {
  constructor(deps) {
    super(deps);
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.returnTimer = null;
    this.reportTimer = null;
    this.siteProps = []; // the wrecked blue car and parked police car, kept on scene after the fire is out
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.arrived = false;

    // the Ontario St grocery crash site (same wall/door as Day 2)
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

    // the firehouse nearest the crash site
    let best = null, bd = Infinity;
    for (const st of this.stations) {
      const d = Math.hypot(st.f.x - this.crash.site.x, st.f.z - this.crash.site.z);
      if (d < bd) { bd = d; best = st; }
    }
    this.station = best;
    this.police = parkedPoliceSpot(this.map, this.crash.wall, this.crash.normal);
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    clearTimeout(this.returnTimer);
    clearTimeout(this.reportTimer);
    this.returnTimer = null;
    this.reportTimer = null;
    this.active = true;
    if (this.rig) this.rig.noOrbit = true;
    this.release();
    this.clearFire();
    this.clearSiteProps();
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

    // outside the nearest firehouse, on the street by its bay, facing out
    if (this.station) {
      const f = this.station.f;
      this.player.placeOnRoad(this.map, f.x + f.nx * 9, f.z + f.nz * 9, Math.atan2(f.tx, f.tz));
      this.player.vel.set(0, 0);
      this.rig?.snap?.(this.player);
    } else {
      this.player.reset(this.crash.site.x, this.crash.site.z, 0);
      this.player.vel.set(0, 0);
    }

    this.fire = this.crashFire();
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
    this.clearSiteProps();
    super.stop();
    this.input.cutscene = false;
    this.phone?.reset();
  }

  // --- cell phone ---------------------------------------------------------------------------------------
  /** Send one scripted phone trigger: full screen for start / extinguished, banner for CPD arrival. */
  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = DAY3_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = DAY3_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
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
    this.phone.receive({
      sender,
      message: trig.message,
      messages: trig.messages,
      mode: trig.mode,
      ms: trig.ms,
      button: trig.button ?? 'CONTINUE',
      card,
      onContinue,
      thread: trig.thread ?? null,
      outbound: trig.outbound ?? false,
    });
  }

  /** The crash site as a Fire Dispatch fire: car hotspot on the wreck plus two storefront wall hotspots. */
  crashFire() {
    const { wall, normal, tangent } = this.crash;
    const half = 2.3;
    const wx = wall.x + normal.x * (half + 0.35), wz = wall.z + normal.z * (half + 0.35);

    // the wrecked suspect sedan against the grocery wall, nose in (same pose as Day 2)
    const car = buildCarModel('sedan', '#2f6fd6');
    car.beam.visible = false;
    car.root.position.set(wx, groundAt(wx, wz) + 0.08, wz);
    car.root.rotation.order = 'YXZ';
    car.root.rotation.y = Math.atan2(-normal.x, -normal.z);
    car.root.rotation.x = -0.035;
    car.root.rotation.z = 0.055;
    this.scene.add(car.root);
    const col = this.city.world?.addCircle ? this.city.world.addCircle(wx, wz, 1.6) : { off: true };
    this.siteProps.push({ mesh: car.root, col });

    // a stationary police car on the block, in the curb lane near the crash site
    const police = buildCarModel('police', '#1b1c22');
    police.beam.visible = false;
    const py = groundAt(this.police.x, this.police.z) + Math.max(0, this.city.surface.heightAt(this.police.x, this.police.z));
    police.root.position.set(this.police.x, py + 0.08, this.police.z);
    police.root.rotation.y = this.police.heading;
    this.scene.add(police.root);
    const pcol = this.city.world?.addCircle ? this.city.world.addCircle(this.police.x, this.police.z, 1.7) : { off: true };
    this.siteProps.push({ mesh: police.root, col: pcol });

    // Fire Dispatch's own car hotspot (flames out of the engine bay) and storefront wall strips
    const hot = [this.hotspot({ x: wx, z: wz, r: 1.3, y0: 1.0, y1: 1.9 }, 1.4, 0.9, wx, wz)];
    for (const [off, w] of [[-3.2, 5.5], [3.2, 5.5]]) {
      const cx = wall.x + normal.x * 0.4 + tangent.x * off;
      const cz = wall.z + normal.z * 0.4 + tangent.z * off;
      const y0 = 0.8, y1 = 6.0;
      hot.push(this.hotspot({
        ax: cx - tangent.x * w / 2, az: cz - tangent.z * w / 2,
        bx: cx + tangent.x * w / 2, bz: cz + tangent.z * w / 2,
        y0, y1, nx: normal.x, nz: normal.z,
      }, y0 + 2.6, 1.3, cx, cz));
    }
    const mx = hot.reduce((a, h) => a + h.x / hot.length, 0);
    const mz = hot.reduce((a, h) => a + h.z / hot.length, 0);
    // the cars are owned by siteProps, not the fire, so clearFire() leaves them on scene on Day 3
    const fire = {
      kind: 'storefront', label: 'Ontario St grocery crash', x: mx, z: mz, hot, latent: [],
      meshes: [], cols: [], spreadDelay: 0, spreadT: 0, reignite: 0,
    };
    fire.cost = DAY3_WATER;
    fire.nodeCost = fire.cost / hot.length;
    fire.left = 3600;
    return fire;
  }

  /** Remove the crash-site cars and their colliders (start of a run, or when leaving Day 3). */
  clearSiteProps() {
    for (const p of this.siteProps) {
      this.scene.remove(p.mesh);
      p.mesh.traverse((o) => o.geometry?.dispose());
      if (p.col) p.col.off = true;
    }
    this.siteProps.length = 0;
  }

  /** Both fires out: wait 1.5 s, show the CFD Dispatch thread reply, then complete Day 3 when the player closes it. */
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

  /** Save Day 3 complete, show the completion card, then return to Free Drive. No next alarm. */
  finishDay() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    storeDayProgress(completeDay(loadDayProgress(), DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 3 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200); // let the completion card show, then return to Free Drive in the default car
  }

  update(dt) {
    super.update(dt);
    if (!this.active || this.state !== 'fire' || this.arrived) return;
    const p = this.player.pos;
    if (Math.hypot(p.x - this.crash.site.x, p.z - this.crash.site.z) <= ARRIVAL_R) {
      this.arrived = true;
      this.phoneTrigger('arrival');
    }
  }

  /** Same HUD as Fire Dispatch: the water tank tracker, turret label and hydrant prompt (no extra bars). */
  hudUpdate() {
    if (!this.active) return;
    const water = { meter: this.tank, meterLabel: this.tank > 0 ? `WATER ${Math.round(this.tank * 100)}%` : 'TANK EMPTY', meterColor: this.tank > 0 ? '#4aa8ff' : '#ff5a4a' };
    if (this.state === 'intro' || this.state === 'report' || (this.state === 'fire' && this.fire)) {
      this.hud.setMission({ timer: STORY_WEEK.title, tank: 'Day 3', stack: !!this.deployed, ...water });
    } else if (this.state === 'done') {
      this.hud.setMission({ timer: 'DAY 3 COMPLETE', ...water });
    }
  }
}
