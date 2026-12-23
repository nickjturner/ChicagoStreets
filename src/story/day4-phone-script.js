// day4-phone-script.js — editable cell phone script for Week 1, Day 4 (Ambulance / EMT).
//
// Change messages, sender names, banner timing, GPS card text and button labels here. The mission
// supplies the trigger keys: start (full screen, EMS Dispatch thread), pickup (two top banners, separate
// CPD / police thread at the EMT loading sequence) and dropoff (full screen, CPD thread after the
// hospital handover; its lowMessage appears before the final message only if stability fell to 10% or less). `thread` keeps the EMS and police conversations separate. `card` shows a GPS map
// crop with a highlighted target zone.
import { DISPATCH_PROFILE, EMS_DISPATCH_PROFILE } from './characters/index.js';

export const DAY4_PHONE_SCRIPT = Object.freeze({
  dayId: 'w1-d4',
  contacts: Object.freeze({
    ems: Object.freeze({
      name: EMS_DISPATCH_PROFILE.name,
      avatar: EMS_DISPATCH_PROFILE.portrait,
      initials: 'E',
    }),
    // the CPD Dispatch avatar from Days 2 and 3, in its own police thread
    cpd: Object.freeze({
      name: 'CPD', // police dispatch shows as CPD on the EMT run
      avatar: DISPATCH_PROFILE.portrait,
      initials: 'C',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'ems',
      sender: 'ems',
      message: 'Respond to vehicle crash at Clark and Ontario',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Clark & Ontario',
        address: 'Clark St & Ontario St',
        mapRadius: 220, // m shown from the HUD map around the crash intersection
        highlight: 'zone',
      }),
    }),
    pickup: Object.freeze({
      mode: 'banner',
      thread: 'cpd',
      sender: 'cpd',
      ms: 10400, // each message shows in turn in the compact top banner
      messages: Object.freeze([
        'Patient is a suspect in the diamond theft on Wabash.',
        'They will remain in custody while in the hospital.',
      ]),
    }),
    dropoff: Object.freeze({
      mode: 'full',
      thread: 'cpd',
      sender: 'cpd',
      // Shows only when the patient's stability bar fell to the last 10% during the run.
      lowMessage: 'What was that driving? The suspect barely made it!',
      message: 'Thanks for the assist, when the patient is stable we will take them to central lockup.',
      button: 'CONTINUE',
      revealMs: 1500, // second bubble waits 1.5 s after the first
    }),
  }),
});
