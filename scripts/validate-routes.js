#!/usr/bin/env node
// validate-routes.js — multi-session validation of the re-baked Street Race pool with active police
// roadblocks. Uses the real TrafficSystem, Pilot and RacePolice classes headlessly (same code as the game).
//
// For each route and session (rank #1 top tier: 2 roadblocks; --stations adds 4 stationed cruisers):
//   • checks roadblock geometry: gap >= 4.5 m, cruiser angles 45–90°, >= 75 m start exclusion
//   • runs a rival along the baked spline with active roadblocks
//   • confirms the rival holds the clean racing line, blasts through the sawhorse gap, and breaks the
//     gap sawhorses without hitting a solid cruiser
//   • in the recovery session, knocks the rival 8 m off-line and confirms a diagonal recovery
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareMap } from '../src/mapData.js';
import { Polyline } from '../src/path.js';
import { resolveLandmarkSpot } from '../src/landmark-anchor.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    if (!a.startsWith('--')) return [a, true];
    const i = a.indexOf('=');
    return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)];
  }),
);
const sessionsPerRoute = Math.max(1, Number(args.sessions ?? 2));
const maxTime = Number(args.maxTime ?? 120);
const stationsOn = !!args.stations; // isolate roadblocks by default; --stations adds the top-tier stationed cruisers
const RIVAL_STYLES = {
  technician: { contact: 0, steer: 1.0 },
  bruiser: { contact: 0.7, steer: 1.04 },
  wildcard: { contact: 0.25, steer: 1.08 },
};
const rivalStyleName = args.style ?? 'technician';
const rivalStyle = { line: 0, inside: 0, wide: 0, wideMax: 3, brake: 1, ...(RIVAL_STYLES[rivalStyleName] ?? RIVAL_STYLES.technician) };
const rivalPace = Number(args.pace ?? (rivalStyleName === 'wildcard' ? 1.08 : rivalStyleName === 'bruiser' ? 1.06 : 1.04));
const dt = Number(args.dt ?? 1 / 24);
const only = args.routes ? new Set(String(args.routes).split(',')) : null;

