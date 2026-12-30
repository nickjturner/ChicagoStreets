// day3.js — Week 2, Day 3 (Police Squad Car / Officer Lawson: Live Overlap, Crane Drop & Takedown).
//
// Starts on patrol on Solidarity Dr midway between the Adler Planetarium and the Shedd Aquarium, heading west,
// and responds to the tailgate lot. An AI CFD engine is already
// spraying the first fire while the rival fan's muscle car idles in the lot. The moment Officer Lawson
// gets visual contact with the lot, the exact Day 2 escape replays: the suspect peels out, hits the
// second tailgate grill and parked car (starting a second fire) and flees onto S Special Olympics Dr.
//
// The pursuit route uses the existing racing-AI point-to-point route baker: lot -> S Michigan Ave ->
// west on E 11th St past the construction site, then on to the Eisenhower Expressway escape point.
// During the scripted opening the suspect paces X metres ahead (mission.config.openingGapMeters) and
// cannot be taken down. As the suspect passes the site, the flatbed pipe truck in the right-hand lane
// loses its load to the left, spilling steel pipes across the road between it and the player. Once the
// player gets past the spilled pipes, normal PolicePursuit takedown rules take over (standard 15 mph side/nose spin-out;
// ramming the suspect never warns). Branch A: takedown -> arrested. Branch B: escape trigger -> gone.
import * as THREE from 'three';
import { bakePointRoute } from '../../route-baker.js';
import { PolicePursuit } from '../../modes/police.js';
import { hitTier } from '../../modes/collisions.js';
import { buildCarModel, PartBuilder } from '../../car.js';
import { lampLevels, vehicleMaterial } from '../../materials.js';
import { CellPhone } from '../cell-phone.js';
import { WEEK2_DAY3_PHONE_SCRIPT } from './day3-phone-script.js';
import { loadWeekDayProgress, storeWeekDayProgress, completeWeekDay } from '../story-progress.js';
import { STADIUM, TAILGATE_FIRE_ZONE, surfaceY } from './stadium.js';
import { clamp, laneSpotNear, racerRouteFromWaypoints, previewCard } from './common.js';

const DAY_ID = 'w2-d3';
const WEEK_ID = 'week-2';
const SUSPECT_KIND = 'sport'; // modified muscle car
const SUSPECT_COLOR = '#c8323c';
const SUSPECT_TOP = 44; // m/s: base top speed of the baked racing line (route-baker vMax)
const SUSPECT_ACCEL = 30; // m/s²: quick launch / hard acceleration on the getaway
const SUSPECT_BASE_PACE = 0.94; // suspect's own chase pace once the crane block event is over
const SUSPECT_BAKE_TRIALS = 80;
const PIPE_DROP_LAND_TIME = 1.0; // s: pipes off the bed and down on the road
const CIVILIAN_HIT_COOLDOWN = 1.5; // s: one escalation step per civilian contact
const E11TH_STAGE = Object.freeze({ x: 80, z: 1828 }); // route target on E 11th St after passing the pipe spill
const PIPE_SITE = Object.freeze({ x: 130, z: 1827 }); // E 11th St pipe-truck set-piece (north kerb, westbound lane)

/** Live-editable Day 3 tuning (also on the mission in the Dev inspector: __chicago.modes.missions.storyWeek2Day3.config). */
export const DAY3_CONFIG = Object.freeze({
  openingGapMeters: 58, // X: suspect paces this far ahead of Officer Lawson during the opening
  openingHoldGap: 140, // m: far ahead of the player (kept for tuning; the suspect slows but never stops dead)
  pipeClipAhead: 6, // m east of the truck centre where the suspect reaches it (fallback trigger if the clip miss)
  pipeSpillSideShove: 3.2, // m/s of extra leftward shove so the load crosses the road
  blockPassMargin: 5, // m past the spill before normal takedowns unlock
  escapeRadius: 28, // m: reaching this zone on the Eisenhower Expressway is a clean escape
  escapeDist: 230, // m: out of sight this far away (same as normal PolicePursuit escape distance)
  escapeGrace: 2, // s out of sight before the suspect is gone (normal PolicePursuit grace)
  escapeCatchTime: 30, // s min chase time before the out-of-sight escape rule applies (normal PolicePursuit)
  lotSightRadius: 95, // m: Officer Lawson must get this close to the lot with line of sight to trigger
});

const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();

/** Flame cone cluster for the staged tailgate fires. */
function makeFlames(x, z, y, radius, count = 10) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const geo = new THREE.ConeGeometry(0.42, 1.5, 5).translate(0, 0.75, 0);
  const cols = ['#fff1a6', '#ffd23f', '#ff9a2a', '#ff6a1a', '#e8361e'];
  const list = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: cols[i % cols.length], transparent: true, opacity: 0.92, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    const a = (i / count) * Math.PI * 2 + (i % 3) * 0.7;
    const r = radius * (0.15 + 0.8 * ((i * 7) % 5) / 5);
    m.position.set(Math.cos(a) * r, (i % 3) * 0.25, Math.sin(a) * r);
    const s = 0.7 + ((i * 3) % 4) * 0.16;
    m.userData.base = s;
    m.userData.phase = i * 1.7;
    list.push(m);
    group.add(m);
  }
  return { group, list };
}

