// eisenhower.js — the Eisenhower Expressway (I-290) where it crosses the South Branch beside the Old Post Office.
//
// Its bascule stands raised for good (bridges.js openBridge), so (user, 2026-12-18):
//   • a road crew has the approach shut: a wall-to-wall line of the road-works barricades across every lane just short
//     of the raised span (solid, felt only up on the deck), with the crew's vans and a crane parked behind it, amber
//     beacons going, and hard hats at work on the closed deck — breaking out the expansion joint, shovelling, a
//     flagger at the barricades, a signalman by the crane;
//   • the closed stretch is shut to every router (edge.closed: traffic, GPS, racers, missions);
//   • an overhead sign gantry over the start of the approach (where the westbound lanes leave Wells St): the I-290 WEST
//     guide sign and an orange BRIDGE CLOSED AHEAD panel, square to the road, its posts outside both outer edges;
//   • one concrete median barrier down the middle from the bridge's east abutment through the Wacker / Franklin
//     interchange and down the ramp toward Wells, and on the far side from the west abutment straight into the Old Post
//     Office's centre wall — standing in a paved median strip in place of each deck's own median parapet
//     (roads.js Decks.medians), with yellow inner and white outer edge lines along both carriageways;
//   • stone abutments under each bridge end, so the decks land on the bank instead of stopping in the air.
// The bake holds the whole corridor at one 5 m deck (fetch-chicago.js HOLD / ENCLOSED_DECKS / UNIFORM): no more sag to
// street level at the post office's east portal.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE, beaconMaterials, vehicleMaterial, dancerMaterial } from './materials.js';
import { buildCarModel, PartBuilder } from './car.js';
import { craneTruck, craneBoom, BOOM } from './crane-drop.js';
import { InstanceKit } from './street-dining.js';
import { barrier, cone, closedSign, closedPlate, HI_VIS, HATS } from './road-works.js';
import { word, wordWidth } from './river-north.js';
import { drapeY } from './terrain.js';
import { beam, dance, pickSkin } from './easter-eggs.js';
import { WATER_Y, mulberry32 } from './mapData.js';

const NAME = 'Eisenhower Expressway';
const CLOSE_X = -806; // the barricade line across both carriageways: west of the Wacker ramps' merge, 25 m short of the span
const SIGN_X = -664; // the sign gantry, where the westbound lanes start up the ramp from Wells St
const WEST_RUN = [-981, -897.5]; // the far side's median barrier: from inside the post office's centre wall to the abutment
const EAST_RUN0 = -838.5; // the near side's, from the east abutment toward Wells (it ends where the decks come down to ~1.2 m)
const LINES_WEST = -1084; // the edge lines run on through the tunnel to the post office's west face
const GORE = [-800, -725]; // the Wacker ramps join the outer edges here: no white edge line across them
const BAR_H = 1.07; // the median barrier: a concrete F-shape, half-widths up its face
const PROFILE = [[0.31, 0], [0.31, 0.08], [0.2, 0.33], [0.1, BAR_H]];
const CONCRETE = '#d8d2c6', CONCRETE_BASE = '#c4bdaf';
const SLAB = 0.9; // the decks' slab depth (roads.js)
const STONE = '#cdbd9c';
const WORKS_ORANGE = '#e8731c'; // the crew's vans
const SIGN_GREEN = '#1f6b45', SIGN_ORANGE = '#f07a1a', SIGN_BACK = '#8d929c', INK = '#1d1e22', WHITE = '#f4f4f0';
const SHIELD_BLUE = '#1d4fa0', SHIELD_RED = '#c8323c';

// --- the corridor: both carriageways sampled across x --------------------------------------------------------------
function carriageways(map) {
  const wb = [], eb = [];
  for (const e of map.edges) {
    if (e.name !== NAME || e.cls !== 'motorway') continue;
    const a = e.pts[0], b = e.pts[e.pts.length - 1];
    ((b[0] - a[0]) * (e.one === -1 ? -1 : 1) < 0 ? wb : eb).push(e);
  }
  return { wb, eb };
}
/** Where a carriageway crosses the line x = const: its edge, centre z, arc length there, half-width and direction. */
function at(list, x) {
  for (const e of list) {
    let s = 0;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], L = Math.hypot(bx - ax, bz - az);
      if ((x - ax) * (x - bx) <= 0 && Math.abs(bx - ax) > 1e-6) {
        const t = (x - ax) / (bx - ax);
        return { e, x, z: az + (bz - az) * t, s: s + L * t, hw: e.w / 2, dx: (bx - ax) / L, dz: (bz - az) / L };
      }
      s += L;
    }
  }
  return null;
}
/** The median at x: between the westbound lanes' south edge and the eastbound lanes' north edge. */
function medianAt(cw, decks, x) {
  const W = at(cw.wb, x), E = at(cw.eb, x);
  if (!W || !E) return null;
  const n = W.z + W.hw, s = E.z - E.hw, yW = decks.edgeY(W.e, W.s), yE = decks.edgeY(E.e, E.s);
  return { x, z: (n + s) / 2, gap: s - n, n, s, yW, yE, y: (yW + yE) / 2, W, E };
}
function eastRun(cw, decks) {
  const out = [];
  for (let x = EAST_RUN0; x < -620; x += 2) {
    const m = medianAt(cw, decks, x);
    if (!m || Math.min(m.yW, m.yE) < 1.2) break;
    out.push(m);
  }
  return out;
}
function westRun(cw, decks) {
  const out = [];
  for (let x = WEST_RUN[0]; x <= WEST_RUN[1] + 1e-6; x += 2) {
    const m = medianAt(cw, decks, Math.min(x, WEST_RUN[1]));
    if (m) out.push(m);
  }
  return out;
}

