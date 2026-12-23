// day5.js — Week 1, Day 5 (Tuner Car as Rob) greybox escape mission.
//
// Rob leaves the Northwestern Memorial emergency entrance and gets into the tuner parked outside. The tuner
// starts at the hospital bay outside the entrance. Drive to the Washington/Dearborn Blue Line "L" station
// entrance on N Dearborn St. Patrol cars are parked around the city; when the tuner comes in range of one,
// its crew switches on the lights and gives chase. Like the Street Race tuner police, one hit is a warning
// and a second hit busts the player. Stop in the glowing ring at the station entrance: Jewel's final text
// opens on the full phone at once. Once the phone is closed, Rob gets out, walks across the sidewalk and
// walks down the station stairs. That saves Day 5 complete and shows the completion card. The cell phone
// script (Jewel start alert, pursuit banner, escape message) is in
// day5-phone-script.js. Week unlocking and switching are left to the calendar system.
import * as THREE from 'three';
import { SLAB_H } from '../mapData.js';
import { groundAt } from '../terrain.js';
import { createCharacter } from './characters/index.js';
import { CellPhone } from './cell-phone.js';
import { DAY5_PHONE_SCRIPT } from './day5-phone-script.js';
import { TOW, TowRope } from '../tow-rope.js';
import { STORY_WEEK, completeDay, loadDayProgress, storeDayProgress } from './story-progress.js';

const DAY_ID = 'w1-d5';
const RUSH_SPEED = 5.8; // m/s: Rob's hurried run (he is in a rush to evade the police)
const POLICE_HITS = 2; // like Street Race: the first patrol hit warns, the second busts
const HIT_MIN = 2; // m/s closing speed that counts as a police hit
const HIT_COOLDOWN = 1.4; // s between police hits
const ARRIVE_R = 13; // m: stop inside the station entrance ring
const STOP_SPEED = 2.8; // m/s
const CHASE_RANGE = 95; // m: a parked patrol car starts chasing when the tuner gets this close
const TOW_FLOOR = 8; // m/s: pursuit floor while the player is stopped (never stalls)
const PATROL_FAR_PACE = 1.25; // hard catch-up ceiling, as a share of the player's top speed
const POLICE_GIVE_UP = 450; // m: further back than this (and the player is moving), a patrol gives up
const POLICE_LOST_D = 140; // m: well back, out of sight for POLICE_LOST_T, a patrol gives up
const POLICE_LOST_T = 10; // s
const BLOCKED_WARN_GAP = 6; // s between "shake off the police" banners at the station
const APPROACH_RANGE = 22; // m: a cruiser plans to be down to player speed + surge by here
const APPROACH_BRAKE = 16; // m/s² it plans its approach on
const APPROACH_SURGE = 4.5; // m/s over the player's speed as it closes in
const SUBWAY_LEN = 7.4; // m: subway stairwell length (matches props.js subwayEntrance)
const STAIR_DROP = 3.1; // m: depth from the sidewalk to the station landing

// hospital emergency entrance projection (same fixed origin as Medevac and the map bake)
const LAT0 = 41.88575, LON0 = -87.62625, RAD = Math.PI / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * LAT0 * RAD) + 1.175 * Math.cos(4 * LAT0 * RAD);
const M_LON = 111412.84 * Math.cos(LAT0 * RAD) - 93.5 * Math.cos(3 * LAT0 * RAD);
const proj = (lat, lon) => [(lon - LON0) * M_LON, (LAT0 - lat) * M_LAT];
const NORTHWESTERN = proj(41.89406, -87.62124);

// pre-placed patrol cars around the city: target points are snapped to the nearest valid street junction
const PATROL_TARGETS = [
  [415, -700], // Streeterville, south of the hospital
  [180, -480], // Magnificent Mile
  [-70, -150], // River North / Wacker
  [-500, 0], // West Loop
  [-500, 300], // West Loop / Washington
  [90, 278], // E Washington near State
  [0, 560], // Monroe / Michigan
  [-110, 850], // Jackson / State
  [-620, 700], // West Loop south
];

const PURSUIT = { from: 8, span: 34, brake: 0.3, grip: 0.35, steer: 0.25, damp: 0.5, look: 0.2, flank: 3.0 };
const PATROL = { sedan: '#1b1c22' };

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

