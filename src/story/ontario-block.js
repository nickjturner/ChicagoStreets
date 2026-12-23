// ontario-block.js — the east side of the Week 1 Ontario St block closed with a road block in every
// story mission (Days 1-5). Installed by the mode manager when a story day starts and removed when the
// player leaves Story Mode. The closure runs from the grocery end (x ≈ 18.4, at the street lamps) east
// to the N Rush St junction, with a barrier at both ends; traffic is kept out of that stretch.
// The block is also kept clear of construction crane sites (crane-sites.js) and random road works
// (road-works.js), so this fixed closure is the only one on the block.
import * as THREE from 'three';
import { groundAt } from '../terrain.js';
import { vehicleMaterial } from '../materials.js';
import { barrier, closedSign, closedPlate, cone } from '../road-works.js';
import { ontarioBlockInfo } from '../mission-block.js';

let installed = null; // { root, geos, colliders, obstacles, closure, traffic, scene }

/**
 * Shared geometry for the Ontario St closure: the west barrier at the lamp pair (x ≈ 18.4), the east
 * barrier inside the N Rush St junction, and a test for points in the closed street stretch.
 */
export function ontarioBlockGeometry(map) {
  const info = ontarioBlockInfo(map);
  if (!info) return null;
  const { edge, pl, front, w } = info;
  const eastEnd = front ? Math.max(front.p[0], front.q[0]) : 21.4;
  const targetX = eastEnd - 3;
  let s = 0, bestD = Infinity;
  const q = {};
  for (let d = 0; d <= pl.length; d += 1.5) {
    pl.sample(d, q);
    const err = Math.abs(q.x - targetX);
    if (err < bestD) { bestD = err; s = d; }
  }
  const sWest = s;
  pl.sample(sWest, q);
  const west = { x: q.x, z: q.z, dx: q.dx, dz: q.dz };
  const nodeA = map.nodes?.[edge.a];
  const sEast = Math.min(sWest - 24, (nodeA?.clear ?? 8) + 3 + 1.4);
  pl.sample(sEast, q);
  const east = { x: q.x, z: q.z, dx: q.dx, dz: q.dz };
  const hw = w / 2;
  const isClosedPoint = (x, z, margin = 0) => {
    if (x <= west.x - 0.2) return false;
    let best = Infinity;
    for (let i = 1; i < edge.pts.length; i++) {
      const [ax, az] = edge.pts[i - 1], [bx, bz] = edge.pts[i];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) best = d;
    }
    return best <= hw + margin;
  };
  return { info, edge, w, pl, front, west, east, sWest, sEast, westX: west.x, westZ: west.z, isClosedPoint };
}

/** Install the road block when `active`, else remove it. Safe to call repeatedly. */
export function setOntarioBlockClosure(active, deps) {
  if (!active) { clearOntarioBlockClosure(deps); return; }
  if (installed) return;
  installOntarioBlockClosure(deps);
}

export function clearOntarioBlockClosure(deps = null) {
  if (!installed) return;
  const { root, geos, colliders, obstacles, closure, traffic, scene: ownScene } = installed;
  const scene = deps?.scene ?? ownScene ?? root.parent;
  scene?.remove(root);
  for (const g of geos) g?.dispose?.();
  const world = deps?.city?.world;
  for (const c of colliders) if (c) world?.remove?.(c);
  if (closure) traffic?.openStretch?.(closure);
  const tr = deps?.traffic ?? traffic;
  const list = tr?.obstacles ?? traffic?.obstacles;
  for (const obstacle of obstacles) {
    const i = list?.indexOf(obstacle) ?? -1;
    if (i >= 0) list.splice(i, 1);
  }
  installed = null;
}

