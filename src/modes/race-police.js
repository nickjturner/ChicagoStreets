// race-police.js — Street Race's police, escalating with the player's Chicago Rank (race.js's RANK), so the heat
// is the same on a reload and drops when the player slips down the ladder. Every course inside the tiers has
// squad cars stationed at the curb at points along it, facing the way the race runs, lights going. Where, isn't
// shown: a squad car only comes up on the maps once it's after you, and the only words on screen are a police
// hit, SHOOK OFF THE POLICE and BUSTED.
//   #25–#16: no police at all — no stations, no chases, no roadblocks.
//   #15–#6:  single cruisers at two spots along the course; one at a time comes after you (the pursuit cap),
//            and two police hits bust you (the first only scares you).
//   #5–#1:   pairs of cruisers at two spots, up to two after you at once, and 1–2 roadblocks 150–220 m up the
//            ideal line from the last checkpoint and the finish — plus the same two-tier hit: the first hit
//            scares, the second busts.
// A station's siren starts and it comes after you when a racer passes within TRIGGER m — up to the cap, so a
// pair comes together when there's room and the rest stay idle. A pair stands well apart at the kerb and pulls
// out one at a time — the front car first, its mate a beat later — so they never start into each other. It drives with purpose (ai-pilot.js): no lanes,
// no rules — straight at where you'll be whenever it has a clear run, across sidewalks and plazas and the wrong
// way down one-ways, otherwise the quickest way round the block, ramming you. Two police hits bust you: the
// first only scares you (sparks, a hard jolt, the tail steps out — car.kick), the second spins you out. Held
// under ~15 mph by a cruiser for PIN_T s and it's a bust too (#5–#1, where you can be boxed in). A roadblock
// is the cruisers standing square across the street and spread evenly kerb to kerb — the width sets how many — with
// a line of blue sawhorses along just in front of them, all the same length and set out roughly, so they lap and
// gap a little. Every cruiser's lightbar runs red / blue (ambient.js), the sawhorses scatter on contact, the
// cruisers stay solid, and the race's own AI rivals see and brake for the lot of them like any other parked car.
// A pursuer that closes on you does not queue behind you: inside ~14 m it commits to a ram or a PIT at a rear
// quarter panel (or a side-swipe when it is already alongside, #5–#1), carrying 5–10 mph of closing speed
// through the contact, then drops back 1–2 car lengths for ~2.8 s before it sets up the next one. On the way in
// it brakes for the contact rather than arriving flat out, and once it is committed its speed is capped at
// yours plus the surge, so it always makes ground on you and never blows past a slow car. The tow-rope tether
// (tow-rope.js), its elastic catch-up floor and the PIT/ramming strike cycle belong ONLY to the lead pursuing
// cop — the hunting cruiser nearest you. Inside 6 m it is left alone, from 6 m to 18 m back it is blended up
// to 1.05× your own speed (lights, sirens and the PIT setup stay in the lower frame), and past 18 m it is
// pulled at up to 1.34× until it is back on that boundary. More than 45 m back AND out of shot it may ignore
// the one-way signs until it closes to 35 m, and a breakaway (your NOS, a clean corner exit, a rival's or a
// cruiser's own crash) pauses the catch-up for a few seconds. Any second pursuer chases on base pursuit pace
// with no tow-rope and no strike cycle. Target lock is preserved: a stopped or nearby player is never lost.
import * as THREE from 'three';
import { buildCarModel, PartBuilder } from '../car.js';
import { vehicleMaterial } from '../materials.js';
import { groundAt } from '../terrain.js';
import { Polyline, angleDiff } from '../path.js';
import { TOW, TowRope } from '../tow-rope.js';

// --- tuning ------------------------------------------------------------------------------------------------
const CFG = {
  trigger: 42, // m behind a stationed cruiser that it comes out (or passes alongside)
  triggerAhead: 4, // m past the station that still counts as alongside
  triggerWidth: 18, // m lateral activation window either side of the station's street
  launchSpeed: 32, // m/s immediate forward shove off the kerb on launch
  ambushAhead: 50, // m downstream along the race route spline it aims for out of the station
  recycle: 165, // m behind the player that a pursuer is dropped to free a slot for the next station
  pace: 1.06, // a pursuer's top speed, as a share of your car's own (a marginal advantage: it closes on straights)
  farPace: 1.25, // the hard ceiling on that: a cruiser never runs more than this share of your own top speed
  towFloor: 8, // m/s: the pace the tow-rope is measured against while you are stopped (a pursuit never stalls)
  accel: 24, // m/s² a cruiser pulls at (it was 19: it reaches highway speed in a few seconds now)
  launch: { mul: 1.4, time: 3.5 }, // pursuit launch: this share of its pull, for this long off the stakeout
  turn: 21, // m/s it takes corners at
  hitMin: 2, // m/s of closing speed that counts as a hit (a scrape doesn't)
  giveUp: 320, // m: further back than this, it gives up
  lostT: 7, // s well back (lostD) and out of sight: it gives up
  lostD: 140,
  gap: 150, // m at least between two stations
  lead: 1.2, // s: a pursuer heads for the junction you'll be at about this far ahead
  pairGap: 13.5, // m between the two cars of a stationed pair, nose to tail at the kerb (room to pull out clear of each other)
  pairDelay: 1.4, // s the second car of a pair waits at the kerb before it follows the first out
  pinSpeed: 6.7, // m/s (≈15 mph): held under this by a cruiser, the pin clock runs
  pinTime: 2.5, // s pinned and it's a bust
  pinRange: 9, // m a hunting cruiser must be within to count as pinning you
  startClear: 75, // m: no police station, pursuer or roadblock spawns within this of the race start line
  // The rank tiers, best first: every rank at or better than `from` gets this heat. #1–#5 is the top tier.
  ranks: [
    { from: 5, stations: 4, pairs: true, active: 2, blocks: 2, hits: 2 }, // paired cruisers, 2 chasing, roadblocks
    { from: 15, stations: 2, pairs: false, active: 1, blocks: 0, hits: 2 }, // single cruisers, 1 chasing
    { from: 25, stations: 0, pairs: false, active: 0, blocks: 0, hits: 2 }, // no police at all
  ],
};
// Pursuit handling: the faster a cruiser runs, the harder it leans on its brakes, steering and side grip, so
// it holds a tight line through a city turn instead of ploughing wide. Each figure is the extra share added
// at `span` m/s (0 at `from` m/s): grounded as a chase-spec car getting more out of its tyres and brakes.
const PURSUIT = {
  from: 8, // m/s: the scaling starts here
  span: 34, // m/s: … and is fully in by this speed
  brake: 0.3, // extra share of braking force
  grip: 0.35, // extra share of lateral grip
  steer: 0.25, // extra share of steering torque
  damp: 0.5, // extra anti-fishtail damping of a sideways slide
  look: 0.2, // extra m of lookahead for every m/s (it turns in earlier the quicker it runs)
  flank: 3.0, // m off your line the second cruiser of a pair runs, so the pair straddles you
};
// The strike: a pursuer's deliberate ram / PIT, and the cooldown after it lands one.
const STRIKE = {
  range: 14, // m: a pursuer this close commits to a strike
  reach: 22, // m: still committed this far out (it never abandons a strike half-way)
  surge: [2.6, 4.5], // m/s over your speed (≈6–10 mph) held through the contact
  brake: 24, // m/s² it plans its approach on: it is down to your speed plus the surge by the time it commits
  quarter: 0.55, // share of your car's half-width out to the rear quarter panel it aims at
  back: 0.55, // share of your car's half-length back from centre: the rear quarter, not the boot lid
  swipe: 5, // ranks #5 and better: a cruiser alongside you side-swipes instead
  flank: 3.2, // m alongside you that counts as flanked (a side-swipe)
  cooldown: 2.8, // s it drops back after landing a hit (2.5–3 s)
  dropBack: 9, // m behind you it settles at during that cooldown (1–2 car lengths)
  standOff: 6, // m/s it gives away while dropping back
};
// Roadblocks (#5–#1): 150–220 m up the ideal line from a late gate, on a straight, shared out evenly across it,
// or further up the route when the course has no straight that close; never on the launch corridor by the grid.
const BLOCK = {
  lead: [150, 220], // m ahead of the gate it guards
  farLead: 420, // m: when no 150–220 m straight fits, search further back up the route before giving up
  straight: 60, // m of straight road needed before it (never round a blind turn into it)
  turn: 0.3, // rad: the most the road may bend over that approach and a little beyond
  carW: 2.05, // m: a cruiser's width
  cars: 5, // cruisers across the street at most
  slot: 2.0, // m of street aimed at between two cruisers, so the width sets how many there are
  gapMin: 4.5, // m: guaranteed clear gap between parked cruisers (filled only with breakable sawhorses)
  gapMax: 5.7, // m: cap on the blast gap when the street is wider
  kerbPad: 0.3, // m: total kerb clearance needed for the across-road cluster layout
  kerbOverhang: 2.8, // m per side: how far an angled cruiser may overhang the kerb to keep the gap open
  angleMin: 45, // deg: every roadblock cruiser sits strictly inside 45–90 off the road's forward direction
  angleMax: 90,
  cruiserPad: 0.15, // m between two angled cruisers in the same cluster
  fallbackMin: 35, // m: if no 150–220 m spot fits, fall back to a closer straight street before the gate
  horses: 10, // sawhorses across the street at most (destructible)
  horseW: 2.4, // m: every sawhorse is cut to the same length
  face: 3.0, // m in front of the cruisers where the sawhorses stand
  clear: 2.6, // m the middle of the road must be clear of buildings, for the block to fit
  junction: 16, // m: keep it clear of a junction's mouth at either end
  tries: 20, // leads tried between the nearest and furthest, before that gate is given up
  minW: 10, // m: a road at least this wide, so a cruiser and a sawhorse both fit
};
// Where along the course each station sits (shares of its length): kept to the middles of the legs, clear of
// the checkpoint (about halfway) and the run into a gate.
const SPREAD = { solo: [0.47, 0.82], pair: [0.26, 0.64] };

