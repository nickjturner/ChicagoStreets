// police.js — Police Pursuit: dispatch picks a random Loop intersection and car colour, the suspect
// flees along the road graph (traffic.js suspect mode), and ramming it at 15 mph or more pulls it over.
// The cruiser's roof lightbar flashes red / blue through emissive lamp tags — no real lights.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { lampLevels } from '../materials.js';
import { inRing } from '../mapData.js';

const TAKEDOWN = 15 / 2.237; // 15 mph in m/s
const nextCallDelay = () => 5 + Math.random() * 10; // seconds from a catch / lost suspect to the next call
const ESCAPE_AFTER = 60; // once a chase has run this long, losing sight of the suspect ends it
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const COLORS = [['Red', '#d8343a'], ['Blue', '#2f6fd6'], ['Green', '#2f9a4a'], ['Yellow', '#f2c14e'], ['Orange', '#f07a2a'], ['Purple', '#7b3fa0'], ['Silver', '#b9bfcc'], ['Teal', '#1fa39a']];

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();

export class PolicePursuit {
  constructor({ traffic, hud, map, scene, player, camera }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera });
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
    this.timer = 1.2;
  }

  stop() {
    this.active = false;
    this.siren = false;
    this.clear();
    lampLevels.polR.value = lampLevels.polB.value = 0;
    this.hud.toast(null);
  }

  clear() {
    if (this.suspect) this.traffic.removeSuspect(this.suspect);
    this.suspect = null;
    this.marker.visible = false;
  }

  dispatch() {
    const p = this.player.pos;
    // somewhere a short drive away: not on top of us, not across the city
    const pool = this.calls.filter((c) => { const d = Math.hypot(c.node.x - p.x, c.node.z - p.z); return d > 140 && d < 650; });
    const tries = pool.length ? pool : this.calls;
    for (let k = 0; k < 8 && tries.length; k++) {
      const call = tries[Math.floor(Math.random() * tries.length)];
      const [name, hex] = COLORS[Math.floor(Math.random() * COLORS.length)];
      const car = this.traffic.addSuspect(hex, call.node.id);
      if (!car) continue;
      this.suspect = car;
      this.chaseTime = 0;
      this.hiddenFor = 99; // not seen yet: it starts off unhurried
      this.hud.toast(`DISPATCH: ${name} car stolen at ${call.label}`, 4500, 'dispatch');
      return;
    }
    this.timer = 2; // nothing suitable this time: try again shortly
  }

  /** Called by the player car on contact with any traffic car. True = takedown (no knock impulse). */
  onHit(car, speed) {
    if (!this.active || car !== this.suspect) return false;
    if (car.caught) return true; // already pulled over: it stays put
    if (speed < TAKEDOWN) return false;
    car.caught = true;
    car.knock = null;
    car.speed = 0;
    this.hud.toast('SUSPECT CAUGHT!', 2600, 'caught');
    this.nextCall = nextCallDelay();
    this.timer = Math.min(3.2, this.nextCall - 0.5); // let it sit there a moment, then tow it away
    return true;
  }

  update(dt) {
    this.clock += dt;
    // lightbar: alternating red / blue double flashes — only while there's a live call to answer
    this.siren = this.active && !!this.suspect && !this.suspect.caught;
    const t = (this.clock * 3.2) % 2, ph = t % 1, on = this.siren && (ph < 0.2 || (ph > 0.32 && ph < 0.52));
    lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
    lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    if (!this.active) return;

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
        s.cruise = s.chased ? 33 : 15;
        s.accel = s.chased ? 13 : 7;
        if (this.chaseTime >= ESCAPE_AFTER && this.hiddenFor > 2) {
          this.hud.toast('SUSPECT GOT AWAY', 2600, 'lost');
          this.clear();
          this.timer = nextCallDelay();
        }
      }
    }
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

  /** Suspect position for the minimap (null when there is none to chase). */
  target() {
    const s = this.suspect;
    return s && s.path && !s.caught ? s.pos : null;
  }
}
