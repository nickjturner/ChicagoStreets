// taxi.js — Taxi Driver: the player drives a yellow Chicago cab. Two or three people stand hailing on
// sidewalk corners round the Loop, River North and Streeterville (one arm up and waving, a bright spinning
// diamond bobbing overhead, yellow diamonds on the minimap); drive near one and you hear their whistle.
// Pull up beside them under 5 mph and they climb in: the TAXI topper goes dark, the HUD shows where they're
// going (a landmark or a street corner) and a glowing green drop-off ring + minimap marker waits there.
// Stop inside the ring under 5 mph to finish the trip. A waiting fare always hails two or three blocks off,
// so there is no dead time between fares.
//
// A shift runs on: no fare's deadline is ever a minute. The drop-off is picked to fit a short run and the par (road
// distance / 13 m/s + 6 s) is capped at 58 s and tightened with every fare already worked, so the late fares need a
// clean run. Running past a deadline ends the shift, and so does a fare whose rating falls below one star: the
// passenger demands to get out on the spot. The fare is rated like a ride-share: five stars, minus the knocks on
// the way (a Major hit at 15 mph or more costs a whole star, a Minor one under 15 mph about a third, a Bump
// against street furniture a fifth) and one for erratic driving (sliding, the handbrake at speed, slamming the
// pedals), plus one for an early arrival. The meter (flag fall +
// per mile) is cut by the bumps and the rough driving and topped up with an early-arrival bonus, then the tip
// (scaled by the stars) is added. The permanent driver rating (a rolling average of the last 20 rides) and the
// best shift earnings are kept between visits (localStorage). After the summary card a new shift starts itself.
//
// Figures, diamonds and the ring are a handful of small meshes (vehicle toon / unlit materials); the
// topper glows through its own lamp channel. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, vehicleMaterial } from '../materials.js';
import { SLAB_H } from '../mapData.js';
import { PartBuilder } from '../car.js';
import { person, HAIR, OUTFITS, pickSkin } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';
import { hitTier, KNOCK } from './collisions.js';

const HAILERS = 3; // waiting at once
const PICKUP_R = 9, DROP_R = 6.5; // m
const SLOW = 5 / 2.237; // 5 mph in m/s: pick-ups and drop-offs happen under it
const WHISTLE_R = 45; // m: a waiting fare whistles as you come near
const BOARD_T = 1.1; // s: climbing in / out
const NEAR_MIN = 150, NEAR_MAX = 340; // m: a waiting fare always hails two or three blocks off (no dead time)
// Every deadline is under a minute. The drop-off is picked to fit the clock: short runs early in a shift, longer ones
// once a few fares are worked (TRIP_RAMP), and the par (road distance / PAR_SPEED + PAR_SLACK) is squeezed by
// TIGHTEN and held under PAR_MAX — so a late fare is tight and needs a clean run.
const TRIP_MIN = 300, TRIP_MAX = 800; // m: road distance to the drop-off, first fare → a late one
const TRIP_RAMP = 50, TRIP_FLOOR_RAMP = 20; // m more road at the top and bottom of the band per fare already worked
const PAR_SPEED = 13, PAR_SLACK = 6; // par time = road distance / 13 m/s (29 mph) + 6 s
const PAR_MAX = 58, PAR_MIN = 26; // s: the hard cap on every deadline (always under 60 s), and its tightest floor
const TIGHTEN = 0.05, TIGHTEN_MIN = 0.8; // every completed fare shortens the next deadline a little
const EARLY = 0.8, EARLY_BONUS = 0.25; // beating 80% of the deadline pays up to 25% of the meter on top
const HIT_CUT = 0.1, ROUGH_CUT = 0.018, ROUGH_MAX = 0.25; // fare off per Major hit's share, and for rough driving
const CUT_MAX = 0.4, FARE_FLOOR = 0.6; // arcade: even a rough ride keeps 60% of the meter
const ROUGH_STAR = 1.5; // s of rough driving that costs a ride star
const HISTORY = 20; // the permanent rating: the rolling average of the last 20 rides
const END_CARD = 7; // s the end-of-shift summary shows before the next shift starts
const FLAG = 3.25, PER_MILE = 2.25; // the Chicago meter
const TIP = [0, 0, 0.05, 0.1, 0.18, 0.25]; // tip by star rating
const STORE = 'chicago-streets-taxi';
// named destinations: [label, landmark kind]
const PLACES = [
  ['the Chicago Theatre', 'theatre'], ['Willis Tower', 'willis'], ['the Art Institute', 'artinst'], ['Daley Plaza', 'picasso'],
  ['Millennium Park', 'bean'], ['Buckingham Fountain', 'buckingham'], ['the Merchandise Mart', 'mart'], ['the Civic Opera House', 'opera'],
  ['Harold Washington Library', 'library'], ['the Board of Trade', 'cbot'], ['Tribune Tower', 'tribune'], ['the Wrigley Building', 'wrigley'],
  ['the Water Tower', 'watertower'], ['the Hancock Center', 'hancock'], ['Navy Pier', 'wheel'], ['Federal Plaza', 'flamingo'],
  ['Marina City', 'marina'], ['Pritzker Pavilion', 'pritzker'],
  ['the Field Museum', 'field', /Solidarity/], ['the Shedd Aquarium', 'shedd', /Solidarity/], ['the Adler Planetarium', 'adler', /Solidarity/],
];

