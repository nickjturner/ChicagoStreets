// day2-phone-script.js — editable cell phone script for Week 2, Day 2 (Fire Engine).
// Triggers: start (full screen, CFD Dispatch thread with GPS map of the tailgate lot fire zone),
// arrival (top banner, separate CPD / Officer Lawson thread), extinguished (full screen, player
// firefighter reply in the CFD Dispatch thread).
import { CFD_DISPATCH_PROFILE, LAWSON_PROFILE } from '../characters/index.js';

export const WEEK2_DAY2_PHONE_SCRIPT = Object.freeze({
  dayId: 'w2-d2',
  contacts: Object.freeze({
    cfd: Object.freeze({
      name: CFD_DISPATCH_PROFILE.name,
      avatar: CFD_DISPATCH_PROFILE.portrait,
      initials: 'C',
    }),
    // separate CPD / Officer Lawson thread at the tailgate scene
    cpd: Object.freeze({
      name: 'CPD / Officer Lawson',
      avatar: LAWSON_PROFILE.portrait,
      initials: 'L',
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
      message: 'Respond to a vehicle and grill fire in the stadium tailgate parking lot.',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Stadium Tailgate Parking Lot',
        address: 'South Stadium Lot — Stadium Tailgate',
        mapRadius: 220,
        highlight: 'zone',
      }),
    }),
    arrival: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      ms: 11000,
      message: 'CPD on scene: Witnesses say a rival fan started the fire and fled the lot.',
    }),
    fled: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      ms: 11000,
      message: 'The rival fan that started the fires has just fled the parking lot. Call for CPD backup',
    }),
    extinguished: Object.freeze({
      mode: 'full',
      thread: 'cfd',
      sender: 'player',
      outbound: true,
      message: 'Fire is out and the tailgate lot is safe. Sending the suspect description to CPD.',
      button: 'CONTINUE',
    }),
  }),
});
