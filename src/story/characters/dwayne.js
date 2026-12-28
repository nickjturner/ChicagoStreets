// dwayne.js — Dwayne Nelson, rookie football star of Week 2 ("The Rookie"): a reusable prefab on the
// shared civilian rig (easter-eggs.js walkingPerson / person), with two outfits:
//   • casual — athletic charcoal hoodie with orange trim, dark joggers and white sneakers
//              (Day 4 Taxi pickup and the default Cell Phone profile avatar)
//   • jersey — navy blue football jersey with orange trim and shoulder numbers, white football
//              pants (Day 5 Ambulance pickup)
//
// createDwayne({ variant }) returns { profile, variant, group, rig, state, setState(name), update(dt, speed) }.
// `group` stands at Dwayne's feet, facing +z (the game's figure convention). No mission logic lives here.
import { walkingPerson, torsoBand, limb, onTorso } from '../../easter-eggs.js';
import { armDown } from '../../people.js';
import { vehicleMaterial } from '../../materials.js';

export const DWAYNE_STATES = Object.freeze(['idleWalk', 'knockedDown']);
export const DWAYNE_VARIANTS = Object.freeze(['casual', 'jersey']);

export const DWAYNE_PORTRAIT = new URL('./dwayne-portrait.png', import.meta.url).href;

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
    const { S, E, W } = armDown(pb.fig, s); // (where the arm really hangs)
    for (const [a, b, t0, t1, sa, sb, color] of bands(S, E, W)) limbBand(arm, a, b, t0, t1, sa, sb, color);
  }
}

/** Athletic charcoal hoodie with orange chest/sleeve stripes, pocket and drawstrings. */
function dressCasual(pb) {
  const f = pb.fig, k = f.k, o = DWAYNE_PROFILE.variants.casual;
  const sh = f.sh, yc = sh - 0.22 * k, hip = f.hip;

  torsoBand(pb, f, yc - 0.08 * k, 0.07 * k, o.trim, 0.014 * k); // orange athletic chest stripe
  torsoBand(pb, f, yc - 0.16 * k, 0.018 * k, '#141a24', 0.016 * k); // seam under the stripe
  // (the hoodie's pouch and drawstrings are the rig's own)
  dressArms(pb, k, f.am, (S, E, W) => [
    // upper-arm stripe and cuff in orange
    [S, E, 0.68, 0.92, [0.112, 0.118], [0.098, 0.104], o.trim],
    [E, W, 0.76, 0.96, [0.094, 0.098], [0.07, 0.074], o.trim],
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
  dressArms(pb, k, f.am, (S, E) => [
    // the short sleeves' orange edge (the forearms are bare)
    [S, E, 0.32, 0.44, [0.136, 0.142], [0.132, 0.138], o.trim],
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
    // always the same Dwayne: a man with short black hair, the hood down; the jersey short-sleeved
    sex: 'm', hairStyle: 'short', hoodUp: false, hat: false, style: isJersey ? 'tee' : 'hoodie',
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
