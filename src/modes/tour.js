// tour.js — Open Top Bus — Hop on, hop off: the player drives a maroon open-top double-decker. It starts at
// the Wrigley Building curb (a glowing gold zone): the bus is locked there while a group of sightseers climbs
// aboard, filling the top-deck seats one by one, then a 3:00 clock starts. Ten landmarks — Millennium
// Park, the Water Tower, the Art Institute, Willis Tower, Daley Plaza, the Merchandise Mart, Navy Pier,
// Buckingham Fountain, the Field Museum and the Civic Opera House — all show at once as
// flashing minimap markers and glowing magenta curb rings, in any order. Stop in an unvisited ring for a Photo
// Op (about 3 s of camera flashes glinting on the top deck, the chase camera swinging round the side of the
// bus to look over at the sight until you pull away) and it's ticked off for this run, winding the clock on. Each stop pays a tip based on how calm the drive was since the last stop: crashes and bumps cut it
// hard, and a minor knock against street furniture a quarter as much. The bus can take them back to the Wrigley zone
// at any point: a stop in the gold ring ends the tour. Everyone gets off and a summary card shows the sights seen,
// each stop's tip and the return tip for the time left. Miss the clock and the tour is late (the tips drop by $5 for
// every second late, no return tip, no more photo stops): the HUD and a toast then send the bus back to the drop-off.
//
// The riders are two InstancedMeshes (shirts, heads) parented to the bus body, so filling and emptying the
// seats is only a count change — no extra draw calls. Rings are a few small meshes; flashes are an unlit
// instanced glint. No lights.
import * as THREE from 'three';
import { getGradientMap } from '../materials.js';
import { OUTFITS, pickSkin } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';
import { landmarkStop } from './taxi.js';
import { hitTier, KNOCK } from './collisions.js';

const TOUR_T = 180; // s: 3:00 on the clock at the off
const TIME_BOOST = 30; // s: every landmark seen winds the clock on (no ceiling: ten stops add 5 minutes)
const ZONE_R = 10; // m: the bus's middle inside a curb ring
const SLOW = 5 / 2.237; // under 5 mph counts as stopped
const BOARD_T = 2, PHOTO_T = 3, OFF_T = 1.4; // s (the photo op: long enough for the camera to come round and settle)
// [label, landmark, the street its curb stop is on (default: the nearest), how high the camera aims at it (m;
// default: the middle of its building, up to AIM_MAX), and an optional spot [x, z] for the ring (default: the
// curb lane `landmarkStop` finds)]
const SIGHTS = [
  ['Millennium Park', 'bean', null, 5], ['the Water Tower', 'watertower'], ['the Art Institute', 'artinst'], ['Willis Tower', 'willis'],
  ['Daley Plaza', 'picasso', null, 8], ['the Merchandise Mart', 'mart'], ['Navy Pier', 'wheel', null, 28], ['Buckingham Fountain', 'buckingham', /Columbus/, 4],
  // Field Museum: on the Lake Shore Drive sidewalk round the bend, directly north of the north steps (the bus
  // pulls in alongside)
  ['the Field Museum', 'field', /Shore/, null, [768, 1250]], ['the Civic Opera House', 'opera'],
];
const AIM_MAX = 30; // m: the camera looks no higher up a tall landmark than this (Willis Tower is 442 m)
const TIP_MAX = 60, TIP_TIME = 2; // best tip for a perfectly calm stop, and the return tip per second left
const LATE_PENALTY = 5; // $ off the tour's tips for every second it runs past 0:00
// calm lost per knock: a Major hit (15 mph or more) costs the most, a Minor one under 15 mph KNOCK.minor of
// it, and a Bump against street furniture KNOCK.bump — minimal, but never nothing
const CALM_MAJOR = 18, CALM_MINOR = Math.round(CALM_MAJOR * KNOCK.minor), CALM_BUMP = Math.round(CALM_MAJOR * KNOCK.bump);
const mmss = (t) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
const pts = (n) => n.toLocaleString('en-US');