/**
 * Before the decks are built: register the median barrier's runs (each deck then leaves out its own median-side
 * parapet there) and shut the closed stretch to every router. Returns the plan for buildEisenhower.
 */
export function planEisenhower(ctx) {
  const { map, decks } = ctx;
  const cw = carriageways(map);
  if (!cw.wb.length || !cw.eb.length || !decks) return null;
  const runs = [westRun(cw, decks), eastRun(cw, decks)].filter((r) => r.length >= 2);
  for (const r of runs) {
    const xs = r.map((m) => m.x), zs = r.map((m) => m.z);
    decks.medians.push({ pts: r.map((m) => [m.x, m.z]), reach: 2.6, x0: Math.min(...xs) - 3, x1: Math.max(...xs) + 3, z0: Math.min(...zs) - 3, z1: Math.max(...zs) + 3 });
  }
  // the Wacker ramps join the outer edges here: each deck keeps its parapet unless a ramp really carries on past it
  // (the approach to the barricades had open drops beside both junctions)
  decks.sealed.push({ x0: -812, x1: -765, z0: 1100, z1: 1148 });
  // the barricades stand across the deck at CLOSE_X: everything from there to the raised span is shut (the span
  // itself already is: markOpenBridges)
  const closed = [];
  for (const e of [...cw.wb, ...cw.eb]) {
    const xs = e.pts.map((p) => p[0]);
    if (Math.min(...xs) < CLOSE_X && Math.max(...xs) > -850 && !e.closed) { e.closed = true; closed.push(e); }
  }
  return { cw, runs, closed };
}

// --- building ------------------------------------------------------------------------------------------------------
/** A quad on a vertical sign face: (a0..a1) to the viewer's right, (y0..y1) up, `o` m out from the plane. */
function signQuad(B, F, a0, a1, y0, y1, o, color) {
  const p = (a, y) => [F.x + F.rx * a + F.nx * o, y, F.z + F.rz * a + F.nz * o];
  B.face(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), [F.nx, 0, F.nz], color);
}
/** A convex-ish fan (star-shaped about its first point) on a sign face; pts in (a, y) from the face centre. */
function signFan(B, F, cx, cy, pts, o, color) {
  const p = ([a, y]) => [F.x + F.rx * (cx + a) + F.nx * o, cy + y, F.z + F.rz * (cx + a) + F.nz * o];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    B.face(p([0, 0]), p(a), p(b), p(b), [F.nx, 0, F.nz], color);
  }
}
/** The red-white-and-blue Interstate shield, `r` m tall-ish, number lettered on it. */
function shield(B, F, cx, cy, r, num) {
  const S = [[-0.95, 0.62], [-0.5, 0.8], [0, 0.7], [0.5, 0.8], [0.95, 0.62], [0.92, -0.15], [0.62, -0.62], [0, -0.95], [-0.62, -0.62], [-0.92, -0.15]];
  const sc = (k) => S.map(([a, y]) => [a * r * k, y * r * k]);
  signFan(B, F, cx, cy, sc(1.08), 0.076, WHITE); // (in front of the panel's face at 0.07)
  signFan(B, F, cx, cy, sc(1.0), 0.082, SHIELD_BLUE);
  const cap = [[-0.95, 0.62], [-0.5, 0.8], [0, 0.7], [0.5, 0.8], [0.95, 0.62], [0.935, 0.32], [-0.935, 0.32]].map(([a, y]) => [a * r, (y - 0.5) * r]);
  signFan(B, F, cx, cy + 0.5 * r, cap, 0.088, SHIELD_RED);
  const cell = (r * 1.2) / (wordWidth(num, 1) + 0.5);
  word(B, num, F.x + F.rx * cx + F.nx * 0.095, cy - 0.12 * r, F.z + F.rz * cx + F.nz * 0.095, F.nx, F.nz, cell, WHITE);
}
/** A sign panel facing (nx, nz) centred on (x, y, z): aluminium back, coloured face, a thin white border. */
function panel(B, x, y, z, nx, nz, w, h, face, border = WHITE) {
  const F = { x, z, nx, nz, rx: nz, rz: -nx };
  B.obox(x, y, z, w, h, 0.12, Math.atan2(nx, nz), SIGN_BACK);
  signQuad(B, F, -w / 2, w / 2, y - h / 2, y + h / 2, 0.065, border);
  signQuad(B, F, -w / 2 + 0.09, w / 2 - 0.09, y - h / 2 + 0.09, y + h / 2 - 0.09, 0.07, face);
  return F;
}
const text = (B, F, s, a, y, cell, color) => word(B, s, F.x + F.rx * a + F.nx * 0.08, y, F.z + F.rz * a + F.nz * 0.08, F.nx, F.nz, cell, color);

