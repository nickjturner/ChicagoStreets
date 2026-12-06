// tour.js — Open Tour Bus: the player drives a red open-top double-decker. It starts at the Wrigley Building
// curb (a glowing gold zone): hold still in it for two seconds and a group of sightseers climbs aboard,
// filling the top-deck seats one by one, and a 5:00 clock starts. Eight landmarks — Millennium Park, the Water
// Tower, the Art Institute, Willis Tower, Daley Plaza, the Merchandise Mart, Navy Pier and Buckingham Fountain — all show at
// once as flashing minimap markers and glowing magenta curb rings, in any order. Stop in an unvisited ring
// for a Photo Op (about 1.75 s of camera flashes glinting on the top deck) and it's ticked off for this run.
// Each photo stop scores 100 × the Sightseeing Combo, which climbs with every landmark reached cleanly and
// resets on a collision; collisions and crashes also cost points and Smoothness. Back in the Wrigley zone
// before 0:00 the tour ends: everyone gets off, a summary card shows the landmarks seen, the smoothness /
// crash bonus and the total, and the next group boards as you hold in the zone. Miss the clock and the tour
// is late (no on-time bonus, no more photo stops) until you bring them back.
//
// The riders are two InstancedMeshes (shirts, heads) parented to the bus body, so filling and emptying the
// seats is only a count change — no extra draw calls. Rings are a few small meshes; flashes are an unlit
// instanced glint. No lights.
import * as THREE from 'three';
import { getGradientMap } from '../materials.js';
import { SKIN } from '../easter-eggs.js';
import { groundAt } from '../terrain.js';
import { landmarkStop } from './taxi.js';