/**
 * The police for a Chicago Rank (#25 … #1): the cruisers stationed along the course, whether they are stationed
 * in pairs, the most that may be after you at once, the roadblocks, and the police hits that bust you (two, all
 * the way: the first only scares you). The tiers themselves are CFG.ranks.
 */
export const policeFor = (rank) => {
  const r = Math.max(1, Math.min(CFG.ranks[CFG.ranks.length - 1].from, Math.round(rank) || 25));
  const tier = CFG.ranks.find((t) => r <= t.from) ?? CFG.ranks[CFG.ranks.length - 1];
  return { rank: r, stations: tier.stations, pairs: tier.pairs, active: tier.active, blocks: tier.blocks, hits: tier.hits };
};

export class RacePolice {
  constructor({ traffic, player, hud, rig, input, distancesTo, pilot, strike = null, tow = null }) {
    Object.assign(this, { traffic, player, hud, rig, input, distancesTo, pilot });
    this.debris = []; // tumbling sawhorse pieces (break-and-scatter physics)
    this.startLine = null; // course.startLinePos: the 75 m police exclusion zone is measured from here
    this.startNode = null;
    this.strikeCfg = { ...STRIKE, ...(strike ?? {}) }; // (tuned per session if a mode passes its own)
    this.tow = tow ?? new TowRope(); // (the race hands over its own, so a breakaway frees you of the cruisers too)
    this.playerRem = null; // m: your remaining road distance to the goal the pursuit is running to
    this.cops = [];
    this.blocks = []; // roadblocks: { cars, horses, gapW, gapCenter }
    if (this.pilot) this.pilot.roadblocks = this.blocks;
    this.stations = []; // where the cruisers are stationed (for spacing roadblocks)
    this.limit = 2; // police hits that bust you
    this.cap = 0; // the active pursuit cap
    this.cfg = policeFor(25);
    this.hits = 0;
    this.pinT = 0; // s held under ~15 mph by a cruiser
    this.started = false; // the race has been under way (so a finish can take the roadblocks away)
    this.busted = false;
    this.locked = false; // we hold the controls (a bust)
    this.racing = false;
    this.goal = null; // { node, dist }: shortest road distances to the junction ahead of the player
    this.goalClock = 0;
    this.cool = 0;
    this.route = null; // the race's baked Out-and-Back spline (for the forward ambush target)
    this.lightbar = null; // (main.js: ambient.js's flashing lightbar)
  }

  /** Station the rank's squad cars along the course's route (course.steps), and the top tier's roadblocks. */
  setup(course, rank) {
    this.clear();
    const cfg = (this.cfg = policeFor(rank));
    this.limit = cfg.hits;
    this.cap = cfg.active;
    this.course = course;
    this.route = course?.racerRoute ?? null;
    if (!cfg.stations || !course?.steps?.length) return;
    const T = this.traffic, total = course.routeLen, a = {};
    const start = course.start.node, gates = [...course.checks.map((c) => c.node), course.fin.at ?? course.fin.node];
    this.startNode = { x: start.x, z: start.z };
    const sl = course.startLinePos ?? { x: start.x, z: start.z };
    this.startLine = { x: sl.x, z: sl.z };
    const spots = [];
    for (const share of SPREAD[cfg.pairs ? 'pair' : 'solo']) {
      const want = total * share;
      const mid = (st) => Math.abs(st.s0 + st.d.edge.len / 2 - want);
      const order = course.steps.slice().sort((p, q) => mid(p) - mid(q));
      for (const st of order.slice(0, 16)) {
        const { edge: e, dir } = st.d;
        if (e.len < 55 || e.closed || this.pilot.rails.has(e)) continue; // a proper block, not a bridge, a raised road or a trench
        const lanes = T.lanesFor(e), lane = lanes.length - 1, path = T.lanePath(e, dir, lane); // the curb lane
        if (path.length < 40) continue;
        const s = Math.max(16, Math.min(path.length - 22, want - st.s0));
        path.sample(s, a);
        if (!this.clearStart(a.x, a.z, st.s0 + s)) continue; // strict >= 75 m exclusion around the start line
        if (Math.hypot(a.x - start.x, a.z - start.z) < 170) continue; // not in sight of the grid
        if (gates.some((g) => Math.hypot(a.x - g.x, a.z - g.z) < 110)) continue; // the run into a gate stays clear
        if (spots.some((p) => Math.hypot(a.x - p.x, a.z - p.z) < CFG.gap)) continue;
        if (T.wallDist?.(a.x, a.z) < 30) continue;
        const arc = this.routeArc(a.x, a.z, st.s0 + s, 60);
        spots.push({ x: a.x, z: a.z, edge: e, dir, lane, s, arc });
        break;
      }
    }
    this.stations = spots;
    for (const p of spots) {
      const lead = this.station(p);
      if (!lead || !cfg.pairs) continue;
      const mate = this.station({ ...p, s: Math.max(8, p.s - CFG.pairGap), arc: Math.max(0, (p.arc ?? 0) - CFG.pairGap) }); // (a pair: the front car goes first, its mate a beat later)
      if (mate) { lead.mate = mate; mate.mate = lead; }
    }
    if (cfg.blocks) this.buildBlocks(course, cfg.blocks);
  }

  /** True when (x,z) is outside the 75 m race-start exclusion zone (by position and route arc length). */
  clearStart(x, z, s = null) {
    if (s != null && s < CFG.startClear) return false;
    for (const p of [this.startLine, this.startNode]) {
      if (p && Math.hypot(x - p.x, z - p.z) < CFG.startClear) return false;
    }
    return true;
  }

  /** A squad car pulled in at the curb, lights going, waiting. */
  station(p) {
    const T = this.traffic;
    const car = T.addAmbientVehicle('police', '#1b1c22', null, {
      at: { edge: p.edge, dir: p.dir, lane: p.lane, s: p.s }, speed: 0, cruise: this.top(), accel: CFG.accel, mass: 1.6,
      racer: true, cop: true, hold: true, hunting: false, brakeRate: 30, turnV: CFG.turn, baseTurn: CFG.turn, wander: 0, goal: null,
      siren: 'wail', sirenOn: false, chased: true,
      pursuit: { ...PURSUIT }, launch: 0, launchMul: CFG.launch.mul, flank: 0, // (the chase setup: see PURSUIT)
    });
    if (!car) return null;
    this.lightbar?.(car.model, 'police');
    this.pilot.attach(car, (c) => this.aim(c)); // (it drives free once it's after you)
    // in at the curb, clear of the traffic going by (its lane is where it pulls out to)
    const off = Math.max(0, p.edge.w / 2 - 1.15 - T.lanesFor(p.edge)[p.lane]);
    car.bump.x = -car.pos.dz * off;
    car.bump.z = car.pos.dx * off;
    T.place(car);
    car.pos.x += car.bump.x; // (the traffic sees where it really sits)
    car.pos.z += car.bump.z;
    car.stationFwd = { x: car.pos.dx, z: car.pos.dz }; // downstream road tangent it faces at the kerb
    car.stationArc = p.arc ?? this.routeArc(car.pos.x, car.pos.z, null, 0);
    car.ambush = false;
    this.cops.push(car);
    return car;
  }