/** The concrete median barrier along a run: an F-shape following the deck, paved strip either side, felt at deck level. */
function medianBarrier(ctx, run) {
  const { B, decks } = ctx;
  const n = run.length;
  // per-sample lateral (mitred) and the barrier's base height
  const lat = run.map((m, i) => {
    const a = run[Math.max(0, i - 1)], b = run[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  });
  const base = run.map((m) => Math.min(m.yW, m.yE) - 0.06);
  const P = (i, l, y) => [run[i].x + lat[i][0] * l, base[i] + y, run[i].z + lat[i][1] * l];
  for (let i = 1; i < n; i++) {
    const a = run[i - 1], b = run[i];
    // the paved median strip, flush with the lanes (and its underside, seen from the street under an open deck)
    // (a few cm over each deck's edge and drawn on top of it: the decks' edge faces never show through the seam)
    B.face([a.x, a.yW + 0.004, a.n - 0.06], [a.x, a.yE + 0.004, a.s + 0.06], [b.x, b.yE + 0.004, b.s + 0.06], [b.x, b.yW + 0.004, b.n - 0.06], [0, 1, 0], PALETTE.asphalt, { cast: false, surface: 'asphalt', offset: -1 });
    B.face([a.x, a.yW - SLAB, a.n], [a.x, a.yE - SLAB, a.s], [b.x, b.yE - SLAB, b.s], [b.x, b.yW - SLAB, b.n], [0, -1, 0], '#b9b3a6');
    // the barrier's two faces, profile band by band, and its cap
    for (const sd of [-1, 1]) for (let k = 1; k < PROFILE.length; k++) {
      const [w0, h0] = PROFILE[k - 1], [w1, h1] = PROFILE[k];
      const nl = h1 - h0, nu = w0 - w1, nL = Math.hypot(nl, nu);
      const nrm = [lat[i][0] * sd * (nl / nL), nu / nL, lat[i][1] * sd * (nl / nL)];
      B.face(P(i - 1, sd * w0, h0), P(i, sd * w0, h0), P(i, sd * w1, h1), P(i - 1, sd * w1, h1), nrm, k === 1 ? CONCRETE_BASE : CONCRETE);
    }
    const top = PROFILE[PROFILE.length - 1];
    B.face(P(i - 1, -top[0], top[1]), P(i, -top[0], top[1]), P(i, top[0], top[1]), P(i - 1, top[0], top[1]), [0, 1, 0], CONCRETE);
    // felt only up on the deck (the street passing under never touches it)
    const ax = a.x, az = a.z, bx = b.x, bz = b.z, L = Math.hypot(bx - ax, bz - az) || 1, rx = (-(bz - az) / L) * 0.34, rz = ((bx - ax) / L) * 0.34;
    decks.world.addPolygon([[ax + rx, az + rz], [bx + rx, bz + rz], [bx - rx, bz - rz], [ax - rx, az - rz]], { y: (a.y + b.y) / 2 });
  }
  // the ends: closed off square
  for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
    const dx = run[i].x - run[j].x, dz = run[i].z - run[j].z, L = Math.hypot(dx, dz) || 1;
    for (let k = 1; k < PROFILE.length; k++) {
      const [w0, h0] = PROFILE[k - 1], [w1, h1] = PROFILE[k];
      B.face(P(i, -w0, h0), P(i, w0, h0), P(i, w1, h1), P(i, -w1, h1), [dx / L, 0, dz / L], CONCRETE);
    }
  }
}

