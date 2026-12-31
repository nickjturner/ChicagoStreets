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
//     PHARMACY — for the big signs over the grocery stores (shopfronts.js), the same kind of mask;
//   • the department stores' row under that (the canvas is 1024 × 1536): two show-window backdrops (a winter night and
//     a toyland in December, tone-on-tone arches and display cubes the rest of the year), the cut-out of mannequins
//     that stands in front of them, and a look down a store's sales floor (racks, tables, an escalator, hanging
//     department boards, shoppers). Their plain greys take the window's own colour in the shader (shopTint), so one
//     backdrop serves a row of windows in different colours;
//   • the fine shops' row at the bottom (the canvas is 1024 × 1792): two back walls of lit shelves and two cut-outs of
//     dress forms and vases on plinths, for the Loop landmarks' shops (loop-kit.js shopFront);
//   • in the 128 px left over at row 3's right (beside the sign words): the Sullivan Center rotunda's cast iron over
//     its doors, a mask the shader shades in the iron's colour (just the arched transom and a pointed opening).
// Each room's side walls, floor and ceiling are flat colours (ROOMS); places to eat get a dark lower panel across the
// glass (wainscot / café curtain), painted by the shader. Quads say which picture by their facade style
// (builder.js shopQuad): 4 + 2 × tile + lit. Generic, unbranded: no names, no logos.
import * as THREE from 'three';
import { freeCanvasWhenUploaded } from './free-array.js';
import { mulberry32 } from './mapData.js';

export const ATLAS_W = 1024, ATLAS_H = 1792;
/**
 * Rooms (tile ids): 0–2 clothes shops (the shader varies them pane by pane), then the rest; 0–5 and the grocery (15,
 * in row 4: room 8 of ROOMS) have a cut-out. The department stores' (row 5): SHOW, a show window (room 9: one of two
 * backdrops pane by pane, its mannequins always in front), and FLOOR, a look onto the sales floor (room 10: a clothes
 * shop's or the denim shop's cut-out in front, its side walls lined with the clothes shop's rails).
 */
export const TILE = { APPAREL: 0, BOUTIQUE: 1, DENIM: 2, BOOTHS: 3, CAFE: 4, CLOSED: 5, GOODS: 6, BAR: 7, GROCERY: 15, SHOW: 20, FLOOR: 21, IRON: 22, FINE: 23 };
/** The cast iron's parts (a quad's facadeColor z): the screen over a door, or plain glass. */
export const IRON_PART = { SCREEN: 0, GLASS: 1 };
/** What the department stores' show windows are dressed for: set before the atlas is first painted (city.js). */
export const WINDOW_SEASON = { holidays: false };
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
/** A show window is shallower (a stage); a department store's sales floor runs well back. */
export const SHOW_DEPTH = 2.0, FINE_DEPTH = 2.2, FLOOR_DEPTH = 6.0;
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
  { wall: '#7c7c7c', floor: '#e6dfd2', ceil: '#3a3634', boards: 0 }, // show window (tile 20: its side walls take the backdrop's colour)
  { wall: '#ece9e2', floor: '#d8d3c8', ceil: '#f3f1eb', boards: 0 }, // sales floor (tile 21)
  { wall: '#8a6a4c', floor: '#7a5a40', ceil: '#d8c8a8', boards: 1 }, // fine shop (tile 23: one of two back walls, one of two cut-outs)
];

/**
 * A tile's cell on the canvas (px): back walls in rows 0–1, cut-outs in rows 2–3 under them, words at row 3's right;
 * row 4: the grocery's back wall and cut-out side by side, then the wide words stacked at its right; row 5: the show
 * window's two backdrops, its cut-out, the sales floor (`variant` picks the backdrop).
 */
