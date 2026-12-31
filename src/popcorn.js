// popcorn.js — two downtown popcorn shops, with striped awnings, a POPCORN sign, a picture of a blue
// popcorn tin, and a single-file queue of shoppers along the sidewalk.
//
//   • Loop:          the storefront on the south side of Jackson Blvd, just west of Plymouth Ct
//                    (the south-west corner of Jackson & Plymouth).
//   • Michigan Ave:  the storefront on the south side of Ontario St, midway between St Clair and
//                    Michigan Ave.
//
// The awning, its sign and the tin picture go into the merged city geometry (one draw call per colour,
// as usual). The queue is static low-poly people built from the shared person() figure (easter-eggs.js),
// merged per shop into one vertex-coloured mesh (vehicleMaterial, the same material as every crowd), so
// each queue is a single draw call. The queues are switched off outside normal business hours by the
// game's time-of-day hour (TimeOfDay.hour): open 9 am – 9 pm, gone at 3 am.
//
// Nothing here adds a collider: the people stand on the sidewalk between the shop wall and the kerb, so
// they never touch the road or the driving physics.
import * as THREE from 'three';
import { dropPageCopy } from './free-array.js';
import { PartBuilder } from './car.js';
import { vehicleMaterial } from './materials.js';
import { person, pickSkin, HAIR, OUTFITS } from './easter-eggs.js';
import { drapeY } from './terrain.js';
import { SLAB_H, mulberry32 } from './mapData.js';

export const OPEN_FROM = 9, OPEN_TO = 21; // normal business hours, on the Chicago clock

const SITES = [
  {
    id: 'loop',
    street: /\bjackson\b/i, // Jackson Blvd
    corner: /\bplymouth\b/i, // ... and the queue turns the corner onto Plymouth Ct
    near: [-230, 844], // the Jackson & Plymouth corner block (south-west)
    colors: ['#012f56', '#2f6fa4'], // Garrett's navy-and-blue stripes
  },
  {
    id: 'michigan',
    street: /\bontario\b/i, // Ontario St
    near: [230, -840], // midway between St Clair and Michigan, on the south side
    colors: ['#012f56', '#2f6fa4'], // the same navy-and-blue stripes
  },
];

// --- the POPCORN letters (0.62 wide × 1 high strokes, in metres of letter height) --------------------
const GLYPHS = {
  P: { rects: [[0, 0, 0.16, 1], [0, 0.84, 0.62, 1], [0.46, 0.56, 0.62, 0.84], [0, 0.44, 0.46, 0.56]] },
  O: { rects: [[0, 0, 0.16, 1], [0.46, 0, 0.62, 1], [0, 0.84, 0.46, 1], [0, 0, 0.46, 0.16]] },
  C: { rects: [[0, 0, 0.16, 1], [0, 0.84, 0.62, 1], [0, 0, 0.62, 0.16]] },
  R: { rects: [[0, 0, 0.16, 1], [0, 0.84, 0.62, 1], [0.46, 0.56, 0.62, 0.84], [0, 0.44, 0.46, 0.56], [0.3, 0, 0.46, 0.5]] },
  N: { rects: [[0, 0, 0.16, 1], [0.46, 0, 0.62, 1]], beams: [[0.08, 1, 0.54, 0]] }, // top-left down to bottom-right
};

/** Block lettering across the sign board: local +x along the wall, +z out to the street. */
function word(B, text, lum, at, out, baseY, h, rot, color) {
  const adv = 0.74, span = (text.length * adv - (adv - 0.62)) * h;
  let a = lum - span / 2;
  for (const ch of text) {
    const g = GLYPHS[ch];
    for (const [u0, v0, u1, v1] of g.rects ?? []) {
      const [x, z] = at(a + ((u0 + u1) / 2) * h, out);
      B.obox(x, baseY + ((v0 + v1) / 2) * h, z, (u1 - u0) * h, (v1 - v0) * h, 0.06, rot, color, { cast: false });
    }
    for (const [u0, v0, u1, v1] of g.beams ?? []) {
      const [x0, z0] = at(a + u0 * h, out);
      const [x1, z1] = at(a + u1 * h, out);
      B.beam(x0, baseY + v0 * h, z0, x1, baseY + v1 * h, z1, 0.13 * h, color, { depth: 0.06 });
    }
    a += adv * h;
  }
}