/** Yellow (median side) and white (outer) edge lines along both carriageways, sampled across x. */
function edgeLines(ctx, cw, x0, x1) {
  const { B, decks } = ctx;
  const line = (pts, color) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (!a || !b) continue;
      B.face([a.x, a.y, a.z - 0.075], [a.x, a.y, a.z + 0.075], [b.x, b.y, b.z + 0.075], [b.x, b.y, b.z - 0.075], [0, 1, 0], color, { offset: -2 });
    }
  };
  const inner = [[], []], outer = [[], []];
  for (let x = x0; x <= x1 + 1e-6; x += 2) {
    const W = at(cw.wb, x), E = at(cw.eb, x);
    const y = (o) => (o ? decks.edgeY(o.e, o.s) + 0.02 : 0);
    const ok = (o) => o && decks.byEdge.get(o.e) && !o.e.openBridge && decks.edgeY(o.e, o.s) > 0.3;
    const gore = x > GORE[0] && x < GORE[1];
    inner[0].push(ok(W) ? { x, y: y(W), z: W.z + W.hw - 0.3 } : null);
    inner[1].push(ok(E) ? { x, y: y(E), z: E.z - E.hw + 0.3 } : null);
    outer[0].push(ok(W) && !gore ? { x, y: y(W), z: W.z - W.hw + 0.3 } : null);
    outer[1].push(ok(E) && !gore ? { x, y: y(E), z: E.z + E.hw - 0.3 } : null);
  }
  for (const pts of inner) line(pts, PALETTE.laneYellow);
  for (const pts of outer) line(pts, PALETTE.laneWhite);
}

/** Stone abutments under each bridge end: from the trunnion pier's landward face to just past the deck's end. */
function abutments(ctx) {
  const { B, map, world } = ctx;
  for (const br of map.bridges ?? []) {
    if (br.name !== NAME || !br.h) continue;
    const pts = br.pts, [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux, rot = Math.atan2(ux, uz);
    const hw = br.w / 2, sides = br.sides ?? [1, 1];
    const g0 = sides[0] ? -hw - 3 : -hw - 0.4, g1 = sides[1] ? hw + 3 : hw + 0.4; // as bridges.js openBridge
    for (const [t, dir] of [[0.12, 1], [0.88, -1]]) {
      // along the bridge from its bank end: the pier's landward face (hinge ∓ 4.8 m) to 1.5 m past the bank end
      const sHinge = L * t, sPier = sHinge - dir * (2.2 + 2.6), sEnd = dir > 0 ? -1.5 : L + 1.5;
      const sa = Math.min(sPier, sEnd), sb = Math.max(sPier, sEnd), sm = (sa + sb) / 2, len = sb - sa;
      const lm = (g0 + g1) / 2, wid = g1 - g0 + 1.2;
      const cx = x0 + ux * sm + rx * lm, cz = z0 + uz * sm + rz * lm, top = br.h - SLAB, bot = WATER_Y - 0.5;
      B.obox(cx, (bot + top) / 2, cz, wid, top - bot, len, rot, STONE);
      B.obox(cx, top - 0.25, cz, wid + 0.3, 0.5, len + 0.3, rot, '#ddd0b2', { cast: false }); // a bearing shelf under the deck
      const hx = (wid / 2) * rx, hz = (wid / 2) * rz, lx = (len / 2) * ux, lz = (len / 2) * uz;
      world.addPolygon([[cx + hx + lx, cz + hz + lz], [cx - hx + lx, cz - hz + lz], [cx - hx - lx, cz - hz - lz], [cx + hx - lx, cz + hz - lz]], 'ground');
    }
  }
}

/** The overhead sign gantry at the start of the approach: I-290 WEST / EISENHOWER EXPY and BRIDGE CLOSED AHEAD. */
function gantry(ctx, cw) {
  const { B, decks, world } = ctx;
  const W = at(cw.wb, SIGN_X), E = at(cw.eb, SIGN_X);
  if (!W || !E) return null;
  const yW = decks.edgeY(W.e, W.s), yE = decks.edgeY(E.e, E.s), yTop = Math.max(yW, yE);
  const nx = -W.dx, nz = -W.dz; // facing the westbound traffic coming up from Wells
  const rx = nz, rz = -nx; // the viewer's right (north)
  // the posts stand outside both outer edges; the truss spans the two carriageways square to the road
  const lN = (W.z - W.hw - 1.4 - W.z) / rz, lS = (E.z + E.hw + 1.4 - W.z) / rz; // as offsets along r from the wb centre line
  const post = (l) => [W.x + rx * l, W.z + rz * l];
  const chord0 = yTop + 6.1, chord1 = yTop + 7.0;
  for (const l of [lN, lS]) {
    const [px, pz] = post(l);
    B.box(px - 0.3, 0, pz - 0.3, px + 0.3, chord1 + 0.3, pz + 0.3, '#9aa1ad');
    B.box(px - 0.55, 0, pz - 0.55, px + 0.55, 0.5, pz + 0.55, '#bdb6a8'); // its footing
    world.addCircle(px, pz, 0.5, 'ground');
  }
  // the truss: two chords, front and back, with verticals and diagonals between
  const [ax, az] = post(lN), [bx, bz] = post(lS);
  for (const off of [-0.45, 0.45]) for (const y of [chord0, chord1]) B.beam(ax + nx * off, y, az + nz * off, bx + nx * off, y, bz + nz * off, 0.16, '#9aa1ad');
  const span = Math.hypot(bx - ax, bz - az), steps = Math.round(span / 1.5);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
    for (const off of [-0.45, 0.45]) B.beam(px + nx * off, chord0, pz + nz * off, px + nx * off, chord1, pz + nz * off, 0.08, '#9aa1ad');
    if (k < steps) {
      const qx = ax + (bx - ax) * ((k + 1) / steps), qz = az + (bz - az) * ((k + 1) / steps);
      B.beam(px + nx * 0.45, chord0, pz + nz * 0.45, qx + nx * 0.45, chord1, qz + nz * 0.45, 0.07, '#9aa1ad');
    }
  }
  // the panels hang on the truss's front face, over the westbound lanes
  const front = 0.55 + 0.07;
  const at3 = (l) => [W.x + rx * l + nx * front, W.z + rz * l + nz * front];
  // the green guide sign over the inner lanes: [I-290 shield] WEST / EISENHOWER EXPY
  {
    const w = 7.8, h = 3.3, l = -1.6, [px, pz] = at3(l), cy = chord0 + 0.45;
    const F = panel(B, px, cy, pz, nx, nz, w, h, SIGN_GREEN);
    shield(B, F, -2.65, cy + 0.62, 0.78, '290');
    text(B, F, 'WEST', 0.75, cy + 0.62, 0.15, WHITE);
    text(B, F, 'EISENHOWER EXPY', 0, cy - 0.85, 0.092, WHITE);
  }
  // the orange closure panel over the outer lanes: BRIDGE CLOSED / AHEAD
  {
    const w = 4.5, h = 2.5, l = 4.65, [px, pz] = at3(l), cy = chord0 + 0.45;
    const F = panel(B, px, cy, pz, nx, nz, w, h, SIGN_ORANGE, INK);
    text(B, F, 'BRIDGE CLOSED', 0, cy + 0.45, 0.075, INK);
    text(B, F, 'AHEAD', 0, cy - 0.45, 0.13, INK);
  }
  return { x: W.x, posts: 2 };
}

