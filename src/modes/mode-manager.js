// mode-manager.js — the vehicles and the mode each one plays (picked on the Car Selection Screen,
// car-select.js). Switching swaps the player's car in place and resets whatever the previous mode had
// spawned. Missions are built on demand: a mission class is constructed only when its mode is first
// picked (or when its saved stats are reset), not at startup. To add one (Ambulance — Medevac, Tuner
// Car — Street Race …): add an entry here with its car model and `mission` key, and a mission object
// (start / stop / update / target) in `missions`.
import { GpsRoute } from '../gps.js';
import { loadApprovedRoutes } from '../data/approved-race-routes.js';
import { MODE_STATS, MODE_RESET } from './mode-stats.js';
import { setOntarioBlockClosure } from '../story/ontario-block.js';

// Mission classes are their own chunks: a mode's code (and its route manifest) loads the first time that
// vehicle is chosen, so the initial download carries only Free Drive and the shared city.
const MISSION_LOADERS = {
  police: () => import('./police.js').then((m) => m.PolicePursuit),
  fire: () => import('./fire.js').then((m) => m.FireDispatch),
  race: () => import('./race.js').then((m) => m.StreetRace),
  medevac: () => import('./medevac.js').then((m) => m.Medevac),
  taxi: () => import('./taxi.js').then((m) => m.TaxiDriver),
  tour: () => import('./tour.js').then((m) => m.OpenTour),
  storyDay1: () => import('../story/day1.js').then((m) => m.StoryDay1),
  storyDay2: () => import('../story/day2.js').then((m) => m.StoryDay2),
  storyDay3: () => import('../story/day3.js').then((m) => m.StoryDay3),
  storyDay4: () => import('../story/day4.js').then((m) => m.StoryDay4),
  storyDay5: () => import('../story/day5.js').then((m) => m.StoryDay5),
  storyWeek2Day1: () => import('../story/week2/day1.js').then((m) => m.StoryWeek2Day1),
  storyWeek2Day2: () => import('../story/week2/day2.js').then((m) => m.StoryWeek2Day2),
  storyWeek2Day3: () => import('../story/week2/day3.js').then((m) => m.StoryWeek2Day3),
  storyWeek2Day4: () => import('../story/week2/day4.js').then((m) => m.StoryWeek2Day4),
  storyWeek2Day5: () => import('../story/week2/day5.js').then((m) => m.StoryWeek2Day5),
};

