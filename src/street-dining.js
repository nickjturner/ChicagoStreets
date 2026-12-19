// street-dining.js — eating out of doors, Chicago style, all instanced (one draw call per kind of piece
// per ~260 m chunk, so off-screen chunks are culled):
//   • Year-round: compact sidewalk cafés along the Financial District's LaSalle, Adams, Monroe and Jackson
//     sidewalks — two or three little round bistro tables with chairs against the building under a canvas
//     awning off its wall (muted, striped or plain), low planters at the ends, a stanchion rope along the
//     walkway side.
//   • May–September (Chicago calendar): summer patios all along the Riverwalk — tables under colourful
//     umbrellas, planters, bar counters with stools, and strings of warm bulbs on poles over the patios.
//   • May–September: the 400 block of N Clark St (Kinzie → Hubbard) is closed for street dining — barricades
//     and planters across both ends, tables and umbrellas on the asphalt, strings of lights across the
//     street. The block's edges are marked closed, so traffic routes round it.
// Diners sit at most tables and on the bar stools (instanced bodies + heads), and near any of it you hear
// the chatter of a busy patio (chatterLevel → the audio's proximity cue).
// Bulbs are lamp-tagged vertex colours (they glow after dark like every lamp); everything else is plain
// flat-shaded toon. No lights. Preview another month with ?month=7.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { vehicleMaterial } from './materials.js';
import { drapeY } from './terrain.js';
import { SLAB_H, inRing, inPoly, mulberry32 } from './mapData.js';
import { Polyline } from './path.js';
import { SUMMER, WINTER } from './calendar.js';
import { RW_Y } from './riverwalk.js';
import { OUTFITS, pickSkin } from './easter-eggs.js';
import { AWNINGS, CREAM } from './shopfronts.js';
import { stationFront } from './south-loop.js';

export const UMBRELLAS = ['#e8505b', '#f2c94c', '#3fa7d6', '#f08a4b', '#3fae6b', '#f4f2ec'];

