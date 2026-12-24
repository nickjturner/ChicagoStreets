// day3.js — Week 2, Day 3 (Police Squad Car / Officer Lawson: Rival Fan Escape Pursuit).
//
// Extends the existing PolicePursuit mode and reuses its standard takedown logic directly: a ram at
// 15 mph or more on the suspect's side or nose spins it out; when the spin stops the driver is caught
// (pullOver → bust). A hit square on its tail only fishtails. No custom takedown health bar or HUD meter.
// The suspect follows a racing-AI route baked with bakePointRoute from the stadium perimeter to the
// Eisenhower Expressway escape trigger, with its siren on so traffic yields. Ramming the suspect never
// triggers a warning: the 5-level CPD escalation fires only when the player hits civilian traffic.
// You are Officer Lawson; every phone message comes from CPD Dispatch. Branch A: takedown before the
// escape point (CPD Dispatch phone). Branch B: suspect reaches the escape point first (CPD Dispatch
// phone). Both finish Day 3.
import * as THREE from 'three';
import { bakePointRoute } from '../../route-baker.js';
import { PolicePursuit } from '../../modes/police.js';
import { hitTier } from '../../modes/collisions.js';
import { lampLevels } from '../../materials.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY3_PHONE_SCRIPT } from './day3-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM } from './stadium.js';
import { clamp, laneSpotNear, racerRouteFromWaypoints, previewCard } from './common.js';

const DAY_ID = 'w2-d3';
const WEEK_ID = 'week-2';
const SUSPECT_KIND = 'sport'; // modified muscle car
const SUSPECT_COLOR = '#c8323c';
const SUSPECT_TOP = 44; // m/s: base top speed of the baked racing line (route-baker vMax)
const SUSPECT_ACCEL = 30; // m/s²: quick launch / hard acceleration on the getaway
const SUSPECT_BASE_PACE = 0.94;
const SUSPECT_PACE_MIN = 0.45;
const SUSPECT_PACE_MAX = 1.16;
const SUSPECT_CLOSE_GAP = 20;
const SUSPECT_SLOWER_MPS = 5 * 0.44704;
const SUSPECT_BAKE_TRIALS = 96;
const RELEASE_DIST = 130; // m: the suspect pulls away once the squad car is this close and has it in view
const ESCAPE_R = 28; // m: reaching this zone on the Eisenhower Expressway is a clean escape
const CIVILIAN_HIT_COOLDOWN = 1.5; // s: one escalation step per civilian contact
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();

export class StoryWeek2Day3 extends PolicePursuit {
  constructor(deps) {
    super(deps);
    this.input = deps.input; // PolicePursuit does not keep the input state; Day 3 holds the car during dispatch
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.state = 'idle'; // idle · intro · chase · caught · escaped · done
    this.returnTimer = null;
    this.released = false;
    this.sightDone = false;
    this.chaseT = 0;
    this.collateralHits = 0;

    const accept = (e) => /Special Olympics/i.test(e.name ?? '');
    this.suspectStart = laneSpotNear(this.traffic, this.map, STADIUM.pursuitStart.x, STADIUM.pursuitStart.z, accept, (dx) => dx < 0)
      ?? laneSpotNear(this.traffic, this.map, STADIUM.pursuitStart.x, STADIUM.pursuitStart.z, accept)
      ?? { x: STADIUM.pursuitStart.x, z: STADIUM.pursuitStart.z, yaw: -Math.PI / 2, edge: null };
    // Officer Lawson starts on patrol around Harrison & State, southbound on S State St toward the pursuit
    const acceptState = (e) => /State St/i.test(e.name ?? '');
    this.playerStart = laneSpotNear(this.traffic, this.map, STADIUM.playerPursuitStart.x, STADIUM.playerPursuitStart.z, acceptState, (dx, dz) => dz > 0.5)
      ?? laneSpotNear(this.traffic, this.map, STADIUM.playerPursuitStart.x, STADIUM.playerPursuitStart.z, acceptState)
      ?? { x: STADIUM.playerPursuitStart.x, z: STADIUM.playerPursuitStart.z, yaw: 0 };
    this.escapePoint = { x: STADIUM.escapePoint.x, z: STADIUM.escapePoint.z };
    this.suspectRoute = null;
    this.suspectPace = SUSPECT_BASE_PACE;
  }

