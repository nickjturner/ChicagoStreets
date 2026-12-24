// common.js — shared helpers for the Week 2 ("The Rookie") Story Mode days:
// ground rings, curb stops, map preview cards with custom markers, and the racing-AI route helpers
// copied from Week 1's Day 2 (straight corridors and local street widths on baked waypoints).
import * as THREE from 'three';
import { Polyline } from '../../path.js';

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const clamp01 = (t) => Math.max(0, Math.min(1, t));
export const ease = (t) => t * t * (3 - 2 * t);
export const mph = (v) => v / 2.237; // m/s for a speed in mph

/** Countdown clock text: 2:45. */
export function mmss(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A glowing ground ring, yellow for pickups and green for drop-offs. */
export function makeRing(scene, radius, color, name) {
  const g = new THREE.Group();
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.24, 6, 44).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
  ring.position.y = 0.2;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, opacity: 0.22, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...add }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius, 7, 32, 1, true).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ color, opacity: 0.12, side: THREE.DoubleSide, ...add }));
  g.add(ring, disc, beam);
  g.name = name;
  g.visible = false;
  scene.add(g);
  return g;
}

/** Nearest drivable curb-lane stop to (x, z) accepted by `accept`, on the accepted street's side. */
export function curbStopNear(map, decks, x, z, accept, lo = 0.15, hi = 0.85, maxDist = 140) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || e.br || e.closed || !accept(e)) continue;
    if (decks?.byEdge?.get(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2) || 1;
        best = { d, e, px, pz, ux: dx / L, uz: dz / L };
      }
    }
  }
  if (!best || best.d > maxDist) return null;
  let rx = -best.uz, rz = best.ux;
  if ((x - best.px) * rx + (z - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = best.e.w / 2 - 1.8;
  return { x: best.px + rx * off, z: best.pz + rz * off, edge: best.e, ux: best.ux, uz: best.uz, rx, rz };
}

/** Closest point on an accepted drivable street to (x, z), or null. */
export function nearestStreetPoint(map, x, z, accept = () => true) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || e.closed || !e.ai || !accept(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2) || 1;
        best = { x: px, z: pz, d, ux: dx / L, uz: dz / L, w: e.w ?? 12, edge: e };
      }
    }
  }
  return best;
}

/** Nearest lane sample to (x, z) on an accepted street, optionally only in one travel direction. */
export function laneSpotNear(traffic, map, x, z, accept, dirOk = null) {
  let best = null;
  const out = {};
  for (const e of map.edges) {
    if (e.minor || e.closed || !e.ai || !accept(e)) continue;
    if (traffic.decks?.byEdge?.get(e)) continue;
    const lanes = traffic.lanesFor(e).length;
    for (const dir of [1, -1]) {
      for (let lane = 0; lane < lanes; lane++) {
        const p = traffic.lanePath(e, dir, lane);
        if (p.length < 12) continue;
        for (let s = 3; s <= p.length - 3; s += 3) {
          p.sample(s, out);
          if (dirOk && !dirOk(out.dx, out.dz)) continue;
          const d = Math.hypot(out.x - x, out.z - z);
          if (best && d >= best.d) continue;
          best = { x: out.x, z: out.z, yaw: Math.atan2(out.dx, out.dz), edge: e, dir, lane, s, d };
        }
      }
    }
  }
  return best;
}

/** Draw custom marker(s) / zone / route onto a 512px map crop canvas. */
export function drawMapMarks(canvas, center, radius, marks = []) {
  const g = canvas.getContext?.('2d');
  if (!g) return canvas;
  const W = canvas.width || 512, H = canvas.height || 512;
  const sx = W / (radius * 2), sy = H / (radius * 2);
  const px = (x) => W / 2 + (x - center.x) * sx;
  const py = (z) => H / 2 + (z - center.z) * sy;
  const u = W / 512;
  for (const m of marks) {
    if (m.path) {
      g.beginPath();
      m.path.forEach(([x, z], i) => { const X = px(x), Y = py(z); if (i === 0) g.moveTo(X, Y); else g.lineTo(X, Y); });
      g.lineWidth = 10 * u;
      g.strokeStyle = m.color ?? '#ffd84a';
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.setLineDash([22 * u, 14 * u]);
      g.stroke();
      g.setLineDash([]);
      continue;
    }
    const X = px(m.x), Y = py(m.z);
    if (m.zone) {
      const r = (m.r ?? 60) * sx;
      g.beginPath();
      g.arc(X, Y, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,59,74,0.24)';
      g.fill();
      g.lineWidth = 8 * u;
      g.strokeStyle = '#ffd84a';
      g.setLineDash([20 * u, 14 * u]);
      g.stroke();
      g.setLineDash([]);
    }
    g.beginPath();
    g.arc(X, Y, 44 * u, 0, Math.PI * 2);
    g.fillStyle = m.halo ?? 'rgba(255,216,74,0.55)';
    g.fill();
    g.beginPath();
    g.arc(X, Y, 20 * u, 0, Math.PI * 2);
    g.fillStyle = m.color ?? '#e2574c';
    g.fill();
    g.lineWidth = 8 * u;
    g.strokeStyle = '#ffffff';
    g.stroke();
  }
  return canvas;
}

/**
 * Build a GPS card for a phone trigger: a map crop centred on `center` at `radius`, with optional marks.
 * Sets `noPin` so the phone does not draw its default centre pin on top of the custom markers.
 */
