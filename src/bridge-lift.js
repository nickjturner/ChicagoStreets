// bridge-lift.js — the Sailboat Flotilla: a Chicago River world event.
//
//   • On a real-time schedule: after a 2-minute grace period, one configurable chance roll (default
//     32%) runs every 3 minutes of active play, and only while no flotilla is already out. The event is
//     not guaranteed in a short session. Each wave runs either in from Lake Michigan or out toward it
//     (alternating by default).
//   • The river bridges are ordered geographically, from the river mouth inland. A flotilla of 3–5
//     sailboats and yachts runs the channel: as the lead boat comes on, each bridge warns (flashing red
//     lamps, the bell ringing), the two leaves swing up, the boats pass, and the leaves come
//     back down once the last boat is clear of its span. So the wave walks down the river in order.
//   • The boats move briskly and adjacent bridge triggers overlap slightly, so the wave crosses the Loop
//     bridges in about 4 minutes. Each individual lift is still slow, and the leaves pause at a jumpable
//     ramp angle on the way up and again on the way down: a fast car can take the ramp and fly the gap (a
//     Blues Brothers bridge jump): a short leap worked out from the bridge (launch()), nose up all the way
//     across, rear wheels down first on the far leaf. Leaves too steep to make are a wall; too slow, or
//     driving into the open gap, and the river takes the car.
//   • Every street bascule lifts; the two halves of a twin carriageway (State, Wabash, Michigan, Columbus,
//     Roosevelt, and Lake Shore Drive up on its viaduct) swing together.
//   • The flotilla is on the river's fleet (boat-traffic.js): it keeps its line astern, the tours and taxis give
//     it way, and boats meeting head-on stand off to starboard.
//   • Civilian traffic brakes and queues behind the red warning posts at each approach.
//   • Wells St and Lake St are double-deck bascules: their leaves carry the 'L' tracks up with them, and
//     the trains hold at the bridge while it is up (the leaves wait for a train already on the span).
//
// Live tuning: `bridgeLift.tuning` in the console. Preview: ?flotilla=1 starts a wave a few seconds in,
// ?flotillaChance=0.5 sets another chance, ?flotillaDir=in|out|random forces a direction (also
// ?flotillaBoats=5).
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { vehicleMaterial, tagTier1, grateMaterial, PALETTE } from './materials.js';
import { liftableBridges, lBridges, deckExtent, L_DECK } from './bridges.js';
import { WATER_Y, SLAB_H, inPoly, mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { beam } from './easter-eggs.js';
import { logEvent } from './event-log.js';
import { fleet } from './boat-traffic.js';

const DEG = Math.PI / 180;
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const numArg = (k) => (Number.isFinite(Number.parseFloat(params.get(k))) ? Number.parseFloat(params.get(k)) : null);
const FORCED = params.has('flotilla') || params.get('bridge') === '1' || params.get('bridgelift') === '1';

/**
 * Every tuning value, live in the inspector (`bridgeLift.tuning`). Angles in radians, times in seconds,
 * distances in metres, `chance` in 0–1.
 */
export const FLOTILLA = {
  chance: 0.32, // real-time roll chance after each interval (about 1 in 3)
  gracePeriod: 120, // s of active play before the first roll (2-minute grace period)
  rollInterval: 180, // s of active play between rolls (every 3 minutes)
  direction: 'alternate', // 'alternate' | 'random' | 'in' | 'out'
  boats: [3, 5], // how many sail in a wave
  boatSpeed: 11, // m/s of the flotilla (crosses the central bridges in about 4 minutes)
  boatGap: 27, // m between the boats
  leadSeconds: 16, // s of lead before the lead boat reaches a span: how early a bridge warns
  waveOverlap: 1.5, // s each adjacent bridge in the wave starts its warning earlier (slight overlap)
  warn: 5, // s of flashing lamps and bell before the leaves move
  rampUp: 9, // s: closed deck → the jumpable ramp angle (~11.3 s jumpable window with rampHold/raise)
  rampHold: 5, // s held at the ramp angle on the way up
  raise: 8, // s: ramp angle → fully up
  lower: 16, // s: fully up → deck (slow, so the ramp reads; ~11 s jumpable window on the way down)
  lowerPause: 4.5, // s held at the ramp angle on the way down
  holdAfter: 1.5, // s after the last boat clears before the leaves come down
  clearPast: 26, // m past a span before the last boat counts as clear
  rampTilt: 42 * DEG, // the jumpable ramp angle the leaves pause at
  maxTilt: 68 * DEG, // a bascule leaf never stands right up
  driveMax: 44 * DEG, // steeper than this the gap can't be made: the leaf is a wall, not a ramp
  bellGap: 2.1, // s between the warning bell's rings
  hornGap: 8, // s between the flotilla's distant horn blasts
  hornRange: 900, // m the horns carry
  makeMph: 45, // mph along the span off the tip: the least that clears the gap (slower comes up short)
  airSpeed: 0.8, // the leap flies at this share of the run-up's speed …
  airMax: 27, // … and no faster than this (m/s): a leap you can watch, not a blur
  clearTip: 1, // m the tyres clear the far leaf's tip by, at the make speed
  landExtra: 3, // m further down the far leaf a car at full speed lands than one at the make speed
  minGap: 1.5, // m: a narrower gap between the tips is a crest the car rolls over, not a jump
};

const DECK_Y = 0.04; // top of the grated deck (bridges.js)
const GRATE = '#9aa3b2', DECK_STEEL = '#5f6772'; // the grating and the steel framing under it (as bridges.js)
const GATE_BACK = 7; // m: how far off the trunnion the warning posts (and the traffic queue) stand
const LAMP_GEO = new THREE.BoxGeometry(0.34, 0.34, 0.34);
const POST_GEO = (() => {
  const pb = new PartBuilder();
  pb.box(0, 0.12, 0, 0.5, 0.24, 0.5, '#3a3a44'); // foot
  pb.box(0, 1.7, 0, 0.3, 3.2, 0.3, '#f1eee6'); // post
  pb.box(0, 3.3, 0, 0.5, 0.12, 0.5, '#3a3a44'); // cap
  return pb.build().geometry;
})();

const rectRing = (x, z, rot, hx, hz) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};
const smooth01 = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};
const lengthOf = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/** A thin plate through four corners (p00, p10, p01, p11), `t` thick along `n`. A sail is a triangle. */
function plate(pb, q, n, t, color) {
  const c = new Array(8);
  for (let i = 0; i < 8; i++) {
    const p = q[(i & 1) + ((i >> 1) & 1) * 2], o = i & 4 ? t : 0;
    c[i] = [p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o];
  }
  pb.hexa(c, color);
}

// --- the river bridges, in geographic order -------------------------------------------------------
const wetAt = (map, x, z) => (map.water ?? []).some((w) => inPoly(x, z, w));

/** Break a polyline into cumulative arc lengths for projection and sampling. */
function arcLine(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] };
}

/** Arc position of (x, z) along a line, with its distance off it. */
function arcOf(line, x, z) {
  let best = { s: 0, d: Infinity };
  const { pts, cum } = line;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best.d) best = { s: cum[i - 1] + Math.sqrt(L2) * t, d };
  }
  return best;
}

/** The part of a line between two arc positions (with interpolated ends). */
function cutLine(line, s0, s1) {
  const { pts, cum } = line;
  const at = (s) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = Math.max(1e-6, cum[i] - cum[i - 1]), k = (s - cum[i - 1]) / seg;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  };
  const out = [at(s0)];
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
  out.push(at(s1));
  return out;
}

/** Is the straight line a → b entirely on water? (sampled every few metres) */
function wetLine(map, a, b, step = 5) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!wetAt(map, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
  }
  return true;
}

/**
 * A wet line from a to b, with b last: the straight chord, else a bend out to either side round a point of
 * land (the river turns at Wolf Point, so its two baked centrelines need a curve to meet on the water).
 */
function wetConnect(map, a, b) {
  if (wetLine(map, a, b)) return [b];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
  for (const bend of [70, 110, 150, 190, 230, 280]) for (const sgn of [1, -1]) {
    const mx = (a[0] + b[0]) / 2 + nx * bend * sgn, mz = (a[1] + b[1]) / 2 + nz * bend * sgn;
    const curve = [];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      curve.push([(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mx + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * mz + t * t * b[1]]);
    }
    let ok = true;
    for (let i = 0; i < curve.length && ok; i++) ok = wetLine(map, i ? curve[i - 1] : a, curve[i]);
    if (ok) return curve;
  }
  return [b]; // (no way round: take the chord)
}

