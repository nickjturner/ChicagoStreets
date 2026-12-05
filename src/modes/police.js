// police.js — Police Pursuit: dispatch picks a random Loop intersection and car colour, the suspect
// flees along the road graph (traffic.js suspect mode), and ramming it at 15 mph or more pulls it over.
// The cruiser's roof lightbar flashes red / blue through emissive lamp tags — no real lights.
import * as THREE from 'three';
import { lampLevels } from '../materials.js';
import { inRing } from '../mapData.js';

const TAKEDOWN = 15 / 2.237; // 15 mph in m/s
const COLORS = [['Red', '#d8343a'], ['Blue', '#2f6fd6'], ['Green', '#2f9a4a'], ['Yellow', '#f2c14e'], ['Orange', '#f07a2a'], ['Purple', '#7b3fa0'], ['Silver', '#b9bfcc'], ['Teal', '#1fa39a']];

/** "W Van Buren St" → "Van Buren" */
const baseName = (name) => (name ?? '')
  .replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '')
  .replace(/\s+(St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Pl|Place|Ct|Court|Rd|Road|Ter|Terrace|Way|Plz|Plaza)\.?$/i, '')
  .trim();

export class PolicePursuit {
  constructor({ traffic, hud, map, scene, player }) {
    Object.assign(this, { traffic, hud, map, scene, player });
    this.active = false;
    this.suspect = null;
    this.clock = 0;
    this.timer = 0; // countdown to the next step (dispatch / clear a caught suspect)
    this.lostFor = 0;
    // Loop intersections that make a readable dispatch: two named streets meeting, drivable away
    const loop = map.elevated.corners;
    this.calls = [];
    for (const n of map.nodes) {
      if (!loop || !inRing(n.x, n.z, loop) || !traffic.out[n.id]?.length) continue;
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
    this.lostFor = 0;
  }

  stop() {
    this.active = false;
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
      this.lostFor = 0;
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
    this.timer = 3.2; // let it sit there a moment, then the next call
    return true;
  }

  update(dt) {
    this.clock += dt;
    // lightbar: alternating red / blue double flashes
    const t = (this.clock * 3.2) % 2, ph = t % 1, on = ph < 0.2 || (ph > 0.32 && ph < 0.52);
    lampLevels.polR.value = t < 1 && on ? 1 : 0.06;
    lampLevels.polB.value = t >= 1 && on ? 1 : 0.06;
    if (!this.active) return;

    const s = this.suspect;
    if (s) {
      this.marker.visible = !s.caught && !!s.path;
      if (s.model.root.visible) this.marker.position.set(s.model.root.position.x, s.model.root.position.y + 4.2 + Math.sin(this.clock * 4) * 0.25, s.model.root.position.z);
      this.marker.rotation.y += dt * 2;
      // a suspect that has got clean away (far off for a while) is lost: next call
      const d = Math.hypot(s.pos.x - this.player.pos.x, s.pos.z - this.player.pos.z);
      this.lostFor = !s.caught && d > 900 ? this.lostFor + dt : 0;
      if (this.lostFor > 15) {
        this.hud.toast('SUSPECT LOST', 2400, 'lost');
        this.clear();
        this.timer = 3;
      }
    }
    if (this.timer > 0 && (this.timer -= dt) <= 0) {
      if (this.suspect?.caught) { this.clear(); this.timer = 1.4; } // towed away; next call shortly
      else if (!this.suspect) this.dispatch();
    }
  }

  /** Suspect position for the minimap (null when there is none to chase). */
  target() {
    const s = this.suspect;
    return s && s.path && !s.caught ? s.pos : null;
  }
}
