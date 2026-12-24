// dwayne.js — Dwayne Nelson, rookie football star of Week 2 ("The Rookie"): a reusable prefab on the
// shared civilian rig (easter-eggs.js walkingPerson / person), with two outfits:
//   • casual — athletic charcoal hoodie with orange trim, dark joggers and white sneakers
//              (Day 4 Taxi pickup and the default Cell Phone profile avatar)
//   • jersey — navy blue football jersey with orange trim and shoulder numbers, white football
//              pants (Day 5 Ambulance pickup)
//
// createDwayne({ variant }) returns { profile, variant, group, rig, state, setState(name), update(dt, speed) }.
// `group` stands at Dwayne's feet, facing +z (the game's figure convention). No mission logic lives here.
import { walkingPerson, torsoBand, limb, frustum, onTorso } from '../../easter-eggs.js';
import { vehicleMaterial } from '../../materials.js';

export const DWAYNE_STATES = Object.freeze(['idleWalk', 'knockedDown']);
export const DWAYNE_VARIANTS = Object.freeze(['casual', 'jersey']);

export const DWAYNE_PORTRAIT = new URL('./dwayne-portrait.svg', import.meta.url).href;

export const DWAYNE_PROFILE = Object.freeze({
  id: 'dwayne',
  name: 'Dwayne Nelson',
  role: 'rookie football player',
  portrait: DWAYNE_PORTRAIT,
  variants: Object.freeze({
    casual: Object.freeze({
      label: 'Casual streetwear',
      hoodie: '#262b36',
      trim: '#f27a24',
      pants: '#1e232d',
      shoes: '#f4f2ec',
      drawstring: '#efe9dc',
      skin: '#5b3725',
      hair: '#141210',
    }),
    jersey: Object.freeze({
      label: 'Game-day jersey',
      jersey: '#14264a',
      trim: '#f27a24',
      number: '#f7f4ea',
      pants: '#ede9dc',
      shoes: '#16171d',
      skin: '#5b3725',
      hair: '#141210',
    }),
  }),
  states: DWAYNE_STATES,
});

const STATE_ALIASES = {
  idle: 'idleWalk', walk: 'idleWalk', walking: 'idleWalk',
  knocked: 'knockedDown', 'knocked-down': 'knockedDown', down: 'knockedDown', injured: 'knockedDown',
};

const SKIN = DWAYNE_PROFILE.variants.casual.skin;
const HAIR = DWAYNE_PROFILE.variants.casual.hair;

