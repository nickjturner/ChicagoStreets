// taxi.js — Taxi Driver: the player drives a yellow Chicago cab. Two or three people stand hailing on
// sidewalk corners round the Loop, River North and Streeterville (one arm up and waving, a bright spinning
// diamond bobbing overhead, yellow diamonds on the minimap); drive near one and you hear their whistle.
// Pull up beside them under 5 mph and they climb in: the TAXI topper goes dark, the HUD shows where they're
// going (a landmark or a street corner) and a glowing green drop-off ring + minimap marker waits there.
// Stop inside the ring under 5 mph to finish the trip. The fare is rated like a ride-share: five stars,
// minus a star for every collision on the way (two for a big crash; smashed street furniture counts) and
// one for running over the par time (from the road distance). The meter (flag fall + per mile) plus a tip
// scaled by the stars is paid out on a rating card; the Fares count, earnings and the overall driver rating
// are kept between visits (localStorage). Then the topper lights up again for the next fare.
//
// Figures, diamonds and the ring are a handful of small meshes (vehicle toon / unlit materials); the
// topper glows through its own lamp channel. No lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels, vehicleMaterial } from '../materials.js';
import { SLAB_H } from '../mapData.js';
import { PartBuilder } from '../car.js';
import { person, SKIN } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';

const HAILERS = 3; // waiting at once
const PICKUP_R = 9, DROP_R = 6.5; // m
const SLOW = 5 / 2.237; // 5 mph in m/s: pick-ups and drop-offs happen under it
const WHISTLE_R = 45; // m: a waiting fare whistles as you come near
const BOARD_T = 1.1; // s: climbing in / out
const PAR_SPEED = 11, PAR_SLACK = 25; // par time = road distance / 11 m/s + 25 s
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
const COATS = ['#c8323c', '#2f6fd6', '#2f7a4a', '#6b4a32', '#7b3fa0', '#e0b33a', '#d86a2c', '#1f4f7a', '#b84c78', '#24242c'];
const HAIRS = ['#2a1d16', '#4a3426', '#7a5a3a', '#c9a35a', '#1a1a1a', '#8c8c8c'];

/**
 * A curb stop for a landmark: the curb lane of the nearest drivable street (no raised decks; only streets
 * matching `street` when given), on the landmark's side — { x, z, edge, ux, uz (along the street),
 * rx, rz (centre line → curb) } or null.
 */
