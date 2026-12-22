// shop-atlas.js — the pictures behind the shop windows and on the blade signs, painted once on a 1024² canvas.
// The facade shader (materials.js) draws each window as a room behind the glass (interior mapping): a box one pane
// wide, the window's height (plus a little under and over it) tall and ROOM_DEPTH deep, so as you pass, its floor,
// ceiling lights and side walls swing round in the glass (a double-width window is one wide room, two pictures across
// its back wall). These are the room's pictures:
//   • eight back walls, 256 px square, floor at the bottom edge: three clothes shops (rails of clothes under folded
//     stacks / a boutique's lit niches of bags and shoes / floor-to-ceiling cubbies of folded denim), booths under
//     sconces, a café counter, an empty shop, a goods store's shelving, a back bar of bottles;
//   • six cut-outs (alpha) standing nearer the glass: mannequins and display tables in the clothes shops, a window
//     table for two, café tables, and — on the glass itself — the kraft paper over an empty shop's windows;
//   • six blade-sign words, 64 × 256 px strips, letters stacked top to bottom: CAFE, DINER, GRILL, BAR, EAT, OPEN,
//     painted as a mask (black panel, grey frame, white letters) that the shader colours;
//   • a row under the rest (the canvas is 1024 × 1280): a grocery store's back wall and its cut-out (produce stands by
//     the glass), and four wide sign words, 512 × 64 px strips read left to right — GROCERY, MARKET, SUPERMARKET,
//     PHARMACY — for the big signs over the grocery stores (shopfronts.js), the same kind of mask.
// Each room's side walls, floor and ceiling are flat colours (ROOMS); places to eat get a dark lower panel across the
// glass (wainscot / café curtain), painted by the shader. Quads say which picture by their facade style
// (builder.js shopQuad): 4 + 2 × tile + lit. Generic, unbranded: no names, no logos.
import * as THREE from 'three';
import { mulberry32 } from './mapData.js';

export const ATLAS_W = 1024, ATLAS_H = 1280;
/**
 * Rooms (tile ids): 0–2 clothes shops (the shader varies them pane by pane), then the rest; 0–5 and the grocery (15,
 * in the bottom row: room 8 of ROOMS) have a cut-out.
 */
export const TILE = { APPAREL: 0, BOUTIQUE: 1, DENIM: 2, BOOTHS: 3, CAFE: 4, CLOSED: 5, GOODS: 6, BAR: 7, GROCERY: 15 };
/** Blade-sign words (tile ids: 8 + the word's strip). */
export const WORDS = ['CAFE', 'DINER', 'GRILL', 'BAR', 'EAT', 'OPEN'];
export const SIGN = Object.fromEntries(WORDS.map((w, i) => [w, 8 + i]));
/** Not a picture: a shop's name board, flat lettering in its vertex colour that glows after dark (materials.js). */
export const NAME_BOARD = 14;
/**
 * Wide sign words (tile ids: 16 + the word's strip), each painted in the middle `frac` of its strip: a sign quad
 * shows just that part (its facadeColor z), so it's frac × 8.7 times as wide as it's tall to keep the letters true.
 */
const BANNER_WORDS = ['GROCERY', 'MARKET', 'SUPERMARKET', 'PHARMACY'];
const BANNER_FONT = 38, BANNER_PAD = 24; // px
export const BANNER = Object.fromEntries(BANNER_WORDS.map((w, i) => [w, { tile: 16 + i, frac: Math.min(1, (w.length * 0.8 * BANNER_FONT + 2 * BANNER_PAD) / 506) }]));
export const BANNER_ASPECT = 506 / 58; // (a whole strip's width over its height)
/** How deep the rooms are (m), and how far behind the glass the cut-outs stand (the empty shop's paper is on it). */
export const ROOM_DEPTH = 2.8, CUTOUT_DEPTH = 0.7;
/**
 * Each room's side walls, floor and ceiling (sRGB), whether its floor is boards or tiles, and — for places to eat —
 * the dark panel across the bottom of the glass. Indexed by tile id.
 */
export const ROOMS = [
  { wall: '#e0d0b6', floor: '#8f7a66', ceil: '#e4ddd2', boards: 1 }, // apparel
  { wall: '#e6dfd7', floor: '#bdb4a8', ceil: '#ebe6df', boards: 0 }, // boutique
  { wall: '#c9c1b3', floor: '#7a6450', ceil: '#d6d0c6', boards: 1 }, // denim
  { wall: '#a8693a', floor: '#4a2e22', ceil: '#3e2c22', boards: 1, panel: '#3a2118' }, // booths
  { wall: '#e0c59a', floor: '#7a5a42', ceil: '#d8c8a8', boards: 1, panel: '#2f4234' }, // café
  { wall: '#46454b', floor: '#2c2b30', ceil: '#38373d', boards: 0 }, // empty
  { wall: '#e2dccf', floor: '#9a958c', ceil: '#e8e6e0', boards: 0 }, // goods
  { wall: '#8a5530', floor: '#3a241a', ceil: '#2a1c16', boards: 1, panel: '#2a1712' }, // bar
  { wall: '#ece8df', floor: '#cdc8bc', ceil: '#f4f2ec', boards: 0 }, // grocery (tile 15)
];