export class OpenTour {
  constructor({ traffic, hud, map, scene, player, camera, city, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, city, input });
    this.active = false;
    this.siren = false;
    this.state = 'idle'; // toDepot · boarding · touring · photo · disembark
    this.clock = 0;
    const decks = traffic.decks;
    this.depot = landmarkStop(map, decks, 'wrigley', 180, /Michigan/); // the west-side Michigan Ave layby
    if (this.depot) this.depot.ring = this.makeRing('#ffc83a', 'tour-depot');
    this.sights = [];
    for (const [label, kind, street, aim, at] of SIGHTS) {
      const stop = landmarkStop(map, decks, kind, 180, street); // Buckingham: on Columbus Dr at the walk in to the plaza
      if (!stop) continue;
      if (at) { stop.x = at[0]; stop.z = at[1]; } // a fixed ring spot (the Field Museum's sidewalk)
      this.sights.push({ label, ...stop, aim: aim ?? this.middleOf(stop.lx, stop.lz), ring: this.makeRing('#ff4fd8', `tour-sight-${kind}`) });
    }
    // the riders: one instanced mesh of shirts, one of heads (shown by count; parented to the bus body on start)
    const toonMat = (c) => new THREE.MeshToonMaterial({ color: c, gradientMap: getGradientMap() });
    const torso = new THREE.BoxGeometry(0.42, 0.5, 0.28).translate(0, 0.25, 0).toNonIndexed();
    const head = new THREE.BoxGeometry(0.27, 0.29, 0.26).translate(0, 0.66, 0).toNonIndexed();
    torso.computeVertexNormals();
    head.computeVertexNormals();
    this.torsos = new THREE.InstancedMesh(torso, toonMat('#ffffff'), 40);
    this.heads = new THREE.InstancedMesh(head, toonMat('#ffffff'), 40);
    for (const m of [this.torsos, this.heads]) { m.count = 0; m.castShadow = true; m.frustumCulled = false; m.name = 'tour-riders'; }
    // camera-flash glints over the top deck
    this.glints = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 8);
    this.glints.count = 0;
    this.glints.frustumCulled = false;
    this.glints.name = 'tour-flashes';
    this.flashes = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }

  makeRing(color, name) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ZONE_R, 0.26, 6, 44).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
    ring.position.y = 0.2;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(ZONE_R, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    g.add(ring, disc);
    g.name = name;
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  placeRing(stop) {
    // (the ring rides up on a raised sidewalk, e.g. the Field Museum's stop beside Lake Shore Drive)
    const y = groundAt(stop.x, stop.z) + Math.max(0, this.city.surface.heightAt(stop.x, stop.z)) + 0.05;
    stop.ring.position.set(stop.x, y, stop.z);
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.clock = 0;
    const shell = this.player.model.shell;
    shell.add(this.torsos, this.heads, this.glints);
    this.seats = this.player.model.seats ?? [];
    this.torsos.count = this.heads.count = 0;
    if (this.depot) {
      this.placeRing(this.depot);
      this.depot.ring.visible = true;
      for (const s of this.sights) this.placeRing(s);
      // the bus starts parked in the Wrigley zone, facing along the street with the curb on its right
      const d = this.depot;
      this.player.reset(d.x, d.z, Math.atan2(d.rz, -d.rx));
      this.player.vel.set(0, 0);
    }
    this.newGroup();
    this.state = 'boarding';
    this.hold = 0;
    this.run = null;
    this.input.cutscene = true; // the bus is locked until the passengers are aboard
    this.player.vel.set(0, 0);
  }

  stop() {
    this.active = false;
    this.state = 'idle';
    this.photo = this.posed = null;
    this.input.cutscene = false;
    for (const m of [this.torsos, this.heads, this.glints]) m.removeFromParent();
    if (this.depot) this.depot.ring.visible = false;
    for (const s of this.sights) s.ring.visible = false;
    this.run = null;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  /** The Mode Select card's line when the tour has not been built yet: it keeps no saved best. */
  static bestLine() {
    return 'NO TOURS YET';
  }

  /** The Mode Select card's line: the tour's takings (the bus keeps no saved best), or a note that there is none. */
  bestLine() {
    const t = this.lastTour;
    if (!t) return 'NO TOURS YET';
    return `BEST TOUR $${pts(t.total)} · ${t.sights}/${this.sights.length} SIGHTS`;
  }

  /** The next group of sightseers waiting at the stop: how many, and their seats in boarding order. */
  newGroup() {
    const n = Math.min(this.seats.length, 16 + Math.floor(Math.random() * 13));
    const order = this.seats.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, n);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    order.forEach((si, i) => {
      const s = this.seats[si];
      M.compose(p.set(s.x, s.y, s.z), q, one);
      this.torsos.setMatrixAt(i, M);
      this.heads.setMatrixAt(i, M);
      this.torsos.setColorAt(i, c.set(OUTFITS[Math.floor(Math.random() * OUTFITS.length)]));
      this.heads.setColorAt(i, c.set(pickSkin()));
    });
    for (const m of [this.torsos, this.heads]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.group = { n, order };
  }

  setRiders(k) {
    this.torsos.count = this.heads.count = Math.max(0, Math.min(this.group.n, Math.round(k)));
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    this.clock += dt;
    if (!this.active || !this.depot) return;
    const P = this.player, speed = Math.abs(P.speed);
    const inZone = (s) => Math.hypot(P.pos.x - s.x, P.pos.z - s.z) < ZONE_R;
    const R = this.run;
    // the depot glows while it's where you need to be; unvisited sights flash
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 5);
    this.depot.ring.children[1].material.opacity = (this.state === 'boarding' || (R && R.late)) ? 0.18 + 0.2 * pulse : 0.08;
    for (const s of this.sights) {
      // every sight is always out there — your route, your order: magenta (flashing while a tour is on and it's
      // still to see), green once it's been photographed this run
      s.ring.visible = true;
      const done = R?.seen.has(s), live = R && !R.late && !done, on = live && Math.sin(this.clock * 9) > 0;
      s.ring.children[0].material.color.set(done ? '#3ddc84' : on ? '#ffffff' : '#ff4fd8');
      s.ring.children[1].material.color.set(done ? '#3ddc84' : '#ff4fd8');
      s.ring.children[1].material.opacity = done ? 0.12 : on ? 0.3 : 0.18;
    }
    if (R && this.state !== 'disembark') this.trackKnocks(R);
    // the camera keeps the sight framed after the photo until the bus pulls away
    if (this.posed && (this.state !== 'touring' || speed > SLOW || !inZone(this.posed))) this.posed = null;
    if (R && (this.state === 'touring' || this.state === 'photo')) {
      R.time -= dt;
      if (!inZone(this.depot)) R.left = true;
      if (R.time <= 0 && !R.late) { R.late = true; this.hud.toast("RUNNING LATE! RETURN TO THE WRIGLEY BUILDING", 3400, 'lost'); }
    }

    if (this.state === 'boarding') {
      // the bus is locked: they climb aboard one by one
      this.hold += dt;
      this.setRiders((this.hold / BOARD_T) * this.group.n);
      if (this.hold >= BOARD_T) this.beginTour();
    } else if (this.state === 'touring') {
      // back in the Wrigley zone at any point ends the tour
      if (R.left && inZone(this.depot) && speed < SLOW) this.endTour();
      else if (!R.late) {
        const s = this.sights.find((q) => !R.seen.has(q) && inZone(q));
        if (s && speed < SLOW) { this.state = 'photo'; this.photo = { s, t: 0, next: 0 }; this.hud.cue('shutter'); }
      }
    } else if (this.state === 'photo') {
      const ph = this.photo;
      if (!inZone(ph.s) || speed > SLOW * 1.6) { this.state = 'touring'; this.photo = null; } // pulled away too soon
      else {
        ph.t += dt;
        if ((ph.next -= dt) <= 0) { this.flash(); ph.next = 0.12 + Math.random() * 0.18; }
        if (ph.t >= PHOTO_T) this.takePhoto(ph.s);
      }
    } else if (this.state === 'disembark') {
      this.offT += dt;
      this.setRiders(this.group.n * (1 - this.offT / OFF_T));
      if (this.offT >= OFF_T) { this.newGroup(); this.setRiders(0); this.state = 'boarding'; this.hold = 0; this.input.cutscene = true; this.player.vel.set(0, 0); }
    }
    this.updateFlashes(dt);
    this.hudUpdate();
  }

  beginTour() {
    this.setRiders(this.group.n);
    this.input.cutscene = false;
    this.state = 'touring';
    this.run = { time: TOUR_T, left: false, seen: new Set(), order: [], tips: [], calm: 100, majors: 0, minors: 0, bumps: 0, bumpMark: this.player.bumps ?? 0, late: false, lastHit: -9 };
  }

  /**
   * Knocks since the last stop: each one makes the drive less calm, so the next tip is smaller. A Major hit
   * (a vehicle, building or solid obstacle at 15 mph or more) costs the most calm, a Minor one under 15 mph
   * about a third of it, and a Bump against street furniture a fifth.
   */
  trackKnocks(R) {
    const P = this.player;
    const hit = (loss) => {
      if (this.clock - R.lastHit < 1) return;
      R.lastHit = this.clock;
      R.calm = Math.max(0, R.calm - loss);
    };
    const tier = hitTier(P.impact);
    if (tier) { R[tier === 'major' ? 'majors' : 'minors']++; hit(tier === 'major' ? CALM_MAJOR : CALM_MINOR); }
    const bp = P.bumps ?? 0;
    if (bp > R.bumpMark) { const n = bp - R.bumpMark; R.bumps += n; R.bumpMark = bp; hit(CALM_BUMP * n); }
  }

  takePhoto(s) {
    const R = this.run;
    const calm = Math.round(R.calm);
    const tip = Math.round(TIP_MAX * (0.35 + 0.65 * (calm / 100))); // a calm drive since the last stop pays more
    R.tips.push({ label: s.label, tip, calm });
    R.seen.add(s);
    R.order.push(s.label);
    R.time += TIME_BOOST; // each landmark winds the clock on
    const name = s.label.charAt(0).toUpperCase() + s.label.slice(1);
    this.hud.toast(`${name}\nTip: $${tip} - +${TIME_BOOST}s`, 2800, 'caught');
    R.calm = 100; // a fresh stretch of road to the next stop
    this.state = 'touring';
    this.photo = null;
    this.posed = s;
  }

  /** The tour's takings so far: the stop tips, less $5 for every second it has run past 0:00. */
  takings(R) {
    const tips = R.tips.reduce((sum, t) => sum + t.tip, 0);
    const lateSec = R.late ? Math.floor(-R.time) : 0;
    const penalty = lateSec * LATE_PENALTY;
    return { tips, lateSec, penalty, net: Math.max(0, tips - penalty) };
  }

  endTour() {
    const R = this.run, n = R.seen.size;
    const { tips, lateSec, penalty, net } = this.takings(R);
    const timeLeft = R.late ? 0 : Math.round(R.time);
    const returnTip = Math.round(timeLeft * TIP_TIME); // the depot tip for what's left on the clock
    const total = net + returnTip;
    const stops = R.tips.map((t) => `${t.label.replace(/^the /, '')} $${t.tip}`);
    const stopLines = [];
    for (let i = 0; i < stops.length; i += 3) stopLines.push(`STOP TIPS · ${stops.slice(i, i + 3).join(' · ')}`);
    this.hud.card(`${R.late ? 'BACK LATE' : 'TOUR COMPLETE'} · $${pts(total)}`, [
      `SIGHTS ${n}/${this.sights.length} · TIPS $${pts(tips)}`,
      ...stopLines,
      `KNOCKS ${R.majors} MAJOR · ${R.minors} MINOR · ${R.bumps} BUMP${R.bumps === 1 ? '' : 'S'}`,
      R.late ? `LATE ${lateSec}s · TIPS CUT $${pts(penalty)} · NO RETURN TIP` : `RETURN TIP $${pts(returnTip)} · ${timeLeft}s LEFT`,
    ], 7500);
    this.hud.cue(R.late ? 'fail' : 'chime');
    this.lastTour = { total, sights: n, tips: net, returnTip, timeLeft, late: R.late, penalty };
    this.run = null;
    this.state = 'disembark';
    this.offT = 0;
  }

  // --- camera flashes -------------------------------------------------------------------------------------
  flash() {
    if (!this.torsos.count) return;
    const i = Math.floor(Math.random() * this.torsos.count), s = this.seats[this.group.order[i]];
    if (this.flashes.length < 8) this.flashes.push({ x: s.x + (Math.random() - 0.5) * 0.3, y: s.y + 0.95, z: s.z + 0.3, t: 0.14 });
  }

  updateFlashes(dt) {
    this.flashes = this.flashes.filter((f) => (f.t -= dt) > 0);
    this.flashes.forEach((f, i) => {
      const k = 0.6 + (f.t / 0.14) * 0.9; // a quick bright pop that shrinks away
      this.glints.setMatrixAt(i, this._m.compose(this._p.set(f.x, f.y, f.z), this._q.setFromAxisAngle(this._up, f.t * 20), this._s.set(k, k, k)));
    });
    this.glints.count = this.flashes.length;
    if (this.flashes.length) this.glints.instanceMatrix.needsUpdate = true;
  }

  // --- HUD / minimap ----------------------------------------------------------------------------------------
  hudUpdate() {
    const R = this.run;
    if (this.state === 'boarding') this.hud.setMission({ timer: `BOARDING… ${Math.round((this.hold / BOARD_T) * 100)}%`, tank: 'WRIGLEY BUILDING', stack: true });
    else if (this.state === 'disembark') this.hud.setMission({ timer: 'EVERYONE OFF…', tank: 'WRIGLEY BUILDING', stack: true });
    else if (R) {
      const { net, penalty } = this.takings(R);
      // late: the one thing the HUD says about the drop-off is to go back to it
      const tank = R.late
        ? `RUNNING LATE · RETURN TO THE WRIGLEY BUILDING · TIPS $${pts(net)}`
        : `TIPS $${pts(net)} · ${R.seen.size}/${this.sights.length} LANDMARKS VISITED`;
      this.hud.setMission({ timer: R.late ? 'LATE!' : mmss(R.time), urgent: R.late || R.time < 30, tank, stack: true });
    }
  }

  /** How high the middle of the building at (x, z) is (its camera box), up to AIM_MAX; 5 m if there's none. */
  middleOf(x, z) {
    let top = 0;
    for (const o of this.city.occluders) if (x >= o.minX - 6 && x <= o.maxX + 6 && z >= o.minZ - 6 && z <= o.maxZ + 6) top = Math.max(top, o.maxY - groundAt(x, z));
    return top ? Math.max(4, Math.min(AIM_MAX, top / 2)) : 5;
  }

  /** The sight the camera comes round to frame (its middle): at a photo stop, until the bus pulls away. */
  camFocus() {
    const s = this.photo?.s ?? this.posed;
    return s && s.lx != null ? { x: s.lx, z: s.lz, y: s.aim } : null;
  }

  /** No GPS route line: the tour's route planning stays manual (every sight is already on the map). */
  gps() {
    return null;
  }

  /** On a run, heading for a stop: a drop may fire. Waiting at the depot: it may not. */
  onTask() {
    return this.active && this.state !== 'idle';
  }

  /**
   * Minimap objective: only the Wrigley drop-off, when it matters (boarding, the final leg, every sight
   * seen, or late). The sights themselves are all on the maps all the time (blips) — no suggested order.
   */
  target() {
    if (!this.active || !this.depot || !this.run?.late) return null; // only when running late: no return prompt before that
    return { x: this.depot.x, z: this.depot.z, kind: 'depot' };
  }

  /** Every sight, always: still to see (magenta, flashing on the maps) or done this run (green). */
  blips() {
    if (!this.active) return null;
    const R = this.run;
    return this.sights.map((s) => ({ x: s.x, z: s.z, kind: R?.seen.has(s) ? 'sightDone' : 'sight' }));
  }
}