/** Dark smoke puffs rising from a staged fire. */
function makeSmoke(x, z, y, radius, count = 5) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const geo = new THREE.IcosahedronGeometry(0.55, 0);
  const list = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: '#595563', transparent: true, opacity: 0.3, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    const a = i * 1.9;
    m.position.set(Math.cos(a) * radius * 0.45, 1 + i * 0.8, Math.sin(a) * radius * 0.45);
    m.userData.phase = i / count;
    list.push(m);
    group.add(m);
  }
  return { group, list };
}

/** Point a unit cylinder (height 1 along +Y) from a to b. */
function aimStream(mesh, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz) || 0.01;
  mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(_up, _dir.set(dx / len, dy / len, dz / len));
  return len;
}

/** One tailgate grill prop (same silhouette as Week 2 Day 2's burning grills). */
function buildGrill(x, z, y, yaw = 0) {
  const gp = new PartBuilder();
  gp.box(0, 0.82, 0, 0.9, 0.26, 0.6, '#2c2e36');
  gp.box(0, 1.02, 0, 0.94, 0.1, 0.64, '#3a3d47');
  for (const sx of [-0.34, 0.34]) for (const sz of [-0.2, 0.2]) gp.box(sx, 0.38, sz, 0.07, 0.7, 0.07, '#22242b');
  gp.box(0, 0.9, 0.34, 0.92, 0.88, 0.06, '#1f2128');
  const grill = new THREE.Mesh(gp.build().geometry, vehicleMaterial());
  grill.castShadow = true;
  grill.position.set(x, y, z);
  grill.rotation.y = yaw;
  return grill;
}

export class StoryWeek2Day3 extends PolicePursuit {
  constructor(deps) {
    super(deps);
    this.input = deps.input; // PolicePursuit does not keep the input state; Day 3 holds the car during dispatch
    this.onStoryProgress = deps.onStoryProgress ?? null;
    this.onReturnFreeDrive = deps.onReturnFreeDrive ?? null;
    this.phone = typeof document === 'undefined' ? null : new CellPhone();
    this.config = { ...DAY3_CONFIG };
    this.state = 'idle'; // idle · intro · respond · escapeEvent · opening · pursuit · caught · escaped · done
    this.returnTimer = null;
    this.released = false;
    this.sightDone = false;
    this.chaseT = 0;
    this.collateralHits = 0;
    this.stage = null;
    this.craneDropSpeed = 0;
    this.pipeDropped = false;
    this.pipeDropAge = 0;
    this.pipeSpill = deps.pipeSpill ?? null;
    this.pipeSpot = null;
    this.pipeSpillX = null;
    this.pipeSpillZ = null;
    this.exitClosures = [];
    this.e11thClosures = [];
    this.spotted = false;
    this.hiddenFor = 0;
    this.escapeEvent = null;

    const accept = (e) => /Special Olympics/i.test(e.name ?? '');
    const acceptSolidarity = (e) => /Solidarity/i.test(e.name ?? '');
    this.suspectStart = laneSpotNear(this.traffic, this.map, STADIUM.pursuitStart.x, STADIUM.pursuitStart.z, accept, (dx) => dx < 0)
      ?? laneSpotNear(this.traffic, this.map, STADIUM.pursuitStart.x, STADIUM.pursuitStart.z, accept)
      ?? { x: STADIUM.pursuitStart.x, z: STADIUM.pursuitStart.z, yaw: -Math.PI / 2, edge: null };
    // Officer Lawson starts on Solidarity Dr midway between the Adler Planetarium and the Shedd Aquarium, heading west
    this.playerStart = laneSpotNear(this.traffic, this.map, STADIUM.playerPursuitStart.x, STADIUM.playerPursuitStart.z, acceptSolidarity, (dx) => dx < -0.5)
      ?? laneSpotNear(this.traffic, this.map, STADIUM.playerPursuitStart.x, STADIUM.playerPursuitStart.z, acceptSolidarity, (dx, dz) => dz > 0.5 && dx < 0.5)
      ?? { x: STADIUM.playerPursuitStart.x, z: STADIUM.playerPursuitStart.z, yaw: -Math.PI / 2 };
    this.escapePoint = { x: STADIUM.escapePoint.x, z: STADIUM.escapePoint.z };
    this.suspectRoute = null;
    this.suspectPace = SUSPECT_BASE_PACE;
  }