/**
 * A tile's cell on the canvas (px): back walls in rows 0–1, cut-outs in rows 2–3 under them, words at row 3's right;
 * row 4: the grocery's back wall and cut-out side by side, then the wide words stacked at its right.
 */
export function tileRect(tile, cutout = false) {
  if (tile === TILE.GROCERY) return { x: cutout ? 256 : 0, y: 1024, w: 256, h: 256 };
  if (tile >= 16) return { x: 512, y: 1024 + (tile - 16) * 64, w: 512, h: 64 };
  if (tile >= 8) return { x: 512 + (tile - 8) * 64, y: 768, w: 64, h: 256 };
  return { x: (tile % 4) * 256, y: Math.floor(tile / 4) * 256 + (cutout ? 512 : 0), w: 256, h: 256 };
}

let atlas = null;
const standIn = () => {
  const t = new THREE.DataTexture(new Uint8Array([90, 80, 70, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
/** The atlas texture (made on first use; a 1-pixel stand-in where there's no DOM, e.g. a headless build). */
export function shopAtlas() {
  if (atlas) return atlas;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return (atlas = standIn());
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W;
  cv.height = ATLAS_H;
  const g = cv.getContext('2d');
  if (!g || typeof g.fillRect !== 'function') return (atlas = standIn());
  try {
    g.clearRect(0, 0, ATLAS_W, ATLAS_H); // (the cut-outs stay transparent round their shapes)
    const cell = (r, paint, seed) => {
      g.save();
      g.beginPath();
      g.rect(r.x, r.y, r.w, r.h);
      g.clip();
      g.translate(r.x, r.y);
      paint(g, mulberry32(seed));
      g.restore();
    };
    [apparel, boutique, denim, booths, cafe, empty, goods, bar].forEach((paint, i) => cell(tileRect(i), paint, 4401 + i * 97));
    [apparelFront, boutiqueFront, denimFront, boothsFront, cafeFront, paper].forEach((paint, i) => cell(tileRect(i, true), paint, 7301 + i * 89));
    WORDS.forEach((w, i) => signWord(g, tileRect(8 + i), w));
    cell(tileRect(TILE.GROCERY), grocery, 5101);
    cell(tileRect(TILE.GROCERY, true), groceryFront, 5303);
    for (const [w, { tile, frac }] of Object.entries(BANNER)) bannerWord(g, tileRect(tile), w, frac);
  } catch {
    return (atlas = standIn()); // (a canvas stub that can't paint)
  }
  atlas = new THREE.CanvasTexture(cv);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.premultiplyAlpha = true; // (the cut-outs' edges filter cleanly into their mips)
  atlas.anisotropy = 4;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
  return atlas;
}

// --- painting helpers (cell space: 0–256 across, 0 at the top, the floor at 256; ~65 px to the metre) -------------
const S = 256, M = 65;
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const SKIN = ['#8a5a3c', '#c48e6a', '#e0b896', '#5e3a26', '#a8714e', '#f0cfb0'];
const HAIR = ['#1d1a1e', '#3a2a20', '#6a4a2a', '#2a2228', '#b08a5a'];
const CLOTH = ['#3b4a6b', '#7a3b46', '#d8cfc0', '#2f3a33', '#b78a5a', '#5f5f6e', '#a24b3c', '#e6e1d6', '#334155', '#6b7f5a', '#c9a46a', '#8a5a7a'];

function backWall(g, top, bottom) {
  const w = g.createLinearGradient(0, 0, 0, S);
  w.addColorStop(0, top);
  w.addColorStop(1, bottom);
  g.fillStyle = w;
  g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, S - 8, S, 8); // skirting
}
/** Soft pools of light on the wall under lamps at xs. */
function pools(g, xs, y = 30, color = '255,226,176', a = 0.32, r = 60) {
  for (const x of xs) {
    const p = g.createRadialGradient(x, y, 2, x, y + r * 0.6, r * 1.3);
    p.addColorStop(0, `rgba(${color},${a})`);
    p.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = p;
    g.fillRect(x - r * 1.4, y - 10, r * 2.8, r * 2.6);
  }
}
const rrect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); };
const circle = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
/** A standing person, `h` px tall, feet at `foot`, facing us or turned a little. */
function person(g, rng, x, foot, h = 1.72 * M) {
  const shirt = pick(rng, CLOTH), legs = pick(rng, ['#2a2f3a', '#3a3a40', '#5a4a3a', '#1f2533', '#6a6a72']), skin = pick(rng, SKIN);
  const u = h / 10;
  g.fillStyle = legs;
  g.fillRect(x - 1.1 * u, foot - 4.7 * u, 0.95 * u, 4.7 * u);
  g.fillRect(x + 0.15 * u, foot - 4.7 * u, 0.95 * u, 4.7 * u);
  g.fillStyle = shirt;
  rrect(g, x - 1.5 * u, foot - 8.1 * u, 3 * u, 3.7 * u, 0.6 * u);
  g.fillRect(x - 1.95 * u, foot - 7.8 * u, 0.55 * u, 2.9 * u); // arms
  g.fillRect(x + 1.4 * u, foot - 7.8 * u, 0.55 * u, 2.9 * u);
  g.fillStyle = skin;
  g.fillRect(x - 0.35 * u, foot - 8.6 * u, 0.7 * u, 0.6 * u);
  circle(g, x, foot - 9.1 * u, 0.82 * u);
  g.fillStyle = pick(rng, HAIR);
  g.beginPath(); g.arc(x, foot - 9.3 * u, 0.86 * u, Math.PI * 1.02, Math.PI * 1.98); g.fill();
}
/** A seated person in profile facing `dir` (±1), hips at (x, seat). */
function seated(g, rng, x, seat, dir) {
  const u = M / 10;
  g.fillStyle = pick(rng, ['#2a2f3a', '#3a3a40', '#5a4a3a', '#1f2533']);
  g.fillRect(x - (dir < 0 ? 4.2 * u : 0), seat - 1.4 * u, 4.2 * u, 1.4 * u); // thighs
  g.fillRect(x + dir * 3.6 * u - 0.6 * u, seat - 0.4 * u, 1.2 * u, 4.6 * u); // shins
  g.fillStyle = pick(rng, CLOTH);
  rrect(g, x - 1.3 * u, seat - 6.6 * u, 2.6 * u, 5.4 * u, 0.6 * u);
  g.fillRect(x + (dir > 0 ? 0.4 : -3.4) * u, seat - 4.8 * u, 3 * u, 0.9 * u); // forearm on the table
  g.fillStyle = pick(rng, SKIN);
  circle(g, x + dir * 0.3 * u, seat - 7.6 * u, 0.85 * u);
  g.fillStyle = pick(rng, HAIR);
  g.beginPath(); g.arc(x + dir * 0.3 * u, seat - 7.8 * u, 0.9 * u, Math.PI, Math.PI * 2); g.fill();
}
/** A display mannequin on a low plinth: pale head, an outfit (coat or dress), a stand. */
function mannequin(g, rng, x, foot, dress = false) {
  const u = M / 10, outfit = pick(rng, CLOTH), base = foot - 1.2 * u;
  g.fillStyle = '#3a3532';
  g.fillRect(x - 4 * u, base, 8 * u, 1.2 * u); // plinth
  g.fillStyle = '#5a5550';
  g.fillRect(x - 0.25 * u, base - 4.5 * u, 0.5 * u, 4.5 * u); // stand
  g.fillStyle = outfit;
  if (dress) {
    g.beginPath(); g.moveTo(x - 1.4 * u, base - 13.6 * u); g.lineTo(x + 1.4 * u, base - 13.6 * u); g.lineTo(x + 2.8 * u, base - 5.2 * u); g.lineTo(x - 2.8 * u, base - 5.2 * u); g.closePath(); g.fill();
  } else {
    g.fillStyle = pick(rng, ['#2a2f3a', '#3a3a40', '#c9b89a', '#1f2533']);
    g.fillRect(x - 1.25 * u, base - 8.6 * u, 1.1 * u, 4.4 * u); // trousers
    g.fillRect(x + 0.15 * u, base - 8.6 * u, 1.1 * u, 4.4 * u);
    g.fillStyle = outfit;
    rrect(g, x - 1.8 * u, base - 14 * u, 3.6 * u, 6.6 * u, 0.7 * u); // coat
    g.fillRect(x - 2.3 * u, base - 13.4 * u, 0.6 * u, 4.6 * u);
    g.fillRect(x + 1.7 * u, base - 13.4 * u, 0.6 * u, 4.6 * u);
  }
  g.fillStyle = '#ebe6dc';
  g.fillRect(x - 0.35 * u, base - 14.5 * u, 0.7 * u, 0.7 * u);
  g.beginPath(); g.ellipse(x, base - 15.4 * u, 0.75 * u, 0.95 * u, 0, 0, Math.PI * 2); g.fill();
}
/** Folded stacks across [x0, x1] standing on y. */
function stacks(g, rng, x0, x1, y, h = 14, colors = CLOTH) {
  for (let x = x0; x < x1 - 6; ) {
    const w = 10 + rng() * 6, n = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k++) {
      g.fillStyle = pick(rng, colors);
      g.fillRect(x, y - (k + 1) * (h / 3), w, h / 3 - 0.6);
    }
    x += w + 2;
  }
}
/** A rail of hanging clothes from x0 to x1 at height y. */
function rail(g, rng, x0, x1, y, colors = CLOTH) {
  g.fillStyle = '#4a4038';
  g.fillRect(x0, y - 2, x1 - x0, 3);
  for (let x = x0 + 2; x < x1 - 6; x += 6 + rng() * 3) {
    g.fillStyle = pick(rng, colors);
    const len = 42 + rng() * 36;
    g.fillRect(x, y + 1, 7, len);
    g.fillStyle = 'rgba(0,0,0,0.14)';
    g.fillRect(x + 5, y + 1, 2, len);
  }
}
function pendant(g, x, y, r, shade, bulb) {
  g.strokeStyle = 'rgba(30,24,20,0.9)';
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - r); g.stroke();
  const glow = g.createRadialGradient(x, y + r * 0.6, 1, x, y + r, r * 5);
  glow.addColorStop(0, 'rgba(255,196,110,0.45)');
  glow.addColorStop(1, 'rgba(255,196,110,0)');
  g.fillStyle = glow;
  g.fillRect(x - r * 5, y - r, r * 10, r * 8);
  g.fillStyle = shade;
  g.beginPath(); g.moveTo(x - r, y + r * 0.7); g.lineTo(x + r, y + r * 0.7); g.lineTo(x + r * 0.45, y - r * 0.4); g.lineTo(x - r * 0.45, y - r * 0.4); g.closePath(); g.fill();
  g.fillStyle = bulb;
  g.fillRect(x - r * 0.55, y + r * 0.62, r * 1.1, r * 0.3);
}
/** A small café / window table (top at 0.75 m) with a chair either side, on the floor at 256. */
function tableSet(g, x, top = '#efe6d2', wood = '#3a2a22', round = true) {
  const ty = S - 0.75 * M;
  g.fillStyle = wood;
  g.fillRect(x - 2, ty, 4, S - ty);
  g.fillRect(x - 9, S - 3, 18, 3);
  g.fillStyle = top;
  if (round) { g.beginPath(); g.ellipse(x, ty, 17, 3.5, 0, 0, Math.PI * 2); g.fill(); } else g.fillRect(x - 20, ty - 2, 40, 5);
  for (const s of [-1, 1]) { // bentwood chairs, backs away from the table
    const cx = x + s * 30, sy = S - 0.45 * M;
    g.fillStyle = wood;
    g.fillRect(cx - 9, sy, 18, 3);
    g.fillRect(cx - 8, sy, 2, S - sy);
    g.fillRect(cx + 6, sy, 2, S - sy);
    g.fillRect(cx + s * 7 - 1, sy - 0.5 * M, 3, 0.5 * M);
  }
}

