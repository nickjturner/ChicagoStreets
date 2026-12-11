// police.js — Police Pursuit: dispatch picks a random Loop intersection and car colour, the suspect
// flees along the road graph (traffic.js suspect mode), and ramming it at 15 mph or more pulls it over.
// The cruiser's roof lightbar flashes red / blue through emissive lamp tags — no real lights.
//   • A shift is 5 minutes long. Dispatch calls come in back to back, and the shift gets harder as it runs:
//     the suspect (and the streak) grows quicker, gets away sooner, and has a tighter window to be caught
//     in (callWindow).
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

const TAKEDOWN = 15 / 2.237; // 15 mph in m/s
const nextCallDelay = () => 5 + Math.random() * 10; // seconds from a catch / lost suspect to the next call
const ESCAPE_AFTER = 60; // once a chase has run this long, losing sight of the suspect ends it (less on a streak)
const STORE = 'cs-police';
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
  escapeDist: Math.max(230, 460 - streak * 35 - ramp * 80), // out of sight and this far ahead: gone
  escapeAfter: Math.max(30, ESCAPE_AFTER - streak * 4 - ramp * 16), // … or this long into the chase and out of sight
  grace: Math.max(1, 2 - streak * 0.15 - ramp * 0.5), // seconds out of sight before either counts
});
/** Seconds a call stays open (dispatch → takedown), shorter as the shift runs on. */
const callWindow = (dist, ramp) => Math.max(25, Math.round((45 + dist / 22) * (1 - 0.2 * ramp)));
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const COLORS = [['Red', '#d8343a'], ['Blue', '#2f6fd6'], ['Green', '#2f9a4a'], ['Yellow', '#f2c14e'], ['Orange', '#f07a2a'], ['Purple', '#7b3fa0'], ['Silver', '#b9bfcc'], ['Teal', '#1fa39a']];

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();