// --- the crew's kit ----------------------------------------------------------------------------------------------------
/** A worker standing at the origin facing +z: boots, trousers, hi-vis vest and sleeves, head, hard hat — and a tool. */
function worker(vest, skin, hat, tool) {
  const pb = new PartBuilder();
  for (const s of [-1, 1]) {
    pb.box(s * 0.11, 0.42, 0, 0.16, 0.84, 0.19, '#2f3947');
    pb.box(s * 0.11, 0.06, 0.04, 0.17, 0.12, 0.3, '#24272e');
  }
  pb.box(0, 1.12, 0, 0.44, 0.56, 0.26, vest);
  pb.box(0, 1.02, 0, 0.46, 0.08, 0.28, '#c9ccd6'); // reflective bands
  pb.box(0, 1.26, 0, 0.46, 0.07, 0.28, '#c9ccd6');
  pb.box(0, 1.42, 0, 0.2, 0.07, 0.19, '#8d97a6');
  pb.box(0, 1.58, 0, 0.24, 0.26, 0.24, skin);
  pb.box(0, 1.69, 0, 0.32, 0.05, 0.34, hat); // brim
  pb.box(0, 1.75, -0.01, 0.26, 0.12, 0.27, hat); // crown
  const arm = (s, hx, hy, hz) => { beam(pb, [s * 0.27, 1.34, 0], [hx, hy, hz], 0.12, vest); pb.box(hx, hy, hz, 0.11, 0.1, 0.11, skin); };
  if (tool === 'shovel') {
    arm(-1, -0.12, 0.95, 0.38); arm(1, 0.1, 1.2, 0.2);
    beam(pb, [0.1, 1.25, 0.15], [-0.18, 0.1, 0.9], 0.05, '#8a6a44'); // handle
    pb.box(-0.2, 0.06, 0.98, 0.26, 0.04, 0.3, '#6c727c'); // blade
  } else if (tool === 'breaker') {
    arm(-1, -0.16, 1.05, 0.34); arm(1, 0.16, 1.05, 0.34);
    pb.box(0, 1.05, 0.36, 0.5, 0.06, 0.06, '#2b2c33'); // handles
    pb.box(0, 0.62, 0.36, 0.16, 0.8, 0.16, '#d7a11e'); // the breaker
    pb.box(0, 0.12, 0.36, 0.04, 0.24, 0.04, '#6c727c'); // its chisel
  } else if (tool === 'paddle') {
    arm(-1, -0.27, 0.86, 0); arm(1, 0.3, 1.25, 0.12);
    beam(pb, [0.3, 0.05, 0.14], [0.3, 2.0, 0.14], 0.05, '#c9ccd6');
    pb.box(0.3, 2.15, 0.14, 0.46, 0.46, 0.04, SIGN_ORANGE); // SLOW
    pb.box(0.3, 2.15, 0.17, 0.32, 0.08, 0.01, INK);
  } else if (tool === 'wave') {
    arm(-1, -0.27, 0.86, 0); arm(1, 0.42, 1.95, 0.1); // a signalman's raised arm
  } else if (tool === 'clipboard') {
    arm(-1, -0.08, 1.1, 0.3); arm(1, 0.08, 1.12, 0.3);
    pb.box(0, 1.14, 0.34, 0.24, 0.32, 0.03, '#d6c49a');
  } else {
    arm(-1, -0.27, 0.86, 0); arm(1, 0.27, 0.86, 0);
  }
  return pb;
}