// The Wrigley Building drop-off sits in the Michigan Ave layby on the west side of the street, between
// the Wrigley sidewalk and the raised island (not in the travel lane or on Rush St).
const WRIGLEY_LAYBY = { x: 149, z: -424 };

/** Nearest point on a drivable street edge accepted by `accept`, with its direction along the edge. */
function nearestStreetPoint(map, x, z, accept, lo = 0.2, hi = 0.8) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || e.br || e.closed || !accept(e)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) best = { d, px, pz, ux: dx / Math.sqrt(L2), uz: dz / Math.sqrt(L2), e };
    }
  }
  return best;
}

/** The Wrigley Building drop-off: inside the Michigan Ave layby on the west side of the street. */
export function wrigleyLaybyStop(map, decks = null) {
  const l = map.landmarks.find((q) => q.kind === 'wrigley' || q.id === 'wrigley');
  if (!l) return null;
  const best = nearestStreetPoint(map, WRIGLEY_LAYBY.x, WRIGLEY_LAYBY.z, (e) => !decks?.byEdge?.get(e) && /Michigan/i.test(e.name ?? ''), 0, 1);
  if (!best) return null;
  let { ux, uz } = best;
  if (uz < 0) { ux = -ux; uz = -uz; } // southbound, with the west kerb on the right
  const rx = -uz, rz = ux; // centre line → west kerb
  return { x: WRIGLEY_LAYBY.x, z: WRIGLEY_LAYBY.z, edge: best.e, ux, uz, rx, rz, lx: l.x, lz: l.z };
}

/**
 * A curb stop for a landmark: the curb lane of the nearest drivable street (no raised decks; only streets
 * matching `street` when given), on the landmark's side — { x, z, edge, ux, uz (along the street),
 * rx, rz (centre line → curb) } or null. The Wrigley Building always uses its west-side Michigan Ave layby.
 */
