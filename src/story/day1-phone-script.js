// day1-phone-script.js — editable cell phone script for Week 1, Day 1 (Taxi).
//
// Change messages, sender names, banner timing, card text and button labels here. The mission only
// supplies the trigger keys: start (full screen), pickup (banner), midway (banner, clean or reckless)
// and dropoff (full screen). `sender` points at a contact below; `card` shows a photo/GPS target.
import { ROB_PROFILE } from './characters/index.js';

export const DAY1_PHONE_SCRIPT = Object.freeze({
  dayId: 'w1-d1',
  contacts: Object.freeze({
    dispatch: Object.freeze({
      name: 'Cab Dispatch',
      initials: 'CD',
    }),
    rob: Object.freeze({
      name: ROB_PROFILE.name,
      avatar: ROB_PROFILE.portrait,
      initials: 'R',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'dispatch',
      sender: 'dispatch',
      message: 'Pick up requested at Near North Motel',
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'Pickup Near North Motel',
        address: 'W Ohio St - Near North',
        mapRadius: 230, // m shown from the map around the pickup
      }),
    }),
    pickup: Object.freeze({
      mode: 'full',
      thread: 'rob',
      sender: 'rob',
      message: 'Take me to Jewelers Row, I have some diamonds to pick up',
      button: 'CONFIRM',
    }),
    midway: Object.freeze({
      mode: 'banner',
      thread: 'rob',
      sender: 'rob',
      ms: 10400,
      variants: Object.freeze({
        clean: 'Great driving, nobody will suspect anything',
        reckless: "Drive more carefully, I don't want the police to pull us over",
      }),
    }),
    dropoff: Object.freeze({
      mode: 'full',
      thread: 'rob',
      sender: 'rob',
      message: 'Thanks for getting me here, if you stick around I might have a diamond for you',
      button: 'CONTINUE',
    }),
  }),
});