/** A static vehicle model as one mesh, lamps off, standing on the deck at (x, y, z) facing `yaw`. */
function parkedVehicle(kind, color, x, y, z, yaw) {
  const m = buildCarModel(kind, color);
  m.root.updateMatrixWorld(true);
  const parts = [];
  m.root.traverse((o) => {
    if (!o.isMesh || o.material !== vehicleMaterial()) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const lamp = g.getAttribute('lamp');
    if (lamp) lamp.array.fill(0);
    parts.push(g);
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), vehicleMaterial());
  for (const g of parts) g.dispose();
  mesh.position.set(x, drapeY(x, y, z), z);
  mesh.rotation.y = yaw;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = `eisenhower-${kind}`;
  mesh.userData.far = { feat: 2.4, low: true };
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return { mesh, length: m.length, width: m.width };
}

/** A solid box felt only up at deck height `y` (decks.world). */
function deckBlock(decks, x, z, yaw, halfW, halfL, y) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
  decks.world.addPolygon([
    [x + rx * halfW + fx * halfL, z + rz * halfW + fz * halfL], [x - rx * halfW + fx * halfL, z - rz * halfW + fz * halfL],
    [x - rx * halfW - fx * halfL, z - rz * halfW - fz * halfL], [x + rx * halfW - fx * halfL, z + rz * halfW - fz * halfL],
  ], { y });
}

