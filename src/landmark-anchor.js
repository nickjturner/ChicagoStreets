// landmark-anchor.js — the single source of truth for landmark race anchors.
//
// A landmark record in public/chicago-loop.json may carry a canonical `raceAnchor` (the street-frontage
// point where its race route starts/turns) and a `frontage` point (the mesh's street-facing mouth). When
// present, the race anchor snaps to the nearest drivable junction instead of the generic hub heuristic.
// Wrigley uses this: its old hub heuristic picked N Rush & E Hubbard (node 767), ~58 m away, instead of
// the N Michigan Ave frontage junction (OSM node 7022581176). Other landmarks keep the original hub selection.
//
// Pure JS (no DOM / THREE): shared by race.js (browser) and route-baker.js (Node CLI).

/** Find a landmark record by kind or id. */
export function findLandmark(map, landmarkId) {
  return (map.landmarks ?? []).find((q) => q.kind === landmarkId || q.id === landmarkId) ?? null;
}

/** The canonical logical coordinate of a landmark: raceAnchor/frontage when present, else its registry x,z. */
export function landmarkAnchor(lm) {
  if (!lm) return null;
  const a = lm.raceAnchor ?? lm.frontage;
  if (a && Number.isFinite(a.x) && Number.isFinite(a.z)) return { x: a.x, z: a.z };
  const x = lm.x ?? lm.obb?.cx ?? lm.outlines?.[0]?.[0]?.[0];
  const z = lm.z ?? lm.obb?.cz ?? lm.outlines?.[0]?.[0]?.[1];
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

/**
 * Resolve a landmark id to its race junction.
 *
 * Canonical `raceAnchor` landmarks snap to the nearest drivable junction (an AI street edge, not a
 * service alley) within `snapRadius` metres. All other landmarks use the original hub rules: legal
 * one-way out-degree >= 2, at least three non-minor streets, and (when a wall distance is supplied)
 * at least `minWall` metres from the boundary freight track.
 *
 * @param {object} map prepared map (prepareMap / loadChicagoMap)
 * @param {string} landmarkId landmark kind or id
 * @param {{ wallDist?: (x:number,z:number)=>number, minWall?: number, snapRadius?: number }} [opts]
 * @returns {{ landmarkId: string, node: object, label: string, landmark: true, anchor: {x:number,z:number}, landmarkRecord: object } | null}
 */
export function resolveLandmarkSpot(map, landmarkId, opts = {}) {
  const lm = findLandmark(map, landmarkId);
  if (!lm) return null;
  const anchor = landmarkAnchor(lm);
  if (!anchor) return null;
  const b = map.bounds;
  const inBounds = (x, z) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  if (!inBounds(anchor.x, anchor.z)) return null;
  const wall = opts.wallDist ?? map.freight?.wallDist ?? null;
  const minWall = opts.minWall ?? 120;
  const wallOk = (x, z) => !wall || wall(x, z) >= minWall;

  if (lm.raceAnchor) {
    let best = null, bd = opts.snapRadius ?? 40;
    for (const n of map.nodes) {
      if (!inBounds(n.x, n.z) || !wallOk(n.x, n.z)) continue;
      const adj = map.adjacency?.[n.id] ?? [];
      if (!adj.some((a) => a.edge.ai && !a.edge.closed)) continue;
      const d = Math.hypot(n.x - anchor.x, n.z - anchor.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best ? { landmarkId, node: best, label: lm.kind ?? lm.id, landmark: true, anchor, landmarkRecord: lm } : null;
  }

  // Generic hub selection (same rules as the original race.js / route-baker.js).
  const outDeg = new Map();
  for (const e of map.edges) {
    if (!e.ai || e.len < 8) continue;
    for (const dir of [1, -1]) {
      if ((dir === 1 && e.one === -1) || (dir === -1 && e.one === 1)) continue;
      const from = dir > 0 ? e.a : e.b;
      outDeg.set(from, (outDeg.get(from) ?? 0) + 1);
    }
  }
  let best = null, bd = 220;
  for (const n of map.nodes) {
    if (!inBounds(n.x, n.z) || (outDeg.get(n.id) ?? 0) < 2) continue;
    if ((map.adjacency?.[n.id] ?? []).filter((a) => !a.edge.minor).length < 3) continue;
    if (!wallOk(n.x, n.z)) continue;
    const d = Math.hypot(n.x - anchor.x, n.z - anchor.z);
    if (d < bd) { bd = d; best = n; }
  }
  return best ? { landmarkId, node: best, label: lm.kind ?? lm.id, landmark: true, anchor, landmarkRecord: lm } : null;
}
