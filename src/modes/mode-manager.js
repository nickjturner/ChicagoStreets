// mode-manager.js — the vehicles and the mode each one plays (picked on the Car Selection Screen,
// car-select.js). Switching swaps the player's car in place and resets whatever the previous mode had
// spawned. Missions are built on demand: a mission class is constructed only when its mode is first
// picked (or when its saved stats are reset), not at startup. To add one (Ambulance — Medevac, Tuner
// Car — Street Race …): add an entry here with its car model and `mission` key, and a mission object
// (start / stop / update / target) in `missions`.
import { PolicePursuit } from './police.js';
import { FireDispatch } from './fire.js';
import { StreetRace } from './race.js';
import { Medevac } from './medevac.js';
import { TaxiDriver } from './taxi.js';
import { OpenTour } from './tour.js';
import { GpsRoute } from '../gps.js';
import { Pilot } from '../ai-pilot.js';

export const MODES = {
  free: { name: 'Red Sports Car', mode: 'Free Drive', label: 'FREE DRIVE', desc: 'Cruise the Loop at your own pace — no rules, no rush.', car: ['sport', '#dd2b2b'] },
  police: { name: 'Police Cruiser', mode: 'Police Pursuit', label: 'POLICE PURSUIT', desc: 'Work a 5-minute shift: answer dispatch calls and catch the stolen cars.', car: ['police', '#1b1c22'], mission: 'police' },
  fire: { name: 'Fire Truck', mode: 'Fire Dispatch', label: 'FIRE DISPATCH', desc: 'Race to building and car fires and put them out before they spread.', car: ['fire', '#c8202a'], mission: 'fire' },
  medevac: { name: 'Ambulance', mode: 'Medevac', label: 'MEDEVAC', desc: 'Work a 5-call shift: reach the patient, load them up, and race to the nearest hospital.', car: ['ambulance', '#f4f4f0'], mission: 'medevac' },
  race: { name: 'Import Tuner', mode: 'Street Race', label: 'STREET RACE', desc: 'Line up against three tuners and race them across the Loop.', car: ['import', '#ff7a1a'], mission: 'race' },
  taxi: { name: 'Yellow Cab', mode: 'Taxi Driver', label: 'TAXI DRIVER', desc: 'Work a shift of fares across town. Watch out for your rating.', car: ['taxi', '#ffcc12'], mission: 'taxi' },
  tour: { name: 'Open Top Bus', mode: 'Hop on, hop off', label: 'HOP ON, HOP OFF', desc: 'Load up passengers for a tour of Chicago. Don\'t run out of time.', car: ['tourbus', '#7a1f2b'], mission: 'tour' },
};

const MISSION_CLASSES = {
  police: PolicePursuit,
  fire: FireDispatch,
  race: StreetRace,
  medevac: Medevac,
  taxi: TaxiDriver,
  tour: OpenTour,
};

export class ModeManager {
  constructor({ player, traffic, hud, map, scene, camera, city, rig, input }) {
    Object.assign(this, { player, traffic, hud });
    const pilot = (this.pilot = new Pilot({ traffic, city, map })); // the free driver: a race's rivals and squad cars, the pursuit's suspect
    this.deps = { traffic, hud, map, scene, player, camera, city, rig, input, pilot };
    this.missions = {}; // mission key → instance, built on first use (getMission)
    this.gps = new GpsRoute({ map, traffic }); // the route line on the maps (each mode says whether, and where)
    this.id = 'free';
    this._raceLightbar = null;
    // One stable hit handler for every mission. The mission constructors overwrite traffic.onPlayerHit,
    // so getMission re-installs this after each construction. Same order as the old eager setup: a
    // street race's squad car takes cop hits, Police Pursuit handles every other car.
    this._onPlayerHit = (car, speed, closing, px, pz) => {
      if (car.cop) return this.missions.race?.police?.hit(car, closing ?? 0) ?? false;
      return this.missions.police?.onHit(car, speed, closing, px, pz) ?? false;
    };
    traffic.onPlayerHit = this._onPlayerHit;
    hud.setMode(MODES.free.label);
  }