// --- the blue tin of popcorn, as a low-res pixel picture ----------------------------------------------
let tinTexture = null;
/** A 48×48 pixel-art blue popcorn tin with popcorn spilling out (nearest-sampled, so it stays chunky). */
function tinPictureTexture() {
  if (tinTexture) return tinTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  const px = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  px(0, 0, 48, 48, '#f2e6c8'); // cream board
  px(0, 0, 48, 3, '#d9c9a4');
  px(0, 45, 48, 3, '#d9c9a4');
  // popcorn behind and overflowing the tin
  const puffs = [
    [10, 4, 7, 6], [17, 2, 8, 7], [25, 5, 8, 6], [33, 3, 7, 6], [7, 9, 8, 6],
    [15, 9, 9, 7], [24, 10, 9, 6], [33, 8, 8, 6], [39, 12, 5, 5], [5, 15, 6, 5],
    [36, 20, 5, 5], [39, 26, 5, 4], [22, 14, 8, 4],
  ];
  for (const [x, y, w, h] of puffs) px(x, y, w, h, '#fdf4d8');
  for (const [x, y, w, h] of puffs) px(x, y + h - 2, w, 2, '#f0d08a'); // the buttery underside
  px(12, 7, 2, 2, '#fffdf0'); px(27, 5, 2, 2, '#fffdf0'); px(35, 15, 2, 2, '#fffdf0');
  // the tin: blue body, gold rims, a red band and a cream label
  px(11, 18, 26, 24, '#2c5aa8');
  px(11, 18, 3, 24, '#3d73c9'); // highlight down the left
  px(33, 18, 4, 24, '#1e3f7a'); // shade down the right
  px(9, 15, 30, 4, '#e0b44a'); // lid rim
  px(10, 14, 28, 2, '#c99a34');
  px(13, 16, 22, 2, '#8fbfe6'); // lid top
  px(11, 35, 26, 4, '#c23a34'); // red band near the foot
  px(16, 21, 16, 9, '#f6eed6'); // label
  px(18, 23, 12, 2, '#2c5aa8'); // label stripes
  px(18, 26, 8, 2, '#c23a34');
  px(20, 29, 4, 1, '#2c5aa8');
  px(11, 40, 26, 2, '#17315e'); // foot shadow
  px(14, 42, 20, 1, '#c9b48a'); // cast shadow on the board
  tinTexture = new THREE.CanvasTexture(c);
  tinTexture.magFilter = THREE.NearestFilter;
  tinTexture.minFilter = THREE.NearestFilter;
  tinTexture.generateMipmaps = false;
  tinTexture.colorSpace = THREE.SRGBColorSpace;
  return tinTexture;
}

let tinMaterial = null;
function tinPictureMaterial() {
  return (tinMaterial ??= new THREE.MeshBasicMaterial({ map: tinPictureTexture() }));
}

// --- placement helpers ---------------------------------------------------------------------------------
/** Nearest point on a named street to (px, pz): { x, z, tx, tz, w }. */
function nearestOnStreet(map, re, px, pz) {
  let best = null;
  for (const e of map.edges) {
    if (e.minor || e.closed || e.openBridge || !re.test(e.name ?? '')) continue;
    const pts = e.pts;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2));
      const x = ax + dx * t, z = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) { const L = Math.sqrt(L2) || 1; best = { d, x, z, tx: dx / L, tz: dz / L, w: e.w }; }
    }
  }
  return best;
}

/** From a street centreline point, find the kerb and the building wall out along (nx, nz). */
function probeOut(ctx, ox, oz, nx, nz) {
  let curb = Infinity, wall = Infinity;
  for (let d = 1; d <= 18; d += 0.2) {
    const x = ox + nx * d, z = oz + nz * d;
    if (curb === Infinity && ctx.surface.heightAt(x, z) >= SLAB_H - 0.02) curb = d;
    if (curb !== Infinity && ctx.insideBuilding(x, z, 0)) { wall = d; break; }
  }
  return { curb, wall };
}

/** Add one person() figure to a builder at (x, y, z), turned `yaw` (the figure's +z faces the yaw). */
function addPerson(pb, p, x, y, z, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (let i = 0; i < p.pos.length; i += 3) {
    const lx = p.pos[i], ly = p.pos[i + 1], lz = p.pos[i + 2];
    pb.pos.push(x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs);
    const nx = p.nrm[i], ny = p.nrm[i + 1], nz = p.nrm[i + 2];
    pb.nrm.push(nx * cs + nz * sn, ny, -nx * sn + nz * cs);
    pb.col.push(p.col[i], p.col[i + 1], p.col[i + 2]);
    pb.lamp.push(0);
  }
}