  /** Bake the two-leg suspect line with the existing racing-AI route baker (lot -> E 11th St -> escape). */
  bakeSuspectRoute() {
    try {
      const from = { x: this.suspectStart.x, z: this.suspectStart.z };
      const first = bakePointRoute(this.map, from, E11TH_STAGE, { trials: SUSPECT_BAKE_TRIALS, city: this.city });
      const second = bakePointRoute(this.map, E11TH_STAGE, this.escapePoint, { trials: SUSPECT_BAKE_TRIALS, city: this.city });
      if (first?.waypoints?.length >= 2 && second?.waypoints?.length >= 2) {
        return racerRouteFromWaypoints(this.map, [...first.waypoints, ...second.waypoints.slice(1)]);
      }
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
    this.craneDropSpeed = 0;
    this.pipeDropped = false;
    this.pipeDropAge = 0;
    this.spotted = false;
    this.hiddenFor = 0;
    this.openLotExit();
    this.openE11th();
    this.escapeEvent = null;
    this.input.cutscene = true; // hold the squad car until the dispatch alert is accepted
    this.phone?.reset();
    this.hud.card(null);
    this.hud.toast(null);
    // the existing stadium tailgate props/scene stay ON for every Week 2 day; smoke is active at the start of Day 3
    this.city.tailgate?.setForce?.(true);
    this.city.tailgate?.setSmoke?.(true);
    // fans near the fires stand well back on the far side of the lot; the rest keep tailgating
    this.city.tailgate?.setFireSafeZone?.(TAILGATE_FIRE_ZONE);
    this.clear();
    this.clearStage();

    this.player.reset(this.playerStart.x, this.playerStart.z, this.playerStart.yaw);
    this.player.vel.set(0, 0);

    this.setupStage();
    this.closeE11th();
    this.hudUpdate();
    this.phoneTrigger('start', {
      onContinue: () => {
        if (!this.active || this.state !== 'intro') return;
        this.state = 'respond';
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
    this.openLotExit();
    this.openE11th();
    this.clearStage();
    this.city.tailgate?.setFireSafeZone?.(null);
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
      card, onContinue, thread: trig.thread ?? null, revealMs: trig.revealMs, outbound: trig.outbound ?? false,
    });
  }

  // --- staged tailgate scene ----------------------------------------------------------------------------
  /** Build the CFD engine, both tailgate fires and the idle rival car at the south lot. */
  setupStage() {
    const lotX = STADIUM.tailgateFire.x, lotZ = STADIUM.tailgateFire.z;
    const lotY = (x, z) => surfaceY(this.city, x, z);
    const group = new THREE.Group();
    group.name = 'week2-day3-tailgate-stage';
    this.scene.add(group);
    const S = (this.stage = {
      group, t: 0, cols: [], flames: [], smokes: [], stream: null, engine: null, suspect: null, second: null,
    });
    // keep the base class clear() from touching stage colliders; use a local list
    const cols = [];
    const addCol = (x, z, r) => { const c = this.city.world?.addCircle?.(x, z, r); if (c) cols.push(c); };
    S.cols = cols;

    // first fire props: burning SUV + grill (same spots as Day 2)
    const firstCarX = lotX - 6, firstCarZ = lotZ - 1;
    const firstCar = buildCarModel('suv', '#8a2a2a');
    firstCar.beam.visible = false;
    firstCar.root.position.set(firstCarX, lotY(firstCarX, firstCarZ) + 0.08, firstCarZ);
    firstCar.root.rotation.y = Math.PI / 2;
    group.add(firstCar.root);
    addCol(firstCarX, firstCarZ, 1.7);

    const firstGrillX = lotX - 11, firstGrillZ = lotZ + 2;
    group.add(buildGrill(firstGrillX, firstGrillZ, lotY(firstGrillX, firstGrillZ), 0.5));
    addCol(firstGrillX, firstGrillZ, 0.55);

    const f1a = makeFlames(firstCarX, firstCarZ, lotY(firstCarX, firstCarZ) + 0.25, 1.25, 11);
    const f1b = makeFlames(firstGrillX, firstGrillZ, lotY(firstGrillX, firstGrillZ) + 0.8, 0.65, 7);
    const s1a = makeSmoke(firstCarX, firstCarZ, lotY(firstCarX, firstCarZ), 1.2, 5);
    const s1b = makeSmoke(firstGrillX, firstGrillZ, lotY(firstGrillX, firstGrillZ), 0.7, 4);
    group.add(f1a.group, f1b.group, s1a.group, s1b.group);
    S.flames.push(f1a, f1b);
    S.smokes.push(s1a, s1b);

    // AI CFD fire engine spraying the first fire (visual model + water stream), parked east of the exit aisle
    const engineX = lotX + 4.5, engineZ = lotZ + 1.5;
    const engine = buildCarModel('fire', '#c8202a');
    if (engine.beam) engine.beam.visible = false;
    engine.root.position.set(engineX, lotY(engineX, engineZ) + 0.08, engineZ);
    engine.root.rotation.y = Math.atan2(firstCarX - engineX, firstCarZ - engineZ);
    group.add(engine.root);
    addCol(engineX, engineZ, 1.9);
    S.engine = engine.root;
    const stream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.22, 1, 6),
      new THREE.MeshBasicMaterial({ color: '#bfe8ff', transparent: true, opacity: 0.8, depthWrite: false }),
    );
    stream.name = 'week2-day3-cfd-water';
    group.add(stream);
    S.stream = stream;
    S.streamFrom = { x: engineX, y: lotY(engineX, engineZ) + 3.0, z: engineZ };
    S.streamTo = { x: firstCarX, y: lotY(firstCarX, firstCarZ) + 1.3, z: firstCarZ };
    aimStream(stream, S.streamFrom, S.streamTo);

    // second fire props (unburned tailgate grill + parked car by the lot exit; they ignite when the suspect hits them)
    const sc = STADIUM.rivalCrashCar, sg = STADIUM.rivalCrashGrill;
    const secondCarX = sc.x, secondCarZ = sc.z;
    const secondCar = buildCarModel('sedan', '#556b8a');
    secondCar.beam.visible = false;
    secondCar.root.position.set(secondCarX, lotY(secondCarX, secondCarZ) + 0.08, secondCarZ);
    secondCar.root.rotation.y = sc.yaw;
    group.add(secondCar.root);
    addCol(secondCarX, secondCarZ, 1.6);

    const secondGrillX = sg.x, secondGrillZ = sg.z;
    group.add(buildGrill(secondGrillX, secondGrillZ, lotY(secondGrillX, secondGrillZ), sg.yaw));
    addCol(secondGrillX, secondGrillZ, 0.55);

    const f2a = makeFlames(secondCarX, secondCarZ, lotY(secondCarX, secondCarZ) + 0.25, 1.2, 10);
    const f2b = makeFlames(secondGrillX, secondGrillZ, lotY(secondGrillX, secondGrillZ) + 0.8, 0.65, 7);
    const s2a = makeSmoke(secondCarX, secondCarZ, lotY(secondCarX, secondCarZ), 1.1, 4);
    const s2b = makeSmoke(secondGrillX, secondGrillZ, lotY(secondGrillX, secondGrillZ), 0.65, 3);
    group.add(f2a.group, f2b.group, s2a.group, s2b.group);
    f2a.group.visible = f2b.group.visible = false;
    s2a.group.visible = s2b.group.visible = false;
    S.second = { flames: [f2a, f2b], smokes: [s2a, s2b] };

    // the rival fan's muscle car, idling near the west exit until Officer Lawson sees the lot
    const idleX = STADIUM.rivalIdle.x, idleZ = STADIUM.rivalIdle.z;
    const suspect = buildCarModel(SUSPECT_KIND, SUSPECT_COLOR);
    if (suspect.beam) suspect.beam.visible = false;
    suspect.root.position.set(idleX, lotY(idleX, idleZ) + 0.08, idleZ);
    suspect.root.rotation.y = Math.atan2((lotX - 23.5) - idleX, (lotZ + 1) - idleZ);
    group.add(suspect.root);
    S.suspect = { model: suspect, x: idleX, z: idleZ };

    // the flatbed's waiting spot: E 11th St right-hand (westbound) lane, north kerb side
    const accept11 = (e) => /E 11th St/i.test(e.name ?? '');
    this.pipeSpot = laneSpotNear(this.traffic, this.map, PIPE_SITE.x, PIPE_SITE.z, accept11, (dx) => dx < -0.5)
      ?? laneSpotNear(this.traffic, this.map, PIPE_SITE.x, PIPE_SITE.z, accept11);
    this.pipeSpillX = this.pipeSpot?.x ?? PIPE_SITE.x;
    this.pipeSpillZ = this.pipeSpot?.z ?? PIPE_SITE.z;
    // the loaded flatbed stands in the right-hand lane waiting from the start of the mission
    const ps = this.pipeSpill;
    ps?.stationTruck?.(this.pipeSpot, this.player);
    if (ps?.car) {
      // the suspect clipping the waiting flatbed triggers the spill
      ps.car.onImpact = (closing) => {
        if (closing > 1 && !this.pipeDropped && (this.state === 'opening' || this.state === 'pursuit')) {
          this.dropPipeTruck(Math.abs(this.suspect?.speed ?? 0));
        }
      };
    }
  }

