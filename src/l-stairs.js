// l-stairs.js — the stairs up to the 'L' platforms. Each station's side platform gets a stair off one of its ends where
// the sidewalk below has the room: a landing at deck height carries on from the platform's end out over the kerb, and
// two flights of 22 open steel steps (with a landing between them, 4 m up) run down along the kerb side of the
// sidewalk, in line with the street, away from the station — the way the Loop's stairs do. Steel stringers, handrails
// and posts in the structure's colours, concrete treads. Solid (cars and walkers go round it); only where its whole
// footprint is clear sidewalk (no column, pylon, lamp or café in the way, and room left beside it to walk past).
//
// Returns each stair's anchors for the riders (sidewalk-crowd.js): the path up from the sidewalk to the platform, and
// a spot under the canopy where they wait for a train.
import * as THREE from 'three';
import { PALETTE } from './materials.js';
import { SLAB_H } from './mapData.js';

const STEEL = '#546a66', STEEL_DARK = '#43554f', TREAD = '#bdb6a8'; // (the structure's steel: city.js L_STEEL)
const DECK = 8.045; // the platforms' top (city.js: a 1.05 m slab centred at 7.52)
const HALF = 30; // a platform's half length (m)
const PLAT_L = 5.2; // a platform's middle, out from the track's centreline
const SW = 1.5; // a flight's width
const N = 22, RISE = (DECK - SLAB_H) / (2 * N), RUN = 0.28, FLIGHT = N * RUN, MID = 1.6; // two flights, a landing between
const A_TOP = HALF + 3; // where the first flight starts down (past the platform's end, after the top landing)

export function buildLStairs(ctx) {
  const { map, B, world, onSidewalk } = ctx, out = [];
  const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  // a straight member from p to q (local [a, l, y] → world): a box w × h across it, along it
  const member = (at, p, q, w, h, color) => {
    const [x0, z0] = at(p[0], p[1]), [x1, z1] = at(q[0], q[1]);
    _a.set(x0, p[2], z0); _b.set(x1, q[2], z1);
    const len = _a.distanceTo(_b), g = new THREE.BoxGeometry(w, h, len);
    _m.lookAt(_b, _a, UP).setPosition((x0 + x1) / 2, (p[2] + q[2]) / 2, (z0 + z1) / 2);
    B.geometry(g, _m, color);
    g.dispose();
  };
  for (const st of map.elevated?.stations ?? []) {
    const ux = st.dx, uz = st.dz, rx = -uz, rz = ux, rot = Math.atan2(ux, uz);
    const at = (a, l) => [st.x + ux * a + rx * l, st.z + uz * a + rz * l];
    for (const s of [1, -1]) { // each side's platform: at most one stair, off whichever end has the room
      for (const e of [1, -1]) {
        // the sidewalk's kerb out here (the first sidewalk going out from the track), the stair just inside it
        let kerb = null;
        for (let l = 6.8; l <= 14 && kerb == null; l += 0.25) { const [x, z] = at(e * (A_TOP + 3), s * l); if (onSidewalk(x, z, 0.2)) kerb = l; }
        if (kerb == null) continue;
        const lc = kerb + 0.3 + SW / 2; // the flights' middle (m out from the track)
        const a0 = A_TOP, a1 = A_TOP + 2 * FLIGHT + MID + 0.2;
        let ok = true;
        for (let a = a0; a <= a1 && ok; a += 0.7) {
          for (let l = lc - SW / 2 - 0.05; l <= lc + SW / 2 + 0.05 && ok; l += 0.5) { const [x, z] = at(e * a, s * l); ok = onSidewalk(x, z, 0.2); }
          const [px, pz] = at(e * a, s * (lc + SW / 2 + 1.1)); // (room beside it to walk past)
          if (ok && !onSidewalk(px, pz, 0.35)) ok = false;
        }
        for (const a of [HALF + 0.3, A_TOP - 0.3]) { const [x, z] = at(e * a, s * (lc + SW / 2 - 0.15)); if (ok && !onSidewalk(x, z, 0.2)) ok = false; } // (the top landing's posts)
        if (!ok) continue;
        build(B, world, at, rot, s, e, lc, member);
        // the riders' anchors (local a, l → world; y above the ground): up = from the sidewalk to the platform
        const W = (a, l, y) => { const [x, z] = at(e * a, s * l); return { x, z, y }; };
        // (riders keep right: going up they head back towards the station, −e along it, so their right is −e·s out from the track)
        const upLane = lc - 0.35 * e * s, downLane = lc + 0.35 * e * s;
        out.push({
          station: st.name, side: s, end: e,
          foot: W(a1 + 1.4, upLane, null),
          up: [W(a1, upLane, SLAB_H), W(A_TOP + FLIGHT + MID, upLane, SLAB_H + N * RISE), W(A_TOP + FLIGHT, upLane, SLAB_H + N * RISE), W(A_TOP, upLane, DECK),
            W(HALF + 0.6, PLAT_L + 0.4, DECK), W(16, PLAT_L + 0.3, DECK)],
          down: [W(HALF + 0.6, PLAT_L - 0.2, DECK), W(A_TOP, downLane, DECK), W(A_TOP + FLIGHT, downLane, SLAB_H + N * RISE), W(A_TOP + FLIGHT + MID, downLane, SLAB_H + N * RISE),
            W(a1, downLane, SLAB_H), W(a1 + 1.6, downLane, null)],
          platform: W(16, PLAT_L, DECK), // (under the canopy: where riders wait, and come from)
        });
        break;
      }
    }
  }
  return out;
}