// --- the kit ------------------------------------------------------------------------------------------
/** Push a three.js geometry into a PartBuilder (flat facets) at `matrix`, coloured, optionally lamp-tagged. */
export function pushGeo(pb, geo, matrix, color, lamp = 0) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    pb.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    pb.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    pb.col.push(c.r, c.g, c.b);
    pb.lamp.push(lamp);
  }
  g.dispose();
}
const M4 = (x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
const CYL = (seg = 8) => new THREE.CylinderGeometry(1, 1, 1, seg);

/**
 * Instanced pieces gathered by kind and ~260 m chunk; build() makes one InstancedMesh per kind per chunk
 * (shared vertex-coloured toon material; a per-instance colour tints the white parts, e.g. umbrellas).
 */
export class InstanceKit {
  constructor(name, chunk = 260) {
    this.name = name;
    this.chunk = chunk;
    this.kinds = {};
    this._q = new THREE.Quaternion();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** A kind of piece. `far` + `detail`: a plain stand-in drawn once the piece's detail (`detail` m across: the
   *  lettering on a sign) is under a pixel (draw-distance.js). */
  define(id, geometry, { shadow = true, far = null, detail = 0 } = {}) {
    this.kinds[id] = { geometry, shadow, far, detail, items: [] };
    return this;
  }

  /** An instance at world (x, y, z), turned `rot` about Y, optionally scaled / tinted. */
  add(id, x, y, z, rot = 0, { scale = null, color = null } = {}) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this._q.setFromAxisAngle(this._up, rot), scale ? new THREE.Vector3(...scale) : new THREE.Vector3(1, 1, 1));
    this.kinds[id].items.push({ x, z, m, color });
  }

  /** An instance with its own matrix (e.g. a wire segment stretched between two points). */
  addMatrix(id, m, color = null) {
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    this.kinds[id].items.push({ x: p.x, z: p.z, m, color });
  }

  count() { return Object.values(this.kinds).reduce((s, k) => s + k.items.length, 0); }

  build(ctx) {
    const mat = vehicleMaterial(), c = new THREE.Color(), meshes = [];
    for (const [id, kind] of Object.entries(this.kinds)) {
      const chunks = new Map();
      for (const it of kind.items) {
        const key = `${Math.floor(it.x / this.chunk)},${Math.floor(it.z / this.chunk)}`;
        (chunks.get(key) ?? chunks.set(key, []).get(key)).push(it);
      }
      // draw-distance.js: not drawn once under a pixel, nor past the fog below the eye. Its size: the biggest
      // piece as placed (some are stretched: wires), or never cut for size if it has lamps that glow after dark
      const lamp = kind.geometry.getAttribute('lamp');
      const glows = !!lamp && lamp.array.some((v) => v > 0);
      if (!kind.geometry.boundingSphere) kind.geometry.computeBoundingSphere();
      const feat = glows ? Infinity : 2 * kind.geometry.boundingSphere.radius * Math.max(...kind.items.map((it) => it.m.getMaxScaleOnAxis()));
      for (const list of chunks.values()) {
        for (const [geometry, lod] of [[kind.geometry, kind.far ? { detailMax: kind.detail } : {}], ...(kind.far ? [[kind.far, { detailMin: kind.detail }]] : [])]) {
          const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
          list.forEach((it, i) => {
            mesh.setMatrixAt(i, it.m);
            if (it.color) mesh.setColorAt(i, c.set(it.color));
            else if (list.some((q) => q.color)) mesh.setColorAt(i, c.set('#ffffff'));
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = kind.shadow;
          mesh.receiveShadow = true;
          mesh.name = `${this.name}-${id}${lod.detailMin ? '-far' : ''}`;
          mesh.userData.far = { feat, low: true, ...lod };
          (ctx.dynamic ??= []).push(mesh);
          meshes.push(mesh);
        }
      }
    }
    return meshes;
  }
}

// --- the pieces (local: floor at y 0, +z forward) ----------------------------------------------------------
/** A round bistro table with a chair either side (along local x); `pole` = an umbrella pole through it. */
function bistroSet({ top = '#f2efe6', metal = '#2b3a32', chair = '#2b3a32', pole = false } = {}) {
  const pb = new PartBuilder();
  pushGeo(pb, CYL(10), M4(0, 0.74, 0, 0.36, 0.04, 0.36), top);
  pushGeo(pb, CYL(6), M4(0, 0.37, 0, 0.04, 0.72, 0.04), metal);
  pushGeo(pb, CYL(8), M4(0, 0.02, 0, 0.22, 0.04, 0.22), metal);
  for (const s of [-1, 1]) {
    const x = s * 0.62;
    pb.box(x, 0.45, 0, 0.4, 0.05, 0.4, chair); // seat
    pb.box(x + s * 0.19, 0.7, 0, 0.04, 0.46, 0.38, chair); // back, away from the table
    for (const dz of [-0.16, 0.16]) for (const dx of [-0.16, 0.16]) pb.box(x + dx, 0.22, dz, 0.035, 0.44, 0.035, metal);
  }
  if (pole) pb.box(0, 1.3, 0, 0.05, 2.6, 0.05, '#d9d6cf');
  return pb.build().geometry;
}
/** An umbrella canopy (white: the instance colour paints it), centred over a table. */
function canopy() {
  const pb = new PartBuilder();
  pushGeo(pb, new THREE.ConeGeometry(1, 1, 8), M4(0, 2.55, 0, 1.35, 0.5, 1.35), '#ffffff');
  pushGeo(pb, CYL(8), M4(0, 2.27, 0, 1.3, 0.08, 1.3), '#ffffff'); // valance
  return pb.build().geometry;
}
function planter({ w = 1.1, d = 0.45, h = 0.5, box = '#5b4a3a' } = {}) {
  const pb = new PartBuilder();
  pb.box(0, h / 2, 0, w, h, d, box);
  pb.box(0, h + 0.12, 0, w - 0.1, 0.24, d - 0.08, WINTER ? '#46663a' : '#4f7f36');
  if (WINTER) pb.box(0, h + 0.27, 0, w - 0.12, 0.08, d - 0.1, '#f1f3f8'); // a cap of snow
  else for (const [x, c] of [[-w * 0.3, '#e85a7a'], [0, '#f2c94c'], [w * 0.28, '#f4f2ec']]) pb.box(x, h + 0.28, 0, 0.14, 0.1, 0.14, c);
  return pb.build().geometry;
}
/** A 1.6 m run of stanchions: two black posts with a maroon rope between (local z). */
function stanchions() {
  const pb = new PartBuilder();
  for (const z of [-0.8, 0.8]) {
    pushGeo(pb, CYL(8), M4(0, 0.02, z, 0.16, 0.04, 0.16), '#22242a');
    pb.box(0, 0.45, z, 0.05, 0.9, 0.05, '#22242a');
    pb.box(0, 0.92, z, 0.08, 0.05, 0.08, '#c9a35a');
  }
  pb.box(0, 0.78, 0, 0.035, 0.035, 1.6, '#7a1f2a');
  return pb.build().geometry;
}
/** A bar counter (along local x) with three stools on its customer side (+z). */
function counter() {
  const pb = new PartBuilder();
  pb.box(0, 0.52, 0, 2.8, 1.04, 0.6, '#8a5a36');
  pb.box(0, 1.07, 0.04, 3.0, 0.06, 0.78, '#ece4d2');
  pb.box(0, 0.6, -0.31, 2.6, 0.6, 0.02, '#6a4229');
  for (const x of [-0.9, 0, 0.9]) {
    pushGeo(pb, CYL(8), M4(x, 0.74, 0.62, 0.18, 0.06, 0.18), '#2f3340');
    pb.box(x, 0.37, 0.62, 0.05, 0.72, 0.05, '#2f3340');
  }
  return pb.build().geometry;
}
function lightPole(h = 3.8) {
  const pb = new PartBuilder();
  pb.box(0, h / 2, 0, 0.09, h, 0.09, '#2f3340');
  pb.box(0, h + 0.04, 0, 0.16, 0.08, 0.16, '#2f3340');
  pb.box(0, 0.06, 0, 0.3, 0.12, 0.3, '#2f3340');
  return pb.build().geometry;
}
function bulb() {
  const pb = new PartBuilder();
  pushGeo(pb, new THREE.IcosahedronGeometry(0.11, 0), M4(0, 0, 0), '#ffe7a8', LAMP.head);
  return pb.build().geometry;
}
/** A unit wire along local +z (0 → 1); stretched per instance. */
function wire() {
  const pb = new PartBuilder();
  pb.box(0, 0, 0.5, 0.025, 0.025, 1, '#2a2b32');
  return pb.build().geometry;
}
/** A seated diner, facing +z (white: the instance colour is their shirt), hips on a 0.47 m seat at the origin. */
function diner() {
  const pb = new PartBuilder();
  pb.box(0, 0.74, -0.03, 0.4, 0.52, 0.25, '#ffffff'); // torso
  pb.box(0, 0.52, 0.2, 0.36, 0.14, 0.44, '#ffffff'); // thighs
  pb.box(0, 0.25, 0.42, 0.3, 0.46, 0.12, '#ffffff'); // shins
  for (const s of [-1, 1]) pb.box(s * 0.24, 0.8, 0.12, 0.1, 0.12, 0.34, '#ffffff'); // forearms on the table
  return pb.build().geometry;
}
function dinerHead() {
  const pb = new PartBuilder();
  pb.box(0, 1.15, -0.02, 0.26, 0.28, 0.25, '#ffffff');
  return pb.build().geometry;
}

/** A CPD-style sawhorse barricade, 2.4 m wide (along local x): striped board on A-frame legs. */
function sawhorse() {
  const pb = new PartBuilder();
  for (let k = 0; k < 6; k++) pb.box(-1.0 + k * 0.4, 0.95, 0, 0.4, 0.28, 0.05, k % 2 ? '#f4f4f0' : '#2a5ac8');
  for (const x of [-1.05, 1.05]) for (const z of [-0.28, 0.28]) pb.box(x, 0.45, z * 0.6, 0.06, 0.95, 0.06, '#8a6a48');
  pb.box(0, 0.4, 0, 2.2, 0.05, 0.05, '#8a6a48');
  return pb.build().geometry;
}

/** A sagging string of bulbs from a to b ([x, y, z] world): wire segments + a bulb every ~1.1 m. */
function stringLights(kit, a, b, sag = 0.55) {
  const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(3, Math.round(L / 1.1));
  const pt = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  let prev = pt(0);
  const zA = new THREE.Vector3(), xA = new THREE.Vector3(), yA = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 1; i <= n; i++) {
    const p = pt(i / n);
    const dx = p[0] - prev[0], dy = p[1] - prev[1], dz = p[2] - prev[2], len = Math.hypot(dx, dy, dz);
    // the unit wire's +z aimed from prev to p and stretched to the gap
    zA.set(dx, dy, dz).normalize();
    xA.crossVectors(up, zA).normalize();
    yA.crossVectors(zA, xA);
    const m = new THREE.Matrix4().makeBasis(xA, yA, zA.multiplyScalar(len)).setPosition(prev[0], prev[1], prev[2]);
    kit.addMatrix('wire', m);
    if (i < n) kit.add('bulb', p[0], p[1] - 0.12, p[2]);
    prev = p;
  }
}

