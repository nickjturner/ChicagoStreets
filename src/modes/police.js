// police.js — Police Pursuit: dispatch picks a random Loop intersection and car colour, the suspect
// potters along the lanes like traffic until it's on screen with the cruiser, then flees. A ram at 15 mph or
// more is a takedown: a hit square on its tail only makes it fishtail (its driver gathers it up), while one on
// its side or its nose spins it out if it is moving — and once the spin stops, it's busted. Fleeing, it drives
// like a getaway driver (ai-pilot.js, the street race's
// free driver): off the lanes, for a bolt-hole a few blocks off that it's nearer than you are, on the far
// side from you, by roads that keep clear of the cruiser (re-planned as you close in or cut it off) —
// cutting corners across sidewalks and plazas, the wrong way down one-ways, threading through the traffic,
// swerving as it goes and dodging the cruiser; your rams really shove it. Once it's lost you it eases back
// onto the lanes.
// The cruiser's roof lightbar flashes red / blue through emissive lamp tags — no real lights.
//   • A shift is 5 minutes long. Dispatch calls come in back to back, and the shift gets harder as it runs:
//     the suspect (and the streak) grows quicker and gives you less grace once it's out of sight.
//   • Each call gives you 30 s to catch the suspect, counted from when you reach the scene (within ON_SCENE
//     of where it was stolen) or first see it from close by — not shown, kept internal. A far-off sighting
//     does not start the clock or spook the suspect: it stays on the lanes until the cruiser is close. Once
//     that's gone it gets away as soon as the cruiser has lost sight of it every way round — behind buildings,
//     down a tunnel or further off than it can be followed — not merely off screen (a moment's grace round a corner).
//   • The top of the HUD is two pills: the shift clock, and SHIFT SCORE.
//   • Scoring: each bust pays by how quick the intercept was, multiplied by the arrest streak
//     (×1, ×1.5, ×2 … ×4). An escape costs points and ends the streak; every collateral crash into
//     traffic costs points too (a Major hit at 15 mph or more more than a Minor one under it), and a
//     Bump against street furniture a little as well. The shift score and the shift clock are on the HUD.
//   • At 0:00 no new call goes out, but a call already open can still be finished (overtime); the shift
//     then ends with its summary card — arrests, escapes, collateral and the score — and a new shift starts.
//   • The record streak, best bust and best shift score persist.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels } from '../materials.js';
import { inRing } from '../mapData.js';
import { hitTier } from './collisions.js';
import { segmentHitsBox } from '../collision.js';
import { load, save } from '../save.js';
import { policeStats as readStats, policeLine as statLine } from './mode-stats.js';

const TAKEDOWN = 15 / 2.237; // 15 mph in m/s
const SPIN_MIN = 2; // m/s: a suspect going slower than this is not moving, so it cannot be spun out
const SPIN_T = 1.3; // s a spun-out suspect turns and slides before it comes to rest and is busted
const SPIN_W = 3.4; // rad/s it spins away from the hit
export const nextCallDelay = () => 5 + Math.random() * 10; // seconds from a catch / lost suspect to the next call (also Fire Dispatch's gap)
const CATCH_T = 30; // s to catch the suspect, from reaching the scene; after that it gets away once out of sight
const ON_SCENE = 150; // m from where the car was stolen (or from the suspect) that counts as close enough to spot it and reach the scene
const FLEE_MIN = 260, FLEE_MAX = 650; // m: how far off a fleeing suspect's bolt-hole is
const CRASH = 90; // points off for each collateral Major hit into traffic (15 mph or more)
const MINOR_CRASH = 30; // … and for each Minor one, under 15 mph
const BUMP = 10; // … and for each Bump: street furniture clipped
const SHIFT = 300; // s in one shift: 5 minutes
const ESCAPE = 300; // points off when a suspect gets away
const WARN = 30; // s left when the shift clock starts pulsing and the warning shows
const END_CARD = 8; // s the end-of-shift card shows before the next shift
const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const pts = (n) => n.toLocaleString('en-US');
/**
 * How hard a chase is. `ramp` is how far through the shift it is (0 at the start, 1 at the end) and
 * `streak` the arrests in a row going into it: both make the suspect quicker and quicker to slip away.
 */