/** One stair (side s, end e; its flights' middle lc m out from the track): steel and concrete into the static city. */
function build(B, world, at, rot, s, e, lc, member) {
  const P = (a, l, y) => [e * a, s * l, y]; // (member's local points)
  const yMid = SLAB_H + N * RISE, o = lc + SW / 2, inn = lc - SW / 2;
  // the top landing: the platform carried on past its end, out over the kerb to the stair, at deck height
  {
    const lIn = PLAT_L - 1.5, aMid = (HALF + A_TOP) / 2;
    const [cx, cz] = at(e * aMid, s * (lIn + o) / 2);
    B.obox(cx, DECK - 0.15, cz, o - lIn, 0.3, A_TOP - HALF, rot, PALETTE.platform);
    // its railing: round the outside and along the far end (open to the platform and the stair)
    member(at, P(HALF, o - 0.05, DECK + 1.0), P(A_TOP, o - 0.05, DECK + 1.0), 0.05, 0.05, STEEL);
    member(at, P(HALF, lIn + 0.05, DECK + 1.0), P(A_TOP + 0.05, lIn + 0.05, DECK + 1.0), 0.05, 0.05, STEEL);
    member(at, P(A_TOP + 0.05, lIn + 0.05, DECK + 1.0), P(A_TOP + 0.05, inn, DECK + 1.0), 0.05, 0.05, STEEL);
    for (const a of [HALF + 0.3, A_TOP - 0.3]) { // posts down to the sidewalk under its outer edge
      const [px, pz] = at(e * a, s * (o - 0.15));
      B.box(px - 0.09, SLAB_H, pz - 0.09, px + 0.09, DECK - 0.3, pz + 0.09, STEEL_DARK);
      world.addCircle(px, pz, 0.25);
    }
  }
  // the flights and the landing between them
  const flight = (aTop, yTop) => {
    for (let i = 0; i < N; i++) { // open steel stairs: concrete treads between the stringers
      const a = aTop + RUN * (i + 0.5), y = yTop - RISE * (i + 1);
      const [cx, cz] = at(e * a, s * lc);
      B.obox(cx, y - 0.04, cz, SW - 0.16, 0.08, RUN + 0.02, rot, TREAD, { cast: false });
    }
    const aBot = aTop + FLIGHT, yBot = yTop - N * RISE;
    for (const l of [inn + 0.04, o - 0.04]) {
      member(at, P(aTop, l, yTop - 0.2), P(aBot, l, yBot - 0.2), 0.08, 0.32, STEEL); // stringer
      member(at, P(aTop, l, yTop + 0.95), P(aBot, l, yBot + 0.95), 0.05, 0.05, STEEL); // handrail
      for (let k = 0; k <= 3; k++) { const a = aTop + (FLIGHT * k) / 3, y = yTop - (N * RISE * k) / 3; member(at, P(a, l, y - 0.05), P(a, l, y + 0.95), 0.04, 0.04, STEEL); } // balusters
    }
  };
  flight(A_TOP, DECK);
  const aL = A_TOP + FLIGHT, [lx, lz] = at(e * (aL + MID / 2), s * lc);
  B.obox(lx, yMid - 0.1, lz, SW, 0.2, MID, rot, PALETTE.platform);
  for (const l of [inn + 0.04, o - 0.04]) member(at, P(aL, l, yMid + 0.95), P(aL + MID, l, yMid + 0.95), 0.05, 0.05, STEEL);
  for (const l of [inn + 0.1, o - 0.1]) { const [px, pz] = at(e * (aL + MID / 2), s * l); B.box(px - 0.08, SLAB_H, pz - 0.08, px + 0.08, yMid - 0.2, pz + 0.08, STEEL_DARK); }
  flight(aL + MID, yMid);
  // solid: the stair's footprint on the sidewalk
  const a1 = A_TOP + 2 * FLIGHT + MID + 0.2;
  world.addPolygon([at(e * A_TOP, s * (inn - 0.05)), at(e * a1, s * (inn - 0.05)), at(e * a1, s * (o + 0.05)), at(e * A_TOP, s * (o + 0.05))]);
}