const manifestPath = args.manifest ? path.resolve(String(args.manifest)) : path.join(root, 'src/data/approved-race-routes.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const rawMap = JSON.parse(fs.readFileSync(path.join(root, 'data/chicago-loop.json'), 'utf8'));
const map = prepareMap(rawMap);

// Build the city first (installs the DOM stub before the THREE-dependent modules load).
const { buildHeadlessCity } = await import('./headless-city.js');
const city = await buildHeadlessCity(map);
const THREE = await import('three');
const { TrafficSystem, Signals } = await import('../src/traffic.js');
const { Pilot } = await import('../src/ai-pilot.js');
const { RacePolice } = await import('../src/modes/race-police.js');
const { TowRope } = await import('../src/tow-rope.js');

const scene = new THREE.Scene();
const signals = new Signals();
const traffic = new TrafficSystem(scene, map, signals, 4242);
traffic.city = city;
traffic.decks = city.decks;
const fakePlayer = {
  pos: { x: 0, z: 0, dx: 0, dz: 1 }, vel: { x: 0, y: 0 }, speed: 0, heading: 0,
  phys: { maxSpeed: 44 }, effects: null, spin: null, wobble: null,
};
traffic.player = fakePlayer;
// Hazard-isolated validation: clear ambient traffic and disable parked-car colliders (dynamic hazards),
// leaving the static city, solid poles, and the active roadblocks as the only obstacles.
for (let i = traffic.cars.length - 1; i >= 0; i--) {
  const c = traffic.cars[i];
  if (!c.racer && !c.roadblock) {
    scene.remove(c.model.root);
    traffic.cars.splice(i, 1);
  }
}
for (const c of city.parked?.cars ?? []) {
  if (c.bay) c.bay.off = true;
  if (c.col) c.col.off = true;
}
const pilot = new Pilot({ traffic, city, map });
const stubHud = { toast() {}, card() {}, cue() {}, showNos() {}, hideRouteMap() {}, showRouteMap() {} };
const stubInput = { cutscene: false };
const police = new RacePolice({
  traffic, player: fakePlayer, hud: stubHud, rig: null, input: stubInput,
  distancesTo: (id) => pilot.distancesTo(id), pilot, tow: new TowRope(),
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const tmp = {};

function buildRacerRoute(route) {
  const out = route.outboundWaypoints, turn = route.turnaroundWaypoints, ret = route.returnWaypoints;
  const wps = [...out, ...turn, ...ret];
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
  const outEnd = s[out.length - 1] ?? 0;
  const turnEnd = s[out.length + turn.length - 1] ?? line.length;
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
  return { line, wpS: s, wpV: speeds, outEnd, turnEnd, total: line.length, speedAt, routeId: route.id };
}

function bakedSteps(route, racerRoute) {
  const wps = [...route.outboundWaypoints, ...route.turnaroundWaypoints, ...route.returnWaypoints];
  const edges = (map.edges ?? []).filter((e) => e.ai && !e.closed && e.len >= 8);
  const segDist = (px, pz, pts) => {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
      const d = Math.hypot(px - ax - dx * t, pz - az - dz * t);
      if (d < best) best = d;
    }
    return best;
  };
  const steps = [];
  for (let i = 1; i < wps.length; i++) {
    const a = wps[i - 1], b = wps[i];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const ux = dx / len, uz = dz / len, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    let best = null, bs = Infinity;
    for (const e of edges) {
      const pts = e.pts;
      const ex = pts[pts.length - 1][0] - pts[0][0], ez = pts[pts.length - 1][1] - pts[0][1];
      const el = Math.hypot(ex, ez) || 1;
      const align = Math.abs((ex * ux + ez * uz) / el);
      if (align < 0.45) continue;
      const d = segDist(mx, mz, pts);
      if (d > 22) continue;
      const score = d + (1 - align) * 8;
      if (score < bs) { bs = score; best = e; }
    }
    if (!best) continue;
    const ex = best.pts[best.pts.length - 1][0] - best.pts[0][0], ez = best.pts[best.pts.length - 1][1] - best.pts[0][1];
    const dir = ex * ux + ez * uz >= 0 ? 1 : -1;
    const last = steps[steps.length - 1];
    if (last && last.d.edge === best && last.d.dir === dir) continue;
    steps.push({
      d: { edge: best, dir, from: dir > 0 ? best.a : best.b, to: dir > 0 ? best.b : best.a },
      s0: racerRoute.wpS[i - 1] ?? 0,
    });
  }
  return steps;
}

function makeCourse(route) {
  const startSpot = resolveLandmarkSpot(map, route.startLandmarkId);
  const turnSpot = resolveLandmarkSpot(map, route.turnaroundLandmarkId);
  const racerRoute = buildRacerRoute(route);
  const steps = bakedSteps(route, racerRoute);
  const wps = [...route.outboundWaypoints, ...route.turnaroundWaypoints, ...route.returnWaypoints];
  const line = wps.map((w) => [w.x, w.z]);
  return {
    start: { ...startSpot, label: route.startLandmarkId },
    turn: { ...turnSpot, label: route.turnaroundLandmarkId },
    fin: { ...startSpot, label: route.startLandmarkId },
    checks: [{ node: turnSpot.node, label: route.turnaroundLandmarkId }],
    goals: [{ node: turnSpot.node }, { node: startSpot.node }],
    line, steps, routeLen: racerRoute.total, racerRoute,
    startLinePos: { x: line[0][0], z: line[0][1] },
    routeId: route.id,
  };
}

function makeRival(route, racerRoute, style, pace) {
  const p0 = racerRoute.line.sample(0, {});
  const model = { root: new THREE.Object3D(), brake: { visible: false }, width: 2.2 };
  const offsets = [1.45, 0, -1.45];
  const car = {
    id: 'rival-test', kind: 'tuner', racer: true, agile: true, bus: false, model,
    half: 2.2, offsets, circles: offsets.map(() => ({ x: p0.x, z: p0.z, r: 1.1 })),
    cruise: 44, base: 44, accel: 28, brakeRate: 30, turnV: 29, baseTurn: 29, mass: 1.2, // same tuner-class parity as race.js rivals
    style, pace, speedMul: 1, hold: false, finished: false, leg: 0,
    knock: { x: p0.x, z: p0.z, yaw: Math.atan2(p0.dx, p0.dz), vx: 0, vz: 0, w: 0, t: 0, still: 0, roll: 0, drive: true },
    pos: { x: p0.x, z: p0.z, dx: p0.dx, dz: p0.dz },
    bump: { x: 0, z: 0, vx: 0, vz: 0 }, elev: 0, path: null, parked: false,
  };
  pilot.attach(car, null, { style, route: racerRoute, pace });
  car.ai.splS = 0;
  car.ai.laneStart = 0; car.ai.laneOff = 0; car.ai.laneWant = 0;
  traffic.cars.push(car);
  return car;
}

function removeRival(car) {
  const i = traffic.cars.indexOf(car);
  if (i >= 0) traffic.cars.splice(i, 1);
  scene.remove(car.model.root);
}

function lateralOff(L, s, x, z) {
  let best = Infinity;
  const lo = Math.max(0, (s ?? 0) - 6), hi = Math.min(L.length, (s ?? 0) + 6);
  for (let q = lo; q <= hi; q += 1) {
    L.sample(q, tmp);
    const d = Math.hypot(tmp.x - x, tmp.z - z);
    if (d < best) best = d;
  }
  return best;
}

function validateBlockGeometry(block, course) {
  const issues = [];
  if (!(block.gapW >= 4.5)) issues.push(`gap ${block.gapW.toFixed(2)} m < 4.5 m`);
  if (block.gapW > 5.7 + 0.01) issues.push(`gap ${block.gapW.toFixed(2)} m > 5.7 m`);
  for (const s of block.solids) {
    const dot = Math.abs(Math.sin(s.yaw) * block.ux + Math.cos(s.yaw) * block.uz);
    const ang = Math.acos(Math.min(1, dot)) * 180 / Math.PI;
    if (ang < 45 || ang > 90) issues.push(`cruiser angle ${ang.toFixed(1)}° outside 45–90°`);
  }
  const startPts = [course.startLinePos, { x: course.start.node.x, z: course.start.node.z }];
  const checkClear = (x, z, what) => {
    for (const p of startPts) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 75) issues.push(`${what} ${d.toFixed(1)} m from start (< 75 m)`);
    }
  };
  checkClear(block.x, block.z, 'block centre');
  for (const c of block.cars) checkClear(c.pos.x, c.pos.z, 'block cruiser');
  for (const h of block.horses) checkClear(h.x, h.z, 'sawhorse');
  return issues;
}