function installOntarioBlockClosure({ map, city, scene, traffic }) {
  if (!map || !city?.world || !scene) return;
  const geom = ontarioBlockGeometry(map);
  if (!geom) return;
  const { edge, pl, w, sWest, sEast, westX, westZ } = geom;
  const q = {};

  const yAt = (x, z) => groundAt(x, z) + Math.max(0, city.surface?.heightAt?.(x, z) ?? 0);
  const mat = vehicleMaterial();
  const geos = [barrier(), closedSign(), closedPlate(), cone()];
  const [gBarrier, gSign, gPlate, gCone] = geos;
  const root = new THREE.Group();
  root.name = 'story-ontario-roadblock';
  const colliders = [], obstacles = [];

  // One wall-to-wall barricade line across the block at arclength `at`.
  const addEnd = (atS) => {
    pl.sample(atS, q);
    const cx = q.x, cz = q.z, ux = q.dx, uz = q.dz;
    const rx = -uz, rz = ux; // across the road, to the right of the block's forward direction
    const rot = Math.atan2(ux, uz); // barrier local +x runs across the road
    const at = (lat, along = 0) => [cx + rx * lat + ux * along, cz + rz * lat + uz * along];

    // Lateral reach of the closure: from building wall to building wall where there is one.
    const probe = {};
    const tall = (it) => it?.tag === 'tall';
    const reach = (sd) => {
      for (let d = w / 2 + 0.2; d <= w / 2 + 20; d += 0.35) {
        const [x, z] = at(sd * d);
        if (city.world.resolveCircle(x, z, 0.55, probe, tall).hit) return d - 0.25;
      }
      return w / 2 + 4.0;
    };
    const hi = reach(1), lo = -reach(-1), span = hi - lo;

    // Striped barriers wall to wall across the road, with ROAD CLOSED plates on some of them.
    const nBar = Math.max(1, Math.round(span / 2.45));
    const plateIdx = new Set([Math.round((nBar - 1) * 0.3), Math.round((nBar - 1) * 0.72)]);
    for (let i = 0; i < nBar; i++) {
      const lat = lo + (i + 0.5) * (span / nBar);
      const [x, z] = at(lat);
      const y = yAt(x, z);
      const m = new THREE.Mesh(gBarrier, mat);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      m.castShadow = m.receiveShadow = true;
      root.add(m);
      if (plateIdx.has(i)) {
        const p = new THREE.Mesh(gPlate, mat);
        p.position.set(x, y, z);
        p.rotation.y = rot;
        p.castShadow = true;
        root.add(p);
      }
    }

    // A ROAD CLOSED board on each face of the barrier: the east face looks toward N Rush St.
    const signLat = Math.min(hi - 2.0, w / 2 + 2.0);
    for (const [along, lat, yaw] of [[-2.4, signLat, rot + Math.PI], [2.4, -Math.min(-lo - 2.0, w / 2 + 2.0), rot]]) {
      const [x, z] = at(lat, along);
      const sign = new THREE.Mesh(gSign, mat);
      sign.position.set(x, yAt(x, z), z);
      sign.rotation.y = yaw;
      sign.castShadow = true;
      root.add(sign);
    }

    // Traffic cones just in front of the barrier on the east approach, spread over the lanes.
    for (let i = 0; i < 5; i++) {
      const lat = -w / 2 + 1.1 + (i * (w - 2.2)) / 4;
      const [x, z] = at(lat, -3.1 - (i % 2) * 0.7);
      const c = new THREE.Mesh(gCone, mat);
      c.position.set(x, yAt(x, z), z);
      c.rotation.y = (i - 2) * 0.3;
      c.castShadow = true;
      root.add(c);
    }

    // Solid collision from wall to wall so cars cannot squeeze past on the pavement.
    const hw = Math.max(hi, -lo) + 0.15, hd = 0.6;
    colliders.push(city.world.addPolygon([
      [cx + rx * hw - ux * hd, cz + rz * hw - uz * hd],
      [cx + rx * hw + ux * hd, cz + rz * hw + uz * hd],
      [cx - rx * hw + ux * hd, cz - rz * hw + uz * hd],
      [cx - rx * hw - ux * hd, cz - rz * hw - uz * hd],
    ], { roadblock: 'works' }));

    // Ambient traffic brakes and waits at the barrier instead of driving through it.
    const obstacle = { x: cx, z: cz, ux, uz, hw: Math.max(hi, -lo), hd: 1.0 };
    obstacles.push(obstacle);
    if (traffic) (traffic.obstacles ?? (traffic.obstacles = [])).push(obstacle);
  };

  addEnd(sWest);
  addEnd(sEast);
  scene.add(root);

  // Register the closed stretch east of the grocery-end barrier with ambient traffic, so no car spawns
  // or turns into it (the one-way street would otherwise send cars down to the barrier).
  const closure = traffic?.closeStretch?.(edge, (x) => x > westX - 0.2, { x: westX, z: westZ }) ?? null;

  installed = { root, geos, colliders, obstacles, closure, traffic, scene };
}