/** The closure: barricades wall to wall, signs, the crew's vehicles and the crew at work behind it. */
function closure(ctx, cw) {
  const { B, decks } = ctx;
  const group = new THREE.Group();
  group.name = 'eisenhower-closure';
  const kit = new InstanceKit('eisenhower', 400);
  kit.define('barrier', barrier()).define('cone', cone()).define('sign', closedSign())
    .define('plate', closedPlate(), { far: closedPlate(false), detail: 0.25 });
  const rng = mulberry32(290);
  const m = medianAt(cw, decks, CLOSE_X);
  if (!m) return null;
  const y = m.y;
  // a spot on a carriageway: x, then l m out from its centre line toward its outer edge (negative: toward the median)
  const spot = (list, x, l) => {
    const c = at(list, x);
    const out = list === cw.wb ? -1 : 1; // the westbound lanes' outer edge is north (−z), the eastbound's south
    return [x, c.z + out * l, c];
  };
  const faceEast = Math.atan2(1, 0), faceWest = Math.atan2(-1, 0);
  const placed = (x, z) => drapeY(x, y, z);

  // --- the barricade line, wall to wall across both carriageways (the median barrier between them) ---
  for (const [list, outerSign] of [[cw.wb, -1], [cw.eb, 1]]) {
    const c = at(list, CLOSE_X);
    const zIn = m.z - outerSign * 0.36, zOut = c.z + outerSign * c.hw; // the median barrier's face … the parapet
    const nBar = Math.max(1, Math.round(Math.abs(zOut - zIn) / 2.45));
    const plates = new Set([Math.round((nBar - 1) * 0.25), Math.round((nBar - 1) * 0.75)]);
    for (let i = 0; i < nBar; i++) {
      const z = zIn + ((zOut - zIn) * (i + 0.5)) / nBar;
      kit.add('barrier', CLOSE_X, placed(CLOSE_X, z), z, faceEast, { color: '#ffffff' });
      if (plates.has(i)) kit.add('plate', CLOSE_X, placed(CLOSE_X, z), z, faceEast);
    }
    // solid from the median barrier to the parapet: nobody squeezes past
    const zm = (zIn + zOut) / 2;
    deckBlock(decks, CLOSE_X, zm, faceEast, Math.abs(zOut - zIn) / 2 + 0.2, 0.55, y);
    // a ROAD CLOSED board out in front by the parapet, and cones staggered across the lanes ahead of the line
    const sz = c.z + outerSign * (c.hw - 1.3);
    kit.add('sign', CLOSE_X + 3.2, placed(CLOSE_X + 3.2, sz), sz, faceEast);
    deckBlock(decks, CLOSE_X + 3.2, sz, faceEast, 0.95, 0.2, y);
    for (let k = 0; k < 4; k++) {
      const z = zIn + ((zOut - zIn) * (k + 0.5)) / 4 + (rng() - 0.5) * 0.6, x = CLOSE_X + 6 + (k % 2) * 2.5 + rng();
      kit.add('cone', x, placed(x, z), z, rng() * 6.28);
    }
  }
  // BRIDGE CLOSED, on a frame over the median barrier, facing the traffic
  {
    const x = CLOSE_X + 1.2, z = medianAt(cw, decks, x).z;
    for (const dz of [-1.0, 1.0]) B.box(x - 0.05, y + BAR_H, z + dz - 0.05, x + 0.05, y + 2.4, z + dz + 0.05, '#59616e');
    const F = panel(B, x + 0.08, y + 2.55, z, 1, 0, 3.0, 1.35, SIGN_ORANGE, INK);
    text(B, F, 'BRIDGE', 0, y + 2.85, 0.085, INK);
    text(B, F, 'CLOSED', 0, y + 2.25, 0.085, INK);
  }

  // --- the crew's vehicles behind the line, amber beacons going ---
  const beacons = { A: [], B: [] };
  const beacon = (x, by, z, set) => beacons[set].push(new THREE.BoxGeometry(0.3, 0.22, 0.3).translate(x, by, z));
  const vehicle = (kind, color, x, z, yaw, lights) => {
    const yy = y;
    const v = parkedVehicle(kind, color, x, yy, z, yaw);
    group.add(v.mesh);
    deckBlock(decks, x, z, yaw, v.width / 2 + 0.1, v.length / 2 + 0.1, y);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, base = drapeY(x, yy, z);
    lights.forEach(([lx, ly, lz], i) => beacon(x + rx * lx + fx * lz, base + ly, z + rz * lx + fz * lz, i % 2 ? 'B' : 'A'));
    return v;
  };
  // the city works vans: one on each carriageway, a light bar on the cab roof
  {
    const [x, z] = spot(cw.wb, CLOSE_X - 8, 3.4);
    vehicle('van', WORKS_ORANGE, x, z, faceWest, [[-0.55, 2.42, 1.6], [0.55, 2.42, 1.6]]);
    const [x2, z2] = spot(cw.eb, CLOSE_X - 6.5, 3.2);
    vehicle('van', WORKS_ORANGE, x2, z2, faceWest + 0.12, [[-0.55, 2.42, 1.6], [0.55, 2.42, 1.6]]);
    for (const [vx, vz, yaw] of [[x, z, faceWest], [x2, z2, faceWest + 0.12]]) { // the light bars themselves
      const fx = Math.sin(yaw), fz = Math.cos(yaw), cx = vx + fx * 1.6, cz = vz + fz * 1.6;
      B.obox(cx, y + 2.28, cz, 1.5, 0.08, 0.32, yaw, '#2a2b32');
    }
  }
  // the crane on the eastbound lanes, nose to the bridge, boom up over the joint
  {
    const [x, z] = spot(cw.eb, CLOSE_X - 19, -0.6);
    const yaw = faceWest;
    const rig = new THREE.Mesh(craneTruck(), vehicleMaterial());
    rig.name = 'eisenhower-crane';
    rig.castShadow = rig.receiveShadow = true;
    rig.position.set(x, drapeY(x, y, z), z);
    rig.rotation.y = yaw;
    rig.userData.far = { feat: 3, low: true, pad: 9 }; // (its boom swings out past the truck's own bounds)
    const pivot = new THREE.Group();
    pivot.position.set(BOOM.x, BOOM.y, BOOM.z);
    pivot.rotation.y = -Math.PI / 2 - 0.5; // swung forward and out over the median side (as crane-sites.js hangs it)
    const boom = new THREE.Mesh(craneBoom(7.5, 11.5), vehicleMaterial());
    boom.castShadow = true;
    pivot.add(boom);
    rig.add(pivot);
    group.add(rig);
    deckBlock(decks, x, z, yaw, 2.5, 6.0, y);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, base = drapeY(x, y, z);
    beacon(x + rx * 0.5 + fx * 3.9, base + 3.36, z + rz * 0.5 + fz * 3.9, 'A');
    beacon(x + rx * 0.3 - fx * 2.4, base + 3.6, z + rz * 0.3 - fz * 2.4, 'B');
  }
  for (const key of ['A', 'B']) {
    if (!beacons[key].length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(beacons[key]), beaconMaterials[key]);
    beacons[key].forEach((g) => g.dispose());
    mesh.name = `eisenhower-beacons-${key}`;
    mesh.userData.far = { feat: Infinity, low: true }; // (lamps: kept while in sight, gone past the fog)
    group.add(mesh);
  }

  // --- the work: the westbound expansion joint broken out by the bridge, fresh asphalt patched behind it ---
  {
    const jx = CLOSE_X - 27.5, c = at(cw.wb, jx);
    const strip = (x0, x1, z0, z1, color, dy) => B.face([x0, y + dy, z0], [x1, y + dy, z0], [x1, y + dy, z1], [x0, y + dy, z1], [0, 1, 0], color, { offset: -3 });
    strip(jx - 0.9, jx + 0.9, c.z - c.hw + 0.4, c.z + c.hw - 0.4, '#34353c', 0.025); // the joint, broken out
    strip(jx - 0.55, jx + 0.55, c.z - c.hw + 0.8, c.z + c.hw - 0.8, '#6a5540', 0.03);
    strip(CLOSE_X - 22, CLOSE_X - 13, c.z - 1.2, c.z + c.hw - 0.6, '#4a4b57', 0.022); // fresh asphalt
  }
  // the crew, merged into one mesh and set to work in the vertex shader (the parade dancers' material)
  const pb = new PartBuilder();
  const crew = [
    // [x, list, l (out from centre), yaw, tool, anim]
    [CLOSE_X - 26.4, cw.wb, -2.2, faceWest, 'breaker', { bounce: 0.035, sway: 0, freq: 3.2 }],
    [CLOSE_X - 26.6, cw.wb, 1.6, faceWest + 0.3, 'breaker', { bounce: 0.035, sway: 0, freq: 2.9 }],
    [CLOSE_X - 17.5, cw.wb, 0.4, faceEast - 0.5, 'shovel', { bounce: 0.05, sway: 0.1, freq: 0.55 }],
    [CLOSE_X - 15.2, cw.wb, 3.4, faceWest + 2.2, 'shovel', { bounce: 0.05, sway: 0.1, freq: 0.6 }],
    [CLOSE_X - 2.6, cw.wb, 5.3, faceEast, 'paddle', { bounce: 0.01, sway: 0.03, freq: 0.3 }],
    [CLOSE_X - 27.0, cw.eb, -1.6, faceEast + 0.4, 'wave', { bounce: 0.02, sway: 0.05, freq: 0.5 }],
    [CLOSE_X - 2.8, cw.eb, -3.0, faceWest - 0.6, 'clipboard', { bounce: 0.01, sway: 0.03, freq: 0.25 }],
  ];
  let n = 0;
  for (const [x, list, l, yaw, tool, anim] of crew) {
    const [px, pz] = spot(list, x, l);
    const sub = worker(HI_VIS[n % HI_VIS.length], pickSkin(rng), HATS[n % HATS.length], tool);
    dance(pb, sub, px, drapeY(px, y, pz), pz, yaw, { phase: rng() * 6.28, ...anim });
    deckBlock(decks, px, pz, yaw, 0.35, 0.35, y);
    n++;
  }
  // cones round the joint and the patch
  for (let i = 0; i < 9; i++) {
    const x = CLOSE_X - 12 - rng() * 18, [px, pz] = spot(cw.wb, x, (rng() < 0.5 ? -1 : 1) * (4.2 + rng() * 2.2));
    kit.add('cone', px, placed(px, pz), pz, rng() * 6.28);
  }
  const crewMesh = animatedMesh(pb, 'eisenhower-crew');
  crewMesh.userData.far = { feat: 0.5, low: true }; // (draw-distance.js: gone once a hard hat is under a pixel)
  group.add(crewMesh);
  kit.build(ctx);
  return { group, crew: n, vehicles: 3 };
}