function runSession(route, course, sessionIdx, doKnock) {
  police.setup(course, 1); // #1 top tier: paired stations + 2 roadblocks
  if (!stationsOn) { // isolate the roadblock hazard (the prompt's validation focus)
    for (const c of police.cops) traffic.removeSuspect(c);
    police.cops.length = 0;
    police.stations.length = 0;
  }
  const blocks = police.blocks;
  const blockIssues = [];
  for (const b of blocks) blockIssues.push(...validateBlockGeometry(b, course));

  const style = rivalStyle;
  const car = makeRival(route, course.racerRoute, style, rivalPace);
  const L = course.racerRoute.line;
  const blockState = blocks.map((b) => ({
    b, blastSeen: false, crossed: false, gapPass: false, gapHorsesBroken: 0, prevAlong: null,
  }));
  let maxLineOff = 0, maxOff = 0, solidHits = 0, roadblockHits = 0, carHits = 0, worldHits = 0, parkedHits = 0;
  const hitItems = new Map(), lineEvents = [], hitEvents = [];
  const parkedCols = new Set((city.parked?.cars ?? []).map((c) => c.col).filter(Boolean));
  let recoverTriggered = false, recoverDirect = false, recoverCleared = false, recoverT = null, knockAppliedAt = null;
  let knockApplied = false, knockAt = null;
  let completed = false, stalled = false, t = 0;
  let knockSpot = null;
  if (doKnock) {
    // Find a clear straight spot near 35% along the route where an 8 m lateral offset is free of static
    // colliders and the diagonal recovery back to the line has a clear run. A corner is not a fair knock
    // spot: 8 m sideways can land beside another leg of the line or a kerb pole.
    const targetS = L.length * 0.35;
    const a = {}, b = {}, t = {}, x = {};
    const clearSpot = (s) => {
      if (s < 40 || s > L.length - 80) return null;
      L.sample(Math.max(0, s - 12), a); L.sample(Math.min(L.length, s + 12), b);
      if (a.dx * b.dx + a.dz * b.dz < 0.97) return null; // straight only (under ~14° of bend)
      L.sample(s, t);
      for (const side of [1, -1]) {
        const nx = -t.dz * side, nz = t.dx * side;
        const px = t.x + nx * 8, pz = t.z + nz * 8;
        if (pilot.wet(px, pz)) continue;
        if (city.world.hits(px, pz, 2.0)) continue;
        if (blocks.some((bl) => Math.hypot(bl.x - px, bl.z - pz) < 35)) continue;
        // diagonal recovery toward the forward intercept (~30 m down the line) must be clear too
        L.sample(Math.min(L.length, s + 30), x);
        let clear = true;
        for (let k = 1; k <= 10 && clear; k++) {
          const u = k / 10;
          if (city.world.hits(px + (x.x - px) * u, pz + (x.z - pz) * u, 1.6)) clear = false;
        }
        if (clear) return { s, x: px, z: pz, tx: t.dx, tz: t.dz };
      }
      return null;
    };
    for (let d = 0; d < L.length * 0.4 && !knockSpot; d += 4) {
      knockSpot = clearSpot(targetS + d) ?? (d > 0 ? clearSpot(targetS - d) : null);
    }
  }

  const res = {};
  while (t < maxTime) {
    t += dt;
    // Leg flip at the end of the turnaround loop (same as race.js).
    const sNow = car.ai?.splS ?? 0;
    if (car.leg === 0 && sNow >= course.racerRoute.turnEnd - 1.5) {
      car.leg = 1; car.ai.splLeg = 1; car.ai.anchor = null;
    }
    // Apply the knock once at the chosen clear spot.
    if (doKnock && !knockApplied && knockSpot && sNow >= knockSpot.s) {
      const speed = Math.max(18, Math.hypot(car.knock.vx, car.knock.vz));
      car.knock.x = knockSpot.x; car.knock.z = knockSpot.z;
      car.knock.vx = knockSpot.tx * speed; car.knock.vz = knockSpot.tz * speed;
      car.knock.yaw = Math.atan2(knockSpot.tx, knockSpot.tz);
      car.knock.w = 0; car.knock.still = 0;
      car.pos.x = knockSpot.x; car.pos.z = knockSpot.z;
      car.ai.splS = knockSpot.s;
      car.ai.recoverMode = false; car.ai.recoverDirect = false;
      recoverTriggered = false; recoverDirect = false; recoverCleared = false; recoverT = null;
      knockApplied = true; knockAt = { s: knockSpot.s, x: knockSpot.x, z: knockSpot.z }; knockAppliedAt = t;
    }
    // Break sawhorses before the car reaches them (same order as the race loop).
    police.breakHorses(dt);
    // Pre-step solid collision probes (breakable sawhorses excluded).
    const fx = Math.sin(car.knock.yaw), fz = Math.cos(car.knock.yaw);
    for (let i = 0; i < car.offsets.length; i++) {
      const cx = car.knock.x + fx * car.offsets[i], cz = car.knock.z + fz * car.offsets[i];
      const wh = city.world.resolveCircle(cx, cz, car.circles[i].r, res, (it) => !it.tag?.isBreakable);
      if (wh.hit) {
        const it = res.item;
        if (parkedCols.has(it)) { parkedHits++; }
        else {
          solidHits++; worldHits++;
          const key = `${it?.type}:${it?.tag ?? it?.kind ?? '?'}:${it?.r ?? ''}:${Math.round(cx)}:${Math.round(cz)}`;
          hitItems.set(key, (hitItems.get(key) ?? 0) + 1);
          if (hitEvents.length < 12) hitEvents.push({ t: +t.toFixed(2), x: +car.knock.x.toFixed(1), z: +car.knock.z.toFixed(1), cx: +cx.toFixed(1), cz: +cz.toFixed(1), off: +lateralOff(L, car.ai?.splS, car.knock.x, car.knock.z).toFixed(1), laneOff: +(car.ai?.laneOff ?? 0).toFixed(1), laneWant: +(car.ai?.laneWant ?? 0).toFixed(1), blast: !!car.ai?.blast, recover: !!car.ai?.recoverMode, threats: car.ai?.threats ?? 0 });
        }
      }
      for (const o of traffic.cars) {
        if (o === car || !(o.path || o.parked) || Math.abs((o.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
        for (const oc of o.circles ?? []) {
          if (Math.hypot(cx - oc.x, cz - oc.z) < car.circles[i].r + oc.r - 0.05) {
            solidHits++;
            if (o.roadblock) roadblockHits++; else carHits++;
          }
        }
      }
    }
    traffic.updateKnocked(car, dt, fakePlayer);
    if (!car.knock) { stalled = true; break; }
    const x = car.knock.x, z = car.knock.z;
    const ai = car.ai;
    const off = lateralOff(L, ai.splS, x, z);
    if (off > maxOff) maxOff = off;
    if (!ai.recoverMode && !ai.blast && off > maxLineOff) {
      maxLineOff = off;
      if (off > 6.5 && lineEvents.length < 8) lineEvents.push({ t: +t.toFixed(2), off: +off.toFixed(2), s: +(ai.splS ?? 0).toFixed(0), x: +x.toFixed(1), z: +z.toFixed(1), blast: !!ai.blast, recover: !!ai.recoverMode });
    }
    if (ai.recoverMode) {
      recoverTriggered = true;
      if (ai.recoverDirect) recoverDirect = true;
    } else if (recoverTriggered && !recoverCleared && off <= 4.5) {
      recoverCleared = true; recoverT = t;
    }
    // Roadblock tracking: blast flag, gap crossing, gap sawhorse breaks.
    for (const st of blockState) {
      const b = st.b;
      const gx = b.gapCenter.x, gz = b.gapCenter.z;
      const dGap = Math.hypot(gx - x, gz - z);
      if (dGap <= 50 && ai.blast) st.blastSeen = true;
      const along = (x - b.x) * b.ux + (z - b.z) * b.uz;
      if (st.prevAlong != null && st.prevAlong < 0 && along >= 0) {
        st.crossed = true;
        const lat = (x - b.x) * b.rx + (z - b.z) * b.rz;
        if (Math.abs(lat - b.gapA) <= b.gapHalf + 1.0) st.gapPass = true;
      }
      st.prevAlong = along;
      st.gapHorsesBroken = b.horses.filter((h) => h.broken && Math.abs(((h.x - b.x) * b.rx + (h.z - b.z) * b.rz) - b.gapA) <= b.gapHalf + 0.6).length;
    }
    if (car.leg >= 1 && ai.splS >= L.length - 5) { completed = true; break; }
  }
  const result = {
    session: sessionIdx, blocks: blocks.length, blockIssues,
    completed, stalled, time: +t.toFixed(1), maxLineOff: +maxLineOff.toFixed(2), maxOff: +maxOff.toFixed(2),
    solidHits, roadblockHits, carHits, worldHits, parkedHits,
    hitItems: [...hitItems.entries()].slice(0, 12), lineEvents, hitEvents,
    blockState: blockState.map((st) => ({
      blastSeen: st.blastSeen, crossed: st.crossed, gapPass: st.gapPass, gapHorsesBroken: st.gapHorsesBroken,
      gapW: +st.b.gapW.toFixed(2), carCount: st.b.carCount,
    })),
    knock: doKnock ? { applied: knockApplied, at: knockAt, triggered: recoverTriggered, direct: recoverDirect, cleared: recoverCleared, clearTime: recoverT != null && knockAppliedAt != null ? +(recoverT - knockAppliedAt).toFixed(2) : null } : null,
  };
  removeRival(car);
  return result;
}

const routes = manifest.routes.filter((r) => !only || only.has(r.id));
const setOnly = args.set ? new Set(String(args.set).split(',')) : null;
const routeSets = ['legalGpsRoute', 'outlawDirectRoute'].filter((n) => !setOnly || setOnly.has(n));
console.log(`Validating ${routes.length} route(s) × ${routeSets.length} route set(s), ${sessionsPerRoute} session(s) each, active roadblocks (rank #1)…`);
let failures = 0, validated = 0;
for (const entry of routes) {
  for (const setName of routeSets) {
    const set = entry[setName];
    if (!set) { failures++; console.log(`  ${entry.id}: missing ${setName}`); continue; }
    const route = { ...entry, ...set, id: entry.id, routeSetName: setName };
    const course = makeCourse(route);
    const sessionResults = [];
    validated++;
    for (let s = 0; s < sessionsPerRoute; s++) {
      const doKnock = s === sessionsPerRoute - 1; // last session includes the off-course recovery test
      const r = runSession(route, course, s, doKnock);
      sessionResults.push(r);
      const issues = [...r.blockIssues];
      if (r.blocks < 1) issues.push('no roadblock placed');
      if (!r.completed) issues.push('rival did not complete the route');
      if (r.stalled) issues.push('rival stalled / left free driving');
      if (r.roadblockHits > 0) issues.push(`${r.roadblockHits} solid roadblock cruiser hit(s)`);
      if (r.worldHits > 0) issues.push(`${r.worldHits} static world hit(s)`);
      if (r.maxLineOff > 6.5) issues.push(`line deviation ${r.maxLineOff} m > 6.5 m`);
      for (const b of r.blockState) {
        if (!b.blastSeen) issues.push('roadblock blast aim not engaged');
        if (!b.crossed) issues.push('roadblock not crossed');
        if (!b.gapPass) issues.push('did not pass through the sawhorse gap');
        if (b.gapHorsesBroken < 1) issues.push('no gap sawhorse broken');
      }
      if (r.knock) {
        if (!r.knock.applied) issues.push('knock test spot not found');
        if (!r.knock.triggered) issues.push('diagonal recovery not triggered');
        if (!r.knock.direct) issues.push('recovery was not direct/diagonal');
        if (!r.knock.cleared) issues.push('recovery did not return to the line');
      }
      if (issues.length) failures++;
      const blockTxt = r.blockState.map((b, i) => `#${i + 1} gap=${b.gapW}m cars=${b.carCount} blast=${b.blastSeen ? 'Y' : 'N'} pass=${b.gapPass ? 'Y' : 'N'} horses=${b.gapHorsesBroken}`).join('; ') || 'none';
      const knockTxt = r.knock ? ` knock=${r.knock.applied ? 'Y' : 'N'} recover=${r.knock.triggered ? (r.knock.direct ? 'diag' : 'node') : 'N'} cleared=${r.knock.cleared ? 'Y' : 'N'}${r.knock.clearTime != null ? ` (${r.knock.clearTime}s)` : ''}` : '';
      console.log(`  ${`${entry.id}[${setName}]`.padEnd(38)} s${s + 1}: blocks=${r.blocks} [${blockTxt}] complete=${r.completed ? 'Y' : 'N'} t=${r.time}s lineOff=${r.maxLineOff}m hits(solid=${r.solidHits},rb=${r.roadblockHits},world=${r.worldHits},parked=${r.parkedHits})${knockTxt}${issues.length ? `  ISSUES: ${issues.join('; ')}` : '  OK'}`);
      if (issues.length && r.hitItems.length) console.log(`      world hit items: ${r.hitItems.map(([k, n]) => `${k}×${n}`).join(', ')}`);
      if (issues.length && r.hitEvents.length) console.log(`      hit events: ${r.hitEvents.map((e) => `t=${e.t} car=(${e.x},${e.z}) circle=(${e.cx},${e.cz}) off=${e.off} lane=${e.laneOff}/${e.laneWant} blast=${e.blast} recover=${e.recover} threats=${e.threats}`).join(' | ')}`);
      if (issues.length && r.lineEvents.length) console.log(`      line events: ${r.lineEvents.map((e) => `t=${e.t} off=${e.off} s=${e.s} (${e.x},${e.z}) blast=${e.blast} recover=${e.recover}`).join(' | ')}`);
    }
  }
}
console.log(failures ? `\nVALIDATION FAILED: ${failures} session(s) with issues` : `\nVALIDATION PASSED: ${validated * sessionsPerRoute} session(s) clean`);
if (failures) process.exitCode = 1;