  /** Bake the stadium-to-highway escape route with the existing racing AI route baker. */
  bakeSuspectRoute() {
    try {
      const baked = bakePointRoute(
        this.map,
        { x: this.suspectStart.x, z: this.suspectStart.z },
        { x: this.escapePoint.x, z: this.escapePoint.z },
        { trials: SUSPECT_BAKE_TRIALS, city: this.city },
      );
      if (baked?.waypoints?.length >= 2) return racerRouteFromWaypoints(this.map, baked.waypoints);
    } catch (err) {
      console.error('Week 2 Day 3 suspect route bake failed:', err);
    }
    return null;
  }

  start() {
    if (!this.suspectRoute) this.suspectRoute = this.bakeSuspectRoute();
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.finished = false;
    this.clock = 0;
    this.state = 'intro';
    this.released = false;
    this.sightDone = false;
    this.chaseT = 0;
    this.collateralHits = 0;
    this.suspectPace = SUSPECT_BASE_PACE;
    this.input.cutscene = true; // hold the squad car until the dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke only on Day 2
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(false);
    this.clear();

    this.player.reset(this.playerStart.x, this.playerStart.z, this.playerStart.yaw);
    this.player.vel.set(0, 0);

    const baseCruise = SUSPECT_TOP * SUSPECT_BASE_PACE;
    const at = this.suspectStart.edge
      ? { edge: this.suspectStart.edge, dir: this.suspectStart.dir, lane: this.suspectStart.lane, s: this.suspectStart.s }
      : null;
    const car = at ? this.traffic.addAmbientVehicle(SUSPECT_KIND, SUSPECT_COLOR, null, {
      at, suspect: true, chased: true, cruise: baseCruise, base: baseCruise, accel: SUSPECT_ACCEL,
      brakeRate: 30, speedMul: 1, turnV: 17, mass: 1.35, speed: 0, hold: true,
      siren: 'wail', sirenOn: true, // traffic yields to the fleeing suspect
    }) : null;
    if (car) {
      this.suspect = car;
      car.pace = SUSPECT_BASE_PACE;
      if (this.suspectRoute) {
        const R = this.suspectRoute, L = R.line, sp = {};
        let bs = 0, bd = Infinity, bx = car.pos.x, bz = car.pos.z, bdx = 0, bdz = 1;
        for (let q = 0; q <= L.length; q += 3) {
          L.sample(q, sp);
          const d = (sp.x - car.pos.x) ** 2 + (sp.z - car.pos.z) ** 2;
          if (d < bd) { bd = d; bs = q; bx = sp.x; bz = sp.z; bdx = sp.dx; bdz = sp.dz; }
        }
        const lat = Math.max(-5.2, Math.min(5.2, (car.pos.x - bx) * -bdz + (car.pos.z - bz) * bdx));
        this.pilot.attach(car, null, { route: R, pace: car.pace });
        car.ai.splS = bs;
        car.ai.laneStart = lat;
        car.ai.laneOff = car.ai.laneWant = lat;
      }
    }
    this.siren = true;
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'chase';
        this.input.cutscene = false;
        this.hudUpdate();
      },
    });
  }

  stop() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = false;
    this.siren = false;
    this.finished = true;
    this.state = 'idle';
    this.input.cutscene = false;
    this.phone?.reset();
    this.clear();
    this.city.tailgate?.setSmoke?.(true);
    this.city.tailgate?.setForce?.(null);
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = WEEK2_DAY3_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = WEEK2_DAY3_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const center = { x: STADIUM.center.x, z: STADIUM.center.z + 170 };
      card = previewCard(this.hud, trig.card, center, trig.card.mapRadius ?? 320, [
        { x: STADIUM.pursuitStart.x, z: STADIUM.pursuitStart.z, zone: true, r: 135 },
      ]);
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    let message = trig.message, messages = trig.messages;
    if (key === 'hit') {
      const lines = messages ?? [];
      message = lines.length ? lines[Math.min(this.collateralHits - 1, lines.length - 1)] : '';
      messages = null;
    }
    this.phone.receive({
      sender, message, messages, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE',
      card, onContinue, thread: trig.thread ?? null, revealMs: trig.revealMs,
    });
  }

  /**
   * Traffic contact handler. Ramming the suspect uses the standard PolicePursuit onHit takedown path
   * and never warns. Hitting any civilian car raises the 5-level CPD escalation instead.
   */
  onHit(car, speed, closing = 0, px = 0, pz = 0) {
    if (!this.active) return false;
    if (car !== this.suspect) {
      if (this.state === 'chase' && this.suspect && !this.suspect.caught) {
        const tier = this.clock - (car.week2CivilHitAt ?? -9) > CIVILIAN_HIT_COOLDOWN ? hitTier(this.player.impact) : null;
        if (tier) {
          car.week2CivilHitAt = this.clock;
          this.collateralHits++;
          this.phoneTrigger('hit'); // one escalation level per civilian hit, fifth line repeats
        }
      }
      return false;
    }
    return super.onHit(car, speed, closing, px, pz);
  }

  inView(s) {
    if (!this.camera || !s.model.root.visible) return false;
    const P = this.player.pos;
    if (Math.hypot(s.pos.x - P.x, s.pos.z - P.z) > RELEASE_DIST) return false;
    if (this.traffic.sight?.sees && !this.traffic.sight.sees(s.pos.x, s.pos.z, { r: 2 })) return false;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(s.model.root.position, 2.2));
  }

  /** Pursuit rubber-banding: the suspect slows when far behind and pulls away inside 20 m. */
  updateSuspectPace(dt, s) {
    const P = this.player;
    const d = Math.hypot(P.pos.x - s.pos.x, P.pos.z - s.pos.z);
    const pSpeed = Math.abs(P.speed ?? 0);
    const target = d <= SUSPECT_CLOSE_GAP
      ? SUSPECT_PACE_MAX
      : clamp((pSpeed - SUSPECT_SLOWER_MPS) / SUSPECT_TOP, SUSPECT_PACE_MIN, SUSPECT_PACE_MAX);
    const cur = s.pace ?? SUSPECT_BASE_PACE;
    const next = cur + (target - cur) * Math.min(1, dt * 1.6);
    s.pace = next;
    s.cruise = SUSPECT_TOP * next;
    if (s.ai) s.ai.pace = next;
  }

  /** If the suspect gets briefly knocked or stalled, nudge it back along its route (not while spinning out). */
  keepSuspectMoving(s, dt) {
    if (this.state !== 'chase' || !this.released || !this.suspectRoute) return;
    if (s.spinning || s.caught) return;
    if (s.hold) s.hold = false;
    const k = s.knock;
    if (!k?.drive) {
      if (s.path) s.speed = Math.max(s.speed ?? 0, 8);
      return;
    }
    const v = Math.hypot(k.vx, k.vz);
    if (v >= 3) return;
    if (k.stun > 0) k.stun = 0;
    const L = this.suspectRoute.line;
    const at = Math.min(L.length, Math.max(0, (s.ai?.splS ?? 0) + 4));
    const q = L.sample(at, {});
    const push = Math.max(0, 8 - v);
    k.vx += q.dx * push;
    k.vz += q.dz * push;
  }

  /** Override PolicePursuit's stat bust: the spin-out ending is Day 3 Branch A (arrested). */
  bust() {
    this.beginCaught();
  }

  beginCaught() {
    if (this.state !== 'chase') return;
    const s = this.suspect;
    if (s) {
      s.caught = true;
      s.hold = true;
      s.speed = 0;
      s.knock = null;
      s.ai = null;
      s.path = null;
      if (s.model?.brake) s.model.brake.visible = true;
    }
    this.state = 'caught';
    this.siren = false;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.marker) this.marker.visible = false;
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.hud.toast('SUSPECT TAKEN DOWN', 2400, 'caught');
    this.hudUpdate();
    this.phoneTrigger('endCaught', {
      onContinue: () => {
        if (!this.active || this.state !== 'caught') return;
        this.input.cutscene = false;
        this.finishDay();
      },
    });
  }

  beginEscaped() {
    if (this.state !== 'chase') return;
    this.state = 'escaped';
    this.siren = false;
    this.input.cutscene = true;
    this.player.vel.set(0, 0);
    if (this.marker) this.marker.visible = false;
    lampLevels.polR.value = lampLevels.polB.value = 0;
    const s = this.suspect;
    if (s) { this.traffic.removeSuspect(s); this.suspect = null; }
    this.hud.toast('SUSPECT ESCAPED', 2400, 'lost');
    this.hudUpdate();
    this.phoneTrigger('endEscaped', {
      onContinue: () => {
        if (!this.active || this.state !== 'escaped') return;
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
    this.hud.card('DAY 3 COMPLETE', [], 4200);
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
    // lightbar: red / blue double flashes while the pursuit is live
    this.siren = this.state === 'chase';
    if (this.siren) {
      const t = (this.clock * 3.2) % 2, ph = t % 1, on = ph < 0.2 || (ph > 0.32 && ph < 0.52);
      lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
      lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    } else {
      lampLevels.polR.value = lampLevels.polB.value = 0;
    }

    if (this.state === 'chase') {
      const s = this.suspect;
      if (!s) { this.beginEscaped(); return; }
      this.chaseT += dt;
      const seen = this.inView(s);
      if (seen && !this.sightDone) {
        this.sightDone = true;
        this.phoneTrigger('sight'); // CPD Dispatch radio banner on first visual contact
      }
      if (!this.released && (seen || this.chaseT >= 2.5)) {
        // the suspect floors it as soon as it is seen, or after a short beat if the cruiser is looking away
        this.released = true;
        s.hold = false;
        s.speed = 10;
        if (s.model?.brake) s.model.brake.visible = false;
      }
      if (this.released) {
        this.updateSuspectPace(dt, s);
        this.keepSuspectMoving(s, dt);
      }
      if (s.spinning) {
        this.spinStep(s, dt); // standard PolicePursuit spin-out → pullOver → bust() → Branch A
      } else {
        // standard PolicePursuit tail-hit fishtail handling
        if (s.fishtail) {
          const f = s.fishtail;
          if (!f.done && s.knock) {
            s.knock.w += f.dir * 2.2;
            if (s.knock.drive) s.knock.stun = Math.max(s.knock.stun ?? 0, 0.5);
            f.done = true;
          }
          if ((f.t -= dt) <= 0) s.fishtail = null;
        }
        if (this.state === 'chase' && !s.caught) {
          this.marker.visible = !!(s.path || s.ai);
          if (s.model.root.visible) {
            const q = s.model.root.position;
            this.marker.position.set(q.x, q.y + 4.2 + Math.sin(this.clock * 4) * 0.25, q.z);
            this.marker.rotation.y += dt * 2;
          }
          // Branch B: suspect reaches the highway escape trigger (or end of its baked route) clean
          const atEscape = Math.hypot(s.pos.x - this.escapePoint.x, s.pos.z - this.escapePoint.z) < ESCAPE_R;
          const atRouteEnd = this.suspectRoute && s.ai?.splS != null && s.ai.splS >= this.suspectRoute.line.length - 6;
          if (this.released && (atEscape || atRouteEnd)) this.beginEscaped();
        }
      }
    } else if (this.state === 'caught' || this.state === 'escaped') {
      this.player.vel.set(0, 0);
    }
    if (this.state !== 'chase' && this.marker) this.marker.visible = false;
    this.hudUpdate();
  }

  gps() {
    return null; // live pursuit: minimap blip / rim arrow follows the suspect
  }

  onTask() {
    const s = this.suspect;
    return this.active && this.state === 'chase' && !!(s && s.path && !s.caught && !s.spinning);
  }

  target() {
    const s = this.suspect;
    return this.active && this.state === 'chase' && s && s.path && !s.caught && !s.spinning ? s.pos : null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'intro' || this.state === 'chase' || this.state === 'caught' || this.state === 'escaped') {
      this.hud.setMission({ timer: 'The Rookie', tank: 'Day 3' });
    } else if (this.state === 'done') {
      this.hud.setMission({ timer: 'DAY 3 COMPLETE' });
    }
  }
}
