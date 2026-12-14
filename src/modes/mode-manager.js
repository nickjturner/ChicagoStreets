// mode-manager.js — the vehicles and the mode each one plays (picked on the Car Selection Screen,
// car-select.js). Switching swaps the player's car in place and resets whatever the previous mode had
// spawned. To add one (Ambulance — Medevac, Tuner Car — Street Race …): add an entry here with its car
// model and `mission` key, and a mission object (start / stop / update / target) in `missions`.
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
  taxi: { name: 'Yellow Cab', mode: 'Taxi Driver', label: 'TAXI DRIVER', desc: 'Work a shift of back-to-back fares across town. Beat each deadline for bonus pay and stars; bumps and rough driving cost you.', car: ['taxi', '#ffcc12'], mission: 'taxi' },
  tour: { name: 'Open Top Bus', mode: 'Hop on, hop off', label: 'HOP ON, HOP OFF', desc: 'Load up passengers for a tour of Chicago, earn tips and gain extra time by visiting landmarks.', car: ['tourbus', '#7a1f2b'], mission: 'tour' },
};

export class ModeManager {
  constructor({ player, traffic, hud, map, scene, camera, city, rig, input }) {
    Object.assign(this, { player, traffic, hud });
    const pilot = (this.pilot = new Pilot({ traffic, city, map })); // the free driver: a race's rivals and squad cars, the pursuit's suspect
    this.police = new PolicePursuit({ traffic, hud, map, scene, player, camera, city, pilot });
    this.fire = new FireDispatch({ traffic, hud, map, scene, player, camera, city, rig, input });
    this.race = new StreetRace({ traffic, hud, map, scene, player, camera, rig, input, city, pilot });
    this.medevac = new Medevac({ traffic, hud, map, scene, player, camera, city, input });
    this.taxi = new TaxiDriver({ traffic, hud, map, scene, player, camera, city, input });
    this.tour = new OpenTour({ traffic, hud, map, scene, player, camera, city, input });
    this.missions = { police: this.police, fire: this.fire, race: this.race, medevac: this.medevac, taxi: this.taxi, tour: this.tour };
    this.gps = new GpsRoute({ map, traffic }); // the route line on the maps (each mode says whether, and where)
    this.id = 'free';
    hud.setMode(MODES.free.label);
  }

  /** The selectable vehicles, in card order. */
  list() {
    return Object.entries(MODES).map(([id, m]) => ({ id, ...m }));
  }

  /** The best-stat line for a vehicle's Mode Select card, read from that mode's saved stats. */
  stats(id) {
    const mission = this.missions[MODES[id]?.mission];
    return mission ? mission.bestLine() : 'FREE ROAM · NO SCORE';
  }

  /** Wipe a vehicle mode's saved stats (the Street Race career reset on the Car Selection Screen). */
  resetStats(id) {
    this.missions[MODES[id]?.mission]?.resetCareer?.();
  }

  /** The running mission (police / fire), or null in Free Drive. */
  get mission() {
    return this.missions[MODES[this.id].mission] ?? null;
  }

  set(id) {
    if (!MODES[id] || id === this.id) return;
    this.mission?.stop(); // despawn whatever the previous mode had out
    this.gps.clear();
    this.id = id;
    this.player.setModel(...MODES[id].car);
    this.mission?.start();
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
}