export class PolicePursuit {
  constructor({ traffic, hud, map, scene, player, camera, city }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city });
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
    this.limit = 0;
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
    try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && s.record >= 0) return { record: s.record, bestBust: s.bestBust ?? 0, busts: s.busts ?? 0, bestShift: s.bestShift ?? 0 }; } catch { /* first shift */ }
    return { record: 0, bestBust: 0, busts: 0, bestShift: 0 };
  }

  /** The Mode Select card's line: the best shift score and the record arrest streak, or a note that there is none. */
  bestLine() {
    const { record, bestShift } = this.load();
    if (!(bestShift > 0)) return 'NO SHIFTS YET';
    return `BEST SHIFT ${pts(bestShift)} PTS${record > 0 ? ` · RECORD STREAK ${record}` : ''}`;
  }

  /** How far through the shift we are: 0 at the start, 1 at 0:00 (and in overtime). */
  ramp() {
    return Math.max(0, Math.min(1, 1 - this.shiftLeft / SHIFT));
  }

  save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.stats)); } catch { /* private mode */ }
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
      const ramp = this.ramp(), dist = Math.hypot(call.node.x - p.x, call.node.z - p.z);
      this.suspect = car;
      this.chaseTime = 0;
      this.hiddenFor = 99; // not seen yet: it starts off unhurried
      this.spotted = false; // the escape rules only start once it has seen the cruiser
      this.crashes = 0;
      this.minorCrashes = 0;
      this.bumpCrashes = 0;
      this.bumpMark = this.player.bumps ?? 0;
      this.warned = false;
      this.press = pressure(ramp, this.streak);
      this.limit = callWindow(dist, ramp); // the window to catch it in, tighter later in the shift
      this.hud.toast(`DISPATCH: ${name} car stolen at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2; // nothing suitable this time: try again shortly
  }

  /** Called by the player car on contact with any traffic car. True = takedown (no knock impulse). */
  onHit(car, speed) {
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
    if (car.caught) return true; // already pulled over: it stays put
    if (speed < TAKEDOWN) return false;
    car.caught = true;
    car.knock = null;
    car.speed = 0;
    this.bust();
    this.nextCall = nextCallDelay();
    this.timer = Math.min(3.2, this.nextCall - 0.5); // let it sit there a moment, then tow it away
    return true;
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
    const st = this.stats, record = this.streak > st.record;
    st.record = Math.max(st.record, this.streak);
    st.bestBust = Math.max(st.bestBust, score);
    st.busts++;
    this.save();
    this.hud.toast('SUSPECT CAUGHT!', 2600, 'caught');
    this.hud.card(`BUSTED · ${score >= 0 ? '+' : '−'}${pts(Math.abs(score))}`, [
      `Intercept ${fmtT(t)} · ${pts(base)}${mult > 1 ? ` × ${mult.toFixed(1)} streak` : ''}${this.crashes ? ` · ${this.crashes} collateral −${pts(this.crashes * CRASH)}` : ' · no collateral'}${this.minorCrashes ? ` · ${this.minorCrashes} minor −${pts(this.minorCrashes * MINOR_CRASH)}` : ''}${this.bumpCrashes ? ` · ${this.bumpCrashes} bump −${pts(this.bumpCrashes * BUMP)}` : ''}`,
      `Streak ${this.streak}${record ? ' · NEW RECORD' : ` · Record ${st.record}`} · Shift ${pts(this.score)}`,
      this.streak >= 2 ? 'Next suspect: faster, and quicker to slip away' : 'Keep the streak going: each bust multiplies the next',
    ], 5200);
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
    const st = this.stats, best0 = st.bestShift ?? 0, record = this.score > best0;
    st.bestShift = Math.max(best0, this.score);
    this.save();
    this.hud.card(`SHIFT COMPLETE · ${pts(this.score)}`, [
      `${this.arrests} arrested · ${this.escapes} got away · ${this.collateral} collateral${this.minorCollateral ? ` + ${this.minorCollateral} minor` : ''}${this.bumpCollateral ? ` + ${this.bumpCollateral} bump` : ''}`,
      `${this.escapes ? `Escapes −${pts(this.escapes * ESCAPE)}` : 'No escapes'}${this.collateral ? ` · collateral −${pts(this.collateral * CRASH)} off busts` : ''}${this.minorCollateral ? ` · minor −${pts(this.minorCollateral * MINOR_CRASH)}` : ''}${this.bumpCollateral ? ` · bump −${pts(this.bumpCollateral * BUMP)}` : ''}`,
      record ? 'New best shift' : `Best shift ${pts(best0)} · Record streak ${st.record}`,
    ], END_CARD * 1000 - 500);
    this.hud.cue(this.score > 0 ? 'chime' : 'fail');
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.cardUntil = this.clock + END_CARD;
    this.timer = END_CARD;
  }

  /**
   * Mission panel: the shift clock (pulsing for the last 30 s and in overtime), the shift score, and — on
   * a live call — the time left in its window, or "LOSING THEM".
   */
  hudUpdate() {
    if (!this.active) return;
    if (this.finished) { this.hud.setMission({ timer: null, tank: `SHIFT OVER · SCORE ${pts(this.score)}` }); return; }
    const s = this.suspect, live = s && !s.caught, late = this.overtime || this.shiftLeft <= WARN;
    const clockTxt = this.overtime ? 'OVERTIME' : fmtT(Math.ceil(this.shiftLeft));
    const score = `SCORE ${pts(this.score)}`;
    let tank = `${score} · STREAK ${this.streak}`;
    let losing = false;
    if (live) {
      losing = this.spotted && this.gap > (this.press?.escapeDist ?? 460) * 0.72;
      tank = losing ? `${score} · LOSING THEM` : `${score} · CATCH ${fmtT(Math.max(0, this.limit - this.chaseTime))}`;
    }
    this.hud.setMission({ timer: clockTxt, tank, urgent: losing || late });
  }

  update(dt) {
    this.clock += dt;
    // lightbar: alternating red / blue double flashes — only while there's a live call to answer
    this.siren = this.active && !!this.suspect && !this.suspect.caught;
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
    if (s) {
      this.marker.visible = !s.caught && !!s.path;
      if (s.model.root.visible) this.marker.position.set(s.model.root.position.x, s.model.root.position.y + 4.2 + Math.sin(this.clock * 4) * 0.25, s.model.root.position.z);
      this.marker.rotation.y += dt * 2;
      // it gets away only once the chase has run a minute: out of sight (a moment's grace round corners)
      if (!s.caught) {
        this.chaseTime += dt;
        const seen = this.onScreen(s);
        this.hiddenFor = seen ? 0 : this.hiddenFor + dt;
        // easy to reach, hard to catch: it potters along like traffic until it's on screen with the
        // cruiser, then floors it (and keeps fleeing hard for a few seconds after slipping out of view)
        s.chased = seen || this.hiddenFor < 3;
        if (seen) this.spotted = true;
        // harder as the shift runs on (and with the streak): quicker, sooner gone, less grace
        // (it eases off when it slows to traffic pace, never stamping on the brakes for no reason)
        const X = this.press = pressure(this.ramp(), this.streak);
        const want = s.chased ? X.cruise : 15;
        s.cruise = want >= s.cruise ? want : Math.max(want, s.cruise - 3 * dt);
        s.accel = s.chased ? X.accel : 7;
        this.gap = Math.hypot(s.pos.x - this.player.pos.x, s.pos.z - this.player.pos.z);
        if (this.spotted && this.gap > X.escapeDist * 0.72 && !this.warned) { this.warned = true; this.hud.toast('SUSPECT PULLING AWAY!', 1600, 'lost'); }
        if (this.gap < X.escapeDist * 0.6) this.warned = false;
        if (this.spotted && this.hiddenFor > X.grace && this.gap > X.escapeDist) this.escaped('SUSPECT GOT AWAY');
        else if (this.chaseTime >= X.escapeAfter && this.hiddenFor > X.grace) this.escaped('SUSPECT GOT AWAY');
        else if (this.chaseTime >= this.limit) this.escaped('CALL EXPIRED — SUSPECT GOT AWAY');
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

  /** Is the suspect's car inside the camera's view? */
  onScreen(s) {
    if (!this.camera || !s.model.root.visible) return false;
    _pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return _frustum.intersectsSphere(_sphere.set(s.model.root.position, 2.2));
  }

  /** No GPS route line: the suspect moves, so the pulsing minimap blip / rim arrow is the guide. */
  gps() {
    return null;
  }

  /** A live suspect to chase: a drop may fire. Waiting on the radio for a call: it may not. */
  onTask() {
    return this.active && !!(this.suspect && this.suspect.path && !this.suspect.caught);
  }

  /** Suspect position for the minimap (null when there is none to chase). */
  target() {
    const s = this.suspect;
    return s && s.path && !s.caught ? s.pos : null;
  }
}
