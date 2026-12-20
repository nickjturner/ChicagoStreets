#!/usr/bin/env node
// audit-routes.js — audit the approved Street Race manifest and Wrigley canonical anchors.
//
// Checks:
//   • unique startLandmarkId values, approved flags, valid waypoint metadata
//   • both baked route sets present and valid: legalGpsRoute (rank > 10) and outlawDirectRoute (rank <= 10)
//   • 400–500 optimization iterations and 600–2300 m one-way distance compliance on each route set
//   • Wrigley canonical coordinates: mesh frontage, registry pin, road-snapped race anchor
//   • zero static prop collisions (buildings, water, lamps, traffic lights, poles)
//   • clean turnaround loops (loop length, radius, leg joins, start/finish closure)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareMap, SLAB_H } from '../src/mapData.js';
import { resolveLandmarkSpot } from '../src/landmark-anchor.js';
import { bakeWorld, bakeGraph, turnAwarePathSteps, stepsToPts, stepTurnMetrics, BAKER } from '../src/route-baker.js';
import { buildHeadlessCity, staticPoleColliders } from './headless-city.js';
import { computeRaceRouteEdges } from './race-route-edges.js';
import { RACE_ROUTE_EDGE_IDS } from '../src/data/approved-race-edges.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/data/approved-race-routes.json'), 'utf8'));
const rawMap = JSON.parse(fs.readFileSync(path.join(root, 'data/chicago-loop.json'), 'utf8'));
const map = prepareMap(rawMap);
const routes = manifest.routes ?? [];
const ROUTE_SETS = ['legalGpsRoute', 'outlawDirectRoute'];
const MIN_ONE_WAY = 600, MAX_ONE_WAY = 2300;
const MIN_ITER = manifest.bakeIterations?.min ?? 400, MAX_ITER = manifest.bakeIterations?.max ?? 500;

const polyLen = (wps) => {
  let L = 0;
  for (let i = 1; i < wps.length; i++) L += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z);
  return L;
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dirDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) * 180 / Math.PI;
/** Angle (deg) between a heading and the closest road edge incident to `node`. */
const incidentAlignmentDeg = (node, ux, uz) => {
  let best = 0;
  for (const a of map.adjacency[node.id] ?? []) {
    const pts = a.edge.a === node.id ? a.edge.pts : a.edge.pts.slice().reverse();
    if (pts.length < 2) continue;
    const ex = pts[1][0] - pts[0][0], ez = pts[1][1] - pts[0][1], el = Math.hypot(ex, ez) || 1;
    best = Math.max(best, Math.abs((ex * ux + ez * uz) / el));
  }
  return Math.acos(Math.min(1, best)) * 180 / Math.PI;
};
const distToPts = (x, z, pts) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
const validWp = (w) => w && isNum(w.x) && isNum(w.z) && isNum(w.targetSpeed) && w.targetSpeed > 0 && isNum(w.brake) && isNum(w.apex);

let failures = 0;
const fail = (msg) => { failures++; console.log(`  FAIL ${msg}`); };