function lakeCenter(map) {
  let cx = 0, cz = 0, n = 0;
  for (const w of map.water ?? []) {
    if (w.kind !== 'lake') continue;
    for (let i = 0; i < w.outer.length; i += 7) { cx += w.outer[i][0]; cz += w.outer[i][1]; n++; }
  }
  return n ? { x: cx / n, z: cz / n } : null;
}

/**
 * The line the river runs along: the Main Branch from Lake Michigan inward, then the branch channel
 * inland. Bridges are ordered by their arc position on it, and the flotilla runs along it, so the wave
 * always walks the real channel.
 */
function riverSpine(map) {
  const lake = lakeCenter(map);
  const cx = lake?.x ?? 0, cz = lake?.z ?? 0;
  const main = map.river?.main ?? [];
  if (main.length < 2) return null;
  const near = (p) => Math.hypot(p[0] - cx, p[1] - cz);
  const forward = near(main[0]) > near(main[main.length - 1]) ? main.slice().reverse() : main.slice(); // lake end first
  const branch = map.river?.branch ?? [];
  let chain = forward;
  if (branch.length > 1) {
    const tail = chain[chain.length - 1];
    const head = branch[0], foot = branch[branch.length - 1];
    const b = Math.hypot(head[0] - tail[0], head[1] - tail[1]) < Math.hypot(foot[0] - tail[0], foot[1] - tail[1]) ? branch.slice() : branch.slice().reverse();
    // meet at Wolf Point on the water, not with a chord over the point of land
    chain = [...forward, ...wetConnect(map, tail, b[0]), ...b.slice(1)];
  }
  // the baked centreline carries the odd spike out into the lock at the river mouth: drop head points
  // until the first legs really run on water
  while (chain.length > 3 && !(wetLine(map, chain[0], chain[1]) && wetLine(map, chain[1], chain[2]))) chain.shift();
  return arcLine(chain);
}

/** Lateral offset (along the span's right, -uz / ux) of the nearest point of a polyline to (x, z). */
function lateralTo(pts, x, z, ux, uz) {
  let best = { d: Infinity, l: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + dx * t - x, pz = az + dz * t - z;
    const d = Math.hypot(px, pz);
    if (d < best.d) best = { d, l: px * -uz + pz * ux };
  }
  return best.l;
}

/** The crossings that can lift, ordered from the river mouth (Lake Michigan) inland. */
function orderedBridges(map, decks) {
  const spine = riverSpine(map);
  const legs = map.elevated?.legs ?? {};
  const { wells, lake } = lBridges(map); // Wells St and Lake St: double-deck bascules, the 'L' up top
  const list = liftableBridges(map).map((br, i) => {
    const leg = wells.includes(br) ? legs.wells : lake.includes(br) ? legs.lake : null;
    const ext = deckExtent(map, br);
    // a span up on a viaduct (Lake Shore Drive): its deck's own height above grade at the trunnions
    const deckH = (f) => {
      if (br.h == null) return 0;
      const d = decks?.byEdge?.get(map.edges[br.edge]);
      const x = br.pts[0][0] + (br.pts[br.pts.length - 1][0] - br.pts[0][0]) * f, z = br.pts[0][1] + (br.pts[br.pts.length - 1][1] - br.pts[0][1]) * f;
      return d ? decks.heightAt(d, decks.nearest(d, x, z, {}).s) : br.h;
    };
    const h = (deckH(0.12) + deckH(0.88)) / 2;
    const pts = br.pts;
    const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    return {
      i,
      edge: map.edges[br.edge],
      name: br.name ?? '',
      x0, z0, len, ux, uz, cx, cz,
      // the deck is level over the water: its height is the mean of the two abutments, so the street
      // meets it with no more than a road-iron lip where the approach grades up to it
      deckY: (groundAt(x0 + ux * (len * 0.12), z0 + uz * (len * 0.12)) + groundAt(x0 + ux * (len * 0.88), z0 + uz * (len * 0.88))) / 2 + h,
      h, // (m above grade: 0 at street level)
      rot: Math.atan2(ux, uz),
      hw: br.w / 2,
      // the deck's cross-section (offsets to the span's right): walkways only on the sides facing out (a twin
      // carriageway's inner side reaches half across the slot to its partner's leaf)
      g0: ext.g0, g1: ext.g1, l0: ext.l0, l1: ext.l1, walks: ext.sides.map(Boolean),
      outer: Math.max(-ext.l0, ext.l1),
      style: /michigan/i.test(br.name ?? '') ? 'stone' : leg ? 'l' : 'truss',
      hinge: [len * 0.12, len * 0.88],
      leafLen: len * 0.38,
      steel: ['#8b929c', '#58705f', '#9a5040'][i % 3],
      s: spine ? arcOf(spine, cx, cz).s : -cx, // (no spine: order west-to-east by x)
      // the 'L' on the upper deck: where its centreline runs at each hinge and at mid-span (m to the span's right)
      l: leg ? { lat: [0.12, 0.5, 0.88].map((f) => lateralTo(leg, x0 + ux * len * f, z0 + uz * len * f, ux, uz)) } : null,
    };
  });
  return list.sort((a, b) => a.s - b.s);
}

// --- one bascule leaf --------------------------------------------------------------------------------
/** A box between two x extents (laterals: any order), y0…y1, z0…z1. */
const xBox = (pb, xa, xb, y0, y1, z0, z1, color) => pb.box((xa + xb) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(xb - xa), y1 - y0, z1 - z0, color);

/**
 * One leaf of crossing `c`, in its pivot's frame: +z up the leaf from the trunnion toward mid-river, y up from the
 * deck top. `mirror`: the leaf's x runs to the span's left (the first leaf; the second is turned round), so every
 * lateral offset l (to the span's right) lands at x = −l there. The deck is the crossing's own cross-section
 * (bridges.js deckExtent: a twin carriageway's half has a walkway on its outer side only), and its sides are steel
 * pony trusses, DuSable's stone balustrade, or (Wells St, Lake St) through trusses up to an upper deck carrying the
 * 'L' tracks. `track`: the 'L' centreline's offset at the trunnion and at the leaf's tip.
 */