export function landmarkStop(map, decks, kind, maxDist = 180, street = null) {
  const l = map.landmarks.find((q) => q.kind === kind || q.id === kind);
  if (!l || l.x == null) return null;
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !e.ai || e.br || e.closed || decks?.byEdge?.get(e) || (street && !street.test(e.name ?? ''))) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0.2, Math.min(0.8, ((l.x - ax) * dx + (l.z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - l.x, pz - l.z);
      if (!best || d < best.d) best = { d, px, pz, ux: dx / Math.sqrt(L2), uz: dz / Math.sqrt(L2), e };
    }
  }
  if (!best || best.d > maxDist) return null;
  let rx = -best.uz, rz = best.ux;
  if ((l.x - best.px) * rx + (l.z - best.pz) * rz < 0) { rx = -rx; rz = -rz; }
  const off = best.e.w / 2 - 1.8;
  return { x: best.px + rx * off, z: best.pz + rz * off, edge: best.e, ux: best.ux, uz: best.uz, rx, rz };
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
    // landmark drop-offs: the curb lane of the nearest street, on the landmark's side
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
    try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && s.fares >= 0) return { fares: s.fares, stars: s.stars ?? 0, earned: s.earned ?? 0 }; } catch { /* first shift */ }
    return { fares: 0, stars: 0, earned: 0 };
  }
  save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.stats)); } catch { /* private mode: this session only */ }
  }
  get rating() { return this.stats.fares ? this.stats.stars / this.stats.fares : 5; }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.state = 'free';
    this.clock = 0;
    for (let i = 0; i < HAILERS; i++) this.spawnHailer(i === 0 ? [50, 220] : [120, 520]);
    this.hud.toast('FOR HIRE: pick up a fare', 3000, 'fare');
  }

  stop() {
    this.active = false;
    this.state = 'idle';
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
    const k = 1.12, skin = SKIN[Math.floor(Math.random() * SKIN.length)], coat = COATS[Math.floor(Math.random() * COATS.length)];
    const g = new THREE.Group();
    const body = new THREE.Mesh(person({ coat, legs: ['#2c2f3c', '#3a3f55', '#5a4632'][Math.floor(Math.random() * 3)], skin, hair: HAIRS[Math.floor(Math.random() * HAIRS.length)], wave: true }).build().geometry, vehicleMaterial());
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

  spawnHailer([dMin, dMax] = [120, 600]) {
    const p = this.player.pos, taken = [...this.hailers.map((h) => h.spot), ...(this.trip ? [this.trip.dest] : [])];
    const ok = (s) => { const d = Math.hypot(s.x - p.x, s.z - p.z); return d > dMin && d < dMax && !taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 70); };
    let pool = this.spots.filter(ok);
    if (!pool.length) pool = this.spots.filter((s) => !taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 70));
    if (!pool.length) return;
    const spot = pool[Math.floor(Math.random() * pool.length)];
    const fig = this.makeFigure();
    fig.group.position.set(spot.x, groundAt(spot.x, spot.z) + SLAB_H, spot.z);
    fig.group.rotation.y = spot.face;
    fig.group.name = 'taxi-hailer';
    this.scene.add(fig.group);
    this.hailers.push({ ...fig, spot, phase: Math.random() * 6.28, whistled: false, far: 0 });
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
    if (gone) { this.hailers.splice(this.hailers.indexOf(gone), 1); this.dispose(gone); this.spawnHailer(); }

    if (this.state === 'free') {
      const h = this.hailers.find((q) => Math.hypot(q.spot.x - P.pos.x, q.spot.z - P.pos.z) < PICKUP_R);
      if (h && speed < SLOW) this.beginBoarding(h);
    } else if (this.state === 'boarding' || this.state === 'alighting') this.updateWalk(dt);
    else if (this.state === 'riding') {
      const T = this.trip;
      T.time += dt;
      // the passenger notices every knock: a collision (a big crash counts double) or smashed street furniture
      if (P.impact > 3.5 && this.clock - T.lastHit > 1) { T.hits += P.impact > 10 ? 2 : 1; T.lastHit = this.clock; }
      const sm = P.smashes ?? 0;
      if (sm > T.smashes) { if (this.clock - T.lastHit > 1) { T.hits++; T.lastHit = this.clock; } T.smashes = sm; }
      this.ring.children[1].material.opacity = 0.2 + 0.1 * Math.sin(this.clock * 5);
      if (Math.hypot(P.pos.x - T.dest.x, P.pos.z - T.dest.z) < DROP_R && speed < SLOW) this.beginAlighting();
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
    this.input.cutscene = true;
    P.vel.set(0, 0);
    this.spawnHailer(); // someone else starts hailing elsewhere
    // the destination: a landmark or a street corner, a fair drive away
    const ok = (d) => { const r = Math.hypot(d.x - h.spot.x, d.z - h.spot.z); return r > 350 && r < 1500; };
    const places = this.places.filter(ok), corners = this.corners.filter(ok);
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const dest = (places.length && (Math.random() < 0.6 || !corners.length)) ? pick(places) : corners.length ? pick(corners) : pick(this.places);
    const road = this.roadDistance(h.spot.node, dest);
    this.trip = { dest, road, par: road / PAR_SPEED + PAR_SLACK, time: 0, hits: 0, lastHit: -9, smashes: P.smashes ?? 0 };
  }

  beginAlighting() {
    const T = this.trip, P = this.player, h = this.rider;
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
    this.rate();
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
      this.state = 'free';
      this.trip = null;
    }
  }

  /** Ride-share rating: 5 stars, minus collisions, minus one for running over par; fare + tip, card, stats. */
  rate() {
    const T = this.trip, late = T.time > T.par;
    const stars = Math.max(1, 5 - T.hits - (late ? 1 : 0));
    const fare = FLAG + (T.road / 1609.34) * PER_MILE, tip = fare * TIP[stars], pay = fare + tip;
    const s = this.stats;
    s.fares++;
    s.stars += stars;
    s.earned += pay;
    this.save();
    const why = [T.hits ? `${T.hits} ${T.hits === 1 ? 'bump' : 'bumps'}` : 'smooth ride', late ? `late (${clock(T.time)} / par ${clock(T.par)})` : `on time (${clock(T.time)})`].join(' · ');
    this.hud.card(`${starLine(stars)} ${stars.toFixed(1)}`, [`FARE ${money(fare)} + TIP ${money(tip)} = ${money(pay)}`, why, `DRIVER RATING ★${this.rating.toFixed(2)} · ${s.fares} ${s.fares === 1 ? 'FARE' : 'FARES'}`], 5200);
    this.hud.cue(stars >= 3 ? 'chime' : 'fail');
    this.lastRating = { stars, fare, tip, pay, hits: T.hits, late };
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
    const s = this.stats, tally = `FARES ${s.fares} · ★${this.rating.toFixed(1)} · ${money(s.earned)}`;
    if (this.state === 'riding') {
      const T = this.trip;
      this.hud.setMission({ timer: `${clock(T.time)} / ${clock(T.par)}`, urgent: T.time > T.par, tank: `TO ${T.dest.label.toUpperCase()}` });
    } else if (this.state === 'boarding') this.hud.setMission({ timer: 'PASSENGER BOARDING…', tank: tally });
    else this.hud.setMission({ timer: 'FOR HIRE', tank: tally });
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
