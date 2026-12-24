// day2.js — Week 1, Day 2 (Police Squad Car) greybox pursuit mission.
//
// The player starts in a police squad car a few blocks south of the Wabash Jewelers Center. A fleeing
// sedan leaves the Jewelers Center and drives north to the grocery store at Ontario & Wabash. The
// suspect cannot be arrested or PIT-stopped early: player contact never spins it out, and the mission
// stays in the chase state until the car enters the trigger zone in front of the grocery. There the
// scripted crash takes over and drives the car into the grocery building, then a fire emitter attaches
// to the wreck. The cell phone script (start, sight, hit, crash report) is in day2-phone-script.js. The
// crash marks Day 2 complete and runs the Day 3 unlock flow after the player closes the report thread.
import * as THREE from 'three';
import { GROCERS } from '../groceries.js';
import { Polyline } from '../path.js';
import { bakePointRoute } from '../route-baker.js';
import { groundAt } from '../terrain.js';
import { lampLevels, tagTier1 } from '../materials.js';
import { CellPhone } from './cell-phone.js';
import { DAY2_PHONE_SCRIPT } from './day2-phone-script.js';
import { ontarioBlockGeometry } from './ontario-block.js';
import { STORY_WEEK, completeDay, loadDayProgress, storeDayProgress } from './story-progress.js';

const DAY_ID = 'w1-d2';
const SUSPECT_COLOR = '#2f6fd6';
const SUSPECT_TOP = 44; // m/s: base top speed of the baked racing line (route-baker vMax)
const SUSPECT_ACCEL = 30; // m/s²: quick launch / hard acceleration on the getaway
const HIT_WARN_COOLDOWN = 2.5; // s between escalating collision warnings (one scrape = one level)
const SUSPECT_BASE_PACE = 0.94; // normal pace × top; pursuit rubber-banding moves it between min and max
const SUSPECT_PACE_MIN = 0.45; // lowest rubber-band pace (about 20 m/s)
const SUSPECT_PACE_MAX = 1.16; // inside 20 m: the suspect pulls away at about 51 m/s
const SUSPECT_CLOSE_GAP = 20; // m: outside this gap the suspect runs 5 mph slower than the player
const SUSPECT_SLOWER_MPS = 5 * 0.44704; // 5 mph in m/s
const SUSPECT_BAKE_TRIALS = 120; // optimization trials for the point-to-point getaway route
const TRIGGER_R = 14; // m: suspect enters this zone in front of the grocery
const RELEASE_DIST = 120; // m: the suspect only pulls away once the squad car is this close and has it in view
const SIDEWALK_OUT = 11; // m: trigger centre from the grocery wall, out on E Ontario St
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Nearest lane sample to (x, z) on an accepted street, optionally only in one travel direction. */
function laneSpotNear(traffic, map, x, z, accept, dirOk = null) {
  let best = null;
  const out = {};
  for (const e of map.edges) {
    if (e.minor || e.closed || !e.ai || !accept(e)) continue;
    if (traffic.decks?.byEdge?.get(e)) continue;
    const lanes = traffic.lanesFor(e).length;
    for (const dir of [1, -1]) {
      for (let lane = 0; lane < lanes; lane++) {
        const p = traffic.lanePath(e, dir, lane);
        if (p.length < 12) continue;
        for (let s = 3; s <= p.length - 3; s += 3) {
          p.sample(s, out);
          if (dirOk && !dirOk(out.dx, out.dz)) continue;
          const d = Math.hypot(out.x - x, out.z - z);
          if (best && d >= best.d) continue;
          best = { x: out.x, z: out.z, yaw: Math.atan2(out.dx, out.dz), edge: e, dir, lane, s, d };
        }
      }
    }
  }
  return best;
}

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
      if (!best || d < best.d) best = { x: px, z: pz, d };
    }
  }
  return best;
}

/** Straight-corridor runs on baked waypoints (same rule as the Street Race route builder). */
function buildStraights(wps) {
  const cosT = Math.cos((12 * Math.PI) / 180), minLen = 150;
  const out = [];
  let s = 0, run = null;
  const flush = (end) => {
    if (run && end - run.s0 >= minLen) out.push({ s0: run.s0, s1: end, ux: run.ux, uz: run.uz });
    run = null;
  };
  for (let i = 1; i < wps.length; i++) {
    const dx = wps[i].x - wps[i - 1].x, dz = wps[i].z - wps[i - 1].z, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const ux = dx / len, uz = dz / len;
    if (run && ux * run.ux + uz * run.uz > cosT) { /* continue the same straight */ }
    else { flush(s); run = { s0: s, ux, uz }; }
    s += len;
  }
  flush(s);
  return out;
}