  /** Pack away the scripted pipe spill (if any) and hand the flatbed back to the traffic. */
  releasePipeSpill() {
    const ps = this.pipeSpill;
    if (!ps?.car) return;
    if (ps.spot) {
      ps.pack();
      ps.duty = ps.stint();
      ps.spawnT = 0;
      ps.away = 0;
    }
    if (ps.car) {
      ps.car.parked = false;
      ps.car.kerb = false;
      ps.car.hold = false;
      ps.car.noAvoid = false;
      ps.car.onImpact = ps.defaultImpact ?? ps.car.onImpact;
    }
  }

  clearStage() {
    const S = this.stage;
    this.releasePipeSpill();
    if (!S) return;
    for (const c of S.cols) c.off = true;
    this.scene.remove(S.group);
    S.group.traverse((o) => o.geometry?.dispose?.());
    for (const f of S.flames ?? []) for (const m of f.list) m.material?.dispose?.();
    for (const s of S.smokes ?? []) for (const m of s.list) m.material?.dispose?.();
    S.stream?.material?.dispose?.();
    this.stage = null;
    this.escapeEvent = null;
  }

  igniteSecondFire() {
    const S = this.stage;
    if (!S?.second) return;
    for (const f of S.second.flames) { f.group.visible = true; S.flames.push(f); }
    for (const s of S.second.smokes) { s.group.visible = true; S.smokes.push(s); }
  }