// --- the places -------------------------------------------------------------------------------------------
export function buildStreetDining(ctx) {
  const kit = new InstanceKit('dining', 420); // (sparse pieces: bigger chunks, fewer draw calls)
  kit.define('setGreen', bistroSet())
    .define('setRattan', bistroSet({ chair: '#b07a48', metal: '#3a3b40', top: '#e9e4d8' }))
    .define('setUmbrella', bistroSet({ chair: '#3a4a6a', metal: '#2f3340', top: '#f4f2ec', pole: true }))
    .define('canopy', canopy())
    .define('planter', planter())
    .define('bigPlanter', planter({ w: 1.8, d: 0.8, h: 0.75, box: '#b9b2a4' }))
    .define('stanchions', stanchions())
    .define('counter', counter())
    .define('pole', lightPole())
    .define('poleTall', lightPole(5.2))
    .define('bulb', bulb(), { shadow: false })
    .define('wire', wire(), { shadow: false })
    .define('sawhorse', sawhorse())
    .define('diner', diner())
    .define('dinerHead', dinerHead());
  kit.rng = mulberry32(9191);
  kit.chatter = ctx.chatter ?? []; // { x, z, r0, r1, size }: full volume inside r0, silent past r1, size 0…1 = how big the crowd is (shared: the park cafe, Printer's Row)
  const stats = { cafes: financialCafes(ctx, kit) };
  stats.cafeAwnings = ctx.cafeAwnings; // (every café: wall-mounted, or on posts where there's no wall behind)
  stats.cafeFronts = ctx.cafeFronts; // (the cafés whose wall became their restaurant's front: shopfronts.js)
  if (SUMMER) {
    stats.riverwalkPatios = riverwalkPatios(ctx, kit);
    stats.clarkStreet = clarkStreet(ctx, kit);
  }
  stats.stationBar = stationBar(ctx, kit); // (last: its diners draw after everyone else's)
  stats.diners = kit.kinds.diner.items.length;
  stats.pieces = kit.count();
  stats.meshes = kit.build(ctx).length;
  const spots = kit.chatter;
  return {
    stats,
    /**
     * How loud the patio chatter is for a listener at (x, z): 0…1 (kept under the music cues' ducking).
     * A small café's handful of tables is quieter than a whole closed block of them.
     */
    chatterLevel(x, z) {
      let k = 0, size = 0;
      for (const c of spots) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < c.r1) {
          const q = Math.min(1, (c.r1 - d) / (c.r1 - c.r0));
          if (q > k) { k = q; size = c.size ?? 0.5; }
        }
      }
      return 0.6 * k * k * (0.62 + 0.38 * size);
    },
    /**
     * How big the crowd at (x, z) is: 0 (nobody) … 1 (a packed square). The crowd cue uses it to pick how
     * many voices talk and how far its layers carry, so a big crowd has more layers than a small café.
     */
    chatterSize(x, z) {
      let best = 0, size = 0;
      for (const c of spots) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d >= c.r1) continue;
        const q = Math.min(1, (c.r1 - d) / (c.r1 - c.r0));
        if (q > best) { best = q; size = c.size ?? 0.5; }
      }
      return size * (0.5 + 0.5 * best); // the edge of a crowd is thinner than the middle of it
    },
  };
}

