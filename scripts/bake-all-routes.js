#!/usr/bin/env node
// bake-all-routes.js — re-bake every approved Street Race course in the manifest.
//
// Builds the city once headlessly (for the solid street-prop colliders), then runs the hazard-isolated
// genetic baker (140 trials by default) for every route in src/data/approved-race-routes.json and
// overwrites its spline and bestCleanTimeSec benchmark in place.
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
const trials = Number(args.trials ?? 140);

const map = prepareMap(JSON.parse(fs.readFileSync(mapPath, 'utf8')));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const routes = manifest.routes ?? [];
if (!routes.length) throw new Error('No routes in the approved manifest');

console.log(`Building static street-prop colliders (headless city)…`);
const city = await buildHeadlessCity(map);
const staticProps = staticPoleColliders(city);
console.log(`  static props: ${staticProps.length} (${JSON.stringify(staticPoleSummary(staticProps))})`);
console.log(`Re-baking ${routes.length} routes with ${trials} trials each (hazard-isolated, corridor-locked)…`);

const t0 = performance.now();
let failed = 0;
for (let i = 0; i < routes.length; i++) {
  const r = routes[i];
  const rt = performance.now();
  try {
    const { entry, stats } = bakeRoute(map, r.startLandmarkId, r.turnaroundLandmarkId, { trials, staticProps });
    routes[i] = entry;
    const oneWay = entry.distanceMeters / 2;
    console.log(`[${i + 1}/${routes.length}] ${entry.id}: ${entry.bestCleanTimeSec}s, ${entry.distanceMeters}m total (${oneWay.toFixed(0)}m one-way), clean ${stats.clean}/${stats.trials}, wall ${stats.wall}, off-route ${stats.offRoute}, ${Math.round(performance.now() - rt)}ms`);
  } catch (err) {
    failed++;
    console.error(`[${i + 1}/${routes.length}] ${r.id} FAILED: ${err.message}`);
  }
}
manifest.routes = routes;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${routes.length} routes to src/data/approved-race-routes.json in ${((performance.now() - t0) / 1000).toFixed(1)}s (${failed} failed)`);
if (failed) process.exitCode = 1;