  /** Close the lot exit onto S Special Olympics Dr / Lake Shore Dr so the suspect pulls out into clear road. */
  closeLotExit() {
    if (this.exitClosures.length) return;
    const J = { x: 634, z: 2029.7 }; // junction of the lot exit, Roosevelt Rd and S DuSable Lake Shore Dr
    const R = 95;
    const inExit = (x, z) => Math.hypot(x - J.x, z - J.z) < R;
    for (const e of this.map.edges) {
      const name = e.name ?? '';
      const exitStreet = /S Special Olympics Dr/i.test(name);
      if (!exitStreet && !/E Roosevelt Rd/i.test(name) && !/S DuSable Lake Shore Dr/i.test(name)) continue;
      let near = false;
      for (const [x, z] of e.pts) if (inExit(x, z)) { near = true; break; }
      if (!near) continue;
      const cl = this.traffic.closeStretch?.(e, exitStreet ? () => true : inExit, J);
      if (cl) this.exitClosures.push(cl);
    }
    // move any non-pool vehicle (cruiser, fire engine, flatbed …) off the exit and the junction
    const P = this.player.pos;
    for (const car of [...(this.traffic.cars ?? [])]) {
      if (!car.path || car === this.suspect || car.suspect || car.racer || car.cop || car.pool) continue;
      const d = Math.min(Math.hypot(car.pos.x - J.x, car.pos.z - J.z), Math.hypot(car.pos.x - 715, car.pos.z - 2038));
      if (d < 90) this.traffic.spawnNear?.(car, P.x, P.z, 160, 260);
    }
  }

  openLotExit() {
    for (const cl of this.exitClosures ?? []) this.traffic.openStretch?.(cl);
    this.exitClosures = [];
  }

  /** Close all of E 11th St to ambient traffic during the mission so only the waiting flatbed is on it. */
  closeE11th() {
    if (this.e11thClosures.length) return;
    const on11 = (e) => /E 11th St/i.test(e?.name ?? '');
    for (const e of this.map.edges) {
      if (!on11(e)) continue;
      const cl = this.traffic.closeStretch?.(e, () => true);
      if (cl) this.e11thClosures.push(cl);
    }
    // move any other traffic already on E 11th off it (the waiting flatbed stays)
    const P = this.player.pos;
    for (const car of [...(this.traffic.cars ?? [])]) {
      if (!car.path || car === this.suspect || car === this.pipeSpill?.car) continue;
      if (car.suspect || car.racer || car.cop || car.pool) continue;
      if (on11(car.edge) || on11(car.next?.edge)) this.traffic.spawnNear?.(car, P.x, P.z, 160, 300);
    }
  }

  openE11th() {
    for (const cl of this.e11thClosures ?? []) this.traffic.openStretch?.(cl);
    this.e11thClosures = [];
  }

  /** The exact Day 2 escape: idle muscle car peels out, hits the second grill/car and leaves the lot. */
  beginEscapeEvent() {
    this.closeLotExit();
    const S = this.stage;
    if (!S?.suspect) { this.beginOpening(); return; }
    const lotX = STADIUM.tailgateFire.x, lotZ = STADIUM.tailgateFire.z;
    const idle = STADIUM.rivalIdle;
    // mirrors Day 2: clear exit aisle, one tailgate grill + parked car clipped before the ramp
    const path = [
      { x: idle.x, z: idle.z, v: 0 },
      { x: lotX - 23.5, z: lotZ + 1, v: 18 },
      { x: lotX - 26.8, z: lotZ - 1.4, v: 23, crash: true },
      { x: lotX - 31, z: lotZ, v: 25 },
      { x: lotX - 40, z: lotZ, v: 27 }, // lot exit onto S Special Olympics Dr
      { x: this.suspectStart.x + 44, z: this.suspectStart.z + 5, v: 27 },
      { x: this.suspectStart.x + 22, z: this.suspectStart.z + 2, v: 26 },
      { x: this.suspectStart.x, z: this.suspectStart.z, v: 24 },
    ];
    this.escapeEvent = { path, i: 1, speed: 0, crashed: false };
    this.state = 'escapeEvent';
  }

  updateEscapeEvent(dt) {
    const ev = this.escapeEvent, S = this.stage;
    if (!ev || !S?.suspect) { this.beginOpening(); return; }
    const root = S.suspect.model.root;
    const lotY = (x, z) => surfaceY(this.city, x, z);
    ev.speed = Math.min(ev.path[ev.i]?.v ?? 24, ev.speed + 16 * dt);
    let move = ev.speed * dt;
    const cur = root.position;
    while (move > 0 && ev.i < ev.path.length) {
      const w = ev.path[ev.i];
      const dx = w.x - cur.x, dz = w.z - cur.z, d = Math.hypot(dx, dz);
      if (d > 0.001) root.rotation.y = Math.atan2(dx, dz);
      if (d <= move) {
        cur.x = w.x; cur.z = w.z; cur.y = lotY(w.x, w.z) + 0.08;
        move -= d;
        if (w.crash && !ev.crashed) { ev.crashed = true; this.igniteSecondFire(); }
        ev.i++;
        if (ev.i >= ev.path.length) break;
        ev.speed = Math.min(ev.path[ev.i].v, ev.speed + 5);
      } else {
        cur.x += (dx / d) * move; cur.z += (dz / d) * move;
        cur.y = lotY(cur.x, cur.z) + 0.08;
        move = 0;
      }
    }
    if (ev.i >= ev.path.length) {
      S.group.remove(root);
      S.suspect = null;
      this.escapeEvent = null;
      this.beginOpening();
    }
  }