/** Diners on a table set's chairs (most of them taken), facing the table. Set at (x, y, z) turned `rot`. */
function seatDiners(kit, x, y, z, rot, p = 0.68) {
  const rng = kit.rng, cs = Math.cos(rot), sn = Math.sin(rot);
  for (const s of [-1, 1]) {
    if (rng() > p) continue;
    const lx = s * 0.68, dx = x + lx * cs, dz = z - lx * sn, yaw = rot - s * Math.PI / 2 + (rng() - 0.5) * 0.3;
    kit.add('diner', dx, y, dz, yaw, { color: OUTFITS[Math.floor(rng() * OUTFITS.length)] });
    kit.add('dinerHead', dx, y, dz, yaw, { color: pickSkin(rng) });
  }
}

/** Year-round sidewalk cafés in the Financial District (the Loop west of Dearborn, south of Madison). */
function financialCafes(ctx, kit) {
  const { map, world, surface } = ctx;
  const loop = map.elevated?.corners;
  if (!loop) return 0;
  const rng = mulberry32(6060), awnRng = mulberry32(6061); // (the awnings draw apart: the cafés stay where they were)
  const inFD = (x, z) => inRing(x, z, loop) && x < -250 && z > 380;
  const STREETS = /\b(LaSalle|Adams|Monroe|Jackson)\b/;
  const walk = (x, z) => surface.heightAt(x, z) >= SLAB_H - 0.01 && !world.hits(x, z, 0.3);
  const placed = [], t = {};
  let awnings = 0, fronts = 0;
  for (const e of map.edges) {
    if (e.minor || e.closed || !STREETS.test(e.name ?? '') || ctx.decks?.byEdge?.get(e)) continue;
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const pl = new Polyline(e.pts.flat());
    for (let s = (A.clear ?? 8) + 12; s < e.len - (N.clear ?? 8) - 12; s += 23) {
      pl.sample(s, t);
      if (!inFD(t.x, t.z)) continue;
      for (const side of [-1, 1]) {
        const nx = -t.dz * side, nz = t.dx * side; // out from the street towards the buildings
        const curb = map.curbAt?.(e, side, t.x, t.z) ?? e.w / 2; // (behind a parking bay where there is one)
        let d = curb + 0.6;
        while (d < curb + 14 && walk(t.x + nx * d, t.z + nz * d)) d += 0.25;
        if (d - curb < 4.6 || d >= curb + 14) continue; // narrow sidewalk (or no building line): leave it to the walkers
        const line = d - 1.1; // the tables, 1.1 m off the building
        const n = 2 + (rng() < 0.45 ? 1 : 0), span = (n - 1) * 1.95;
        const at = (a, l) => [t.x + t.dx * a + nx * l, t.z + t.dz * a + nz * l];
        const cx = t.x + nx * line, cz = t.z + nz * line;
        if (placed.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < 28)) continue;
        if ((map.subway ?? []).some((q) => Math.hypot(q.x - cx, q.z - cz) < 10) || (ctx.busStops ?? []).some((q) => Math.hypot(q.x - cx, q.z - cz) < 10)) continue;
        const spots = [];
        for (let i = 0; i < n; i++) spots.push(at(-span / 2 + i * 1.95, line));
        const ends = [at(-span / 2 - 1.55, line), at(span / 2 + 1.55, line)];
        if (![...spots, ...ends].every(([x, z]) => ctx.onSidewalk(x, z, 0.8))) continue;
        if (rng() < 0.15) continue; // not quite every block front
        placed.push([cx, cz]);
        const rot = Math.atan2(-t.dz, t.dx); // chairs (local x) along the street
        const kind = rng() < 0.5 ? 'setGreen' : 'setRattan';
        for (const [x, z] of spots) { const r = rot + (rng() - 0.5) * 0.25; kit.add(kind, x, drapeY(x, SLAB_H, z), z, r); seatDiners(kit, x, drapeY(x, SLAB_H, z), z, r); world.addCircle(x, z, 0.85); }
        kit.chatter.push({ x: cx, z: cz, r0: 10, r1: 45, size: 0.3 }); // a few café tables: a small crowd
        for (const [x, z] of ends) { kit.add('planter', x, drapeY(x, SLAB_H, z), z, rot + Math.PI / 2); world.addCircle(x, z, 0.6); }
        // a stanchion rope along the walkway side of the tables
        const runs = Math.max(1, Math.round((span + 2.2) / 1.6));
        for (let k = 0; k < runs; k++) {
          const [x, z] = at(-((runs - 1) * 1.6) / 2 + k * 1.6, line - 1.05);
          kit.add('stanchions', x, drapeY(x, SLAB_H, z), z, Math.atan2(t.dx, t.dz));
        }
        const a0 = at(-span / 2 - 2.2, line - 1.3), a1 = at(span / 2 + 2.2, line - 1.3), b1 = at(span / 2 + 2.2, line + 1.0), b0 = at(-span / 2 - 2.2, line + 1.0);
        ctx.keepClear.push({ poly: [a0, a1, b1, b0] }); // no hydrants, news boxes or lamps in the café
        // an awning over the tables (user, 2026-12-12), clear of the kerb: off the building's wall, or on posts of its
        // own where the café backs onto a plaza. Against a wall, that front becomes the café the tables belong to
        // (shopfronts.js: its window, door and blade sign, under this awning)
        const wall = d + 0.25, depth = Math.min(2.6, wall - curb - 1.5);
        const posts = !ctx.insideBuilding(...at(0, wall + 0.7), 0);
        cafeAwning(ctx.B, at, Math.atan2(-nx, -nz), span + 3.4, wall, depth, awnRng, posts);
        if (!posts && ctx.shopfronts?.cafe({ x: at(0, wall)[0], z: at(0, wall)[1], nx: -nx, nz: -nz, w: span + 3.4 })) fronts++;
        awnings++;
      }
    }
  }
  ctx.cafeAwnings = awnings;
  ctx.cafeFronts = fronts;
  return placed.length;
}

