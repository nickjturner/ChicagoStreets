// audio/index.js — wires the procedural sound system into the game: one AudioEngine (unlocked on the
// first key / click / tap), the car radio, vehicle + world SFX, and the easter-egg music cues.
import { AudioEngine } from './engine.js';
import { Music } from './music.js';
import { Sfx } from './sfx.js';

export class GameAudio {
  constructor({ hud }) {
    this.hud = hud;
    this.eng = new AudioEngine();
    this.music = new Music(this.eng, { onLabel: (t) => hud.audioLabel(t) });
    this.sfx = new Sfx(this.eng);
    this.unlockedAt = 0;
    this.eng.onReady(() => {
      this.unlockedAt = performance.now();
      hud.audioLabel(this.music.index >= 0 ? this.music.name : 'RADIO OFF');
    });
    this.eng.armUnlock();
    // mission events → cues (every mission already announces them through a HUD toast)
    hud.onToast = (text, kind) => {
      if (kind === 'caught') {
        if (/^[123]$/.test(text)) this.sfx.beep(false);
        else if (text === 'GO!') this.sfx.beep(true);
        else this.sfx.chime();
      } else if (kind === 'lost') this.sfx.fail();
      else if (kind === 'dispatch') this.sfx.dispatch();
    };
    hud.onCue = (name, ...args) => this.sfx[name]?.(...args); // one-off cues a mission asks for by name (the taxi hailer's whistle)
  }

  /** R tap / the HUD radio button. The gesture that unlocks audio just shows the current station. */
  nextStation() {
    if (!this.eng.ready || performance.now() - this.unlockedAt < 250) return;
    this.music.next();
  }

  /** Pause / resume all sound (a full-screen menu, the app hidden). */
  suspend() { this.eng.suspend(); }
  resume() { this.eng.resume(); }

  /** Player volumes (0…1): master, radio, sfx (the settings menu). */
  setVolumes(v) { this.eng.setVolumes(v); }

  /** H: the horn in ordinary cars; mute / unmute the siren in emergency vehicles. */
  hornOrSiren() {
    if (this.sfx.hasSiren) this.hud.audioLabel(this.sfx.toggleSiren() ? 'SIREN ON' : 'SIREN MUTED');
    else this.sfx.horn();
  }

  /** Per frame. `eggs` = proximity levels { singers, parade, bucketBoys, … } (0…1). */
  update(dt, state, eggs) {
    if (!this.eng.ready) return;
    this.sfx.setVehicle(state.vehicle);
    this.sfx.update(dt, state);
    this.music.update(eggs, !!state.paused);
  }
}