function leafGeom(c, len, mirror, track, E) {
  const pb = new PartBuilder();
  const X = (l) => (mirror ? -l : l);
  const { g0, g1, l0, l1, hw, steel } = c;
  // the roadway is the open steel grate (leafGrate, its own mesh): under it only the framing that shows through
  // the grid, as on the fixed spans (bridges.js) — girders along the leaf, edge stringers, floor beams across,
  // a heel beam at the trunnion and the nose where the leaves meet
  for (let l = g0 + 0.35; l <= g1 - 0.3; l += 2.4) xBox(pb, X(l - 0.18), X(l + 0.18), -1.5, -0.02, 0, len, DECK_STEEL);
  xBox(pb, X(g0 - 0.25), X(g0 + 0.05), -1.6, 0.02, 0, len, DECK_STEEL); // edge stringers
  xBox(pb, X(g1 - 0.05), X(g1 + 0.25), -1.6, 0.02, 0, len, DECK_STEEL);
  for (let z = 2; z < len - 1; z += 4) xBox(pb, X(g0), X(g1), -1.05, -0.45, z - 0.175, z + 0.175, DECK_STEEL); // floor beams
  xBox(pb, X(g0), X(g1), -1.4, -0.02, 0, 0.5, DECK_STEEL); // heel
  xBox(pb, X(g0), X(g1), -0.9, -0.02, len - 0.4, len, DECK_STEEL); // nose
  const edges = []; // the outer edges (walkway sides): [lateral of the edge, ±1 outward]
  if (c.walks[0]) edges.push([l0, -1]);
  if (c.walks[1]) edges.push([l1, 1]);
  for (const [edge, o] of edges) {
    xBox(pb, X(edge), X(o * hw), -1.4, -0.12, 0, len, DECK_STEEL); // the steel pan under the walkway (solid)
    xBox(pb, X(edge - o * 0.12), X(o * (hw + 0.12)), -0.12, 0.12, 0.1, len - 0.1, c.style === 'stone' ? '#b7aa8f' : '#c3bda9'); // walkway
    pb.box(X(o * (hw + 0.08)), 0.3, len / 2, 0.14, 0.4, len - 0.2, '#8b929c'); // kerb rail
  }
  const Y0 = 0.45;
  for (const [edge, o] of edges) {
    const l = X(edge + o * 0.4);
    if (c.style === 'stone') { // DuSable: a limestone balustrade with a darker coping
      pb.box(l, 0.55, len / 2, 0.55, 1.1, len - 0.2, '#e6d8bc');
      pb.box(l, 1.2, len / 2, 0.75, 0.2, len - 0.2, '#cdbd9c');
      for (let z = 1.5; z < len - 1; z += 10) pb.box(l, 0.75, z, 0.9, 1.5, 0.9, '#cdbd9c');
      continue;
    }
    // pony trusses deep at the trunnion and shallow where the leaves meet; through trusses under an 'L'
    const top = c.style === 'l' ? () => L_DECK.beamBottom : (z) => 6.2 - 4.8 * (z / len);
    beam(pb, [l, Y0, 0], [l, Y0, len], 0.5, steel);
    beam(pb, [l, top(0), 0], [l, top(len), len], 0.55, steel);
    const n = Math.max(3, Math.round(len / 5.5));
    for (let i = 0; i <= n; i++) {
      const z = (len * i) / n;
      beam(pb, [l, Y0, z], [l, top(z), z], 0.3, steel);
      if (i === n) break;
      const z2 = (len * (i + 1)) / n;
      if (i < n / 2) beam(pb, [l, Y0, z], [l, top(z2), z2], 0.24, steel);
      else beam(pb, [l, Y0, z2], [l, top(z), z], 0.24, steel);
    }
  }
  if (c.style === 'l' && track) {
    // the upper deck: cross girders and chords on the trusses, then each track's plate girders, ties and rails,
    // following the 'L' centreline (skewed boxes, so the line meets its fixed approach and the other leaf)
    const Yb = L_DECK.beamBottom, Yt = L_DECK.beamTop, Yg = 7.4, Ytie = 7.62, Yr = E.railTop;
    const n = Math.max(3, Math.round(len / 5.5));
    const span = c.l1 - c.l0 + 1.7;
    for (let i = 0; i <= n; i++) pb.box(X((c.l0 + c.l1) / 2), (Yb + Yt) / 2, Math.max(0.4, Math.min(len - 0.4, (len * i) / n)), span, Yt - Yb, 0.8, steel);
    for (const [edge, o] of edges) beam(pb, [X(edge + o * 0.45), Yt + 0.1, 0], [X(edge + o * 0.45), Yt + 0.1, len], 0.5, steel);
    const lat = (z) => track[0] + ((track[1] - track[0]) * z) / len;
    const skew = (la, lb, y0, y1, color) => { // a run the length of the leaf between laterals la…lb (at the trunnion)
      const d = track[1] - track[0], cs = [];
      for (let i = 0; i < 8; i++) {
        const z = i & 4 ? len : 0;
        cs.push([X((i & 1 ? lb : la) + (i & 4 ? d : 0)), i & 2 ? y1 : y0, z]);
      }
      if (mirror) for (const q of [0, 2, 4, 6]) [cs[q], cs[q + 1]] = [cs[q + 1], cs[q]]; // (keep +x on bit 0)
      pb.hexa(cs, color);
    };
    for (const off of [-E.trackOffset, E.trackOffset]) {
      const at = track[0] + off;
      for (const g of [-1, 1]) {
        skew(at + g * 1.065 - 0.185, at + g * 1.065 + 0.185, Yt, Yg, '#546a66'); // plate girders
        skew(at + g * 0.76 - 0.08, at + g * 0.76 + 0.08, Ytie, Yr, PALETTE.rail);
      }
      for (let z = 0.6; z < len; z += 1.3) pb.box(X(lat(z) + off), (Yg + Ytie) / 2, z, 2.6, Ytie - Yg, 0.45, PALETTE.tie);
    }
  }
  return pb.build().geometry;
}

/**
 * The leaf's roadway: the fine see-through steel grate (materials.js grateMaterial) every Chicago bascule carries,
 * as one quad in the leaf's frame at the deck top, with its back face for the grating seen from below once the
 * leaf stands up. Its (along, across) metres run on from the fixed span's grate (bridges.js grateRibbon: along the
 * span from its first point, across to its right), so the bars line up over the hinge.
 */