/**
 * The bar in Dearborn Station's east bay on Polk (user, 2026-12-19: where South Loop Medical's entrance was — that moved
 * to the west bay) and its patio on the wide sidewalk out front: a row of tables under the bar's awning against the
 * wall, a second row toward the street (under umbrellas May–September), planters at the corners and a rope along the
 * walkway side with a gap to walk in. The wall becomes the bar (shopfronts.js: windows onto it, a door, the BAR sign).
 */
function stationBar(ctx, kit) {
  const { map, world } = ctx;
  const ds = map.landmarks?.find((l) => l.kind === 'dearborn');
  const w = stationFront(ds)?.east;
  if (!w) return 0;
  const rng = mulberry32(1885);
  const { ax, az, tx, tz, nx, nz, L } = w;
  const at = (a, l) => [ax + tx * a + nx * l, az + tz * a + nz * l]; // a along the wall, l out from it
  const a0 = 0.6, a1 = L - 0.6, ac = (a0 + a1) / 2;
  const STEP = 2.3, n = Math.max(2, Math.floor((a1 - a0 - 2.2) / STEP) + 1), half = ((n - 1) * STEP) / 2 + 1.3;
  const rot = Math.atan2(-tz, tx); // chairs (local x) along the wall
  const ROW1 = 1.25, ROW2 = 3.55, FENCE = 4.85;
  const umbrella = AWNINGS[Math.floor(rng() * AWNINGS.length)];
  let tables = 0;
  const table = (kind, a, l) => {
    const [x, z] = at(a, l);
    if (!ctx.onSidewalk(x, z, 0.8)) return;
    const r = rot + (rng() - 0.5) * 0.2, y = drapeY(x, SLAB_H, z);
    kit.add(kind, x, y, z, r);
    if (kind === 'setUmbrella') kit.add('canopy', x, y, z, rng() * 6.28, { color: umbrella });
    seatDiners(kit, x, y, z, r, 0.75);
    world.addCircle(x, z, 0.85);
    tables++;
  };
  for (let i = 0; i < n; i++) table('setRattan', ac - ((n - 1) * STEP) / 2 + i * STEP, ROW1);
  for (let i = 0; i < n - 1; i++) table(SUMMER ? 'setUmbrella' : 'setGreen', ac - ((n - 2) * STEP) / 2 + i * STEP, ROW2);
  if (!tables) return 0;
  for (const s of [-1, 1]) for (const l of [ROW1 + 0.2, FENCE]) { // planters at the patio's corners
    const [x, z] = at(ac + s * (half + 0.3), l);
    if (!ctx.onSidewalk(x, z, 0.5)) continue;
    kit.add('planter', x, drapeY(x, SLAB_H, z), z, rot + Math.PI / 2);
    world.addCircle(x, z, 0.6);
  }
  const runs = Math.max(2, Math.round((2 * half - 1) / 1.6)), gap = Math.floor(runs / 2); // the rope, open in the middle
  for (let k = 0; k < runs; k++) {
    if (k === gap) continue;
    const [x, z] = at(ac - ((runs - 1) * 1.6) / 2 + k * 1.6, FENCE);
    kit.add('stanchions', x, drapeY(x, SLAB_H, z), z, Math.atan2(tx, tz));
  }
  cafeAwning(ctx.B, (a, l) => at(ac + a, -l), Math.atan2(nx, nz), 2 * half - 0.4, 0, 2.6, rng); // (the wall at l = 0)
  ctx.keepClear.push({ poly: [at(ac - half - 1.2, 0), at(ac + half + 1.2, 0), at(ac + half + 1.2, FENCE + 0.7), at(ac - half - 1.2, FENCE + 0.7)] }); // no hydrants or news boxes on the patio
  const [cx, cz] = at(ac, 2.4);
  kit.chatter.push({ x: cx, z: cz, r0: 12, r1: 50, size: 0.45 }); // a bar's patio: a livelier crowd than a café's
  ctx.shopfronts?.wall({ id: 148261314, H: ds.H ?? 13, ax, az, bx: w.bx, bz: w.bz, nx, nz }, 'bar', { a0, a1, cafe: true });
  return tables;
}