export const MODES = {
  free: { name: 'Red Sports Car', mode: 'Free Drive', label: 'FREE DRIVE', desc: 'Cruise the Loop at your own pace — no rules, no rush.', car: ['sport', '#dd2b2b'] },
  police: { name: 'Police Cruiser', mode: 'Police Pursuit', label: 'POLICE PURSUIT', desc: 'Work a 5-minute shift: answer dispatch calls and catch the stolen cars.', car: ['police', '#1b1c22'], mission: 'police' },
  fire: { name: 'Fire Truck', mode: 'Fire Dispatch', label: 'FIRE DISPATCH', desc: 'Race to building and car fires and put them out before they spread.', car: ['fire', '#c8202a'], mission: 'fire' },
  medevac: { name: 'Ambulance', mode: 'Medevac', label: 'MEDEVAC', desc: 'Work a 5-call shift: reach the patient, load them up, and race to the nearest hospital.', car: ['ambulance', '#f4f4f0'], mission: 'medevac' },
  race: { name: 'Import Tuner', mode: 'Street Race', label: 'STREET RACE', desc: 'Line up against three tuners and race them across the Loop.', car: ['import', '#ff7a1a'], mission: 'race' },
  taxi: { name: 'Yellow Cab', mode: 'Taxi Driver', label: 'TAXI DRIVER', desc: 'Work a shift of fares across town. Watch out for your rating.', car: ['taxi', '#ffcc12'], mission: 'taxi' },
  tour: { name: 'Open Top Bus', mode: 'Hop on, hop off', label: 'HOP ON, HOP OFF', desc: 'Load up passengers for a tour of Chicago. Don\'t run out of time.', car: ['tourbus', '#7a1f2b'], mission: 'tour' },
  storyDay1: { name: 'Yellow Cab', mode: 'Story Mode', label: 'STORY · DAY 1', desc: 'Pick up Rob at the Ohio motel and drive him to Wabash Jewelers Center.', car: ['taxi', '#ffcc12'], mission: 'storyDay1', hidden: true },
  storyDay2: { name: 'Police Squad Car', mode: 'Story Mode', label: 'STORY · DAY 2', desc: 'Chase the suspect from Wabash Jewelers Center to the Ontario St grocery.', car: ['police', '#1b1c22'], mission: 'storyDay2', hidden: true },
  storyDay3: { name: 'Fire Engine', mode: 'Story Mode', label: 'STORY · DAY 3', desc: 'Put out the wreck and the Ontario St grocery fire.', car: ['fire', '#c8202a'], mission: 'storyDay3', hidden: true },
  storyDay4: { name: 'Ambulance', mode: 'Story Mode', label: 'STORY · DAY 4', desc: 'Pick up Rob at the Ontario St crash and take him to the hospital.', car: ['ambulance', '#f4f4f0'], mission: 'storyDay4', hidden: true },
  storyDay5: { name: 'Import Tuner', mode: 'Story Mode', label: 'STORY · DAY 5', desc: 'Drive Rob from the hospital to the Washington/Dearborn Blue Line station and lose the patrol cars.', car: ['import', '#ff7a1a'], mission: 'storyDay5', hidden: true },
  storyWeek2Day1: { name: 'Tour Bus', mode: 'Story Mode', label: 'STORY · WEEK 2 · DAY 1', desc: 'Pick up the football fans at the Hilton and take them to the stadium tailgate.', car: ['tourcoach', '#2f5a4c'], mission: 'storyWeek2Day1', hidden: true },
  storyWeek2Day2: { name: 'Fire Engine', mode: 'Story Mode', label: 'STORY · WEEK 2 · DAY 2', desc: 'Put out a vehicle and grill fire in the stadium tailgate parking lot.', car: ['fire', '#c8202a'], mission: 'storyWeek2Day2', hidden: true },
  storyWeek2Day3: { name: 'Police Squad Car', mode: 'Story Mode', label: 'STORY · WEEK 2 · DAY 3', desc: 'As Officer Lawson, run down the rival fan muscle car before it escapes the city to the highway.', car: ['police', '#1b1c22'], mission: 'storyWeek2Day3', hidden: true },
  storyWeek2Day4: { name: 'Taxi', mode: 'Story Mode', label: 'STORY · WEEK 2 · DAY 4', desc: 'Pick up Dwayne Nelson at 520 S Michigan and race him to the stadium players\' entrance.', car: ['taxi', '#ffcc12'], mission: 'storyWeek2Day4', hidden: true },
  storyWeek2Day5: { name: 'Ambulance', mode: 'Story Mode', label: 'STORY · WEEK 2 · DAY 5', desc: 'Bring Dwayne Nelson out of the stadium players\' entrance on a stretcher and transport him to the hospital ER.', car: ['ambulance', '#f4f4f0'], mission: 'storyWeek2Day5', hidden: true },
};

export class ModeManager {
  constructor({ player, traffic, hud, map, scene, camera, city, rig, input, pedestrians = null }) {
    Object.assign(this, { player, traffic, hud });
    this.pilot = null; // the free driver (a race's rivals and squad cars, the pursuit's suspect), built with the first mission
    this.deps = { traffic, hud, map, scene, player, camera, city, rig, input, pilot: null, pedestrians };
    this.missions = {}; // mission key → instance, built on first use (getMission)
    this.gps = new GpsRoute({ map, traffic }); // the route line on the maps (each mode says whether, and where)
    this.id = 'free';
    this._raceLightbar = null;
    // One stable hit handler for every mission. The mission constructors overwrite traffic.onPlayerHit,
    // so getMission re-installs this after each construction. Same order as the old eager setup: a
    // street race's squad car takes cop hits, Police Pursuit handles every other car.
    this._onPlayerHit = (car, speed, closing, px, pz) => {
      if (this.mission?.onHit) return this.mission.onHit(car, speed, closing, px, pz);
      if (car.cop) return this.missions.race?.police?.hit(car, closing ?? 0) ?? false;
      return this.missions.police?.onHit(car, speed, closing, px, pz) ?? false;
    };
    traffic.onPlayerHit = this._onPlayerHit;
    hud.setMode(MODES.free.label);
  }

