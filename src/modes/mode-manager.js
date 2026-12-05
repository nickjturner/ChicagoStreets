// mode-manager.js — switches between Free Drive (the red sports car) and Police Pursuit (the cruiser).
// Switching swaps the player's car in place and resets whatever the previous mode had spawned.
import { PolicePursuit } from './police.js';

const MODES = {
  free: { label: 'FREE DRIVE', car: ['sport', '#ff5626'] },
  police: { label: 'POLICE PURSUIT', car: ['police', '#1b1c22'] },
};

export class ModeManager {
  constructor({ player, traffic, hud, map, scene }) {
    Object.assign(this, { player, traffic, hud });
    this.police = new PolicePursuit({ traffic, hud, map, scene, player });
    this.id = 'free';
    hud.setMode(MODES.free.label);
  }

  toggle() {
    this.set(this.id === 'free' ? 'police' : 'free');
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