// muted canvas (user: shop awnings too colourful) in the shop fronts' colours — navy, burgundy, dark green, charcoal —
// striped on cream or plain
const CAFE_AWNINGS = [...AWNINGS.map((c) => [c, CREAM]), ...AWNINGS.map((c) => [c])];
/**
 * A café awning off a building wall into the merged city geometry: canvas stripes sloping out and down from a head
 * rail, a valance along the front, two iron arms. `at(a, l)` = world [x, z] `a` along the street and `l` out from
 * its centreline; the wall is at l = `wall`, the awning reaches `depth` toward the street; `rot` faces the street.
 */
function cafeAwning(B, at, rot, w, wall, depth, rng, posts = false) {
  const y0 = SLAB_H, hi = 3.3, lo = 2.78, pitch = Math.atan2(hi - lo, depth);
  const cols = CAFE_AWNINGS[Math.floor(rng() * CAFE_AWNINGS.length)];
  const n = Math.max(4, Math.round(w / 0.5)), sw = w / n;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, rot, 0, 'YXZ'));
  for (let k = 0; k < n; k++) {
    const a = -w / 2 + sw * (k + 0.5), col = cols[k % cols.length];
    const [x, z] = at(a, wall - depth / 2);
    m.setPosition(x, y0 + (hi + lo) / 2, z);
    B.mbox(m, sw + 0.002, 0.07, depth / Math.cos(pitch), col);
    const [vx, vz] = at(a, wall - depth);
    B.obox(vx, y0 + lo - 0.14, vz, sw + 0.002, 0.3, 0.05, rot, col, { cast: false }); // the valance
  }
  for (const a of [-w / 2 + 0.4, w / 2 - 0.4]) {
    if (posts) { // freestanding: a slim post under each corner
      for (const [l, h] of [[wall - 0.12, hi], [wall - depth + 0.1, lo]]) { const [px, pz] = at(a, l); B.box(px - 0.04, y0, pz - 0.04, px + 0.04, y0 + h, pz + 0.04, '#2b2f38'); }
      continue;
    }
    const [x0, z0] = at(a, wall - 0.05), [x1, z1] = at(a, wall - depth + 0.12); // iron arms from the wall out to the front corners
    B.beam(x0, y0 + 2.35, z0, x1, y0 + lo - 0.02, z1, 0.05, '#2b2f38');
  }
  const [hx, hz] = at(0, wall - 0.06);
  B.obox(hx, y0 + hi + 0.05, hz, w + 0.1, 0.16, 0.12, rot, '#2b2f38', { cast: false }); // the head rail
}

