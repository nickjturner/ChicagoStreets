// lawson.js — Officer Lawson, the CPD officer in Story Mode: a reusable prefab on the shared civilian
// rig (easter-eggs.js walkingPerson / person), in a CPD navy uniform with a peaked cap.
// He stands at the crash site on the EMT day and sends the phone messages on the Day 2 police mission.
//
// createLawson() returns { group, rig, dispose }. `group` stands at Lawson's feet, facing +z (the game's
// figure convention). No physics, collisions or mission logic live here.
import { walkingPerson } from '../../easter-eggs.js';
import { vehicleMaterial } from '../../materials.js';

export const LAWSON_PORTRAIT = new URL('./lawson-portrait.png', import.meta.url).href;

export const LAWSON_PROFILE = Object.freeze({
  id: 'lawson',
  name: 'Officer Lawson',
  portrait: LAWSON_PORTRAIT,
  outfit: Object.freeze({
    coat: '#1d2738', // CPD navy
    legs: '#1d2738',
    shirt: '#2a3550',
    cap: '#1a1f2c',
    capBand: '#f2f2ee', // checkered cap band
    skin: '#573322', // dark skin
    shoes: '#141418',
  }),
});

const LOOK = {
  coat: LAWSON_PROFILE.outfit.coat,
  legs: LAWSON_PROFILE.outfit.legs,
  shirt: LAWSON_PROFILE.outfit.shirt,
  cap: LAWSON_PROFILE.outfit.cap,
  capBand: LAWSON_PROFILE.outfit.capBand,
  skin: LAWSON_PROFILE.outfit.skin,
  shoes: LAWSON_PROFILE.outfit.shoes,
  arms: 'down',
  sex: 'm', hairStyle: 'crop', capStyle: 'police', // (always the same officer, in a peaked police cap)
};

/**
 * Build a new Officer Lawson on the shared civilian rig.
 * @param {{ material?: import('three').Material }} [opts]
 */
export function createLawson({ material = vehicleMaterial() } = {}) {
  const rig = walkingPerson({ ...LOOK }, material);
  return {
    profile: LAWSON_PROFILE,
    group: rig.group,
    rig,
    dispose() {
      rig.group.traverse((o) => o.geometry?.dispose?.());
    },
  };
}
