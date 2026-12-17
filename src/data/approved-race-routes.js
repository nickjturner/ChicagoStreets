// approved-race-routes.js — the Approved Routes Registry.
//
// Every Street Race must use a pre-baked Out-and-Back course from this manifest. Each approved route
// holds two baked route sets produced by route-baker.js:
//   • legalGpsRoute     — civilian GPS seed (one-way flags and legal turns obeyed), for ranks > 10
//   • outlawDirectRoute — pure physical road geometry seed (one-ways and turn restrictions ignored),
//                         for Top 10 ranks (rank <= 10)
// Each set holds its outbound leg, turnaround loop and return leg waypoint lists with (x, z),
// targetSpeed, brake and apex metadata. Live race matchmaking reads ONLY entries that pass
// isRouteApproved(): approved === true, valid landmark ids, both route sets valid and complete.
import manifest from './approved-race-routes.json' with { type: 'json' };

export const APPROVED_ROUTE_MIN_METRES = manifest.minDistanceMeters ?? 600;
export const APPROVED_ROUTES = manifest.routes ?? [];
export const ROUTE_SETS = ['legalGpsRoute', 'outlawDirectRoute'];
export const TOP_TIER_RANK = manifest.topTierRank ?? 10;
export const BAKE_ITERATIONS = manifest.bakeIterations ?? { min: 400, max: 500 };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** One baked waypoint: (x, z), target speed (m/s), planned braking decel (m/s²) and signed apex curvature. */
export function isApprovedWaypoint(w) {
  return !!w && isNum(w.x) && isNum(w.z) && isNum(w.targetSpeed) && w.targetSpeed > 0 && isNum(w.brake) && isNum(w.apex);
}

/** A whole waypoint leg: at least two baked points, all with the required metadata. */
export function isApprovedLeg(list, minPoints = 2) {
  return Array.isArray(list) && list.length >= minPoints && list.every(isApprovedWaypoint);
}

/** One baked route set (legalGpsRoute or outlawDirectRoute) with distance, benchmark and all three legs. */
export function isApprovedRouteSet(set, expectedName = null, minMetres = APPROVED_ROUTE_MIN_METRES) {
  return (
    !!set &&
    typeof set === 'object' &&
    (!expectedName || set.routeSet === expectedName) &&
    isNum(set.distanceMeters) &&
    set.distanceMeters >= minMetres &&
    isNum(set.bestCleanTimeSec) &&
    set.bestCleanTimeSec > 0 &&
    isNum(set.iterations) &&
    set.iterations >= BAKE_ITERATIONS.min &&
    set.iterations <= BAKE_ITERATIONS.max &&
    isApprovedLeg(set.outboundWaypoints) &&
    isApprovedLeg(set.turnaroundWaypoints) &&
    isApprovedLeg(set.returnWaypoints)
  );
}

/** True when an entry is fully dual-baked, in-band and approved for live race selection. */
export function isRouteApproved(route) {
  return (
    !!route &&
    typeof route.id === 'string' &&
    route.id.length > 0 &&
    route.approved === true &&
    typeof route.startLandmarkId === 'string' &&
    typeof route.turnaroundLandmarkId === 'string' &&
    route.startLandmarkId !== route.turnaroundLandmarkId &&
    ROUTE_SETS.every((name) => isApprovedRouteSet(route[name], name))
  );
}

/** The baked route set name for an opponent rank: Top 10 take outlawDirectRoute, below take legalGpsRoute. */
export function routeSetForRank(rank) {
  return Number(rank) <= TOP_TIER_RANK ? 'outlawDirectRoute' : 'legalGpsRoute';
}

/** One named baked route set from an approved route entry, or null. */
export function routeSetFor(route, setName) {
  return route?.[setName] ?? null;
}

/** Every pre-approved route that live matchmaking may select. */
export function approvedRoutes() {
  return APPROVED_ROUTES.filter(isRouteApproved);
}

/** The approved route between two landmark ids, or null if that pair is not baked and approved. */
export function findApprovedRoute(startLandmarkId, turnaroundLandmarkId) {
  return approvedRoutes().find((r) => r.startLandmarkId === startLandmarkId && r.turnaroundLandmarkId === turnaroundLandmarkId) ?? null;
}

/**
 * Add or replace a baked route in the live registry (dev helper: window.__chicago.bakeRoute uses it).
 * Production builds read the static JSON manifest written by `npm run bake-route`.
 */
export function registerApprovedRoute(entry) {
  if (!isRouteApproved(entry)) return false;
  const i = APPROVED_ROUTES.findIndex((r) => r.id === entry.id);
  if (i >= 0) APPROVED_ROUTES[i] = entry;
  else APPROVED_ROUTES.push(entry);
  return true;
}

/** The baked entry as a ready-to-save JSON block for the Approved Routes List. */
export function formatApprovedRouteEntry(route) {
  return JSON.stringify(route, null, 2);
}
