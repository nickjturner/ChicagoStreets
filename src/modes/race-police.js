// race-police.js — Street Race's police, from Race 3. After your second straight win the police have been told
// street racers are out (race.js puts the word up), and from then on every course has squad cars stationed at
// the curb at points along it, facing the way the race runs, lights going: two in Race 3, three in Race 4,
// four from Race 5 — where, isn't shown: a squad car only comes up on the maps once it's after you, and the
// only words on screen are SHOOK OFF THE POLICE and BUSTED. Drive by one and its siren starts
// and it comes after you, a touch slower than your own top speed — a clean run shakes it, but a corner taken
// slow, a crash or a jam of traffic lets it catch you. It heads for where you're going on the real streets
// (either way down a one-way), lines up on you and rams. In Races 3 and 4 the second hit busts you, from
// Race 5 the first: the car spins out, smoke pours from under the bonnet, and the race (and the streak) is
// over. Crash and stop (up on a sidewalk, against a wall) and a squad car close by leaves the road and slides
// into you. A squad car that falls well back and out of sight gives up and drives off.
const TRIGGER = 42; // m: drive by a stationed squad car this close and it comes after you
const PACE = 0.92; // a pursuer's top speed, as a share of your car's own
const TURN = 21; // m/s it takes corners at
const HIT_MIN = 2; // m/s of closing speed that counts as a hit (a scrape doesn't)
const BACK_OFF = 1.6; // s a squad car drops back after landing a hit (one hit, not a string of them)
const GIVE_UP = 320; // m: further back than this, it gives up
const LOST_T = 7; // s well back (LOST_D) and out of sight: it gives up
const LOST_D = 140;
const GAP = 150; // m at least between two stations
const LEAD = 1.2; // s: a pursuer heads for the junction you'll be at about this far ahead
const LUNGE_D = 18; // m: this close to you crawling or stopped (off the road, against a wall), it leaves the lane and goes for you
const LUNGE_SLOW = 6; // m/s: your speed under which it may
// where along the course they stand (shares of its length), kept to the middles of the legs — the checkpoints
// sit at about a third and two thirds, and the run into a gate stays clear
const SPREAD = { 2: [0.47, 0.82], 3: [0.17, 0.5, 0.83], 4: [0.15, 0.43, 0.6, 0.86] };

/** Race n's police: how many squad cars are stationed on the course (none before Race 3), and the hits that bust you. */
export const policeFor = (n) => ({ stations: n >= 5 ? 4 : n === 4 ? 3 : n === 3 ? 2 : 0, bust: n >= 5 ? 1 : 2 });

export class RacePolice {
  constructor({ traffic, player, hud, rig, input, distancesTo }) {
    Object.assign(this, { traffic, player, hud, rig, input, distancesTo });
    this.cops = [];
    this.limit = 2;
    this.hits = 0;
    this.busted = false;
    this.locked = false; // we hold the controls (a bust)
    this.racing = false;
    this.goal = null; // { node, dist }: shortest road distances to the junction ahead of the player
    this.goalClock = 0;
    this.cool = 0;
    this.lightbar = null; // (main.js: ambient.js's flashing lightbar)
  }

  /** Station Race n's squad cars along the course's route (course.steps, race.js). */
  setup(course, n) {
    this.clear();
    const { stations, bust } = policeFor(n);
    this.limit = bust;
    if (!stations || !course.steps?.length) return;
    const T = this.traffic, total = course.routeLen, a = {};
    const start = course.start.node, gates = [...course.checks.map((c) => c.node), course.fin.at ?? course.fin.node];
    const spots = [];
    for (const share of SPREAD[stations] ?? SPREAD[4]) {
      const want = total * share;
      const mid = (st) => Math.abs(st.s0 + st.d.edge.len / 2 - want);
      const order = course.steps.slice().sort((p, q) => mid(p) - mid(q));
      for (const st of order.slice(0, 16)) {
        const { edge: e, dir } = st.d;
        if (e.len < 55 || e.br || e.closed || T.decks?.byEdge?.get(e)) continue; // a proper block, not a bridge or a deck
        const lanes = T.lanesFor(e), lane = lanes.length - 1, path = T.lanePath(e, dir, lane); // the curb lane
        if (path.length < 40) continue;
        const s = Math.max(16, Math.min(path.length - 22, want - st.s0));
        path.sample(s, a);
        if (Math.hypot(a.x - start.x, a.z - start.z) < 170) continue; // not in sight of the grid
        if (gates.some((g) => Math.hypot(a.x - g.x, a.z - g.z) < 110)) continue; // the run into a gate stays clear
        if (spots.some((p) => Math.hypot(a.x - p.x, a.z - p.z) < GAP)) continue;
        if (T.wallDist?.(a.x, a.z) < 30) continue;
        spots.push({ x: a.x, z: a.z, edge: e, dir, lane, s });
        break;
      }
    }
    for (const p of spots) this.station(p);
  }