/** Width of the nearest road edge aligned with (ux, uz) at (x, z), or null when none is close. */
function roadWidthAt(map, x, z, ux, uz) {
  let best = null, bd = Infinity;
  for (const e of map.edges ?? []) {
    if (!e.ai || e.closed || e.len < 8 || !Number.isFinite(e.w)) continue;
    let near = false;
    for (const [px, pz] of e.pts) if (Math.abs(px - x) < 26 && Math.abs(pz - z) < 26) { near = true; break; }
    if (!near) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d > 22) continue;
      const l = Math.sqrt(l2) || 1, align = Math.abs((dx / l) * ux + (dz / l) * uz);
      if (align < 0.65) continue;
      const score = d + (1 - align) * 8;
      if (score < bd) { bd = score; best = e; }
    }
  }
  return best ? best.w : null;
}

/** Street width along a straight corridor, sampled against the nearest aligned road edge. */
function straightWidth(map, seg, line) {
  const p = {};
  let minW = Infinity;
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    line.sample(seg.s0 + (seg.s1 - seg.s0) * f, p);
    const w = roadWidthAt(map, p.x, p.z, seg.ux, seg.uz);
    if (w != null) minW = Math.min(minW, w);
  }
  return Number.isFinite(minW) ? minW : 11.2;
}

/** Local street half-width profile along the route (keeps lane shifts inside the road). */
function buildWidths(map, wps) {
  const out = [];
  let s = 0;
  for (let i = 1; i < wps.length; i++) {
    const a = wps[i - 1], b = wps[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const w = roadWidthAt(map, (a.x + b.x) / 2, (a.z + b.z) / 2, dx / len, dz / len);
    out.push({ s: s + len / 2, half: w == null ? null : w / 2 });
    s += len;
  }
  return out;
}

/** Build the racing-AI route spline from one-way baked waypoints (no turnaround or return leg). */
function racerRouteFromWaypoints(map, wps) {
  const flat = [], s = [0];
  let acc = 0;
  for (let i = 0; i < wps.length; i++) {
    flat.push(wps[i].x, wps[i].z);
    if (i > 0) {
      acc += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z);
      s.push(acc);
    }
  }
  const line = new Polyline(flat);
  const speeds = wps.map((w) => w.targetSpeed);
  const speedAt = (q) => {
    if (q <= 0) return speeds[0];
    if (q >= line.length) return speeds[speeds.length - 1];
    let lo = 0, hi = s.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid] <= q) lo = mid; else hi = mid;
    }
    const u = (q - s[lo]) / (s[hi] - s[lo] || 1);
    return speeds[lo] + (speeds[hi] - speeds[lo]) * u;
  };
  const straights = buildStraights(wps);
  for (const seg of straights) seg.halfWidth = straightWidth(map, seg, line) / 2;
  return { line, wpS: s, wpV: speeds, total: line.length, speedAt, straights, widths: buildWidths(map, wps) };
}

const FLAME_COLS = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'].map((c) => new THREE.Color(c));
const SMOKE0 = new THREE.Color('#3a3640'), SMOKE1 = new THREE.Color('#9a95a2');
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