/** A PartBuilder with dance() figures in it → one mesh on the dancers' material (vertices already in world space). */
function animatedMesh(pb, name) {
  const g = pb.build().geometry;
  const count = g.getAttribute('position').count, A = new Float32Array(count * 4), X = new Float32Array(count * 3);
  for (const d of pb.dances ?? []) for (let i = d.start; i < d.end; i++) {
    A[i * 4] = d.phase; A[i * 4 + 1] = d.bounce; A[i * 4 + 2] = d.sway; A[i * 4 + 3] = d.base;
    X[i * 3] = d.ax; X[i * 3 + 1] = d.az; X[i * 3 + 2] = d.freq;
  }
  g.setAttribute('anim', new THREE.BufferAttribute(A, 4));
  g.setAttribute('animAxis', new THREE.BufferAttribute(X, 3));
  g.computeBoundingSphere();
  g.boundingSphere.radius += 0.5; // (the figures bob and lean a little past their modelled bounds)
  const m = new THREE.Mesh(g, dancerMaterial());
  m.name = name;
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** After the decks: the median barrier, edge lines, abutments, sign gantry and the road crew's closure. */
export function buildEisenhower(ctx, plan) {
  if (!plan) return null;
  for (const run of plan.runs) medianBarrier(ctx, run);
  const east = plan.runs[1] ?? plan.runs[0];
  edgeLines(ctx, plan.cw, LINES_WEST, WEST_RUN[1]);
  edgeLines(ctx, plan.cw, EAST_RUN0, east[east.length - 1].x);
  abutments(ctx);
  const sign = gantry(ctx, plan.cw);
  const shut = closure(ctx, plan.cw);
  if (shut) {
    shut.group.updateMatrixWorld(true); // (draw-distance.js reads each piece's world bounds as it takes them in)
    (ctx.dynamic ??= []).push(shut.group);
  }
  return {
    barrier: plan.runs.map((r) => Math.round(r[r.length - 1].x - r[0].x)),
    closedEdges: plan.closed.length,
    gantry: !!sign,
    crew: shut?.crew ?? 0,
  };
}