  // --- suspect creation and opening pursuit --------------------------------------------------------------
  spawnSuspectOnRoute() {
    const baseCruise = SUSPECT_TOP * SUSPECT_BASE_PACE;
    const at = this.suspectStart.edge
      ? { edge: this.suspectStart.edge, dir: this.suspectStart.dir, lane: this.suspectStart.lane, s: this.suspectStart.s }
      : null;
    const car = at ? this.traffic.addAmbientVehicle(SUSPECT_KIND, SUSPECT_COLOR, null, {
      at, suspect: true, chased: true, cruise: baseCruise, base: baseCruise, accel: SUSPECT_ACCEL,
      brakeRate: 30, speedMul: 1, turnV: 17, mass: 1.35, speed: 16, hold: false,
      siren: 'wail', sirenOn: true, // traffic yields to the fleeing suspect
    }) : null;
    if (!car) return null;
    this.suspect = car;
    car.pace = SUSPECT_BASE_PACE;
    if (car.model?.brake) car.model.brake.visible = false;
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
    return car;
  }

  beginOpening() {
    this.state = 'opening';
    this.released = true;
    this.spawnSuspectOnRoute();
    this.sightDone = true;
    this.phoneTrigger('sight'); // CPD Dispatch visual-contact banner
    this.hudUpdate();
  }

  /** Keep the suspect X metres ahead of Officer Lawson during the scripted opening segment. */
  paceOpening(dt, s) {
    const P = this.player, X = Math.max(5, this.config.openingGapMeters);
    const d = Math.hypot(s.pos.x - P.pos.x, s.pos.z - P.pos.z);
    const pSpeed = Math.abs(P.speed ?? 0);
    // keep the suspect rolling while the pipes are coming off the truck, so they always land behind it
    const dropping = this.pipeDropped && this.pipeDropAge < PIPE_DROP_LAND_TIME;
    // never stop dead when far ahead: keep rolling at a slow pace so the suspect is always moving
    s.hold = false;
    if (s.model?.brake) s.model.brake.visible = false;
    // let the gap open a little before easing off, so the suspect never looks like it is waiting
    const slowAt = X + 30;
    const want = pSpeed + (d < X ? (X - d) * 1.1 : 0) - Math.max(0, d - slowAt) * 1.1;
    const lo = dropping ? Math.max(0.12, Math.min(1.12, this.craneDropSpeed / SUSPECT_TOP)) : 0.12;
    const target = clamp(want / SUSPECT_TOP, lo, 1.12);
    const cur = s.pace ?? SUSPECT_BASE_PACE;
    s.pace = cur + (target - cur) * Math.min(1, dt * 3);
    s.cruise = SUSPECT_TOP * s.pace;
    if (s.ai) s.ai.pace = s.pace;
  }

  /** As the suspect clears the E 11th St site, the flatbed in the right-hand lane drops its pipes to the left. */
  dropPipeTruck(speed = 0) {
    if (this.pipeDropped) return;
    this.pipeDropped = true;
    this.craneDropSpeed = Math.max(0, speed);
    this.pipeDropAge = 0;
    const ps = this.pipeSpill, spot = this.pipeSpot;
    if (!ps?.car) return;
    if (!ps.car.path || !spot || ps.car.hasSpilled || Math.hypot(ps.car.pos.x - spot.x, ps.car.pos.z - spot.z) > 3) {
      // safety: the waiting flatbed was moved or packed away, put it back at the site
      if (ps.spot) ps.pack();
      ps.stationTruck?.(spot, this.player);
    }
    const car = ps.car;
    if (!car?.path) return;
    car.parked = false;
    car.kerb = false; // (from here the spill's roadblock band holds the traffic, not a kerb stop)
    car.hold = false;
    car.noAvoid = false;
    car.speed = 0;
    ps.player = this.player;
    ps.duty = 1e9; // stays on the road for the whole set-piece
    ps.away = 0;
    ps.state = 'cruising';
    ps.spill('scripted');
    // bias the load to spill to the truck's left (south, across both lanes of E 11th St)
    const shove = this.config.pipeSpillSideShove ?? 3.2;
    const { fx, fz } = ps.spot ?? { fx: -1, fz: 0 };
    const lx = fz, lz = -fx; // left of the truck's heading
    for (const b of ps.sim?.bodies ?? []) {
      const k = b.kick;
      if (!k) continue;
      k.v[0] += lx * shove;
      k.v[2] += lz * shove;
    }
  }

  enterPursuit(s) {
    this.state = 'pursuit';
    this.released = true;
    this.openLotExit();
    // E 11th St stays closed to ambient traffic until the chase is over
    this.city.tailgate?.setSmoke?.(false); // smoke was for the start of Day 3 at the lot
    if (s) {
      s.hold = false;
      if (s.model?.brake) s.model.brake.visible = false;
      // the pipes are now on the road: resume normal pacing
      this.craneDropSpeed = 0;
      s.pace = SUSPECT_BASE_PACE;
      s.cruise = SUSPECT_TOP * SUSPECT_BASE_PACE;
      if (s.ai) s.ai.pace = SUSPECT_BASE_PACE;
    }
    this.hudUpdate();
  }

