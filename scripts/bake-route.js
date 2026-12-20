#!/usr/bin/env node
// bake-route.js — headless CLI for the hazard-isolated dual-bake Out-and-Back route baker.
//
// Usage:
//   npm run bake-route -- --start=bean --turn=buckingham [--trials=450] [--seed=N] [--no-write]
//   npm run bake-route -- --start=picasso --turn=wrigley --write
//
// It loads data/chicago-loop.json, builds the city headlessly to collect the solid street-prop
// colliders (lamps, traffic lights, poles), then runs bakeDualRoute(): 400–500 optimization iterations
// for legalGpsRoute (civilian GPS seed: one-ways and legal turns obeyed) and 400–500 iterations for
// outlawDirectRoute (pure physical road geometry seed: one-ways and turn restrictions ignored). It saves
// the fastest clean spline of each pass as one dual-baked Approved Routes List entry.
//
// Optimization is hazard-isolated: no random police roadblocks or dynamic traffic are present during
// the bake. Static buildings, water and solid street props are active.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareMap } from '../src/mapData.js';
import { bakeDualRoute, BAKER, ROUTE_SET_DEFS } from '../src/route-baker.js';
import { buildHeadlessCity, staticPoleColliders, staticPoleSummary } from './headless-city.js';
import { writeRaceRouteEdges } from './race-route-edges.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'src/data/approved-race-routes.json');
const mapPath = path.join(root, 'data/chicago-loop.json');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    if (!a.startsWith('--')) return [a, true];
    const i = a.indexOf('=');
    return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)];
  }),
);
const start = args.start ?? 'bean';
const turn = args.turn ?? 'buckingham';
const trials = Number(args.trials ?? BAKER.iterations);
const seed = args.seed != null ? Number(args.seed) : undefined;
const write = !args['no-write'] && args.write !== 'false';

console.log(`Loading ${path.relative(root, mapPath)}…`);
const map = prepareMap(JSON.parse(fs.readFileSync(mapPath, 'utf8')));
console.log('Building static street-prop colliders (headless city)…');
const city = await buildHeadlessCity(map);
const staticProps = staticPoleColliders(city);
console.log(`  static props: ${staticProps.length} (${JSON.stringify(staticPoleSummary(staticProps))})`);
const t0 = performance.now();
const { entry, stats } = bakeDualRoute(map, start, turn, { trials, staticProps, ...(Number.isFinite(seed) ? { seed } : {}) });
const ms = Math.round(performance.now() - t0);
console.log(`Baked ${start} -> ${turn}: ${stats.iterations} iterations per route set (${ms} ms)`);
for (const name of Object.keys(ROUTE_SET_DEFS)) {
  const set = entry[name], st = stats[name];
  console.log(`  ${name} [${set.rankRule}; seed ${set.seedMode}; one-ways ${set.onewayRule}; turns ${set.turnRule}]: ${st.trials} trials, ${st.clean} clean`);
  console.log(`    hazard isolation: police roadblocks ${st.hazardIsolation.policeRoadblocks ? 'ON' : 'OFF'}, dynamic traffic ${st.hazardIsolation.dynamicTraffic ? 'ON' : 'OFF'}, static props ${st.hazardIsolation.staticPropCount}, corridor lock ${st.hazardIsolation.corridorLock ? 'ON' : 'OFF'}`);
  console.log(`    seed legs: out ${st.seedLegs.outboundMeters} m, return ${st.seedLegs.returnMeters} m; rejected: wall ${st.wall}, stall ${st.stall}, oob ${st.oob}, off-route ${st.offRoute}, one-way ${st.oneWay}, timeout ${st.timeout}`);
  const tm = st.turnMetrics;
  console.log(`    turns: out ${tm.outbound.major} major/${tm.outbound.curve} curve/${tm.outbound.hairpin} hairpin, ret ${tm.return.major}/${tm.return.curve}/${tm.return.hairpin}; angles out [${tm.outbound.angles.join(', ')}] ret [${tm.return.angles.join(', ')}]`);
  console.log(`    fastest clean: ${set.bestCleanTimeSec} s, ${set.distanceMeters} m; waypoints: outbound ${set.outboundWaypoints.length}, turnaround ${set.turnaroundWaypoints.length}, return ${set.returnWaypoints.length}`);
  console.log(`    search: ${st.exploreTrials} explore + ${st.mutateTrials} mutate top ${st.mutateTop} (${st.clean} clean, ${st.corners} corner groups); winner ${JSON.stringify(st.winning)}`);
}

if (write) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.version = 2;
  manifest.topTierRank = manifest.topTierRank ?? 10;
  manifest.bakeIterations = { min: BAKER.minIterations, max: BAKER.maxIterations };
  manifest.description = 'Pre-approved, dual-baked Out-and-Back street race routes: legalGpsRoute for rank > 10 and outlawDirectRoute for rank <= 10. Live races select only entries with approved: true.';
  manifest.routes ??= [];
  const i = manifest.routes.findIndex((r) => r.id === entry.id);
  if (i >= 0) manifest.routes[i] = entry;
  else manifest.routes.push(entry);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Saved dual-baked route "${entry.id}" to src/data/approved-race-routes.json (${manifest.routes.length} route(s) in list)`);
  const edges = writeRaceRouteEdges(root);
  console.log(`Updated src/data/approved-race-edges.js (${edges.length} road-works keep-clear edges)`);
} else {
  console.log('--- Approved Routes List entry (copy into src/data/approved-race-routes.json) ---');
  console.log(JSON.stringify(entry, null, 2));
}