export function landmarkStop(map, decks, kind, maxDist = 180, street = null) {
  if (kind === 'wrigley') return wrigleyLaybyStop(map, decks);
  const l = map.landmarks.find((q) => q.kind === kind || q.id === kind);
  if (!l || l.x == null) return null;
  const best = nearestStreetPoint(map, l.x, l.z, (e) => !decks?.byEdge?.get(e) && (!street || street.test(e.name ?? '')));
  if (!best || best.d > maxDist) return null;
  let rx = -best.uz, rz = best.ux;
  if ((l.x - best.px) * rx + (l.z - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = best.e.w / 2 - 1.8;
  return { x: best.px + rx * off, z: best.pz + rz * off, edge: best.e, ux: best.ux, uz: best.uz, rx, rz, lx: l.x, lz: l.z };
}

const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();
const money = (v) => `$${v.toFixed(2)}`;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const starLine = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

export class TaxiDriver {
  constructor({ traffic, hud, map, scene, player, camera, city, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input });
    this.active = false;
    this.siren = false;
    this.state = 'idle'; // free (for hire) · boarding · riding · alighting
    this.clock = 0;
    this.hailers = [];
    this.leavers = []; // dropped-off passengers walking away: { h, t }
    this.shift = { fares: 0, earned: 0 }; // this shift's trade (reset with every new shift)
    this.missed = false; // the last fare ran out of time: the shift ends with them
    this.endTimer = 0;
    this.stats = this.load();
    const wall = map.freight?.wallDist;
    const inPlay = (x, z) => !wall || wall(x, z) >= BOUNDARY_CLEAR; // a block clear of the boundary track
    const decks = traffic.decks;
    const onWalk = (x, z) => city.surface.heightAt(x, z) >= SLAB_H - 0.01 && !city.world.hits(x, z, 0.7) && !decks?.query(x, z).length;
    // hailing spots: the sidewalk just round each street corner, facing the road
    this.spots = [];
    this.corners = []; // street-corner destinations
    for (const n of map.nodes) {
      if (!inPlay(n.x, n.z)) continue;
      const adj = (map.adjacency[n.id] ?? []).filter((a) => !a.edge.minor && !a.edge.br && !a.edge.closed && !decks?.byEdge?.get(a.edge)); // (not the summer dining block)
      const names = [...new Set(adj.map((a) => baseName(a.edge.name)).filter(Boolean))];
      if (names.length < 2) continue;
      const label = `${names[0]} & ${names[1]}`;
      for (const a of adj) {
        const e = a.edge;
        if (e.len < 30) continue;
        const pts = a.atStart ? e.pts : e.pts.slice().reverse();
        const [bx, bz] = pts[1], L = Math.hypot(bx - n.x, bz - n.z) || 1, ux = (bx - n.x) / L, uz = (bz - n.z) / L;
        const s = Math.min((n.clear ?? 8) + 5, L - 2);
        for (const side of [-1, 1]) {
          const cx = n.x + ux * s - uz * side * (e.w / 2), cz = n.z + uz * s + ux * side * (e.w / 2); // the curb
          const x = cx - uz * side * 1.3, z = cz + ux * side * 1.3;
          if (!onWalk(x, z)) continue;
          this.spots.push({ x, z, face: Math.atan2(cx - x, cz - z), node: n, label });
        }
        // a drop-off in the curb lane just down this street from the corner
        const ds = Math.min((n.clear ?? 8) + 12, L * 0.5), off = e.w / 2 - 1.8;
        this.corners.push({ label, x: n.x + ux * ds - uz * off, z: n.z + uz * ds + ux * off, edge: e, node: n });
      }
    }
    // landmark drop-offs: the curb lane of the nearest street, on the landmark's side (Wrigley: its west-side Michigan Ave layby)
    this.places = [];
    for (const [label, kind, street] of PLACES) {
      const stop = landmarkStop(map, decks, kind, 180, street ?? null);
      if (stop && inPlay(stop.x, stop.z)) this.places.push({ label, ...stop });
    }
    this.corners = this.corners.filter((c) => inPlay(c.x, c.z));
    this.ring = this.makeRing();
    this.diamondGeo = new THREE.OctahedronGeometry(1.0, 0).scale(1, 1.5, 1); // big enough to spot from the chase cam
    this.diamondMat = new THREE.MeshBasicMaterial({ color: '#ffd23f' });
  }

  // --- persistent driver stats ------------------------------------------------------------------------------
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (s && s.fares >= 0) {
        const history = Array.isArray(s.history) ? s.history.filter((v) => v >= 1 && v <= 5).slice(-HISTORY) : [];
        return { fares: s.fares, earned: s.earned ?? 0, history, bestShift: s.bestShift ?? 0 };
      }
    } catch { /* first shift */ }
    return { fares: 0, earned: 0, history: [], bestShift: 0 };
  }
  save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.stats)); } catch { /* private mode: this session only */ }
  }
  /** The permanent driver rating: the rolling average of the last 20 completed rides (5 until there is one). */
  get rating() {
    const h = this.stats.history;
    return h.length ? h.reduce((a, b) => a + b, 0) / h.length : 5;
  }

  /** The Mode Select card's score, two lines: the permanent driver rating over the best shift, or a note that there is none. */
  bestLine() {
    const s = this.stats;
    if (!s.history.length && !(s.bestShift > 0) && !s.fares) return 'NO SHIFTS YET';
    return `DRIVER ★${this.rating.toFixed(2)}\nBEST SHIFT ${money(s.bestShift)}`;
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.newShift();
    this.hud.toast('SHIFT START: pick up a fare', 3000, 'fare');
  }

  /** A fresh shift: the trade resets and the fares hail again, the nearest two or three blocks away. */
  newShift() {
    for (const h of this.hailers) this.dispose(h);
    this.hailers = [];
    this.shift = { fares: 0, earned: 0 };
    this.state = 'free';
    this.trip = null;
    this.missed = false;
    this.bailed = false;
    this.endTimer = 0;
    this.input.cutscene = false;
    this.ring.visible = false;
    for (let i = 0; i < HAILERS; i++) this.spawnHailer(i === 0 ? [NEAR_MIN, NEAR_MAX] : [180, 750]);
    this.hudUpdate();
  }

  stop() {
    this.active = false;
    this.state = 'idle';
    this.shift = { fares: 0, earned: 0 };
    this.missed = false;
    this.bailed = false;
    this.endTimer = 0;
    for (const h of this.hailers) this.dispose(h);
    this.hailers = [];
    if (this.rider) { this.dispose(this.rider); this.rider = null; }
    for (const l of this.leavers) this.dispose(l.h);
    this.leavers = [];
    this.ring.visible = false;
    this.trip = null;
    this.input.cutscene = false;
    lampLevels.top.value = 0;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  dispose(h) {
    this.scene.remove(h.group);
    h.group.traverse((o) => { if (o.geometry && o.geometry !== this.diamondGeo) o.geometry.dispose(); });
  }

  // --- the hailing fares ----------------------------------------------------------------------------------
  /** A person on a corner, one arm up and waving, a spinning diamond overhead. */
  makeFigure() {
    const k = 1.12, skin = pickSkin(), coat = OUTFITS[Math.floor(Math.random() * OUTFITS.length)];
    const g = new THREE.Group();
    const body = new THREE.Mesh(person({ coat, legs: ['#2c2f3c', '#3a3f55', '#5a4632'][Math.floor(Math.random() * 3)], skin, hair: HAIR[Math.floor(Math.random() * HAIR.length)], wave: true }).build().geometry, vehicleMaterial());
    body.castShadow = true;
    const ap = new PartBuilder(), arm = 0.15 * k;
    ap.box(0, -0.3 * k, 0, arm, 0.6 * k, 0.18 * k, coat);
    ap.box(0, -0.66 * k, 0.01, 0.12 * k, 0.12 * k, 0.12 * k, skin);
    const armMesh = new THREE.Mesh(ap.build().geometry, vehicleMaterial());
    armMesh.castShadow = true;
    const pivot = new THREE.Group(); // the right shoulder
    pivot.position.set(0.5 * k / 2 + arm / 2 + 0.005, 1.6 * k, 0);
    pivot.add(armMesh);
    const diamond = new THREE.Mesh(this.diamondGeo, this.diamondMat);
    diamond.position.y = 4.6;
    g.add(body, pivot, diamond);
    return { group: g, arm: pivot, diamond };
  }

  spawnHailer([dMin, dMax] = [NEAR_MIN, 700]) {
    const p = this.player.pos, taken = [...this.hailers.map((h) => h.spot), ...(this.trip ? [this.trip.dest] : [])];
    const ok = (s) => { const d = Math.hypot(s.x - p.x, s.z - p.z); return d > dMin && d < dMax && !taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 70); };
    const open = (s) => !this.city?.eggs?.spawnBlocked?.(s.x, s.z); // no fares inside the parade's block
    let pool = this.spots.filter((s) => open(s) && ok(s));
    if (!pool.length) pool = this.spots.filter((s) => open(s) && !taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 70));
    if (!pool.length) return false;
    const spot = pool[Math.floor(Math.random() * pool.length)];
    const fig = this.makeFigure();
    fig.group.position.set(spot.x, groundAt(spot.x, spot.z) + SLAB_H, spot.z);
    fig.group.rotation.y = spot.face;
    fig.group.name = 'taxi-hailer';
    this.scene.add(fig.group);
    this.hailers.push({ ...fig, spot, phase: Math.random() * 6.28, whistled: false, far: 0 });
    return true;
  }

  /** No fare hailing within three blocks? The furthest gives up and someone starts hailing close by. */
  ensureNearby(dt) {
    const p = this.player.pos;
    let far = null;
    for (const h of this.hailers) {
      const d = Math.hypot(h.spot.x - p.x, h.spot.z - p.z);
      if (d <= NEAR_MAX) return; // one is waiting close enough
      if (!far || d > far.d) far = { h, d };
    }
    if ((this.nearTimer = (this.nearTimer ?? 0) - dt) > 0) return; // (one move at a time)
    this.nearTimer = 1.5;
    if (far && this.hailers.length >= HAILERS) { this.hailers.splice(this.hailers.indexOf(far.h), 1); this.dispose(far.h); }
    this.spawnHailer([NEAR_MIN, NEAR_MAX]);
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active) return;
    const P = this.player, speed = Math.abs(P.speed);
    lampLevels.top.value = this.state === 'free' ? 1 : 0; // the TAXI topper: lit = for hire
    // the waiting fares wave and their diamonds spin; whistle as the empty cab comes near
    for (const h of this.hailers) {
      const t = this.clock + h.phase;
      h.arm.rotation.z = Math.PI - 0.5 + Math.sin(t * 7) * 0.32;
      h.diamond.rotation.y = t * 2.4;
      h.diamond.position.y = 4.6 + Math.sin(t * 3) * 0.3;
      const d = Math.hypot(h.spot.x - P.pos.x, h.spot.z - P.pos.z);
      if (this.state === 'free' && d < WHISTLE_R && !h.whistled) { h.whistled = true; this.hud.cue('whistle'); }
      else if (d > WHISTLE_R * 2) h.whistled = false;
      h.far = d > 950 ? h.far + dt : 0;
    }
    // someone left waiting far away: they give up, and someone nearer starts hailing (out of sight)
    for (const l of this.leavers) if ((l.t -= dt) <= 0) this.dispose(l.h);
    this.leavers = this.leavers.filter((l) => l.t > 0);
    const gone = this.hailers.find((h) => h.far > 20);
    if (gone) { this.hailers.splice(this.hailers.indexOf(gone), 1); this.dispose(gone); this.spawnHailer([NEAR_MIN, NEAR_MAX]); }

    if (this.state === 'free') {
      this.ensureNearby(dt);
      const h = this.hailers.find((q) => Math.hypot(q.spot.x - P.pos.x, q.spot.z - P.pos.z) < PICKUP_R);
      if (h && speed < SLOW) this.beginBoarding(h);
    } else if (this.state === 'boarding' || this.state === 'alighting') this.updateWalk(dt);
    else if (this.state === 'done') { if ((this.endTimer -= dt) <= 0) { this.newShift(); this.hud.toast('NEW SHIFT: a fare is hailing nearby', 2800, 'fare'); } }
    else if (this.state === 'riding') {
      const T = this.trip;
      T.time += dt;
      // erratic driving: sliding sideways, the handbrake at speed, slamming the pedals
      const sp = Math.abs(P.speed), acc = dt > 0 ? (P.speed - T.lastSpeed) / dt : 0;
      T.lastSpeed = P.speed;
      let rough = 0;
      if (Math.abs(P.slip) > 3) rough += Math.min(1, sp / 6);
      if (this.input.handbrake && sp > 5) rough += 1;
      rough += Math.max(0, -acc - 18) / 12 + Math.max(0, acc - 23) / 12;
      T.rough += rough * dt;
      // the passenger notices every knock: a Major hit (15 mph or more) or a Minor one under 15 mph
      const tier = hitTier(P.impact);
      if (tier && this.clock - T.lastHit > 1) { T[tier === 'major' ? 'majors' : 'minors']++; T.lastHit = this.clock; }
      // and every Bump against street furniture
      const bp = P.bumps ?? 0;
      if (bp > T.bumpMark) { T.bumps += bp - T.bumpMark; T.bumpMark = bp; }
      this.ring.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
      // the passenger has had enough: under one star they demand to get out, and that ends the fare and the shift
      if (this.stars(T) < 1) this.beginAlighting(false, true);
      else if (Math.hypot(P.pos.x - T.dest.x, P.pos.z - T.dest.z) < DROP_R && speed < SLOW) this.beginAlighting();
      else if (T.time > T.par) this.beginAlighting(true); // the deadline went by: the fare is missed, the shift over
    }
    this.hudUpdate();
  }

  // --- climbing in / out ------------------------------------------------------------------------------------
  /** Where the passenger gets in / out: just outside the cab's door on the given side (+1 right). */
  doorAt(side) {
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading), half = (P.model.width ?? 2.2) / 2 + 0.45;
    return [P.pos.x + fz * side * half - fx * 0.3, P.pos.z - fx * side * half - fz * 0.3];
  }

  beginBoarding(h) {
    this.hailers.splice(this.hailers.indexOf(h), 1);
    this.rider = h;
    h.diamond.visible = false;
    h.arm.rotation.z = 0;
    const P = this.player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const side = (h.spot.x - P.pos.x) * fz - (h.spot.z - P.pos.z) * fx >= 0 ? 1 : -1; // the kerb side of the cab
    const from = [h.group.position.x, h.group.position.z], to = this.doorAt(side);
    this.walk = { from, to, t: 0, hide: true };
    this.state = 'boarding';
    this.missed = false;
    this.bailed = false;
    this.input.cutscene = true;
    P.vel.set(0, 0);
    this.spawnHailer([NEAR_MIN, NEAR_MAX]); // the next fare is already hailing a couple of blocks away
    // the destination: a landmark or a street corner inside this fare's road band (longer runs later in the shift)
    const band = [Math.min(TRIP_MAX, TRIP_MIN + this.shift.fares * TRIP_FLOOR_RAMP), Math.min(TRIP_MAX, TRIP_MIN + this.shift.fares * TRIP_RAMP)];
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const fits = (d) => { const r = Math.hypot(d.x - h.spot.x, d.z - h.spot.z); return r > band[0] * 0.6 && r < band[1] * 1.25; };
    let dest = null, road = 0;
    for (let i = 0; i < 24 && !dest; i++) {
      const places = this.places.filter(fits), corners = this.corners.filter(fits);
      if (!places.length && !corners.length) break;
      const cand = (places.length && (Math.random() < 0.6 || !corners.length)) ? pick(places) : pick(corners);
      const r = this.roadDistance(h.spot.node, cand);
      if (r >= band[0] && r <= band[1] + 60) { dest = cand; road = r; }
    }
    if (!dest) { // (nowhere in the band: the crumbiest corner will do)
      const all = this.corners.length ? this.corners : this.places;
      dest = all.reduce((a, b) => (Math.hypot(b.x - h.spot.x, b.z - h.spot.z) < Math.hypot(a.x - h.spot.x, a.z - h.spot.z) ? b : a), all[0]);
      road = this.roadDistance(h.spot.node, dest);
    }
    // the deadline: from the road distance, tighter with every fare already worked, and never a minute or more
    const tighten = Math.max(TIGHTEN_MIN, 1 - this.shift.fares * TIGHTEN);
    const par = Math.max(PAR_MIN, Math.min(PAR_MAX, (road / PAR_SPEED + PAR_SLACK) * tighten));
    this.trip = { dest, road, par, time: 0, majors: 0, minors: 0, bumps: 0, bumpMark: P.bumps ?? 0, rough: 0, lastSpeed: P.speed, lastHit: -9 };
  }

  /**
   * Out onto the kerb; `missed` = the deadline went by and `bailed` = the rating fell below one star. Either way
   * no fare is paid and the shift ends.
   */
  beginAlighting(missed = false, bailed = false) {
    const T = this.trip, P = this.player, h = this.rider;
    this.missed = missed;
    this.bailed = bailed;
    this.state = 'alighting';
    this.input.cutscene = true;
    P.vel.set(0, 0);
    this.ring.visible = false;
    // out on the kerb side, a few steps onto the sidewalk
    const e = T.dest.edge;
    let side = 1;
    if (e) {
      let best = null;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((P.pos.x - ax) * dx + (P.pos.z - az) * dz) / L2)), px = ax + dx * t, pz = az + dz * t;
        if (!best || Math.hypot(px - P.pos.x, pz - P.pos.z) < best.d) best = { d: Math.hypot(px - P.pos.x, pz - P.pos.z), px, pz };
      }
      const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
      side = (P.pos.x - best.px) * fz - (P.pos.z - best.pz) * fx >= 0 ? 1 : -1; // away from the road's centre line
    }
    const from = this.doorAt(side), fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const to = [from[0] + fz * side * 2.6, from[1] - fx * side * 2.6];
    h.group.visible = true;
    h.group.position.set(from[0], groundAt(from[0], from[1]), from[1]);
    this.walk = { from, to, t: 0, hide: false };
    if (bailed) { this.hud.toast('PASSENGER DEMANDS TO GET OUT · SHIFT OVER', 3400, 'lost'); this.hud.cue('fail'); }
    else if (!missed) this.rate();
  }

  updateWalk(dt) {
    const w = this.walk, h = this.rider;
    w.t = Math.min(1, w.t + dt / BOARD_T);
    const k = w.t * w.t * (3 - 2 * w.t), x = w.from[0] + (w.to[0] - w.from[0]) * k, z = w.from[1] + (w.to[1] - w.from[1]) * k;
    h.group.position.set(x, groundAt(x, z) + this.city.surface.heightAt(x, z), z);
    h.group.rotation.y = Math.atan2(w.to[0] - w.from[0], w.to[1] - w.from[1]);
    h.group.position.y += Math.abs(Math.sin(w.t * Math.PI * 4)) * 0.06; // a little step bounce
    if (w.t < 1) return;
    this.input.cutscene = false;
    if (this.state === 'boarding') {
      h.group.visible = false;
      this.state = 'riding';
      const d = this.trip.dest;
      this.ring.position.set(d.x, groundAt(d.x, d.z) + 0.05, d.z);
      this.ring.visible = true;
      this.hud.toast(`TAKE ME TO ${d.label.toUpperCase()}`, 3600, 'fare');
    } else {
      this.leavers.push({ h, t: 2.5 }); // they stand on the kerb a moment, then they're gone
      this.rider = null;
      const T = this.trip, missed = this.missed, bailed = this.bailed;
      this.trip = null;
      this.missed = false;
      this.bailed = false;
      if (missed) this.endShift(`MISSED THE DEADLINE FOR ${T ? T.dest.label.toUpperCase() : 'THE FARE'}`);
      else if (bailed) this.endShift('THE PASSENGER DEMANDED TO GET OUT');
      else this.state = 'free';
    }
  }

  /**
   * The trip's rating and pay. Five stars: minus the weighted knocks, minus one for erratic driving, plus one
   * for an early arrival (1–5). The meter is cut by the knocks and the rough driving and topped up with the
   * early-arrival bonus, then the tip (by stars) is added and the ride goes into the permanent stats.
   * A Major hit (15 mph or more) counts a whole knock, a Minor one under 15 mph KNOCK.minor of it and a Bump
   * against street furniture KNOCK.bump of it — so even a Bump costs a little, but never much.
   */
  /**
   * The stars the fare is heading for: five, minus the weighted knocks, minus one for erratic driving. Below one
   * the passenger gives up on the ride (no early-arrival star during the ride: that is only earned at the end).
   */
  stars(T = this.trip) {
    const knocks = T.majors * KNOCK.major + T.minors * KNOCK.minor + T.bumps * KNOCK.bump;
    return 5 - Math.floor(knocks) - (T.rough > ROUGH_STAR ? 1 : 0);
  }

  rate() {
    const T = this.trip;
    const early = T.time < T.par * EARLY;
    const rough = T.rough > ROUGH_STAR;
    const knocks = T.majors * KNOCK.major + T.minors * KNOCK.minor + T.bumps * KNOCK.bump;
    const stars = Math.max(1, Math.min(5, this.stars(T) + (early ? 1 : 0)));
    const meter = FLAG + (T.road / 1609.34) * PER_MILE;
    const cut = Math.min(CUT_MAX, knocks * HIT_CUT + Math.min(ROUGH_MAX, T.rough * ROUGH_CUT));
    const fare = Math.max(meter * FARE_FLOOR, meter * (1 - cut));
    const slack = T.par * EARLY;
    const bonus = early ? meter * EARLY_BONUS * Math.max(0, Math.min(1, 1 - T.time / (slack || 1))) : 0;
    const tip = fare * TIP[stars], pay = fare + bonus + tip;
    const s = this.stats;
    s.fares++;
    s.earned += pay;
    s.history.push(stars);
    if (s.history.length > HISTORY) s.history.splice(0, s.history.length - HISTORY);
    this.shift.fares++;
    this.shift.earned += pay;
    const record = this.shift.earned > s.bestShift;
    s.bestShift = Math.max(s.bestShift, this.shift.earned);
    this.save();
    const knocksLine = [
      T.majors ? `${T.majors} major` : '', T.minors ? `${T.minors} minor` : '', T.bumps ? `${T.bumps} bump${T.bumps === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(' · ');
    const why = [
      knocksLine ? `${knocksLine} −${money(meter - fare)}` : 'smooth ride',
      rough ? 'erratic driving' : '',
      early ? `early +${money(bonus)}` : `on time (${clock(T.time)} / ${clock(T.par)})`,
    ].filter(Boolean).join(' · ');
    this.hud.card(`${starLine(stars)} ${stars.toFixed(1)}`, [
      `FARE ${money(fare)}${bonus ? ` + EARLY ${money(bonus)}` : ''} + TIP ${money(tip)} = ${money(pay)}`,
      why,
      `RATING ★${this.rating.toFixed(2)} (last ${s.history.length}) · SHIFT ${money(this.shift.earned)}${record ? ' · BEST' : ''}`,
    ], 5200);
    this.hud.cue(stars >= 3 ? 'chime' : 'fail');
    this.lastRating = { stars, fare, bonus, tip, pay, majors: T.majors, minors: T.minors, bumps: T.bumps, rough, early };
  }

  /** The shift's end: its earnings go against the best shift, then a summary card and a fresh shift. */
  endShift(reason) {
    const st = this.stats, earned = this.shift.earned, fares = this.shift.fares;
    const record = earned > 0 && earned >= st.bestShift;
    if (earned > st.bestShift) st.bestShift = earned;
    this.save();
    this.hud.card(`SHIFT OVER · ${money(earned)}`, [
      `${fares} ${fares === 1 ? 'fare' : 'fares'} worked · ${reason}`,
      record ? 'NEW BEST SHIFT!' : `Best shift ${money(st.bestShift)}`,
      `Driver rating ★${this.rating.toFixed(2)} (last ${st.history.length})`,
    ], END_CARD * 1000 - 700);
    this.hud.cue(fares > 0 ? 'chime' : 'fail');
    this.state = 'done';
    this.endTimer = END_CARD;
    this.input.cutscene = false;
  }

  /** Road distance from a street corner to a drop-off (shortest path on the street graph, either way). */
  roadDistance(node, dest) {
    const crow = Math.hypot(dest.x - node.x, dest.z - node.z);
    const e = dest.edge;
    if (!node || !e) return crow * 1.3;
    const dist = new Map([[e.a, Math.hypot(this.map.nodes[e.a].x - dest.x, this.map.nodes[e.a].z - dest.z)], [e.b, Math.hypot(this.map.nodes[e.b].x - dest.x, this.map.nodes[e.b].z - dest.z)]]);
    const open = [...dist.keys()], done = new Set();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
      const n = open.splice(bi, 1)[0];
      if (done.has(n)) continue;
      done.add(n);
      if (n === node.id) return dist.get(n);
      for (const { edge, other } of this.map.adjacency[n] ?? []) {
        if (edge.minor || edge.closed) continue;
        const nd = dist.get(n) + edge.len;
        if (nd < (dist.get(other) ?? Infinity)) { dist.set(other, nd); open.push(other); }
      }
    }
    return crow * 1.3;
  }

  // --- drop-off ring --------------------------------------------------------------------------------------
  makeRing() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(DROP_R, 0.24, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3ddc84' }));
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    const disc = new THREE.Mesh(new THREE.CircleGeometry(DROP_R, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3ddc84', opacity: 0.25, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...add }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(DROP_R * 0.97, DROP_R, 10, 32, 1, true).translate(0, 5, 0), new THREE.MeshBasicMaterial({ color: '#2a9d5c', opacity: 0.14, side: THREE.DoubleSide, ...add }));
    ring.position.y = 0.2;
    g.add(ring, disc, beam);
    g.name = 'taxi-dropoff';
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  // --- HUD / minimap ----------------------------------------------------------------------------------------
  hudUpdate() {
    const tally = `FARE ${this.shift.fares} · ${money(this.shift.earned)} · ★${this.rating.toFixed(1)}`;
    if (this.state === 'riding') {
      const T = this.trip, left = Math.max(0, T.par - T.time);
      this.hud.setMission({ timer: `${clock(left)} LEFT`, urgent: left < 20, tank: `TO ${T.dest.label.toUpperCase()}` });
    } else if (this.state === 'boarding') this.hud.setMission({ timer: 'PASSENGER BOARDING…', tank: tally });
    else if (this.state === 'alighting') this.hud.setMission({ timer: 'DROPPING OFF…', tank: tally });
    else if (this.state === 'done') this.hud.setMission({ timer: 'SHIFT OVER', tank: tally });
    else this.hud.setMission({ timer: 'FOR HIRE', tank: tally });
  }

  /**
   * GPS guidance: off while the cab is for hire (the minimap ping and the hailing fares find the next fare),
   * and on only after the pick-up, once the passenger's destination is set.
   */
  gps() {
    if (!this.active || this.state !== 'riding' || !this.trip) return null;
    const d = this.trip.dest;
    return { x: d.x, z: d.z };
  }

  /** A fare in the cab, or one getting in: a drop may fire. Looking for a fare: it may not. */
  onTask() {
    return this.active && (this.state === 'riding' || this.state === 'boarding');
  }

  /** Minimap objective: the nearest waiting fare, or the drop-off. */
  target() {
    if (!this.active) return null;
    if (this.trip && (this.state === 'riding' || this.state === 'boarding')) return { x: this.trip.dest.x, z: this.trip.dest.z, kind: 'dropoff' };
    if (this.state !== 'free') return null;
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const h of this.hailers) { const d = Math.hypot(h.spot.x - p.x, h.spot.z - p.z); if (d < bd) { bd = d; best = h; } }
    return best ? { x: best.spot.x, z: best.spot.z, kind: 'fare' } : null;
  }

  /** Every waiting fare on the minimap while the cab is for hire. */
  blips() {
    return this.active && this.state === 'free' ? this.hailers.map((h) => h.spot) : null;
  }
}