// --- the back walls ------------------------------------------------------------------------------------------------
function apparel(g, rng) {
  backWall(g, '#efe3cf', '#ddccb2');
  pools(g, [40, 128, 216]);
  // a long shelf of folded stacks up top, two rails of clothes under it, a tall mirror between
  g.fillStyle = '#7a6450';
  g.fillRect(8, 74, 240, 4);
  stacks(g, rng, 12, 244, 74, 16);
  rail(g, rng, 10, 112, 116);
  rail(g, rng, 144, 246, 116);
  g.fillStyle = '#b9c4c8';
  g.fillRect(118, 104, 20, 136);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(121, 108, 4, 128);
  person(g, rng, 60, 250, 1.68 * M);
}
function boutique(g, rng) {
  backWall(g, '#f0ebe4', '#e0d8cc');
  // three tall lit niches: glass shelves of bags and shoes
  const bags = ['#7a3b2a', '#2a2a30', '#c9a46a', '#8a2a3a', '#e6e1d6', '#3b4a6b'];
  for (const x0 of [22, 98, 174]) {
    const n = g.createLinearGradient(0, 40, 0, 220);
    n.addColorStop(0, '#fff4dc');
    n.addColorStop(1, '#e8dcc6');
    g.fillStyle = n;
    rrect(g, x0, 40, 60, 182, 26);
    for (const y of [92, 140, 188]) {
      g.fillStyle = 'rgba(150,170,175,0.8)';
      g.fillRect(x0 + 4, y, 52, 2);
      if (y < 180) { // a bag
        g.fillStyle = pick(rng, bags);
        g.beginPath(); g.moveTo(x0 + 18, y); g.lineTo(x0 + 42, y); g.lineTo(x0 + 38, y - 20); g.lineTo(x0 + 22, y - 20); g.closePath(); g.fill();
        g.strokeStyle = g.fillStyle; g.lineWidth = 2;
        g.beginPath(); g.arc(x0 + 30, y - 20, 6, Math.PI, 0); g.stroke();
      } else for (const sx of [14, 34]) { g.fillStyle = pick(rng, bags); g.fillRect(x0 + sx, y - 7, 13, 7); } // shoes
    }
  }
  g.fillStyle = '#6a7a5a'; // a tall plant in the corner
  for (let k = 0; k < 7; k++) { g.beginPath(); g.ellipse(242 + (k % 2 ? 4 : -4), 200 - k * 12, 5, 12, (k % 2 ? 0.5 : -0.5), 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#c8b8a0';
  g.fillRect(234, 226, 18, 30);
}
function denim(g, rng) {
  backWall(g, '#d4cdc0', '#c4bcae');
  g.fillStyle = '#3a3a40';
  g.fillRect(0, 14, S, 14); // a plain header band
  // floor-to-ceiling cubbies of folded jeans and knits
  const blues = ['#2a3a5a', '#3b4f7a', '#56709a', '#1f2a40', '#7a8fae', '#c9c1b0', '#5f5f6e', '#8a7a5a'];
  g.fillStyle = '#9a8a72';
  for (let c = 0; c <= 6; c++) g.fillRect(6 + c * 40.6, 34, 4, 222);
  for (let r = 0; r < 6; r++) {
    const y = 70 + r * 36;
    g.fillStyle = '#9a8a72';
    g.fillRect(6, y, 248, 4);
    for (let c = 0; c < 6; c++) stacks(g, rng, 12 + c * 40.6, 44 + c * 40.6, y, 26, rng() < 0.7 ? blues : CLOTH);
  }
}
function booths(g, rng) {
  backWall(g, '#be7c46', '#9a5e32');
  pools(g, [40, 128, 216], 60, '255,210,140', 0.55, 40);
  for (const x of [40, 128, 216]) { g.fillStyle = '#ffd99a'; rrect(g, x - 5, 56, 10, 8, 3); } // sconces
  for (const [x, c] of [[84, '#4a6a5a'], [172, '#7a4a3a']]) { // framed pictures
    g.fillStyle = '#2a1a12';
    g.fillRect(x - 20, 22, 40, 28);
    g.fillStyle = c;
    g.fillRect(x - 16, 26, 32, 20);
  }
  g.fillStyle = '#3a2218';
  g.fillRect(0, 150, S, 106); // wainscot
  // high-backed booths along the wall, tables between, diners
  for (let i = 0; i < 4; i++) {
    const x = 6 + i * 64;
    g.fillStyle = i % 2 ? '#6e2a2a' : '#5a2424';
    rrect(g, x, 128, 14, 128, 4);
    rrect(g, x + 46, 128, 14, 128, 4);
    g.fillStyle = '#2a1a14';
    g.fillRect(x + 14, 196, 32, 6);
    g.fillStyle = '#efe6d2';
    g.fillRect(x + 18, 192, 9, 4);
    g.fillRect(x + 33, 192, 9, 4);
    if (rng() < 0.85) seated(g, rng, x + 20, 214, 1);
    if (rng() < 0.6) seated(g, rng, x + 40, 214, -1);
  }
}
function cafe(g, rng) {
  backWall(g, '#f2dcb4', '#dcc196');
  pools(g, [60, 196], 24, '255,228,180', 0.35, 50);
  // shelves of cups, the menu board, the counter with its machine and pastry case, the barista
  g.fillStyle = '#6a4a32';
  for (const y of [52, 80]) g.fillRect(14, y, 84, 3);
  for (const y of [52, 80]) for (let x = 18; x < 94; x += 11) { g.fillStyle = pick(rng, ['#f4f0e6', '#2f4234', '#c96a3a', '#e8d8b8']); g.fillRect(x, y - 9, 8, 9); }
  g.fillStyle = '#26282a';
  g.fillRect(122, 28, 122, 62);
  g.fillStyle = 'rgba(240,236,220,0.78)';
  for (let k = 0; k < 8; k++) g.fillRect(130 + (k % 2) * 58, 38 + Math.floor(k / 2) * 12, 34 + rng() * 14, 3);
  person(g, rng, 150, 236, 1.66 * M);
  g.fillStyle = '#5a3a2a';
  g.fillRect(0, 176, S, 80);
  g.fillStyle = '#e8dcc4';
  g.fillRect(0, 170, S, 7);
  g.fillStyle = '#b8bcc2';
  g.fillRect(36, 146, 40, 24); // espresso machine
  g.fillStyle = '#7c8086';
  g.fillRect(42, 160, 6, 8); g.fillRect(62, 160, 6, 8);
  g.fillStyle = '#d8b07a';
  g.fillRect(176, 148, 64, 22); // pastry case
  g.fillStyle = 'rgba(255,244,220,0.7)';
  g.fillRect(178, 150, 60, 4);
  for (let x = 182; x < 236; x += 10) { g.fillStyle = pick(rng, ['#c8863a', '#e0b070', '#8a4a2a', '#f0dcb0']); circle(g, x, 164, 4); }
}
function empty(g, rng) {
  backWall(g, '#4e4d54', '#3c3b41');
  g.fillStyle = '#5c5b62';
  g.fillRect(60, 30, 136, 30); // where a sign was
  g.fillStyle = '#2a2a2e';
  g.fillRect(0, 12, S, 3); // a conduit
  g.strokeStyle = '#8a7a5a'; // a stepladder
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(170, 256); g.lineTo(186, 150); g.lineTo(202, 256); g.stroke();
  g.lineWidth = 3;
  for (const y of [180, 210, 236]) { g.beginPath(); g.moveTo(176 + (y - 150) * -0.05, y); g.lineTo(196 + (y - 150) * 0.05, y); g.stroke(); }
  for (const [x, w, h] of [[40, 34, 26], [68, 26, 20], [52, 22, 18]]) { g.fillStyle = pick(rng, ['#8a6a48', '#7a5c3e', '#9a7a52']); g.fillRect(x, 256 - h - (x === 52 ? 26 : 0), w, h); }
}
function goods(g, rng) {
  backWall(g, '#efe9dd', '#dcd5c6');
  pools(g, [40, 100, 160, 220], 20, '240,246,255', 0.2, 50);
  const stock = ['#c2453a', '#e0a63a', '#3a78b8', '#4f9a5a', '#e8e2d2', '#8a4f8f', '#d66a3a', '#2f4f6f'];
  for (const x0 of [8, 92, 176]) {
    g.fillStyle = '#5a5650';
    g.fillRect(x0, 36, 74, 220);
    for (let k = 0; k < 6; k++) {
      const y = 70 + k * 32;
      g.fillStyle = '#9b958a';
      g.fillRect(x0 + 3, y, 68, 3);
      for (let x = x0 + 5; x < x0 + 68; ) {
        const w = 5 + rng() * 9, h = 12 + rng() * 14;
        g.fillStyle = pick(rng, stock);
        g.fillRect(x, y - h, w - 1, h);
        x += w;
      }
    }
  }
  person(g, rng, 140, 252, 1.7 * M);
}
function bar(g, rng) {
  backWall(g, '#9a6036', '#7a4a28');
  // the back bar: a mirror and three shelves of bottles catching the light, the bartender, the counter
  const mg = g.createLinearGradient(0, 30, 0, 150);
  mg.addColorStop(0, '#d0ac80');
  mg.addColorStop(1, '#8a6040');
  g.fillStyle = '#4a3020';
  g.fillRect(8, 22, 240, 140);
  g.fillStyle = mg;
  g.fillRect(14, 28, 228, 128);
  const glass = ['#7a3a1a', '#3a6a3a', '#c8a050', '#e8d8b0', '#5a2a3a', '#2a4a6a', '#b06a2a'];
  for (const y of [62, 98, 134]) {
    g.fillStyle = '#3a2618';
    g.fillRect(14, y, 228, 4);
    for (let x = 18; x < 236; x += 7 + rng() * 4) {
      const h = 14 + rng() * 10;
      g.fillStyle = pick(rng, glass);
      g.fillRect(x, y - h, 5, h);
      g.fillRect(x + 1, y - h - 5, 3, 5);
      g.fillStyle = 'rgba(255,240,200,0.55)';
      g.fillRect(x + 1, y - h + 2, 1, h - 4);
    }
  }
  person(g, rng, 120, 236, 1.7 * M);
  g.fillStyle = '#2a1810';
  g.fillRect(0, 184, S, 72);
  g.fillStyle = '#6a4228';
  g.fillRect(0, 178, S, 7);
  for (const x of [70, 78, 86]) { g.fillStyle = '#c0a060'; g.fillRect(x, 164, 3, 14); } // taps
  for (const x of [40, 128, 216]) pendant(g, x, 12, 5, '#2a2018', '#ffcf70');
}

// --- the cut-outs (transparent round their shapes) ---------------------------------------------------------------
function apparelFront(g, rng) {
  mannequin(g, rng, 46, 256);
  mannequin(g, rng, 206, 256, rng() < 0.5);
  g.fillStyle = '#6b5644'; // a low display table of folded stacks
  g.fillRect(94, 212, 70, 7);
  g.fillRect(98, 219, 5, 37); g.fillRect(155, 219, 5, 37);
  stacks(g, rng, 98, 160, 212, 15);
}
function boutiqueFront(g, rng) {
  mannequin(g, rng, 70, 256, true);
  g.fillStyle = '#e8e2d8'; // a pedestal with a bag on it
  g.fillRect(162, 196, 34, 60);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(190, 196, 6, 60);
  g.fillStyle = pick(rng, ['#7a3b2a', '#2a2a30', '#8a2a3a', '#c9a46a']);
  g.beginPath(); g.moveTo(168, 196); g.lineTo(190, 196); g.lineTo(186, 176); g.lineTo(172, 176); g.closePath(); g.fill();
  g.strokeStyle = g.fillStyle; g.lineWidth = 2;
  g.beginPath(); g.arc(179, 176, 6, Math.PI, 0); g.stroke();
}
function denimFront(g, rng) {
  // a round rack of clothes (its rail seen edge-on) and a shopper browsing it
  g.fillStyle = '#5a5550';
  g.fillRect(96, 140, 4, 116);
  g.fillRect(84, 252, 28, 4);
  g.fillStyle = '#8a8a90';
  g.beginPath(); g.ellipse(98, 140, 44, 6, 0, 0, Math.PI * 2); g.fill();
  for (let x = 58; x < 140; x += 6) { g.fillStyle = pick(rng, ['#2a3a5a', '#3b4f7a', '#56709a', '#c9c1b0', '#7a3b46']); g.fillRect(x, 142, 6, 52 + rng() * 14); }
  person(g, rng, 186, 256, 1.66 * M);
}
function boothsFront(g, rng) {
  // a table for two at the window, the diners face to face
  const x = 128;
  tableSet(g, x, '#efe6d2', '#2a1a14', false);
  seated(g, rng, x - 30, S - 0.47 * M, 1);
  seated(g, rng, x + 30, S - 0.47 * M, -1);
  g.fillStyle = '#ffd27a'; // a candle
  g.fillRect(x - 1, S - 0.75 * M - 8, 3, 6);
}
function cafeFront(g, rng) {
  tableSet(g, 60);
  tableSet(g, 182);
  if (rng() < 0.9) seated(g, rng, 30, S - 0.47 * M, 1);
  if (rng() < 0.7) seated(g, rng, 212, S - 0.47 * M, -1);
  g.fillStyle = '#f4f0e6';
  g.fillRect(62, S - 0.75 * M - 7, 6, 6); // cups
  g.fillRect(176, S - 0.75 * M - 7, 6, 6);
}
function paper(g, rng) {
  // kraft paper taped over the glass, not quite all of it: a gap here and there shows the dark room behind
  const papers = ['#b89d74', '#a88d66', '#c4ab84', '#9f8660'];
  for (let y = 4; y < S - 6; y += 62) {
    for (let x = 2; x < S - 6; x += 82) {
      if (rng() < 0.2) continue;
      g.save();
      g.translate(x + 40, y + 30);
      g.rotate((rng() - 0.5) * 0.07);
      g.fillStyle = pick(rng, papers);
      g.fillRect(-41, -31, 80 + rng() * 6, 60 + rng() * 6);
      g.fillStyle = 'rgba(230,226,210,0.85)';
      for (const [tx, ty] of [[-41, -31], [33, -31], [-41, 25], [33, 25]]) g.fillRect(tx, ty, 9, 5);
      g.restore();
    }
  }
  g.fillStyle = '#f2efe6'; // a notice (no words)
  g.fillRect(150, 120, 34, 44);
  g.fillStyle = '#8a8a90';
  for (let k = 0; k < 5; k++) g.fillRect(154, 128 + k * 7, 26 - (k % 2) * 8, 2);
}

// --- the sign words -----------------------------------------------------------------------------------------------
function signWord(g, r, word) {
  g.fillStyle = '#000';
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = 'rgb(150,150,150)'; // a frame inside the edge (the shader lightens it a little)
  g.lineWidth = 3;
  g.strokeRect(r.x + 5, r.y + 5, r.w - 10, r.h - 10);
  const n = word.length, slot = (r.h - 24) / Math.max(n, 3.6); // short words don't get giant letters
  const size = Math.min(r.w - 18, slot * 0.92);
  g.fillStyle = '#fff';
  g.font = `900 ${Math.round(size)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const y0 = r.y + r.h / 2 - (slot * (n - 1)) / 2;
  for (let i = 0; i < n; i++) g.fillText(word[i], r.x + r.w / 2, y0 + i * slot + size * 0.04);
}

// --- the grocery store (tile 15): aisles of shelves at the back, produce stands by the glass ----------------------
const FRUIT = ['#c8323a', '#ef8a22', '#f2d23a', '#5aa040', '#2f7a3a', '#d8402a', '#7a2f62', '#e8c84a', '#9cc23a'];
/** A heap of fruit `w` px wide on `base`: rows of round fruit in one colour, each row narrower, with a glint. */
function mound(g, rng, cx, w, base, color, r = 4.2) {
  for (let row = 0, half = w / 2; half > r; row++, half -= r * 1.15) {
    const y = base - r - row * r * 1.45;
    for (let x = cx - half + r; x <= cx + half - r + 0.1; x += r * 1.9) {
      g.fillStyle = color;
      circle(g, x + (rng() - 0.5) * 1.2, y + (rng() - 0.5) * 1.2, r);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      circle(g, x - r * 0.35, y - r * 0.35, r * 0.32);
    }
  }
}
/** A produce stand from x0 to x1, its front at `front` px up from the floor: slatted crates, heaps tilted to the aisle. */
function produceStand(g, rng, x0, x1, front = 0.72 * M) {
  const top = S - front;
  g.fillStyle = '#5a3e28';
  g.fillRect(x0, top, x1 - x0, front); // the stand
  g.fillStyle = '#7a563a';
  for (let y = top + 4; y < S - 4; y += 9) g.fillRect(x0 + 2, y, x1 - x0 - 4, 5); // its slats
  const n = Math.max(1, Math.round((x1 - x0) / 38)), cw = (x1 - x0) / n;
  for (let k = 0; k < n; k++) {
    const cx = x0 + cw * (k + 0.5);
    mound(g, rng, cx, cw - 6, top + 2, pick(rng, FRUIT));
    if (rng() < 0.6) { // a price card on a pick
      g.fillStyle = '#20201f';
      g.fillRect(cx - 1, top - 30, 2, 14);
      g.fillStyle = '#f4f0e2';
      g.fillRect(cx - 9, top - 40, 18, 12);
      g.fillStyle = '#3a3a3a';
      g.fillRect(cx - 6, top - 36, 12, 2);
      g.fillRect(cx - 4, top - 32, 8, 2);
    }
  }
}
/** A shopping cart in side view, its handle at x, the basket reaching out `dir` (±1), wheels on the floor. */
function cartSide(g, rng, x, dir) {
  g.strokeStyle = '#8f949e';
  g.lineWidth = 2;
  const hx = x, bx0 = x + dir * 6, bx1 = x + dir * 62, top = S - 0.98 * M, bot = S - 0.52 * M;
  g.beginPath(); // the basket: wider at the top, raked at the front
  g.moveTo(bx0, top); g.lineTo(bx1, top); g.lineTo(bx1 - dir * 8, bot); g.lineTo(bx0 + dir * 4, bot); g.closePath();
  g.stroke();
  g.lineWidth = 1;
  for (let k = 1; k < 6; k++) { const xx = bx0 + ((bx1 - bx0) * k) / 6; g.beginPath(); g.moveTo(xx, top); g.lineTo(xx - dir * 2, bot); g.stroke(); }
  g.beginPath(); g.moveTo(bx0, (top + bot) / 2); g.lineTo(bx1 - dir * 4, (top + bot) / 2); g.stroke();
  g.lineWidth = 2; // the frame down to the castors, the handle
  g.beginPath(); g.moveTo(bx0 + dir * 4, bot); g.lineTo(bx0 + dir * 8, S - 10); g.lineTo(bx1 - dir * 10, S - 10); g.lineTo(bx1 - dir * 8, bot); g.stroke();
  g.beginPath(); g.moveTo(bx0, top); g.lineTo(hx, top - 8); g.stroke();
  g.fillStyle = '#c23a32';
  g.fillRect(hx - 3, top - 11, 6, 6);
  g.fillStyle = '#2a2c32';
  for (const xx of [bx0 + dir * 8, bx1 - dir * 10]) circle(g, xx, S - 5, 4);
  for (let k = 0; k < 4; k++) { // a few things in it
    g.fillStyle = pick(rng, FRUIT.concat(['#e8e2d2', '#3a78b8', '#c2453a']));
    g.fillRect(bx0 + dir * (10 + k * 12) - (dir < 0 ? 10 : 0), top - 6 + (k % 2) * 3, 10, 10);
  }
}
function grocery(g, rng) {
  backWall(g, '#f4f1ea', '#e2ddd2');
  pools(g, [32, 96, 160, 224], 14, '235,244,255', 0.25, 48); // (cool white strip lights)
  // a department band along the top of the wall: a coloured fascia with a blank lettering bar (no words)
  g.fillStyle = '#3f7a4a';
  g.fillRect(0, 6, S, 22);
  g.fillStyle = '#efe6cf';
  for (let x = 70, k = 0; k < 9; k++) { const w = 6 + rng() * 7; g.fillRect(x, 12, w, 10); x += w + 3; }
  // aisles of shelving running back: gondola ends piled with stock, an aisle marker hanging over each
  const stock = ['#c2453a', '#e0a63a', '#3a78b8', '#4f9a5a', '#e8e2d2', '#8a4f8f', '#d66a3a', '#2f4f6f', '#f0d04a', '#7a3a2a', '#d8d2c0'];
  for (const x0 of [6, 90, 174]) {
    g.fillStyle = '#6a6e76';
    g.fillRect(x0, 62, 76, 194);
    g.fillStyle = '#e9e6de';
    g.fillRect(x0 + 2, 64, 72, 6); // the gondola's header strip
    for (let k = 0; k < 5; k++) {
      const y = 96 + k * 30;
      g.fillStyle = '#b9bcc2';
      g.fillRect(x0 + 2, y, 72, 3);
      for (let x = x0 + 4; x < x0 + 70; ) {
        const can = rng() < 0.35, w = can ? 6 : 5 + rng() * 8, h = can ? 9 + rng() * 3 : 13 + rng() * 12;
        g.fillStyle = pick(rng, stock);
        if (can) rrect(g, x, y - h, w - 1, h, 2);
        else g.fillRect(x, y - h, w - 1, h);
        x += w;
      }
    }
    g.fillStyle = '#20324f'; // the aisle marker, hung on two wires
    g.fillRect(x0 + 20, 36, 36, 18);
    g.fillStyle = '#f2f2ee';
    g.fillRect(x0 + 26, 41, 24, 3);
    g.fillRect(x0 + 30, 47, 16, 2);
    g.fillStyle = '#5a5a60';
    g.fillRect(x0 + 24, 0, 1, 36);
    g.fillRect(x0 + 51, 0, 1, 36);
  }
  // a shopper with a cart in front of the shelves, then the produce stands across the front
  const px = 40 + rng() * 170, dir = px > 128 ? -1 : 1;
  cartSide(g, rng, px - dir * 6, dir);
  person(g, rng, px - dir * 14, 250, 1.7 * M);
  produceStand(g, rng, 0, 112, 0.62 * M);
  produceStand(g, rng, 146, 256, 0.62 * M);
}
/** The cut-out by the glass: two produce stands with a gap between, or flower buckets in place of one. */
function groceryFront(g, rng) {
  produceStand(g, rng, 8, 112, 0.82 * M);
  if (rng() < 0.5) produceStand(g, rng, 148, 248, 0.82 * M);
  else { // buckets of cut flowers on a stepped stand
    g.fillStyle = '#4a4a50';
    g.fillRect(148, S - 0.5 * M, 100, 0.5 * M);
    g.fillRect(160, S - 0.85 * M, 76, 0.35 * M);
    for (const [y, xs] of [[S - 0.85 * M, [170, 196, 222]], [S - 0.5 * M, [158, 184, 210, 236]]]) for (const x of xs) {
      g.fillStyle = '#2f3a44';
      g.fillRect(x - 8, y - 16, 16, 16); // the bucket
      g.strokeStyle = '#3f7a3a';
      g.lineWidth = 1.5;
      const bloom = pick(rng, ['#e8426a', '#f2c230', '#f07a2a', '#f6f0f4', '#b04ad0', '#e83a3a']);
      for (let k = -2; k <= 2; k++) {
        const tx = x + k * 3.5 + (rng() - 0.5) * 2, ty = y - 34 - rng() * 10;
        g.beginPath(); g.moveTo(x + k, y - 14); g.lineTo(tx, ty); g.stroke();
        g.fillStyle = bloom;
        circle(g, tx, ty, 3.4);
      }
    }
  }
}

/** A wide sign word: its letters in the middle `frac` of the strip, a frame just inside that part (the shader shows only it). */
function bannerWord(g, r, word, frac) {
  g.fillStyle = '#000';
  g.fillRect(r.x, r.y, r.w, r.h);
  const w = 506 * frac, x0 = r.x + 3 + (506 - w) / 2;
  g.strokeStyle = 'rgb(150,150,150)';
  g.lineWidth = 3;
  g.strokeRect(x0 + 5, r.y + 6, w - 10, r.h - 12);
  g.fillStyle = '#fff';
  g.font = `900 ${BANNER_FONT}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(word, x0 + w / 2, r.y + r.h / 2 + BANNER_FONT * 0.04, w - 2 * BANNER_PAD + 6);
}
