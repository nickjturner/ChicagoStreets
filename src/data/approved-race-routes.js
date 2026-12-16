// approved-race-routes.js — the Approved Routes Registry.
//
// Every Street Race must use a pre-baked Out-and-Back spline from this manifest. The JSON file holds the
// baked waypoint lists (outbound leg, turnaround loop, return leg) produced by route-baker.js. Live race
// matchmaking reads ONLY entries that pass isRouteApproved(): approved === true, valid landmark ids,
// distanceMeters >= minDistanceMeters (600 m) and complete waypoint legs with (x, z), targetSpeed,
// brake and apex metadata. Unbaked / unapproved landmark pairs are ignored completely.
import manifest from './approved-race-routes.json' with { type: 'json' };

export const APPROVED_ROUTE_MIN_METRES = manifest.minDistanceMeters ?? 600;
export const APPROVED_ROUTES = manifest.routes ?? [];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** One baked waypoint: (x, z), target speed (m/s), planned braking decel (m/s²) and signed apex curvature. */
export function isApprovedWaypoint(w) {
  return !!w && isNum(w.x) && isNum(w.z) && isNum(w.targetSpeed) && w.targetSpeed > 0 && isNum(w.brake) && isNum(w.apex);
}

/** A whole waypoint leg: at least two baked points, all with the required metadata. */
export function isApprovedLeg(list, minPoints = 2) {
  return Array.isArray(list) && list.length >= minPoints && list.every(isApprovedWaypoint);
}

/** True when an entry is fully baked, in-band and approved for live race selection. */
export function isRouteApproved(route) {
  return (
    !!route &&
    typeof route.id === 'string' &&
    route.id.length > 0 &&
    route.approved === true &&
    typeof route.startLandmarkId === 'string' &&
    typeof route.turnaroundLandmarkId === 'string' &&
    route.startLandmarkId !== route.turnaroundLandmarkId &&
    isNum(route.distanceMeters) &&
    route.distanceMeters >= APPROVED_ROUTE_MIN_METRES &&
    isNum(route.bestCleanTimeSec) &&
    route.bestCleanTimeSec > 0 &&
    isApprovedLeg(route.outboundWaypoints) &&
    isApprovedLeg(route.turnaroundWaypoints) &&
    isApprovedLeg(route.returnWaypoints)
  );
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