  /** Nearest arc length on the race route spline to (x, z), searched around `hint` (or the whole line). */
  routeArc(x, z, hint = null, span = 80) {
    const L = this.route?.line;
    if (!L) return hint ?? 0;
    const lo = hint == null ? 0 : Math.max(0, hint - span);
    const hi = hint == null ? L.length : Math.min(L.length, hint + span);
    let best = hint ?? 0, bd = Infinity;
    for (let q = lo; q <= hi; q += 2) {
      L.sample(q, _p);
      const d = (_p.x - x) ** 2 + (_p.z - z) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  // --- roadblocks (#5–#1) ------------------------------------------------------------------------------------
  /**
   * #5–#1: 1–2 roadblocks, each up the ideal (GPS) line 150–220 m from the last checkpoint and the finish, on a
   * straight. As many as the course fits.
   */
  buildBlocks(course, want) {
    const line = new Polyline((course.line ?? []).flat());
    if (line.length < 260) return;
    // The turnaround sits halfway round an out-and-back line and the finish sits back at the start, so
    // read the turnaround on the outbound pass and the finish on the last (return) pass of the line.
    const gates = [
      { node: course.checks[course.checks.length - 1]?.node, preferEnd: false },
      { node: course.fin.node, preferEnd: true },
    ].filter((g) => g.node);
    const used = [];
    let placed = 0;
    for (const gate of gates) {
      if (placed >= want) break;
      const sg = this.lineS(line, gate.node.x, gate.node.z, gate.preferEnd);
      if (sg == null) continue;
      const leads = [];
      for (let i = 0; i < BLOCK.tries; i++) leads.push(BLOCK.lead[0] + ((BLOCK.lead[1] - BLOCK.lead[0]) * i) / Math.max(1, BLOCK.tries - 1));
      for (let d = BLOCK.lead[0] - 5; d >= BLOCK.fallbackMin; d -= 4) leads.push(d); // closer fallback for tight routes
      for (let d = BLOCK.lead[1] + 4; d <= BLOCK.farLead; d += 4) leads.push(d); // further back up the route
      for (const lead of leads) { // (from nearest the gate back to furthest, so the first fit wins)
        const s = sg - lead;
        if (s < Math.max(90, CFG.startClear) || used.some((u) => Math.abs(u - s) < 130)) continue;
        const spot = this.blockSpot(course, line, s);
        if (!spot) continue;
        if (!this.buildBlock(spot)) continue;
        used.push(s);
        placed++;
        break;
      }
    }
    if (this.pilot) this.pilot.roadblocks = this.blocks;
  }

  /** Arc length of the point of the course line nearest (x, z); `preferEnd` looks on the return half (finish). */
  lineS(line, x, z, preferEnd = false) {
    let best = null, bd = Infinity;
    const sample = (s) => {
      line.sample(s, _p);
      const d = (_p.x - x) ** 2 + (_p.z - z) ** 2;
      if (d < bd) { bd = d; best = s; }
    };
    const from = preferEnd ? line.length * 0.5 : 0;
    for (let s = from; s < line.length; s += 4) sample(s);
    sample(line.length);
    return bd < 400 ? best : null;
  }

  /**
   * Where a roadblock fits at arc length `s` of the course line: on a proper street, on a stretch that runs
   * straight for BLOCK.straight m coming in (and a little beyond) and clear of a junction mouth, so it can be
   * seen and read in time. Null if it doesn't fit there. The spot is the middle of the street itself, not the
   * course line: the line can run down one side of a wide street, and the wall has to start at the kerb.
   */
  blockSpot(course, line, s) {
    const T = this.traffic, a = {}, b = {}, l = {};
    line.sample(s, a);
    if (!Number.isFinite(a.x + a.z + a.dx + a.dz)) return null;
    const hit = this.streetAt(course, a.x, a.z);
    if (!hit) return null;
    const e = hit.edge;
    if (e.closed || e.len < 40 || e.w < BLOCK.minW) return null;
    // the street's own centreline: the block is built about it, so the row starts at a real kerb
    hit.line.sample(hit.s, l);
    const flip = l.dx * a.dx + l.dz * a.dz < 0 ? -1 : 1; // (the street may run either way along the course)
    const cx = l.x, cz = l.z, h0 = Math.atan2(l.dx * flip, l.dz * flip);
    // a blind 90° turn just before it? the approach (and the gap beyond) must run straight
    for (let o = -BLOCK.straight; o <= 30; o += 10) {
      line.sample(Math.max(0, Math.min(line.length, s + o)), b);
      if (Math.abs(angleDiff(h0, Math.atan2(b.dx, b.dz))) > BLOCK.turn) return null;
    }
    // clear of the junction's mouth at either end (a block in the middle of a crossing is unfair)
    for (const n of T.nodes) if ((n.x - cx) ** 2 + (n.z - cz) ** 2 < BLOCK.junction ** 2) return null;
    // the road itself, not a spot behind a building or a row of parked cars
    if (T.city?.world?.hits(cx, cz, BLOCK.clear)) return null;
    // Keep the grid, launch corridor and 75 m start zone clear on both passes: a roadblock built for the
    // return leg near the finish would otherwise sit on the shared outbound street in front of the grid.
    if (!this.clearStart(cx, cz, s)) return null;
    if (Math.hypot(cx - course.start.node.x, cz - course.start.node.z) < 220) return null;
    if (this.stations.some((p) => Math.hypot(p.x - cx, p.z - cz) < 90)) return null;
    return { x: cx, z: cz, ux: Math.sin(h0), uz: Math.cos(h0), w: e.w };
  }

  /** The course street nearest (x, z): its edge, its own centreline, and the arc length on it nearest the spot. */
  streetAt(course, x, z) {
    const a = {};
    let best = null, bd = 100; // (10 m squared)
    for (const st of course.steps) {
      const e = st.d.edge;
      if (e.closed || e.minor || this.pilot.rails.has(e)) continue;
      const line = new Polyline(e.pts.flat());
      for (let q = 0; q <= line.length; q += 6) {
        line.sample(q, a);
        const d = (a.x - x) ** 2 + (a.z - z) ** 2;
        if (d < bd) { bd = d; best = { edge: e, line, s: q }; }
      }
    }
    return best;
  }

  /**
   * A roadblock as the police lay one out: every cruiser is parked at a randomized 45–90° angle to the
   * road's forward direction (either side), in two clusters with a guaranteed >= 4.5 m blast gap between
   * their rotated bounding boxes. Each cruiser's rotated width across the road is used in the layout, and
   * the gap centre plus solid bounds are exposed for ai-pilot.js. Only breakable sawhorses fill the gap.
   */
  buildBlock({ x, z, ux, uz, w }) {
    const rx = -uz, rz = ux; // across the road (to the right of travel)
    const len = this.cruiserLen(), width = this.cruiserWidth();
    const roadYaw = Math.atan2(ux, uz), DEG = Math.PI / 180;
    const minRad = (BLOCK.angleMin + 0.5) * DEG, maxRad = (BLOCK.angleMax - 0.5) * DEG;
    const projW = (phi) => len * Math.sin(phi) + width * Math.cos(phi); // rotated bbox width across the road
    const alongL = (phi) => len * Math.cos(phi) + width * Math.sin(phi);
    const wantN = Math.max(2, Math.min(BLOCK.cars, Math.round(w / (len + BLOCK.slot))));
    const specs = [];
    for (let i = 0; i < BLOCK.cars; i++) {
      const mag = minRad + Math.random() * (maxRad - minRad); // strictly between 45° and 90°
      const sign = Math.random() < 0.5 ? -1 : 1; // either side of the road's forward direction
      specs.push({ mag, sign, pw: projW(mag), along: alongL(mag) });
    }
    const sumPw = (k) => specs.slice(0, k).reduce((s, c) => s + c.pw, 0);
    const pads = (k) => Math.max(0, k - 2) * BLOCK.cruiserPad;
    const need = (k) => sumPw(k) + BLOCK.gapMin + BLOCK.kerbPad + pads(k);
    if (need(2) > w + 2 * BLOCK.kerbOverhang) return null;
    let n = 2;
    for (let k = 3; k <= wantN; k++) if (need(k) <= w + 2 * BLOCK.kerbOverhang) n = k;
    const used = sumPw(n) + pads(n);
    const avail = w - BLOCK.kerbPad - used;
    const gapW = Math.max(BLOCK.gapMin, Math.min(BLOCK.gapMax, avail)); // guaranteed >= 4.5 m
    const span = used + gapW, start = -span / 2;
    const nl = Math.floor(n / 2), nr = n - nl;
    const cars = [], solids = [];
    let cursor = start;
    const add = (sp, a) => {
      const yaw = roadYaw + sp.sign * sp.mag;
      const car = this.parkCruiser(x + rx * a, z + rz * a, yaw);
      cars.push(car);
      solids.push({ a, halfA: sp.pw / 2, halfS: sp.along / 2, x: car.pos.x, z: car.pos.z, yaw, car });
    };
    for (let i = 0; i < nl; i++) {
      const sp = specs[i];
      add(sp, cursor + sp.pw / 2);
      cursor += sp.pw + (i < nl - 1 ? BLOCK.cruiserPad : 0);
    }
    const gapMinA = cursor, gapA = gapMinA + gapW / 2;
    cursor += gapW;
    for (let j = 0; j < nr; j++) {
      const sp = specs[nl + j];
      add(sp, cursor + sp.pw / 2);
      cursor += sp.pw + (j < nr - 1 ? BLOCK.cruiserPad : 0);
    }
    const gapCenter = { x: x + rx * gapA, z: z + rz * gapA };
    const maxAlong = Math.max(...specs.slice(0, n).map((sp) => sp.along));
    const across = Math.atan2(ux, uz); // boards square across the street, not down it
    // Continuous breakable sawhorse face across the whole street (spacing <= board length), so the gap
    // between the cruisers contains only destructible sawhorses.
    const nh = Math.max(2, Math.min(BLOCK.horses, Math.ceil(w / BLOCK.horseW)));
    const horses = [];
    for (let i = 0; i < nh; i++) {
      const a = -w / 2 + (w / nh) * (i + 0.5) + (Math.random() - 0.5) * 0.35; // (set out by eye)
      const f = BLOCK.face + (Math.random() - 0.5) * 0.5;
      horses.push(this.sawhorse(x + rx * a - ux * f, z + rz * a - uz * f, across + (Math.random() - 0.5) * 0.12, BLOCK.horseW));
    }
    const block = {
      cars, horses, x, z, ux, uz, rx, rz, w, len, width, layout: 'angled', gap: gapW, gapW, gapA, gapHalf: gapW / 2,
      gapCenter, gapMinA, gapMaxA: gapMinA + gapW, carCount: n,
      // exposed solid bounds for ai-pilot.js: each angled cruiser's rotated box across/along the road
      solids, solidBounds: {
        minA: start, maxA: start + span, maxS: maxAlong / 2,
        left: { minA: start, maxA: gapMinA }, right: { minA: gapMinA + gapW, maxA: start + span },
      },
      gapBounds: { minA: gapMinA, maxA: gapMinA + gapW, minS: -maxAlong / 2, maxS: maxAlong / 2 },
    };
    this.blocks.push(block);
    return block;
  }

  /** A cruiser's length and width, measured once (the block layout spreads out from them). */
  cruiserLen() {
    if (!this.carLen) {
      const model = buildCarModel('police', '#1b1c22');
      this.carLen = model.length;
      this.carW = model.width ?? 2.3;
      model.built.geometry.dispose(); // (a body built only to be measured)
    }
    return this.carLen;
  }

  cruiserWidth() {
    this.cruiserLen();
    return this.carW;
  }

  /** A squad car stood across the road: solid, lit, and never driven (it is the block). */
  parkCruiser(x, z, yaw) {
    const T = this.traffic;
    const model = buildCarModel('police', '#1b1c22');
    model.root.position.set(x, groundAt(x, z), z);
    model.root.rotation.order = 'YXZ';
    model.root.rotation.y = yaw;
    T.scene.add(model.root);
    this.lightbar?.(model, 'police', true); // (a raised bar on a dark plate, so the red / blue reads on and off)
    // Collider chain matches the body length (1.28 + 1.12 = 2.4 = half of the 4.8 m cruiser), so the
    // nominal >= 4.5 m gap between parked cruisers is also clear between their solid colliders.
    const offsets = [1.28, 0, -1.28], fx = Math.sin(yaw), fz = Math.cos(yaw), r = 1.12;
    const car = {
      id: 'race-block', kind: 'police', parked: true, cop: true, roadblock: true, model, half: model.length / 2,
      offsets, mass: 2.2, elev: 0, caught: false, path: null, speed: 0, yaw, siren: 'wail', sirenOn: true,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x, z, dx: fx, dz: fz }, circles: offsets.map((o) => ({ x: x + fx * o, z: z + fz * o, r })),
    };
    T.cars.push(car);
    return car;
  }

  /**
   * A blue wooden sawhorse, `span` m wide (its share of the street): three separate pieces (top rail plus
   * two A-frame leg pairs) held in a group, so a hit can break it apart and send the pieces tumbling.
   */
  sawhorse(x, z, yaw, span) {
    const BLUE = '#2f5fb8', WHITE = '#f4f4f0';
    const board = Math.max(1.2, span - 0.1), leg = board / 2 - 0.3;
    const root = new THREE.Group();
    root.name = 'race-sawhorse';
    root.position.set(x, groundAt(x, z), z);
    root.rotation.y = yaw;
    const mat = vehicleMaterial();
    // 1) the top rail (centred on its own middle so it tumbles cleanly)
    const rpb = new PartBuilder();
    rpb.box(0, 0, 0, board, 0.34, 0.16, BLUE);
    rpb.box(0, 0, 0.09, board, 0.1, 0.02, WHITE);
    rpb.box(0, 0.19, 0, board, 0.05, 0.22, WHITE);
    const rail = new THREE.Mesh(rpb.build().geometry, mat);
    rail.position.set(0, 0.92, 0);
    rail.castShadow = true;
    root.add(rail);
    // 2) two A-frame leg pairs, one at each end of the board
    for (const sx of [-leg, leg]) {
      const lpb = new PartBuilder();
      for (const sz of [-0.3, 0.3]) lpb.box(0, 0, sz, 0.11, 0.9, 0.11, BLUE); // legs
      lpb.box(0, -0.4, 0, 0.16, 0.14, 0.9, BLUE); // foot
      const frame = new THREE.Mesh(lpb.build().geometry, mat);
      frame.position.set(sx, 0.5, 0);
      frame.castShadow = true;
      root.add(frame);
    }
    this.traffic.scene.add(root);
    const collider = this.traffic.city?.world?.addCircle(x, z, 0.9, { sawhorse: true, isBreakable: true }) ?? null;
    return { x, z, yaw, span, mesh: root, collider, broken: false, reach: 5.0, isBreakable: true };
  }

  /** Sawhorses break and scatter when a racer reaches them; the parked cruisers stay solid, so racers aim for the gap. */
  breakHorses(dt) {
    if (!this.blocks.length) return;
    // Checked every frame with a speed-scaled reach: at 40+ m/s a 0.1 s tick let a racer cross the last
    // few metres and hit the collider before it could break, so the smash-through must sweep every frame.
    const P = this.player, rivals = this.traffic.cars.filter((c) => c.racer && !c.finished);
    for (const b of this.blocks) for (const h of b.horses) {
      if (h.broken) continue;
      for (const c of [P, ...rivals]) {
        const sp = c === P ? Math.abs(P.speed) : Math.hypot(c.knock?.vx ?? 0, c.knock?.vz ?? 0) || c.speed || 0;
        if (sp < 1.5) continue;
        const reach = h.reach + Math.max(0, sp - 10) * 0.06;
        if (Math.hypot(c.pos.x - h.x, c.pos.z - h.z) > reach) continue;
        this.breakHorse(h, c);
        break;
      }
    }
  }

  /** The velocity a striking player / AI racer brings into a sawhorse. */
  impactVel(c) {
    if (c === this.player) {
      const vx = c.vel.x, vz = c.vel.y;
      return { vx, vz, speed: Math.hypot(vx, vz) };
    }
    if (c.knock) {
      const vx = c.knock.vx, vz = c.knock.vz;
      return { vx, vz, speed: Math.hypot(vx, vz) };
    }
    const sp = Math.abs(c.speed ?? 0);
    const dx = c.pos?.dx ?? Math.sin(c.yaw ?? 0), dz = c.pos?.dz ?? Math.cos(c.yaw ?? 0);
    return { vx: dx * sp, vz: dz * sp, speed: sp };
  }

  /**
   * Break a sawhorse into 2–3 wood pieces with an immediate directional impulse, upward lift and random
   * angular spin. The pieces tumble, bounce and scatter across the road, then fade out after ~3 s.
   */
  breakHorse(h, car = null) {
    if (h.broken) return;
    h.broken = true;
    if (h.collider) this.traffic.city?.world?.remove(h.collider);
    h.collider = null;
    const scene = this.traffic.scene;
    h.mesh.updateWorldMatrix(true, true);
    const parts = h.mesh.children.length ? [...h.mesh.children] : [h.mesh];
    const v = car ? this.impactVel(car) : { vx: 0, vz: 0, speed: 0 };
    let dx = v.speed > 0.2 ? v.vx / v.speed : Math.cos(h.yaw ?? 0);
    let dz = v.speed > 0.2 ? v.vz / v.speed : Math.sin(h.yaw ?? 0);
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl; dz /= dl;
    const push = Math.min(18, 2.5 + v.speed * 0.55); // m/s along the strike direction
    const latx = -dz, latz = dx;
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    for (const part of parts) {
      part.getWorldPosition(wp);
      part.getWorldQuaternion(wq);
      scene.add(part); // (reparents from the sawhorse group to the scene, keeping its world transform)
      part.position.copy(wp);
      part.quaternion.copy(wq);
      part.scale.set(1, 1, 1);
      const mat = part.material?.clone ? part.material.clone() : part.material;
      if (mat) { mat.transparent = true; mat.opacity = 1; mat.depthWrite = true; }
      part.material = mat;
      const lat = (Math.random() * 2 - 1) * (1.6 + Math.random() * 2.6);
      const fs = push * (0.55 + Math.random() * 0.45);
      const vx = dx * fs + latx * lat + (Math.random() - 0.5) * 1.4;
      const vz = dz * fs + latz * lat + (Math.random() - 0.5) * 1.4;
      const vy = 2.4 + Math.random() * 2.4 + Math.min(2.5, v.speed * 0.07); // upward lift
      let wx = (Math.random() * 2 - 1) * 9, wy = (Math.random() * 2 - 1) * 6, wz = (Math.random() * 2 - 1) * 9;
      if (Math.hypot(wx, wy, wz) < 3) { wx += 4; wz += 3; } // always definitely spinning
      this.debris.push({
        mesh: part, x: wp.x, y: wp.y, z: wp.z, vx, vy, vz, wx, wy, wz,
        t: 0, life: 3.0 + Math.random() * 0.25, r: 0.22,
      });
    }
    scene.remove(h.mesh);
    this.player.effects?.smoke?.spawn(h.x, 0.7, h.z, 0.5, 1.5, 0.4, 0.45);
  }

  /** Tumbling sawhorse debris: gravity, ground and wall bounces, spin decay, then fade after ~3 s. */
  updateDebris(dt) {
    const D = this.debris;
    if (!D.length) return;
    const world = this.traffic.city?.world, surface = this.traffic.city?.surface;
    const res = this._debrisRes ?? (this._debrisRes = {});
    const FADE = 0.6;
    let live = 0;
    for (const d of D) {
      d.t += dt;
      if (d.t >= d.life) { this.removeDebris(d); continue; }
      d.vy -= 22 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const wl = Math.hypot(d.wx, d.wy, d.wz);
      if (wl > 1e-3) {
        _dq.setFromAxisAngle(_axis.set(d.wx / wl, d.wy / wl, d.wz / wl), wl * dt);
        d.mesh.quaternion.premultiply(_dq);
      }
      const floor = groundAt(d.x, d.z) + Math.max(0, surface?.heightAt?.(d.x, d.z) ?? 0) + d.r;
      if (d.y < floor) {
        d.y = floor;
        if (d.vy < -1.2) { // bounce
          d.vy *= -0.34; d.vx *= 0.72; d.vz *= 0.72;
          d.wx *= 0.62; d.wy *= 0.62; d.wz *= 0.62;
        } else { // rolling / sliding to rest
          d.vy = 0;
          const f = Math.exp(-5.5 * dt), wf = Math.exp(-4.5 * dt);
          d.vx *= f; d.vz *= f;
          d.wx *= wf; d.wy *= wf; d.wz *= wf;
        }
      }
      if (world) {
        world.resolveCircle(d.x, d.z, d.r, res, (it) => it.tag === 'tall');
        if (res.hit) {
          d.x = res.x; d.z = res.z;
          const vn = d.vx * res.nx + d.vz * res.nz;
          if (vn < 0) { d.vx -= res.nx * vn * 1.4; d.vz -= res.nz * vn * 1.4; d.wx *= 0.7; d.wz *= 0.7; }
        }
      }
      if (d.t > d.life - FADE && d.mesh.material) {
        d.mesh.material.opacity = Math.max(0, (d.life - d.t) / FADE);
      }
      d.mesh.position.set(d.x, d.y, d.z);
      D[live++] = d;
    }
    D.length = live;
  }

  removeDebris(d) {
    const scene = this.traffic.scene;
    if (d.mesh.parent) scene.remove(d.mesh);
    d.mesh.geometry?.dispose?.();
    const m = d.mesh.material;
    if (m && m !== vehicleMaterial()) m.dispose?.();
  }

  clearDebris() {
    for (const d of this.debris) this.removeDebris(d);
    this.debris = [];
  }

  /** Take every roadblock away: the cruisers out of the traffic and off the scene, the sawhorses and debris too. */
  removeBlocks() {
    for (const b of this.blocks) {
      for (const c of b.cars) this.traffic.removeSuspect(c);
      for (const h of b.horses) {
        if (h.collider) this.traffic.city?.world?.remove(h.collider);
        h.collider = null;
        if (!h.broken) {
          this.traffic.scene.remove(h.mesh);
          for (const ch of [...h.mesh.children]) { ch.geometry?.dispose?.(); h.mesh.remove(ch); }
          h.mesh.geometry?.dispose?.();
        }
      }
    }
    this.clearDebris();
    this.blocks = [];
    if (this.pilot) this.pilot.roadblocks = this.blocks;
  }

  // --- the chase ---------------------------------------------------------------------------------------------
  /**
   * A pursuer's top speed: a marginal advantage over your car's own base top speed (CFG.pace), and the hard
   * ceiling it is held under (CFG.farPace, about 1.25× of your own top speed).
   */
  top(far = false) {
    return (this.player.phys?.maxSpeed ?? 44) * (far ? CFG.farPace : CFG.pace);
  }

  /** Where a cruiser sits relative to you: + on your right, − on your left. */
  sideOf(c) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    return -(c.pos.x - P.pos.x) * fz + (c.pos.z - P.pos.z) * fx;
  }