/** Summer patios along the Riverwalk: tables under umbrellas, planters, bar counters, strings of lights. */
function riverwalkPatios(ctx, kit) {
  const R = ctx.riverwalk;
  if (!R) return 0;
  const { walls, polys, rooms, underBridge } = R;
  const rng = mulberry32(7714);
  const inRw = (x, z) => polys.some((p) => inPoly(x, z, p));
  const nearRoom = (x, z) => rooms.some((r) => Math.abs(x - r.x) < Math.max(10, r.half) + 7 && Math.abs(z - r.z) < 28);
  const docks = ctx.taxiDocks ?? [];
  let n = 0, carry = 10;
  for (const w of walls) {
    if ((w.az + w.bz) / 2 > -60) continue; // the Main Branch only (not the lakefront promenade)
    for (let s = carry; s < w.L - 7; s += 27) {
      const at = (a, l) => [w.ax + w.ux * (s + a) + w.nx * l, w.az + w.uz * (s + a) + w.nz * l];
      // the promenade is ~8 m from wall to water: wall furniture to 3 m, patios 3.4–6.2 m, light poles at 7.2 m
      const ok = [-7.2, -3.3, 0, 3.3, 7.2].every((a) => [3.4, 4.8, 6.2, 7.5].every((l) => {
        const [x, z] = at(a, l);
        return inRw(x, z) && !underBridge(x, z) && !nearRoom(x, z) && !docks.some((d) => Math.hypot(d.x - x, d.z - z) < 12);
      }));
      if (!ok) continue;
      n++;
      const rot = Math.atan2(w.nx, w.nz), y = (x, z, h = 0) => drapeY(x, RW_Y + h, z); // local +z out across the promenade
      const bar = n % 3 === 0;
      for (const a of [-3.3, 0, 3.3]) {
        if (bar && a === 0) continue;
        const [x, z] = at(a, 4.9), r = rot + Math.PI / 2 + (rng() - 0.5) * 0.3;
        kit.add('setUmbrella', x, y(x, z), z, r); // chairs along the promenade
        seatDiners(kit, x, y(x, z), z, r, 0.72);
        kit.add('canopy', x, y(x, z), z, rng() * 6.28, { color: UMBRELLAS[Math.floor(rng() * UMBRELLAS.length)] });
      }
      if (bar) {
        const [x, z] = at(0, 3.75);
        kit.add('counter', x, y(x, z), z, rot);
        for (const sx of [-0.9, 0, 0.9]) { // drinkers on the stools, facing the bar
          if (rng() < 0.4) continue;
          const lx = sx, lz = 0.62, px = x + lx * Math.cos(rot) + lz * Math.sin(rot), pz = z - lx * Math.sin(rot) + lz * Math.cos(rot);
          kit.add('diner', px, y(px, pz) + 0.3, pz, rot + Math.PI, { color: OUTFITS[Math.floor(rng() * OUTFITS.length)] });
          kit.add('dinerHead', px, y(px, pz) + 0.3, pz, rot + Math.PI, { color: pickSkin(rng) });
        }
      }
      { const [x, z] = at(0, 4.9); kit.chatter.push({ x, z, r0: 12, r1: 50, size: bar ? 0.6 : 0.4 }); } // a patio, busier with a bar
      for (const a of [-6.2, 6.2]) { const [x, z] = at(a, 4.9); kit.add('planter', x, y(x, z), z, rot); }
      // warm bulbs: a pole at each end on the water side, strung to each other and back to the wall top
      const p0 = at(-7.2, 7.2), p1 = at(7.2, 7.2);
      for (const [x, z] of [p0, p1]) kit.add('pole', x, y(x, z), z);
      const top = (p) => [p[0], y(p[0], p[1], 3.75), p[1]];
      stringLights(kit, top(p0), top(p1), 0.5);
      for (const [p, a] of [[p0, -7.2], [p1, 7.2]]) { const wq = at(a * 0.4, 0.25); stringLights(kit, top(p), [wq[0], y(wq[0], wq[1], 3.9), wq[1]], 0.45); }
    }
    carry = 10;
  }
  return n;
}

/**
 * The 400 block of N Clark St closed for street dining (Kinzie → Hubbard): barricades and planters across
 * both ends, two rows of tables down the asphalt, strings of lights zig-zagging over the street.
 */