  /** A squad car pulled in at the curb, lights going, waiting. */
  station(p) {
    const T = this.traffic;
    const car = T.addAmbientVehicle('police', '#1b1c22', null, {
      at: { edge: p.edge, dir: p.dir, lane: p.lane, s: p.s }, speed: 0, cruise: this.top(), accel: 19, mass: 1.6,
      racer: true, cop: true, hold: true, hunting: false, brakeRate: 30, turnV: TURN, baseTurn: TURN, wander: 0, goal: null,
      siren: 'wail', sirenOn: false, chased: true,
    });
    if (!car) return;
    this.lightbar?.(car.model, 'police');
    // in at the curb, clear of the traffic going by (its lane is where it pulls out to)
    const off = Math.max(0, p.edge.w / 2 - 1.15 - T.lanesFor(p.edge)[p.lane]);
    car.bump.x = -car.pos.dz * off;
    car.bump.z = car.pos.dx * off;
    T.place(car);
    car.pos.x += car.bump.x; // (the traffic sees where it really sits)
    car.pos.z += car.bump.z;
    this.cops.push(car);
  }

  /** A pursuer's top speed: a touch under your car's own. */
  top() {
    return (this.player.phys?.maxSpeed ?? 44) * PACE;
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

  /** The junction the player will reach about LEAD s from now, and the road distances to it (shared by every pursuer). */
  refreshGoal(force = false) {
    const P = this.player, T = this.traffic, ax = P.pos.x + P.vel.x * LEAD, az = P.pos.z + P.vel.y * LEAD;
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
    if (!this.cops.length) return;
    const P = this.player, T = this.traffic, top = this.top();
    this.cool = Math.max(0, this.cool - dt);
    let hunting = 0;
    for (const c of this.cops.slice()) {
      if (!c.path) continue;
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      if (c.hold) {
        if (racing && !this.busted && d < TRIGGER) this.release(c);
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
      // you've stopped or crawled somewhere its lane can't reach (a sidewalk, a plaza, the far carriageway):
      // close by and roughly ahead of it, it leaves the road and slides into you
      c.lungeCool = Math.max(0, (c.lungeCool ?? 0) - dt);
      if (!c.knock && !(c.backOff > 0) && !c.lungeCool && d < LUNGE_D && d > 2.5 && Math.abs(P.speed) < LUNGE_SLOW && Math.abs((P.elev ?? 0) - (c.elev ?? 0)) < 1.5) {
        const dx = P.pos.x - c.pos.x, dz = P.pos.z - c.pos.z;
        if ((dx * c.pos.dx + dz * c.pos.dz) / d > 0.45) this.lunge(c, dx, dz, d);
      }
      // well back and out of sight for a while: it's lost you
      c.lost = d > LOST_D && !T.sight?.sees(c.pos.x, c.pos.z, { r: 4 }) ? (c.lost ?? 0) + dt : 0;
      if (d > GIVE_UP || c.lost > LOST_T) {
        this.giveUp(c);
        if (!--hunting && !this.cops.some((o) => o.hunting)) this.hud.toast('SHOOK OFF THE POLICE', 1800, 'caught');
      }
    }
    if (hunting && (this.goalClock -= dt) <= 0) { this.goalClock = 0.35; this.refreshGoal(); }
  }

  /**
   * Off the lane and straight at you: the slide a knocked car makes (traffic.js — walls, kerbs and other cars
   * all count), aimed at you and swinging its nose round as it goes; it rejoins a lane once it comes to rest.
   */
  lunge(c, dx, dz, d) {
    const r = c.model.root, v = Math.max(9, Math.min(16, c.speed + 5));
    const yaw = c.yaw ?? Math.atan2(c.pos.dx, c.pos.dz), turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw));
    c.knock = { x: r.position.x, z: r.position.z, yaw, vx: (dx / d) * v, vz: (dz / d) * v, w: turn * 2.5, t: 0, still: 0, roll: 0 };
    c.bump.x = c.bump.z = c.bump.vx = c.bump.vz = 0;
    c.speed = 0;
    c.weave = c.weaveV = c.weaveT = 0;
    c.lungeCool = 3.5;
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
  }

  remove(c) {
    this.traffic.removeSuspect(c);
    const i = this.cops.indexOf(c);
    if (i >= 0) this.cops.splice(i, 1);
  }

  /**
   * The player and squad car `car` touched (car.js → traffic.onPlayerHit), closing at `closing` m/s. True if
   * it's one of ours (it takes no shove: a heavy squad car rides it out). Bumping a stationed one sets it off;
   * a pursuer's hit counts, then it backs off a moment.
   */
  hit(car, closing) {
    if (!car.cop) return false;
    if (car.hold) { if (this.racing && !this.busted) this.release(car); return true; }
    if (!car.hunting || this.busted || closing < HIT_MIN || this.cool > 0) return true;
    this.cool = BACK_OFF;
    car.backOff = BACK_OFF;
    this.hits++;
    this.rig?.addShake?.(0.5);
    if (this.hits >= this.limit) this.bust(car);
    return true;
  }

  /** Busted: the car spins out away from the hit, the controls go dead and the bonnet smokes. */
  bust(car) {
    this.busted = true;
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = -(car.pos.x - P.pos.x) * fz + (car.pos.z - P.pos.z) * fx; // + = hit from the right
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
    if (this.locked) { this.input.cutscene = false; this.locked = false; }
    this.player.spin = null;
    this.busted = false;
    this.hits = 0;
    this.goal = null;
    this.cool = 0;
    this.racing = false;
  }

  /** Minimap markers: only a squad car that's after you (flashing) — the stationed ones are for you to spot. */
  blips() {
    return this.cops.filter((c) => c.path && c.hunting).map((c) => ({ x: c.pos.x, z: c.pos.z, kind: 'police', hunting: true }));
  }

  /** The squad cars running their sirens (ambient.js places them in the mix). */
  sirenCars() {
    return this.cops.filter((c) => c.sirenOn && c.path);
  }

}