  /** How many cruisers are after you or about to pull out (the active pursuit cap is checked against it). */
  chasingCount() {
    let n = 0;
    for (const c of this.cops) if (c.hunting || c.holdDelay > 0) n++;
    return n;
  }

  /**
   * The nearest cruiser that is after you, for the chase camera: { dist, x, z } (null when the pursuit is off,
   * you're busted, or nothing is hunting). Kept wider than the camera's own 30 m band, so its framing eases
   * out on its own before the cruiser drops out of the picture.
   */
  cameraAim() {
    if (!this.racing || this.busted) return null;
    const P = this.player;
    let best = null, bd = 60;
    for (const c of this.cops) {
      if (!c.hunting || !c.path) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (d >= bd) continue;
      bd = d;
      best = { dist: d, x: c.pos.x, z: c.pos.z };
    }
    return best;
  }

  /** You went by: lights, siren, and it pulls out straight downstream after the pack (never a U-turn). */
  release(car) {
    car.hold = false;
    car.holdDelay = 0;
    car.hunting = true;
    car.sirenOn = true;
    car.soft = 2; // (eases out from the curb)
    car.lost = 0;
    car.goal = this.refreshGoal(true);
    car.nextFresh = false;
    // pursuit launch: off a standstill at the kerb it floors it for the first few seconds
    car.launch = CFG.launch.time;
    // Ambush launch: keep its nose downstream (never a U-turn at the kerb). Its first steering target is
    // 50 m on down the race route spline, and it leaves the shoulder with an immediate forward shove.
    const fx = car.stationFwd?.x ?? car.pos.dx, fz = car.stationFwd?.z ?? car.pos.dz;
    car.ambush = true;
    car.ambushArc = car.stationArc != null ? car.stationArc : this.routeArc(car.pos.x, car.pos.z);
    const v = CFG.launchSpeed;
    if (car.knock) {
      car.knock.vx = fx * v; car.knock.vz = fz * v;
      car.knock.yaw = Math.atan2(fx, fz); car.knock.w = 0; car.knock.still = 0;
    } else {
      car.speed = v; // (next traffic tick rolls it free on the same tangent at this speed)
      car.yaw = Math.atan2(fx, fz);
    }
    // in a pair the second cruiser flanks: it takes the side of your car the other one is not on, so they
    // straddle you (behind and beside) instead of running nose to tail into each other
    const other = this.cops.find((c) => c !== car && c.hunting && c.path);
    car.flank = other ? (this.sideOf(other) >= 0 ? -1 : 1) : 0;
  }

