// day3-phone-script.js — editable cell phone script for Week 1, Day 3 (Fire Engine).
//
// Change messages, sender names, banner timing, GPS card text and button labels here. The mission
// supplies the trigger keys: start (full screen, CFD Dispatch thread), arrival (banner, separate CPD /
// police thread when the engine reaches the crash zone) and extinguished (full screen, player reply in
// the CFD Dispatch thread). `thread` keeps the fire and police conversations separate. `card` shows a
// GPS map crop with a highlighted target zone.
import { CFD_DISPATCH_PROFILE, DISPATCH_PROFILE } from './characters/index.js';

export const DAY3_PHONE_SCRIPT = Object.freeze({
  dayId: 'w1-d3',
  contacts: Object.freeze({
    cfd: Object.freeze({
      name: CFD_DISPATCH_PROFILE.name,
      avatar: CFD_DISPATCH_PROFILE.portrait,
      initials: 'C',
    }),
    // the CPD Dispatch / Sarge avatar and name from Day 2, in its own police thread
    cpd: Object.freeze({
      name: 'CPD', // police dispatch shows as CPD on the fire engine
      avatar: DISPATCH_PROFILE.portrait,
      initials: 'C',
    }),
    player: Object.freeze({
      name: 'You',
      initials: 'P',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'cfd',
      sender: 'cfd',
      // street names match the Ontario St grocery crash prop (just east of Wabash)
      message: '2 Alarm Fire at Wabash and Ontario',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Wabash & Ontario',
        address: 'Wabash Ave & Ontario St',
        mapRadius: 220, // m shown from the HUD map around the crash intersection
        highlight: 'zone',
      }),
    }),
    arrival: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      message: 'Suspect crashed fleeing from a diamond store robbery',
      ms: 10400,
    }),
    extinguished: Object.freeze({
      mode: 'full',
      thread: 'cfd',
      sender: 'player',
      outbound: true,
      message: 'Fire is out. Scene is clear for EMTs.',
      button: 'CONTINUE',
    }),
  }),
});
