// rob.js — Rob, the Story Mode character: a reusable prefab on the shared civilian rig (easter-eggs.js
// walkingPerson / person), in a black-and-white striped shirt and a black beanie.
//
// Four placeholder states, ready for later Story Mode days to reuse:
//   • idleWalk    — standing still (speed 0) or walking (speed > 0)
//   • knockedDown — lying flat on his back on the ground
//   • crouch      — crouched / sneaking, leaning forward
//   • sprint      — fast run, bigger stride and a forward lean
//
// createRob() returns { group, rig, state, setState(name), update(dt, speed) }. `group` stands at Rob's
// feet, facing +z (the game's figure convention). No physics, collisions or mission logic live here.
import { walkingPerson, torsoBand, limb, frustum } from '../../easter-eggs.js';
import { vehicleMaterial } from '../../materials.js';

export const ROB_STATES = Object.freeze(['idleWalk', 'knockedDown', 'crouch', 'sprint']);

/** Names a later day may use for the same placeholder states. */
const STATE_ALIASES = {
  idle: 'idleWalk', walk: 'idleWalk', walking: 'idleWalk',
  knocked: 'knockedDown', 'knocked-down': 'knockedDown', down: 'knockedDown',
  sneak: 'crouch', sneaking: 'crouch',
  run: 'sprint', running: 'sprint',
};

export const ROB_PORTRAIT = new URL('./rob-portrait.svg', import.meta.url).href;

export const ROB_PROFILE = Object.freeze({
  id: 'rob',
  name: 'Rob',
  portrait: ROB_PORTRAIT,
  outfit: Object.freeze({
    shirt: '#f4f2ec', // white tee under the stripes
    stripe: '#17171c', // black stripes
    beanie: '#17171c',
    legs: '#2c3a5a',
    shoes: '#191920',
    skin: '#e7b48f',
    hair: '#2a1d16',
  }),
  states: ROB_STATES,
});

const LOOK = {
  coat: ROB_PROFILE.outfit.shirt,
  legs: ROB_PROFILE.outfit.legs,
  shoes: ROB_PROFILE.outfit.shoes,
  skin: ROB_PROFILE.outfit.skin,
  hair: ROB_PROFILE.outfit.hair,
  arms: 'down',
};

/** A stripe band across one of the rig's limbs, a little proud of the sleeve (before the pivot shift). */
function limbBand(builder, a, b, t0, t1, sa, sb, color) {
  const lerp = (u) => [
    a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u,
  ];
  const size = (u) => [
    (sa[0] + (sb[0] - sa[0]) * u) * 1.14, (sa[1] + (sb[1] - sa[1]) * u) * 1.14,
  ];
  limb(builder, lerp(t0), lerp(t1), size(t0), size(t1), color);
}

/** Dress the generic civilian rig: horizontal black stripes on the white shirt (torso and sleeves) + a black beanie. */
function dressRob(pb) {
  const f = pb.fig, k = f.k, H = f.head, hs = H.w / 0.2, stripe = ROB_PROFILE.outfit.stripe;

  // --- striped shirt: black bands over the white torso ---
  const hem = f.T[0].y, top = f.T[2].y, pitch = 0.11 * k, half = 0.052 * k;
  for (let y = hem + pitch * 0.55; y < top - half * 0.6; y += pitch) {
    const c = Math.min(y, top - half * 0.6);
    torsoBand(pb, f, c, half, stripe, 0.014 * k);
  }

  // --- sleeves: bands over the upper arms (pose: 'down') and forearms, in rig-local frame ---
  const am = f.am;
  const upA = [0.15 * k * am, 0.16 * k * am], upB = [0.13 * k * am, 0.14 * k * am];
  const foA = [0.13 * k * am, 0.135 * k * am], foB = [0.11 * k * am, 0.115 * k * am];
  for (const s of [-1, 1]) {
    const arm = pb.rig?.arms?.[s];
    if (!arm) continue;
    // the arm builders are already pivot-shifted to the shoulder (walkingPerson), so bands go in arm-local coords
    const S = [0, 0, 0];
    const E = [0, -0.3 * k, -0.01 * k]; // ARM_POSES.down
    const W = [-s * 0.005 * k, -0.55 * k, 0.02 * k];
    for (const u of [0.18, 0.5, 0.82]) limbBand(arm, S, E, u - 0.09, u + 0.09, upA, upB, stripe);
    for (const u of [0.3, 0.72]) limbBand(arm, E, W, u - 0.09, u + 0.09, foA, foB, stripe);
  }

  // --- black beanie: a folded cuff round the brow and a rounded crown over it ---
  const black = ROB_PROFILE.outfit.beanie;
  const cuffY0 = H.brow - 0.015 * hs, cuffY1 = H.brow + 0.09 * hs;
  frustum(pb, cuffY0, cuffY1, { w: 0.23 * hs, d: 0.255 * hs, z: -0.002 * hs }, { w: 0.225 * hs, d: 0.25 * hs, z: -0.003 * hs }, black); // folded cuff
  frustum(pb, cuffY1, H.y1 + 0.11 * hs, { w: 0.215 * hs, d: 0.24 * hs, z: -0.004 * hs }, { w: 0.13 * hs, d: 0.145 * hs, z: -0.012 * hs }, black); // dome
}

