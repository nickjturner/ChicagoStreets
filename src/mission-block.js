// mission-block.js — the Week 1 story block: the E Ontario St block that runs east from the Ontario St
// grocery crash site toward N Rush St. Road works and construction cranes stay off it, and every story
// mission closes its east side with a road block (story/ontario-block.js).
import { GROCERS } from './groceries.js';
import { Polyline } from './path.js';

const CACHE = new WeakMap();

/** The E Ontario St block beside the Ontario St grocery: { edge, pl, store, front, cx, cz, w, len }. */
export function ontarioBlockInfo(map) {
  if (CACHE.has(map)) return CACHE.get(map);
  const store = GROCERS.find((s) => s.name === 'Ontario St') ?? null;
  const front = store?.fronts?.[0] ?? null;
  const fx = front ? (front.p[0] + front.q[0]) / 2 : 3;
  const fz = front ? (front.p[1] + front.q[1]) / 2 : -851;
  let edge = null, pl = null, bd = Infinity;
  for (const e of map.edges ?? []) {
    if (!e.ai || e.minor || e.closed || !/Ontario/i.test(e.name ?? '')) continue;
    const line = new Polyline(e.pts.flat());
    const q = {};
    line.sample(line.length / 2, q);
    const d = Math.hypot(q.x - fx, q.z - fz);
    if (d < bd) { bd = d; edge = e; pl = line; }
  }
  const info = edge && bd < 60 ? { edge, pl, store, front, cx: fx, cz: fz, w: edge.w ?? 11.2, len: edge.len ?? pl.length } : null;
  CACHE.set(map, info);
  return info;
}