export function tileRect(tile, cutout = false, variant = 0) {
  if (tile === TILE.IRON) return { x: 896, y: 768, w: 128, h: 256 };
  if (tile === TILE.FINE) return { x: (cutout ? 512 : 0) + variant * 256, y: 1536, w: 256, h: 256 };
  if (tile === TILE.SHOW) return { x: cutout ? 512 : variant * 256, y: 1280, w: 256, h: 256 };
  if (tile === TILE.FLOOR) return { x: 768, y: 1280, w: 256, h: 256 };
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
    const xmas = WINDOW_SEASON.holidays;
    cell(tileRect(TILE.SHOW, false, 0), xmas ? showWinter : showArches, 6101);
    cell(tileRect(TILE.SHOW, false, 1), xmas ? showToyland : showCubes, 6203);
    cell(tileRect(TILE.SHOW, true), xmas ? showFrontWinter : showFront, 6307);
    cell(tileRect(TILE.FLOOR), salesFloor, 6409);
    cell(tileRect(TILE.IRON), castIron, 6511);
    [fineShelves, fineNiches].forEach((paint, i) => cell(tileRect(TILE.FINE, false, i), paint, 6607 + i * 97));
    [fineFrontForms, fineFrontVases].forEach((paint, i) => cell(tileRect(TILE.FINE, true, i), paint, 6803 + i * 89));
  } catch {
    return (atlas = standIn()); // (a canvas stub that can't paint)
  }
  atlas = freeCanvasWhenUploaded(new THREE.CanvasTexture(cv));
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
/** A display mannequin on a low plinth: pale head, an outfit (coat or dress; `coat` picks its colour), a stand. */
function mannequin(g, rng, x, foot, dress = false, coat = null) {
  const u = M / 10, outfit = coat ?? pick(rng, CLOTH), base = foot - 1.2 * u;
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

// --- the department stores (row 5) --------------------------------------------------------------------------------
// Plain greys (R = G = B, between ~#40 and ~#b0) are the backdrop: the shader paints them in the window's own colour
// at their brightness (#7c7c7c = the colour itself). Everything else — props, whites, the store — is kept off grey.
const BACKDROP = '#7c7c7c';
const XMAS_GREEN = '#2f6b3c', XMAS_RED = '#cc2a32', XMAS_GOLD = '#e8b84a';

/** A show window's backdrop: the window's colour, darker up top, a spot of light in the middle; the low white stage. */
function showBackdrop(g) {
  const w = g.createLinearGradient(0, 0, 0, S);
  w.addColorStop(0, '#585858');
  w.addColorStop(0.6, BACKDROP);
  w.addColorStop(1, '#6c6c6c');
  g.fillStyle = w;
  g.fillRect(0, 0, S, S);
  const p = g.createRadialGradient(128, 140, 10, 128, 140, 128);
  p.addColorStop(0, 'rgba(170,170,170,0.95)');
  p.addColorStop(1, 'rgba(170,170,170,0)');
  g.fillStyle = p;
  g.fillRect(0, 0, S, S);
}
function stage(g) {
  g.fillStyle = '#efe8dc';
  g.fillRect(0, S - 16, S, 16);
  g.fillStyle = '#d6cdbd';
  g.fillRect(0, S - 16, S, 3);
}
/** A six-armed snowflake. */
function flake(g, x, y, r) {
  g.strokeStyle = '#f6f8fc';
  g.lineWidth = Math.max(1.5, r / 5);
  g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3, c = Math.cos(a) * r, s = Math.sin(a) * r;
    g.beginPath(); g.moveTo(x - c, y - s); g.lineTo(x + c, y + s); g.stroke();
    for (const e of [-1, 1]) { // a little V on each arm
      const bx = x + c * 0.6 * e, by = y + s * 0.6 * e, t = a + Math.PI / 2;
      g.beginPath(); g.moveTo(bx + Math.cos(t) * r * 0.25, by + Math.sin(t) * r * 0.25); g.lineTo(x + c * 0.8 * e, y + s * 0.8 * e);
      g.lineTo(bx - Math.cos(t) * r * 0.25, by - Math.sin(t) * r * 0.25); g.stroke();
    }
  }
}
/** A decorated tree, `h` px tall, standing at (x, base). */
function xmasTree(g, rng, x, base, h) {
  g.fillStyle = '#5a3a24';
  g.fillRect(x - 5, base - h * 0.1, 10, h * 0.1);
  const tiers = 4;
  for (let k = 0; k < tiers; k++) {
    const y1 = base - h * 0.08 - k * h * 0.2, y0 = y1 - h * 0.36, hw = h * (0.38 - k * 0.075);
    g.fillStyle = k % 2 ? '#3a7a46' : XMAS_GREEN;
    g.beginPath(); g.moveTo(x - hw, y1); g.lineTo(x + hw, y1); g.lineTo(x, y0); g.closePath(); g.fill();
    for (let b = 0; b < 4 - k * 0.6; b++) { // baubles along the tier's hem
      g.fillStyle = pick(rng, [XMAS_RED, XMAS_GOLD, '#f4f0e6', '#4a7ad0']);
      circle(g, x - hw * 0.8 + (b + 0.5) * ((hw * 1.6) / Math.max(1, 4 - k * 0.6)), y1 - 4 - rng() * 6, 3.2);
    }
  }
  g.fillStyle = XMAS_GOLD; // the star
  g.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 4 : 10; g.lineTo(x + Math.cos(a) * r, base - h * 0.98 + Math.sin(a) * r); }
  g.closePath(); g.fill();
}
/** Wrapped presents in a heap from x, on `base`. */
function presents(g, rng, x, base, n) {
  for (let k = 0; k < n; k++) {
    const w = 22 + rng() * 16, h = 16 + rng() * 14, px = x + k * 26 - (k === 2 ? 40 : 0), py = base - (k === 2 ? 26 : 0);
    const [box, ribbon] = pick(rng, [[XMAS_RED, XMAS_GOLD], [XMAS_GREEN, XMAS_RED], [XMAS_GOLD, XMAS_RED], ['#f2ede2', XMAS_GREEN], ['#3a5aa8', '#f2ede2']]);
    g.fillStyle = box;
    g.fillRect(px, py - h, w, h);
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(px + w - 5, py - h, 5, h);
    g.fillStyle = ribbon;
    g.fillRect(px + w / 2 - 2, py - h, 4, h);
    g.fillRect(px, py - h / 2 - 2, w, 4);
    g.beginPath(); g.ellipse(px + w / 2 - 5, py - h - 3, 5, 3, -0.5, 0, Math.PI * 2); g.ellipse(px + w / 2 + 5, py - h - 3, 5, 3, 0.5, 0, Math.PI * 2); g.fill();
  }
}

