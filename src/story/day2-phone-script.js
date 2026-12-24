// day2-phone-script.js — editable cell phone script for Week 1, Day 2 (Police Squad Car).
//
// Change messages, sender names, banner timing, GPS card text and button labels here. The mission
// supplies the trigger keys: start (full screen), sight (banner when the suspect is first in view),
// hit (banner when the squad car hits the suspect: cycles through the `messages` below, one per hit,
// staying on the last line for later hits) and crash (full screen, two player bubbles).
// `sender` points at a contact below; `card` shows a GPS map crop with a highlighted target zone.
import { DISPATCH_PROFILE, LAWSON_PROFILE } from './characters/index.js';

export const DAY2_PHONE_SCRIPT = Object.freeze({
  dayId: 'w1-d2',
  contacts: Object.freeze({
    dispatch: Object.freeze({
      name: DISPATCH_PROFILE.name,
      avatar: DISPATCH_PROFILE.portrait,
      initials: 'D',
    }),
    lawson: Object.freeze({
      name: LAWSON_PROFILE.name,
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
      sender: 'dispatch',
      message: 'Diamond theft in progress at Wabash and Madison',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Wabash & Madison',
        address: 'Wabash Ave & Madison St',
        mapRadius: 220, // m shown from the HUD map around the target
        highlight: 'zone',
      }),
    }),
    sight: Object.freeze({
      mode: 'banner',
      sender: 'dispatch',
      message: "Follow the suspects car, stay back we don't want to cause another crash",
      ms: 10400,
    }),
    hit: Object.freeze({
      mode: 'banner',
      sender: 'dispatch',
      // Escalating collision warnings: hit 1 → hit 5, then hit 5 again for later hits.
      messages: Object.freeze([
        'Watch your distance, keep back from the suspect.',
        'I already warned you, stay back from the suspect.',
        "Back off! You're gonna cause a pileup.",
        "You're putting civilians at risk! Watch the collateral damage and back off!",
        "That's it, you're explaining the dents to the Lieutenant after this!",
      ]),
      ms: 10400,
    }),
    crash: Object.freeze({
      mode: 'full',
      sender: 'lawson',
      outbound: true, // Lawson's phone: his report goes out on the right; header stays Dispatch
      messages: Object.freeze([
        'Sorry Boss, suspect just crashed into a grocery store on Ontario.',
        'Need CFD and EMT at my location ASAP.',
      ]),
      button: 'CONTINUE',
      revealMs: 1500, // second bubble waits 1.5 s after the first
    }),
  }),
});