export function previewCard(hud, def, center, radius, marks = []) {
  const card = { ...def, noPin: true };
  if (hud?.renderMapCrop) {
    const canvas = hud.renderMapCrop(center.x, center.z, radius, 512);
    drawMapMarks(canvas, center, radius, marks);
    card.mapImage = canvas;
  } else if (hud?.worldImage) {
    card.map = { image: hud.worldImage, bounds: hud.bounds, x: center.x, z: center.z, radius };
    delete card.noPin;
  }
  return card;
}

// --- racing AI route helpers (same rules as Week 1 Day 2 / Street Race) ---------------------------------

/** Straight-corridor runs on baked waypoints. */
export function buildStraights(wps) {
  const cosT = Math.cos((12 * Math.PI) / 180), minLen = 150;
  const out = [];
  let s = 0, run = null;
  const flush = (end) => {
    if (run && end - run.s0 >= minLen) out.push({ s0: run.s0, s1: end, ux: run.ux, uz: run.uz });
    run = null;
  };
  for (let i = 1; i < wps.length; i++) {
    const dx = wps[i].x - wps[i - 1].x, dz = wps[i].z - wps[i - 1].z, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const ux = dx / len, uz = dz / len;
    if (run && ux * run.ux + uz * run.uz > cosT) { /* continue the same straight */ }
    else { flush(s); run = { s0: s, ux, uz }; }
    s += len;
  }
  flush(s);
  return out;
}

/** Width of the nearest road edge aligned with (ux, uz) at (x, z), or null when none is close. */
export function roadWidthAt(map, x, z, ux, uz) {
  let best = null, bd = Infinity;
  for (const e of map.edges ?? []) {
    if (!e.ai || e.closed || e.len < 8 || !Number.isFinite(e.w)) continue;
    let near = false;
    for (const [px, pz] of e.pts) if (Math.abs(px - x) < 26 && Math.abs(pz - z) < 26) { near = true; break; }
    if (!near) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d > 22) continue;
      const l = Math.sqrt(l2) || 1, align = Math.abs((dx / l) * ux + (dz / l) * uz);
      if (align < 0.65) continue;
      const score = d + (1 - align) * 8;
      if (score < bd) { bd = score; best = e; }
    }
  }
  return best ? best.w : null;
}

/** Street width along a straight corridor, sampled against the nearest aligned road edge. */
export function straightWidth(map, seg, line) {
  const p = {};
  let minW = Infinity;
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    line.sample(seg.s0 + (seg.s1 - seg.s0) * f, p);
    const w = roadWidthAt(map, p.x, p.z, seg.ux, seg.uz);
    if (w != null) minW = Math.min(minW, w);
  }
  return Number.isFinite(minW) ? minW : 11.2;
}

/** Local street half-width profile along the route (keeps lane shifts inside the road). */
export function buildWidths(map, wps) {
  const out = [];
  let s = 0;
  for (let i = 1; i < wps.length; i++) {
    const a = wps[i - 1], b = wps[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const w = roadWidthAt(map, (a.x + b.x) / 2, (a.z + b.z) / 2, dx / len, dz / len);
    out.push({ s: s + len / 2, half: w == null ? null : w / 2 });
    s += len;
  }
  return out;
}

/** Build the racing-AI route spline from one-way baked waypoints. */
export function racerRouteFromWaypoints(map, wps) {
  const flat = [], s = [0];
  let acc = 0;
  for (let i = 0; i < wps.length; i++) {
    flat.push(wps[i].x, wps[i].z);
    if (i > 0) {
      acc += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z);
      s.push(acc);
    }
  }
  const line = new Polyline(flat);
  const speeds = wps.map((w) => w.targetSpeed);
  const speedAt = (q) => {
    if (q <= 0) return speeds[0];
    if (q >= line.length) return speeds[speeds.length - 1];
    let lo = 0, hi = s.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid] <= q) lo = mid; else hi = mid;
    }
    const u = (q - s[lo]) / (s[hi] - s[lo] || 1);
    return speeds[lo] + (speeds[hi] - speeds[lo]) * u;
  };
  const straights = buildStraights(wps);
  for (const seg of straights) seg.halfWidth = straightWidth(map, seg, line) / 2;
  return { line, wpS: s, wpV: speeds, total: line.length, speedAt, straights, widths: buildWidths(map, wps) };
}

// The Congress Plaza Hotel layby at 520 S Michigan: hand-placed from x140–165, z1156–1181 in the map bake.
const HOTEL_LAYBY = { x0: 141, x1: 157.5, z0: 1150, z1: 1188 };

/** Hide every parked guest car in the hotel layby so the 520 S Michigan pickup frontage is clear. */
export function hideHotelLayby(city) {
  const parked = city?.parked;
  const cars = (parked?.cars ?? []).filter((c) => !c.hidden && c.x >= HOTEL_LAYBY.x0 && c.x <= HOTEL_LAYBY.x1 && c.z >= HOTEL_LAYBY.z0 && c.z <= HOTEL_LAYBY.z1);
  if (cars.length) parked.setHidden?.(cars, true);
  return cars;
}

/** Restore only the hotel-layby cars hidden by hideHotelLayby when the mission stops. */
export function restoreHotelLayby(city, cars) {
  if (cars?.length) city?.parked?.setHidden?.(cars, false);
}