/** A coloured band around one of the rig's limbs (before the pivot shift). */
function limbBand(builder, a, b, t0, t1, sa, sb, color) {
  const lerp = (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  const size = (u) => [
    (sa[0] + (sb[0] - sa[0]) * u) * 1.14,
    (sa[1] + (sb[1] - sa[1]) * u) * 1.14,
  ];
  limb(builder, lerp(t0), lerp(t1), size(t0), size(t1), color);
}

/** Shared arm bands for both outfits. */
function dressArms(pb, k, am, bands) {
  for (const s of [-1, 1]) {
    const arm = pb.rig?.arms?.[s];
    if (!arm) continue;
    const S = [0, 0, 0];
    const E = [0, -0.3 * k, -0.01 * k]; // ARM_POSES.down
    const W = [-s * 0.005 * k, -0.55 * k, 0.02 * k];
    for (const [a, b, t0, t1, sa, sb, color] of bands(S, E, W)) limbBand(arm, a, b, t0, t1, sa, sb, color);
  }
}

/** Athletic charcoal hoodie with orange chest/sleeve stripes, pocket and drawstrings. */
function dressCasual(pb) {
  const f = pb.fig, k = f.k, o = DWAYNE_PROFILE.variants.casual;
  const sh = f.sh, yc = sh - 0.22 * k, hip = f.hip;

  torsoBand(pb, f, yc - 0.08 * k, 0.07 * k, o.trim, 0.014 * k); // orange athletic chest stripe
  torsoBand(pb, f, yc - 0.16 * k, 0.018 * k, '#141a24', 0.016 * k); // seam under the stripe
  // kangaroo pocket on the front of the hoodie
  onTorso(pb, f, hip + 0.12 * k, hip + 0.42 * k, 0, 0.27 * k, '#1c2029', { lift: 0.012 * k });
  onTorso(pb, f, hip + 0.42 * k, hip + 0.455 * k, 0, 0.3 * k, '#11151c', { lift: 0.014 * k }); // pocket lip
  // hoodie drawstrings hanging from the collar
  for (const sx of [-1, 1]) {
    frustum(pb,
      yc - 0.02 * k, yc + 0.24 * k,
      { x: sx * 0.06 * k, w: 0.016 * k, d: 0.016 * k, z: f.T[1].d / 2 + 0.012 * k },
      { x: sx * 0.055 * k, w: 0.016 * k, d: 0.016 * k, z: f.T[1].d / 2 + 0.014 * k },
      o.drawstring);
  }
  dressArms(pb, k, f.am, (S, E, W) => [
    // upper-arm stripe and cuff in orange
    [S, E, 0.68, 0.92, [0.15 * k * f.am, 0.16 * k * f.am], [0.13 * k * f.am, 0.14 * k * f.am], o.trim],
    [E, W, 0.76, 0.96, [0.13 * k * f.am, 0.14 * k * f.am], [0.11 * k * f.am, 0.115 * k * f.am], o.trim],
  ]);
  // small orange hoodie tab at the back of the collar
  onTorso(pb, f, sh - 0.06 * k, sh + 0.02 * k, 0, 0.12 * k, o.trim, { back: true, lift: 0.014 * k });
}

/** Navy football jersey with orange trim and white shoulder numbers. */
function dressJersey(pb) {
  const f = pb.fig, k = f.k, o = DWAYNE_PROFILE.variants.jersey;
  const sh = f.sh, yc = sh - 0.22 * k, hip = f.hip;

  // orange trim: collar edge, hem and side seam
  torsoBand(pb, f, hip + 0.02 * k, 0.06 * k, o.trim, 0.014 * k);
  torsoBand(pb, f, sh - 0.015 * k, 0.055 * k, o.trim, 0.016 * k);
  for (const sx of [-1, 1]) {
    onTorso(pb, f, hip + 0.09 * k, yc - 0.02 * k, sx * 0.196 * k, 0.04 * k, o.trim, { lift: 0.012 * k });
    onTorso(pb, f, hip + 0.09 * k, yc - 0.02 * k, sx * 0.196 * k, 0.04 * k, o.trim, { back: true, lift: 0.012 * k });
  }

  // shoulder numbers: a chunky "1" on each shoulder, front and back
  for (const sx of [-1, 1]) {
    const nx = sx * 0.145 * k, x0 = sh - 0.22 * k, x1 = sh - 0.075 * k;
    const W = 0.062 * k, H = 0.04 * k;
    for (const back of [false, true]) {
      onTorso(pb, f, x0, x1, nx, W, o.number, { back, lift: 0.018 * k }); // vertical stroke
      onTorso(pb, f, x0 + 0.018 * k, x0 + 0.035 * k, nx - 0.032 * k, W * 0.62, o.number, { back, lift: 0.019 * k }); // top flag
      onTorso(pb, f, x0 - 0.012 * k, x0 + 0.006 * k, nx, W * 1.15, o.number, { back, lift: 0.019 * k }); // serif foot
      void H;
    }
  }
  // orange sleeve stripes and cuffs
  dressArms(pb, k, f.am, (S, E, W) => [
    [S, E, 0.78, 0.94, [0.15 * k * f.am, 0.16 * k * f.am], [0.13 * k * f.am, 0.14 * k * f.am], o.trim],
    [E, W, 0.82, 0.98, [0.13 * k * f.am, 0.14 * k * f.am], [0.11 * k * f.am, 0.115 * k * f.am], o.trim],
  ]);
}

/**
 * Build a new Dwayne Nelson on the shared civilian rig.
 * @param {{ variant?: 'casual' | 'jersey', material?: import('three').Material }} [opts]
 */
export function createDwayne({ variant = 'casual', material = vehicleMaterial() } = {}) {
  const kind = DWAYNE_VARIANTS.includes(variant) ? variant : 'casual';
  const o = DWAYNE_PROFILE.variants[kind];
  const isJersey = kind === 'jersey';
  const rig = walkingPerson({
    coat: isJersey ? o.jersey : o.hoodie,
    legs: o.pants,
    shoes: o.shoes,
    skin: SKIN,
    hair: HAIR,
    hood: !isJersey,
    arms: 'down',
    decorate: isJersey ? dressJersey : dressCasual,
  }, material);
  const root = rig.group.children[0];
  const { legs, arms, fig } = rig;
  const hipY = legs[1]?.position.y ?? fig.hip;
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
    rig.stride(dist, 0.42, 0.34);
    if (speed > 0.02) {
      dist += speed * dt;
      rig.stride(dist, 0.42, 0.34);
    }
  };

  const poseKnockedDown = () => {
    root.rotation.x = -Math.PI / 2;
    root.position.y = 0.21 * fig.k;
    if (arms[1]) arms[1].rotation.z = 0.5;
    if (arms[-1]) arms[-1].rotation.z = -0.5;
    if (legs[1]) legs[1].rotation.x = 0.12;
    if (legs[-1]) legs[-1].rotation.x = -0.08;
  };

  const dwayne = {
    profile: DWAYNE_PROFILE,
    variant: kind,
    group: rig.group,
    rig,
    get state() { return state; },

    setState(next) {
      const name = STATE_ALIASES[next] ?? next;
      if (!DWAYNE_STATES.includes(name)) throw new Error(`Unknown Dwayne state: ${next}`);
      if (name !== state) { state = name; dist = 0; }
      return dwayne;
    },

    update(dt = 0, speed = 0) {
      reset();
      if (state === 'idleWalk') poseIdleWalk(dt, speed);
      else poseKnockedDown();
      return dwayne;
    },

    dispose() {
      rig.group.traverse((o) => o.geometry?.dispose?.());
    },
  };

  dwayne.update(0, 0);
  return dwayne;
}