  // --- combat / takedowns --------------------------------------------------------------------------------
  /**
   * Traffic contact handler. Ramming the suspect uses standard PolicePursuit onHit once the crane
   * set-piece is over and never warns. During the scripted opening the suspect rides out contact so it
   * cannot be taken down early. Hitting civilian traffic raises the 5-level CPD escalation.
   */
  onHit(car, speed, closing = 0, px = 0, pz = 0) {
    if (!this.active) return false;
    if (car === this.suspect) {
      if (this.state !== 'pursuit') return true; // scripted opening: no takedown and no warning
      return super.onHit(car, speed, closing, px, pz);
    }
    if ((this.state === 'opening' || this.state === 'pursuit') && this.suspect && !this.suspect.caught) {
      const tier = this.clock - (car.week2CivilHitAt ?? -9) > CIVILIAN_HIT_COOLDOWN ? hitTier(this.player.impact) : null;
      if (tier) {
        car.week2CivilHitAt = this.clock;
        this.collateralHits++;
        this.phoneTrigger('hit'); // one escalation level per civilian hit, fifth line repeats
      }
    }
    return false;
  }

  /** After the pipe spill the suspect runs at its own fixed pace, no longer linked to the player. */
  ownSuspectPace(s) {
    s.hold = false;
    if (s.model?.brake) s.model.brake.visible = false;
    s.pace = SUSPECT_BASE_PACE;
    s.cruise = SUSPECT_TOP * SUSPECT_BASE_PACE;
    if (s.ai) s.ai.pace = SUSPECT_BASE_PACE;
  }

  /** If the suspect gets briefly knocked or stalled, nudge it back along its route (not while spinning out). */
  keepSuspectMoving(s, dt) {
    if (this.state !== 'pursuit' || !this.released || !this.suspectRoute) return;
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
    if (this.state !== 'pursuit') return;
    this.openE11th();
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
    if (this.state !== 'pursuit') return;
    this.openE11th();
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

  /** Does Officer Lawson have the tailgate lot in visual range (up close, clear sight and in the camera view)? */
  lotInView() {
    const P = this.player.pos, T = STADIUM.tailgateFire;
    const d = Math.hypot(P.x - T.x, P.z - T.z);
    if (d > this.config.lotSightRadius) return false;
    if (d < 45) return true; // practically on top of the lot
    if (this.traffic.sight?.sees && !this.traffic.sight.sees(T.x, T.z, { r: 6 })) return false;
    if (!this.camera) return true;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(new THREE.Vector3(T.x, surfaceY(this.city, T.x, T.z) + 2, T.z), 10));
  }

  updateStage(dt) {
    const S = this.stage;
    if (!S) return;
    S.t += dt;
    for (const f of S.flames) {
      if (!f.group.visible) continue;
      for (const m of f.list) {
        const k = 0.72 + 0.34 * Math.sin(S.t * 9 + m.userData.phase) + 0.08 * Math.sin(S.t * 17 + m.userData.phase * 2);
        m.scale.set(0.85 + 0.15 * Math.sin(S.t * 7 + m.userData.phase), m.userData.base * k, 0.85 + 0.15 * Math.cos(S.t * 8 + m.userData.phase));
        m.material.opacity = 0.78 + 0.14 * Math.sin(S.t * 11 + m.userData.phase);
      }
    }
    for (const s of S.smokes) {
      if (!s.group.visible) continue;
      for (const m of s.list) {
        const k = (S.t * 0.22 + m.userData.phase) % 1;
        m.position.y = 0.8 + k * 3.8;
        m.scale.setScalar(0.75 + k * 1.1);
        m.material.opacity = 0.32 * (1 - k);
      }
    }
    if (S.stream) {
      S.streamFrom.x = S.streamFrom.x + Math.sin(S.t * 3.1) * 0.002;
      S.streamTo.y += Math.sin(S.t * 13) * 0.004;
      aimStream(S.stream, S.streamFrom, S.streamTo);
      S.stream.material.opacity = 0.62 + 0.22 * Math.sin(S.t * 17);
      S.stream.scale.x = S.stream.scale.z = 0.9 + 0.18 * Math.sin(S.t * 23);
    }
  }

  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    this.updateStage(dt);

    // lightbar: red / blue double flashes while responding and pursuing
    this.siren = this.state === 'respond' || this.state === 'opening' || this.state === 'pursuit' || this.state === 'escapeEvent';
    if (this.siren) {
      const t = (this.clock * 3.2) % 2, ph = t % 1, on = ph < 0.2 || (ph > 0.32 && ph < 0.52);
      lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
      lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    } else {
      lampLevels.polR.value = lampLevels.polB.value = 0;
    }