  /** Start loading the heavy Street Race route manifest early (the Car Selection Screen calls this). */
  preload(id = 'race') {
    if (MODES[id]?.mission === 'race') loadApprovedRoutes().catch(() => {}); // (a failed load retries when chosen)
  }

  /** The mission instance for `key`: its code and routes load on first use, then it is cached.
   *  When `token` is given, a stale request (the player picked another car or cancelled) returns
   *  null before constructing anything. */
  async getMission(key, token) {
    let mission = this.missions[key];
    if (mission) return mission;
    const load = MISSION_LOADERS[key];
    if (!load) return null;
    const stale = () => token !== undefined && token !== this._setToken;
    if (key === 'race') await loadApprovedRoutes(); // Street Race also needs its route manifest chunk
    if (stale()) return null;
    const [Cls, Pilot] = await Promise.all([
      load(), // the mission's own chunk
      this.pilot ? null : import('../ai-pilot.js').then((m) => m.Pilot),
    ]);
    if (stale()) return null;
    if (this.missions[key]) return this.missions[key]; // (built meanwhile by a second call)
    if (!this.pilot) {
      this.pilot = new Pilot({ traffic: this.traffic, city: this.deps.city, map: this.deps.map });
      this.deps.pilot = this.pilot;
    }
    mission = new Cls(this.deps);
    this.missions[key] = mission;
    if (key === 'race' && this._raceLightbar) mission.police.lightbar = this._raceLightbar;
    this.traffic.onPlayerHit = this._onPlayerHit; // (the constructors assign their own handler)
    return mission;
  }

  /** The selectable vehicles, in card order. */
  list() {
    return Object.entries(MODES).filter(([, m]) => !m.hidden).map(([id, m]) => ({ id, ...m }));
  }

  /** The best-stat line for a vehicle's Mode Select card, read from that mode's saved stats. */
  stats(id) {
    const key = MODES[id]?.mission;
    if (!key) return 'FREE ROAM · NO SCORE';
    const mission = this.missions[key];
    if (mission) return mission.bestLine?.() ?? '';
    return MODE_STATS[key]?.() ?? ''; // reads the saved line without loading or constructing the mission
  }

  /** Wipe a vehicle mode's saved stats (the Street Race career reset on the Car Selection Screen). */
  resetStats(id) {
    const key = MODES[id]?.mission;
    if (!key) return;
    const mission = this.missions[key];
    if (mission) mission.resetCareer?.();
    else MODE_RESET[key]?.(); // reset the saved stats without loading or building the mission
  }

  /** The running mission, or null in Free Drive. Never constructs a mission. */
  get mission() {
    const key = MODES[this.id]?.mission;
    return key ? this.missions[key] ?? null : null;
  }

  /** Cancel a pending set() (the Car Selection Screen closed while its mission was loading). */
  cancelPending() {
    this._setToken = (this._setToken ?? 0) + 1;
  }

  async set(id) {
    if (!MODES[id]) return false;
    const key = MODES[id].mission;
    if (id === this.id && (!key || this.missions[key])) { // already driving it
      this.cancelPending(); // a pending switch to another mode is abandoned
      return true;
    }
    const token = (this._setToken = (this._setToken ?? 0) + 1);
    let mission = null;
    if (key) {
      try {
        mission = await this.getMission(key, token); // may load the Street Race route manifest
      } catch (err) {
        console.error('mode start failed:', err);
        if (token === this._setToken) this.hud.toast('COULD NOT START MODE', 2400);
        return false;
      }
      if (token !== this._setToken) return false; // switched to another vehicle or cancelled while it loaded
      if (!mission) {
        this.hud.toast('COULD NOT START MODE', 2400);
        return false;
      }
    }
    // Commit only after the mission is ready: a failed load keeps the previous car and mode running
    // (and the Car Selection Screen stays open so the player can retry).
    this.mission?.stop(); // despawn whatever the previous mode had out
    this.gps.clear();
    this.id = id;
    // every Week 1 story day has the east side of the Ontario St block closed with a road block
    setOntarioBlockClosure(id.startsWith('storyDay'), this.deps);
    this.player.setModel(...MODES[id].car);
    this.hud.setMode(MODES[id].label);
    mission?.start();
    this.hud.toast(MODES[id].label, 1600, 'mode');
    return true;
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
