// day5-phone-script.js — editable cell phone script for Week 2, Day 5 (Ambulance / Dwayne Nelson).
// Triggers: start (full screen, EMS Dispatch thread with players' entrance → hospital ER GPS preview),
// pickup (top banner, EMS Dispatch once the stretcher is loaded), dropoff (full screen, EMS Dispatch
// after the hospital handover).
import { EMS_DISPATCH_PROFILE } from '../characters/index.js';

export const WEEK2_DAY5_PHONE_SCRIPT = Object.freeze({
  dayId: 'w2-d5',
  contacts: Object.freeze({
    ems: Object.freeze({
      name: EMS_DISPATCH_PROFILE.name,
      avatar: EMS_DISPATCH_PROFILE.portrait,
      initials: 'E',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'ems',
      sender: 'ems',
      message: "Respond to the stadium players' entrance—player Dwayne Nelson took a hard hit on the field and needs hospital transport.",
      button: 'ACCEPT',
      card: Object.freeze({
        title: "Stadium Players' Entrance → Hospital ER",
        address: "Stadium Players' Entrance → Hospital ER",
        mapRadius: 1200,
      }),
    }),
    pickup: Object.freeze({
      mode: 'banner',
      thread: 'ems',
      sender: 'ems',
      ms: 11000,
      message: 'Patient Dwayne Nelson is loaded on the stretcher. Transport to the hospital ER.',
    }),
    dropoff: Object.freeze({
      mode: 'full',
      thread: 'ems',
      sender: 'ems',
      message: 'Patient handed over to the ER team. Good work.',
      button: 'CONTINUE',
    }),
  }),
});