  /** True when a racer traveling the station's way is within its ambush window behind or alongside. */
  ambushReady(car) {
    const fx = car.stationFwd?.x ?? car.pos.dx, fz = car.stationFwd?.z ?? car.pos.dz;
    const racers = [this.player, ...this.traffic.cars.filter((o) => o.racer && !o.cop && !o.finished && o !== car)];
    for (const r of racers) {
      if (!r?.pos) continue;
      const dx = r.pos.x - car.pos.x, dz = r.pos.z - car.pos.z;
      const along = dx * fx + dz * fz; // - = behind the station, + = past it
      if (along < -CFG.trigger || along > CFG.triggerAhead) continue;
      if (Math.abs(-dx * fz + dz * fx) > CFG.triggerWidth) continue;
      let vx = 0, vz = 0;
      if (r === this.player) {
        vx = r.vel?.x ?? 0; vz = r.vel?.y ?? 0;
        if (Math.hypot(vx, vz) < 1) { vx = Math.sin(r.heading ?? 0); vz = Math.cos(r.heading ?? 0); }
      } else if (r.knock) { vx = r.knock.vx; vz = r.knock.vz; }
      else { vx = (r.pos.dx ?? 0) * (r.speed ?? 0); vz = (r.pos.dz ?? 0) * (r.speed ?? 0); }
      const sp = Math.hypot(vx, vz);
      if (sp > 0.5 && (vx * fx + vz * fz) / sp < 0.25) continue; // only racers going the station's way
      return true;
    }
    return false;
  }