// --- Wrigley canonical verification table ------------------------------------------------------------
const wrigley = map.landmarks.find((l) => l.kind === 'wrigley' || l.id === 'wrigley');
const wrigleySpot = resolveLandmarkSpot(map, 'wrigley');
const meshFrontage = wrigley?.raceAnchor ?? null;
const registry = wrigley ? { x: wrigley.x, z: wrigley.z } : null;
const raceAnchor = wrigleySpot ? { x: wrigleySpot.node.x, z: wrigleySpot.node.z } : null;
console.log('WRIGLEY CANONICAL VERIFICATION');
console.log('  (a) 3D mesh world frontage anchor :', meshFrontage ? `(${meshFrontage.x.toFixed(1)}, ${SLAB_H.toFixed(2)}, ${meshFrontage.z.toFixed(1)})` : 'MISSING');
console.log('      mesh gap mouth (frontage)     :', wrigley?.frontage ? `(${wrigley.frontage.x.toFixed(1)}, ${SLAB_H.toFixed(2)}, ${wrigley.frontage.z.toFixed(1)})` : 'MISSING');
console.log('  (b) landmark registry / minimap pin:', registry ? `(${registry.x.toFixed(1)}, ${SLAB_H.toFixed(2)}, ${registry.z.toFixed(1)})` : 'MISSING');
console.log('  (c) road-snapped race anchor      :', raceAnchor ? `(${raceAnchor.x.toFixed(1)}, ${SLAB_H.toFixed(2)}, ${raceAnchor.z.toFixed(1)}) node ${wrigleySpot.node.id}` : 'MISSING');
if (!wrigley || !wrigleySpot) fail('Wrigley landmark or race anchor missing');
else {
  const dMeshReg = dist(meshFrontage, registry);
  const dRegRace = dist(registry, raceAnchor);
  console.log(`  distances: mesh↔registry ${dMeshReg.toFixed(2)} m, registry↔race ${dRegRace.toFixed(2)} m, mesh↔race ${dist(meshFrontage, raceAnchor).toFixed(2)} m`);
  if (dMeshReg > 0.01) fail(`Wrigley mesh frontage and registry pin differ by ${dMeshReg.toFixed(2)} m`);
  if (dRegRace > 10) fail(`Wrigley registry pin and road-snapped race anchor differ by ${dRegRace.toFixed(2)} m`);
  // (by the junction's OSM node, not its index: indices shift whenever a re-bake adds or drops a street anywhere)
  if (wrigleySpot.node.osm !== 7022581176) fail(`Wrigley race anchor snapped to node ${wrigleySpot.node.id} (OSM ${wrigleySpot.node.osm}), expected the N Michigan Ave junction (OSM 7022581176)`);
  if (!wrigley.layby) fail('Wrigley canonical layby missing');
  if (wrigley.frontage && Math.hypot(wrigley.frontage.x - 137.3, wrigley.frontage.z + 440.2) > 0.2) fail('Wrigley frontage gap mouth moved');
}

// --- static collision world (buildings + water + solid street props) --------------------------------
console.log('\nBuilding static collision world (headless city)…');
const city = await buildHeadlessCity(map);
const staticProps = staticPoleColliders(city);
const world = bakeWorld(map, staticProps);
console.log(`  static props: ${staticProps.length}`);