const pressure = (ramp, streak) => ({
  cruise: 30 + ramp * 8 + Math.min(8, streak * 1.2), // the suspect's getaway speed (m/s) once chased
  accel: 12 + ramp * 3 + Math.min(4, streak * 0.6),
  escapeDist: Math.max(230, 460 - streak * 35 - ramp * 80), // this far ahead: SUSPECT PULLING AWAY (a warning)
  grace: Math.max(1, 2 - streak * 0.15 - ramp * 0.5), // seconds out of sight (the window gone) before it's away
});
const EYE = 1.3, ROOF = 1.3; // m over the road: the cruiser driver's eye, and the suspect's roof (what's sighted)
const SIGHT_NEAR = 4; // m: building squares this close to either car don't cut the line (a car hugging a wall still sees past it)
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const COLORS = [['Red', '#d8343a'], ['Blue', '#2f6fd6'], ['Green', '#2f9a4a'], ['Yellow', '#f2c14e'], ['Orange', '#f07a2a'], ['Purple', '#7b3fa0'], ['Silver', '#b9bfcc'], ['Teal', '#1fa39a']];

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();

export class PolicePursuit {
  constructor({ traffic, hud, map, scene, player, camera, city, pilot }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, pilot });
    this.active = false;
    this.siren = false; // lights on (a live call): traffic pulls over
    this.suspect = null;
    this.clock = 0;
    this.timer = 0; // countdown to the next step (dispatch / clear a caught suspect)
    this.chaseTime = 0; // seconds since the current call went out
    this.hiddenFor = 0; // seconds the suspect has been off screen
    // Loop intersections that make a readable dispatch: two named streets meeting, drivable away
    const loop = map.elevated.corners;
    this.calls = [];
    for (const n of map.nodes) {
      if (!loop || !inRing(n.x, n.z, loop) || !traffic.out[n.id]?.length || map.freight?.wallDist?.(n.x, n.z) < BOUNDARY_CLEAR) continue; // (a block clear of the boundary track)
      const names = [...new Set((map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor).map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length >= 2) this.calls.push({ node: n, label: `${names[0]} & ${names[1]}` });
    }
    // a bobbing chevron over the suspect so it can be spotted in traffic
    const geo = new THREE.ConeGeometry(0.75, 1.3, 4).rotateX(Math.PI);
    this.marker = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff3b4a' }));
    this.marker.visible = false;
    scene.add(this.marker);
    traffic.onPlayerHit = (car, speed) => this.onHit(car, speed);
  }

  start() {
    this.active = true;
    this.stats = this.load();
    this.newShift();
  }

  /** A fresh 5-minute shift: clock reset, score and streak back to zero, a call in a moment. */
  newShift() {
    this.clear();
    this.streak = 0; // arrests in a row this shift
    this.score = 0;
    this.arrests = 0; // arrests and escapes this shift, for the end-of-shift card
    this.escapes = 0;
    this.collateral = 0; // collateral crashes into traffic this shift
    this.minorCollateral = 0; // … and Minor ones this shift
    this.bumpCollateral = 0; // … and Bumps (street furniture) this shift
    this.crashes = 0; // … and in the current chase
    this.minorCrashes = 0; // Minor collisions in the current chase
    this.bumpCrashes = 0; // Bumps in the current chase
    this.bumpMark = this.player.bumps ?? 0; // the player's running Bump count, as last seen
    this.shiftLeft = SHIFT;
    this.overTime = 0; // seconds of overtime run past the 5 minutes
    this.overtime = false; // the clock has run out: an open call may still be finished, no new ones
    this.finished = false;
    this.press = null;
    this.warned30 = false;
    this.timer = 1.2;
    this.hud.toast('NEW SHIFT · 5 MINUTES', 2000, 'mode');
    this.hudUpdate();
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.finished = true;
    this.overtime = false;
    this.clear();
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  load() {
    return readStats();
  }

  /** The Mode Select card's lines: the best shift score and the record arrests, or a note that there is none. */
  static bestLine() {
    return statLine();
  }
  bestLine() {
    return statLine();
  }

  /** How far through the shift we are: 0 at the start, 1 at 0:00 (and in overtime). */
  ramp() {
    return Math.max(0, Math.min(1, 1 - this.shiftLeft / SHIFT));
  }

  save() {
    save('police', this.stats);
  }

  clear() {
    if (this.suspect) this.traffic.removeSuspect(this.suspect);
    this.suspect = null;
    this.marker.visible = false;
  }

  dispatch() {
    if (this.finished) return;
    if (this.shiftLeft <= 0) { this.endShift(); return; } // no new call once the 5 minutes are up
    const p = this.player.pos;
    // somewhere a short drive away: not on top of us, not across the city
    const open = (c) => !this.city?.eggs?.spawnBlocked?.(c.node.x, c.node.z); // not the parade's block
    const pool = this.calls.filter((c) => { const d = Math.hypot(c.node.x - p.x, c.node.z - p.z); return d > 140 && d < 650 && open(c); });
    const tries = pool.length ? pool : this.calls.filter(open);
    for (let k = 0; k < 8 && tries.length; k++) {
      const call = tries[Math.floor(Math.random() * tries.length)];
      const [name, hex] = COLORS[Math.floor(Math.random() * COLORS.length)];
      const car = this.traffic.addSuspect(hex, call.node.id);
      if (!car) continue;
      // its getaway driver: free of the lanes only while it's being chased
      this.flee = null;
      this.pilot?.attach(car, (c) => this.aim(c), { wantFree: (c) => c.chased && !c.caught, swerve: 2.2 });
      const ramp = this.ramp();
      this.suspect = car;
      this.callAt = { x: call.node.x, z: call.node.z }; // where it was stolen: the catch clock starts once you're here
      this.onScene = false;
      this.chaseTime = 0; // (seconds since you reached the scene: the catch window, and the bust's pay)
      this.hiddenFor = 99; // not seen yet: it starts off unhurried
      this.spotted = false; // the escape rules only start once it has seen the cruiser
      this.crashes = 0;
      this.minorCrashes = 0;
      this.bumpCrashes = 0;
      this.bumpMark = this.player.bumps ?? 0;
      this.warned = false;
      this.press = pressure(ramp, this.streak);
      this.hud.toast(`DISPATCH: ${name} car stolen at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2; // nothing suitable this time: try again shortly
  }

  /**
   * Called by the player car on contact with any traffic car, with the contact point (px, pz). True = the
   * pursuit takes the hit (no knock impulse); false = the usual bump and shove.
   */
  onHit(car, speed, closing = 0, px = 0, pz = 0) {
    if (!this.active) return false;
    if (car !== this.suspect) {
      // collateral: a real hit into other traffic during a live chase (not a scrape), once per car per moment
      const tier = this.clock - (car.lastCopHit ?? -9) > 1.5 ? hitTier(this.player.impact) : null;
      if (this.suspect && !this.suspect.caught && tier) {
        car.lastCopHit = this.clock;
        if (tier === 'major') { this.crashes++; this.hud.toast(`COLLATERAL  −${CRASH}`, 900, 'lost'); }
        else { this.minorCrashes++; this.hud.toast(`COLLATERAL (MINOR)  −${MINOR_CRASH}`, 900, 'lost'); }
      }
      return false;
    }
    if (car.caught || car.spinning) return true; // pulled over, or already spinning out: it rides the hit out
    if (speed < TAKEDOWN) return false; // under 15 mph: a bump, not a takedown
    // where the hit landed: square on its tail it fishtails, on its side or its nose it spins out
    if (this.hitZone(car, px, pz) === 'back') { this.fishtail(car, px, pz); return false; } // (the shove still lands: no bust)
    if (this.moving(car) < SPIN_MIN) return false; // standing still: nothing to spin, so it just takes the shove
    this.spinOut(car, px, pz);
    return false; // (the usual shove sets it spinning: spinStep takes over from here)
  }

  /** Which part of the suspect took the hit, from the contact point (px, pz): 'back', 'front' or 'side'. */
  hitZone(car, px, pz) {
    const yaw = car.yaw ?? car.model.root.rotation.y;
    const dx = px - car.pos.x, dz = pz - car.pos.z;
    const along = dx * Math.sin(yaw) + dz * Math.cos(yaw); // + = toward its nose
    const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)), half = car.half ?? 2.4;
    if (along < -half * 0.4 && across < half * 0.55) return 'back'; // square on the tail
    if (along > half * 0.3) return 'front';
    return 'side';
  }

  /** How fast the suspect is really going, m/s: its slide while it drives free, its lane speed otherwise. */
  moving(car) {
    const k = car.knock;
    return k ? Math.hypot(k.vx, k.vz) : car.speed;
  }

  /**
   * A hit square on the suspect's tail: the back end steps out and its driver gathers it up — never a bust.
   * The usual shove lands this frame (onHit returns false); the kick goes in on the next one.
   */
  fishtail(car, px, pz) {
    const yaw = car.yaw ?? car.model.root.rotation.y, dir = Math.cos(yaw) * (px - car.pos.x) - Math.sin(yaw) * (pz - car.pos.z) >= 0 ? -1 : 1;
    car.fishtail = { dir, t: 0.6, done: false };
  }

  /** A hit on its side or nose at 15 mph or more: it spins out away from the hit, then it's busted. */
  spinOut(car, px, pz) {
    const yaw = car.yaw ?? car.model.root.rotation.y, dir = Math.cos(yaw) * (px - car.pos.x) - Math.sin(yaw) * (pz - car.pos.z) >= 0 ? -1 : 1;
    car.spinning = { t: SPIN_T, dir, applied: false };
  }

  /**
   * A frame of a spin-out: the first one turns the shove into the spin and takes the car off its driver, then
   * the tyres scrub the slide off and the spin runs out. When it has come to rest, it's busted.
   */
  spinStep(s, dt) {
    const sp = s.spinning, k = s.knock;
    this.marker.visible = false;
    if (k && !sp.applied) {
      sp.applied = true;
      k.drive = false; // the driver has lost it: from here it slides free (traffic.js) and turns on its tyres
      k.t = 0; // (a fresh slide: none of the age of the knock it was driving with)
      k.still = 0;
      k.w = sp.dir * SPIN_W;
    }
    if ((sp.t -= dt) <= 0) this.pullOver(s);
  }

  /** It has stopped spinning: the driver is busted and the car is towed away a moment later. */
  pullOver(car) {
    car.spinning = null;
    car.caught = true;
    car.knock = null; // (it stays where the spin left it, brake lights on, till it's towed)
    car.speed = 0;
    this.bust();
    this.nextCall = nextCallDelay();
    this.timer = Math.min(3.2, this.nextCall - 0.5);
  }

  /** A bust: intercept time × streak multiplier, less collateral; the streak and the record move on. */
  bust() {
    const t = this.chaseTime, mult = Math.min(4, 1 + this.streak * 0.5);
    const base = Math.max(250, Math.round(1500 - t * 14)); // a minute and a half's chase still pays something
    const score = Math.max(0, Math.round(base * mult) - this.crashes * CRASH - this.minorCrashes * MINOR_CRASH - this.bumpCrashes * BUMP);
    this.streak++;
    this.arrests++;
    this.collateral += this.crashes;
    this.minorCollateral += this.minorCrashes;
    this.bumpCollateral += this.bumpCrashes;
    this.score += score;
    const st = (this.stats = this.load()); // the latest record: another tab may have saved since this shift began
    st.record = Math.max(st.record, this.streak);
    st.bestBust = Math.max(st.bestBust, score);
    st.busts++;
    this.save();
    this.hud.cue('chime'); // (just the card with the points: no banner over it)
    this.hud.card('BUSTED', [`+${pts(score)} points`], 5200);
  }

  /**
   * The suspect got away: points off for the escape, and the streak ends. During overtime this is the
   * last thing that happens in the shift (update ends it).
   */
  escaped(why) {
    const was = this.streak;
    this.streak = 0;
    this.escapes++;
    this.collateral += this.crashes;
    this.minorCollateral += this.minorCrashes;
    this.bumpCollateral += this.bumpCrashes;
    this.score -= ESCAPE;
    this.hud.toast(`${why} · −${pts(ESCAPE)}`, 2600, 'lost');
    if (was >= 2) this.hud.card(`STREAK ENDED AT ${was}`, [`Record ${this.stats.record} · Shift ${pts(this.score)}`], 4200);
    this.clear();
    this.timer = nextCallDelay();
  }

  /**
   * The shift's over: the card gives the score and what made it (arrests, escapes, collateral). A new
   * shift starts when the card goes, in newShift.
   */
  endShift() {
    if (this.finished) return;
    this.finished = true;
    this.overtime = false;
    this.siren = false;
    this.clear();
    const st = (this.stats = this.load()), best0 = st.bestShift ?? 0, record = this.score > best0; // (the latest record)
    st.bestShift = Math.max(best0, this.score);
    this.save();
    this.hud.card(`SHIFT COMPLETE - ${pts(this.score)}`, [
      `${this.arrests} arrested`,
      `${this.escapes} escaped`,
      `${this.collateral} collateral`,
      record ? 'New best shift' : `Best shift ${pts(best0)}`,
    ], END_CARD * 1000 - 500);
    this.hud.cue(this.score > 0 ? 'chime' : 'fail');
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.cardUntil = this.clock + END_CARD;
    this.timer = END_CARD;
  }

  /**
   * Mission panel: two pills — the shift clock (pulsing for the last 30 s and in overtime) and the shift
   * score. The window to catch the suspect is kept internal.
   */
  hudUpdate() {
    if (!this.active) return;
    if (this.finished) { this.hud.setMission({ timer: null, tank: `SHIFT OVER · SCORE ${pts(this.score)}` }); return; }
    const late = this.overtime || this.shiftLeft <= WARN;
    const clockTxt = this.overtime ? 'OVERTIME' : fmtT(Math.ceil(this.shiftLeft));
    this.hud.setMission({ timer: clockTxt, tank: `SHIFT SCORE ${pts(this.score)}`, stack: true, urgent: late });
  }

  update(dt) {
    this.clock += dt;
    // lightbar: alternating red / blue double flashes — only while there's a live call to answer
    this.siren = this.active && !!this.suspect && !this.suspect.caught && !this.suspect.spinning; // (a spin-out is a bust)
    const t = (this.clock * 3.2) % 2, ph = t % 1, on = this.siren && (ph < 0.2 || (ph > 0.32 && ph < 0.52));
    lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
    lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    if (!this.active) return;

    // the shift clock: 5 minutes. At 0:00 no new call goes out, but a call already open can be finished
    // (overtime) — the shift ends as soon as no call is open any more.
    if (!this.finished) {
      if (this.overtime) this.overTime += dt;
      else {
        this.shiftLeft = Math.max(0, this.shiftLeft - dt);
        if (this.shiftLeft <= WARN && !this.warned30) {
          this.warned30 = true;
          this.hud.toast('30 SECONDS LEFT ON SHIFT', 2000, 'dispatch');
        }
        if (this.shiftLeft <= 0) {
          this.overtime = true;
          // an open call can still be finished; with none, update ends the shift this frame
          if (this.suspect && !this.suspect.caught) this.hud.toast('SHIFT OVER — FINISH THIS CALL', 3000, 'dispatch');
        }
      }
    }

    const s = this.suspect;
    if (s?.spinning) this.spinStep(s, dt); // spun out: it turns, slides and stops, and then it's busted
    else if (s) {
      // a hit square on its tail (onHit): the back end steps out and its driver gathers it up — never a bust
      if (s.fishtail) {
        const f = s.fishtail;
        if (!f.done && s.knock) {
          s.knock.w += f.dir * 2.2;
          if (s.knock.drive) s.knock.stun = Math.max(s.knock.stun ?? 0, 0.5); // (its driver needs a moment to catch it)
          f.done = true;
        }
        if ((f.t -= dt) <= 0) s.fishtail = null;
      }
      this.marker.visible = !s.caught && !!s.path;
      if (s.model.root.visible) this.marker.position.set(s.model.root.position.x, s.model.root.position.y + 4.2 + Math.sin(this.clock * 4) * 0.25, s.model.root.position.z);
      this.marker.rotation.y += dt * 2;
      // it gets away only once the chase window has run and the suspect has seen the cruiser: out of sight
      // (a moment's grace round corners)
      if (!s.caught) {
        const P = this.player.pos;
        const nearScene = Math.hypot(P.x - this.callAt.x, P.z - this.callAt.z) < ON_SCENE;
        const nearSuspect = Math.hypot(s.pos.x - P.x, s.pos.z - P.z) < ON_SCENE;
        // a far-off sighting is no sighting: the suspect stays on the lanes and the clock stays stopped
        const seen = this.onScreen(s) && (nearScene || nearSuspect);
        // harder as the shift runs on (and with the streak): quicker, sooner gone, less grace
        const X = this.press = pressure(this.ramp(), this.streak);
        // once spotted, it's in sight while the cruiser has a clear line to it any way round, not just on
        // screen: a U-turn that puts it behind you hasn't lost you. Buildings, a tunnel lid or escapeDist break it.
        const inSight = seen || (this.spotted && this.inSight(s, X.escapeDist));
        this.hiddenFor = inSight ? 0 : this.hiddenFor + dt;
        // easy to reach, hard to catch: it potters along like traffic until it's close on screen with the
        // cruiser, then floors it (and keeps fleeing hard for a few seconds after slipping out of sight)
        s.chased = inSight || this.hiddenFor < 3;
        if (seen) this.spotted = true;
        // the catch clock: from reaching the scene (or seeing the suspect from close by, if that's first)
        if (!this.onScene && (this.spotted || nearScene)) this.onScene = true;
        if (this.onScene) this.chaseTime += dt;
        // (it eases off when it slows to traffic pace, never stamping on the brakes for no reason)
        const want = s.chased ? X.cruise : 15;
        s.cruise = want >= s.cruise ? want : Math.max(want, s.cruise - 3 * dt);
        s.accel = s.chased ? X.accel : 7;
        s.turnV = s.chased ? 17 : 12; // (its corner speed, driving free)
        this.gap = Math.hypot(s.pos.x - this.player.pos.x, s.pos.z - this.player.pos.z);
        if (this.spotted && this.gap > X.escapeDist * 0.72 && !this.warned) { this.warned = true; this.hud.toast('SUSPECT PULLING AWAY!', 1600, 'lost'); }
        if (this.gap < X.escapeDist * 0.6) this.warned = false;
        // the window to catch it gone: it gets away as soon as it's out of the cruiser's sight every way round
        // (a moment's grace round corners)
        if (this.spotted && this.chaseTime >= CATCH_T && this.hiddenFor > X.grace) this.escaped('SUSPECT GOT AWAY');
      }
    }
    // bump collateral: street furniture clipped during a live chase costs a little
    const bp = this.player.bumps ?? 0;
    if (this.suspect && !this.suspect.caught && bp > this.bumpMark) {
      this.bumpCrashes += bp - this.bumpMark;
      this.hud.toast(`COLLATERAL (BUMP)  −${pts(BUMP)}`, 800, 'lost');
    }
    this.bumpMark = bp;
    this.hudUpdate();
    if (this.finished) { if ((this.timer -= dt) <= 0) this.newShift(); return; } // end card, then the next shift
    if (this.shiftLeft <= 0 && !this.suspect) { this.endShift(); return; } // the shift's 5 minutes are up
    if (this.timer > 0 && (this.timer -= dt) <= 0) {
      if (this.suspect?.caught) { this.clear(); this.timer = Math.max(0.5, this.nextCall - 3.2); } // towed away; next call 5–15 s after the catch
      else if (!this.suspect) this.dispatch();
    }
  }

  /** Where the fleeing suspect's driver heads (ai-pilot.js): its bolt-hole, by roads clear of the cruiser. */
  aim(s) {
    const f = this.fleePlan(s);
    return f ? { x: f.node.x, z: f.node.z, dist: f.dist } : null;
  }

  /**
   * The bolt-hole: a junction FLEE_MIN–FLEE_MAX m off that the suspect is nearer than the cruiser, on the far
   * side from it, never with the cruiser in the way, away from the boundary track; the road distances to it
   * cost any street near the cruiser a long detour, so the way there steers round it. Kept while it holds;
   * a new one on arrival, as soon as the cruiser gets between the suspect and it (or nearer it than the
   * suspect), and every few seconds.
   */
  fleePlan(s) {
    const P = this.player.pos, f = this.flee, now = this.clock;
    // the cruiser between the suspect and (x, z): ahead along the line there, short of it, and near it
    const between = (x, z) => {
      const ux = x - s.pos.x, uz = z - s.pos.z, L = Math.hypot(ux, uz) || 1, px = P.x - s.pos.x, pz = P.z - s.pos.z;
      const along = (px * ux + pz * uz) / L;
      return along > 0 && along < L && Math.abs(px * uz - pz * ux) / L < 45 + along * 0.25;
    };
    if (f) {
      const dS = Math.hypot(f.node.x - s.pos.x, f.node.z - s.pos.z), dP = Math.hypot(f.node.x - P.x, f.node.z - P.z);
      const blocked = between(f.node.x, f.node.z);
      if (!blocked && (now - f.t < 1.5 || (now - f.t < 6 && dS > 60 && dP > dS * 0.8))) return f;
      if (blocked && now - f.t < 0.5) return f; // (a fresh plan gets a moment)
    }
    const ax = s.pos.x - P.x, az = s.pos.z - P.z, al = Math.hypot(ax, az) || 1, nodes = this.map.nodes;
    let best = null, bs = -Infinity;
    for (let i = 0; i < 80; i++) {
      const n = nodes[(Math.random() * nodes.length) | 0];
      if (!this.traffic.out[n.id]?.length) continue;
      const dx = n.x - s.pos.x, dz = n.z - s.pos.z, d = Math.hypot(dx, dz);
      if (d < FLEE_MIN || d > FLEE_MAX || between(n.x, n.z) || this.map.freight?.wallDist?.(n.x, n.z) < BOUNDARY_CLEAR || this.city?.eggs?.spawnBlocked?.(n.x, n.z)) continue;
      const lead = Math.hypot(n.x - P.x, n.z - P.z) - d; // how much nearer it the suspect is than the cruiser
      const score = lead + ((dx * ax + dz * az) / (d * al)) * 150 + Math.random() * 60; // (and away from the cruiser)
      if (score > bs) { bs = score; best = n; }
    }
    if (!best) return f;
    const px = P.x, pz = P.z;
    const dist = this.pilot.distancesTo(best.id, (e) => {
      const m = e.pts[(e.pts.length / 2) | 0];
      return e.len + (Math.hypot(m[0] - px, m[1] - pz) < 90 ? 600 : 0); // past the cruiser: a long way round
    });
    return (this.flee = { node: best, dist, t: now });
  }

  /** Is the suspect's car inside the camera's view? */
  onScreen(s) {
    if (!this.camera || !s.model.root.visible) return false;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(s.model.root.position, 2.2));
  }

  /**
   * Can the cruiser see the suspect, whichever way round, within `far` m? A clear line from the driver's eye to
   * the suspect's roof: not cut by a building (the occlusion height map, occlusion.js) or by a lid / deck
   * overhead (a tunnel's roof). Squares next to either car don't count, so hugging a wall still sees past it.
   */
  inSight(s, far) {
    const P = this.player.pos, Q = s.model.root.position;
    const dx = Q.x - P.x, dz = Q.z - P.z, L = Math.hypot(dx, dz);
    if (L > far) return false;
    if (L < SIGHT_NEAR * 2) return true;
    const ay = P.y + EYE, by = Q.y + ROOF, rise = (by - ay) / L;
    const g = this.city?.occlusion;
    if (g) {
      // walk the height map's squares along the line (as occlusion.js marches its rays)
      const C = g.cell, ux = dx / L, uz = dz / L, nx = g.nx, nz = g.nz, top = g.top;
      let i = Math.floor((P.x - g.x0) / C), j = Math.floor((P.z - g.z0) / C);
      const si = ux > 0 ? 1 : -1, sj = uz > 0 ? 1 : -1;
      const stepX = ux !== 0 ? C / Math.abs(ux) : Infinity, stepZ = uz !== 0 ? C / Math.abs(uz) : Infinity;
      let tX = ux !== 0 ? (g.x0 + (i + (ux > 0 ? 1 : 0)) * C - P.x) / ux : Infinity;
      let tZ = uz !== 0 ? (g.z0 + (j + (uz > 0 ? 1 : 0)) * C - P.z) / uz : Infinity;
      let t0 = 0;
      while (t0 < L - SIGHT_NEAR) {
        const t1 = Math.min(tX, tZ);
        if (t1 > SIGHT_NEAR && i >= 0 && j >= 0 && i < nx && j < nz) {
          const T = top[j * nx + i] * 0.1;
          // (the line's lowest across the square: one of its ends)
          if (T > 0 && T > ay + rise * (rise < 0 ? Math.min(t1, L) : t0)) return false;
        }
        if (tX < tZ) { i += si; t0 = tX; tX += stepX; } else { j += sj; t0 = tZ; tZ += stepZ; }
      }
    }
    // tunnel lids, decks and the like overhead — or, with no height map (headless), the buildings' boxes too
    const boxes = g ? this.city?.overheads : [...(this.city?.occluders ?? []), ...(this.city?.overheads ?? [])];
    const minX = Math.min(P.x, Q.x), maxX = Math.max(P.x, Q.x), minZ = Math.min(P.z, Q.z), maxZ = Math.max(P.z, Q.z);
    const minY = Math.min(ay, by), maxY = Math.max(ay, by);
    for (const o of boxes ?? []) {
      if (o.maxX < minX || o.minX > maxX || o.maxZ < minZ || o.minZ > maxZ || o.maxY < minY || o.minY > maxY) continue;
      if (segmentHitsBox(P.x, ay, P.z, Q.x, by, Q.z, o)) return false;
    }
    return true;
  }

  /** No GPS route line: the suspect moves, so the pulsing minimap blip / rim arrow is the guide. */
  gps() {
    return null;
  }

  /** A live suspect to chase: a drop may fire. Waiting on the radio for a call: it may not. */
  onTask() {
    const s = this.suspect;
    return this.active && !!(s && s.path && !s.caught && !s.spinning);
  }

  /** Suspect position for the minimap (null when there is none to chase). */
  target() {
    const s = this.suspect;
    return s && s.path && !s.caught && !s.spinning ? s.pos : null;
  }
}