  /** A racer passed a station: send it — and its pair, while there's room under the cap. Extra cars stay idle. */
  trigger(car) {
    if (!this.racing || this.busted) return;
    const mate = car.mate?.hold && !car.mate.hunting ? car.mate : null;
    const room = this.cap - this.chasingCount();
    if (room <= 0) return;
    if (!mate || room < 2) { this.release(car); return; }
    // the two of a pair do not pull out together into each other: the front car goes first, the one behind
    // it waits a beat at the kerb and follows once the front car has turned and cleared it
    const [front, rear] = car.s >= mate.s ? [car, mate] : [mate, car];
    this.release(front);
    rear.holdDelay = CFG.pairDelay;
  }

  /** The junction the player will reach about LEAD s from now, and the road distances to it (shared by every pursuer). */
  refreshGoal(force = false) {
    const P = this.player, T = this.traffic, ax = P.pos.x + P.vel.x * CFG.lead, az = P.pos.z + P.vel.y * CFG.lead;
    let best = null, bd = Infinity;
    for (const n of T.nodes) {
      const dx = n.x - ax, dz = n.z - az;
      if (Math.abs(dx) > 120 || Math.abs(dz) > 120 || !T.outAll[n.id]?.length) continue;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = n; }
    }
    if (!best) return this.goal;
    if (force || this.goal?.node !== best.id) {
      this.goal = { node: best.id, dist: this.distancesTo(best.id) };
      for (const c of this.cops) if (c.hunting) { c.goal = this.goal; c.nextFresh = false; } // (each looks again at its next turn)
    }
    // the remaining road distance to the goal, for the tow-rope: yours, and each pursuer's, so a cruiser that
    // has lost the route (a one-way cut you took) reads as far back as it really is, not as on your bumper
    const g = this.traffic.nodes[best.id];
    this.playerRem = this.remAt(P.pos.x, P.pos.z, g);
    for (const c of this.cops) if (c.hunting) c.rem = this.remAt(c.pos.x, c.pos.z, g);
    return this.goal;
  }

  /**
   * Shortest road distance from (x, z) to the goal junction: the nearest junction within 90 m plus its distance
   * along the roads, with the straight line as the fallback (a cruiser off the grid, or no way through).
   */
  remAt(x, z, g) {
    const dist = this.goal?.dist;
    if (dist) {
      let best = Infinity;
      for (const n of this.traffic.nodes) {
        const dx = n.x - x, dz = n.z - z;
        if (Math.abs(dx) > 90 || Math.abs(dz) > 90) continue;
        const dd = dist[n.id];
        if (dd != null) best = Math.min(best, Math.hypot(dx, dz) + dd);
      }
      if (Number.isFinite(best)) return best;
    }
    return g ? Math.hypot(g.x - x, g.z - z) : Infinity;
  }

  /** The lead pursuing cop: the hunting cruiser nearest the player (the only one that gets the tow-rope and strikes). */
  leadCop() {
    const P = this.player;
    let lead = null, bd = Infinity;
    for (const c of this.cops) {
      if (!c.path || c.hold || !c.hunting) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (d < bd) { bd = d; lead = c; }
    }
    return lead;
  }

  /** Per frame. `racing`: the race is on (not the grid, not over). */
  update(dt, racing) {
    this.racing = racing;
    if (this.busted) this.smoke(dt);
    if (racing) this.started = true;
    else if (this.started) { this.started = false; this.removeBlocks(); } // (over: the roadblocks come away)
    if (racing) this.breakHorses(dt);
    this.updateDebris(dt);
    if (!this.cops.length) return;
    const P = this.player, T = this.traffic, farTop = this.top(true);
    this.cool = Math.max(0, this.cool - dt);
    // boxed in and held under ~15 mph by cruisers: that's a bust too (#5–#1, where they hunt in pairs)
    if (racing && !this.busted && this.cfg.blocks) this.pinned(dt);
    let hunting = 0;
    const lead = this.leadCop();
    const pv = Math.abs(P.speed), playerStopped = pv < 6;
    for (const c of this.cops.slice()) {
      if (!c.path) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (c.hold) {
        if (c.holdDelay > 0) { // (the second car of a pair, waiting its beat before it pulls out)
          if (!racing || this.busted) { c.holdDelay = 0; continue; }
          if ((c.holdDelay -= dt) <= 0) { c.holdDelay = 0; this.release(c); }
          continue;
        }
        if (racing && !this.busted && this.ambushReady(c)) this.trigger(c);
        continue;
      }
      if (!c.hunting) { // gave up and drove off: gone once it's out of sight
        if (c.gone && d > 140 && !T.sight?.sees(c.pos.x, c.pos.z, { r: 4 })) this.remove(c);
        continue;
      }
      if (!racing || this.busted) { this.standDown(c); continue; }
      // only from behind or alongside: a cruiser that has got ahead of you comes back round, it never PITs you backwards
      const aheadP = (c.pos.x - P.pos.x) * Math.sin(P.heading) + (c.pos.z - P.pos.z) * Math.cos(P.heading);
      // Recycle a pursuer that has fallen well behind so active slots open for the next station.
      const behindM = Math.max(Math.max(0, -aheadP), c.rem != null && this.playerRem != null ? c.rem - this.playerRem : 0);
      if (!playerStopped && behindM > CFG.recycle) { this.remove(c); continue; }
      hunting++;
      const isLead = c === lead;
      c.leadCop = isLead; // (only the lead pursuer gets direct-ram behaviour, tow-rope and strike cycles)
      if (c.launch > 0) c.launch = Math.max(0, c.launch - dt); // (pursuit launch, ai-pilot.js / traffic.js)
      const behind = aheadP < (P.half ?? 2.2);
      const seen = T.sight?.sees(c.pos.x, c.pos.z, { r: 4 }) ?? true;
      if (isLead) {
        // the strike: close, commit to the ram / PIT, then drop back for a moment after it lands one
        const st = this.state(c), SC = this.strikeCfg;
        if (st.t > 0) st.t = Math.max(0, st.t - dt);
        if (st.phase === 'backoff' && st.t <= 0) st.phase = 'close'; // cooldown over: set up again
        if (st.phase === 'strike' && d > SC.reach) st.phase = 'close'; // (lost the line to you)
        if (st.phase === 'close' && d < SC.range && aheadP < (P.half ?? 2.2)) this.arm(c, st);
        c.ramming = st.phase === 'strike';
        // Speed, so that it always makes ground on you whatever pace you keep: flat out while it is well back,
        // braking so it is down to your speed plus the surge by the time it commits, then capped at yours plus the
        // surge through the contact (so it can never blow past a slow car), and easing off while it drops back, so
        // it settles a car length or two behind you rather than grinding your bumper.
        const arrive = pv + SC.surge[0];
        // The tow-rope: how far back it is — in the world, and in road distance to the goal (a cut down a one-way
        // street can leave a cruiser beside you in the world and blocks back on the route) — and the pace that earns.
        // Inside 6 m it is left alone; to 18 m it is blended to 1.05× your speed; past that it is pulled up to 1.34×.
        const backM = Math.max(Math.max(0, -aheadP), d, c.rem != null && this.playerRem != null ? c.rem - this.playerRem : 0);
        const spd = c.knock ? Math.hypot(c.knock.vx, c.knock.vz) : Math.abs(c.speed ?? 0);
        this.tow.watch(c, spd, dt); // (a crash of its own — traffic, a wall, a roadblock — pauses its catch-up)
        const mul = this.tow.rear(c, backM, TOW.police, dt); // (and a breakaway: no catch-up at all)
        const cap = Math.min(farTop, Math.max(pv, CFG.towFloor) * mul);
        if (c.ai) c.ai.bypass = this.tow.bypassOn(c, backM, seen) ? 1 : 0; // (far back and out of shot: one-ways ignored)
        c.cruise = st.phase === 'backoff' ? Math.max(6, pv - SC.standOff)
          : c.ramming ? pv + st.surge
          : !behind ? Math.max(arrive, Math.min(cap, CFG.towFloor * mul)) // (ahead: come back round at least at the floor)
          : Math.min(cap, Math.max(arrive, Math.sqrt(arrive * arrive + 2 * SC.brake * Math.max(0, d - SC.range))));
      } else {
        // second pursuer: base pursuit pace only — no tow-rope tether, no bypass, no PIT/ramming strike cycle
        c.ramming = false;
        c.strike = null;
        if (c.ai) c.ai.bypass = 0;
        c.cruise = Math.min(farTop, Math.max(pv, CFG.towFloor) * CFG.pace);
      }
      // target lock: never lose a stopped or nearby player; only give up when far back and the player is moving
      if (playerStopped || d < CFG.lostD || seen) c.lost = 0;
      else c.lost = (c.lost ?? 0) + dt;
      if ((d > CFG.giveUp && !playerStopped) || c.lost > CFG.lostT) {
        this.giveUp(c);
        if (!--hunting && !this.cops.some((o) => o.hunting)) this.hud.toast('SHOOK OFF THE POLICE', 1800, 'caught');
      }
    }
    if (hunting && (this.goalClock -= dt) <= 0) { this.goalClock = 0.35; this.refreshGoal(); }
    this.updateTow(dt);
  }

  /** Physical tow tether: throw it when the lead pursuer pins/slows the player, then run its spring/drag. */
  updateTow(dt) {
    const P = this.player, H = TOW.hook;
    if (this.tow.hook && !this.cops.includes(this.tow.hook.car)) this.tow.detach(this.tow.hook.car);
    if (this.racing && !this.busted) {
      const lead = this.leadCop();
      if (lead) {
        const d = Math.hypot(lead.pos.x - P.pos.x, lead.pos.z - P.pos.z);
        const slow = Math.abs(P.speed) < CFG.pinSpeed * 1.25;
        const engaged = slow || this.pinT > 0 || lead.ramming || lead.towMode;
        if (engaged && d <= H.range && !this.tow.attachedTo(lead)) this.tow.attach(lead, P);
      }
    }
    const h = this.tow.hook;
    if (!h) return;
    if (!this.busted && !this.racing) { this.tow.detach(); return; }
    const res = this.tow.updateHook(h.car, P, dt);
    // after a bust the rope stays on until the player has actually come to rest, then lets go
    if (this.busted && res?.attached && h.t > 1.5 && Math.abs(P.speed) < 0.8) this.tow.detach();
  }

  /** Where a cruiser aims during its ambush launch: 50 m downstream on the race spline, never backwards. */
  ambushAim(c) {
    if (!c.ambush) return null;
    const P = this.player;
    const yaw = c.knock ? c.knock.yaw : (c.yaw ?? Math.atan2(c.pos.dx, c.pos.dz));
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const relP = (P.pos.x - c.pos.x) * fx + (P.pos.z - c.pos.z) * fz;
    if (relP >= -(P.half ?? 2.2) - 0.5) { c.ambush = false; return null; } // alongside/ahead: direct pursuit
    const L = this.route?.line;
    if (L) {
      c.ambushArc = this.routeArc(c.pos.x, c.pos.z, c.ambushArc ?? 0, 24);
      const s = Math.min(L.length, c.ambushArc + CFG.ambushAhead);
      L.sample(s, _p);
      return { x: _p.x, z: _p.z, dist: this.goal?.dist };
    }
    return { x: c.pos.x + fx * CFG.ambushAhead, z: c.pos.z + fz * CFG.ambushAhead, dist: this.goal?.dist };
  }

  /** Held under pinSpeed m/s with a cruiser close: PIN_T s of it and you're boxed in and busted. */
  pinned(dt) {
    const P = this.player;
    let near = null, bd = CFG.pinRange;
    for (const c of this.cops) {
      if (!c.hunting || !c.path) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (d < bd) { bd = d; near = c; }
    }
    if (near && Math.abs(P.speed) < CFG.pinSpeed) {
      if ((this.pinT += dt) > 0.05 && !this.pinWarned) { this.pinWarned = true; this.hud.toast('BOXED IN — GO!', 1400, 'lost'); }
      if (this.pinT > CFG.pinTime) { this.pinT = 0; this.pinWarned = false; this.bust(near); }
    } else {
      this.pinT = 0;
      this.pinWarned = false;
    }
  }

  /** A pursuer's strike state: lining you up, committed to the hit, or dropping back after one. */
  state(c) {
    return c.strike ?? (c.strike = { phase: 'close', t: 0, side: 1, swipe: false, surge: this.strikeCfg.surge[0] });
  }

  /**
   * Commit to the next strike: the rear quarter panel on the pursuer's own side of you (a side-swipe instead
   * if it's already alongside, #5–#1), and the closing surge it will carry into the contact.
   */
  arm(c, st) {
    const P = this.player, SC = this.strikeCfg;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const dx = P.pos.x - c.pos.x, dz = P.pos.z - c.pos.z;
    const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx; // (where it sits relative to you: + = your right)
    st.phase = 'strike';
    st.swipe = this.cfg.rank <= SC.swipe && ahead > -1.5 && ahead < 4 && Math.abs(side) < SC.flank;
    st.side = Math.abs(side) < 0.8 ? (Math.random() < 0.5 ? 1 : -1) : Math.sign(side);
    st.surge = SC.surge[0] + Math.random() * (SC.surge[1] - SC.surge[0]);
    st.t = 0;
  }

  /**
   * Where a pursuer's driver heads (ai-pilot.js): where you'll be by the time it gets there (closer in, right
   * at you). Striking, it aims past your rear quarter panel; dropping back, it aims a car length or two behind
   * you; with the road distances to the junction ahead of you for when there's no clear run.
   */
  aim(c) {
    const amb = this.ambushAim(c);
    if (amb) return amb;
    const P = this.player, SC = this.strikeCfg, st = c.strike;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading), rx = -fz, rz = fx; // (your right)
    const d = Math.hypot(P.pos.x - c.pos.x, P.pos.z - c.pos.z), fl = (c.flank ?? 0) * PURSUIT.flank;
    if (!st || st.phase === 'close') {
      // it has got ahead of you (you braked on it): come back round behind rather than sit beside you — it goes
      // for the rear quarter, never PITs you backwards
      const ahead = (c.pos.x - P.pos.x) * fx + (c.pos.z - P.pos.z) * fz;
      if (ahead > (P.half ?? 2.2) + 1) {
        const back = (P.half ?? 2.2) + SC.dropBack;
        return { x: P.pos.x - fx * back + rx * fl, z: P.pos.z - fz * back + rz * fl, dist: this.goal?.dist };
      }
    }
    if (st?.phase === 'backoff') { // a car length or two back, setting up again
      const back = (P.half ?? 2.2) + SC.dropBack;
      return { x: P.pos.x - fx * back + rx * fl + P.vel.x * 0.25, z: P.pos.z - fz * back + rz * fl + P.vel.y * 0.25, dist: this.goal?.dist };
    }
    if (st?.phase === 'strike') { // the rear quarter (a PIT), or your flank if it's alongside you
      const hw = (P.model?.width ?? 2.0) / 2, t = Math.min(0.35, d / Math.max(14, c.speed || 14));
      const back = (P.half ?? 2.2) * (st.swipe ? 0.15 : SC.back);
      const lat = st.side * (st.swipe ? hw : hw * SC.quarter);
      return { x: P.pos.x - fx * back + rx * lat + P.vel.x * t, z: P.pos.z - fz * back + rz * lat + P.vel.y * t, dist: this.goal?.dist };
    }
    const v = c.knock ? Math.hypot(c.knock.vx, c.knock.vz) : c.speed, t = d < 14 ? 0.15 : Math.min(1.4, d / Math.max(12, v));
    // the flanking cruiser of a pair runs off your line, a little to one side and a touch behind
    const back = fl ? 1.2 : 0;
    return { x: P.pos.x - fx * back + rx * fl + P.vel.x * t, z: P.pos.z - fz * back + rz * fl + P.vel.y * t, dist: this.goal?.dist };
  }

  /** Busted (it pulls up by you, lights and siren going) or the race is over (it pulls up, siren off). */
  standDown(c) {
    c.hunting = false;
    c.leadCop = false;
    c.ramming = false;
    c.strike = null;
    c.goal = null;
    c.cruise = 0;
    c.sirenOn = this.busted;
    if (!this.busted) this.tow.drop(c);
  }

  /** Lost you: siren off, it drives on and leaves once it's out of sight. */
  giveUp(c) {
    c.hunting = false;
    c.leadCop = false;
    c.ramming = false;
    c.strike = null;
    c.gone = true;
    c.goal = null;
    c.sirenOn = false;
    c.cruise = 13;
    c.ai = null; // back to the lanes, like any car
    this.tow.drop(c);
    if (c.knock?.drive) this.traffic.recoverAgile(c, c.knock.x, c.knock.z);
  }

  remove(c) {
    this.tow.drop(c);
    this.traffic.removeSuspect(c);
    const i = this.cops.indexOf(c);
    if (i >= 0) this.cops.splice(i, 1);
  }

  /**
   * The player and squad car `car` touched (car.js → traffic.onPlayerHit), closing at `closing` m/s. True if
   * it's one of ours (it takes no shove: a heavy squad car rides it out). A roadblock cruiser is a crash, not
   * a takedown. Bumping a stationed one sets it off; a pursuer's hit lands one of the two, then it drops back
   * for the strike cooldown (1–2 car lengths) before it sets up another ram / PIT.
   */
  hit(car, closing) {
    if (!car.cop) return false;
    if (car.roadblock) return true; // a cruiser stood across the road: solid, but it never counts as a hit
    if (car.hold) { this.trigger(car); return true; }
    if (!car.hunting || this.busted || closing < CFG.hitMin || this.cool > 0) return true;
    this.cool = this.strikeCfg.cooldown;
    if (car === this.leadCop()) { // only the lead pursuing cop runs the strike cycle
      const st = this.state(car);
      st.phase = 'backoff';
      st.t = this.strikeCfg.cooldown;
    }
    car.ramming = false;
    this.hits++;
    if (this.hits >= this.limit) this.bust(car);
    else this.scare(car);
    return true;
  }

  /** First police hit: sparks, a hard jolt and a moment of fishtail. Costly, readable, recoverable. */
  scare(car) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = -(car.pos.x - P.pos.x) * fz + (car.pos.z - P.pos.z) * fx; // + = hit from the right
    const dir = side >= 0 ? -1 : 1;
    P.kick?.(dir);
    P.effects?.sparks?.burst((P.pos.x + car.pos.x) / 2, P.pos.y + 0.7, (P.pos.z + car.pos.z) / 2, -dir, 18);
    this.rig?.addShake?.(1.0);
    this.hud.cue?.('fail');
    this.hud.toast('POLICE HIT — ONE MORE AND YOU’RE BUSTED', 2400, 'lost');
  }

  /** Busted: the car spins out away from the hit, the controls go dead and the bonnet smokes. */
  bust(car) {
    this.busted = true;
    this.pinT = 0;
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = car ? -(car.pos.x - P.pos.x) * fz + (car.pos.z - P.pos.z) * fx : 0; // + = hit from the right
    P.spinOut(side >= 0 ? -1 : 1);
    this.input.cutscene = true;
    this.locked = true;
    this.rig?.addShake?.(0.9);
    this.hud.toast('BUSTED!', 3200, 'lost');
  }

  /** Smoke pouring from under a busted car's bonnet. */
  smoke(dt) {
    const P = this.player, sm = P.effects?.smoke;
    if (!sm) return;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading), h = (P.half ?? 2.2) - 0.75;
    for (this.smokeT = (this.smokeT ?? 0) + dt * 10; this.smokeT >= 1; this.smokeT--) {
      sm.spawn(P.pos.x + fx * h + (Math.random() - 0.5) * 0.8, P.pos.y + 1.0, P.pos.z + fz * h + (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.7, 1.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.7, 0.55 + Math.random() * 0.4);
    }
  }

  /** Everything off the street, the controls handed back (a new race, or leaving the mode). */
  clear() {
    this.tow.detach?.();
    for (const c of this.cops) this.traffic.removeSuspect(c);
    this.cops = [];
    this.stations = [];
    this.route = null;
    this.removeBlocks();
    if (this.locked) { this.input.cutscene = false; this.locked = false; }
    this.player.spin = null;
    this.player.wobble = null;
    this.busted = false;
    this.started = false;
    this.hits = 0;
    this.pinT = 0;
    this.pinWarned = false;
    this.cap = 0;
    this.goal = null;
    this.cool = 0;
    this.racing = false;
  }

  /** Minimap markers: only a squad car that's after you (flashing) — the stationed ones are for you to spot. */
  blips() {
    return this.cops.filter((c) => c.path && c.hunting).map((c) => ({ x: c.pos.x, z: c.pos.z, kind: 'police', hunting: true }));
  }

  /** The squad cars running their sirens (ambient.js places them in the mix): pursuers and the roadblock. */
  sirenCars() {
    const out = this.cops.filter((c) => c.sirenOn && c.path);
    for (const b of this.blocks) for (const c of b.cars) if (c.sirenOn) out.push(c);
    return out;
  }
}

const _p = {};
const _dq = new THREE.Quaternion(), _axis = new THREE.Vector3();