function leafGrate(c, len, mirror, hinge, dir) {
  const X = (l) => (mirror ? -l : l);
  const z0 = 0.04, z1 = len - 0.04, la = c.g0 + 0.04, lb = c.g1 - 0.04;
  const q = [[la, z0], [la, z1], [lb, z1], [lb, z0]]; // (lateral, along the leaf)
  const p = q.map(([l, z]) => [X(l), DECK_Y, z]);
  const uv = q.map(([l, z]) => [hinge + dir * z, l]);
  // which way round faces up (the mirrored leaf turns the winding over)
  const up = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) > 0;
  const top = up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], under = up ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  const pos = [], nrm = [], gr = [];
  for (const [order, ny] of [[top, 1], [under, -1]]) {
    for (const k of order) {
      pos.push(...p[k]);
      nrm.push(0, ny, 0);
      gr.push(...uv[k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('grate', new THREE.Float32BufferAttribute(gr, 2));
  return g;
}

// --- sailboats ------------------------------------------------------------------------------------
const SAILS = ['#faf7ee', '#f2ecdd', '#eef2f6'];
const HULLS = ['#f6f3ea', '#e8eef5', '#2f4f7a', '#e7d9c4'];

/** A sailboat's hull, cabin and wake; the rig comes from sailboatRig(). */
function sailboatHull(seed) {
  const rng = mulberry32(seed);
  const pb = new PartBuilder();
  const L = 16, W = 4.6;
  const stern = -L / 2, bowStart = L / 2 - 4, bowTip = L / 2 + 1.3;
  const mid = (stern + bowStart) / 2, len = bowStart - stern;
  const hull = HULLS[Math.floor(rng() * HULLS.length)];
  pb.box(0, 0.45, mid, W, 1.5, len, hull);
  const bow = [];
  for (let i = 0; i < 8; i++) {
    const front = i & 4, half = front ? 0.3 : W / 2;
    bow.push([i & 1 ? half : -half, i & 2 ? 1.2 : -0.3, front ? bowTip : bowStart]);
  }
  pb.hexa(bow, hull);
  pb.box(0, 0.14, mid, W + 0.08, 0.26, len - 0.4, '#2a3550'); // boot stripe at the waterline
  pb.box(0, 1.22, mid + 0.3, W - 0.9, 0.12, len - 1.6, '#d8b483'); // teak deck
  pb.box(0, 2.1, mid - 1.4, W - 1.5, 1.15, 4.8, '#f4f1e6'); // cabin
  pb.box(0, 2.26, mid - 1.4, W - 1.56, 0.36, 4.3, '#2b3a55'); // cabin windows
  pb.box(0, 2.72, mid - 1.4, W - 1.3, 0.12, 5.2, '#eae6da'); // cabin top
  // the V of foam trailing the stern
  const foam = '#f2fdff';
  plate(pb, [[-W / 2, 0.02, stern], [-W / 2 - 2.8, 0.02, stern - 7], [-W / 2 + 0.6, 0.02, stern], [-W / 2 + 0.6, 0.02, stern - 7]], [0, 1, 0], 0.03, foam);
  plate(pb, [[W / 2, 0.02, stern], [W / 2 + 2.8, 0.02, stern - 7], [W / 2 - 0.6, 0.02, stern], [W / 2 - 0.6, 0.02, stern - 7]], [0, 1, 0], 0.03, foam);
  return pb.build().geometry;
}

/** The rig, in its own frame with the mast foot at the origin, so it can fold to clear a low bridge. */
function sailboatRig(seed) {
  const pb = new PartBuilder();
  const sail = SAILS[seed % SAILS.length];
  const mastTop = 7.6;
  pb.box(0, mastTop / 2, 0, 0.16, mastTop, 0.16, '#e6e2d6'); // mast
  pb.box(0, 2.65, -1.2, 0.13, 0.13, 2.6, '#e6e2d6'); // boom
  // mainsail: head at the masthead, tack at the gooseneck, clew at the boom end
  plate(pb, [[0.06, mastTop - 0.35, -0.06], [0.06, 2.72, -2.5], [0.06, 2.72, -0.06], [0.06, 2.72, -0.06]], [0.05, 0, 0], 0.1, sail);
  // jib: from two thirds up the mast to the stem
  plate(pb, [[0.06, 5.7, 0.1], [0.06, 1.45, 5.5], [0.06, 1.5, 0.7], [0.06, 1.5, 0.7]], [0.05, 0, 0], 0.09, sail);
  // a pennant at the masthead
  plate(pb, [[0.05, mastTop, -0.05], [0.05, mastTop - 0.4, -1.5], [0.05, mastTop - 0.7, -0.05], [0.05, mastTop - 0.7, -0.05]], [0.04, 0, 0], 0.06, '#d8343a');
  return pb.build().geometry;
}

// --- the event ------------------------------------------------------------------------------------
/**
 * Advance one bridge's leaf cycle by dt: warn, ramp up, hold at the ramp angle, open, wait for the boats (and,
 * at the warning, for a train on an 'L' span: `e.hold`), back down with a second hold. True once it's closed.
 */
function advanceLeaf(e, dt, T) {
  e.t += dt;
  switch (e.phase) {
    case 'warn':
      if (e.t >= T.warn) {
        if (e.hold) e.t = T.warn;
        else { e.phase = 'raise'; e.t = 0; }
      }
      break;
    case 'raise':
      e.angle = T.rampTilt * smooth01(e.t / T.rampUp);
      if (e.t >= T.rampUp) { e.phase = 'rampHold'; e.t = 0; e.angle = T.rampTilt; }
      break;
    case 'rampHold':
      e.angle = T.rampTilt; // the jumpable window: the leaves stand at the stunt angle
      if (e.t >= T.rampHold) { e.phase = 'raiseUp'; e.t = 0; }
      break;
    case 'raiseUp':
      e.angle = T.rampTilt + (T.maxTilt - T.rampTilt) * smooth01(e.t / T.raise);
      if (e.t >= T.raise) { e.phase = 'open'; e.t = 0; e.angle = T.maxTilt; }
      break;
    case 'open':
      e.angle = T.maxTilt;
      if (e.cleared && (e.holdT += dt) >= T.holdAfter) { e.phase = 'lower'; e.t = 0; }
      break;
    case 'lower':
      e.angle = T.maxTilt - (T.maxTilt - T.rampTilt) * smooth01(e.t / (T.lower * 0.35));
      if (e.t >= T.lower * 0.35) { e.phase = 'lowerHold'; e.t = 0; e.angle = T.rampTilt; }
      break;
    case 'lowerHold':
      e.angle = T.rampTilt; // a second look at the ramp on the way down
      if (e.t >= T.lowerPause) { e.phase = 'lowerDown'; e.t = 0; }
      break;
    case 'lowerDown':
      e.angle = T.rampTilt * (1 - smooth01(e.t / (T.lower * 0.65)));
      if (e.t >= T.lower * 0.65) { e.angle = 0; return true; }
      break;
    default:
      break;
  }
  return false;
}

/** Is (x, z) inside a train gate's box (a span's length plus a little, across its deck)? */
export function inGate(g, x, z) {
  const dx = x - g.x0, dz = z - g.z0;
  const t = dx * g.ux + dz * g.uz, l = dx * -g.uz + dz * g.ux;
  return t >= g.t0 && t <= g.t1 && l >= g.l0 && l <= g.l1;
}

export class BridgeLift {
  constructor({ map, city, traffic, effects, player, canFire, rng = Math.random } = {}) {
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.effects = effects ?? null;
    this.player = player ?? null;
    this.canFire = canFire ?? null; // may a wave start now? (the main loop says when)
    this.avoidOf = null;
    this.stats = null;
    this.rng = rng;
    this.tuning = { ...FLOTILLA };
    const chance = numArg('flotillaChance');
    if (chance != null) this.tuning.chance = Math.max(0, Math.min(1, chance));
    const dir = params.get('flotillaDir');
    if (dir === 'in' || dir === 'out' || dir === 'random') this.tuning.direction = dir;
    const boats = numArg('flotillaBoats');
    if (boats != null) this.tuning.boats = [Math.max(1, boats), Math.max(1, boats)];

    this.group = new THREE.Group();
    this.group.name = 'sailboat-flotilla';
    this.boatGroup = new THREE.Group();
    this.boatGroup.name = 'flotilla-boats';
    this.group.add(this.boatGroup);

    this.cands = orderedBridges(map, city.decks); // geographic order, river mouth first
    this.list = this.cands.map((c) => this.make(c));
    // the two halves of a twin carriageway (State, Wabash, Michigan, Columbus, Roosevelt) lift as one bridge
    for (const e of this.list) e.group = this.list.filter((o) => o.c.name === e.c.name && Math.hypot(o.c.cx - e.c.cx, o.c.cz - e.c.cz) < 40);
    this.trains = null; // the 'L' (main.js): trains hold at Wells St and Lake St while those leaves are up

    this.wave = null; // { dir, route, boats, travel, next, hornT, fate }
    this.rollT = 0; // s of active play counted toward the real-time schedule
    this.nextRoll = 0; // s on rollT of the next probability roll
    this.lastDir = 'out'; // so the first alternate wave runs Lake-to-River ('in')
    this.startIn = FORCED ? 4 : Infinity; // s: the debug trigger
    this.splashCool = 0;
    this.air = null;
    this.wasFlying = false;
    this.clock = 0;
    if (player) {
      // the car rides the live leaves, and the river gap takes it (car.js asks these every frame)
      player.rampAt = (x, z) => this.leafAt(x, z);
      player.onWater = (x, z) => this.wet(x, z);
      player.splash = () => this.splash();
      player.rampLaunch = () => this.launch(); // off a leaf's tip into the gap: the jump's arc
    }
  }

  // --- scheduling ---------------------------------------------------------------------------------
  /**
   * Real-time probability schedule: after `gracePeriod` s of active play, one chance roll every
   * `rollInterval` s. Active play pauses while a flotilla is out or when the mode cannot fire a wave.
   */
  stepSchedule(dt) {
    if (this.wave) return; // a flotilla is already out: no roll (and the clock pauses)
    if (!this.canFire?.()) return; // not during a race or a menu
    const T = this.tuning;
    this.rollT += dt;
    if (this.rollT < T.gracePeriod || this.rollT < this.nextRoll) return;
    this.nextRoll = this.rollT + T.rollInterval;
    if (this.rng() < T.chance) this.trigger();
  }

  /** Start a wave now. `dir` = 'in' (Lake-to-River) or 'out' (River-to-Lake); default from tuning. */
  trigger(dir = null) {
    if (this.wave) return false;
    const T = this.tuning;
    let d = dir === 'in' || dir === 'out' ? dir : T.direction;
    if (d === 'random') d = this.rng() < 0.5 ? 'in' : 'out';
    else if (d === 'alternate') d = this.lastDir === 'in' ? 'out' : 'in';
    this.lastDir = d;
    return this.startWave(d);
  }

  /** The direction the next wave would take (for the inspector / the debug handle). */
  nextDirection() {
    const d = this.tuning.direction;
    if (d === 'in' || d === 'out') return d;
    if (d === 'random') return this.rng() < 0.5 ? 'in' : 'out';
    return this.lastDir === 'in' ? 'out' : 'in';
  }

  startWave(dir) {
    const T = this.tuning;
    const route = this.buildRoute(dir);
    if (!route) return false;
    // clear whatever a previous wave left behind
    this.clearWave();
    for (const e of this.list) this.resetBridge(e);
    const [b0, b1] = T.boats;
    const n = Math.max(1, Math.min(b1, b0 + Math.floor(this.rng() * (b1 - b0 + 1))));
    const boats = [];
    for (let i = 0; i < n; i++) boats.push(this.makeBoat(i, -i * T.boatGap - this.rng() * 5));
    const travel = this.list
      .map((e) => ({ e, s: arcOf(route, e.c.cx, e.c.cz).s }))
      .sort((a, b) => a.s - b.s);
    // a wave is only worth running if the flotilla really reaches the bridges
    if (!travel.length) { this.clearWave(); return false; }
    // each bridge's place in the wave (a twin carriageway's two halves are one bridge), and where it stands
    let gi = -1;
    travel.forEach((t, k) => { if (!k || !t.e.group.includes(travel[k - 1].e)) gi++; t.gi = gi; });
    const sOf = new Map(travel.map((t) => [t.e, t.s]));
    this.wave = { dir, route, boats, travel, sOf, next: 0, hornT: 0, fate: 'run', fixed: this.fixedSpans(route) };
    logEvent('spawn', 'flotilla', { dir: dir === 'in' ? 'lake→river' : 'river→lake', boats: n, dist: this.player ? Math.hypot(route.pts[route.pts.length - 1][0] - this.player.pos.x, route.pts[route.pts.length - 1][1] - this.player.pos.z) : null });
    return true;
  }

  /**
   * The line the flotilla runs: along the river channel from the mouth (out of Lake Michigan) to a little
   * way past the last lifting span, or the same line the other way for River-to-Lake.
   */
  buildRoute(dir) {
    const spine = riverSpine(this.map);
    if (!spine) return null;
    const endArc = Math.max(...this.cands.map((c) => c.s)) + 150;
    let pts = cutLine(spine, 0, endArc);
    // a little way out into Lake Michigan, so the flotilla comes in from open water (while the water allows)
    const lake = lakeCenter(this.map);
    if (lake) {
      const a = pts[0], dx = lake.x - a[0], dz = lake.z - a[1], L = Math.hypot(dx, dz) || 1;
      const ext = [];
      let prev = a;
      for (let d = 20; d <= 220; d += 20) {
        const p = [a[0] + (dx / L) * d, a[1] + (dz / L) * d];
        if (!wetLine(this.map, prev, p)) break;
        ext.unshift(p);
        prev = p;
      }
      pts = [...ext, ...pts];
    }
    // (rounded the way the tour boats' loops are, boats.js, so the flotilla's line runs true to their lanes)
    for (let k = 0; k < 2; k++) {
      const out = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    }
    const route = arcLine(pts);
    if (dir === 'out') {
      route.pts.reverse();
      const cum = [0];
      for (let i = 1; i < route.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(route.pts[i][0] - route.pts[i - 1][0], route.pts[i][1] - route.pts[i - 1][1]));
      route.cum = cum;
      route.total = cum[cum.length - 1];
    }
    return route;
  }

  /**
   * Any crossing on the route that never lifts: the boats fold their rigs to pass under it, the way a Chicago
   * sailor does for a low bridge.
   */
  fixedSpans(route) {
    const out = [];
    const liftEdges = new Set(this.cands.map((c) => c.edge));
    for (const b of this.map.bridges ?? []) {
      if (liftEdges.has(this.map.edges[b.edge])) continue;
      if (b.h != null) continue;
      const pts = b.pts ?? [];
      if (pts.length < 2) continue;
      const cx = (pts[0][0] + pts[pts.length - 1][0]) / 2, cz = (pts[0][1] + pts[pts.length - 1][1]) / 2;
      const { s, d } = arcOf(route, cx, cz);
      if (d > 28) continue;
      out.push({ s, half: Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) / 2 + 3 });
    }
    return out;
  }

  /** Take the flotilla's boats out of the scene (and free their geometry). */
  disposeBoats(w) {
    for (const b of w?.boats ?? []) {
      fleet.remove(b.ship);
      this.boatGroup.remove(b.group);
      b.group.traverse((o) => { if (o.geometry) o.geometry.dispose?.(); });
    }
    this.boatGroup.clear();
  }

  clearWave() {
    this.disposeBoats(this.wave);
    this.wave = null;
  }

  resetBridge(e) {
    if (e.c?.edge) delete e.c.edge.lifting;
    e.phase = 'closed';
    e.t = 0;
    e.angle = 0;
    e.cleared = false;
    e.holdT = 0;
    e.age = 0;
    e.bell = 0;
    this.setVisual(e);
    this.dropObstacles(e);
  }

  // --- building one crossing ----------------------------------------------------------------------
  make(c) {
    const e = {
      c, tilt: [], wall: [], posts: [], obstacles: null, lampMat: null,
      phase: 'closed', t: 0, angle: 0, cleared: false, holdT: 0, age: 0, bell: 0, blinkT: 0, hold: false,
    };
    // an 'L' bridge: trains stop short of it (train.js) while it's anything but down, and it waits for one on it
    if (c.l) {
      e.gate = { x0: c.x0, z0: c.z0, ux: c.ux, uz: c.uz, t0: -4, t1: c.len + 4, l0: c.l0 - 1, l1: c.l1 + 1, blocked: () => e.phase !== 'closed' };
    }
    const node = new THREE.Group();
    node.name = `bridge-leaves-${c.i}`;
    // (the first leaf's x runs to the span's left, the turned-round second one's to its right; an 'L' leaf's
    // tracks run from where the line crosses its trunnion to where it crosses mid-span)
    const geos = [0, 1].map((s) => leafGeom(c, c.leafLen, !s, c.l ? (s ? [c.l.lat[2], c.l.lat[1]] : [c.l.lat[0], c.l.lat[1]]) : null, this.map.elevated));
    for (const s of [0, 1]) {
      const along = c.hinge[s];
      const pivot = new THREE.Group();
      pivot.name = `bridge-leaf-${c.i}-${s}`;
      pivot.position.set(c.x0 + c.ux * along, c.deckY, c.z0 + c.uz * along);
      pivot.rotation.y = c.rot + (s ? Math.PI : 0); // local +z always runs up the leaf toward mid-river
      const tilt = new THREE.Group();
      const mesh = new THREE.Mesh(geos[s], vehicleMaterial());
      mesh.name = `bridge-leaf-mesh-${c.i}-${s}`;
      mesh.castShadow = mesh.receiveShadow = true;
      tilt.add(mesh);
      // the grated roadway, swinging with its leaf (no shadow, like the fixed spans' grate)
      const grate = new THREE.Mesh(leafGrate(c, c.leafLen, !s, c.hinge[s], s ? -1 : 1), grateMaterial(GRATE));
      grate.name = `bridge-leaf-grate-${c.i}-${s}`;
      grate.receiveShadow = true;
      tilt.add(grate);
      pivot.add(tilt);
      e.node = node;
      node.add(pivot);
      e.tilt.push(tilt);
      // a raised leaf is a wall, not a ramp: switched on once it stands up steeply
      const mid = (c.l0 + c.l1) / 2;
      const ring = rectRing(pivot.position.x - c.uz * mid, pivot.position.z + c.ux * mid, c.rot, (c.l1 - c.l0) / 2 + 0.6, 0.5);
      // (up on a viaduct, a wall only cars up on the deck feel)
      const wall = c.h > 0.5 && this.city.decks ? this.city.decks.world.addPolygon(ring, { y: c.h }) : this.city.world.addPolygon(ring);
      if (wall) wall.off = true;
      e.wall.push(wall);
    }
    this.group.add(node);

    // a red warning lamp on a post either side of the roadway at both approaches (no gate arms: the
    // lamps and the bell do the warning, and civilian traffic slows to a stop behind them). Each post stands
    // on the walkway just outside the kerb, on solid footing (never out over the river or in a bridgehouse),
    // at the height of the paving under it.
    e.lampMat = tagTier1(new THREE.MeshBasicMaterial({ color: 0x51110d })); // (the movable bridge's warning lamps: Tier 1)
    const world = this.city.world, surface = this.city.surface;
    for (const s of [0, 1]) {
      const rot = c.rot + (s ? Math.PI : 0);
      const toward = s === 0 ? 1 : -1; // toward the hinge, out along the solid approach span
      for (const l of [-1, 1]) {
        if (!c.walks[l < 0 ? 0 : 1]) continue; // (a twin's inner side: its partner's posts stand across the road)
        const lat = l * (c.hw + 0.9);
        let along = s === 0 ? c.hinge[0] - GATE_BACK : c.hinge[1] + GATE_BACK;
        const at = (a) => [c.x0 + c.ux * a - c.uz * lat, c.z0 + c.uz * a + c.ux * lat];
        for (let k = 0; k < 16 && c.h > 0.5; k++) { // up on a viaduct: on the approach span's walkway
          if (along >= 0.6 && along <= c.len - 0.6) break;
          along += toward * 0.5;
        }
        for (let k = 0; k < 16 && c.h <= 0.5; k++) {
          const [x, z] = at(along);
          const onSpan = along >= 0.5 && along <= c.len - 0.5; // the approach slab is solid all the way out
          if ((onSpan || !wetAt(this.map, x, z)) && surface.heightAt(x, z) >= SLAB_H - 0.01 && !world.hits(x, z, 0.3)) break;
          along += toward * 0.5;
        }
        const [px, pz] = at(along);
        const g = new THREE.Group();
        g.position.set(px, groundAt(px, pz) + (c.h > 0.5 ? c.h + SLAB_H : surface.heightAt(px, pz)), pz);
        g.rotation.y = rot;
        const post = new THREE.Mesh(POST_GEO, vehicleMaterial());
        post.castShadow = true;
        const lamp = new THREE.Mesh(LAMP_GEO, e.lampMat);
        lamp.position.set(0, 3.45, 0);
        g.add(post, lamp);
        this.group.add(g);
        e.posts.push(g);
      }
    }
    return e;
  }

  makeBoat(i, s) {
    const rng = mulberry32(900 + i * 131);
    const group = new THREE.Group();
    const node = new THREE.Group();
    const hull = new THREE.Mesh(sailboatHull(900 + i * 37), vehicleMaterial());
    hull.castShadow = hull.receiveShadow = true;
    const rig = new THREE.Mesh(sailboatRig(i), vehicleMaterial());
    rig.position.y = 1.24; // the mast foot on the deck
    rig.castShadow = true;
    node.add(hull, rig);
    const k = 0.85 + rng() * 0.35;
    node.scale.setScalar(k);
    group.add(node);
    group.visible = false;
    this.boatGroup.add(group);
    // on the river's fleet (boat-traffic.js), with right of way over the tours and taxis
    const ship = fleet.add({ id: `flotilla-${i}`, rank: 3, hl: 9.2 * k, hw: 2.4 * k, active: false });
    const boat = { group, node, rig, s, speed: this.tuning.boatSpeed * (0.97 + rng() * 0.05), v: this.tuning.boatSpeed, fold: 0, phase: rng() * 6, ship, off: 0 };
    ship.at = (t, out) => { // where the flotilla's line takes it next (other boats look ahead along it)
      const q = sampleRoute(this.wave.route, boat.s + boat.v * t), L = Math.hypot(q.dx, q.dz) || 1;
      out.hx = q.dx / L; out.hz = q.dz / L;
      out.x = q.x - out.hz * boat.off; out.z = q.z + out.hx * boat.off;
    };
    return boat;
  }

  // --- per frame ----------------------------------------------------------------------------------
  update(dt, player) {
    this.player = player ?? this.player;
    this.clock += dt;
    if (this.splashCool > 0) this.splashCool -= dt;
    this.stepSchedule(dt);
    if ((this.startIn -= dt) <= 0) {
      this.startIn = Infinity;
      this.trigger();
    }
    if (this.wave) this.stepWave(dt);
    for (const e of this.list) this.stepBridge(e, dt);
    if (player) this.track(player);
    this.horns(dt);
  }

  /** Move the flotilla, warn the bridge the lead boat is coming on, and retire finished bridges. */
  stepWave(dt) {
    const w = this.wave, T = this.tuning;
    let lead = -Infinity, tail = Infinity;
    // in line astern: never closer than a boat length or so to the one ahead, and nothing in the water ahead
    const order = w.boats.slice().sort((a, b) => b.s - a.s);
    order.forEach((b, i) => {
      const ahead = order[i - 1];
      let want = b.speed;
      if (ahead) want = Math.min(want, Math.max(0, ahead.v + (ahead.s - b.s - T.boatGap * 0.8) * 0.5));
      if (b.ship.active) want = fleet.limit(b.ship, want);
      b.v += Math.max(-3, Math.min(1.5, (want - b.v) * 2)) * dt;
      b.v = Math.max(0, Math.min(b.v, want + 0.3));
    });
    for (const b of w.boats) {
      b.s += b.v * dt;
      const p = sampleRoute(w.route, b.s);
      // (standing off the line to starboard to pass a boat coming the other way, then back onto it)
      const off = b.ship.active ? fleet.dodge(b.ship, b.off) : 0;
      b.off += Math.max(-1.6 * dt, Math.min(1.6 * dt, off - b.off));
      const pl = Math.hypot(p.dx, p.dz) || 1;
      p.x -= (p.dz / pl) * b.off;
      p.z += (p.dx / pl) * b.off;
      b.group.position.set(p.x, WATER_Y + Math.sin(this.clock * 1.1 + b.phase) * 0.07, p.z);
      b.group.rotation.y = Math.atan2(p.dx, p.dz);
      b.group.rotation.z = Math.sin(this.clock * 1.4 + b.phase) * 0.012;
      b.group.visible = b.s > 8 && b.s < w.route.total - 6;
      const L = Math.hypot(p.dx, p.dz) || 1;
      Object.assign(b.ship, { x: p.x, z: p.z, hx: p.dx / L, hz: p.dz / L, speed: b.v, active: b.group.visible });
      // fold the rig for a crossing that never lifts
      let folded = false;
      for (const f of w.fixed) if (Math.abs(b.s - f.s) < f.half + 10) { folded = true; break; }
      b.fold += ((folded ? -1.32 : 0) - b.fold) * Math.min(1, dt * 2.2);
      b.rig.rotation.x = b.fold;
      lead = Math.max(lead, b.s);
      tail = Math.min(tail, b.s);
    }
    // the wave walks the river in order: warn each span as the lead boat comes on, with each later
    // bridge starting slightly earlier so adjacent warning/lift triggers overlap
    while (w.next < w.travel.length) {
      const leadDist = (T.leadSeconds + T.waveOverlap * w.travel[w.next].gi) * T.boatSpeed;
      if (lead < w.travel[w.next].s - leadDist) break;
      this.warnBridge(w.travel[w.next].e);
      w.next++;
    }
    // the leaves stay up until the last boat is well past the span (past both halves of a twin, which come
    // down together)
    for (const t of w.travel) if (!t.e.cleared && t.e.group.every((m) => tail > (w.sOf.get(m) ?? t.s) + T.clearPast)) t.e.cleared = true;
    // the flotilla is away: drop the boats once the tail boat is out of the channel, and let the last
    // bridge finish its descent before the event is over
    if (w.fate === 'run' && tail > w.route.total + 24) {
      w.fate = 'away';
      this.disposeBoats(w);
      w.boats = [];
      logEvent('clear', 'flotilla', { dir: w.dir === 'in' ? 'lake→river' : 'river→lake' });
      // every span already back down? then the event is over (else the last closeBridge ends it)
      if (this.list.every((e) => e.phase === 'closed')) this.wave = null;
    }
  }

  /** The nearest lamp-ringing / leaf-moving spans to the player: the warning bells, panned by distance. */
  horns(dt) {
    if (!this.wave || this.wave.fate !== 'run') return;
    if ((this.wave.hornT -= dt) > 0) return;
    const T = this.tuning, p = this.player?.pos;
    this.wave.hornT = T.hornGap;
    if (!p || !this.audio?.sfx?.boatHorn) return;
    let d = Infinity;
    for (const b of this.wave.boats) if (b.group.visible) d = Math.min(d, Math.hypot(b.group.position.x - p.x, b.group.position.z - p.z));
    if (d < T.hornRange) this.audio.sfx.boatHorn(d);
  }

  /** Start a bridge's cycle (both halves of a twin carriageway at once, so they swing together). */
  warnBridge(e) {
    for (const m of e.group ?? [e]) this.warnOne(m, m === e);
    this.onLiftChange?.(); // (the emergency runs out work their way round it)
  }

  warnOne(e, log = true) {
    if (e.phase !== 'closed') return;
    e.phase = 'warn';
    e.t = 0;
    e.age = 0;
    e.bell = 0;
    e.cleared = false;
    e.holdT = 0;
    const c = e.c;
    // traffic brakes and queues at both bridge entrances, emergency vehicles too (the gates are scenery: the player
    // goes through); a gate stops only cars heading onto the bridge (ix, iz), never one driving off it
    e.obstacles = [0, 1].map((s) => {
      const along = s === 0 ? c.hinge[0] - GATE_BACK - 2 : c.hinge[1] + GATE_BACK + 2;
      return {
        x: c.x0 + c.ux * along, z: c.z0 + c.uz * along, ux: c.ux, uz: c.uz, ix: s ? -c.ux : c.ux, iz: s ? -c.uz : c.uz,
        hw: c.outer + 1.5, hd: 1.2, ...(c.h > 0.5 ? { y: c.h } : {}),
      };
    });
    this.traffic?.obstacles?.push(...e.obstacles);
    // nothing left standing on the leaves — but an ambulance or a chase out on it gets across first (the leaves wait)
    this.traffic?.clearEdges?.([c.edge], { keepAgile: true });
    if (c.edge) c.edge.lifting = true; // (no way over it for a run or a chase: traffic.js, ambient.js, ai-pilot.js)
    if (!log) return;
    this.ring(e);
    const p = this.player?.pos;
    logEvent('spawn', 'bridge', { street: c.edge?.name, dist: p ? Math.hypot(c.cx - p.x, c.cz - p.z) : null });
  }

  /** One bridge's cycle: warn, ramp, open, wait for the boats, ease back down. */
  stepBridge(e, dt) {
    if (e.phase === 'closed') return;
    const T = this.tuning;
    e.age += dt;
    e.blinkT += dt;
    // the bell: a ring every BELL_GAP while the leaves are still on their way up
    if (e.phase === 'warn' || e.phase === 'raise' || e.phase === 'rampHold') {
      if ((e.bell -= dt) <= 0) { e.bell = T.bellGap; this.ring(e); }
    }
    // the leaves wait for an 'L' train or an emergency vehicle already out on the span
    e.hold = e.phase === 'warn' && ((!!e.gate && this.trainOn(e.gate)) || this.sirenOn(e.c));
    if (advanceLeaf(e, dt, T)) {
      this.closeBridge(e);
      return;
    }
    this.setVisual(e);
  }

  /** Leaves, walls and warning lamps, from the current leaf angle and phase. */
  setVisual(e) {
    const a = e.angle;
    e.tilt[0].rotation.x = -a;
    e.tilt[1].rotation.x = -a;
    const walled = a > this.tuning.driveMax;
    for (const w of e.wall) if (w) w.off = !walled;
    // red lamps: flashing while the warning is up, off once the deck is back
    if (e.lampMat) {
      const active = e.phase !== 'closed';
      const on = active && (e.blinkT % 0.9) < 0.45;
      e.lampMat.color.setHex(on ? 0xff2a20 : active ? 0x3a0c09 : 0x51110d);
    }
  }

  closeBridge(e) {
    if (e.c) logEvent('clear', 'bridge', { street: e.c.edge?.name, age: Math.round(e.age) });
    if (e.c?.edge?.lifting) { delete e.c.edge.lifting; this.onLiftChange?.(); }
    e.phase = 'closed';
    e.t = 0;
    e.angle = 0;
    e.cleared = false;
    e.holdT = 0;
    this.setVisual(e);
    this.dropObstacles(e);
    // a wave whose boats are long gone ends here, once the last bridge is back down
    if (this.wave?.fate === 'away' && this.list.every((x) => x.phase === 'closed')) {
      this.wave = null;
    }
  }

  dropObstacles(e) {
    for (const o of e.obstacles ?? []) {
      const i = this.traffic?.obstacles?.indexOf(o) ?? -1;
      if (i >= 0) this.traffic.obstacles.splice(i, 1);
    }
    e.obstacles = null;
  }

  /** The warning bell, quieter the further the player is from it. */
  ring(e) {
    const p = this.player?.pos, c = e?.c;
    if (!c || !p || !this.audio?.sfx?.bridgeBell) return;
    const d = Math.hypot(c.cx - p.x, c.cz - p.z);
    if (d < 320) this.audio.sfx.bridgeBell(d);
  }

  // --- what the maps and the panels read ------------------------------------------------------------
  /** Every bridge that is warning, lifting or open right now (the minimap marks show each phase). */
  markers() {
    const out = [];
    for (const e of this.list) {
      if (e.phase === 'closed') continue;
      const c = e.c;
      const kind = e.phase === 'warn' ? 'bridgeWarn' : e.angle >= this.tuning.maxTilt - 0.02 ? 'bridgeOpen' : 'bridgeLift';
      out.push({ kind, x: c.cx, z: c.cz, street: c.edge?.name, age: e.age, phase: e.phase });
    }
    return out;
  }

  /** The flotilla's boats, for the minimap's white dots. */
  boatPositions() {
    if (!this.wave) return [];
    return this.wave.boats.filter((b) => b.group.visible).map((b) => b.group.position);
  }

  /** The event panel's marker: the bridge nearest the river or the flotilla itself. */
  marker() {
    const m = this.markers();
    return m.length ? m[0] : null;
  }

  // --- the deck the car rides ----------------------------------------------------------------------
  /**
   * The height of a live leaf at (x, z): the closed deck, the leaf's rise up its slope, or the open gap
   * between the tips (no floor at all); null anywhere off a lifting bridge.
   */
  leafAt(x, z) {
    for (const e of this.list) {
      const y = this.leafHeight(e, x, z);
      if (y != null) return y;
    }
    return null;
  }

  leafHeight(e, x, z) {
    const c = e.c;
    const dx = x - c.x0, dz = z - c.z0;
    const t = dx * c.ux + dz * c.uz; // m along the span
    if (t < c.hinge[0] || t > c.hinge[1]) return null; // the fixed approach slabs have the street surface
    const lat = dx * -c.uz + dz * c.ux;
    if (lat < c.l0 - 0.5 || lat > c.l1 + 0.5) return null;
    const base = c.deckY + DECK_Y;
    const a = e.angle;
    if (a < 0.004) return base;
    const reach = c.leafLen * Math.cos(a);
    const rise = (s) => s * Math.tan(a);
    const alongA = t - c.hinge[0], alongB = c.hinge[1] - t;
    // a smooth road-to-bridge hinge: the leaf's rise eases in over its first metre instead of stepping
    const hinge = (s) => base + rise(s) * smooth01(s / 1.1);
    const g = groundAt(x, z) + c.h + DECK_Y; // the street at the hinge: never a lip the tyres catch on
    const at = (s) => {
      const rise0 = hinge(s);
      if (s < 1.1) return g + (rise0 - base);
      return rise0;
    };
    const onA = alongA >= 0 && alongA <= reach, onB = alongB >= 0 && alongB <= reach;
    if (onA && onB) return base + Math.min(rise(alongA), rise(alongB));
    if (onA) return at(alongA);
    if (onB) return at(alongB);
    // the gap: a sliver between the tips is a crest the car rolls over; a real gap has nothing under it at all
    if (c.hinge[1] - c.hinge[0] - 2 * reach < this.tuning.minGap) return base + c.leafLen * Math.sin(a);
    return WATER_Y - 1.4;
  }

  /** t along a bridge's span (0…1) for a point on it, or null when the point is off that bridge. */
  spanT(c, x, z) {
    const dx = x - c.x0, dz = z - c.z0;
    const t = (dx * c.ux + dz * c.uz) / c.len;
    if (t < -0.02 || t > 1.02) return null;
    const lat = dx * -c.uz + dz * c.ux;
    if (lat < c.l0 - 2 || lat > c.l1 + 2) return null;
    return Math.max(0, Math.min(1, t));
  }

  /** The bridge a point is on, and where along its span. */
  spanUnder(x, z) {
    for (const e of this.list) {
      const t = this.spanT(e.c, x, z);
      if (t != null) return { e, t };
    }
    return null;
  }

  wet(x, z) {
    return (this.map.water ?? []).some((w) => inPoly(x, z, w));
  }

  // --- the 'L' trains ------------------------------------------------------------------------------
  /** The spans the 'L' crosses (Wells St, Lake St): train.js holds its trains short of them while they lift. */
  trainGates() {
    return this.list.filter((e) => e.gate).map((e) => e.gate);
  }

  /** Is an emergency vehicle or a chase (traffic.js's agile cars) out on this crossing, at its deck's level? */
  sirenOn(c) {
    for (const car of this.traffic?.cars ?? []) {
      if (!car.agile || !car.path || car.knock || Math.abs((car.elev ?? 0) - c.h) > 2) continue;
      const dx = car.pos.x - c.x0, dz = car.pos.z - c.z0;
      const t = dx * c.ux + dz * c.uz, l = dx * -c.uz + dz * c.ux;
      if (t >= -3 && t <= c.len + 3 && l >= c.l0 - 2 && l <= c.l1 + 2) return true;
    }
    return false;
  }

  /** Is a train out on this gate's span? */
  trainOn(g) {
    return (this.trains?.trains ?? []).some((tr) => tr.points.some((p) => inGate(g, p.x, p.z)));
  }

  // --- the jump ------------------------------------------------------------------------------------
  /**
   * The arc of the jump off one leaf's tip toward the other, for the leaves as they stand (`a` the near leaf,
   * `af` the far one) and a car whose wheels sit `wz` either side of its middle, flying at `vx` m/s along the
   * span. The car keeps the ramp's nose-up angle all the way across, so its rear wheels hang lowest: the arc
   * carries them over the far tip with `clearTip` to spare and sets them down a few metres down the far leaf
   * (a little further for a faster car, `boost` 0…1). Height over distance from the near tip: y = s0·x − k·x².
   * Returns { s0, k }.
   */
  jumpArc(c, a, af, wz, boost) {
    const T = this.tuning, s0 = Math.tan(a), tf = Math.tan(af);
    const gap = c.hinge[1] - c.hinge[0] - c.leafLen * (Math.cos(a) + Math.cos(af));
    const hT = c.leafLen * (Math.sin(af) - Math.sin(a)); // the far tip, over the near one
    const back = wz * Math.cos(a), drop = wz * Math.sin(a); // the rear wheels, behind and below the middle
    const kOf = (D) => { const x = gap + D + back; return (s0 * x - (hT - D * tf + drop)) / (x * x); };
    const clear = (k) => { const x = gap + back; return s0 * x - k * x * x - drop - hT; };
    const need = Math.min(T.clearTip, 0.3 + 0.05 * gap), maxD = c.leafLen * Math.cos(af) * 0.75;
    let D = 0.5;
    while (D < maxD && clear(kOf(D)) < need) D += 0.25;
    D = Math.min(maxD, D + T.landExtra * boost);
    return { s0, k: Math.max(1e-3, kOf(D)) };
  }

  /**
   * car.js asks this the moment the car runs off a leaf's tip into the open gap: the leap. It is the bridge's
   * own arc (jumpArc) rather than the raw climb, which at speed would throw the car tens of metres up. The car
   * holds its nose-up angle across, a little slower than it hit the ramp (`airSpeed`, up to `airMax`), and
   * comes down rear wheels first on the far leaf. A leaf too steep to make is a wall (`driveMax`), so the jump
   * is a matter of speed: under `makeMph` along the span the same arc comes up short, into the river.
   * Returns { vy, y, g, scale, pitch } — the climb (m/s) and height to fly from, the flight's gravity, what the
   * car's speed is cut to, and the leaf's angle under the car (its pitch, nose up < 0) — or null if the car isn't
   * over a lifting span's gap.
   */
  launch() {
    const p = this.player;
    const hit = p && this.spanUnder(p.pos.x, p.pos.z);
    if (!hit) return null;
    const e = hit.e, c = e.c, T = this.tuning, a = e.angle;
    if (a < 0.02) return null;
    const along = p.vel.x * c.ux + p.vel.y * c.uz; // m/s along the span (+ toward its far end)
    const dir = along < 0 ? -1 : 1, vs = Math.abs(along);
    const vMake = T.makeMph / 2.237, vTop = Math.max(vMake + 1, p.phys?.maxSpeed ?? 44);
    const air = (v) => Math.min(T.airMax, v * T.airSpeed); // the leap is a little slower than the run-up
    const vx = air(vs), vm = air(Math.max(vs, vMake));
    const wz = p.model?.wheelZ ?? 1.5;
    // the far leaf may still be moving: plan for where it will be when the car comes down on it
    const boost = Math.max(0, Math.min(1, (vs - vMake) / (vTop - vMake)));
    let arc = this.jumpArc(c, a, a, wz, boost);
    for (let i = 0; i < 2; i++) {
      const reach = c.leafLen * Math.cos(a), gap = c.hinge[1] - c.hinge[0] - 2 * reach;
      arc = this.jumpArc(c, a, this.angleAfter(e, (gap + 6) / vm), wz, boost);
    }
    // (a car short of the make speed flies a heavier arc than the barely-made one: shorter, into the river)
    const short = vs < vMake ? (vMake / Math.max(1, vs)) ** 2 : 1;
    const g = Math.max(9.81, 2 * arc.k * vm * vm * short), k = vx > 0.5 ? g / (2 * vx * vx) : arc.k;
    // from the tip itself (the car is already up to a frame past it): the same arc at any frame rate
    const reach = c.leafLen * Math.cos(a);
    const tip = dir > 0 ? c.hinge[0] + reach : c.hinge[1] - reach;
    const past = Math.max(0, ((p.pos.x - c.x0) * c.ux + (p.pos.z - c.z0) * c.uz - tip) * dir);
    const y = c.deckY + DECK_Y + c.leafLen * Math.sin(a) + arc.s0 * past - k * past * past;
    const up = (Math.sin(p.heading) * c.ux + Math.cos(p.heading) * c.uz) * dir; // (the nose points up the leaf)
    return { vy: vx * (arc.s0 - 2 * k * past), y, g, scale: vs > 0.5 ? vx / vs : 1, pitch: -Math.atan(arc.s0 * up) };
  }

  /** The leaf angle `secs` from now (the cycle run ahead on a copy, boats clearing as they are now). */
  angleAfter(e, secs) {
    if (e.phase === 'closed') return 0;
    const st = { phase: e.phase, t: e.t, angle: e.angle, cleared: e.cleared, holdT: e.holdT, hold: e.hold };
    for (let k = 0; k < secs; k += 0.05) if (advanceLeaf(st, Math.min(0.05, secs - k), this.tuning)) return 0;
    return st.angle;
  }

  /** Watch for the car leaving a leaf and coming down: a landing across the span is a jump. */
  track(player) {
    const flying = !!player.flying;
    if (flying && !this.wasFlying) {
      const hit = this.spanUnder(player.pos.x, player.pos.z);
      this.air = hit && hit.t > 0.02 && hit.t < 0.98 ? { c: hit.e.c, side: hit.t < 0.5 ? 0 : 1 } : null;
    } else if (!flying && this.wasFlying && this.air) {
      const t = this.spanT(this.air.c, player.pos.x, player.pos.z);
      const made = t == null ? false : this.air.side === 0 ? t > 0.5 : t < 0.5;
      if (made) this.stats?.markBridgeJump?.(); // Free Drive's Bridge jumps stat
      this.air = null;
    }
    this.wasFlying = flying;
  }

  /** The car is going into the river: a splash, then back on the road on the bank it jumped from. */
  splash() {
    if (this.splashCool > 0) return;
    this.splashCool = 2.5;
    const player = this.player;
    const x = player.pos.x, z = player.pos.z;
    this.audio?.sfx?.splash?.();
    for (let i = 0; i < 16; i++) { // spray thrown up where it went in
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.35, sp = 2.5 + Math.random() * 5;
      this.effects?.smoke?.spawn(
        x + Math.cos(a) * 1.3, WATER_Y + 0.7, z + Math.sin(a) * 1.3,
        Math.cos(a) * sp, 4 + Math.random() * 7, Math.sin(a) * sp, 0.8 + Math.random() * 0.9
      );
    }
    const c = this.air?.c ?? this.spanUnder(x, z)?.e.c;
    const side = this.air?.side ?? (c ? (this.spanT(c, x, z) ?? 0.5) < 0.5 ? 0 : 1 : null);
    this.air = null;
    if (!c || side == null) {
      player.resetToRoad(this.map);
      return;
    }
    // the road by the river, on the bank the car came from, facing the bridge again
    const heading = side === 0 ? Math.atan2(c.ux, c.uz) : Math.atan2(-c.ux, -c.uz);
    const along = side === 0 ? c.hinge[0] - 9 : c.hinge[1] + 9;
    player.placeOnRoad(this.map, c.x0 + c.ux * along, c.z0 + c.uz * along, heading);
  }
}

/** A point along a route, with the direction of travel there. */
function sampleRoute(route, s) {
  const { pts, cum, total } = route;
  const t = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < t) i++;
  const seg = Math.max(1e-6, cum[i] - cum[i - 1]);
  const k = (t - cum[i - 1]) / seg;
  const a = pts[i - 1], b = pts[Math.min(i, pts.length - 1)];
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dz: b[1] - a[1] };
}
