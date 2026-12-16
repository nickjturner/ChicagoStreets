#!/usr/bin/env node
// bake-route.js — headless CLI for the hazard-isolated Out-and-Back route baker.
//
// Usage:
//   npm run bake-route -- --start=bean --turn=buckingham [--trials=140] [--seed=N] [--no-write]
//   npm run bake-route -- --start=picasso --turn=cbot --write
//
// It loads public/chicago-loop.json, builds the city headlessly to collect the solid street-prop
// colliders (lamps, traffic lights, poles), runs bakeRoute() with 140 fast-forwarded trials by default,
// filters wall collisions / stalls / out-of-bounds runs, and writes the fastest clean spline directly
// into src/data/approved-race-routes.json (upsert by route id, approved: true). Use --no-write to print
// the ready-to-paste entry instead.
//
// Optimization is hazard-isolated: no random police roadblocks or dynamic traffic are present during
// the bake. Static buildings, water and solid street props are active.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareMap } from '../src/mapData.js';
import { bakeRoute } from '../src/route-baker.js';
import { buildHeadlessCity, staticPoleColliders, staticPoleSummary } from './headless-city.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'src/data/approved-race-routes.json');
const mapPath = path.join(root, 'public/chicago-loop.json');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    if (!a.startsWith('--')) return [a, true];
    const i = a.indexOf('=');
    return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)];
  }),
);
const start = args.start ?? 'bean';
const turn = args.turn ?? 'buckingham';
const trials = Number(args.trials ?? 140);
const seed = args.seed != null ? Number(args.seed) : undefined;
const write = !args['no-write'] && args.write !== 'false';

console.log(`Loading ${path.relative(root, mapPath)}…`);
const map = prepareMap(JSON.parse(fs.readFileSync(mapPath, 'utf8')));
console.log('Building static street-prop colliders (headless city)…');
const city = await buildHeadlessCity(map);
const staticProps = staticPoleColliders(city);
console.log(`  static props: ${staticProps.length} (${JSON.stringify(staticPoleSummary(staticProps))})`);
const t0 = performance.now();
const { entry, stats } = bakeRoute(map, start, turn, { trials, staticProps, ...(Number.isFinite(seed) ? { seed } : {}) });
const ms = Math.round(performance.now() - t0);
console.log(`Baked ${start} -> ${turn}: ${stats.trials} trials, ${stats.clean} clean (${ms} ms)`);
console.log(`  hazard isolation: police roadblocks ${stats.hazardIsolation.policeRoadblocks ? 'ON' : 'OFF'}, dynamic traffic ${stats.hazardIsolation.dynamicTraffic ? 'ON' : 'OFF'}, static props ${stats.hazardIsolation.staticPropCount}, corridor lock ${stats.hazardIsolation.corridorLock ? 'ON' : 'OFF'}`);
console.log(`  rejected: wall ${stats.wall}, stall ${stats.stall}, oob ${stats.oob}, off-route ${stats.offRoute}, timeout ${stats.timeout}`);
console.log(`  branches: out [${stats.outVariants.join(', ')}], return [${stats.retVariants.join(', ')}]`);
console.log(`  search: ${stats.exploreTrials} explore + ${stats.mutateTrials} mutate top ${stats.mutateTop} (${stats.clean} clean, ${stats.corners} corner groups)`);
console.log(`  fastest clean: ${entry.bestCleanTimeSec} s, ${entry.distanceMeters} m, winner ${JSON.stringify(stats.winning)}`);
console.log(`  waypoints: outbound ${entry.outboundWaypoints.length}, turnaround ${entry.turnaroundWaypoints.length}, return ${entry.returnWaypoints.length}`);

if (write) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.routes ??= [];
  const i = manifest.routes.findIndex((r) => r.id === entry.id);
  if (i >= 0) manifest.routes[i] = entry;
  else manifest.routes.push(entry);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Saved approved route "${entry.id}" to src/data/approved-race-routes.json (${manifest.routes.length} route(s) in list)`);
} else {
  console.log('--- Approved Routes List entry (copy into src/data/approved-race-routes.json) ---');
  console.log(JSON.stringify(entry, null, 2));
}
