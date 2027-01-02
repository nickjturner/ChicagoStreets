// park-crowds.js — the people in the parks: Maggie Daley Park, Buckingham Fountain and the plaza round the Bean (the chrome
// Chicago dog). They are the sidewalk crowd's own (sidewalk-crowd.js: walking, stopping, out of a car's way), on walk
// lines and stopping places given ready-made, and on Navy Pier's rules: its hours through the day, its thinner winter
// (`busy`: 1 is a shopping street at its busiest), its curves for who stands at a spot (navy-pier.js PIER_HOURS).
import { PIER_HOURS } from './navy-pier.js';

/** Walk lines along `rings` ([[x, z] …], closed), cut wherever something stands in the way or `open(x, z)` says no. */
export function strolls(ctx, rings, busy, open) {
  const out = [];
  for (const R of rings) {
    const P = [];
    R.forEach(([ax, az], i) => { const [bx, bz] = R[(i + 1) % R.length], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 1.5)); for (let k = 0; k < n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); });
    const ok = P.map(([x, z]) => open(x, z) && !ctx.world.hits(x, z, 0.9));
    if (ok.every(Boolean)) { out.push({ pts: P, closed: true, busy }); continue; }
    const first = ok.indexOf(false);
    let run = [];
    const end = () => { if (run.length > 10) out.push({ pts: run, closed: false, busy }); run = []; };
    for (let k = 1; k <= P.length; k++) { const i = (first + k) % P.length; if (ok[i]) run.push(P[i]); else end(); }
    end();
  }
  (ctx.crowdWalks ??= []).push(...out);
  return out;
}

/** A stopping place: up to `cap` people within r of (x, z), facing yaw (null: any way), by one of the pier's hours. */
export function stop(ctx, x, z, r, yaw, cap, hours = 'DAY', season = null) {
  (ctx.crowdSpots ??= []).push({ x, z, r, yaw, cap, curve: PIER_HOURS[hours], season, w: [0.3, 0, 0.55, 0, 0, 1] });
}

const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** Buckingham Fountain and the Bean (called once all that stands there is built, before the sidewalk crowd). */
export function buildParkCrowds(ctx) {
  const { map, world, surface } = ctx, grounds = (ctx.crowdGrounds ??= []); // (kept clear of street props, so not sidewalk: allowed here)
  const bk = map.buckingham;
  if (bk?.rim) {
    const { x, z, area: A } = bk, H = surface.heightAt(x, A.z0 + 4), F = bk.finish;
    const race = (px, pz) => px < F.x + 14 && Math.abs(pz - F.z) < 16; // the street race's run in to its finish: nobody on it
    grounds.push((px, pz, r) => px > A.x0 && px < A.x1 && pz > A.z0 && pz < A.z1 && surface.heightAt(px, pz) >= H - 0.01 && !race(px, pz) && !world.hits(px, pz, r));
    const out = (d) => bk.rim.map(([a, b]) => { const l = Math.hypot(a - x, b - z); return [x + ((a - x) * (l + d)) / l, z + ((b - z) * (l + d)) / l]; });
    const open = (px, pz) => !race(px, pz);
    strolls(ctx, [out(4)], 0.5, open); // round the basin, the busiest
    strolls(ctx, [bk.plaza.map(([a, b]) => [x + (a - x) * 0.93, z + (b - z) * 0.94])], 0.2, open); // round the plaza's edge
    for (const s of [-1, 1]) { const zs = bk.plaza.map((p) => p[1]), far = s < 0 ? Math.min(...zs) + 8 : Math.max(...zs) - 8; strolls(ctx, [box(x - 12, Math.min(z + s * 66, far), x + 12, Math.max(z + s * 66, far))], 0.3, open); }
    bk.rim.forEach(([a, b], i) => { // looking at the water
      if (i % 8 !== 4) return;
      const l = Math.hypot(a - x, b - z), px = x + ((a - x) * (l + 1.4)) / l, pz = z + ((b - z) * (l + 1.4)) / l;
      if (!race(px, pz)) stop(ctx, px, pz, 1.3, Math.atan2(x - px, z - pz), 4, 'FOUNT');
    });
  }
  const bean = map.millennium && map.landmarks?.find((l) => l.kind === 'bean');
  if (bean) {
    const X = 247, Z = 340, top = surface.heightAt(X, Z + 20); // (where millennium.js stands it)
    grounds.push((px, pz, r) => px > 225 && px < 300 && pz > 297 && pz < 429 && Math.abs(surface.heightAt(px, pz) - top) < 0.1 && !world.hits(px, pz, r));
    const open = (px, pz) => Math.abs(surface.heightAt(px, pz) - top) < 0.1;
    strolls(ctx, [box(X - 12, Z - 18, X + 12, Z + 18)], 0.75, open); // round it, the busiest (west of July's food stalls: park-events.js)
    strolls(ctx, [box(X - 16, Z - 34, X + 15, Z + 60), box(X - 16, Z + 30, X + 15, Z + 80)], 0.4, open);
    for (const [dx, dz, cap] of [[-9.6, -7, 5], [-9.6, 1, 6], [-9.6, 8, 5], [9.6, -7, 4], [9.6, 2, 5], [9.6, 9, 4], [-3, -15.6, 4], [3, 15.6, 5]]) stop(ctx, X + dx, Z + dz, 1.4, Math.atan2(-dx, Math.abs(dx) > 5 ? 0 : -dz), cap, 'DAY');
    for (const [dx, dz] of [[-10, 15], [10, -15]]) stop(ctx, X + dx, Z + dz, 1.3, Math.atan2(-dx, -dz), 4, 'EVE');
  }
}
