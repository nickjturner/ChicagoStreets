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
import { walkingPerson } from '../../easter-eggs.js';
import { strideAt } from '../../crowd.js';
import { vehicleMaterial } from '../../materials.js';

export const ROB_STATES = Object.freeze(['idleWalk', 'knockedDown', 'crouch', 'sprint']);

/** Names a later day may use for the same placeholder states. */
const STATE_ALIASES = {
  idle: 'idleWalk', walk: 'idleWalk', walking: 'idleWalk',
  knocked: 'knockedDown', 'knocked-down': 'knockedDown', down: 'knockedDown',
  sneak: 'crouch', sneaking: 'crouch',
  run: 'sprint', running: 'sprint',
};

export const ROB_PORTRAIT = new URL('./rob-portrait.png', import.meta.url).href;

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
  neck: 'round', // (his top's: round, not a V)
  // always the same Rob: a man, cropped hair under a black beanie, a long-sleeved striped top
  sex: 'm', hairStyle: 'crop', style: 'tee', sleeve: 'long', beanie: ROB_PROFILE.outfit.beanie,
  stripes: { color: ROB_PROFILE.outfit.stripe }, // (black stripes woven into the white top, the sleeves too)
};

/**
 * Build a new Rob on the shared civilian rig.
 * @param {{ material?: import('three').Material }} [opts]
 */
export function createRob({ material = vehicleMaterial() } = {}) {
  const rig = walkingPerson({ ...LOOK }, material);
  const root = rig.group.children[0];
  const { legs, knees, arms, fig } = rig;
  const hipY = legs[1].position.y;
  const step = rig.step;

  let state = 'idleWalk';
  let dist = 0, amp = 0;


  const poseIdleWalk = (dt, speed) => {
    const go = speed > 0.02;
    if (go) dist += speed * dt;
    amp += ((go ? 1 : 0) - amp) * Math.min(1, dt * 8); // (stopping, the feet come together)
    rig.stride(dist, 0.42 * amp, 0.34 * amp, strideAt(Math.max(speed, 0.9)));
  };

  const poseSprint = (dt, speed) => {
    dist += Math.max(speed, 5.8) * dt;
    rig.stride(dist, 0.82, 0.66, 2.2);
    root.rotation.x = 0.24;
  };

  const poseCrouch = (dt, speed) => {
    if (speed > 0.02) dist += speed * dt;
    const sw = Math.sin((dist / step) * Math.PI) * 0.3;
    let low = 0;
    for (const s of [-1, 1]) { // down on bent knees, the thighs forward, creeping
      const hip = -1.25 - s * sw, knee = 1.3 + s * sw * 0.4;
      legs[s].rotation.x = hip;
      knees[s].rotation.x = knee;
      low = Math.max(low, rig.reach(s, 0.34)); // (the body leans 0.34)
    }
    if (arms[-1]) arms[-1].rotation.x = -0.95;
    if (arms[1]) arms[1].rotation.x = -0.95;
    root.position.y = low - hipY * Math.cos(0.34); // (the lower foot on the ground)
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
      if (name !== state) { state = name; dist = amp = 0; }
      return rob;
    },

    /** Advance the placeholder pose. `speed` (m/s) drives idle/walk, sprint and crouch movement. */
    update(dt = 0, speed = 0) {
      rig.rest();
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