// the backdrops in December: a winter night, a toyland
function showWinter(g, rng) {
  showBackdrop(g);
  g.fillStyle = '#f6f1de';
  circle(g, 52, 44, 17); // the moon
  for (let k = 0; k < 10; k++) flake(g, 14 + rng() * 228, 12 + rng() * 120, 5 + rng() * 9);
  g.fillStyle = '#f2f5fa'; // snowy hills
  g.beginPath(); g.moveTo(0, 206); g.quadraticCurveTo(72, 168, 142, 200); g.quadraticCurveTo(204, 228, 256, 190); g.lineTo(256, 256); g.lineTo(0, 256); g.closePath(); g.fill();
  for (const [x, h] of [[96, 52], [124, 40]]) { // little snowy firs on the hill
    g.fillStyle = '#2a5a36';
    g.beginPath(); g.moveTo(x - h * 0.3, 196); g.lineTo(x + h * 0.3, 196); g.lineTo(x, 196 - h); g.closePath(); g.fill();
    g.fillStyle = '#f2f5fa';
    g.beginPath(); g.moveTo(x - h * 0.12, 196 - h * 0.6); g.lineTo(x + h * 0.12, 196 - h * 0.6); g.lineTo(x, 196 - h); g.closePath(); g.fill();
  }
  xmasTree(g, rng, 200, 240, 160);
  presents(g, rng, 22, 240, 3);
  stage(g);
}
function showToyland(g, rng) {
  showBackdrop(g);
  // garland swags along the top, lights on them
  for (let k = 0; k < 3; k++) {
    const x0 = k * 86 - 4, x1 = x0 + 92;
    g.strokeStyle = XMAS_GREEN;
    g.lineWidth = 9;
    g.beginPath(); g.moveTo(x0, 10); g.quadraticCurveTo((x0 + x1) / 2, 46, x1, 10); g.stroke();
    for (let t = 0.1; t < 1; t += 0.16) {
      const x = (1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * ((x0 + x1) / 2) + t * t * x1, y = (1 - t) * (1 - t) * 10 + 2 * t * (1 - t) * 46 + t * t * 10;
      g.fillStyle = pick(rng, ['#ffd86a', '#ff6a5a', '#7ad0ff', '#fff4d0']);
      circle(g, x, y + 4, 2.6);
    }
  }
  // a wreath with its bow
  g.strokeStyle = XMAS_GREEN;
  g.lineWidth = 14;
  g.beginPath(); g.arc(128, 98, 30, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#3f8a4c';
  g.lineWidth = 4;
  g.beginPath(); g.arc(128, 98, 34, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 9; k++) { g.fillStyle = XMAS_RED; const a = (k / 9) * Math.PI * 2; circle(g, 128 + Math.cos(a) * 30, 98 + Math.sin(a) * 30, 2.6); }
  g.fillStyle = XMAS_RED;
  g.beginPath(); g.moveTo(128, 128); g.lineTo(112, 120); g.lineTo(112, 136); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(128, 128); g.lineTo(144, 120); g.lineTo(144, 136); g.closePath(); g.fill();
  g.fillRect(124, 128, 8, 22);
  // a nutcracker soldier at the left
  const nx = 46, nb = 240;
  g.fillStyle = '#1c1c24'; g.fillRect(nx - 9, nb - 12, 8, 12); g.fillRect(nx + 1, nb - 12, 8, 12); // boots
  g.fillStyle = '#f2ede2'; g.fillRect(nx - 9, nb - 40, 8, 28); g.fillRect(nx + 1, nb - 40, 8, 28); // breeches
  g.fillStyle = XMAS_RED; g.fillRect(nx - 12, nb - 78, 24, 40); // coat
  g.fillStyle = XMAS_GOLD; g.fillRect(nx - 12, nb - 46, 24, 4); for (let y = nb - 72; y < nb - 48; y += 7) circle(g, nx, y, 1.8);
  g.fillStyle = XMAS_RED; g.fillRect(nx - 17, nb - 76, 5, 26); g.fillRect(nx + 12, nb - 76, 5, 26); // arms
  g.fillStyle = '#f0d2b0'; g.fillRect(nx - 9, nb - 96, 18, 18); // face
  g.fillStyle = '#f6f4ee'; g.fillRect(nx - 9, nb - 84, 18, 8); // beard
  g.fillStyle = '#1c1c24'; g.fillRect(nx - 10, nb - 120, 20, 24); // tall hat
  g.fillStyle = XMAS_GOLD; g.fillRect(nx - 10, nb - 100, 20, 3); g.fillRect(nx - 3, nb - 116, 6, 8);
  // a toy train along the stage
  const ty = 240;
  for (const [x0, w, c] of [[150, 34, '#2a5aa8'], [188, 28, XMAS_GREEN], [220, 30, XMAS_RED]]) {
    g.fillStyle = c; g.fillRect(x0, ty - 22, w, 16);
    g.fillStyle = '#1c1c24'; circle(g, x0 + 7, ty - 4, 4); circle(g, x0 + w - 7, ty - 4, 4);
  }
  g.fillStyle = XMAS_RED; g.fillRect(222, ty - 40, 14, 18); // the engine's cab
  g.fillStyle = '#1c1c24'; g.fillRect(156, ty - 34, 8, 12); // its stack
  presents(g, rng, 92, 240, 2);
  stage(g);
}
// the backdrops the rest of the year: tone-on-tone arches with a vase on a plinth, display cubes under big discs
function showArches(g, rng) {
  showBackdrop(g);
  for (const [x, w] of [[16, 64], [96, 64], [176, 64]]) {
    g.fillStyle = '#929292';
    g.beginPath(); g.moveTo(x, S); g.lineTo(x, 96); g.arc(x + w / 2, 96, w / 2, Math.PI, 0); g.lineTo(x + w, S); g.closePath(); g.fill();
    g.fillStyle = '#686868';
    g.beginPath(); g.moveTo(x + 8, S); g.lineTo(x + 8, 100); g.arc(x + w / 2, 100, w / 2 - 8, Math.PI, 0); g.lineTo(x + w - 8, S); g.closePath(); g.fill();
  }
  g.fillStyle = '#ece6da'; // a plinth with a vase of flowers
  g.fillRect(112, 196, 32, 60);
  g.fillStyle = '#d8cfbe';
  g.fillRect(138, 196, 6, 60);
  g.fillStyle = '#2f4a5a';
  g.beginPath(); g.moveTo(120, 196); g.lineTo(136, 196); g.lineTo(140, 176); g.lineTo(116, 176); g.closePath(); g.fill();
  g.strokeStyle = '#4a7a3a';
  g.lineWidth = 1.5;
  for (let k = -3; k <= 3; k++) {
    const tx = 128 + k * 7, ty = 132 + Math.abs(k) * 6;
    g.beginPath(); g.moveTo(128, 178); g.lineTo(tx, ty); g.stroke();
    g.fillStyle = pick(rng, ['#f2f0ea', '#f0b8c8', '#e8d26a', '#f6f0f4']);
    circle(g, tx, ty, 5);
  }
  stage(g);
}
function showCubes(g, rng) {
  showBackdrop(g);
  g.fillStyle = '#969696';
  circle(g, 70, 84, 52);
  g.fillStyle = '#626262';
  circle(g, 192, 60, 34);
  const bags = ['#7a3b2a', '#2a2a30', '#c9a46a', '#8a2a3a', '#f0ebe2', '#3b4a6b', '#c86a3a'];
  for (const [x, y, w, h] of [[24, 196, 58, 60], [86, 220, 48, 36], [164, 176, 54, 80], [204, 222, 44, 34]]) {
    g.fillStyle = '#efe9df';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#d8cfbe';
    g.fillRect(x + w - 6, y, 6, h);
    if (rng() < 0.6) { // a bag on it
      g.fillStyle = pick(rng, bags);
      g.beginPath(); g.moveTo(x + w / 2 - 12, y); g.lineTo(x + w / 2 + 12, y); g.lineTo(x + w / 2 + 9, y - 20); g.lineTo(x + w / 2 - 9, y - 20); g.closePath(); g.fill();
      g.strokeStyle = g.fillStyle; g.lineWidth = 2;
      g.beginPath(); g.arc(x + w / 2, y - 20, 6, Math.PI, 0); g.stroke();
    } else for (const sx of [-10, 4]) { g.fillStyle = pick(rng, bags); g.fillRect(x + w / 2 + sx, y - 7, 12, 7); } // shoes
  }
  stage(g);
}
// the mannequins in front: a dress, a coat and a suit the rest of the year; winter coats, scarves and hats in December
function showFront(g, rng) {
  mannequin(g, rng, 46, 256, true);
  mannequin(g, rng, 128, 256);
  mannequin(g, rng, 210, 256, rng() < 0.5);
}
function showFrontWinter(g, rng) {
  for (const [x, bags] of [[54, false], [128, true], [204, false]]) {
    mannequin(g, rng, x, 256, false, pick(rng, ['#b8863a', XMAS_RED, '#e8e0d0', '#2a3a5a', '#3a3a40', '#5a2a3a']));
    const u = M / 10, top = 256 - 1.2 * u - 14 * u;
    g.fillStyle = pick(rng, [XMAS_RED, XMAS_GREEN, '#f2ede2', XMAS_GOLD]); // a scarf, its end hanging
    g.fillRect(x - 1.9 * u, top + 0.1 * u, 3.8 * u, 1.1 * u);
    g.fillRect(x + 0.5 * u, top + 0.8 * u, 1 * u, 3.2 * u);
    g.fillStyle = pick(rng, [XMAS_RED, '#f2ede2', XMAS_GREEN, '#3a3a40']); // a knit hat with its bobble
    g.beginPath(); g.arc(x, 256 - 1.2 * u - 15.6 * u, 0.95 * u, Math.PI, 0); g.fill();
    circle(g, x, 256 - 1.2 * u - 16.7 * u, 0.45 * u);
    if (bags) for (const [dx, c] of [[-3.2, XMAS_RED], [2.6, '#f2ede2']]) { // shopping bags in each hand
      g.fillStyle = c;
      g.fillRect(x + dx * u - 1.1 * u, top + 4.8 * u, 2.2 * u, 2.6 * u);
      g.strokeStyle = c; g.lineWidth = 1.2;
      g.beginPath(); g.arc(x + dx * u, top + 4.8 * u, 0.7 * u, Math.PI, 0); g.stroke();
    }
  }
  presents(g, rng, 82, 256, 1);
  presents(g, rng, 160, 256, 1);
}

/**
 * The sales floor beyond the room, in perspective: the room's back wall stands 9 m in front of the eye, which is
 * 1.6 m up; things beyond it shrink towards the vanishing point. Light ceiling panels in rows, the far wall's
 * department band, columns, racks of clothes down the left, tables of folded stacks and an escalator to the right,
 * hanging department boards (their grey takes the window's colour) and shoppers.
 */
function salesFloor(g, rng) {
  const PX = 62, EYE = 1.6, VIEW = 9, HZ = S - EYE * PX; // (px a metre at the back wall, where the floor meets it)
  const sc = (z) => VIEW / (VIEW + z);
  const P = (x, y, z) => [128 + x * PX * sc(z), HZ - (y - EYE) * PX * sc(z)];
  const quad = (a, b, c, d, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.lineTo(...d); g.closePath(); g.fill(); };
  const FAR = 26, CEIL = 4.2;
  // ceiling, far wall, floor
  const [, cy] = P(0, CEIL, FAR), [, fy] = P(0, 0, FAR);
  let gr = g.createLinearGradient(0, 0, 0, cy);
  gr.addColorStop(0, '#f6f4ee'); gr.addColorStop(1, '#e2ddd2');
  g.fillStyle = gr; g.fillRect(0, 0, S, cy);
  g.fillStyle = '#ebe6dc'; g.fillRect(0, cy, S, fy - cy);
  gr = g.createLinearGradient(0, fy, 0, S);
  gr.addColorStop(0, '#d2ccbf'); gr.addColorStop(1, '#e8e3d8');
  g.fillStyle = gr; g.fillRect(0, fy, S, S - fy);
  g.strokeStyle = 'rgba(150,138,118,0.28)'; // floor tiles running back
  g.lineWidth = 1;
  for (let x = -12; x <= 12; x += 1.2) { const a = P(x, 0, 0), b = P(x, 0, FAR); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
  for (let z = 0; z < FAR; z += 1.2) { const a = P(-14, 0, z), b = P(14, 0, z); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
  // the far wall: its department band (blank lettering) over shelves of stock
  const [bx0, by0] = P(-12, 3.6, FAR), [bx1, by1] = P(12, 2.9, FAR);
  g.fillStyle = BACKDROP; g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  g.fillStyle = '#f6f3ec';
  for (let x = -9; x < 9; x += 3.2) { const [lx, ly] = P(x, 3.35, FAR), [rx] = P(x + 1.6 + rng(), 3.35, FAR); g.fillRect(lx, ly - 1, rx - lx, 2); }
  const stock = ['#c2453a', '#e0a63a', '#3a78b8', '#4f9a5a', '#8a4f8f', '#d66a3a', '#2f4f6f', '#e8e2d2'];
  for (let x = -12; x < 12; x += 0.35) { const [lx, ly] = P(x, 2.2, FAR), [, ly2] = P(x, 0.2, FAR); g.fillStyle = pick(rng, stock); g.fillRect(lx, ly, 1.6, ly2 - ly); }
  // ceiling light panels in rows
  for (let z = 22; z >= 0.5; z -= 3) for (const x of [-5.5, -1.5, 2.5, 6.5]) quad(P(x, CEIL, z), P(x + 1.4, CEIL, z), P(x + 1.4, CEIL, z + 0.7), P(x, CEIL, z + 0.7), '#fffef8');
  // from the back forward: columns, racks, tables, the escalator, boards, shoppers
  const things = [];
  for (const z of [6, 16]) for (const x of [-3.8, 4.2]) things.push({ z, draw: () => quad(P(x - 0.35, 0, z), P(x + 0.35, 0, z), P(x + 0.35, CEIL, z), P(x - 0.35, CEIL, z), '#f1ede5') });
  for (const z of [2, 5.5, 9, 13, 18]) things.push({ z, draw: () => { // a rail of clothes, side-on
    const [ax, ay] = P(-7.2, 1.45, z), [bx] = P(-2.4, 1.45, z), k = sc(z);
    g.fillStyle = '#6a625a'; g.fillRect(ax, ay - 1, bx - ax, Math.max(1, 2 * k));
    for (let x = ax + 2 * k; x < bx - 3 * k; x += 6 * k + rng() * 3 * k) { g.fillStyle = pick(rng, CLOTH); g.fillRect(x, ay + 1, Math.max(1.5, 6 * k), (46 + rng() * 20) * k); }
    const [, fy0] = P(0, 0, z); g.fillStyle = '#6a625a'; g.fillRect(ax, ay, Math.max(1, 1.5 * k), fy0 - ay); g.fillRect(bx - 1.5 * k, ay, Math.max(1, 1.5 * k), fy0 - ay);
  } });
  for (const z of [3.5, 10]) things.push({ z, draw: () => { // a table of folded stacks
    const [ax, ay] = P(2.2, 0.8, z), [bx] = P(4.4, 0.8, z), [, fy0] = P(0, 0, z), k = sc(z);
    g.fillStyle = '#8a6f56'; g.fillRect(ax, ay, bx - ax, Math.max(2, 5 * k));
    g.fillRect(ax + 2 * k, ay, 3 * k, fy0 - ay); g.fillRect(bx - 5 * k, ay, 3 * k, fy0 - ay);
    stacks(g, rng, ax + 2 * k, bx - 2 * k, ay, 16 * k);
  } });
  things.push({ z: 7, draw: () => { // the escalator up through the ceiling, glass sides and black handrails
    const lo = 7, hi = 14, x0 = 5.2, x1 = 6.6;
    quad(P(x0, 0, lo), P(x1, 0, lo), P(x1, CEIL, hi), P(x0, CEIL, hi), '#5a606c');
    g.strokeStyle = 'rgba(210,216,224,0.55)'; g.lineWidth = 1;
    for (let t = 0.05; t < 1; t += 0.07) { const a = P(x0, CEIL * t, lo + (hi - lo) * t), b = P(x1, CEIL * t, lo + (hi - lo) * t); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    for (const x of [x0, x1]) {
      quad(P(x, 0, lo), P(x, 0.95, lo), P(x, CEIL + 0.95, hi), P(x, CEIL, hi), 'rgba(196,214,222,0.45)');
      g.strokeStyle = '#1c1e24'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(...P(x, 0.95, lo)); g.lineTo(...P(x, CEIL + 0.95, hi)); g.stroke();
    }
  } });
  for (const [x, z] of [[-4.5, 4], [3.2, 8.5], [-1, 14]]) things.push({ z, draw: () => { // a department board on its wires
    const [ax, ay] = P(x, 3.6, z), [bx, by] = P(x + 2.2, 3.0, z), [, ty] = P(0, CEIL, z);
    g.fillStyle = '#5a5650'; g.fillRect(ax + 3, ty, 1, ay - ty); g.fillRect(bx - 4, ty, 1, ay - ty);
    g.fillStyle = BACKDROP; g.fillRect(ax, ay, bx - ax, by - ay);
    g.fillStyle = '#f6f3ec'; g.fillRect(ax + (bx - ax) * 0.18, (ay + by) / 2 - 1, (bx - ax) * 0.64, Math.max(1.5, (by - ay) * 0.22));
  } });
  for (const [x, z] of [[-1.2, 3], [1.6, 7.5], [-3, 11], [0.6, 15]]) things.push({ z, draw: () => { const [px, py] = P(x, 0, z); person(g, rng, px, py, 1.7 * PX * sc(z)); } });
  things.sort((a, b) => b.z - a.z).forEach((t) => t.draw());
}

/**
 * The Sullivan Center rotunda's cast iron (128 × 256 px), a mask the shader shades in the iron's colour: red = the
 * iron (118 = its own colour), green = an opening (glass). Only the big shapes over a door: in the lower 192 px
 * (~2 × 3 m) the round-arched transom and a pointed opening over it; the top 64 px are plain.
 */
function castIron(g) {
  g.fillStyle = 'rgb(118,0,0)';
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = 'rgb(0,255,0)';
  g.beginPath(); g.moveTo(18, 256); g.lineTo(18, 214); g.arc(64, 214, 46, Math.PI, 0); g.lineTo(110, 256); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(46, 150); g.lineTo(46, 118); g.quadraticCurveTo(46, 100, 64, 86); g.quadraticCurveTo(82, 100, 82, 118); g.lineTo(82, 150); g.closePath(); g.fill();
}

// --- the fine shops (the Loop landmarks'): walnut and cream, lit shelves, dress forms and vases on plinths ----------------
const FINE_GOODS = ['#8e4a3c', '#c9a862', '#4d6a80', '#6d4a5c', '#ddd5bf', '#5f7f66', '#b07a50', '#2f3a4e'];
function vase(g, x, foot, h, c) {
  g.fillStyle = c;
  g.beginPath(); g.ellipse(x, foot - h * 0.4, h * 0.3, h * 0.4, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(x - h * 0.1, foot - h, h * 0.2, h * 0.3);
  g.fillRect(x - h * 0.17, foot - h, h * 0.34, h * 0.07);
  g.fillRect(x - h * 0.16, foot - h * 0.05, h * 0.32, h * 0.05);
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.beginPath(); g.ellipse(x - h * 0.12, foot - h * 0.45, h * 0.05, h * 0.2, 0, 0, Math.PI * 2); g.fill();
}
function handbag(g, x, foot, w, c) {
  g.strokeStyle = c; g.lineWidth = 2;
  g.beginPath(); g.arc(x, foot - w * 0.7, w * 0.27, Math.PI, 0); g.stroke();
  g.fillStyle = c;
  g.beginPath(); g.moveTo(x - w / 2, foot); g.lineTo(x + w / 2, foot); g.lineTo(x + w * 0.4, foot - w * 0.7); g.lineTo(x - w * 0.4, foot - w * 0.7); g.closePath(); g.fill();
  g.fillStyle = '#e0c078'; g.fillRect(x - 2, foot - w * 0.48, 4, 3);
}
/** Things on a shelf from x0 to x1, standing on y: vases, bags, boxes, books, well spaced. */
function fineShelf(g, rng, x0, x1, y) {
  for (let x = x0 + 9; x < x1 - 6; x += 19 + rng() * 5) {
    const k = rng(), c = pick(rng, FINE_GOODS);
    if (k < 0.4) vase(g, x, y, 17 + rng() * 8, c);
    else if (k < 0.7) handbag(g, x, y, 15, c);
    else { g.fillStyle = c; g.fillRect(x - 7, y - 7, 14, 7); g.fillStyle = pick(rng, FINE_GOODS); g.fillRect(x - 5, y - 12, 10, 5); }
  }
}
/** Back wall 1: walnut panelling, three bays of lit shelves. */
function fineShelves(g, rng) {
  backWall(g, '#8a6a4c', '#6e5038');
  g.fillStyle = '#5a4030';
  g.fillRect(0, 30, S, 6); g.fillRect(0, 214, S, 42);
  for (const x0 of [10, 92, 174]) {
    const n = g.createLinearGradient(0, 44, 0, 210);
    n.addColorStop(0, '#f8e4b8');
    n.addColorStop(1, '#c8a878');
    g.fillStyle = n;
    g.fillRect(x0, 44, 72, 166);
    for (const y of [92, 132, 172, 208]) { fineShelf(g, rng, x0, x0 + 72, y); g.fillStyle = '#5a4030'; g.fillRect(x0, y, 72, 3); }
  }
  pools(g, [46, 128, 210], 30, '255,226,176', 0.3, 50);
}
/** Back wall 2: cream panels, a round-headed niche of shelves between gilt-framed mirrors and curtains. */
function fineNiches(g, rng) {
  backWall(g, '#d8c8ac', '#bda888');
  g.fillStyle = '#8a7256'; g.fillRect(0, 226, S, 30);
  g.fillStyle = '#6a4a34';
  g.beginPath(); g.moveTo(74, 214); g.lineTo(74, 92); g.arc(128, 92, 54, Math.PI, 0); g.lineTo(182, 214); g.closePath(); g.fill();
  const n = g.createLinearGradient(0, 44, 0, 210);
  n.addColorStop(0, '#fbe8c0');
  n.addColorStop(1, '#d0b080');
  g.fillStyle = n;
  g.beginPath(); g.moveTo(80, 210); g.lineTo(80, 92); g.arc(128, 92, 48, Math.PI, 0); g.lineTo(176, 210); g.closePath(); g.fill();
  for (const y of [94, 132, 170, 208]) { fineShelf(g, rng, 82, 174, y); g.fillStyle = '#6a4a34'; g.fillRect(80, y, 96, 3); }
  for (const x of [36, 220]) { // the mirrors
    g.fillStyle = '#c39a52'; g.beginPath(); g.ellipse(x, 116, 22, 40, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b8c4c8'; g.beginPath(); g.ellipse(x, 116, 17, 35, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7a5a40'; g.fillRect(x - 24, 184, 48, 4); // a console under each
    g.fillRect(x - 21, 188, 4, 60); g.fillRect(x + 17, 188, 4, 60);
    vase(g, x, 184, 22, pick(rng, FINE_GOODS));
  }
  pools(g, [36, 128, 220], 30, '255,226,176', 0.26, 50);
}
function plinth(g, x, w, top) {
  g.fillStyle = '#e4dac4'; g.fillRect(x - w / 2, top, w, S - top);
  g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + w / 2 - 6, top, 6, S - top);
  g.fillStyle = '#f4ecda'; g.fillRect(x - w / 2 - 2, top, w + 4, 4);
}
/** A dress form on a brass stand, in a gown to the plinth or a fitted jacket. */
function dressForm(g, x, foot, c, gown) {
  g.fillStyle = '#b08a48'; g.fillRect(x - 1.5, foot - 40, 3, 40); g.fillRect(x - 10, foot - 3, 20, 3);
  g.fillStyle = c;
  g.beginPath(); g.moveTo(x - 12, foot - 98); g.quadraticCurveTo(x, foot - 90, x + 12, foot - 98);
  g.quadraticCurveTo(x + 15, foot - 82, x + 8, foot - 66);
  if (gown) { g.quadraticCurveTo(x + 14, foot - 40, x + 25, foot - 4); g.quadraticCurveTo(x, foot + 1, x - 25, foot - 4); g.quadraticCurveTo(x - 14, foot - 40, x - 8, foot - 66); }
  else { g.lineTo(x + 16, foot - 38); g.lineTo(x - 16, foot - 38); g.lineTo(x - 8, foot - 66); }
  g.quadraticCurveTo(x - 15, foot - 82, x - 12, foot - 98); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.16)'; // a fold down one side
  g.beginPath(); g.moveTo(x + 4, foot - 66); g.lineTo(x + 8, foot - 66); g.lineTo(x + (gown ? 20 : 14), foot - (gown ? 4 : 38)); g.lineTo(x + (gown ? 10 : 8), foot - (gown ? 3 : 38)); g.closePath(); g.fill();
  g.fillStyle = '#d8b878'; g.fillRect(x - 8, foot - 68, 16, 3); // a belt
  g.fillStyle = '#ece2cc'; g.fillRect(x - 3, foot - 106, 6, 12); circle(g, x, foot - 109, 4.5);
}
function fineFrontForms(g) {
  plinth(g, 72, 56, 218); dressForm(g, 72, 218, '#8e3a40', true);
  plinth(g, 134, 30, 196); vase(g, 134, 196, 34, '#4d6a80');
  plinth(g, 192, 48, 218); dressForm(g, 192, 218, '#2f3a4e', false);
}
function fineFrontVases(g) {
  plinth(g, 66, 34, 192); handbag(g, 66, 192, 30, '#8a5a34');
  plinth(g, 128, 60, 218); dressForm(g, 128, 218, '#4f7466', true);
  plinth(g, 194, 36, 200); vase(g, 194, 200, 42, '#c9a862');
}