/**
 * Build a new Rob on the shared civilian rig.
 * @param {{ material?: import('three').Material }} [opts]
 */
export function createRob({ material = vehicleMaterial() } = {}) {
  const rig = walkingPerson({ ...LOOK, decorate: dressRob }, material);
  const root = rig.group.children[0];
  const { legs, arms, fig } = rig;
  const hipY = legs[1]?.position.y ?? fig.hip;
  const step = rig.step;

  let state = 'idleWalk';
  let dist = 0;

  const reset = () => {
    root.rotation.set(0, 0, 0);
    root.position.set(0, 0, 0);
    for (const s of [-1, 1]) {
      legs[s]?.rotation.set(0, 0, 0);
      arms[s]?.rotation.set(0, 0, 0);
    }
  };

  const poseIdleWalk = (dt, speed) => {
    rig.stride(dist, 0.42, 0.34); // (resets limbs at dist 0)
    if (speed > 0.02) {
      dist += speed * dt;
      rig.stride(dist, 0.42, 0.34);
    }
  };

  const poseSprint = (dt, speed) => {
    dist += Math.max(speed, 5.8) * dt;
    rig.stride(dist, 0.82, 0.66);
    root.rotation.x = 0.24;
  };

  const poseCrouch = (dt, speed) => {
    if (speed > 0.02) dist += speed * dt;
    const sw = Math.sin((dist / step) * Math.PI) * 0.3;
    if (legs[-1]) legs[-1].rotation.x = sw;
    if (legs[1]) legs[1].rotation.x = -sw;
    if (arms[-1]) arms[-1].rotation.x = -0.95;
    if (arms[1]) arms[1].rotation.x = -0.95;
    root.position.y = -0.42 * fig.k - hipY * (1 - Math.cos(sw));
    root.rotation.x = 0.34;
  };

  const poseKnockedDown = () => {
    root.rotation.x = -Math.PI / 2;
    root.position.y = 0.21 * fig.k;
    if (arms[1]) arms[1].rotation.z = 0.5;
    if (arms[-1]) arms[-1].rotation.z = -0.5;
    if (legs[1]) legs[1].rotation.x = 0.12;
    if (legs[-1]) legs[-1].rotation.x = -0.08;
  };

  const rob = {
    profile: ROB_PROFILE,
    group: rig.group,
    rig,
    get state() { return state; },

    /** Switch placeholder state. Accepts ROB_STATES names and friendly aliases ('walk', 'sneak', 'down' …). */
    setState(next) {
      const name = STATE_ALIASES[next] ?? next;
      if (!ROB_STATES.includes(name)) throw new Error(`Unknown Rob state: ${next}`);
      if (name !== state) { state = name; dist = 0; }
      return rob;
    },

    /** Advance the placeholder pose. `speed` (m/s) drives idle/walk, sprint and crouch movement. */
    update(dt = 0, speed = 0) {
      reset();
      if (state === 'idleWalk') poseIdleWalk(dt, speed);
      else if (state === 'sprint') poseSprint(dt, speed);
      else if (state === 'crouch') poseCrouch(dt, speed);
      else poseKnockedDown();
      return rob;
    },

    dispose() {
      rig.group.traverse((o) => o.geometry?.dispose?.());
    },
  };

  rob.update(0, 0);
  return rob;
}