function clarkStreet(ctx, kit) {
  const { map, world } = ctx;
  const node = (a, b) => {
    const ra = new RegExp(`\\b${a}\\b`, 'i'), rb = new RegExp(`\\b${b}\\b`, 'i');
    const ids = new Set(map.edges.filter((e) => ra.test(e.name ?? '')).flatMap((e) => [e.a, e.b]));
    for (const e of map.edges) if (rb.test(e.name ?? '')) for (const i of [e.a, e.b]) if (ids.has(i)) return i;
    return null;
  };
  const kinzie = node('Clark', 'Kinzie'), hubbard = node('Clark', 'Hubbard');
  if (kinzie == null || hubbard == null) return false;
  // the Clark St edges from Hubbard to Kinzie (through any mid-block alley node), as one centreline
  const edges = [], pts = [];
  let at = hubbard, guard = 0;
  while (at !== kinzie && guard++ < 6) {
    const e = map.edges.find((q) => /Clark/i.test(q.name ?? '') && !q.minor && !edges.includes(q) && (q.a === at || q.b === at));
    if (!e) return false;
    edges.push(e);
    const run = e.a === at ? e.pts : e.pts.slice().reverse();
    pts.push(...(pts.length ? run.slice(1) : run));
    at = e.a === at ? e.b : e.a;
  }
  if (at !== kinzie) return false;
  for (const e of edges) e.closed = true; // traffic routes round the block (traffic.js skips closed edges)
  const pl = new Polyline(pts.flat()), L = pl.length, w = edges[0].w;
  const s0 = (map.nodes[hubbard].clear ?? 9) + 2, s1 = L - (map.nodes[kinzie].clear ?? 9) - 2;
  const t = {}, rng = mulberry32(4040);
  const along = (s, l) => { pl.sample(s, t); return [t.x - t.dz * l, t.z + t.dx * l, Math.atan2(t.dx, t.dz)]; };
  // barricades + big planters across each end, colliders so nobody drives in
  for (const s of [s0, s1]) {
    const [cx, cz, rot] = along(s, 0);
    for (let l = -w / 2 + 1.3; l <= w / 2 - 1.2; l += 2.45) {
      const [x, z] = along(s, l);
      kit.add(Math.abs(l) < 2 ? 'sawhorse' : 'bigPlanter', x, drapeY(x, 0, z), z, rot); // (local x across the street)
    }
    const ux = Math.sin(rot), uz = Math.cos(rot), rx = -uz, rz = ux, hw = w / 2 + 0.3;
    world.addPolygon([[cx + rx * hw - ux * 0.5, cz + rz * hw - uz * 0.5], [cx + rx * hw + ux * 0.5, cz + rz * hw + uz * 0.5], [cx - rx * hw + ux * 0.5, cz - rz * hw + uz * 0.5], [cx - rx * hw - ux * 0.5, cz - rz * hw - uz * 0.5]]);
  }
  // two rows of tables down the street, umbrellas on every other one
  let tables = 0, k = 0;
  for (let s = s0 + 3; s < s1 - 2.5; s += 3.1, k++) {
    for (const l of [-w / 4 - 0.4, w / 4 + 0.4]) {
      const [x, z, rot] = along(s, l);
      const umb = (k + (l > 0 ? 1 : 0)) % 2 === 0, r = rot + Math.PI / 2 + (rng() - 0.5) * 0.3;
      kit.add(umb ? 'setUmbrella' : (rng() < 0.5 ? 'setGreen' : 'setRattan'), x, drapeY(x, 0, z), z, r);
      seatDiners(kit, x, drapeY(x, 0, z), z, r, 0.8);
      if (umb) kit.add('canopy', x, drapeY(x, 0, z), z, rng() * 6.28, { color: UMBRELLAS[Math.floor(rng() * UMBRELLAS.length)] });
      world.addCircle(x, z, 0.85);
      tables++;
    }
  }
  // tall poles at the curbs, bulbs strung across the street in a zig-zag and along each side
  const poles = [];
  for (let s = s0 + 1; s <= s1 - 0.5; s += 11) for (const sd of [-1, 1]) {
    const [x, z] = along(s, sd * (w / 2 - 0.35));
    kit.add('poleTall', x, drapeY(x, 0, z), z);
    world.addCircle(x, z, 0.2);
    poles.push({ s, sd, p: [x, drapeY(x, 5.15, z), z] });
  }
  const bySide = (sd) => poles.filter((q) => q.sd === sd);
  const left = bySide(-1), right = bySide(1);
  for (let i = 0; i < left.length; i++) {
    stringLights(kit, left[i].p, right[i].p, 0.6); // straight across
    if (i + 1 < right.length) stringLights(kit, left[i].p, right[i + 1].p, 0.7); // and the diagonal: a zig-zag canopy
    if (i + 1 < left.length) { stringLights(kit, left[i].p, left[i + 1].p, 0.4); stringLights(kit, right[i].p, right[i + 1].p, 0.4); }
  }
  const [mx, mz] = along(L / 2, 0);
  map.diningBlock = { edges, x: mx, z: mz };
  for (let s = s0; s <= s1; s += 15) { const [x, z] = along(s, 0); kit.chatter.push({ x, z, r0: 18, r1: 75, size: 0.85 }); } // the busiest: a whole block of it
  return { tables, edges: edges.length, length: Math.round(s1 - s0) };
}