/** One shop: finds the wall, builds the awning + sign + tin picture, and returns its frame for the queue. */
function buildShop(ctx, site) {
  const { map, B } = ctx;
  const st = nearestOnStreet(map, site.street, site.near[0], site.near[1]);
  if (!st) return null;
  // the normal from the street towards the shop's side (south: +z)
  let bx = st.tz, bz = -st.tx;
  if (bz < 0) { bx = -bx; bz = -bz; }
  const { curb, wall } = probeOut(ctx, st.x, st.z, bx, bz);
  if (!isFinite(wall)) return null;
  const band = wall - curb; // the sidewalk, kerb to wall
  if (band < 2.2) return null;
  // the facade's own frame: local +x runs along the street, local +z out towards the street
  const nx = -bx, nz = -bz;
  const tx = nz, tz = -nx;
  const rot = Math.atan2(nx, nz);
  const wx = st.x + bx * wall, wz = st.z + bz * wall; // the foot of the wall
  const at = (a, out) => [wx + tx * a + nx * out, wz + tz * a + nz * out];
  const y0 = SLAB_H;

  // how far the facade runs either way along the wall
  let lo = 0, hi = 0;
  for (let s = 0.5; s <= 22; s += 0.5) {
    const [x, z] = at(-s, -0.3); // 0.3 m into the building, behind the wall
    if (ctx.insideBuilding(x, z, 0)) lo = -s; else break;
  }
  for (let s = 0.5; s <= 22; s += 0.5) {
    const [x, z] = at(s, -0.3);
    if (ctx.insideBuilding(x, z, 0)) hi = s; else break;
  }
  const w = Math.min(8.4, hi - lo - 0.9); // the shop's frontage
  if (w < 3.6) return null;
  const lum = (lo + hi) / 2;
  ctx.shopfronts?.take(at(lum - w / 2 - 0.6, 0), at(lum + w / 2 + 0.6, 0)); // (its front is its own: no shop front over it)
  const [stripeA, stripeB] = site.colors;
  const depth = Math.max(1.25, Math.min(2.05, band - 1.15)); // the awning, clear of the kerb
  const pitch = Math.atan2(0.42, depth);

  // --- the striped awning: sloped stripes, a striped valance, two iron arms -------------------------
  const n = Math.max(6, Math.round(w / 0.42)), sw = w / n;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, rot, 0, 'YXZ'));
  for (let k = 0; k < n; k++) {
    const a = lum - w / 2 + sw * (k + 0.5);
    const [x, z] = at(a, depth / 2);
    m.setPosition(x, y0 + 3.14, z);
    B.mbox(m, sw, 0.09, depth / Math.cos(pitch), k % 2 ? stripeB : stripeA);
    // the valance hanging off the front edge, in the same stripes
    const [vx, vz] = at(a, depth);
    B.obox(vx, y0 + 2.78, vz, sw, 0.34, 0.07, rot, k % 2 ? stripeB : stripeA, { cast: false });
  }
  for (const a of [-w / 2 + 0.55, w / 2 - 0.55]) { // iron arms from the wall up to the front corners
    const [x0, z0] = at(lum + a, 0.06), [x1, z1] = at(lum + a, depth - 0.08);
    B.beam(x0, y0 + 2.5, z0, x1, y0 + 2.95, z1, 0.055, '#2b2f38');
  }
  { // the valance trim and the head rail where the awning meets the wall
    const [vx, vz] = at(lum, depth);
    B.obox(vx, y0 + 2.59, vz, w, 0.05, 0.09, rot, '#efe9d8', { cast: false });
    const [hx, hz] = at(lum, 0.07);
    B.obox(hx, y0 + 3.42, hz, w, 0.16, 0.12, rot, '#2b2f38', { cast: false });
  }
  // --- the sign board: dark navy, a red line, and POPCORN in block letters -------------------------
  {
    const [x, z] = at(lum, 0.1);
    B.obox(x, y0 + 4.0, z, w + 0.5, 1.05, 0.16, rot, '#062a4d');
    B.obox(x, y0 + 3.5, z, w + 0.5, 0.06, 0.2, rot, '#e9e4d6', { cast: false });
    word(B, 'POPCORN', lum, at, 0.2, y0 + 3.68, 0.62, rot, '#fff2cf');
  }
  // --- the tin picture: a framed, low-res plate on the wall under the awning -------------------------
  const plateAt = lum + w / 2 - 1.25;
  {
    const [fx, fz] = at(plateAt, 0.08);
    B.obox(fx, y0 + 2.02, fz, 1.72, 1.72, 0.12, rot, '#2b3a32'); // frame, 0.02–0.14 out
    const [mx, mz] = at(plateAt, 0.15);
    B.obox(mx, y0 + 2.02, mz, 1.5, 1.5, 0.04, rot, '#efe6cf', { cast: false }); // cream mount, 0.13–0.17 out
  }
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.44), tinPictureMaterial());
  { const [px, pz] = at(plateAt, 0.19); plate.position.set(px, drapeY(px, y0 + 2.02, pz), pz); plate.rotation.y = rot; }
  plate.name = `popcorn-tin-${site.id}`;

  // keep street furniture (hydrants, news boxes) out of the shopfront and its queue
  const q0 = at(lum - w / 2 - 0.4, 0.3), q1 = at(lum + w / 2 + 0.4, 0.3);
  const q2 = at(lum + w / 2 + 0.4, band - 0.6), q3 = at(lum - w / 2 - 0.4, band - 0.6);
  ctx.keepClear.push({ poly: [q0, q1, q2, q3] });

  return { at, lum, w, lo, hi, band, y0, rot, plate, t: [tx, tz], n: [nx, nz] };
}

