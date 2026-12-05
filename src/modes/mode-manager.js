// mode-manager.js — the vehicles and the mode each one plays (picked on the Car Selection Screen,
// car-select.js). Switching swaps the player's car in place and resets whatever the previous mode had
// spawned. To add one (Fire Truck — Fire Dispatch, Ambulance — Medevac, Tuner Car — Street Race …):
// add an entry here with its car model, and start / stop its mission in set().
import { PolicePursuit } from './police.js';

const MODES = {
  free: { name: 'Red Sports Car', mode: 'Free Drive', label: 'FREE DRIVE', desc: 'Cruise the Loop at your own pace — no rules, no rush.', car: ['sport', '#ff5626'] },
  police: { name: 'Police Cruiser', mode: 'Police Pursuit', label: 'POLICE PURSUIT', desc: 'Answer dispatch calls and ram stolen cars to a stop.', car: ['police', '#1b1c22'] },
};

export class ModeManager {
  constructor({ player, traffic, hud, map, scene, camera }) {
    Object.assign(this, { player, traffic, hud });
    this.police = new PolicePursuit({ traffic, hud, map, scene, player, camera });
    this.id = 'free';
    hud.setMode(MODES.free.label);
  }

  /** The selectable vehicles, in card order. */
  list() {
    return Object.entries(MODES).map(([id, m]) => ({ id, ...m }));
  }

  set(id) {
    if (!MODES[id] || id === this.id) return;
    if (this.id === 'police') this.police.stop();
    this.id = id;
    this.player.setModel(...MODES[id].car);
    if (id === 'police') this.police.start();
    this.hud.setMode(MODES[id].label);
    this.hud.toast(MODES[id].label, 1600, 'mode');
  }

  update(dt) {
    if (this.id === 'police') this.police.update(dt);
  }

  /** Something the minimap should point at (the suspect), or null. */
  get target() {
    return this.id === 'police' ? this.police.target() : null;
  }
}
