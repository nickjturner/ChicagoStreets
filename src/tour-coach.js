// tour-coach.js — shared geometry for the enclosed tour coach from the Dave Matthews Band-style
// Orleans Street bridge easter egg (deep green body, cream roof, gold coach stripe, dark window band).
// The easter egg and the Week 2 Day 1 story coach both build it here so there is one coach model.
import { HQ_ON } from './car-hq.js';
import { coach } from './car-heavy.js';

let cached = null;

export const TOUR_COACH = Object.freeze({ length: 12, width: 2.55, wheelZ: 3.7, wheelZRear: -3.3, wheelX: 1.06, wheelR: 0.55 });

/**
 * Add the tour coach body to a PartBuilder. `doorSide` is +1 (easter egg's original right-hand door)
 * or -1 (Day 1 kerb-side door for the west-side hotel pickup). `wheels: false` lets car.js fit its own
 * steerable wheels and heavy-bus running gear.
 */
export function addTourCoach(pb, LAMP, { doorSide = 1, wheels = true } = {}) {
  if (HQ_ON) { coach(pb, LAMP, { doorSide, wheels }); cached = TOUR_COACH; return; } // (car-heavy.js: in the cars' graphic language)
  const W = TOUR_COACH.width, L = TOUR_COACH.length;
  const body = '#2f5a4c', skirt = '#1f3d34', glass = '#1b262d', dark = '#22262a', trim = '#b9bcc2';
  const cream = '#f0ebdb', gold = '#c9a35a';
  const ds = doorSide < 0 ? -1 : 1;
  pb.box(0, 0.5, 0, W - 0.16, 0.5, L - 0.5, dark); // chassis
  pb.box(0, 1.0, 0, W, 0.7, L, skirt); // the deep green skirt
  pb.box(0, 2.2, 0, W, 1.7, L, body); // the body sides
  pb.taper(3.03, 3.5, { x: W / 2, z0: -L / 2, z1: L / 2 }, { x: W / 2 - 0.36, z0: -L / 2 + 0.45, z1: L / 2 - 0.45 }, cream); // cream roof, rounded
  pb.box(0, 3.5, 0, W - 0.7, 0.16, 5.0, cream); // roof cap
  pb.box(0, 3.6, -2.1, 1.3, 0.2, 2.4, trim); // roof air unit
  pb.box(0, 2.5, -0.35, W + 0.05, 1.0, L - 2.4, glass); // the tall window band, both sides
  pb.box(0, 2.54, L / 2 + 0.02, W - 0.42, 1.08, 0.06, glass); // windscreen
  pb.box(0, 2.5, -L / 2 - 0.02, W - 0.55, 0.84, 0.06, glass); // rear window
  pb.box(0, 1.63, 0, W + 0.04, 0.08, L - 0.16, cream); // cream beltline
  pb.box(0, 1.55, 0, W + 0.05, 0.05, L - 0.16, gold); // gold coach stripe
  pb.box(ds * (W / 2 + 0.03), 1.6, L / 2 - 2.4, 0.04, 1.9, 1.0, glass); // entry door (chosen side)
  pb.box(ds * (W / 2 + 0.03), 1.95, L / 2 - 2.4, 0.05, 0.1, 1.02, trim);
  for (const s of [-1, 1]) {
    pb.box(s * (W / 2 + 0.02), 1.02, 1.4, 0.04, 0.48, 3.4, '#5d7f74'); // luggage bay on the green skirt
    pb.box(s * 0.92, 0.92, L / 2 + 0.03, 0.44, 0.22, 0.05, '#fffbe6', LAMP.head); // headlights
    pb.box(s * 0.86, 0.9, -L / 2 - 0.03, 0.4, 0.22, 0.05, '#ff3046', LAMP.tail);
    pb.box(s * (W / 2 + 0.14), 2.9, L / 2 - 0.5, 0.06, 0.18, 0.5, dark); // mirror arms
  }
  if (wheels) for (const sz of [3.7, -3.3]) for (const sx of [-1, 1]) pb.wheel(sx * (W / 2 - 0.06), 0.55, sz, 0.55, 0.3, '#1f2026');
  cached = TOUR_COACH;
}

/** Used by tests/checks to confirm the shared coach constants were loaded. */
export function tourCoachSpec() {
  return cached ?? TOUR_COACH;
}
