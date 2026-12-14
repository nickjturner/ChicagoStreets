// race-police.js — Street Race's police, escalating with the race. After your second straight win the police
// have been told street racers are out (race.js puts the word up), and from Race 3 every course has squad cars
// stationed at the curb at points along it, facing the way the race runs, lights going. Where, isn't shown: a
// squad car only comes up on the maps once it's after you, and the only words on screen are a police hit,
// SHOOK OFF THE POLICE and BUSTED.
//   Races 1–2: no police at all — no stations, no chases, no roadblocks.
//   Races 3–4: single cruisers at two spots along the course; one at a time comes after you (the pursuit cap).
//   Races 5+:   pairs of cruisers at two spots, up to two after you at once, and 1–2 roadblocks 150–220 m up
//               the ideal line from the last checkpoint and the finish.
// A station's siren starts and it comes after you when a racer passes within TRIGGER m — up to the cap, so a
// pair comes together when there's room and the rest stay idle. It drives with purpose (ai-pilot.js): no lanes,
// no rules — straight at where you'll be whenever it has a clear run, across sidewalks and plazas and the wrong
// way down one-ways, otherwise the quickest way round the block, ramming you. Two police hits bust you: the
// first only scares you (sparks, a hard jolt, the tail steps out — car.kick), the second spins you out. Held
// under ~15 mph by a cruiser for PIN_T s and it's a bust too (Races 5+, where you can be boxed in). A roadblock
// is the cruisers standing square across the street and spread evenly kerb to kerb — the width sets how many — with
// a line of blue sawhorses along just in front of them, all the same length and set out roughly, so they lap and
// gap a little. Every cruiser's lightbar runs red / blue (ambient.js), the sawhorses scatter on contact, the
// cruisers stay solid, and the race's own AI rivals see and brake for the lot of them like any other parked car.
import * as THREE from 'three';
import { buildCarModel, PartBuilder } from '../car.js';
import { vehicleMaterial } from '../materials.js';
import { groundAt } from '../terrain.js';
import { Polyline, angleDiff } from '../path.js';