    if (this.state === 'respond') {
      if (this.lotInView()) {
        this.beginEscapeEvent();
      }
    } else if (this.state === 'escapeEvent') {
      this.updateEscapeEvent(dt);
    } else if (this.state === 'opening') {
      const s = this.suspect;
      if (!s) { this.state = 'pursuit'; this.beginEscaped(); return; }
      this.chaseT += dt;
      if (this.pipeDropped) this.pipeDropAge += dt;
      const eventDone = this.pipeDropped && this.pipeDropAge >= PIPE_DROP_LAND_TIME; // pipes on the road: cut the suspect's link to the player
      if (eventDone) this.ownSuspectPace(s);
      else this.paceOpening(dt, s);
      this.marker.visible = true;
      if (s.model.root.visible) {
        const q = s.model.root.position;
        this.marker.position.set(q.x, q.y + 4.2 + Math.sin(this.clock * 4) * 0.25, q.z);
        this.marker.rotation.y += dt * 2;
      }
      if (this.onScreen(s)) this.spotted = true;
      if (!this.pipeDropped && this.pipeSpillX != null && s.pos.x <= this.pipeSpillX + this.config.pipeClipAhead) {
        // fallback: the suspect reaches the waiting flatbed (the clip contact normally triggers it first)
        this.dropPipeTruck(Math.abs(s.speed ?? 0));
      }
      if (eventDone) {
        const P = this.player.pos;
        if (P.x < this.pipeSpillX - this.config.blockPassMargin) this.enterPursuit(s);
      }
      if (s.spinning) this.spinStep(s, dt); // (just in case it was nudged into a spin)
    } else if (this.state === 'pursuit') {
      const s = this.suspect;
      if (!s) { this.beginEscaped(); return; }
      this.chaseT += dt;
      if (s.spinning) {
        this.spinStep(s, dt); // standard PolicePursuit spin-out -> pullOver -> bust() -> Branch A
      } else {
        this.ownSuspectPace(s);
        this.keepSuspectMoving(s, dt);
        if (s.fishtail) {
          const f = s.fishtail;
          if (!f.done && s.knock) {
            s.knock.w += f.dir * 2.2;
            if (s.knock.drive) s.knock.stun = Math.max(s.knock.stun ?? 0, 0.5);
            f.done = true;
          }
          if ((f.t -= dt) <= 0) s.fishtail = null;
        }
        if (this.state === 'pursuit' && !s.caught) {
          this.marker.visible = !!(s.path || s.ai);
          if (s.model.root.visible) {
            const q = s.model.root.position;
            this.marker.position.set(q.x, q.y + 4.2 + Math.sin(this.clock * 4) * 0.25, q.z);
            this.marker.rotation.y += dt * 2;
          }
          // Branch B: suspect reaches the highway escape trigger, the end of its route, or escapes
          // the way the normal PolicePursuit does: out of sight long enough and far enough away
          const P = this.player.pos;
          const gap = Math.hypot(s.pos.x - P.x, s.pos.z - P.z);
          const seen = this.onScreen(s) && gap < 150;
          const inSight = seen || (this.spotted && this.inSight(s, this.config.escapeDist));
          this.hiddenFor = inSight ? 0 : this.hiddenFor + dt;
          if (seen) this.spotted = true;
          const lost = this.spotted && this.chaseT >= this.config.escapeCatchTime && this.hiddenFor > this.config.escapeGrace;
          const atEscape = Math.hypot(s.pos.x - this.escapePoint.x, s.pos.z - this.escapePoint.z) < this.config.escapeRadius;
          const atRouteEnd = this.suspectRoute && s.ai?.splS != null && s.ai.splS >= this.suspectRoute.line.length - 6;
          if (atEscape || atRouteEnd || lost) this.beginEscaped();
        }
      }
    } else if (this.state === 'caught' || this.state === 'escaped') {
      this.player.vel.set(0, 0);
    }
    if (this.state !== 'opening' && this.state !== 'pursuit' && this.marker) this.marker.visible = false;
    this.hudUpdate();
  }

  gps() {
    if (!this.active) return null;
    if (this.state === 'respond' || this.state === 'escapeEvent') return { x: STADIUM.tailgateFire.x, z: STADIUM.tailgateFire.z };
    return null; // live pursuit: minimap blip / rim arrow follows the suspect
  }

  onTask() {
    return this.active && (this.state === 'respond' || this.state === 'escapeEvent' || this.state === 'opening' || this.state === 'pursuit');
  }

  target() {
    if (!this.active) return null;
    if (this.state === 'respond' || this.state === 'escapeEvent') return { x: STADIUM.tailgateFire.x, z: STADIUM.tailgateFire.z, kind: 'suspect' };
    const s = this.suspect;
    if (!s) return null;
    if (this.state === 'opening') return s.pos;
    return this.state === 'pursuit' && s.path && !s.caught && !s.spinning ? s.pos : null;
  }

  hudUpdate() {
    if (!this.active) return;
    if (this.state === 'intro' || this.state === 'respond' || this.state === 'escapeEvent' || this.state === 'opening' || this.state === 'pursuit' || this.state === 'caught' || this.state === 'escaped') {
      this.hud.setMission({ timer: 'The Rookie', tank: 'Day 3' });
    } else if (this.state === 'done') {
      this.hud.setMission({ timer: 'DAY 3 COMPLETE' });
    }
  }
}
