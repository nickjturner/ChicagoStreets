// day5-phone-script.js — editable cell phone script for Week 1, Day 5 (Tuner Car as Rob).
//
// Change messages, sender names, banner timing, GPS card text and button labels here. The mission
// supplies the trigger keys: start (full screen, Jewel SMS thread), pursuit (banner in the Jewel SMS
// thread when a patrol car starts chasing) and escape (full screen, Jewel SMS thread, shown as soon as
// the player stops in the station target; Rob gets out after the phone is closed). The Busted ending is a
// standard HUD card, not a phone message. `card` shows a
// GPS map crop with a highlighted target zone.
import { JEWEL_PROFILE } from './characters/index.js';

export const DAY5_PHONE_SCRIPT = Object.freeze({
  dayId: 'w1-d5',
  contacts: Object.freeze({
    jewel: Object.freeze({
      name: JEWEL_PROFILE.name,
      avatar: JEWEL_PROFILE.portrait,
      initials: 'J',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'jewel',
      sender: 'jewel',
      message: "I've left a getaway car outside the hospital, get to the Blue Line to escape",
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Blue Line "L" Station',
        address: 'Dearborn St & Washington St',
        mapRadius: 220, // m shown from the HUD map around the station entrance
        highlight: 'zone',
      }),
    }),
    pursuit: Object.freeze({
      mode: 'banner',
      thread: 'jewel',
      sender: 'jewel',
      message: 'Cops are all over the city, be careful',
      ms: 10400,
    }),
    blocked: Object.freeze({
      mode: 'banner',
      thread: 'jewel',
      sender: 'jewel',
      message: 'Shake off the police before you ditch the car',
      ms: 4200,
    }),
    escape: Object.freeze({
      mode: 'full',
      thread: 'jewel',
      sender: 'jewel',
      message: "Get to the platform, I'll meet you on the third car",
      button: 'CONTINUE',
    }),
  }),
});