// --- tuning ------------------------------------------------------------------------------------------------
const CFG = {
  trigger: 42, // m: pass a stationed cruiser this close and it comes after you
  pace: 0.97, // a pursuer's top speed, as a share of your car's own (a touch under it)
  turn: 21, // m/s it takes corners at
  hitMin: 2, // m/s of closing speed that counts as a hit (a scrape doesn't)
  backOff: 1.6, // s a cruiser drops back after landing a hit (one hit, not a string of them)
  giveUp: 320, // m: further back than this, it gives up
  lostT: 7, // s well back (lostD) and out of sight: it gives up
  lostD: 140,
  gap: 150, // m at least between two stations
  lead: 1.2, // s: a pursuer heads for the junction you'll be at about this far ahead
  pairGap: 7.6, // m between the two cars of a stationed pair, nose to tail at the kerb
  pinSpeed: 6.7, // m/s (≈15 mph): held under this by a cruiser, the pin clock runs
  pinTime: 2.5, // s pinned and it's a bust
  pinRange: 9, // m a hunting cruiser must be within to count as pinning you
};
// Roadblocks (Race 5+): 150–220 m up the ideal line from a late gate, on a straight, shared out evenly across it.
const BLOCK = {
  lead: [150, 220], // m ahead of the gate it guards
  straight: 60, // m of straight road needed before it (never round a blind turn into it)
  turn: 0.3, // rad: the most the road may bend over that approach and a little beyond
  carW: 2.05, // m: a cruiser's width
  cars: 5, // cruisers across the street at most
  slot: 2.0, // m of street aimed at between two cruisers, so the width sets how many there are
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
 * Race n's police (1-based): the cruisers stationed along the course (none before Race 3), whether they are
 * stationed in pairs (Race 5+), the most that may be after you at once, the roadblocks (Race 5+), and the
 * police hits that bust you (two, all the way: the first only scares you).
 */
export const policeFor = (n) => ({
  n,
  stations: n < 3 ? 0 : n >= 5 ? 4 : 2, // cruisers stationed along the route
  pairs: n >= 5, // two to a spot, nose to tail
  active: n < 3 ? 0 : n >= 5 ? 2 : 1, // the active pursuit cap
  blocks: n >= 5 ? 2 : 0, // roadblocks (as many as the course fits)
  hits: 2, // police hits that bust you
});

export class RacePolice {
  constructor({ traffic, player, hud, rig, input, distancesTo, pilot }) {
    Object.assign(this, { traffic, player, hud, rig, input, distancesTo, pilot });
    this.cops = [];
    this.blocks = []; // roadblocks: { cars, horses }
    this.stations = []; // where the cruisers are stationed (for spacing roadblocks)
    this.limit = 2; // police hits that bust you
    this.cap = 0; // the active pursuit cap
    this.cfg = policeFor(0);
    this.hits = 0;
    this.pinT = 0; // s held under ~15 mph by a cruiser
    this.started = false; // the race has been under way (so a finish can take the roadblocks away)
    this.busted = false;
    this.locked = false; // we hold the controls (a bust)
    this.racing = false;
    this.goal = null; // { node, dist }: shortest road distances to the junction ahead of the player
    this.goalClock = 0;
    this.cool = 0;
    this.lightbar = null; // (main.js: ambient.js's flashing lightbar)
  }

  /** Station Race n's squad cars along the course's route (course.steps), and Race 5+'s roadblocks. */
  setup(course, n) {
    this.clear();
    const cfg = (this.cfg = policeFor(n));
    this.limit = cfg.hits;
    this.cap = cfg.active;
    this.course = course;
    if (!cfg.stations || !course?.steps?.length) return;
    const T = this.traffic, total = course.routeLen, a = {};
    const start = course.start.node, gates = [...course.checks.map((c) => c.node), course.fin.at ?? course.fin.node];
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
        if (Math.hypot(a.x - start.x, a.z - start.z) < 170) continue; // not in sight of the grid
        if (gates.some((g) => Math.hypot(a.x - g.x, a.z - g.z) < 110)) continue; // the run into a gate stays clear
        if (spots.some((p) => Math.hypot(a.x - p.x, a.z - p.z) < CFG.gap)) continue;
        if (T.wallDist?.(a.x, a.z) < 30) continue;
        spots.push({ x: a.x, z: a.z, edge: e, dir, lane, s });
        break;
      }
    }
    this.stations = spots;
    for (const p of spots) {
      const lead = this.station(p);
      if (!lead || !cfg.pairs) continue;
      const mate = this.station({ ...p, s: Math.max(8, p.s - CFG.pairGap) }); // (a pair: both come at once)
      if (mate) { lead.mate = mate; mate.mate = lead; }
    }
    if (cfg.blocks) this.buildBlocks(course, cfg.blocks);
  }

  /** A squad car pulled in at the curb, lights going, waiting. */
  station(p) {
    const T = this.traffic;
    const car = T.addAmbientVehicle('police', '#1b1c22', null, {
      at: { edge: p.edge, dir: p.dir, lane: p.lane, s: p.s }, speed: 0, cruise: this.top(), accel: 19, mass: 1.6,
      racer: true, cop: true, hold: true, hunting: false, brakeRate: 30, turnV: CFG.turn, baseTurn: CFG.turn, wander: 0, goal: null,
      siren: 'wail', sirenOn: false, chased: true,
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
    this.cops.push(car);
    return car;
  }

  // --- roadblocks (Race 5+) ----------------------------------------------------------------------------------
  /** Race 5+: a roadblock up the ideal line from the last checkpoint and the finish, on a straight. */
  buildBlocks(course, want) {
    const line = new Polyline((course.line ?? []).flat());
    if (line.length < 260) return;
    const gates = [course.checks[course.checks.length - 1]?.node, course.fin.node].filter(Boolean);
    const used = [];
    let placed = 0;
    for (const gate of gates) {
      if (placed >= want) break;
      const sg = this.lineS(line, gate.x, gate.z);
      if (sg == null) continue;
      for (let i = 0; i < BLOCK.tries; i++) { // (from nearest the gate back to furthest, so the first fit wins)
        const lead = BLOCK.lead[0] + ((BLOCK.lead[1] - BLOCK.lead[0]) * i) / Math.max(1, BLOCK.tries - 1);
        const s = sg - lead;
        if (s < 90 || used.some((u) => Math.abs(u - s) < 130)) continue;
        const spot = this.blockSpot(course, line, s);
        if (!spot) continue;
        this.buildBlock(spot);
        used.push(s);
        placed++;
        break;
      }
    }
  }

  /** Arc length of the point of the course line nearest (x, z). */
  lineS(line, x, z) {
    let best = null, bd = Infinity;
    for (let s = 0; s <= line.length; s += 4) {
      line.sample(s, _p);
      const d = (_p.x - x) ** 2 + (_p.z - z) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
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
   * A roadblock as the police lay one out: the cruisers parked nose to tail along one diagonal from the left
   * kerb to a car-and-a-half gap at the right kerb, noses back at the racer, so the row lies across the street
   * with no slot to thread; blue sawhorses across the face of it, and an orange cone line in front of them.
   */
  /**
   * The cruisers square across the road and spread evenly kerb to kerb (the width sets how many), and a line of
   * sawhorses along in front of them: all the same length, set out by eye, so they lap a little in places and
   * leave a little in others — a block thrown up in a hurry, not laid out to the millimetre.
   */
  buildBlock({ x, z, ux, uz, w }) {
    const rx = -uz, rz = ux; // across the road (to the right of travel)
    const len = this.cruiserLen();
    const n = Math.max(1, Math.min(BLOCK.cars, Math.round(w / (len + BLOCK.slot)))); // about a car per 7 m of street
    const yaw = Math.atan2(rx, rz); // square across the road, nose to the right kerb
    const cars = [];
    for (let i = 0; i < n; i++) {
      const a = -w / 2 + (w / n) * (i + 0.5); // spread evenly, kerb to kerb
      cars.push(this.parkCruiser(x + rx * a, z + rz * a, yaw));
    }
    const across = Math.atan2(ux, uz); // boards square across the street, not down it
    const nh = Math.max(2, Math.min(BLOCK.horses, Math.round(w / BLOCK.horseW)));
    const horses = [];
    for (let i = 0; i < nh; i++) {
      const a = -w / 2 + (w / nh) * (i + 0.5) + (Math.random() - 0.5) * 0.6; // (set out by eye)
      const f = BLOCK.face + (Math.random() - 0.5) * 0.7;
      horses.push(this.sawhorse(x + rx * a - ux * f, z + rz * a - uz * f, across + (Math.random() - 0.5) * 0.16, BLOCK.horseW));
    }
    this.blocks.push({ cars, horses, x, z, ux, uz, w, gap: w / n - len });
  }

  /** A cruiser's length, once (the block is spread out from it). */
  cruiserLen() {
    if (!this.carLen) {
      const model = buildCarModel('police', '#1b1c22');
      this.carLen = model.length;
      model.built.geometry.dispose(); // (a body built only to be measured)
    }
    return this.carLen;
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
    const offsets = [1.45, 0, -1.45], fx = Math.sin(yaw), fz = Math.cos(yaw), r = 1.12;
    const car = {
      id: 'race-block', kind: 'police', parked: true, cop: true, roadblock: true, model, half: model.length / 2,
      offsets, mass: 2.2, elev: 0, caught: false, path: null, speed: 0, yaw, siren: 'wail', sirenOn: true,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x, z, dx: fx, dz: fz }, circles: offsets.map((o) => ({ x: x + fx * o, z: z + fz * o, r })),
    };
    T.cars.push(car);
    return car;
  }

  /** A blue wooden sawhorse, `span` m wide (its share of the street): breakable, and it only slows a racer down. */
  sawhorse(x, z, yaw, span) {
    const BLUE = '#2f5fb8', WHITE = '#f4f4f0', pb = new PartBuilder();
    const board = Math.max(1.2, span - 0.1), leg = board / 2 - 0.3;
    for (const sx of [-leg, leg]) for (const sz of [-0.3, 0.3]) pb.box(sx, 0.45, sz, 0.11, 0.9, 0.11, BLUE); // legs
    for (const sx of [-leg, leg]) pb.box(sx, 0.07, 0, 0.16, 0.14, 0.9, BLUE); // feet
    pb.box(0, 0.92, 0, board, 0.34, 0.16, BLUE); // the board
    pb.box(0, 0.92, 0.09, board, 0.1, 0.02, WHITE); // a white stripe down it
    pb.box(0, 1.11, 0, board, 0.05, 0.22, WHITE); // (a white cap, so it reads from above as well as from the road)
    const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    mesh.name = 'race-sawhorse';
    mesh.position.set(x, groundAt(x, z), z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    this.traffic.scene.add(mesh);
    const collider = this.traffic.city?.world?.addCircle(x, z, 0.9, { sawhorse: true }) ?? null;
    return { x, z, mesh, collider, broken: false, reach: 2.4 };
  }

  /** Sawhorses scatter when a car reaches them (the cruisers stay solid): the block can be clipped, not driven through. */
  breakHorses(dt) {
    if (!this.blocks.length) return;
    if ((this.horseClock = (this.horseClock ?? 0) - dt) > 0) return;
    this.horseClock = 0.1;
    const P = this.player, rivals = this.traffic.cars.filter((c) => c.racer && !c.finished);
    for (const b of this.blocks) for (const h of b.horses) {
      if (h.broken) continue;
      for (const c of [P, ...rivals]) {
        const sp = c === P ? Math.abs(P.speed) : Math.hypot(c.knock?.vx ?? 0, c.knock?.vz ?? 0) || c.speed || 0;
        if (sp < 1.5 || Math.hypot(c.pos.x - h.x, c.pos.z - h.z) > h.reach) continue;
        this.breakHorse(h);
        break;
      }
    }
  }

  breakHorse(h) {
    h.broken = true;
    if (h.collider) this.traffic.city?.world?.remove(h.collider);
    h.collider = null;
    this.traffic.scene.remove(h.mesh);
    h.mesh.geometry.dispose();
    this.player.effects?.smoke?.spawn(h.x, 0.7, h.z, 0.5, 1.5, 0.4, 0.45);
  }

  /** Take every roadblock away: the cruisers out of the traffic and off the scene, the sawhorses and colliders too. */
  removeBlocks() {
    for (const b of this.blocks) {
      for (const c of b.cars) this.traffic.removeSuspect(c);
      for (const h of b.horses) {
        if (h.collider) this.traffic.city?.world?.remove(h.collider);
        h.collider = null;
        if (!h.broken) { this.traffic.scene.remove(h.mesh); h.mesh.geometry.dispose(); }
      }
    }
    this.blocks = [];
  }

  // --- the chase ---------------------------------------------------------------------------------------------
  /** A pursuer's top speed: a touch under your car's own. */
  top() {
    return (this.player.phys?.maxSpeed ?? 44) * CFG.pace;
  }

  /** How many cruisers are after you right now (the active pursuit cap is checked against it). */
  huntingCount() {
    let n = 0;
    for (const c of this.cops) if (c.hunting) n++;
    return n;
  }

  /** You went by: lights, siren, and it pulls out after you. */
  release(car) {
    car.hold = false;
    car.hunting = true;
    car.sirenOn = true;
    car.soft = 2; // (eases out from the curb)
    car.lost = 0;
    car.goal = this.refreshGoal(true);
    car.nextFresh = false;
  }

  /** A racer passed a station: send it — and its pair, while there's room under the cap. Extra cars stay idle. */
  trigger(car) {
    if (!this.racing || this.busted) return;
    let room = this.cap - this.huntingCount();
    if (room <= 0) return;
    this.release(car);
    if (--room > 0 && car.mate?.hold && !car.mate.hunting) this.release(car.mate);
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
    if (!best || (!force && this.goal?.node === best.id)) return this.goal;
    this.goal = { node: best.id, dist: this.distancesTo(best.id) };
    for (const c of this.cops) if (c.hunting) { c.goal = this.goal; c.nextFresh = false; } // (each looks again at its next turn)
    return this.goal;
  }

  /** Per frame. `racing`: the race is on (not the grid, not over). */
  update(dt, racing) {
    this.racing = racing;
    if (this.busted) this.smoke(dt);
    if (racing) this.started = true;
    else if (this.started) { this.started = false; this.removeBlocks(); } // (over: the roadblocks come away)
    if (racing) this.breakHorses(dt);
    if (!this.cops.length) return;
    const P = this.player, T = this.traffic, top = this.top();
    this.cool = Math.max(0, this.cool - dt);
    // boxed in and held under ~15 mph by cruisers: that's a bust too (Races 5+, where they hunt in pairs)
    if (racing && !this.busted && this.cfg.blocks) this.pinned(dt);
    let hunting = 0;
    for (const c of this.cops.slice()) {
      if (!c.path) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (c.hold) {
        if (racing && !this.busted && d < CFG.trigger) this.trigger(c);
        continue;
      }
      if (!c.hunting) { // gave up and drove off: gone once it's out of sight
        if (c.gone && d > 140 && !T.sight?.sees(c.pos.x, c.pos.z, { r: 4 })) this.remove(c);
        continue;
      }
      if (!racing || this.busted) { this.standDown(c); continue; }
      hunting++;
      // flat out a touch under your top speed; dropping back for a moment after landing a hit
      c.backOff = Math.max(0, (c.backOff ?? 0) - dt);
      c.cruise = c.backOff > 0 ? Math.max(6, Math.abs(P.speed) - 6) : top;
      // well back and out of sight for a while: it's lost you
      c.lost = d > CFG.lostD && !T.sight?.sees(c.pos.x, c.pos.z, { r: 4 }) ? (c.lost ?? 0) + dt : 0;
      if (d > CFG.giveUp || c.lost > CFG.lostT) {
        this.giveUp(c);
        if (!--hunting && !this.cops.some((o) => o.hunting)) this.hud.toast('SHOOK OFF THE POLICE', 1800, 'caught');
      }
    }
    if (hunting && (this.goalClock -= dt) <= 0) { this.goalClock = 0.35; this.refreshGoal(); }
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

  /**
   * Where a pursuer's driver heads (ai-pilot.js): where you'll be by the time it gets there (closer in, right
   * at you), with the road distances to the junction ahead of you for when there's no clear run.
   */
  aim(c) {
    const P = this.player, d = Math.hypot(P.pos.x - c.pos.x, P.pos.z - c.pos.z);
    const v = c.knock ? Math.hypot(c.knock.vx, c.knock.vz) : c.speed, t = d < 14 ? 0.15 : Math.min(1.4, d / Math.max(12, v));
    return { x: P.pos.x + P.vel.x * t, z: P.pos.z + P.vel.y * t, dist: this.goal?.dist };
  }

  /** Busted (it pulls up by you, lights and siren going) or the race is over (it pulls up, siren off). */
  standDown(c) {
    c.hunting = false;
    c.goal = null;
    c.cruise = 0;
    c.sirenOn = this.busted;
  }

  /** Lost you: siren off, it drives on and leaves once it's out of sight. */
  giveUp(c) {
    c.hunting = false;
    c.gone = true;
    c.goal = null;
    c.sirenOn = false;
    c.cruise = 13;
    c.ai = null; // back to the lanes, like any car
    if (c.knock?.drive) this.traffic.recoverAgile(c, c.knock.x, c.knock.z);
  }

  remove(c) {
    this.traffic.removeSuspect(c);
    const i = this.cops.indexOf(c);
    if (i >= 0) this.cops.splice(i, 1);
  }

  /**
   * The player and squad car `car` touched (car.js → traffic.onPlayerHit), closing at `closing` m/s. True if
   * it's one of ours (it takes no shove: a heavy squad car rides it out). A roadblock cruiser is a crash, not
   * a takedown. Bumping a stationed one sets it off; a pursuer's hit lands one of the two, then it backs off.
   */
  hit(car, closing) {
    if (!car.cop) return false;
    if (car.roadblock) return true; // a cruiser stood across the road: solid, but it never counts as a hit
    if (car.hold) { this.trigger(car); return true; }
    if (!car.hunting || this.busted || closing < CFG.hitMin || this.cool > 0) return true;
    this.cool = CFG.backOff;
    car.backOff = CFG.backOff;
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
    for (const c of this.cops) this.traffic.removeSuspect(c);
    this.cops = [];
    this.stations = [];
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
