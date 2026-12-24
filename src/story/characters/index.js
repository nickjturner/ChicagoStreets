// Story Mode character catalog: every reusable character prefab lives in this folder and is listed here.
// Add a new character in its own module, then register it in CHARACTERS.
import { createRob, ROB_PORTRAIT, ROB_PROFILE, ROB_STATES } from './rob.js';
import { DISPATCH_PROFILE } from './dispatch.js';
import { CFD_DISPATCH_PROFILE } from './cfd-dispatch.js';
import { EMS_DISPATCH_PROFILE } from './ems-dispatch.js';
import { JEWEL_PORTRAIT, JEWEL_PROFILE } from './jewel.js';
import { createLawson, LAWSON_PORTRAIT, LAWSON_PROFILE } from './lawson.js';
import { createDwayne, DWAYNE_PORTRAIT, DWAYNE_PROFILE, DWAYNE_STATES, DWAYNE_VARIANTS } from './dwayne.js';
import { TRANSIT_DISPATCH_PORTRAIT, TRANSIT_DISPATCH_PROFILE } from './transit-dispatch.js';

export {
  createRob, ROB_PORTRAIT, ROB_PROFILE, ROB_STATES, DISPATCH_PROFILE, CFD_DISPATCH_PROFILE, EMS_DISPATCH_PROFILE,
  JEWEL_PORTRAIT, JEWEL_PROFILE, createLawson, LAWSON_PORTRAIT, LAWSON_PROFILE,
  createDwayne, DWAYNE_PORTRAIT, DWAYNE_PROFILE, DWAYNE_STATES, DWAYNE_VARIANTS,
  TRANSIT_DISPATCH_PORTRAIT, TRANSIT_DISPATCH_PROFILE,
};

export const CHARACTERS = Object.freeze({
  rob: Object.freeze({
    id: 'rob',
    name: ROB_PROFILE.name,
    profile: ROB_PROFILE,
    states: ROB_STATES,
    create: createRob,
  }),
  lawson: Object.freeze({
    id: 'lawson',
    name: LAWSON_PROFILE.name,
    profile: LAWSON_PROFILE,
    create: createLawson,
  }),
  dwayne: Object.freeze({
    id: 'dwayne',
    name: DWAYNE_PROFILE.name,
    profile: DWAYNE_PROFILE,
    states: DWAYNE_STATES,
    variants: DWAYNE_VARIANTS,
    create: createDwayne,
  }),
});

/** Build a character by id ('rob', 'lawson', 'dwayne'). */
export function createCharacter(id, opts) {
  const entry = CHARACTERS[id];
  if (!entry) throw new Error(`Unknown Story Mode character: ${id}`);
  return entry.create(opts);
}
