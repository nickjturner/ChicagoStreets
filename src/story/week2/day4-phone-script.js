// day4-phone-script.js — editable cell phone script for Week 2, Day 4 (Taxi / Dwayne Nelson).
// Triggers: start (full screen, Taxi Dispatch thread with GPS preview of 520 S Michigan), pickup (top
// banner, Dwayne), midway (top banner, Dwayne near the stadium), dropoff (full screen, Dwayne).
import { DWAYNE_PROFILE } from '../characters/index.js';

export const WEEK2_DAY4_PHONE_SCRIPT = Object.freeze({
  dayId: 'w2-d4',
  contacts: Object.freeze({
    taxi: Object.freeze({
      name: 'Taxi Dispatch',
      initials: 'TD',
    }),
    dwayne: Object.freeze({
      name: DWAYNE_PROFILE.name,
      avatar: DWAYNE_PROFILE.portrait,
      initials: 'D',
    }),
    player: Object.freeze({
      name: 'You',
      initials: 'P',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'taxi',
      sender: 'taxi',
      message: "VIP pickup at 520 S Michigan: Rookie Dwayne Nelson needs a fast ride to the stadium players' entrance.",
      button: 'ACCEPT',
      card: Object.freeze({
        title: "520 S Michigan → Players' Entrance",
        address: "520 S Michigan Ave → Stadium Players' / VIP Entrance",
        mapRadius: 450,
      }),
    }),
    reroute: Object.freeze({
      mode: 'full',
      thread: 'dwayne',
      sender: 'player',
      outbound: true,
      button: 'CONFIRM',
      revealMs: 1500, // existing gap between messages, with the typing dots
      messages: Object.freeze([
        { sender: 'player', outbound: true, message: 'Outside the hotel, ready for pickup.' },
        { sender: 'dwayne', message: "I can't get out of the main entrance" },
        { sender: 'dwayne', message: 'Meet me in the alley round the back of the hotel' },
      ]),
    }),
    pickup: Object.freeze({
      mode: 'banner',
      thread: 'dwayne',
      sender: 'dwayne',
      ms: 11000,
      message: "Appreciate the pickup. Those reporters held me up. Get me to the players' entrance fast!",
    }),
    midway: Object.freeze({
      mode: 'banner',
      thread: 'dwayne',
      sender: 'dwayne',
      ms: 11000,
      message: "Nice driving! Keep pushing, I can't miss team warmups.",
    }),
    dropoff: Object.freeze({
      mode: 'full',
      thread: 'dwayne',
      sender: 'dwayne',
      message: 'Made it right on time. Appreciate the ride!',
      button: 'CONTINUE',
    }),
  }),
});
