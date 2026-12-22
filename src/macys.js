// macys.js — where Macy's on State (Marshall Field's) has its show windows: landmarks.js builds them in its granite
// base, easter-eggs.js hangs December's red valances over them.

/** The show windows' backdrop colours, window by window round the block: the old store's green, burgundy, navy, gold, plum. */
export const MACYS_LOOKS = ['#2f6b4a', '#8a1f2a', '#1e3060', '#b8903a', '#5a2a5a', '#2f6b4a', '#1e3060'];

/** Its four faces from its box (the bake's obb): the outward normal, the distance out to the face and half its length. */
export function macysFaces(ob) {
  const ux = Math.cos(ob.rot), uz = -Math.sin(ob.rot); // (the box's local x; its local z is (−uz, ux))
  return [
    { n: [-ux, -uz], dist: ob.hw, half: ob.hd }, // State St
    { n: [ux, uz], dist: ob.hw, half: ob.hd },
    { n: [uz, -ux], dist: ob.hd, half: ob.hw },
    { n: [-uz, ux], dist: ob.hd, half: ob.hw },
  ];
}

/** Where its show windows stand along a face (m from its middle, along (nz, −nx)): 4.7 m frames 5.4 m apart. */
export function macysBays(half) {
  const xs = [];
  for (let x = -half + 3; x <= half - 3; x += 5.4) xs.push(x);
  return xs;
}