/** A glowing ground ring at the station entrance. */
function makeRing(scene, radius, color, name) {
  const g = new THREE.Group();
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.24, 6, 44).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
  ring.position.y = 0.2;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, opacity: 0.22, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...add }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius, 7, 32, 1, true).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ color, opacity: 0.12, side: THREE.DoubleSide, ...add }));
  g.add(ring, disc, beam);
  g.name = name;
  g.visible = false;
  scene.add(g);
  return g;
}

/** Nearest drivable curb-lane stop to (x, z) accepted by `accept`, on the accepted street's side of the point. */
function curbStopNear(map, decks, x, z, accept, lo = 0.15, hi = 0.85, maxDist = 140) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || e.bridge || e.closed || !accept(e)) continue;
    if (decks?.byEdge?.get(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2) || 1;
        best = { d, e, px, pz, ux: dx / L, uz: dz / L };
      }
    }
  }
  if (!best || best.d > maxDist) return null;
  let rx = -best.uz, rz = best.ux; // centre line → the point's side of the street
  if ((x - best.px) * rx + (z - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = (best.e.w ?? 12) / 2 - 1.8;
  return { x: best.px + rx * off, z: best.pz + rz * off, edge: best.e, ux: best.ux, uz: best.uz, rx, rz };
}

/** The hospital's street bay, emergency door point and door normal (same nearest-wall logic as Medevac). */
function findHospitalBay(map, traffic, hx, hz) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || traffic.decks?.byEdge?.get(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0.15, Math.min(0.85, ((hx - ax) * dx + (hz - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - hx, pz - hz);
      if (!best || d < best.d) best = { d, px, pz, ux: dx / Math.sqrt(L2), uz: dz / Math.sqrt(L2), w: e.w ?? 12 };
    }
  }
  if (!best) return null;
  let rx = -best.uz, rz = best.ux;
  if ((hx - best.px) * rx + (hz - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = best.w / 2 - 1.8, x = best.px + rx * off, z = best.pz + rz * off;
  let door = null;
  for (const b of map.buildings ?? []) {
    if (b.m || (b.H ?? 0) < 6) continue;
    const r = b.o;
    if (Math.abs(r[0][0] - x) > 150 || Math.abs(r[0][1] - z) > 150) continue;
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 4) continue;
      const dx = bx - ax, dz = bz - az, t = Math.max(1.5 / L, Math.min(1 - 1.5 / L, ((x - ax) * dx + (z - az) * dz) / (L * L)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (door && d >= door.d) continue;
      let nx = dz / L, nz = -dx / L;
      if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
      door = { d, x: px, z: pz, nx, nz };
    }
  }
  if (!door || door.d > 30) door = { x: x + rx * 7, z: z + rz * 7, nx: -rx, nz: -rz, d: 7 };
  return { x, z, door: [door.x + door.nx * 0.4, door.z + door.nz * 0.4], doorN: { x: door.nx, z: door.nz } };
}

/** Pick the Washington/Dearborn Blue Line subway entrance nearest the Washington & Dearborn junction. */
function stationEntrance(map) {
  let entries = (map.subway ?? []).filter((s) => s.line === 'blue' && /Dearborn\/Washington/i.test(s.station ?? ''));
  if (!entries.length) entries = [{ x: -255.4, z: 262.1, ux: -0.026, uz: -1, line: 'blue', station: 'Dearborn/Washington' }];
  const ix = map.streets?.Dearborn?.x ?? -274.1, iz = map.streets?.Washington?.z ?? 278.6;
  let best = null;
  for (const s of entries) {
    const L = Math.hypot(s.ux, s.uz) || 1, ux = s.ux / L, uz = s.uz / L;
    const mouthX = s.x - ux * SUBWAY_LEN / 2, mouthZ = s.z - uz * SUBWAY_LEN / 2; // open mouth at the -u end
    const d = Math.hypot(mouthX - ix, mouthZ - iz);
    if (!best || d < best.d) best = { s, ux, uz, mouthX, mouthZ, d };
  }
  return best;
}

export class StoryDay5 {
  constructor({ traffic, hud, map, scene, player, camera, city, rig, input, pilot, onStoryProgress = null, onReturnFreeDrive = null }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, rig, input, pilot, onStoryProgress, onReturnFreeDrive });
    this.active = false;
    this.siren = false;
    this.clock = 0;
    this.returnTimer = null;
    this.state = 'idle'; // idle · intro · exiting · driving · alighting · escapeMsg · busted · done
    this.weekComplete = false;
    this.hits = 0;
    this.cool = 0;
    this.busted = false;
    this.pursuitWarned = false;
    this.finishWarned = false;
    this.blockedCool = 0;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.tow = new TowRope(); // race-mode catch-up assist for the pursuing patrol cars

    this.bay = findHospitalBay(map, traffic, ...NORTHWESTERN);
    this.entry = stationEntrance(map);
    this.dest = curbStopNear(map, traffic.decks, this.entry.mouthX, this.entry.mouthZ, (e) => /Dearborn/i.test(e.name ?? ''), 0.15, 0.85, 140)
      ?? { x: this.entry.mouthX, z: this.entry.mouthZ, ux: 1, uz: 0, rx: 0, rz: 1 };
    this.stationRing = makeRing(scene, ARRIVE_R, '#00a1de', 'story-day5-station');
    if (this.dest) {
      this.stationRing.position.set(this.dest.x, groundAt(this.dest.x, this.dest.z) + 0.05, this.dest.z);
    }
    this.patrolSpots = this.findPatrolSpots();
    this.patrols = [];
    this.goal = null;
    this.goalClock = 0;
    this.rob = null;
    this.walk = null;
    this.stairWalk = null;
  }

  /** Pre-place patrol-car spots around the city: an edge and lane at each target junction. */
  findPatrolSpots() {
    const T = this.traffic, map = this.map, out = [];
    const blocked = (x, z) => !!this.city?.eggs?.spawnBlocked?.(x, z);
    for (const [tx, tz] of PATROL_TARGETS) {
      let node = null, nd = Infinity;
      for (const n of map.nodes ?? []) {
        const hasOut = T.outAll ? T.outAll[n.id]?.length : (map.adjacency?.[n.id]?.length ?? 0);
        if (!hasOut) continue;
        const d = Math.hypot(n.x - tx, n.z - tz);
        if (d < nd) { nd = d; node = n; }
      }
      if (!node) continue;
      const outs = (map.adjacency?.[node.id] ?? []).filter((a) => {
        const e = a.edge;
        return e && e.ai && !e.minor && !e.closed && !e.bridge && e.len > 30 && !T.decks?.byEdge?.get(e);
      });
      let chosen = null;
      for (const a of outs) {
        const e = a.edge, dir = a.atStart ? 1 : -1;
        const lanes = T.lanesFor?.(e)?.length ?? Math.max(1, Math.round((e.w ?? 10) / 3.4));
        const lane = Math.max(0, lanes - 1);
        const path = T.lanePath?.(e, dir, lane);
        const plen = path?.length ?? e.len;
        if (plen < 26) continue;
        const s = Math.max(8, Math.min(plen - 10, plen * 0.35));
        let pos = null;
        if (path?.sample) {
          const p = path.sample(s, {});
          pos = { x: p.x, z: p.z };
        } else {
          const pts = dir > 0 ? e.pts : e.pts.slice().reverse();
          let rem = s;
          for (let i = 1; i < pts.length; i++) {
            const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
            if (rem <= seg || i === pts.length - 1) {
              const k = seg > 0 ? Math.min(1, rem / seg) : 0;
              pos = { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, z: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k };
              break;
            }
            rem -= seg;
          }
        }
        if (!pos || blocked(pos.x, pos.z)) continue;
        if (this.bay && Math.hypot(pos.x - this.bay.x, pos.z - this.bay.z) < 130) continue;
        if (out.some((o) => Math.hypot(o.x - pos.x, o.z - pos.z) < 70)) continue;
        chosen = { x: pos.x, z: pos.z, at: { edge: e, dir, lane, s } };
        break;
      }
      if (chosen) out.push(chosen);
    }
    return out;
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    this.active = true;
    this.siren = false;
    this.clock = 0;
    this.state = 'intro';
    this.weekComplete = false;
    this.hits = 0;
    this.cool = 0;
    this.busted = false;
    this.pursuitWarned = false;
    this.finishWarned = false;
    this.blockedCool = 0;
    this.tow.reset();
    this.walk = null;
    this.stairWalk = null;
    this.goal = null;
    this.goalClock = 0;
    this.input.cutscene = true; // hold the tuner until Jewel's start SMS is dismissed
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    this.clearPatrols();
    this.clearRob();
    if (this.stationRing) this.stationRing.visible = false;

    // the tuner waits at the Northwestern emergency bay outside the hospital entrance, pointing toward the station
    if (this.bay) {
      const heading = this.dest ? Math.atan2(this.dest.x - this.bay.x, this.dest.z - this.bay.z) : 0;
      this.player.placeOnRoad(this.map, this.bay.x, this.bay.z, heading);
      this.player.vel.set(0, 0);
    }

    // Rob spawns at the hospital entrance in his sneak state and gets into the tuner
    if (this.bay) {
      const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
      const [dx, dz] = this.bay.door;
      const side = (dx - P.pos.x) * fz - (dz - P.pos.z) * fx >= 0 ? 1 : -1;
      const to = this.doorAt(side);
      const len = Math.hypot(to[0] - dx, to[1] - dz);
      this.walk = { from: [dx, dz], to, t: 0, len, dur: Math.max(0.5, len / RUSH_SPEED) };
      const rob = (this.rob = createCharacter('rob'));
      rob.group.rotation.order = 'YXZ';
      rob.setState('sprint'); // hurried run to the getaway car
      const y = groundAt(dx, dz) + Math.max(0, this.city.surface.heightAt(dx, dz));
      rob.group.position.set(dx, y, dz);
      rob.group.rotation.y = Math.atan2(to[0] - dx, to[1] - dz);
      rob.update(0, 0);
      rob.group.name = 'story-day5-rob';
      this.scene.add(rob.group);
      this.input.cutscene = true;
    }

    this.spawnPatrols();
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'exiting';
        this.input.cutscene = !!this.rob;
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
    this.hits = 0;
    this.cool = 0;
    this.busted = false;
    this.pursuitWarned = false;
    this.finishWarned = false;
    this.blockedCool = 0;
    this.tow.reset();
    this.phone?.reset();
    this.walk = null;
    this.stairWalk = null;
    this.clearPatrols();
    this.clearRob();
    if (this.stationRing) this.stationRing.visible = false;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  clearRob() {
    if (!this.rob) return;
    this.scene.remove(this.rob.group);
    this.rob.dispose?.();
    this.rob = null;
  }

  // --- cell phone ---------------------------------------------------------------------------------------
  /** Send one scripted phone trigger: full screen for start / escape, banner for the pursuit warning. */
  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = DAY5_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = DAY5_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      const site = this.dest ?? { x: this.entry.mouthX, z: this.entry.mouthZ };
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
    });
  }

  /** Out of the tuner, on the kerb side, a couple of steps onto the sidewalk. */
  doorAt(side) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), half = (P.model.width ?? 2.0) / 2 + 0.45;
    return [P.pos.x + fz * side * half - fx * 0.3, P.pos.z - fx * side * half - fz * 0.3];
  }

  // --- patrol cars around the city -------------------------------------------------------------------------
  spawnPatrols() {
    for (const spot of this.patrolSpots) {
      const car = this.traffic.addAmbientVehicle('police', PATROL.sedan, null, {
        at: spot.at, speed: 0, cruise: 38, accel: 24, brakeRate: 30, turnV: 21, baseTurn: 21, wander: 0,
        mass: 1.6, racer: true, cop: true, hold: true, hunting: false, goal: null,
        siren: 'wail', sirenOn: false, chased: true, pursuit: { ...PURSUIT }, launch: 0, launchMul: 1.4, flank: 0,
      });
      if (!car) continue;
      // sit at the curb lane rather than the middle of the lane
      const lanes = this.traffic.lanesFor?.(spot.at.edge);
      const off = lanes ? Math.max(0, (spot.at.edge.w ?? 10) / 2 - 1.15 - (lanes[spot.at.lane] ?? 0)) : 0;
      if (off > 0 && this.traffic.place) {
        if (!car.bump) car.bump = { x: 0, z: 0, vx: 0, vz: 0 };
        car.bump.x = -car.pos.dz * off;
        car.bump.z = car.pos.dx * off;
        this.traffic.place(car);
        car.pos.x += car.bump.x;
        car.pos.z += car.bump.z;
      }
      car.stationFwd = { x: car.pos.dx, z: car.pos.dz };
      this.pilot?.attach(car, (c) => this.aim(c), { wantFree: (c) => c.hunting });
      this.patrols.push(car);
    }
  }

  clearPatrols() {
    for (const c of this.patrols) this.traffic.removeSuspect(c);
    this.patrols = [];
  }

  /** A patrol car gives up the chase: lights off, and it drives on as ordinary traffic. */
  losePatrol(c) {
    c.hunting = false;
    c.sirenOn = false;
    c.catchUp = null;
    c.goal = null;
    c.lost = 0;
    c.hold = false;
    c.cruise = 14;
  }

  /** True while at least one patrol car is still chasing the tuner. */
  policeHunting() {
    return this.patrols.some((c) => c.path && c.hunting);
  }

  /** Freeze every patrol car in place for the station cutscene. */
  stopPatrols() {
    for (const c of this.patrols) {
      c.hunting = false;
      c.hold = true;
      c.cruise = 0;
      c.speed = 0;
      c.sirenOn = false;
      c.catchUp = null;
      c.launch = 0;
      c.ramming = false;
      c.goal = null;
      c.knock = null;
      c.ai = null;
    }
  }

  /** A patrol car's crew sees the tuner in range: lights and siren on, pull out and give chase. */
  releasePatrol(car) {
    car.hold = false;
    car.hunting = true;
    car.sirenOn = true;
    car.soft = 2;
    car.lost = 0;
    car.finished = false;
    car.goal = this.refreshGoal(true);
    car.catchUp = null;
    car.launch = 3.5; // pursuit launch: floors it off the kerb, like the race-mode police
    car.launchMul = 1.4;
    const fx = car.stationFwd?.x ?? car.pos.dx, fz = car.stationFwd?.z ?? car.pos.dz;
    const v = 26; // m/s shove off the curb
    if (car.knock) {
      car.knock.vx = fx * v;
      car.knock.vz = fz * v;
      car.knock.yaw = Math.atan2(fx, fz);
      car.knock.w = 0;
      car.knock.still = 0;
    } else {
      car.speed = v;
      car.yaw = Math.atan2(fx, fz);
    }
    if (!this.pursuitWarned) {
      this.pursuitWarned = true;
      this.phoneTrigger('pursuit');
    }
  }

  patrolTop() {
    return (this.player.phys?.maxSpeed ?? 44) * 1.06;
  }

  patrolFarTop() {
    return (this.player.phys?.maxSpeed ?? 44) * PATROL_FAR_PACE;
  }

  /** Direct intercept point for a pursuing patrol car: the player's car with a short velocity lead. */
  aim(car) {
    const P = this.player;
    const d = Math.hypot(P.pos.x - car.pos.x, P.pos.z - car.pos.z);
    const v = car.knock ? Math.hypot(car.knock.vx, car.knock.vz) : Math.abs(car.speed ?? 0);
    const lead = d < 14 ? 0.15 : Math.min(0.95, d / Math.max(12, v));
    return { x: P.pos.x + P.vel.x * lead, z: P.pos.z + P.vel.y * lead, dist: this.goal?.dist };
  }

  /** Road-distance table to the junction nearest the player, for the patrols' chase AI. */
  refreshGoal(force = false) {
    const P = this.player, T = this.traffic;
    const ax = P.pos.x + P.vel.x * 1.2, az = P.pos.z + P.vel.y * 1.2;
    let best = null, bd = Infinity;
    for (const n of T.nodes ?? this.map.nodes ?? []) {
      if (T.outAll && !T.outAll[n.id]?.length) continue;
      const dx = n.x - ax, dz = n.z - az;
      if (Math.abs(dx) > 140 || Math.abs(dz) > 140) continue;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = n; }
    }
    if (!best) return this.goal;
    if (force || this.goal?.node !== best.id) {
      this.goal = { node: best.id, dist: this.pilot?.distancesTo?.(best.id) ?? null };
      for (const c of this.patrols) if (c.hunting) { c.goal = this.goal; c.nextFresh = false; }
    }
    return this.goal;
  }

  updatePatrols(dt) {
    const P = this.player, T = this.traffic;
    this.tow.tick(dt); // (the catch-up grace timers)
    let hunting = 0;
    const pv = Math.abs(P.speed ?? 0);
    const refSpeed = Math.max(pv, TOW_FLOOR);
    const farTop = this.patrolFarTop();
    for (const c of this.patrols) {
      if (!c.path) continue;
      if (c.hold) {
        c.catchUp = null;
        if (this.state === 'driving' && Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z) < CHASE_RANGE) this.releasePatrol(c);
        continue;
      }
      if (!c.hunting) { c.catchUp = null; continue; }
      c.sirenOn = true;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      const seen0 = T.sight?.sees(c.pos.x, c.pos.z, { r: 4 }) ?? true;
      // Target lock: a stopped or nearby player is never lost; well back and out of sight for long enough, it gives up
      const playerStopped = pv < STOP_SPEED;
      if (playerStopped || d < POLICE_LOST_D || seen0) c.lost = 0;
      else c.lost = (c.lost ?? 0) + dt;
      if ((d > POLICE_GIVE_UP && !playerStopped) || c.lost > POLICE_LOST_T) {
        this.losePatrol(c);
        if (!this.policeHunting()) this.hud.toast('SHOOK OFF THE POLICE', 2000, 'caught');
        continue;
      }
      hunting++;
      // Race-mode one-way tow assist: the further behind the player's car, the bigger the speed bonus and
      // the stronger the pull toward the player's intercept point (never touches the player's car).
      const aheadP = (c.pos.x - P.pos.x) * Math.sin(P.heading) + (c.pos.z - P.pos.z) * Math.cos(P.heading);
      const behindM = Math.max(0, -aheadP);
      const behind = aheadP < (P.half ?? 2.2);
      const seen = T.sight?.sees(c.pos.x, c.pos.z, { r: 4 }) ?? true;
      const spd = c.knock ? Math.hypot(c.knock.vx, c.knock.vz) : Math.abs(c.speed ?? 0);
      this.tow.watch(c, spd, dt); // (its own crash pauses the catch-up)
      const bonus = this.tow.catchUp(c, behindM, dt);
      const catchSpeed = Math.min(farTop, refSpeed + bonus);
      const arrive = pv + APPROACH_SURGE;
      c.cruise = behind
        ? Math.min(catchSpeed, Math.max(arrive, Math.sqrt(arrive * arrive + 2 * APPROACH_BRAKE * Math.max(0, d - APPROACH_RANGE))))
        : Math.max(arrive, refSpeed);
      if (c.ai) c.ai.bypass = this.tow.bypassOn(c, behindM, seen) ? 1 : 0; // far and out of shot: ignore one-ways
      if (behind && bonus > 0.1) {
        const ip = this.aim(c), dx = ip.x - c.pos.x, dz = ip.z - c.pos.z, l = Math.hypot(dx, dz) || 1;
        c.catchUp = { accel: TOW.catchUp.accel, grip: TOW.catchUp.grip, tx: dx / l, tz: dz / l };
      } else c.catchUp = null;
    }
    if (hunting > 0) {
      this.goalClock -= dt;
      if (this.goalClock <= 0) { this.goalClock = 0.35; this.refreshGoal(); }
    }
  }

  // --- Rob sequences ---------------------------------------------------------------------------------------
  updateExitWalk(dt) {
    const w = this.walk, rob = this.rob;
    if (!w || !rob) { this.finishBoarding(); return; }
    w.t = Math.min(1, w.t + dt / (w.dur || 1));
    const k = ease(w.t), x = w.from[0] + (w.to[0] - w.from[0]) * k, z = w.from[1] + (w.to[1] - w.from[1]) * k;
    rob.group.position.set(x, groundAt(x, z) + Math.max(0, this.city.surface.heightAt(x, z)), z);
    rob.group.rotation.y = Math.atan2(w.to[0] - w.from[0], w.to[1] - w.from[1]);
    rob.update(dt, w.len / (w.dur || 1)); // normal walk stride follows ground covered
    if (w.t < 1) return;
    this.finishBoarding();
  }

  finishBoarding() {
    if (this.rob) this.rob.group.visible = false;
    this.walk = null;
    this.input.cutscene = false;
    this.state = 'driving';
    if (this.stationRing) this.stationRing.visible = true;
    this.hudUpdate();
  }

  /** Stopped at the station entrance: the final text opens on the full phone at once. */
  beginAlighting() {
    const P = this.player;
    this.state = 'escapeMsg';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (this.stationRing) this.stationRing.visible = false;
    this.stopPatrols();
    this.hudUpdate();
    this.phoneTrigger('escape', {
      onContinue: () => {
        if (!this.active || this.state !== 'escapeMsg') return;
        this.startAlighting();
      },
    });
  }

  /** Phone closed: Rob gets out of the tuner, walks across the sidewalk and walks down the stairs. */
  startAlighting() {
    const P = this.player, rob = this.rob, e = this.entry;
    this.state = 'alighting';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    if (!rob || !e) { this.finishWeek(); return; }
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (e.mouthX - P.pos.x) * fz - (e.mouthZ - P.pos.z) * fx >= 0 ? 1 : -1;
    const door = this.doorAt(side);
    const at = (a) => [e.s.x + e.ux * a, e.s.z + e.uz * a];
    const approach = at(-SUBWAY_LEN / 2 - 1.4);
    const top = at(-SUBWAY_LEN / 2 + 0.35);
    const bottom = at(SUBWAY_LEN / 2 - 0.45);
    const yDoor = groundAt(door[0], door[1]) + Math.max(0, this.city.surface.heightAt(door[0], door[1]));
    const yApproach = groundAt(approach[0], approach[1]) + Math.max(0, this.city.surface.heightAt(approach[0], approach[1]));
    const yTop = groundAt(top[0], top[1]) + SLAB_H;
    const pts = [
      [door[0], door[1], yDoor],
      [approach[0], approach[1], yApproach],
      [top[0], top[1], yTop],
      [bottom[0], bottom[1], yTop - STAIR_DROP],
    ];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1];
    this.stairWalk = { pts, cum, len, dur: Math.max(0.9, len / RUSH_SPEED), t: 0 };
    rob.group.visible = true;
    rob.setState('sprint'); // hurried run down to the platform
    rob.group.position.set(door[0], yDoor, door[1]);
    rob.group.rotation.y = Math.atan2(approach[0] - door[0], approach[1] - door[1]);
    rob.update(0, 0);
    this.hudUpdate();
  }

  updateStairWalk(dt) {
    const W = this.stairWalk, rob = this.rob;
    if (!W || !rob) { this.finishWeek(); return; }
    W.t = Math.min(1, W.t + dt / W.dur);
    const s = W.t * W.len;
    let i = 1;
    while (i < W.pts.length - 1 && W.cum[i] < s) i++;
    const a = W.pts[i - 1], b = W.pts[i], seg = W.cum[i] - W.cum[i - 1] || 1;
    const k = clamp01((s - W.cum[i - 1]) / seg);
    const x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k, y = a[2] + (b[2] - a[2]) * k;
    rob.group.position.set(x, y, z);
    rob.group.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
    rob.update(dt, W.len / W.dur);
    if (W.t < 1) return;
    rob.group.visible = false;
    this.stairWalk = null;
    this.finishWeek(); // Rob is down the stairs: save Day 5 and show the completion card
  }

  // --- completion ------------------------------------------------------------------------------------------
  finishWeek() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    if (this.stationRing) this.stationRing.visible = false;
    if (this.rob) this.rob.group.visible = false;
    storeDayProgress(completeDay(loadDayProgress(), DAY_ID));
    this.weekComplete = true; // Week 1's last day is done; the calendar handles unlocking and switching weeks
    this.onStoryProgress?.();
    this.hud.card('WEEK 1 COMPLETE', ['DAY 5 COMPLETE'], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    this.scheduleReturn(4200);
  }

  /** After an ending card: end the Story day and return to Free Drive in the default car at the start spot. */
  scheduleReturn(ms) {
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && (this.state === 'done' || this.state === 'busted')) this.onReturnFreeDrive?.();
    }, ms);
  }

  // --- police takedowns (same two-hit rule as Street Race) --------------------------------------------------
  /** A pursuing patrol car touched the tuner: one hit warns, the second busts. */
  policeHit(car, closing, px, pz) {
    if (!this.active || this.busted) return true;
    if (car.hold) { // a parked patrol car bumped before its chase starts: set it off, no hit counted
      if (this.state === 'driving') this.releasePatrol(car);
      return true;
    }
    if (!car.hunting || closing < HIT_MIN || this.cool > 0) return true;
    this.cool = HIT_COOLDOWN;
    this.hits++;
    if (this.hits >= POLICE_HITS) this.bust(car);
    else this.scare(car);
    return true;
  }

  /** First hit: sparks, a hard jolt and a fishtail. Costly, but the tuner keeps its controls. */
  scare(car) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = -(car.pos.x - P.pos.x) * fz + (car.pos.z - P.pos.z) * fx; // + = hit from the right
    const dir = side >= 0 ? -1 : 1;
    P.kick?.(dir);
    P.effects?.sparks?.burst((P.pos.x + car.pos.x) / 2, P.pos.y + 0.7, (P.pos.z + car.pos.z) / 2, -dir, 18);
    this.rig?.addShake?.(1.0);
    this.hud.cue?.('fail');
    this.hud.toast('POLICE HIT — ONE MORE AND YOU’RE BUSTED', 2400, 'lost');
  }

  /** Second hit: the tuner spins out, the controls go dead, and Day 5 ends with Rob busted. */
  bust(car) {
    this.busted = true;
    this.hits = POLICE_HITS;
    this.state = 'busted'; // terminal: Rob is caught, no restart and no week unlock
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = car ? -(car.pos.x - P.pos.x) * fz + (car.pos.z - P.pos.z) * fx : 0; // + = hit from the right
    P.spinOut?.(side >= 0 ? -1 : 1);
    this.input.cutscene = true;
    this.rig?.addShake?.(0.9);
    this.stopPatrols();
    if (this.stationRing) this.stationRing.visible = false;
    this.phone?.reset(); // Ending Branch A is a HUD-only busted pop-up, no phone overlay
    this.hud.toast('BUSTED', 3200, 'lost');
    this.hud.card('BUSTED', ['You are coming with us to central lockup'], 6000);
    this.hud.cue?.('fail');
    this.hudUpdate();
    this.scheduleReturn(6000);
  }

  // --- frame update ---------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    this.cool = Math.max(0, this.cool - dt);
    if (this.state === 'busted') { // Day 5 has ended: Rob is busted
      this.hudUpdate();
      return;
    }
    const P = this.player;
    if (this.stationRing?.visible) this.stationRing.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);

    this.blockedCool = Math.max(0, this.blockedCool - dt);
    if (this.state === 'exiting') {
      this.updateExitWalk(dt);
    } else if (this.state === 'driving') {
      this.updatePatrols(dt);
      const d = this.dest;
      const inRing = d && Math.hypot(P.pos.x - d.x, P.pos.z - d.z) < ARRIVE_R;
      const stoppedInRing = inRing && Math.abs(P.speed) < STOP_SPEED;
      if (inRing && this.policeHunting()) {
        // entering the ring while a patrol still chases the tuner: Jewel warns once per entry, moving or stopped
        if (!this.finishWarned && this.blockedCool <= 0) {
          this.finishWarned = true;
          this.blockedCool = BLOCKED_WARN_GAP;
          this.phoneTrigger('blocked');
        }
      } else {
        this.finishWarned = false;
      }
      if (stoppedInRing && !this.policeHunting()) this.beginAlighting();
    } else if (this.state === 'alighting') {
      this.updateStairWalk(dt);
    }
    this.hudUpdate();
  }

  /** Patrol cars ride out a hit with the player (and no other mode's police handler touches them). */
  onHit(car, speed, closing = 0, px = 0, pz = 0) {
    if (!this.active || !this.patrols.includes(car)) return false;
    return this.policeHit(car, closing, px, pz);
  }

  /** GPS waypoint: the station entrance once Rob is in the tuner and the drive is on. */
  gps() {
    if (!this.active || this.state !== 'driving' || !this.dest) return null;
    return { x: this.dest.x, z: this.dest.z };
  }

  /** A drive may have a city drop fire. */
  onTask() {
    return this.active && this.state === 'driving';
  }

  /** Minimap objective: the Washington/Dearborn Blue Line station entrance while driving there. */
  target() {
    if (!this.active || this.state !== 'driving' || !this.dest) return null;
    return { x: this.dest.x, z: this.dest.z, kind: 'dropoff' };
  }

  /** Squad cars that are after the player (minimap blips and siren sound). */
  blips() {
    if (!this.active) return null;
    return this.patrols.filter((c) => c.path && c.hunting).map((c) => ({ x: c.pos.x, z: c.pos.z, kind: 'police', hunting: true }));
  }

  sirenCars() {
    if (!this.active) return [];
    return this.patrols.filter((c) => c.sirenOn && c.path);
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'intro' || this.state === 'exiting' || this.state === 'driving' || this.state === 'alighting' || this.state === 'escapeMsg') this.hud.setMission({ timer: STORY_WEEK.title, tank: 'Day 5' });
    else if (this.state === 'busted') this.hud.setMission({ timer: 'DAY 5 FAILED', tank: 'ROB WAS BUSTED' });
    else if (this.state === 'done') this.hud.setMission({ timer: 'WEEK 1 COMPLETE', tank: 'DAY 5 COMPLETE' });
  }
}