/**
 * A single-file queue of static people hugging the shop wall, merged into one mesh per shop. The line runs
 * from the shop to the end of the building; where that end is a street corner it turns the corner and
 * carries on along the side street.
 */
function buildQueue(ctx, site, shop, rng) {
  const { lum, w, lo, hi, t, n } = shop;
  const lat = 0.95; // close to the wall, single file
  const clear = (x, z) => ctx.surface.heightAt(x, z) >= SLAB_H - 0.02 && !ctx.insideBuilding(x, z, 0.3) && !ctx.world.hits(x, z, 0.3);
  const onLine = (a) => { const [x, z] = shop.at(a, lat); return clear(x, z); };
  const aHead = lum + w / 2 - 1.0; // the head of the queue, under the awning

  // which end of the building is on the corner street? (there the queue can turn the corner)
  const streetDist = (x, z) => {
    let best = Infinity;
    if (!site.corner) return best;
    for (const e of ctx.map.edges) {
      if (e.minor || e.closed || e.openBridge || !site.corner.test(e.name ?? '') || site.street.test(e.name ?? '')) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        best = Math.min(best, Math.hypot(x - ax - dx * s, z - az - dz * s));
      }
    }
    return best;
  };
  const ends = [lo, hi].map((a) => { const p = shop.at(a, lat); return { a, p, d: streetDist(p[0], p[1]) }; }).sort((p, q) => p.d - q.d);
  const corner = ends[0].d < 15 ? ends[0] : null;

  // the line as a polyline of world points: head first, then away down the wall
  const pts = [];
  const push = (p) => {
    if (!clear(p[0], p[1])) return false;
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.2) pts.push(p);
    return true;
  };
  pts.push(shop.at(aHead, lat));
  if (corner) {
    const dirA = Math.sign(corner.a - aHead) || -1; // along the wall towards the corner
    // the probe stops within half a metre of the real wall end: step on to the corner itself
    let endA = corner.a;
    for (let k = 0; k < 20; k++) {
      const a = endA + dirA * 0.1;
      const [ex, ez] = shop.at(a, -0.3);
      if (!ctx.insideBuilding(ex, ez, 0)) break;
      endA = a;
    }
    for (let s = 1; s <= 30; s += 1) {
      if (dirA * (endA - (aHead + dirA * s)) < 1.0) break; // stop a metre short of the corner
      if (!push(shop.at(aHead + dirA * s, lat))) break;
    }
    // the side street's wall face, and the building's own corner
    const C = shop.at(endA, 0);
    const ox = t[0] * dirA, oz = t[1] * dirA; // out along the side street
    const dx = -n[0], dz = -n[1]; // away from the shop's own street
    let wallD = 0;
    for (let d = 0; d <= 4; d += 0.05) {
      const x = C[0] + ox * d + dx * 1.5, z = C[1] + oz * d + dz * 1.5;
      if (ctx.insideBuilding(x, z, 0)) wallD = d;
    }
    const cx = C[0] + ox * wallD, cz = C[1] + oz * wallD;
    // round the corner on an arc, then on down the side street 0.95 m off its wall
    for (const f of [0.25, 0.5, 0.75]) {
      let vx = n[0] * (1 - f) + ox * f, vz = n[1] * (1 - f) + oz * f;
      const L = Math.hypot(vx, vz) || 1;
      push([cx + (vx / L) * lat, cz + (vz / L) * lat]);
    }
    for (let d = 0.6; d <= 12; d += 1) {
      const p = [cx + ox * lat + dx * (lat + d), cz + oz * lat + dz * (lat + d)];
      if (!push(p)) break;
    }
  } else {
    // mid-block: a straight line along the wall, the longer clear way
    let plus = 0, minus = 0;
    for (let s = 1; s <= 16; s++) { if (!onLine(aHead + s)) break; plus = s; }
    for (let s = 1; s <= 16; s++) { if (!onLine(aHead - s)) break; minus = s; }
    const dirA = plus >= minus ? 1 : -1;
    for (let s = 1; s <= 16; s++) { if (!push(shop.at(aHead + dirA * s, lat))) break; }
  }

  // one shopper every 0.98 m along the line
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 0.1) continue;
    segs.push({ x0, z0, x1, z1, L, s0: total });
    total += L;
  }
  const COATS = OUTFITS.filter((c) => c !== '#24242c' && c !== '#3a3b44'); // brighter coats read better at a distance
  const pb = new PartBuilder();
  let count = 0;
  for (let s = 0; s <= total; s += 0.98) {
    const g = segs.find((q) => s <= q.s0 + q.L) ?? segs[segs.length - 1];
    if (!g) break;
    const f = Math.min(1, (s - g.s0) / g.L);
    const x = g.x0 + (g.x1 - g.x0) * f, z = g.z0 + (g.z1 - g.z0) * f;
    const y = drapeY(x, ctx.surface.heightAt(x, z), z);
    if (!clear(x, z)) continue;
    // they face along the line towards the shop door (the head of the queue)
    const yaw = Math.atan2(g.x0 - g.x1, g.z0 - g.z1) + (rng() - 0.5) * 0.3;
    const p = person({
      coat: COATS[Math.floor(rng() * COATS.length)],
      legs: ['#3a3f55', '#5a4632', '#2b3350', '#4a4f60'][Math.floor(rng() * 4)],
      shoes: '#24222c',
      skin: pickSkin(rng),
      hair: HAIR[Math.floor(rng() * HAIR.length)],
      scale: 0.98 + rng() * 0.1,
    });
    addPerson(pb, p, x, y, z, yaw);
    count++;
  }
  const mesh = new THREE.Mesh(dropPageCopy(pb.build().geometry), vehicleMaterial());
  mesh.name = `popcorn-queue-${site.id}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return { mesh, count };
}

/** Build both shops. Returns { group, stats, update(hour) }. */
export function buildPopcornStands(ctx) {
  const group = new THREE.Group();
  group.name = 'popcorn-stands';
  const stats = { shops: 0, shoppers: 0 };
  for (const site of SITES) {
    const shop = buildShop(ctx, site);
    if (!shop) continue;
    group.add(shop.plate);
    const rng = mulberry32(site.id === 'loop' ? 5150 : 5151);
    const q = buildQueue(ctx, site, shop, rng);
    const queue = new THREE.Group();
    queue.name = `popcorn-queue-group-${site.id}`;
    queue.visible = false; // (hidden until the first business-hours frame, whatever hour the visit starts at)
    queue.add(q.mesh);
    group.add(queue);
    stats.shops++;
    stats.shoppers += q.count;
    site._queue = queue;
  }
  let open = false;
  return {
    group,
    stats,
    /** Business hours: show the queues from 9 am to 9 pm (gone at 3 am). */
    update(hour) {
      const on = hour >= OPEN_FROM && hour < OPEN_TO;
      if (on === open) return;
      open = on;
      for (const s of SITES) if (s._queue) s._queue.visible = on;
    },
  };
}