  /** The mission instance for `key`, constructed on first use and cached. */
  getMission(key) {
    let mission = this.missions[key];
    if (mission) return mission;
    const Cls = MISSION_CLASSES[key];
    if (!Cls) return null;
    mission = new Cls(this.deps);
    this.missions[key] = mission;
    if (key === 'race' && this._raceLightbar) mission.police.lightbar = this._raceLightbar;
    this.traffic.onPlayerHit = this._onPlayerHit; // (the constructors assign their own handler)
    return mission;
  }

  /** The selectable vehicles, in card order. */
  list() {
    return Object.entries(MODES).map(([id, m]) => ({ id, ...m }));
  }

  /** The best-stat line for a vehicle's Mode Select card, read from that mode's saved stats. */
  stats(id) {
    const key = MODES[id]?.mission;
    if (!key) return 'FREE ROAM · NO SCORE';
    const mission = this.missions[key];
    if (mission) return mission.bestLine?.() ?? '';
    return MISSION_CLASSES[key]?.bestLine?.() ?? ''; // static: reads the saved line without constructing
  }

  /** Wipe a vehicle mode's saved stats (the Street Race career reset on the Car Selection Screen). */
  resetStats(id) {
    const key = MODES[id]?.mission;
    if (!key) return;
    const mission = this.missions[key];
    if (mission) mission.resetCareer?.();
    else MISSION_CLASSES[key]?.resetCareer?.(); // static: reset without building the mission
  }

  /** The running mission, or null in Free Drive. Never constructs a mission. */
  get mission() {
    const key = MODES[this.id]?.mission;
    return key ? this.missions[key] ?? null : null;
  }

  set(id) {
    if (!MODES[id] || id === this.id) return;
    this.mission?.stop(); // despawn whatever the previous mode had out
    this.gps.clear();
    this.id = id;
    this.player.setModel(...MODES[id].car);
    const key = MODES[id].mission;
    if (key) this.getMission(key)?.start();
    this.hud.setMode(MODES[id].label);
    this.hud.toast(MODES[id].label, 1600, 'mode');
  }

  update(dt) {
    this.mission?.update(dt);
    this.traffic.emergency = !!this.mission?.siren; // lights on: cars ahead pull over to let us through
    this.gps.update(dt, this.player, this.mission?.gps?.() ?? null); // the mode decides whether guidance is on
  }

  /** The GPS route line for the minimap and the big map, or null when the mode keeps guidance off. */
  get route() {
    return this.gps.points.length > 1 ? this.gps.points : null;
  }

  /**
   * True when the player is free driving or on a live leg of a mission: a fare to drop, a fire or patient
   * to reach, a tour stop to head for. False while waiting for work (no dispatch, no fare in the cab).
   */
  get onTask() {
    if (this.id === 'free') return true;
    return this.mission?.onTask?.() === true;
  }

  /** Zones a city event must keep out of ([{ x, z, r }]): a race keeps its gates clear, the rest do not. */
  get keepClear() {
    return this.mission?.keepClear?.() ?? null;
  }

  /** The line's width in metres: the narrowest street the route runs along. */
  get routeWidth() {
    return this.gps.width;
  }

  /** Something the minimap should point at (suspect, fire, firehouse), or null. */
  get target() {
    return this.mission?.target() ?? null;
  }

  /** A street race's nearest cruiser after you (chase framing), or null. Never constructs the race. */
  get pursuit() {
    return this.missions.race?.police?.cameraAim?.() ?? null;
  }

  /** The flashing lightbar ambient.js lends a street race's squad cars (main.js sets this at startup). */
  set raceLightbar(fn) {
    this._raceLightbar = fn;
    if (this.missions.race) this.missions.race.police.lightbar = fn;
  }

  get raceLightbar() {
    return this._raceLightbar;
  }
}
