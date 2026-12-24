// day3-phone-script.js — editable cell phone script for Week 2, Day 3 (Police Squad Car / Officer Lawson).
// You are Officer Lawson, so every message comes from CPD Dispatch:
// start (full screen, stadium perimeter pursuit map), sight (top banner), hit (top banner; civilian
// collateral escalation only, staying on the fifth line for later hits), endCaught (Branch A) and
// endEscaped (Branch B, both full screen).
import { DISPATCH_PROFILE } from '../characters/index.js';

export const WEEK2_DAY3_PHONE_SCRIPT = Object.freeze({
  dayId: 'w2-d3',
  contacts: Object.freeze({
    cpd: Object.freeze({
      name: 'CPD Dispatch',
      avatar: DISPATCH_PROFILE.portrait,
      initials: 'C',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'cpd',
      sender: 'cpd',
      message: 'Suspect from the stadium tailgate fire is trying to flee the city in a muscle car. Take him down before he escapes!',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Stadium Perimeter Pursuit',
        address: 'Harrison & State → Stadium Perimeter → Highway Escape Route',
        mapRadius: 320,
        highlight: 'zone',
      }),
    }),
    sight: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      ms: 11000,
      message: 'Visual on the suspect vehicle—moving in for a takedown!',
    }),
    hit: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      ms: 10500,
      messages: Object.freeze([
        'Watch the civilian traffic, Lawson!',
        "I already warned you, keep your focus on the suspect's car!",
        'Watch the collateral damage! Stop wrecking civilian vehicles!',
        "You're putting bystanders at risk! Clean up your driving!",
        "That's it, you're explaining all this civilian damage to the Lieutenant!",
      ]),
    }),
    endCaught: Object.freeze({
      mode: 'full',
      thread: 'cpd',
      sender: 'cpd',
      message: 'Takedown complete—suspect is in custody and headed to central lockup.',
      button: 'CONTINUE',
    }),
    endEscaped: Object.freeze({
      mode: 'full',
      thread: 'cpd',
      sender: 'cpd',
      message: 'Suspect got away. Returning to patrol.',
      button: 'CONTINUE',
    }),
  }),
});