// --- manifest audit ----------------------------------------------------------------------------------
console.log('\nMANIFEST AUDIT');
const starts = new Map();
const ids = new Set();
for (const r of routes) {
  if (ids.has(r.id)) fail(`duplicate route id ${r.id}`);
  ids.add(r.id);
  if (starts.has(r.startLandmarkId)) fail(`duplicate startLandmarkId ${r.startLandmarkId} (${starts.get(r.startLandmarkId)} and ${r.id})`);
  starts.set(r.startLandmarkId, r.id);
  if (r.approved !== true) fail(`${r.id}: approved !== true`);
  if (r.startLandmarkId === r.turnaroundLandmarkId) fail(`${r.id}: start equals turnaround`);
  const startSpot = resolveLandmarkSpot(map, r.startLandmarkId);
  const turnSpot = resolveLandmarkSpot(map, r.turnaroundLandmarkId);
  if (!startSpot || !turnSpot) { fail(`${r.id}: landmark spot missing`); continue; }

  for (const setName of ROUTE_SETS) {
    const s = r[setName];
    if (!s) { fail(`${r.id}: missing ${setName}`); continue; }
    if (s.routeSet !== setName) fail(`${r.id}[${setName}]: routeSet field is ${s.routeSet}`);
    if (!(s.bestCleanTimeSec > 0)) fail(`${r.id}[${setName}]: invalid bestCleanTimeSec`);
    if (!(isNum(s.iterations) && s.iterations >= MIN_ITER && s.iterations <= MAX_ITER)) fail(`${r.id}[${setName}]: iterations ${s.iterations} outside ${MIN_ITER}–${MAX_ITER}`);
    const expectedSeed = setName === 'legalGpsRoute' ? { seedMode: 'legal-gps', onewayRule: 'obey', turnRule: 'legal' } : { seedMode: 'outlaw-direct', onewayRule: 'ignore', turnRule: 'ignore' };
    for (const [k, v] of Object.entries(expectedSeed)) if (s[k] !== v) fail(`${r.id}[${setName}]: ${k} is ${s[k]}, expected ${v}`);
    const legs = [s.outboundWaypoints, s.turnaroundWaypoints, s.returnWaypoints];
    if (legs.some((leg) => !Array.isArray(leg) || leg.length < 2 || !leg.every(validWp))) fail(`${r.id}[${setName}]: invalid waypoint leg`);
    if (legs.some((leg) => !Array.isArray(leg) || leg.length < 2)) continue;

    const outLen = polyLen(s.outboundWaypoints);
    const turnLen = polyLen(s.turnaroundWaypoints);
    const retLen = polyLen(s.returnWaypoints);
    const oneWay = s.distanceMeters / 2;
    const bandOk = oneWay >= MIN_ONE_WAY && oneWay <= MAX_ONE_WAY && outLen >= MIN_ONE_WAY && outLen <= MAX_ONE_WAY;
    if (!bandOk) fail(`${r.id}[${setName}]: one-way distance out of ${MIN_ONE_WAY}–${MAX_ONE_WAY} m band (total/2 ${oneWay.toFixed(0)}, out ${outLen.toFixed(0)}, ret ${retLen.toFixed(0)})`);

    const first = s.outboundWaypoints[0], last = s.returnWaypoints[s.returnWaypoints.length - 1];
    const startGap = Math.max(dist(first, startSpot.node), dist(last, startSpot.node));
    if (startGap > 2) fail(`${r.id}[${setName}]: start/finish waypoints ${startGap.toFixed(1)} m from ${r.startLandmarkId} node ${startSpot.node.id}`);

    // Turnaround loop checks: joins, radius, length.
    const outEnd = s.outboundWaypoints[s.outboundWaypoints.length - 1];
    const turnStart = s.turnaroundWaypoints[0];
    const turnEnd = s.turnaroundWaypoints[s.turnaroundWaypoints.length - 1];
    const retStart = s.returnWaypoints[0];
    const joinOut = dist(outEnd, turnStart), joinRet = dist(turnEnd, retStart);
    const turnR = s.turnaroundWaypoints.map((w) => dist(w, turnSpot.node));
    const maxTurnR = Math.max(...turnR), minTurnR = Math.min(...turnR);
    const loopOk = turnLen >= 8 && turnLen <= 90 && joinOut <= 15 && joinRet <= 15 && maxTurnR <= 70 && minTurnR <= 18;
    if (!loopOk) fail(`${r.id}[${setName}]: turnaround loop check failed (len ${turnLen.toFixed(1)}, joins ${joinOut.toFixed(1)}/${joinRet.toFixed(1)}, minR ${minTurnR.toFixed(1)}, maxR ${maxTurnR.toFixed(1)})`);

    // Wrigley coordinate checks on routes that reference Wrigley.
    if (r.startLandmarkId === 'wrigley' || r.turnaroundLandmarkId === 'wrigley') {
      const anchor = r.startLandmarkId === 'wrigley' ? r.startAnchor : r.turnaroundAnchor;
      if (!anchor || dist(anchor, wrigley.raceAnchor) > 0.05) fail(`${r.id}[${setName}]: Wrigley anchor metadata does not match canonical raceAnchor`);
      const wrigleyNode = wrigleySpot.node;
      const oldNode = map.nodes[767];
      if (r.startLandmarkId === 'wrigley') {
        if (dist(first, wrigleyNode) > 2) fail(`${r.id}[${setName}]: Wrigley start waypoint is not at node ${wrigleyNode.id}`);
        if (dist(first, oldNode) < 30) fail(`${r.id}[${setName}]: Wrigley start still near old Rush & Hubbard node 767`);
      }
      if (r.turnaroundLandmarkId === 'wrigley') {
        const near = Math.min(...s.turnaroundWaypoints.map((w) => dist(w, wrigleyNode)));
        if (near > 18) fail(`${r.id}[${setName}]: Wrigley turnaround loop is ${near.toFixed(1)} m from node ${wrigleyNode.id}`);
        const nearOld = Math.min(...s.turnaroundWaypoints.map((w) => dist(w, oldNode)));
        if (nearOld < 30) fail(`${r.id}[${setName}]: Wrigley turnaround still near old Rush & Hubbard node 767`);
      }
    }

    // Turn metrics: the heading-aware seed path should have only 1–4 natural major corners per leg (never a
    // block-by-block staircase zigzag) and no mid-route hairpin.
    const seedGraph = bakeGraph(map, { legal: setName === 'legalGpsRoute' });
    const outSteps = turnAwarePathSteps(seedGraph, startSpot.node.id, turnSpot.node.id);
    const retSteps = turnAwarePathSteps(seedGraph, turnSpot.node.id, startSpot.node.id);
    if (!outSteps || !retSteps) { fail(`${r.id}[${setName}]: no heading-aware seed path`); continue; }
    const turns = { outbound: stepTurnMetrics(outSteps), return: stepTurnMetrics(retSteps) };
    if (turns.outbound.hairpin + turns.return.hairpin > 0) fail(`${r.id}[${setName}]: mid-route hairpin in seed path`);
    if (turns.outbound.major > 4 || turns.return.major > 4) fail(`${r.id}[${setName}]: zigzag seed path (out ${turns.outbound.major} major turns, ret ${turns.return.major}; expected 1–4 per leg)`);

    // Start-grid heading and finish-gate orientation must align with the rebaked opening/closing road segments.
    const prevWp = s.returnWaypoints[s.returnWaypoints.length - 2];
    const fdx = s.outboundWaypoints[1].x - s.outboundWaypoints[0].x, fdz = s.outboundWaypoints[1].z - s.outboundWaypoints[0].z;
    const fl = Math.hypot(fdx, fdz) || 1, fux = fdx / fl, fuz = fdz / fl;
    const ldx = last.x - prevWp.x, ldz = last.z - prevWp.z;
    const ll = Math.hypot(ldx, ldz) || 1, lux = ldx / ll, luz = ldz / ll;
    const startAlign = incidentAlignmentDeg(startSpot.node, fux, fuz);
    const finishAlign = incidentAlignmentDeg(startSpot.node, lux, luz);
    if (startAlign > 30) fail(`${r.id}[${setName}]: starting grid heading ${startAlign.toFixed(1)}° off the opening road segment`);
    if (finishAlign > 30) fail(`${r.id}[${setName}]: finish gate heading ${finishAlign.toFixed(1)}° off the closing road segment`);

    // Corridor lock: every baked waypoint outside the turnaround loop must stay near its heading-aware seed path.
    const outSeedPts = stepsToPts(map, startSpot.node, outSteps);
    const retSeedPts = stepsToPts(map, turnSpot.node, retSteps);
    let maxCorrOut = 0, maxCorrRet = 0;
    for (const w of s.outboundWaypoints) maxCorrOut = Math.max(maxCorrOut, distToPts(w.x, w.z, outSeedPts));
    for (const w of s.returnWaypoints) maxCorrRet = Math.max(maxCorrRet, distToPts(w.x, w.z, retSeedPts));
    const corridorMax = BAKER.corridorMax + 2;
    if (maxCorrOut > corridorMax || maxCorrRet > corridorMax) fail(`${r.id}[${setName}]: corridor lock drift out ${maxCorrOut.toFixed(1)} m / ret ${maxCorrRet.toFixed(1)} m (max ${corridorMax} m)`);

    // Minimap / 3D marks: all route line points finite and inside the map bounds, marks on the route.
    const marks = [{ x: startSpot.node.x, z: startSpot.node.z, kind: 'startfinish' }, { x: turnSpot.node.x, z: turnSpot.node.z, kind: 'turn' }];
    const allPts = [...s.outboundWaypoints, ...s.turnaroundWaypoints, ...s.returnWaypoints];
    const mb = map.bounds;
    if (!allPts.every((w) => isNum(w.x) && isNum(w.z)) ||
        !allPts.every((w) => w.x >= mb.minX && w.x <= mb.maxX && w.z >= mb.minZ && w.z <= mb.maxZ)) fail(`${r.id}[${setName}]: route line off the minimap bounds`);
    if (!marks.every((m) => m.x >= mb.minX && m.x <= mb.maxX && m.z >= mb.minZ && m.z <= mb.maxZ)) fail(`${r.id}[${setName}]: checkpoint mark off the minimap bounds`);

    // Static prop / building / water collision check along the baked spline (1 m samples, 1.15 m body).
    const wps = [...s.outboundWaypoints, ...s.turnaroundWaypoints, ...s.returnWaypoints];
    let collisions = 0, minPropClear = Infinity;
    const res = {};
    for (let i = 1; i < wps.length; i++) {
      const a = wps[i - 1], b = wps[i];
      const seg = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.ceil(seg));
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (world.resolveCircle(x, z, 1.15, res).hit) collisions++;
        for (const p of staticProps) {
          const d = Math.hypot(x - p.x, z - p.z) - (p.r ?? 0.3);
          if (d < minPropClear) minPropClear = d;
        }
      }
    }
    if (collisions > 0) fail(`${r.id}[${setName}]: ${collisions} static collision samples (body radius 1.15 m)`);

    console.log(`  ${r.id.padEnd(22)} ${setName.padEnd(18)} start=${r.startLandmarkId.padEnd(9)} turn=${r.turnaroundLandmarkId.padEnd(10)} total=${s.distanceMeters.toFixed(1)}m oneWay=${oneWay.toFixed(0)}m out=${outLen.toFixed(0)} ret=${retLen.toFixed(0)} time=${s.bestCleanTimeSec}s iter=${s.iterations} turnLoop=${turnLen.toFixed(0)}m minR=${minTurnR.toFixed(0)}m maxR=${maxTurnR.toFixed(0)}m propClear=${minPropClear.toFixed(2)}m collisions=${collisions}`);
    console.log(`    turns out=${turns.outbound.major}major/${turns.outbound.curve}curve ret=${turns.return.major}major/${turns.return.curve}curve angles out[${turns.outbound.angles.join(',')}] ret[${turns.return.angles.join(',')}] align start=${startAlign.toFixed(0)}° finish=${finishAlign.toFixed(0)}° corridor out=${maxCorrOut.toFixed(1)}m ret=${maxCorrRet.toFixed(1)}m`);
  }
}

// --- road-works keep-clear list (src/data/approved-race-edges.js, generated by race-route-edges.js) --------
const expectedEdges = computeRaceRouteEdges(rawMap, manifest);
if (JSON.stringify(RACE_ROUTE_EDGE_IDS) !== JSON.stringify(expectedEdges)) {
  fail(`src/data/approved-race-edges.js is stale (${RACE_ROUTE_EDGE_IDS.length} recorded, ${expectedEdges.length} expected) — run "npm run sync:race-edges"`);
}

console.log(`\nStarts (${starts.size}/${routes.length} unique): ${[...starts.keys()].join(', ')}`);
console.log(failures ? `AUDIT FAILED: ${failures} issue(s)` : `AUDIT PASSED: all ${routes.length} routes valid (${routes.length * ROUTE_SETS.length} baked route sets)`);
if (failures) process.exitCode = 1;