const TOUR_T = 300; // s
const ZONE_R = 10; // m: the bus's middle inside a curb ring
const SLOW = 5 / 2.237; // under 5 mph counts as stopped
const BOARD_T = 2, PHOTO_T = 1.75, OFF_T = 1.4; // s
const SIGHTS = [ // [label, landmark, the street its curb stop is on (default: the nearest)]
  ['Millennium Park', 'bean'], ['the Water Tower', 'watertower'], ['the Art Institute', 'artinst'], ['Willis Tower', 'willis'],
  ['Daley Plaza', 'picasso'], ['the Merchandise Mart', 'mart'], ['Navy Pier', 'wheel'], ['Buckingham Fountain', 'buckingham', /Columbus/],
  ['the Field Museum', 'field', /Solidarity/], ['the Shedd Aquarium', 'shedd', /Solidarity/], ['the Adler Planetarium', 'adler', /Solidarity/],
];
const PHOTO = 100, BUMP = 25, CRASH = 75, ON_TIME = 200, COMBO_MAX = 5;
const SHIRTS = ['#c8323c', '#2f6fd6', '#2f7a4a', '#e0b33a', '#7b3fa0', '#d86a2c', '#f4f2ec', '#1f4f7a', '#e85a8a', '#3fae6b'];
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
    this.depot = landmarkStop(map, decks, 'wrigley', 180, /Michigan/); // its Michigan Ave frontage, on the Wrigley side
    if (this.depot) this.depot.ring = this.makeRing('#ffc83a', 'tour-depot');
    this.sights = [];
    for (const [label, kind, street] of SIGHTS) {
      const stop = landmarkStop(map, decks, kind, 180, street); // Buckingham: on Columbus Dr at the walk in to the plaza
      if (stop) this.sights.push({ label, ...stop, ring: this.makeRing('#ff4fd8', `tour-sight-${kind}`) });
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
    stop.ring.position.set(stop.x, groundAt(stop.x, stop.z) + 0.05, stop.z);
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
    this.hud.toast('OPEN TOUR BUS: hold still to board at the Wrigley Building', 3400, 'fare');
  }

  stop() {
    this.active = false;
    this.state = 'idle';
    for (const m of [this.torsos, this.heads, this.glints]) m.removeFromParent();
    if (this.depot) this.depot.ring.visible = false;
    for (const s of this.sights) s.ring.visible = false;
    this.run = null;
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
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
      this.torsos.setColorAt(i, c.set(SHIRTS[Math.floor(Math.random() * SHIRTS.length)]));
      this.heads.setColorAt(i, c.set(SKIN[Math.floor(Math.random() * SKIN.length)]));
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
    this.depot.ring.children[1].material.opacity = (this.state === 'boarding' || (R && (R.late || R.time < 60 || R.seen.size === this.sights.length))) ? 0.18 + 0.2 * pulse : 0.08;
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
    if (R && (this.state === 'touring' || this.state === 'photo')) {
      R.time -= dt;
      if (!inZone(this.depot)) R.left = true;
      if (R.time <= 0 && !R.late) { R.late = true; this.hud.toast("TIME'S UP! Bring them back to the Wrigley Building", 3400, 'lost'); }
    }

    if (this.state === 'boarding') {
      // hold still in the Wrigley zone: they climb aboard one by one
      if (inZone(this.depot) && speed < SLOW) this.hold += dt; else this.hold = Math.max(0, this.hold - dt * 2);
      this.setRiders((this.hold / BOARD_T) * this.group.n);
      if (this.hold >= BOARD_T) this.beginTour();
    } else if (this.state === 'touring') {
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
      if (this.offT >= OFF_T) { this.newGroup(); this.setRiders(0); this.state = 'boarding'; this.hold = 0; }
    }
    this.updateFlashes(dt);
    this.hudUpdate();
  }

  beginTour() {
    this.setRiders(this.group.n);
    this.state = 'touring';
    this.run = { time: TOUR_T, left: false, seen: new Set(), order: [], photo: 0, combo: 1, best: 1, clean: true, bumps: 0, crashes: 0, smooth: 100, penalty: 0, late: false, lastHit: -9, smashes: this.player.smashes ?? 0 };
    this.hud.toast(`TOUR STARTED: ${this.group.n} sightseers aboard · 5:00 on the clock`, 3200, 'caught');
  }

  /** Collisions on a run: points off, smoothness down, the combo back to ×1. */
  trackKnocks(R) {
    const P = this.player;
    const hit = (big) => {
      if (this.clock - R.lastHit < 1) return;
      R.lastHit = this.clock;
      if (big) { R.crashes++; R.penalty += CRASH; R.smooth = Math.max(0, R.smooth - 20); } else { R.bumps++; R.penalty += BUMP; R.smooth = Math.max(0, R.smooth - 8); }
      R.combo = 1;
      R.clean = false;
    };
    if (P.impact > 3.5) hit(P.impact > 10);
    const sm = P.smashes ?? 0;
    if (sm > R.smashes) { hit(false); R.smashes = sm; }
  }

  takePhoto(s) {
    const R = this.run;
    const gain = PHOTO * R.combo;
    R.best = Math.max(R.best, R.combo);
    R.photo += gain;
    R.seen.add(s);
    R.order.push(s.label);
    this.hud.toast(`PHOTO OP: ${s.label.toUpperCase()} +${gain}${R.combo > 1 ? ` (COMBO ×${R.combo})` : ''}`, 2600, 'caught');
    R.combo = Math.min(COMBO_MAX, R.combo + 1); // the next clean stop is worth more
    this.state = 'touring';
    this.photo = null;
  }

  endTour() {
    const R = this.run, n = R.seen.size;
    const smoothBonus = Math.round((R.smooth / 100) * 50 * n);
    const onTime = R.late ? 0 : ON_TIME, timeLeft = R.late ? 0 : Math.round(R.time);
    const total = Math.max(0, R.photo + smoothBonus + onTime + timeLeft - R.penalty);
    const short = R.order.map((l) => l.replace(/^the /, '')).join(', ');
    this.hud.card(`${R.late ? 'BACK LATE' : 'TOUR COMPLETE'} · ${pts(total)}`, [
      `SIGHTS ${n}/${this.sights.length}${n ? `: ${short}` : ''}`,
      `PHOTO OPS +${pts(R.photo)} · BEST COMBO ×${R.best}`,
      `SMOOTHNESS ${R.smooth}% +${smoothBonus}${R.penalty ? ` · KNOCKS −${R.penalty}` : ''}`,
      R.late ? 'LATE: NO ON-TIME BONUS' : `ON TIME +${ON_TIME} · TIME LEFT +${timeLeft}`,
    ], 6500);
    this.hud.cue(R.late ? 'fail' : 'chime');
    this.lastTour = { total, sights: n, photo: R.photo, smooth: R.smooth, smoothBonus, penalty: R.penalty, late: R.late };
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
    if (this.state === 'boarding') this.hud.setMission({ timer: this.hold > 0 ? `BOARDING… ${Math.round((this.hold / BOARD_T) * 100)}%` : 'HOLD STILL TO BOARD', tank: 'WRIGLEY BUILDING' });
    else if (this.state === 'disembark') this.hud.setMission({ timer: 'EVERYONE OFF…', tank: 'WRIGLEY BUILDING' });
    else if (R) {
      const tank = this.state === 'photo' ? `PHOTO OP… ${Math.round((this.photo.t / PHOTO_T) * 100)}%` : `SIGHTS ${R.seen.size}/${this.sights.length} · COMBO ×${R.combo} · ${pts(Math.max(0, R.photo - R.penalty))}`;
      this.hud.setMission({ timer: R.late ? 'LATE!' : mmss(R.time), urgent: R.late || R.time < 30, tank });
    }
  }

  /**
   * Minimap objective: only the Wrigley zone, when it matters (boarding, under a minute left, every sight
   * seen, or late). The sights themselves are all on the maps all the time (blips) — no suggested order.
   */
  target() {
    if (!this.active || !this.depot) return null;
    const R = this.run;
    if (!R || R.late || R.time < 60 || R.seen.size === this.sights.length) return { x: this.depot.x, z: this.depot.z, kind: 'depot' };
    return null;
  }

  /** Every sight, always: still to see (magenta, flashing on the maps) or done this run (green). */
  blips() {
    if (!this.active) return null;
    const R = this.run;
    return this.sights.map((s) => ({ x: s.x, z: s.z, kind: R?.seen.has(s) ? 'sightDone' : 'sight' }));
  }
}