/** A small pooled flame + smoke emitter, parented to the wrecked suspect car. */
class CarFire {
  constructor(car) {
    this.root = new THREE.Group();
    this.root.name = 'story-day2-car-fire';
    this.root.position.set(0, 1.0, 0.75); // on the hood, in the car's own frame
    car.model.root.add(this.root);
    const N_F = 28, N_S = 16;
    this.flameGeo = new THREE.ConeGeometry(0.42, 1.25, 5).translate(0, 0.62, 0);
    this.flameMat = tagTier1(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.flames = new THREE.InstancedMesh(this.flameGeo, this.flameMat, N_F);
    this.flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.smokeGeo = new THREE.IcosahedronGeometry(0.65, 0);
    this.smokeMat = tagTier1(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }));
    this.smoke = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, N_S);
    this.smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smoke.frustumCulled = false;
    this.smoke.count = 0;
    this.root.add(this.flames, this.smoke);
    this.fp = Array.from({ length: N_F }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 0, spin: 0 }));
    this.sp = Array.from({ length: N_S }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vy: 0, size: 0 }));
    this.fSpawn = this.sSpawn = 0;
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    for (this.fSpawn += dt * 26; this.fSpawn >= 1; this.fSpawn--) {
      const p = this.fp.find((q) => q.age >= q.life);
      if (!p) break;
      Object.assign(p, {
        age: 0, life: 0.38 + Math.random() * 0.42,
        x: (Math.random() - 0.5) * 0.65, y: 0.05, z: (Math.random() - 0.5) * 0.65,
        vy: 1.2 + Math.random() * 1.3, size: 0.55 + Math.random() * 0.45, spin: Math.random() * 6,
      });
    }
    for (this.sSpawn += dt * 7; this.sSpawn >= 1; this.sSpawn--) {
      const p = this.sp.find((q) => q.age >= q.life);
      if (!p) break;
      Object.assign(p, {
        age: 0, life: 1.8 + Math.random() * 1.3,
        x: (Math.random() - 0.5) * 0.7, y: 0.25, z: (Math.random() - 0.5) * 0.7,
        vy: 1.7 + Math.random() * 1.2, size: 0.5 + Math.random() * 0.45,
      });
    }
    let n = 0;
    for (const p of this.fp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      const k = p.age / p.life, grow = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7;
      const sz = p.size * Math.max(0.05, grow);
      _q.setFromAxisAngle(_up, p.spin + p.age * 3);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 1.35, sz));
      this.flames.setMatrixAt(n, _m);
      this.flames.setColorAt(n, FLAME_COLS[Math.min(4, Math.floor(k * 5))]);
      n++;
    }
    this.flames.count = n;
    this.flames.instanceMatrix.needsUpdate = true;
    if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true;
    n = 0;
    for (const p of this.sp) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.y += p.vy * dt;
      p.x += 0.55 * dt;
      const k = p.age / p.life, sz = p.size * (1 + k * 2.2);
      _q.setFromAxisAngle(_up, p.age * 0.6);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sz, sz * 0.85, sz));
      this.smoke.setMatrixAt(n, _m);
      this.smoke.setColorAt(n, _c.copy(SMOKE0).lerp(SMOKE1, k));
      n++;
    }
    this.smoke.count = n;
    this.smoke.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.flameGeo.dispose();
    this.smokeGeo.dispose();
    this.flameMat.dispose();
    this.smokeMat.dispose();
  }
}

