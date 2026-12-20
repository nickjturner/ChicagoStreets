#!/usr/bin/env node
// bake-all-routes.js — re-bake every approved Street Race course in the manifest.
//
// Builds the city once headlessly (for the solid street-prop colliders), then runs the hazard-isolated
// dual-bake genetic baker (400–500 iterations per route set, 450 by default) for every route in
// src/data/approved-race-routes.json: legalGpsRoute (civilian GPS seed) and outlawDirectRoute (outlaw
// physical-geometry seed). Each route entry is overwritten in place with both baked route sets.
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
const trials = Number(args.trials ?? BAKER.iterations);
const only = args.only ? new Set(String(args.only).split(',')) : null;

const map = prepareMap(JSON.parse(fs.readFileSync(mapPath, 'utf8')));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const routes = manifest.routes ?? [];
if (!routes.length) throw new Error('No routes in the approved manifest');
const targets = routes.filter((r) => r.approved === true && (!only || only.has(r.id)));
if (!targets.length) throw new Error('No approved routes matched');

console.log(`Building static street-prop colliders (headless city)…`);
const city = await buildHeadlessCity(map);
const staticProps = staticPoleColliders(city);
console.log(`  static props: ${staticProps.length} (${JSON.stringify(staticPoleSummary(staticProps))})`);
console.log(`Re-baking ${targets.length} approved route(s) with ${trials} iterations per route set (hazard-isolated, corridor-locked)…`);

const t0 = performance.now();
let failed = 0;
for (let k = 0; k < targets.length; k++) {
  const r = targets[k];
  const rt = performance.now();
  try {
    const { entry, stats } = bakeDualRoute(map, r.startLandmarkId, r.turnaroundLandmarkId, { trials, staticProps });
    const i = routes.findIndex((x) => x.id === r.id);
    if (i >= 0) routes[i] = entry;
    else routes.push(entry);
    const ms = Math.round(performance.now() - rt);
    console.log(`[${k + 1}/${targets.length}] ${entry.id} (${stats.iterations} iterations/set, ${ms}ms)`);
    for (const name of Object.keys(ROUTE_SET_DEFS)) {
      const set = entry[name], st = stats[name];
      const oneWay = set.distanceMeters / 2;
      console.log(`    ${name.padEnd(18)} ${set.bestCleanTimeSec}s, ${set.distanceMeters}m total (${oneWay.toFixed(0)}m one-way), clean ${st.clean}/${st.trials}, wall ${st.wall}, off-route ${st.offRoute}, seed out/ret ${st.seedLegs.outboundMeters}/${st.seedLegs.returnMeters}m`);
      const tm = st.turnMetrics;
      console.log(`      turns: out ${tm.outbound.major} major/${tm.outbound.curve} curve/${tm.outbound.hairpin} hairpin, ret ${tm.return.major}/${tm.return.curve}/${tm.return.hairpin}; angles out [${tm.outbound.angles.join(', ')}] ret [${tm.return.angles.join(', ')}]`);
    }
  } catch (err) {
    failed++;
    console.error(`[${k + 1}/${targets.length}] ${r.id} FAILED: ${err.message}`);
  }
}
manifest.version = 2;
manifest.topTierRank = manifest.topTierRank ?? 10;
manifest.bakeIterations = { min: BAKER.minIterations, max: BAKER.maxIterations };
manifest.description = 'Pre-approved, dual-baked Out-and-Back street race routes: legalGpsRoute for rank > 10 and outlawDirectRoute for rank <= 10. Live races select only entries with approved: true.';
manifest.routes = routes;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${routes.length} dual-baked routes to src/data/approved-race-routes.json in ${((performance.now() - t0) / 1000).toFixed(1)}s (${failed} failed)`);
const edges = writeRaceRouteEdges(root);
console.log(`Updated src/data/approved-race-edges.js (${edges.length} road-works keep-clear edges)`);
if (failed) process.exitCode = 1;