export class StoryDay2 {
  constructor({ traffic, hud, map, scene, player, camera, city, input, pilot, onStoryProgress = null, onReturnFreeDrive = null }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input, pilot, onStoryProgress, onReturnFreeDrive });
    this.active = false;
    this.siren = false;
    this.clock = 0;
    this.state = 'idle'; // idle · intro · chase · crash · report · done
    this.returnTimer = null;
    this.crashMsgTimer = null;
    this.suspect = null;
    this.crash = null;
    this.fire = null;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.hitWarnAt = -99;
    this.hitCount = 0;

    const decks = traffic.decks;
    const streets = map.streets ?? {};
    this.crimeScene = { x: streets.Wabash?.x ?? -3.5, z: streets.Madison?.z ?? 421.7 };
    const sign = city.jewelersSign ?? { x: 20.92, z: 429.72 };
    // player: squad car on S State St, a few blocks from the Jewelers Center, facing north
    this.playerStart = laneSpotNear(traffic, map, -123, 650, (e) => /State St/i.test(e.name ?? ''), (dx, dz) => dz < -0.5)
      ?? { x: -122.8, z: 650, yaw: Math.PI };
    // suspect: on Wabash right at the Jewelers Center, facing north toward the grocery
    this.suspectStart = laneSpotNear(traffic, map, sign.x, sign.z, (e) => /S? ?Wabash/i.test(e.name ?? ''), (dx, dz) => dz < -0.5)
      ?? { x: 5.1, z: 430, yaw: Math.PI };
    this.released = false;

    // the Ontario St grocery (GROCERS: 44 E Ontario, just east of Wabash): door point on its south wall and
    // the outward normal toward E Ontario St
    const store = GROCERS.find((s) => s.name === 'Ontario St') ?? GROCERS[0];
    const front = store?.fronts?.[0];
    if (front) {
      const [px, pz] = front.p, [qx, qz] = front.q, t = front.door ?? 0.5;
      const wallX = px + (qx - px) * t, wallZ = pz + (qz - pz) * t;
      const road = nearestStreetPoint(map, wallX, wallZ, (e) => /Ontario/i.test(e.name ?? ''));
      let nx = 0, nz = 1;
      if (road) {
        const vx = road.x - wallX, vz = road.z - wallZ, L = Math.hypot(vx, vz) || 1;
        nx = vx / L; nz = vz / L;
      }
      this.groceryWall = { x: wallX, z: wallZ };
      this.groceryNormal = { x: nx, z: nz };
      this.trigger = { x: wallX + nx * SIDEWALK_OUT, z: wallZ + nz * SIDEWALK_OUT };
    } else {
      // fallback: the Ontario St storefront on the map
      this.groceryWall = { x: 3.04, z: -851.1 };
      this.groceryNormal = { x: 0, z: 1 };
      this.trigger = { x: 3.04, z: -840.1 };
    }

    // road-distance table to the junction nearest the trigger, for the suspect's free driver
    let goal = null, gd = Infinity;
    for (const n of map.nodes) {
      if (!traffic.outAll?.[n.id]?.length) continue;
      const d = Math.hypot(n.x - this.trigger.x, n.z - this.trigger.z);
      if (d < gd) { gd = d; goal = n; }
    }
    this.goalDist = goal ? pilot.distancesTo(goal.id) : null;

    // The suspect's getaway route is baked in start(), after the story mode has installed the Ontario St
    // roadblock, so the route avoids the closed stretch and its barriers. The racing AI follows this
    // spline; if the bake ever fails the old lane driver is the fallback.
    this.suspectRoute = null;
    this.suspectPace = SUSPECT_BASE_PACE;

    // the usual bobbing red chevron over the suspect
    this.marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.75, 1.3, 4).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color: '#ff3b4a' }),
    );
    this.marker.visible = false;
    scene.add(this.marker);
  }

  /** Bake the getaway path with the active roadblock: no transit on the closed edge, no approach over it, and its barriers are solid. */
  bakeSuspectRoute() {
    const geom = ontarioBlockGeometry(this.map);
    const opts = { trials: SUSPECT_BAKE_TRIALS, city: this.city };
    if (geom) {
      const poles = (this.city?.poles?.list ?? []).map((p) => ({
        x: p.x, z: p.z,
        r: p.col?.r ?? (p.kind === 'signal' ? 0.35 : 0.3),
        kind: p.kind,
      }));
      const blockers = [];
      for (const end of [geom.west, geom.east]) {
        const rx = -end.dz, rz = end.dx;
        const reach = geom.w / 2 + 4.2;
        for (let lat = -reach; lat <= reach + 1e-6; lat += 1.0) {
          blockers.push({ x: end.x + rx * lat, z: end.z + rz * lat, r: 0.75, kind: 'roadblock' });
        }
      }
      opts.staticProps = [...poles, ...blockers];
      opts.closedEdges = new Set([geom.edge.id]);
      opts.blockedPoint = (x, z) => geom.isClosedPoint(x, z, 1.8);
    }
    try {
      const baked = bakePointRoute(
        this.map,
        { x: this.suspectStart.x, z: this.suspectStart.z },
        { x: this.trigger.x, z: this.trigger.z },
        opts,
      );
      if (baked?.waypoints?.length >= 2) return racerRouteFromWaypoints(this.map, baked.waypoints);
    } catch (err) {
      console.error('Day 2 suspect route bake failed:', err);
    }
    return null;
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    if (!this.suspectRoute) this.suspectRoute = this.bakeSuspectRoute();
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    clearTimeout(this.crashMsgTimer);
    this.crashMsgTimer = null;
    this.active = true;
    this.clock = 0;
    this.state = 'intro';
    this.released = false;
    this.hitWarnAt = -99;
    this.hitCount = 0;
    this.crashSeen = false;
    this.suspectPace = SUSPECT_BASE_PACE;
    this.input.cutscene = true; // hold the squad car until the dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.clear();
    this.player.reset(this.playerStart.x, this.playerStart.z, this.playerStart.yaw);
    this.player.vel.set(0, 0);

    const baseCruise = SUSPECT_TOP * SUSPECT_BASE_PACE;
    const car = this.traffic.addAmbientVehicle('sedan', SUSPECT_COLOR, null, {
      at: { edge: this.suspectStart.edge, dir: this.suspectStart.dir, lane: this.suspectStart.lane, s: this.suspectStart.s },
      suspect: true, chased: true, cruise: baseCruise, base: baseCruise, accel: SUSPECT_ACCEL, brakeRate: 30, speedMul: 1, turnV: 17, mass: 1.35,
      speed: 0, hold: true, // waits at the Jewelers Center until the squad car has it in view
    });
    if (car) {
      this.suspect = car;
      car.pace = SUSPECT_BASE_PACE;
      if (this.suspectRoute) {
        // autonomous racing AI on the baked one-way spline; start from the suspect's grid spot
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
      } else {
        this.pilot.attach(car, () => ({ x: this.trigger.x, z: this.trigger.z, dist: this.goalDist }), { swerve: 1.6 });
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

  clear() {
    if (this.fire) { this.fire.dispose(); this.fire = null; }
    if (this.suspect) { this.traffic.removeSuspect(this.suspect); this.suspect = null; }
    if (this.marker) this.marker.visible = false;
    this.crash = null;
  }

  stop() {
    clearTimeout(this.returnTimer);
    this.returnTimer = null;
    clearTimeout(this.crashMsgTimer);
    this.crashMsgTimer = null;
    this.active = false;
    this.siren = false;
    this.state = 'idle';
    this.input.cutscene = false;
    this.phone?.reset();
    this.clear();
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  // --- cell phone ---------------------------------------------------------------------------------------
  /** Send one scripted phone trigger: full screen for start / crash report, banner for sight / hit. */
  phoneTrigger(key, { onContinue = null } = {}) {
    const trig = DAY2_PHONE_SCRIPT.triggers[key];
    if (!trig) return;
    const sender = DAY2_PHONE_SCRIPT.contacts[trig.sender] ?? { name: trig.sender };
    let card = null;
    if (key === 'start' && trig.card) {
      card = { ...trig.card };
      if (this.hud?.renderMapCrop) {
        card.mapImage = this.hud.renderMapCrop(this.crimeScene.x, this.crimeScene.z, trig.card.mapRadius ?? 220, 512);
      } else if (this.hud?.worldImage) {
        card.map = { image: this.hud.worldImage, bounds: this.map.bounds, x: this.crimeScene.x, z: this.crimeScene.z, radius: trig.card.mapRadius ?? 220 };
      }
    }
    if (!this.phone) {
      if (trig.mode === 'full') onContinue?.();
      return;
    }
    let message = trig.message, messages = trig.messages;
    if (key === 'hit') {
      const lines = messages ?? [];
      message = lines.length ? lines[Math.min(this.hitCount - 1, lines.length - 1)] : '';
      messages = null;
    }
    this.phone.receive({ sender, message, messages, mode: trig.mode, ms: trig.ms, button: trig.button ?? 'CONTINUE', card, onContinue, revealMs: trig.revealMs, thread: trig.thread ?? null, outbound: trig.outbound ?? false });
  }

  /** Player contact never spins the suspect out or busts it early; it rides the hit out and dispatch warns. */
  onHit(car) {
    if (!this.active || car !== this.suspect) return false;
    if (this.state === 'chase' && this.clock - this.hitWarnAt > HIT_WARN_COOLDOWN) {
      this.hitWarnAt = this.clock;
      this.hitCount = (this.hitCount ?? 0) + 1;
      this.phoneTrigger('hit');
    }
    return true;
  }

  /** Is the suspect's car in view from the squad car: close enough, on screen and not hidden by a building? */
  inView(s) {
    if (!this.camera || !s.model.root.visible) return false;
    const P = this.player.pos;
    if (Math.hypot(s.pos.x - P.x, s.pos.z - P.z) > RELEASE_DIST) return false;
    if (this.traffic.sight?.sees && !this.traffic.sight.sees(s.pos.x, s.pos.z, { r: 2 })) return false;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(s.model.root.position, 2.2));
  }

  /**
   * Pursuit rubber-banding: until the squad car is within 20 m the suspect runs 5 mph slower than the
   * player; inside 20 m it pulls away at max pace.
   */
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

  /** Never let the suspect be pinned for good before the scripted crash zone: nudge it back along the baked line. */
  keepSuspectMoving(s, dt) {
    if (this.state !== 'chase' || !this.released || this.suspectRoute == null) return;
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

  /** Put the suspect car at a world pose (used by the scripted crash). */
  placeSuspect(x, z, yaw) {
    const s = this.suspect, r = s.model.root;
    const surf = Math.max(0, this.city.surface.heightAt(x, z));
    r.position.set(x, groundAt(x, z) + surf, z);
    r.rotation.order = 'YXZ';
    r.rotation.y = yaw;
    r.visible = true;
    s.pos.x = x; s.pos.z = z; s.pos.dx = Math.sin(yaw); s.pos.dz = Math.cos(yaw);
    s.yaw = yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (let i = 0; i < s.offsets.length; i++) {
      s.circles[i].x = x + fx * s.offsets[i];
      s.circles[i].z = z + fz * s.offsets[i];
    }
  }

  /** The suspect is in the trigger zone: take the wheel, line up on the grocery door and ram the wall. */
  beginCrash() {
    const s = this.suspect;
    if (!s) { this.finishDay(); return; }
    const n = this.groceryNormal, wall = this.groceryWall, half = s.half ?? 2.4;
    const x0 = s.pos.x, z0 = s.pos.z;
    const yaw0 = s.yaw ?? Math.atan2(s.pos.dx, s.pos.dz);
    const x1 = wall.x + n.x * (half + 0.35), z1 = wall.z + n.z * (half + 0.35);
    const yaw1 = Math.atan2(-n.x, -n.z);
    const dist = Math.hypot(x1 - x0, z1 - z0);
    // Hands-off crash path: the suspect keeps its run along the street, then the rear steps out and it
    // fishtails before slamming into the storefront. Cubic Bezier: forward run, then a late turn into the wall.
    const fx0 = Math.sin(yaw0), fz0 = Math.cos(yaw0);
    const tx = -n.x, tz = -n.z; // heading straight into the wall (yaw1)
    const c1x = x0 + fx0 * 7, c1z = z0 + fz0 * 7; // keep charging down the street first
    const c2x = x1 - tx * 8, c2z = z1 - tz * 8; // line up at the wall for the final spin
    // freeze the traffic sim for this car: day2 moves it by hand through the wreck
    s.caught = true;
    s.hold = true;
    s.speed = 0;
    s.knock = null;
    s.ai = null;
    s.path = null;
    this.crash = { t: 0, T: clamp(0.5 + dist / 70, 0.55, 0.85), x0, z0, x1, z1, yaw0, yaw1, c1x, c1z, c2x, c2z };
    this.state = 'crash';
    this.hudUpdate();
  }

  updateCrash(dt) {
    const c = this.crash, s = this.suspect;
    if (!c || !s) { this.finishDay(); return; }
    c.t += dt;
    const k = clamp(c.t / c.T, 0, 1);
    const u = k * (0.8 + 0.2 * k); // rolls at speed, then accelerates into the wall
    const w = 1 - u;
    // cubic Bezier position: forward run past the store, then a late sweeping turn into the wall
    const x = w * w * w * c.x0 + 3 * w * w * u * c.c1x + 3 * w * u * u * c.c2x + u * u * u * c.x1;
    const z = w * w * w * c.z0 + 3 * w * w * u * c.c1z + 3 * w * u * u * c.c2z + u * u * u * c.z1;
    // yaw swings into the turn and wobbles: the tail steps out (fishtail), then corrects before impact
    const turn = clamp((u - 0.22) / 0.56, 0, 1), e = turn * turn * (3 - 2 * turn);
    const wt = clamp((u - 0.22) / 0.78, 0, 1);
    const fish = Math.sin(wt * Math.PI * 6) * 0.42 * Math.sin(wt * Math.PI);
    const yaw = c.yaw0 + wrap(c.yaw1 - c.yaw0) * e + fish;
    this.placeSuspect(x, z, yaw);
    if (k >= 1) {
      s.model.root.rotation.x = -0.035; // nose dipped into the wall
      s.model.root.rotation.z = 0.055; // a slight list on the wreck
      this.fire = new CarFire(s);
      this.state = 'report';
      this.siren = false;
      this.crashSeen = false;
      lampLevels.polR.value = lampLevels.polB.value = 0;
      this.hudUpdate();
      // The phone only opens 1.5 s after the player has actually seen the crash site. If the suspect got
      // away, the player keeps driving until the wreck is in view; the car is held once the phone opens.
      this.updateCrashReport();
    }
  }

  /** Is the wrecked car (the crash site) close, on screen and not hidden behind a building? */
  crashSiteInView() {
    const c = this.crash, s = this.suspect;
    if (!c || !s) return true;
    if (!this.camera) return true;
    const P = this.player.pos;
    if (Math.hypot(c.x1 - P.x, c.z1 - P.z) > RELEASE_DIST) return false;
    if (this.traffic.sight?.sees && !this.traffic.sight.sees(c.x1, c.z1, { r: 2 })) return false;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(c.x1, groundAt(c.x1, c.z1) + 1.2, c.z1));
  }

  updateCrashReport() {
    if (this.state !== 'report' || this.crashSeen || !this.crashSiteInView()) return;
    this.crashSeen = true;
    // 1.5 s after the player first sees the crash site, hold the car and open the crash report phone
    clearTimeout(this.crashMsgTimer);
    this.crashMsgTimer = setTimeout(() => {
      this.crashMsgTimer = null;
      if (!this.active || this.state !== 'report') return;
      this.input.cutscene = true;
      this.player.vel.set(0, 0);
      this.phoneTrigger('crash', {
        onContinue: () => {
          if (!this.active || this.state !== 'report') return;
          this.input.cutscene = false;
          this.finishDay();
        },
      });
    }, 1500);
  }

  /** Crash report closed: save Day 2 complete, show the completion card, then return to Free Drive. */
  finishDay() {
    this.state = 'done';
    this.input.cutscene = false;
    this.player.vel.set(0, 0);
    storeDayProgress(completeDay(loadDayProgress(), DAY_ID));
    this.onStoryProgress?.();
    this.hud.card('DAY 2 COMPLETE', [], 4200);
    this.hud.cue('chime');
    this.hudUpdate();
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.active && this.state === 'done') this.onReturnFreeDrive?.();
    }, 4200); // let the completion card show, then return to Free Drive in the default car
  }

  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    // lightbar: red / blue double flashes while the pursuit is live
    this.siren = this.state === 'chase' || this.state === 'crash';
    if (this.siren) {
      const t = (this.clock * 3.2) % 2, ph = t % 1, on = ph < 0.2 || (ph > 0.32 && ph < 0.52);
      lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
      lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    } else {
      lampLevels.polR.value = lampLevels.polB.value = 0;
    }

    if (this.state === 'chase') {
      const s = this.suspect;
      if (!s) { this.finishDay(); return; }
      // it waits at the Jewelers Center until the squad car has it in view, then floors it
      if (!this.released && this.inView(s)) {
        this.released = true;
        s.hold = false;
        s.speed = 10;
        s.model.brake.visible = false;
        this.phoneTrigger('sight');
      }
      if (this.released) {
        this.updateSuspectPace(dt, s);
        this.keepSuspectMoving(s, dt);
      }
      const atTrigger = Math.hypot(s.pos.x - this.trigger.x, s.pos.z - this.trigger.z) < TRIGGER_R;
      const atRouteEnd = this.suspectRoute && s.ai?.splS != null && s.ai.splS >= this.suspectRoute.line.length - 6;
      if (this.released && (atTrigger || atRouteEnd)) this.beginCrash();
    } else if (this.state === 'crash') {
      this.updateCrash(dt);
    } else if (this.state === 'report') {
      this.updateCrashReport();
    }
    // the usual bobbing suspect chevron over the car while the pursuit is live
    const s = this.suspect, live = s && (this.state === 'chase' || this.state === 'crash');
    this.marker.visible = !!live;
    if (live) {
      const q = s.model.root.position;
      this.marker.position.set(q.x, q.y + 4.2 + Math.sin(this.clock * 4) * 0.25, q.z);
      this.marker.rotation.y += dt * 2;
    }
    if (this.fire) this.fire.update(dt);
    this.hudUpdate();
  }

  /** No GPS route line: the suspect moves, so the minimap blip / rim arrow follows it. */
  gps() {
    return null;
  }

  /** A live pursuit may fire a city drop. */
  onTask() {
    return this.active && this.state === 'chase';
  }

  /** Suspect position for the minimap while it is moving; after the crash there is no target. */
  target() {
    if (!this.active || !this.suspect) return null;
    if (this.state === 'chase' || this.state === 'crash') return { x: this.suspect.pos.x, z: this.suspect.pos.z };
    return null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'intro' || this.state === 'chase' || this.state === 'crash' || this.state === 'report') this.hud.setMission({ timer: STORY_WEEK.title, tank: 'Day 2' });
    else if (this.state === 'done') this.hud.setMission({ timer: 'DAY 2 COMPLETE' });
  }
}
