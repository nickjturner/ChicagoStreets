// car.js — chunky low-poly vehicle models (shared with traffic + the L train) and the
// player's punchy arcade driving model: grip/slip, handbrake drifts, skids, smoke, slides.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { xrayMaterials, vehicleMaterial, brakeMaterial, headlightBeamMaterial, headlightGlowTexture, lampLevels } from './materials.js';
import { angleDiff } from './path.js';
import { groundAt, groundSlope } from './terrain.js';
import { SLAB_H, WATER_Y } from './mapData.js';
import { addTourCoach, TOUR_COACH } from './tour-coach.js';
import { isHQ, buildHQModel, HQ_ON } from './car-hq.js';
import { HEAVY as HEAVY_KINDS, wheel as heavyWheel, rbox, ambulanceDoor } from './car-heavy.js';

// --- Vertex-coloured part builder (one draw call per vehicle body) -----------------------
const HEX_FACES = [
  [5, 1, 3, 7],
  [0, 4, 6, 2],
  [6, 7, 3, 2],
  [0, 1, 5, 4],
  [4, 5, 7, 6],
  [1, 0, 2, 3],
];

const _c = new THREE.Color();
const RGB = new Map(); // a colour's name → its (linear) parts: parsed once, not once a box
/** Set `c` to a colour: a '#rrggbb' or anything THREE.Color takes. */
export function setColor(c, color) {
  if (typeof color !== 'string') return c.set(color);
  let m = RGB.get(color);
  if (!m) { c.set(color); RGB.set(color, (m = [c.r, c.g, c.b])); }
  c.r = m[0]; c.g = m[1]; c.b = m[2];
  return c;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();

// Lamp tags for vehicle lenses (read by vehicleMaterial: they light up after dark).
export const LAMP = { none: 0, head: 1, tail: 2, sign: 3, policeR: 4, policeB: 5, fireW: 6, topper: 7, amber: 8 };

export class PartBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.col = [];
    this.lamp = [];
  }

  /** Any convex hexahedron given 8 corners [x,y,z] (bit0 +x, bit1 +y, bit2 +z). */
  hexa(c, color, lamp = 0) {
    setColor(_c, color);
    for (let f = 0; f < 6; f++) {
      const F = HEX_FACES[f], a = F[0], b = F[1], cc = F[2], d = F[3];
      _a.fromArray(c[b]).sub(_b.fromArray(c[a]));
      _n.fromArray(c[cc]).sub(_b.fromArray(c[a]));
      _n.crossVectors(_a, _n).normalize();
      for (let k = 0; k < 6; k++) {
        const i = k === 0 || k === 3 ? a : k === 1 ? b : k === 5 ? d : cc;
        this.pos.push(c[i][0], c[i][1], c[i][2]);
        this.nrm.push(_n.x, _n.y, _n.z);
        this.col.push(_c.r, _c.g, _c.b);
        this.lamp.push(lamp);
      }
    }
  }

  /** One flat triangle, facing the way its winding turns. */
  tri(p0, p1, p2, color) {
    setColor(_c, color);
    _a.fromArray(p1).sub(_b.fromArray(p0));
    _n.fromArray(p2).sub(_b);
    _n.crossVectors(_a, _n).normalize();
    for (const p of [p0, p1, p2]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(_n.x, _n.y, _n.z);
      this.col.push(_c.r, _c.g, _c.b);
      this.lamp.push(0);
    }
  }

  /** A flat quad through four corners [x,y,z] in order, facing the way their winding turns (two triangles). */
  quad(p0, p1, p2, p3, color) {
    setColor(_c, color);
    _a.fromArray(p1).sub(_b.fromArray(p0));
    _n.fromArray(p2).sub(_b);
    _n.crossVectors(_a, _n).normalize();
    for (const p of [p0, p1, p2, p0, p2, p3]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(_n.x, _n.y, _n.z);
      this.col.push(_c.r, _c.g, _c.b);
      this.lamp.push(0);
    }
  }

  box(cx, cy, cz, sx, sy, sz, color, lamp = 0) {
    const c = [];
    for (let i = 0; i < 8; i++)
      c.push([cx + (i & 1 ? 0.5 : -0.5) * sx, cy + (i & 2 ? 0.5 : -0.5) * sy, cz + (i & 4 ? 0.5 : -0.5) * sz]);
    this.hexa(c, color, lamp);
  }

  /** Tapered block (sloped windscreen cabins, train noses). */
  taper(y0, y1, bot, top, color) {
    const c = [];
    for (let i = 0; i < 8; i++) {
      const r = i & 2 ? top : bot;
      c.push([(i & 1 ? 1 : -1) * r.x, i & 2 ? y1 : y0, i & 4 ? r.z1 : r.z0]);
    }
    this.hexa(c, color);
  }

  /** Low-poly wheel (axis along X). */
  wheel(cx, cy, cz, r, w, color) {
    const g = new THREE.CylinderGeometry(r, r, w, 10).rotateZ(Math.PI / 2).toNonIndexed();
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    g.translate(cx, cy, cz);
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    setColor(_c, color);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(_c.r, _c.g, _c.b);
      this.lamp.push(0);
    }
  }

  /**
   * A flat round plate on a wheel's face (axis along X) at (cx, cy, cz), facing out along `sx` (±1): a rim or a hub
   * cap. One-sided, `segs` triangles; at 10 sides its corners line up with wheel()'s.
   */
  rim(cx, cy, cz, r, sx, color, segs = 10) {
    setColor(_c, color);
    const step = (2 * Math.PI) / segs;
    for (let i = 0; i < segs; i++) {
      const a = i * step, b = a + step;
      const p = [cx, cy + r * Math.sin(a), cz + r * Math.cos(a)], q = [cx, cy + r * Math.sin(b), cz + r * Math.cos(b)];
      for (const v of sx > 0 ? [[cx, cy, cz], q, p] : [[cx, cy, cz], p, q]) {
        this.pos.push(v[0], v[1], v[2]);
        this.nrm.push(sx, 0, 0);
        this.col.push(_c.r, _c.g, _c.b);
        this.lamp.push(0);
      }
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('lamp', new THREE.Float32BufferAttribute(this.lamp, 1));
    g.computeBoundingSphere();
    return { geometry: g };
  }
}

/**
 * The Star of Life (the EMS emblem): a blue six-armed star with a white border and the white Rod of Asclepius
 * (a staff with a snake winding up it), inside a red ring — optionally inside a white rim. The ring is an
 * outline, not a filled disc, so the body colour shows through it. Built as thin plates stacked out from a
 * plane: `at` = the centre, `u` / `v` = unit vectors across / up the emblem and `n` its face (u × v);
 * `r` = the emblem's radius (the circle sits just outside the star's arms). `colors` override the paint
 * (an unlit beacon wants brighter).
 */
export function starOfLife(pb, at, u, v, n, r, { rim = false, step = r * 0.018, colors = {} } = {}) {
  const C = { white: '#f4f4f0', red: '#d42a30', blue: '#1f5bc4', ...colors };
  // a convex quad in emblem units (CCW in u, v), one layer thick, `layer` layers out from the plane
  const quad = (q, layer, color) => {
    const c = new Array(8);
    for (const [k, [a, b]] of [[0, q[0]], [1, q[1]], [3, q[2]], [2, q[3]]]) {
      for (const f of [0, 1]) {
        const o = (layer + f) * step;
        c[k + 4 * f] = [0, 1, 2].map((i) => at[i] + (u[i] * a + v[i] * b) * r + n[i] * o);
      }
    }
    pb.hexa(c, color);
  };
  const disc = (R, layer, color) => { // a 16-gon fanned as 8 quads
    const p = (i) => [Math.cos((i * Math.PI) / 8) * R, Math.sin((i * Math.PI) / 8) * R];
    for (let k = 0; k < 16; k += 2) quad([[0, 0], p(k), p(k + 1), p(k + 2)], layer, color);
  };
  const ring = (R0, R1, layer, color) => { // a flat annulus, 16-gon: the red circle is an outline, not a disc
    const p = (i, R) => [Math.cos((i * Math.PI) / 8) * R, Math.sin((i * Math.PI) / 8) * R];
    for (let k = 0; k < 16; k += 2) quad([p(k, R0), p(k, R1), p(k + 2, R1), p(k + 2, R0)], layer, color);
  };
  const bar = (ang, L, W, layer, color) => { // a bar through the centre, square ends
    const dx = Math.cos(ang), dy = Math.sin(ang), ex = -dy, ey = dx;
    quad([[-L * dx - W * ex, -L * dy - W * ey], [L * dx - W * ex, L * dy - W * ey], [L * dx + W * ex, L * dy + W * ey], [-L * dx + W * ex, -L * dy + W * ey]], layer, color);
  };
  const rect = (x, y, hw, hh, layer, color) => quad([[x - hw, y - hh], [x + hw, y - hh], [x + hw, y + hh], [x - hw, y + hh]], layer, color);
  let L = 0;
  if (rim) disc(1.2, L++, C.white);
  ring(1.02, 1.16, L++, C.red); // (clear of the star's arms: the circle never crosses them)
  const arms = [Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]; // three bars: six arms, one pointing straight up
  for (const a of arms) bar(a, 0.92, 0.25, L, C.white); // the border
  L++;
  for (const a of arms) bar(a, 0.86, 0.19, L, C.blue);
  L++;
  rect(0, -0.02, 0.035, 0.56, L, C.white); // the staff
  [[0.07, -0.38], [-0.07, -0.18], [0.07, 0.02], [-0.07, 0.22]].forEach(([x, y]) => rect(x, y, 0.05, 0.06, L, C.white)); // the snake's coils
  rect(0.06, 0.4, 0.055, 0.06, L, C.white); // its head
}

// --- contact shadow: a dark, soft-edged patch on the road under every car ---------------------------
// One quad (two triangles, one draw) per car, all on one material. It is what grounds a car where the sun's shadow can't:
// in the shade of the buildings, and past the distance traffic stops casting (traffic.js cull). The falloff is worked out
// per pixel from the car's footprint (`dims`: half width, half length), so the edge is as soft round a bus as a coupe.
const SHADOW_REACH = 0.32; // m past the footprint: where it has faded to nothing (the quad's margin)
const shadowGeos = new Map();
let shadowMat = null;
function contactShadowMaterial() {
  if (shadowMat) return shadowMat;
  const m = (shadowMat = new THREE.MeshBasicMaterial({
    color: '#0e0c18', transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.CustomBlending,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; // (the ground's material tag in the alpha stays as it is: comic.js)
  m.blendDstAlpha = THREE.OneFactor;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 dims;\nvarying vec2 vDims;\nvarying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDims = dims;\nvP = position.xz;')
      // pulled 0.2 m toward the eye along its line of sight (same pixels), as the underglow: the road's crown never cuts it
      .replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition.xyz *= max( 0.0, 1.0 - 0.2 / length( mvPosition.xyz ) );\ngl_Position = projectionMatrix * mvPosition;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDims;\nvarying vec2 vP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // signed distance to the footprint, its corners rounded (negative under the car): dark right out to the sills and
        // the bumpers, then falling off fast (a wide, even blur reads as a car hovering over it), gone at SHADOW_REACH
        vec2 q = abs( vP ) - ( vDims - 0.3 );
        float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - 0.3;
        float out1 = clamp( 1.0 - d / ${SHADOW_REACH.toFixed(2)}, 0.0, 1.0 );
        diffuseColor.a *= d < 0.0 ? 1.0 - 0.15 * smoothstep( -0.25, 0.0, d ) : 0.85 * out1 * out1;`);
  };
  m.customProgramCacheKey = () => 'contact-shadow-soft-v2';
  return m;
}
/** The patch under a car `length` × `width` (its body's footprint). */
function contactShadow(length, width) {
  const key = `${length}|${width}`;
  let g = shadowGeos.get(key);
  if (!g) {
    g = new THREE.PlaneGeometry(width + 2 * SHADOW_REACH, length + 2 * SHADOW_REACH).rotateX(-Math.PI / 2);
    g.setAttribute('dims', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [width / 2, length / 2]).flat(), 2));
    shadowGeos.set(key, g);
  }
  const m = new THREE.Mesh(g, contactShadowMaterial());
  m.position.y = 0.02;
  m.renderOrder = 1;
  m.name = 'contact-shadow';
  return m;
}

/** Smooth-normal inflated copy of a geometry (used for the x-ray outline ring). */
export function makeHull(geometry, t, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geometry.getAttribute('position').clone());
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  const p = m.getAttribute('position'), n = m.getAttribute('normal');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t);
  return new THREE.Mesh(m, material);
}

/** Renderable vehicle body: one vertex-coloured mesh (one draw call); lamp-tagged lenses glow at night. */
export function assembleVehicle(built, { castShadow = true } = {}) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(built.geometry, vehicleMaterial());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

/**
 * Yellow silhouette outline drawn only where the car is hidden behind something
 * (stencil mask of the whole body + inflated hull ring). Built from the body shell only.
 */
export function makeXray(built, thickness = 0.16) {
  const pos = built.geometry.getAttribute('position');
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos.array.slice(0, built.shellCount * 3), 3));
  const { mask, ring } = xrayMaterials();
  const group = new THREE.Group();
  group.name = 'xray-outline';
  const maskMesh = new THREE.Mesh(shell, mask);
  maskMesh.renderOrder = 10;
  const ringMesh = makeHull(shell, thickness, ring);
  ringMesh.renderOrder = 11;
  group.add(maskMesh, ringMesh);
  group.visible = false;
  return group;
}

const GLASS = '#bfe2ff'; // light sky-blue toy glass (CJS2)
const SUV_RAKE = 0.38; // m: how far forward the top of the SUV's tailgate glass leans from its foot (~24°)
const TRIM = '#3d385e';
const TYRE = '#26233a';
const BUMPER = '#e1dfea';
const HUB = '#d8d6e4';
const glowMats = new Map();
/**
 * Underglow: one quad on the road per car, its light worked out per pixel (no texture, no hard edge): brightest in a
 * band along the car's outline (the neon tubes under its sills), falling away smoothly out across the road and more
 * faintly in towards the middle under the car, thinning round each tyre so the wheels stand on the ground, and gone well
 * inside the quad's border. The car's footprint and wheels ride in a `dims` attribute (half width, half length, wheel
 * x, wheel z); cached per colour / strength. Added onto the picture, the alpha tags under it left as they are (comic.js).
 */
function underglowMaterial(color, opacity) {
  const key = `${color}|${opacity}`;
  let m = glowMats.get(key);
  if (m) return m;
  m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: THREE.CustomBlending });
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 dims;\nvarying vec4 vDims;\nvarying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDims = dims;\nvP = position.xz;')
      // pulled 0.2 m toward the eye along its own line of sight (it lands on the same pixels): never cut off where the
      // road's crown or a manhole rises past the flat quad
      .replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition.xyz *= max( 0.0, 1.0 - 0.2 / length( mvPosition.xyz ) );\ngl_Position = projectionMatrix * mvPosition;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDims;\nvarying vec2 vP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // signed distance to the car's footprint, well rounded (negative under the car); brightest just inside its
        // edge, under the sills, so what shows round the car is already the falloff
        vec2 q = abs( vP ) - ( vDims.xy - 0.85 );
        float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - 0.85 + 0.12;
        float glow = d > 0.0 ? exp( -d * 3.0 ) * ( 1.0 - smoothstep( 0.8, 1.5, d ) ) : mix( 0.35, 1.0, exp( d * 3.0 ) );
        // the tyres on the ground: the light thins round each contact patch
        vec2 w = ( abs( vP ) - vDims.zw ) * vec2( 1.5, 1.0 );
        glow *= mix( 0.1, 1.0, smoothstep( 0.2, 0.95, length( w ) ) );
        diffuseColor.a *= glow;`);
  };
  m.customProgramCacheKey = () => 'underglow-soft-v2';
  m.userData.base = opacity;
  glowMats.set(key, m);
  return m;
}
/** Underglow strength with the light: a faint tint by day, the full glow after dark (night 0…1). */
export function setUnderglowNight(night) {
  for (const m of glowMats.values()) m.opacity = m.userData.base * (0.35 + 0.65 * night);
}
const darker = (hex, k = 0.72) => {
  const c = new THREE.Color(hex);
  return `#${c.multiplyScalar(k).getHexString()}`;
};

const poolGeos = new Map();
/**
 * Soft headlight wash ahead of an AI car, bus or parked alarm: one quad on the road from the bumper to 12.5 m
 * ahead, carrying the shared feathered fan texture (starts at the nose, widens with distance, 0 alpha well
 * inside the border). No shafts, no dot markers.
 */
export function beamGeometry(length, width) {
  const key = `${length}|${width}`;
  if (poolGeos.has(key)) return poolGeos.get(key);
  const z0 = length / 2 - 0.4, z1 = length / 2 + 12.5, hw = width / 2 + 4.0;
  // just above kerb height, so the wash spills over curbs and sidewalks instead of stopping at them
  const y = SLAB_H + 0.04;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-hw, y, z0, hw, y, z0, hw, y, z1, -hw, y, z1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeBoundingSphere();
  poolGeos.set(key, g);
  return g;
}

// Player headlights: strictly two real SpotLights (no shadow pass) at the lamp housings, splayed slightly outward,
// wide and very soft-edged. The shallow decay and forward target keep the fan even from the housings through the
// mid lanes and crosswalk: no hot band right at the bumper and no dark step behind it. No cone, ray or fill meshes
// are attached to the player car.
const HEADLIGHT = {
  color: '#fff4d6', intensity: 34, angle: 0.7, penumbra: 0.9, distance: 58, decay: 1.3,
  splay: 1.6, reach: 30, targetY: 0.25,
};
/**
 * The front lenses' centres (model space) for the SpotLights and glow sprites: gather the headlight
 * vertices at the nose of the built body and split them into the left and right lamps.
 */
function frontLenses(built, length, width) {
  const p = built.geometry.getAttribute('position'), lamp = built.geometry.getAttribute('lamp');
  const fallback = [{ x: -width * 0.3, y: 0.85, z: length / 2 }, { x: width * 0.3, y: 0.85, z: length / 2 }];
  if (!p || !lamp) return fallback;
  let zmax = -Infinity;
  for (let i = 0; i < p.count; i++) if (lamp.getX(i) === LAMP.head) zmax = Math.max(zmax, p.getZ(i));
  if (zmax === -Infinity) return fallback;
  const acc = [{ n: 0, x: 0, y: 0, z: 0 }, { n: 0, x: 0, y: 0, z: 0 }];
  for (let i = 0; i < p.count; i++) {
    if (lamp.getX(i) !== LAMP.head || p.getZ(i) < zmax - 0.5) continue;
    const a = acc[p.getX(i) < 0 ? 0 : 1];
    a.n++; a.x += p.getX(i); a.y += p.getY(i); a.z += p.getZ(i);
  }
  return acc.map((a, i) => (a.n ? { x: a.x / a.n, y: a.y / a.n, z: a.z / a.n } : fallback[i]));
}

/**
 * A parked car as seen from down the street (street-parking.js swaps it in past ~120 m): the sedan's, SUV's,
 * pickup's or van's silhouette in six or seven boxes — body, glass, roof, bumpers and a dark band for the wheels —
 * about 70–85 triangles against the full model's ~470–750. Lights off. Same car space as buildCarModel (+z forward, y = 0 the road).
 */
export function buildParkedLod(kind, color) {
  const pb = new PartBuilder();
  if (kind === 'van' && HQ_ON) { // (car-heavy.js's box truck)
    const G = '#222b38', K = '#0d0d11';
    pb.box(0, 0.3, 0, 2.2, 0.6, 4.5, TYRE); // wheels + underbody
    pb.box(0, 0.5, 1.75, 2.24, 0.28, 2.1, K); // the cab's cladding and bumper
    pb.box(0, 0.93, 1.75, 2.24, 0.58, 2.1, color); // the cab up to the hood
    pb.box(0, 1.29, 2.3, 2.2, 0.14, 0.64, color); // the hood
    pb.taper(1.36, 2.22, { x: 1.08, z0: 0.7, z1: 2.02 }, { x: 1.04, z0: 0.7, z1: 1.16 }, G); // the cab's glass and roof
    pb.box(0, 2.2, 0.9, 2.2, 0.06, 0.44, color);
    pb.box(0, 1.74, -1.09, 2.4, 2.32, 3.42, '#f3f2ee'); // the white cargo box
    pb.box(0, 1.31, -1.09, 2.42, 0.5, 3.3, color); // its band of the paint
  } else if (kind === 'van') {
    pb.box(0, 0.32, -0.1, 2.2, 0.62, 4.6, TYRE); // wheels + underbody
    pb.box(0, 0.85, 1.95, 2.3, 0.9, 1.6, color); // cab
    pb.taper(1.3, 2.15, { x: 1.12, z0: 1.15, z1: 2.55 }, { x: 1.05, z0: 1.15, z1: 2.1 }, GLASS);
    pb.box(0, 1.65, -0.85, 2.46, 2.5, 3.9, '#f4f1f6'); // cargo box
    pb.box(0, 1.35, -0.85, 2.5, 0.5, 3.92, color); // livery stripe
    pb.box(0, 0.62, 0, 2.4, 0.3, 5.86, TRIM); // bumpers
  } else if (kind === 'suv') {
    const W = 2.35, L = 5.0;
    pb.box(0, 0.33, 0, W - 0.1, 0.66, L - 1.0, TYRE); // wheels + sill
    pb.box(0, 0.96, 0, W, 0.8, L - 0.1, color);
    const zr = -L / 2 + 0.06, zt = zr + SUV_RAKE;
    pb.taper(1.36, 2.2, { x: W / 2 - 0.07, z0: zr, z1: 1.04 }, { x: W / 2 - 0.2, z0: zt, z1: 0.38 }, GLASS);
    pb.box(0, 2.25, (zt + 0.38) / 2, W - 0.36, 0.12, 0.42 - zt, color); // roof
    rearPanel(pb, zr, zt, 1.36, 2.2, W / 2 - 0.07, W / 2 - 0.2, color); // the tailgate, over the back of the glass
    pb.box(0, 0.7, 0, W + 0.12, 0.38, L + 0.42, BUMPER); // bumpers
  } else if (kind === 'pickup') {
    const W = 2.35, L = 5.5;
    pb.box(0, 0.33, 0, W - 0.1, 0.66, L - 1.0, TYRE); // wheels + sill
    pb.box(0, 0.95, 1.04, W, 0.78, 3.32, color); // nose + cab
    pb.taper(1.34, 2.1, { x: W / 2 - 0.07, z0: -0.6, z1: 0.96 }, { x: W / 2 - 0.2, z0: -0.6, z1: 0.32 }, GLASS);
    pb.box(0, 2.15, -0.12, W - 0.36, 0.12, 0.98, color); // roof
    pb.box(0, 0.95, -1.66, W, 0.78, 2.1, color); // the bed: a box, its dark floor on top
    pb.box(0, 1.345, -1.66, W - 0.2, 0.02, 1.9, TRIM);
    pb.box(0, 0.7, 0, W + 0.1, 0.36, L + 0.3, BUMPER); // bumpers
  } else {
    const width = 2.3, length = 4.8;
    pb.box(0, 0.3, 0, width - 0.1, 0.6, length - 0.9, TYRE); // wheels + sill
    pb.box(0, 0.85, 0, width, 0.7, length - 0.1, color);
    pb.taper(1.2, 1.92, { x: width / 2 - 0.08, z0: -1.45, z1: 1.05 }, { x: width / 2 - 0.26, z0: -1.05, z1: 0.45 }, GLASS);
    pb.box(0, 1.97, -0.3, width - 0.5, 0.12, 1.55, color); // roof
    pb.box(0, 0.66, 0, width + 0.12, 0.36, length + 0.42, BUMPER); // bumpers (one box, poking out both ends)
  }
  return pb.build().geometry; // (no lamp tags: lights off)
}

/**
 * A vehicle's headlights: on a player model two SpotLights at its lens centres `lenses` ([{x, y, z}] model space) and
 * a glow sprite at each; on anything else the soft wash on the road ahead (beamGeometry). Shared by the low-poly
 * models and car-hq.js.
 */
function attachLamps(root, { steerable, lenses, length, width }) {
  let beam = null;
  const headlights = [], headGlows = [];
  if (steerable) {
    for (const lens of lenses) {
      const side = lens.x < 0 ? -1 : 1;
      const spot = new THREE.SpotLight(HEADLIGHT.color, 0, HEADLIGHT.distance, HEADLIGHT.angle, HEADLIGHT.penumbra, HEADLIGHT.decay);
      spot.position.set(lens.x, lens.y + 0.06, lens.z + 0.1);
      // low beam: aimed slightly forward and only a touch downward, splayed outward from its own lamp
      spot.target.position.set(lens.x + side * HEADLIGHT.splay, HEADLIGHT.targetY, lens.z + HEADLIGHT.reach);
      spot.castShadow = false;
      spot.name = 'headlight-spot';
      root.add(spot, spot.target);
      headlights.push(spot);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: headlightGlowTexture(), color: '#ffefc4', transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.position.set(lens.x, lens.y, lens.z + 0.12);
      glow.scale.set(1.35, 1.35, 1);
      glow.renderOrder = 3;
      glow.name = 'headlight-glow';
      root.add(glow);
      headGlows.push(glow);
    }
  } else {
    beam = new THREE.Mesh(beamGeometry(length, width), headlightBeamMaterial());
    beam.renderOrder = 2;
    beam.name = 'headlight-beam';
    root.add(beam);
  }
  return { beam, headlights, headGlows };
}

/** Street tuners: a soft emissive underglow on the road beneath them (an additive plane, no lights). */
function underglow(root, kind, variant, width, length, wheelX = width / 2 - 0.3, wheelZ = length / 2 - 0.95) {
  if (kind !== 'import' && kind !== 'tuner') return;
  const col = kind === 'import' ? '#36c8ff' : ['#3a7dff', '#ff3b4a', '#3dff7a'][variant % 3];
  const hw = width / 2 - 0.1, hl = length / 2 - 0.08, M = 1.7; // (the footprint; the light reaches M m past it at most)
  const g = new THREE.PlaneGeometry(2 * (hw + M), 2 * (hl + M)).rotateX(-Math.PI / 2);
  g.setAttribute('dims', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [hw, hl, wheelX, wheelZ]).flat(), 4));
  const glow = new THREE.Mesh(g, underglowMaterial(col, 0.62));
  glow.position.y = 0.04;
  glow.renderOrder = 2;
  glow.name = 'underglow';
  root.add(glow);
}

/**
 * Vehicle factory. Local +Z is forward, y = 0 is the road.
 * kinds: 'sport' (player), 'police' (player, pursuit mode), 'sedan', 'suv', 'pickup', 'taxi', 'van', 'bus'
 */
/** A three.js geometry pushed into a PartBuilder at (x, y, z), flat facets, one colour. */
function pushGeoBox(pb, geo, x, y, z, color) {
  const g = geo.toNonIndexed().translate(x, y, z);
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) { pb.pos.push(p.getX(i), p.getY(i), p.getZ(i)); pb.nrm.push(n.getX(i), n.getY(i), n.getZ(i)); pb.col.push(c.r, c.g, c.b); pb.lamp.push(0); }
}

/**
 * A street tuner's body: a low wedge with a sloped nose, cut round its wheels under rounded arches. Its big wheels
 * stand taller than its beltline, so the fenders bulge up over them (front fenders and rear haunches above the hood
 * and deck, as on a '90s import), thick enough that a tyre lifting as the body leans (roll ±0.07, pitch ±0.035 rad)
 * stays inside them; the front arches are long enough for full lock (±0.45 rad). The middle (|x| < CORE) is a plain
 * box and nose wedge; each side is built in columns along z, from the arch (or the floor) up to the beltline, nose
 * slope or fender bulge, whichever is highest. A darker flare follows each arch, inside the tyre's outer face.
 * Returns the tail's z.
 */
function tunerBody(pb, { L, W, bodyTop, wheelZ, wheelR, color, flareColor }) {
  const FLOOR = 0.46, CORE = 0.54, side = W / 2, zRear = -L / 2 + 0.15, zNose = L / 2 - 0.45, H = 0.57, T = 0.08, FLARE = 0.045;
  const P = 2.6, f = (v) => Math.sign(v) * Math.abs(v) ** (2 / P);
  const arc = (k, zc, a, h) => { const t = (k / 5) * Math.PI; return [zc + a * f(Math.cos(t)), wheelR + h * f(Math.sin(t))]; }; // [z, y], k 0…5 from the front
  const arches = [{ zc: wheelZ, A: 0.62 }, { zc: -wheelZ, A: 0.55 }].map((ar) => ({
    ...ar,
    inner: [0, 1, 2, 3, 4, 5].map((k) => arc(k, ar.zc, ar.A, H)).reverse(), // (ascending z)
    outer: [0, 1, 2, 3, 4, 5].map((k) => arc(k, ar.zc, ar.A + T, H + T)).reverse(),
  }));
  const along = (pts, z) => { // a polyline's y at z (null off its ends)
    if (z < pts[0][0] - 1e-9 || z > pts[pts.length - 1][0] + 1e-9) return null;
    for (let i = 0; i + 1 < pts.length; i++) if (z <= pts[i + 1][0]) { const [za, ya] = pts[i], [zb, yb] = pts[i + 1]; return ya + ((yb - ya) * (z - za)) / (zb - za || 1); }
    return pts[pts.length - 1][1];
  };
  const belt = (z) => (z <= zNose ? bodyTop : bodyTop - ((z - zNose) / (L / 2 - zNose)) * (bodyTop - FLOOR));
  const top = (z) => arches.reduce((t, ar) => Math.max(t, along(ar.outer, z) ?? -1), belt(z));
  const bot = (z, zm) => { const ar = arches.find((a) => Math.abs(zm - a.zc) < a.A); return ar ? along(ar.inner, z) : FLOOR; };
  // column stations: the ends, the nose's break, every arch corner, and where a fender bulge rises out of the beltline
  let zs = [zRear, zNose, L / 2, ...arches.flatMap((ar) => [...ar.inner, ...ar.outer].map((q) => q[0]))].filter((z) => z >= zRear && z <= L / 2).sort((a, b) => a - b);
  const cross = [];
  for (let i = 0; i + 1 < zs.length; i++) for (const ar of arches) {
    const za = zs[i], zb = zs[i + 1], ya = along(ar.outer, za), yb = along(ar.outer, zb);
    if (ya == null || yb == null) continue;
    const fa = ya - belt(za), fb = yb - belt(zb);
    if (fa * fb < 0) cross.push(za + ((zb - za) * fa) / (fa - fb));
  }
  zs = [...zs, ...cross].sort((a, b) => a - b);
  // the middle: a box and the nose wedge
  pb.box(0, (FLOOR + bodyTop) / 2, (zRear + L / 2 - 0.66) / 2, 2 * CORE, bodyTop - FLOOR, L / 2 - 0.66 - zRear, color);
  pb.taper(FLOOR, bodyTop, { x: CORE, z0: L / 2 - 0.66, z1: L / 2 }, { x: CORE, z0: L / 2 - 0.66, z1: zNose }, color);
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx > 0 ? [CORE, side] : [-side, -CORE];
    for (let i = 0; i + 1 < zs.length; i++) {
      const za = zs[i], zb = zs[i + 1];
      if (zb - za < 1e-3) continue;
      const zm = (za + zb) / 2, ba = bot(za, zm), bb = bot(zb, zm);
      let ta = top(za), tb = top(zb);
      if (ta < ba + 0.01 && tb < bb + 0.01) continue;
      ta = Math.max(ta, ba + 0.01);
      tb = Math.max(tb, bb + 0.01);
      const c = [];
      for (let k = 0; k < 8; k++) { const back = !(k & 4); c.push([k & 1 ? x1 : x0, k & 2 ? (back ? ta : tb) : back ? ba : bb, back ? za : zb]); }
      pb.hexa(c, color);
    }
    for (const ar of arches) {
      pb.box(sx * (CORE + 0.006), FLOOR + (wheelR + H - FLOOR) / 2, ar.zc, 0.012, wheelR + H - FLOOR, 2 * ar.A, TYRE); // the arch's dark inner wall
      const [f0, f1] = sx > 0 ? [side - 0.01, side + 0.06] : [-side - 0.06, -side + 0.01];
      for (let k = 0; k < 5; k++) { // the flare: inner edge on the arch, outer FLARE beyond
        const Ai = arc(k, ar.zc, ar.A, H), Bi = arc(k + 1, ar.zc, ar.A, H), Ao = arc(k, ar.zc, ar.A + FLARE, H + FLARE), Bo = arc(k + 1, ar.zc, ar.A + FLARE, H + FLARE);
        const ring = [];
        for (let i = 0; i < 8; i++) { const O = i & 4 ? (i & 2 ? Ao : Ai) : (i & 2 ? Bo : Bi); ring.push([i & 1 ? f1 : f0, O[1], O[0]]); }
        pb.hexa(ring, flareColor);
      }
    }
  }
  // sills under the doors and on under the middle
  const d0 = -wheelZ + arches[1].A, d1 = wheelZ - arches[0].A;
  pb.box(0, 0.4, (d0 + d1) / 2, W - 0.14, 0.2, d1 - d0 - 0.04, darker(color, 0.6));
  pb.box(0, 0.4, (zRear + L / 2) / 2 - 0.2, 2 * CORE - 0.1, 0.2, L / 2 - zRear - 0.6, darker(color, 0.6));
  return zRear;
}
/**
 * The hero coupe's body round its wheels (both axles, both sides): over each wheel the side of the body (x from
 * coreX to sideX) is cut away under a rounded arch, A long either side of the axle and H high above it, in five
 * slices up to the body's top (a squared-off half-ellipse, |cos|^(2/P), |sin|^(2/P): fuller at the shoulders than a
 * circle, where a steered tyre's corners swing), and a darker flare FLARE wide follows the arch, standing out to
 * sideX + 0.06. A core coreX each side of the middle fills the body between the arches, its wall in the arch dark.
 */
function sportArches(pb, { wheelZ, wheelR, A, H, flare, coreX, sideX, top, color, flareColor }) {
  const P = 2.6, f = (v) => Math.sign(v) * Math.abs(v) ** (2 / P);
  const arc = (k, a, h, zc) => { const t = (k / 5) * Math.PI; return [zc + a * f(Math.cos(t)), wheelR + h * f(Math.sin(t))]; }; // [z, y], k 0…5 from the front
  for (const sz of [-1, 1]) {
    const zc = sz * wheelZ;
    pb.box(0, (0.5 + top) / 2, zc, 2 * coreX, top - 0.5, 2 * A, color); // the core between the arches
    for (const sx of [-1, 1]) {
      pb.box(sx * (coreX + 0.006), 0.5 + H / 2, zc, 0.012, H, 2 * A, TYRE); // the arch's dark inner wall
      const [x0, x1] = sx > 0 ? [coreX, sideX] : [-sideX, -coreX], [f0, f1] = sx > 0 ? [sideX - 0.01, sideX + 0.06] : [-sideX - 0.06, -sideX + 0.01];
      for (let k = 0; k < 5; k++) {
        const Ai = arc(k, A, H, zc), Bi = arc(k + 1, A, H, zc), Ao = arc(k, A + flare, H + flare, zc), Bo = arc(k + 1, A + flare, H + flare, zc); // (A is the front end: larger z)
        const slice = [], ring = [];
        for (let i = 0; i < 8; i++) {
          const Q = i & 4 ? Ai : Bi;
          slice.push([i & 1 ? x1 : x0, i & 2 ? top : Q[1], Q[0]]); // over the arch, up to the top
          const O = i & 4 ? (i & 2 ? Ao : Ai) : (i & 2 ? Bo : Bi);
          ring.push([i & 1 ? f1 : f0, O[1], O[0]]); // the flare: inner edge on the arch, outer FLARE beyond
        }
        pb.hexa(slice, color);
        pb.hexa(ring, flareColor);
      }
    }
  }
}
/**
 * A body-colour pillar on side `sx` of a tapered glasshouse (half-width xb at y0, xt at y1), from z0 to z1 at its
 * foot (z0t to z1t at its top, where it leans): it follows the glass's slant, standing just proud of it, so the
 * glass reads as separate windows.
 */
function slantPillar(pb, sx, z0, z1, y0, y1, xb, xt, color, z0t = z0, z1t = z1) {
  const c = [];
  for (let i = 0; i < 8; i++) {
    const top = !!(i & 2), base = top ? xt : xb, mag = !!(i & 1) === sx > 0 ? base + 0.025 : base - 0.01; // (bit 0 is +x)
    c.push([sx * mag, top ? y1 : y0, i & 4 ? (top ? z1t : z1) : (top ? z0t : z0)]);
  }
  pb.hexa(c, color);
}
/**
 * The back of a tapered glasshouse, from z = zb at its foot to zt at its top (equal: upright; zt > zb: raked
 * forward): a body-colour panel over the glass's trapezoid (half-width xb at y0, xt at y1), with a darker window
 * in it `inset` m in from the top corners (none without `glass`).
 */
function rearPanel(pb, zb, zt, y0, y1, xb, xt, color, glass = null, inset = 0) {
  const zAt = (y) => zb + ((y - y0) / (y1 - y0)) * (zt - zb), c = [];
  for (let i = 0; i < 8; i++) { const y = i & 2 ? y1 : y0; c.push([(i & 1 ? 1 : -1) * ((i & 2 ? xt : xb) + 0.01), y, zAt(y) + (i & 4 ? 0.005 : -0.03)]); }
  pb.hexa(c, color);
  if (!glass) return;
  const mid = (y0 + y1) / 2 + 0.06, h = (y1 - y0) * 0.3, w = [];
  for (let i = 0; i < 8; i++) { const y = i & 2 ? mid + h : mid - h; w.push([(i & 1 ? 1 : -1) * (xt - inset), y, zAt(y) + (i & 4 ? -0.025 : -0.055)]); }
  pb.hexa(w, glass);
}

/** "TAXI" in a chunky 3×5 pixel font on both faces of a roof topper (centre y, z; faces at z ± half). */
const TAXI_FONT = { T: ['###', '.#.', '.#.', '.#.', '.#.'], A: ['.#.', '#.#', '###', '#.#', '#.#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'] };
function taxiLettering(pb, cy, cz, half) {
  const px = 0.064, cols = 15; // 4 letters × 3 + 3 gaps
  [...'TAXI'].forEach((ch, li) => TAXI_FONT[ch].forEach((row, ry) => [...row].forEach((c, rx) => {
    if (c !== '#') return;
    const x = (-cols / 2 + li * 4 + rx + 0.5) * px, y = cy + (2 - ry) * px;
    pb.box(x, y, cz + half + 0.008, px * 0.92, px * 0.92, 0.02, '#1d1d24'); // front face
    pb.box(-x, y, cz - half - 0.008, px * 0.92, px * 0.92, 0.02, '#1d1d24'); // back face, reading from behind
  })));
}

// A big vehicle's body and wheels (car-heavy.js) are thousands of extruded, creased and lathed faces: 10–20 ms to write
// on a fast laptop, a long frame on a phone, every time an ambulance, a fire engine or a garbage truck turns up (each
// ambient event). What's written depends only on the kind, the colour and the variant, so each is written once and its
// arrays copied after. (Float32 copies: build() makes Float32 attributes of them anyway, so the model comes out the same.)
// Only the kinds the ambient events bring out again and again are kept (about 1 MB a look): the traffic's buses and vans
// are built once, at the start.
const PART_CACHE = new Map(); // key → { pos, nrm, col, lamp, out }
const PART_KINDS = new Set(['ambulance', 'fire', 'garbage']);
const PART_KEEP = 8; // entries kept (the oldest goes first)
function cachedParts(pb, key, write) {
  const hit = key != null ? PART_CACHE.get(key) : null;
  if (!hit) {
    const n0 = [pb.pos.length, pb.nrm.length, pb.col.length, pb.lamp.length];
    const out = write();
    if (key != null) {
      if (PART_CACHE.size >= PART_KEEP) PART_CACHE.delete(PART_CACHE.keys().next().value);
      PART_CACHE.set(key, { pos: Float32Array.from(pb.pos.slice(n0[0])), nrm: Float32Array.from(pb.nrm.slice(n0[1])), col: Float32Array.from(pb.col.slice(n0[2])), lamp: Float32Array.from(pb.lamp.slice(n0[3])), out: out === undefined ? undefined : structuredClone(out) });
    }
    return out;
  }
  for (const k of ['pos', 'nrm', 'col', 'lamp']) { const src = hit[k], dst = pb[k]; for (let i = 0; i < src.length; i++) dst.push(src[i]); }
  return hit.out === undefined ? undefined : structuredClone(hit.out); // (its own copy: the brake boxes, the seats)
}
function heavyBody(pb, kind, color, variant) {
  const key = PART_KINDS.has(kind) && (typeof color === 'string' || typeof color === 'number') ? `body|${kind}|${color}|${variant}` : null;
  return cachedParts(pb, key, () => HEAVY_KINDS[kind](pb, color, { LAMP, starOfLife, variant }));
}

export function buildCarModel(kind, color, { steerable = false, variant = 0 } = {}) {
  // the photoreal test's high-detail cars (car-hq.js; ?hq=0 for these low-poly ones)
  if (isHQ(kind)) {
    const m = buildHQModel(kind, color, { steerable, variant }, { contactShadow, attachLamps, brakeMaterial });
    underglow(m.root, kind, variant, m.width, m.length, m.wheelX, m.wheelZ);
    return m;
  }
  const pb = new PartBuilder();
  const root = new THREE.Group();
  root.name = `car-${kind}`;
  let length = 4.8, width = 2.3, wheelZ = 1.5, wheelX = 1.06, wheelR = 0.5;
  let seats = null; // open-top tour bus: upper-deck seat tops (model space), for its instanced riders
  let extraAxle = null; // z of a third axle (the garbage truck's tandem rear)
  let wheelZRear = null; // asymmetric rear axle (the Dave Matthews easter-egg coach)
  let hubColor = HUB; // (the garbage truck's are bronze)
  let heavy = null; // the big vehicles in the cars' graphic language (car-heavy.js)

  if (HQ_ON && HEAVY_KINDS[kind]) {
    heavy = heavyBody(pb, kind, color, variant);
    ({ length, width, wheelZ, wheelX, wheelR } = heavy);
    seats = heavy.seats ?? null;
    extraAxle = heavy.extraAxle ?? null;
    wheelZRear = heavy.wheelZRear ?? null;
  } else if (kind === 'tourbus') {
    // open-top double-decker sightseeing bus: maroon body, a cream waist stripe and cream band at the deck
    // line, dark lower-deck windows, an open upper deck — waist-high sides with a rail, rows of seats
    length = 11.2; width = 2.55; wheelZ = 3.4; wheelX = 1.06; wheelR = 0.55;
    const L = length, W = width, CREAM = '#f3e6c4', DARKGLASS = '#27303f', SEAT = '#2f5fb8', RAIL = '#d6d7de', FLOOR = '#7d8290';
    pb.box(0, 1.6, 0, W, 2.3, L, color); // lower deck y 0.45..2.75
    pb.box(0, 0.62, 0, W + 0.04, 0.36, L - 0.2, darker(color, 0.7)); // skirt
    for (const sx of [-1, 1]) pb.box(sx * (W / 2 + 0.02), 1.15, 0, 0.035, 0.22, L - 0.5, CREAM); // cream waist stripe
    pb.box(0, 1.9, -0.3, W + 0.04, 0.95, L - 2.4, DARKGLASS); // lower-deck windows
    for (let z = -4.8; z <= 4.1; z += 1.3) pb.box(0, 1.9, z, W + 0.06, 0.95, 0.12, color); // window pillars
    pb.box(0, 2.66, 0, W + 0.05, 0.18, L - 0.08, CREAM); // band at the deck line
    pb.box(0, 1.75, L / 2 + 0.02, W - 0.2, 1.35, 0.06, DARKGLASS); // windscreen
    pb.box(0, 2.48, L / 2 + 0.04, W - 0.6, 0.24, 0.05, '#ffb02e', LAMP.sign); // destination sign
    pb.box(-W / 2 - 0.035, 1.55, L / 2 - 1.1, 0.05, 2.1, 1.0, DARKGLASS); // front door (curb side)
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.3), 0.82, L / 2 + 0.04, 0.42, 0.22, 0.06, '#fffbe6', LAMP.head);
      pb.box(s * (W / 2 - 0.3), 0.85, -L / 2 - 0.04, 0.3, 0.42, 0.06, '#ff3046', LAMP.tail);
      pb.box(s * (W / 2 + 0.22), 2.2, L / 2 - 0.35, 0.36, 0.08, 0.08, '#3d4250'); // mirrors
      pb.box(s * (W / 2 + 0.4), 1.95, L / 2 - 0.35, 0.1, 0.45, 0.22, '#3d4250');
    }
    pb.box(0, 0.5, L / 2 + 0.1, W + 0.04, 0.28, 0.18, '#3d4250'); // bumpers
    pb.box(0, 0.5, -L / 2 - 0.1, W + 0.04, 0.28, 0.18, '#3d4250');
    // the open upper deck
    const deck = 2.78;
    pb.box(0, deck, 0, W - 0.12, 0.06, L - 0.3, FLOOR);
    for (const sx of [-1, 1]) {
      pb.box(sx * (W / 2 - 0.06), deck + 0.4, 0, 0.12, 0.8, L - 0.12, color); // waist-high sides
      pb.box(sx * (W / 2 - 0.06), deck + 1.05, 0, 0.06, 0.06, L - 0.3, RAIL); // grab rail
      for (let z = -L / 2 + 0.6; z <= L / 2 - 0.5; z += 1.6) pb.box(sx * (W / 2 - 0.06), deck + 0.92, z, 0.05, 0.26, 0.05, RAIL);
    }
    for (const sz of [-1, 1]) pb.box(0, deck + 0.4, sz * (L / 2 - 0.12), W, 0.8, 0.12, color); // front / back
    pb.box(0, deck + 0.95, L / 2 - 0.1, W - 0.3, 0.3, 0.04, '#a9c4dc'); // little wind deflector
    pb.box(-W / 2 + 0.5, deck + 0.04, -L / 2 + 1.0, 0.75, 0.04, 1.5, '#2a2b32'); // stairwell (rear, curb side)
    seats = [];
    for (let z = L / 2 - 1.3; z >= -L / 2 + 2.1; z -= 0.92) {
      for (const x of [-0.92, -0.48, 0.48, 0.92]) {
        pb.box(x, deck + 0.3, z, 0.42, 0.1, 0.42, SEAT); // cushion
        pb.box(x, deck + 0.58, z - 0.2, 0.42, 0.5, 0.07, SEAT); // back
        pb.box(x, deck + 0.14, z, 0.1, 0.26, 0.1, '#3d4250'); // pedestal
        seats.push({ x, y: deck + 0.35, z: z + 0.02 });
      }
    }
  } else if (kind === 'tourcoach') {
    // Dave Matthews Band easter-egg tour coach (same shared geometry as the Orleans St bridge egg), with
    // the kerb-side entry door on the right for the Day 1 pickup at 520 S Michigan
    length = TOUR_COACH.length; width = TOUR_COACH.width;
    wheelZ = TOUR_COACH.wheelZ; wheelZRear = TOUR_COACH.wheelZRear;
    wheelX = TOUR_COACH.wheelX; wheelR = TOUR_COACH.wheelR;
    addTourCoach(pb, LAMP, { doorSide: -1, wheels: false });
  } else if (kind === 'plow') {
    // Streets & Sanitation winter truck: orange cab and salt hopper, a yellow plow blade angled across the
    // front, a spinner spreading salt at the back, amber beacons flashing on the cab roof (winter.js)
    length = 8.0; width = 2.5; wheelZ = 2.6; wheelX = 1.1; wheelR = 0.6;
    const L = length, W = width, DARK = '#2a2b32', DARKGLASS = '#27303f';
    pb.box(0, 0.78, 0, W - 0.2, 0.36, L - 0.6, DARK); // chassis
    pb.box(0, 1.85, L / 2 - 1.25, W, 1.9, 2.1, color); // cab
    pb.box(0, 2.3, L / 2 - 0.18, W - 0.3, 0.75, 0.05, DARKGLASS); // windscreen
    for (const s of [-1, 1]) pb.box(s * (W / 2 + 0.02), 2.3, L / 2 - 1.1, 0.05, 0.7, 1.3, DARKGLASS);
    pb.box(0, 2.84, L / 2 - 1.25, 1.4, 0.12, 0.4, DARK); // beacon bar
    for (const s of [-1, 1]) pb.box(s * 0.5, 3.02, L / 2 - 1.25, 0.34, 0.26, 0.3, '#ffb02e', LAMP.amber);
    pb.box(0, 1.95, -1.05, W, 1.7, 4.5, color); // salt hopper
    pb.box(0, 2.82, -1.05, W - 0.3, 0.06, 4.2, '#5a3d2a');
    pb.box(0, 2.9, -1.05, W - 0.5, 0.18, 3.6, '#e4ded6'); // the load of salt
    pb.box(0, 0.95, -L / 2 + 0.25, 0.9, 0.5, 0.5, DARK); // spreader chute
    pushGeoBox(pb, new THREE.CylinderGeometry(0.45, 0.45, 0.06, 10), 0, 0.62, -L / 2 + 0.25, '#9aa1ad'); // spinner
    // the blade: a slanted slab across the nose (left end forward), black cutting edge underneath
    const blade = (x0, z0, x1, z1, w, y0, y1, c) => {
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz), fx = dx / l, fz = dz / l, lx = fz * w / 2, lz = -fx * w / 2, pts = [];
      for (let i = 0; i < 8; i++) { const [bx, bz] = i & 4 ? [x1, z1] : [x0, z0], s = i & 1 ? 1 : -1; pts.push([bx + lx * s, i & 2 ? y1 : y0, bz + lz * s]); }
      pb.hexa(pts, c);
    };
    blade(-1.65, L / 2 + 1.35, 1.65, L / 2 + 0.65, 0.16, 0.3, 1.3, '#ffc21a');
    blade(-1.65, L / 2 + 1.42, 1.65, L / 2 + 0.72, 0.1, 0.18, 0.32, '#1d1d24');
    for (const s of [-1, 1]) pb.box(s * 0.6, 0.8, L / 2 + 0.35, 0.16, 0.16, 0.8, DARK); // blade arms
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.35), 1.15, L / 2 + 0.03, 0.4, 0.22, 0.06, '#fffbe6', LAMP.head);
      pb.box(s * (W / 2 - 0.3), 0.95, -L / 2 - 0.02, 0.3, 0.35, 0.06, '#ff3046', LAMP.tail);
      pb.box(s * (W / 2 - 0.2), 0.45, -L / 2 + 0.1, 0.5, 0.5, 0.04, '#1d1d24'); // mud flaps
    }
  } else if (kind === 'garbage') {
    // Chicago Streets & Sanitation garbage truck, as the department's own: light sky blue all over — a tall,
    // flat-fronted low-entry cab with a big two-pane windscreen (wipers parked at its top), a row of amber marker
    // lamps along the roof, the bronze bumper and lower front with the headlights and amber turn signals set in
    // it, bronze steps, the city seal and the department's lettering on the doors, big mirrors out on arms; the
    // rear-loader packer body standing taller than the cab, its top rounded off, framed panels high on its
    // sides and red / white reflective tape along its foot; the tailgate's hopper gaping at the back over the
    // loaders' riding steps, amber strobes on top (an ambient stop flashes them: ambient.js); bronze wheels on a
    // tandem rear axle. (No maker's badges.)
    length = 9.6; width = 2.5; wheelZ = 3.0; wheelX = 1.1; wheelR = 0.58; extraAxle = -1.62; hubColor = '#cbb08a';
    const L = length, W = width, DARK = '#2a2b32', DARKGLASS = '#2c3442', BRONZE = '#d2b690', SHADE = '#9fd2e6', STEEL = '#8c929e';
    const cabZ0 = L / 2 - 2.3, bodyZ1 = cabZ0 - 0.12, gateZ = -L / 2 + 1.9; // the cab's back · the body's front · the tailgate's front
    const side = (s, x) => s * (W / 2 + x); // a side face, x proud of it
    pb.box(0, 0.74, -0.2, W - 0.3, 0.36, L - 0.8, DARK); // chassis
    // the cab: a tall box, the glass raked back a touch, the roof over it
    pb.box(0, 1.4, L / 2 - 1.15, W, 1.2, 2.3, color); // y 0.8 … 2.0
    pb.box(0, 2.48, cabZ0 + 0.3, W, 0.96, 0.6, color); // rear pillars
    pb.taper(2.0, 2.96, { x: W / 2, z0: cabZ0 + 0.6, z1: L / 2 }, { x: W / 2 - 0.05, z0: cabZ0 + 0.6, z1: L / 2 - 0.16 }, DARKGLASS);
    pb.box(0, 3.08, L / 2 - 1.2, W, 0.24, 2.2, color); // roof
    const raked = (x0, x1, y0, y1, t, c) => { // a strip on the raked windscreen, standing just proud of it
      const p = [], z = (y) => L / 2 - ((y - 2.0) / 0.96) * 0.16;
      for (let i = 0; i < 8; i++) { const y = i & 2 ? y1 : y0; p.push([i & 1 ? x1 : x0, y, z(y) + (i & 4 ? t : 0)]); }
      pb.hexa(p, c);
    };
    raked(-0.07, 0.07, 2.0, 2.96, 0.04, color); // the windscreen's middle pillar
    raked(-W / 2, W / 2, 2.0, 2.06, 0.03, color); // and its frame along the foot
    for (const x of [-0.62, 0.55]) raked(x - 0.02, x + 0.02, 2.4, 2.9, 0.05, DARK); // wipers, parked up top
    for (let i = 0; i < 5; i++) pb.box(-0.9 + i * 0.45, 3.22, L / 2 - 0.12, 0.14, 0.07, 0.08, '#ffb02e'); // roof marker lamps
    pb.box(0, 1.55, L / 2 + 0.01, 1.4, 0.5, 0.04, SHADE); // the panel on the nose
    // the bronze lower front: bumper and fascia wrapping round the corners, lamps set in it, a plate
    pb.box(0, 0.85, L / 2 - 0.15, W + 0.04, 0.7, 0.5, BRONZE);
    pb.box(0, 0.5, L / 2 + 0.12, W + 0.08, 0.26, 0.24, BRONZE); // bumper
    pb.box(0, 0.78, L / 2 + 0.11, 0.42, 0.2, 0.02, '#f2f2ec'); // plate
    for (const s of [-1, 1]) {
      pb.box(s * 0.82, 1.0, L / 2 + 0.11, 0.36, 0.22, 0.03, '#fffbe6', LAMP.head);
      pb.box(s * 1.08, 0.96, L / 2 + 0.11, 0.14, 0.26, 0.03, '#ff9a2a'); // turn signal
      pb.box(s * (W / 2 - 0.14), 0.42, L / 2 - 0.85, 0.34, 0.34, 0.66, BRONZE); // the low-entry step
      // the door: its seams, the low window by the step, the city seal and the department's lettering
      pb.box(side(s, 0.005), 1.6, L / 2 - 0.12, 0.02, 2.5 - 0.9, 0.04, DARK);
      pb.box(side(s, 0.005), 1.6, cabZ0 + 0.66, 0.02, 1.6, 0.04, DARK);
      pb.box(side(s, 0.015), 1.25, L / 2 - 0.42, 0.03, 0.62, 0.26, DARKGLASS);
      const seal = (r, dx, c) => pushGeoBox(pb, new THREE.CylinderGeometry(r, r, 0.02, 14).rotateZ(Math.PI / 2), side(s, dx), 1.5, L / 2 - 1.15, c);
      seal(0.19, 0.02, '#2b3d58');
      seal(0.15, 0.03, '#f4f4ee');
      seal(0.07, 0.04, '#c9a64a');
      for (const [y, l] of [[1.86, 0.62], [1.78, 0.5]]) pb.box(side(s, 0.015), y, L / 2 - 1.15, 0.02, 0.045, l, '#2b3d58');
      // mirrors: an arm out from the windscreen pillar, a tall glass in a blue housing, a round one under it
      pb.box(side(s, 0.18), 2.7, L / 2 - 0.12, 0.36, 0.05, 0.05, DARK);
      pb.box(side(s, 0.38), 2.42, L / 2 - 0.12, 0.1, 0.6, 0.28, color);
      pb.box(side(s, 0.38), 1.95, L / 2 - 0.12, 0.1, 0.2, 0.2, DARK);
      pb.box(side(s, -0.05), 0.72, 1.7, 0.5, 0.5, 1.0, DARK); // battery / tank box behind the front wheel
    }
    // the packer body, taller than the cab, its top rounded off; a dark gap between it and the cab
    const bz = (bodyZ1 + gateZ) / 2, bl = bodyZ1 - gateZ;
    pb.box(0, 2.1, cabZ0 - 0.06, W - 0.2, 2.2, 0.12, DARK);
    for (const s of [-1, 1]) pb.box(side(s, 0.01), 2.05, bodyZ1 - 0.28, 0.02, 1.7, 0.44, DARK); // the dark panel at its front corner
    pb.box(0, 2.2, bz, W, 2.4, bl, color); // y 1.0 … 3.4
    pb.taper(3.4, 3.7, { x: W / 2, z0: gateZ, z1: bodyZ1 }, { x: W / 2 - 0.3, z0: gateZ, z1: bodyZ1 - 0.1 }, color);
    for (const s of [-1, 1]) {
      pb.box(side(s, 0.01), 1.06, bz, 0.03, 0.12, bl, SHADE); // its foot
      for (let z = gateZ + 0.1, k = 0; z < bodyZ1 - 0.2; z += 0.3, k++) pb.box(side(s, 0.025), 1.2, z + 0.15, 0.02, 0.08, 0.3, k % 2 ? '#f4f4f0' : '#d8323c'); // reflective tape
      for (const zc of [gateZ + 0.85, gateZ + 2.15]) { // framed panels high up toward the back
        for (const dy of [-0.5, 0.5]) pb.box(side(s, 0.02), 2.6 + dy, zc, 0.03, 0.06, 1.1, '#d3e5ec');
        for (const dz of [-0.55, 0.55]) pb.box(side(s, 0.02), 2.6, zc + dz, 0.03, 1.06, 0.06, '#d3e5ec');
      }
    }
    // the tailgate: tall where it meets the body, sloping down and back to the hopper's sill
    const gate = [];
    for (let i = 0; i < 8; i++) {
      const top = !!(i & 2), front = !!(i & 4);
      gate.push([(i & 1 ? 1 : -1) * (top ? W / 2 - 0.12 : W / 2), top ? (front ? 3.7 : 3.1) : 0.95, front ? gateZ : top ? -L / 2 + 0.5 : -L / 2]);
    }
    pb.hexa(gate, color);
    const zb = (y) => -L / 2 + ((y - 0.95) / 2.15) * 0.5; // its sloping back face at height y
    const plate = (x0, x1, y0, y1, out, c) => { // a thin plate standing proud of that face
      const p = [];
      for (let i = 0; i < 8; i++) { const y = i & 2 ? y1 : y0; p.push([i & 1 ? x1 : x0, y, zb(y) - (i & 4 ? 0 : out)]); }
      pb.hexa(p, c);
    };
    plate(-W / 2 + 0.3, W / 2 - 0.3, 1.05, 1.95, 0.03, '#15161b'); // the hopper's mouth
    plate(-W / 2 + 0.4, W / 2 - 0.4, 1.55, 1.9, 0.045, '#5a5f6a'); // the packer blade in it
    for (let x = -W / 2 + 0.15, k = 0; x < W / 2 - 0.2; x += 0.3, k++) plate(x, x + 0.3, 2.2, 2.28, 0.02, k % 2 ? '#f4f4f0' : '#d8323c'); // tape across the back
    pb.box(0, 0.98, -L / 2 - 0.05, W - 0.2, 0.14, 0.3, STEEL); // the sill
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.17), 1.25, zb(1.25) - 0.04, 0.22, 0.3, 0.06, '#ff3046', LAMP.tail);
      pb.box(s * (W / 2 - 0.25), 3.2, -L / 2 + 0.62, 0.22, 0.18, 0.22, '#ffb02e', LAMP.amber); // tailgate strobes
      pb.box(s * (W / 2 - 0.35), 0.58, -L / 2 - 0.12, 0.6, 0.08, 0.42, STEEL); // riding steps
      pb.box(side(s, 0.06), 1.9, -L / 2 + 0.65, 0.05, 1.2, 0.05, STEEL); // grab bars
      for (const y of [1.35, 2.45]) pb.box(side(s, 0.03), y, -L / 2 + 0.65, 0.08, 0.05, 0.05, STEEL);
      // the tailgate's lift ram, slanting up the side
      const ram = [];
      for (let i = 0; i < 8; i++) { const e = i & 4, t = 0.06; ram.push([side(s, 0.07) + (i & 1 ? t : -t), (e ? 1.3 : 2.9) + (i & 2 ? t : -t), e ? gateZ + 0.2 : -L / 2 + 0.6]); }
      pb.hexa(ram, DARK);
      pb.box(s * (W / 2 - 0.25), 0.45, -wheelZ - 0.75, 0.5, 0.55, 0.04, '#1d1d24'); // mud flaps
    }
  } else if (kind === 'bus') {
    // CTA 40-ft low-floor bus: white body, dark window band, blue skirt, red pinstripe, amber sign
    length = 12; width = 2.6; wheelZ = 3.3; wheelX = 1.08; wheelR = 0.52;
    const L = length, W = width, BLUE = '#1d5aa8', RED = '#c8323c', DARKGLASS = '#27303f';
    pb.box(0, 1.75, 0, W, 2.6, L, color); // body y 0.45..3.05
    pb.box(0, 0.7, 0, W + 0.04, 0.5, L - 0.2, BLUE);
    pb.box(0, 1.03, 0, W + 0.05, 0.1, L - 0.3, RED);
    pb.box(0, 2.02, -0.3, W + 0.04, 1.1, L - 2.6, DARKGLASS); // side window band
    for (let z = -4.6; z <= 3.6; z += 1.4) pb.box(0, 2.02, z, W + 0.06, 1.1, 0.12, color); // window pillars
    // front: big windscreen, destination sign, route box, headlights, bumper, bike rack
    pb.box(0, 1.85, L / 2 + 0.02, W - 0.2, 1.5, 0.06, DARKGLASS);
    pb.box(0, 2.82, L / 2 + 0.03, W - 0.5, 0.3, 0.06, '#15171d');
    pb.box(0, 2.82, L / 2 + 0.06, W - 0.9, 0.13, 0.03, '#ffb02e', LAMP.sign);
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.3), 0.82, L / 2 + 0.04, 0.42, 0.22, 0.06, '#fffbe6', LAMP.head);
      pb.box(s * (W / 2 - 0.3), 0.82, -L / 2 - 0.04, 0.3, 0.4, 0.06, '#ff3046', LAMP.tail);
      pb.box(s * (W / 2 + 0.22), 2.3, L / 2 - 0.35, 0.36, 0.08, 0.08, '#3d4250'); // mirror arms
      pb.box(s * (W / 2 + 0.4), 2.05, L / 2 - 0.35, 0.1, 0.45, 0.22, '#3d4250');
    }
    pb.box(0, 0.5, L / 2 + 0.1, W + 0.04, 0.28, 0.18, '#3d4250');
    pb.box(0, 1.0, L / 2 + 0.35, 1.6, 0.06, 0.5, '#9aa1ad'); // bike rack
    // doors on the curb (right, −x) side: front and middle, plus a CTA logo tile
    for (const z of [4.6, -0.2]) pb.box(-W / 2 - 0.035, 1.6, z, 0.05, 2.25, 1.15, DARKGLASS);
    pb.box(W / 2 + 0.035, 1.55, 2.4, 0.05, 0.55, 0.55, BLUE);
    pb.box(W / 2 + 0.05, 1.55, 2.4, 0.04, 0.2, 0.3, '#ffffff');
    // rear window, roof AC pod
    pb.box(0, 2.3, -L / 2 - 0.02, W - 0.6, 0.6, 0.05, DARKGLASS);
    pb.box(0, 3.22, 1.8, 1.9, 0.34, 3.2, '#d9dce4');
    pb.box(0, 3.08, -3.6, 1.5, 0.1, 2.2, '#c6cad4');
  } else if (kind === 'van') {
    length = 5.6;
    width = 2.4;
    wheelZ = 1.8;
    wheelR = 0.55;
    const cargo = '#f4f1f6';
    pb.box(0, 0.85, 1.95, 2.3, 0.9, 1.6, color); // cab lower
    pb.taper(1.3, 2.15, { x: 1.12, z0: 1.15, z1: 2.55 }, { x: 1.05, z0: 1.15, z1: 2.1 }, GLASS);
    pb.box(0, 2.2, 1.6, 2.16, 0.12, 0.95, color);
    pb.box(0, 1.65, -0.85, 2.46, 2.5, 3.9, cargo); // cargo box
    pb.box(0, 1.35, -0.85, 2.5, 0.5, 3.92, color); // livery stripe
    pb.box(0, 0.62, 2.78, 2.4, 0.3, 0.2, TRIM);
    pb.box(0, 0.62, -2.83, 2.4, 0.3, 0.2, TRIM);
    for (const s of [-1, 1]) {
      pb.box(s * 0.75, 1.0, 2.76, 0.5, 0.26, 0.06, '#fff6d8', LAMP.head);
      pb.box(s * 0.95, 0.95, -2.82, 0.4, 0.3, 0.06, '#e8384a', LAMP.tail);
    }
  } else if (kind === 'fire') {
    // Chicago fire engine: red cab with the white CFD roof, red body with chrome roll-up lockers and a
    // white rub stripe, ladder rack and hose bed on top, red / white lightbar; the deck gun (water
    // cannon) is a separate turret added below so Fire Dispatch can aim it
    length = 8.4;
    width = 2.5;
    wheelR = 0.6;
    wheelZ = 2.75;
    wheelX = 1.1;
    const red = color, white = '#f4f2ec', chrome = '#cfd2da', dark = '#2a2b32';
    pb.box(0, 0.62, 0, width - 0.2, 0.3, length - 0.4, dark); // chassis
    pb.box(0, 1.62, 3.05, width, 1.75, 2.2, red); // cab
    pb.taper(1.75, 2.45, { x: width / 2 - 0.06, z0: 2.2, z1: 4.18 }, { x: width / 2 - 0.12, z0: 2.2, z1: 3.95 }, GLASS); // windscreen + side glass
    pb.box(0, 2.52, 3.05, width, 0.14, 2.24, white); // the white cab roof
    pb.box(0, 1.72, -1.2, width, 2.1, 5.9, red); // body
    for (const sx of [-1, 1]) {
      for (const z of [0.6, -1.25, -3.05]) pb.box(sx * (width / 2 + 0.015), 1.75, z, 0.04, 1.3, 1.6, chrome); // lockers
      pb.box(sx * (width / 2 + 0.02), 0.95, -0.6, 0.04, 0.16, 7.2, white); // rub stripe
      pb.box(sx * (width / 2 + 0.02), 2.15, 3.05, 0.04, 0.42, 1.6, '#2c3442'); // cab side window
    }
    pb.box(0, 2.82, -2.1, width - 0.6, 0.12, 3.6, dark); // hose bed
    for (const sx of [-1, 1]) pb.box(sx * 0.78, 3.05, -1.5, 0.1, 0.1, 5.2, chrome); // ladder rails
    for (let z = -3.9; z <= 0.9; z += 0.6) pb.box(0, 3.05, z, 1.56, 0.06, 0.08, chrome); // rungs
    // front: chrome bumper, grille, headlights; rear: step and tail lights
    pb.box(0, 0.72, length / 2 + 0.08, width + 0.1, 0.32, 0.3, chrome);
    pb.box(0, 1.3, length / 2 + 0.02, 1.2, 0.7, 0.06, chrome);
    for (const s2 of [-1, 1]) {
      pb.box(s2 * 0.9, 1.25, length / 2 + 0.03, 0.38, 0.26, 0.06, '#fffbe6', LAMP.head);
      pb.box(s2 * (width / 2 - 0.25), 1.05, -length / 2 + 0.17, 0.32, 0.32, 0.06, '#ff3046', LAMP.tail);
      pb.box(s2 * (width / 2 + 0.12), 2.1, 4.0, 0.14, 0.4, 0.22, dark); // mirrors
    }
    pb.box(0, 0.62, -length / 2 + 0.15, width - 0.2, 0.18, 0.5, '#8c909c'); // rear step
    // red / white lightbar on the cab roof
    pb.box(0, 2.66, 3.3, 2.0, 0.14, 0.42, dark);
    [-0.75, -0.25, 0.25, 0.75].forEach((x, k) => pb.box(x, 2.8, 3.3, 0.46, 0.16, 0.36, k % 2 ? white : '#ff3a46', k % 2 ? LAMP.fireW : LAMP.policeR));
  } else if (kind === 'ambulance') {
    // Chicago Fire Department ambulance: white cab and box module, red stripe bands and a Star of Life on
    // the module, red / white lightbar on the cab plus red module corner lamps; the rear doors are
    // separate hinged panels (added below) so Medevac can swing them open
    length = 6.4;
    width = 2.45;
    wheelR = 0.52;
    wheelZ = 2.15;
    wheelX = 1.06;
    const white = '#f4f4f0', red = '#d42a30', dark = '#2a2b32';
    pb.box(0, 0.55, 0, width - 0.2, 0.26, length - 0.5, dark); // chassis
    pb.box(0, 1.2, 2.25, width - 0.1, 1.05, 1.8, white); // cab lower
    pb.taper(1.72, 2.35, { x: width / 2 - 0.1, z0: 1.4, z1: 3.15 }, { x: width / 2 - 0.16, z0: 1.4, z1: 2.75 }, GLASS); // cab glass
    pb.box(0, 2.38, 2.15, width - 0.2, 0.08, 1.5, white);
    pb.box(0, 1.75, -0.95, width, 2.6, 4.4, white); // the box module
    for (const sx of [-1, 1]) {
      pb.box(sx * (width / 2 + 0.012), 1.45, -0.95, 0.03, 0.34, 4.4, red); // stripe band
      pb.box(sx * (width / 2 + 0.012), 0.82, -0.2, 0.03, 0.16, 5.6, red); // lower stripe
      // the Star of Life: blue star on a red disc, on each side of the module (u × v = n, the face outwards)
      starOfLife(pb, [sx * (width / 2 + 0.006), 2.25, -0.95], [0, 0, -sx], [0, 1, 0], [sx, 0, 0], 0.46, { step: 0.008 });
      pb.box(sx * (width / 2 + 0.02), 1.95, 2.3, 0.03, 0.42, 0.8, '#2c3442'); // cab side window
      pb.box(sx * (width / 2 + 0.1), 1.8, 2.95, 0.12, 0.36, 0.2, dark); // mirrors
      pb.box(sx * (width / 2 - 0.12), 3.0, -3.0, 0.22, 0.14, 0.22, '#ff3a46', LAMP.policeR); // module corner lamps
      pb.box(sx * (width / 2 - 0.12), 3.0, 1.1, 0.22, 0.14, 0.22, '#ff3a46', LAMP.policeR);
    }
    pb.box(0, 3.06, -0.95, width - 0.3, 0.04, 4.1, '#e9e8e2'); // module roof
    pb.box(0, 0.72, length / 2 + 0.05, width + 0.04, 0.3, 0.26, '#cfd2da'); // front bumper
    pb.box(0, 1.15, length / 2 - 0.02, 1.2, 0.5, 0.06, dark); // grille
    for (const s2 of [-1, 1]) {
      pb.box(s2 * 0.82, 1.15, length / 2 - 0.01, 0.4, 0.24, 0.06, '#fffbe6', LAMP.head);
      pb.box(s2 * (width / 2 - 0.18), 1.2, -length / 2 + 0.12, 0.22, 0.42, 0.06, '#ff3046', LAMP.tail);
    }
    pb.box(0, 0.62, -length / 2 + 0.1, width - 0.3, 0.16, 0.4, '#8c909c'); // rear step
    // red / white lightbar across the cab roof
    pb.box(0, 2.48, 2.2, 1.9, 0.12, 0.38, dark);
    [-0.7, -0.24, 0.24, 0.7].forEach((x, k) => pb.box(x, 2.6, 2.2, 0.42, 0.14, 0.32, k % 2 ? white : '#ff3a46', k % 2 ? LAMP.fireW : LAMP.policeR));
  } else if (kind === 'import' || kind === 'tuner') {
    // street-race tuners (generic '90s import styling). 'import': the player's bright orange coupe — long
    // rounded nose, bubble cabin, a tall hoop wing and angular side graphics. 'tuner' rivals (variant 0–2):
    // a boxy coupe with racing stripes, a smooth fastback with a ducktail and shard graphics, and a
    // coupe with a tall wing and purple graphics.
    const v = kind === 'import' ? 'hero' : ['boxy', 'fastback', 'winged'][variant % 3];
    length = v === 'boxy' ? 4.7 : 4.55;
    width = 2.3;
    wheelR = 0.5;
    wheelZ = 1.5;
    wheelX = 1.04;
    const bodyTop = v === 'boxy' ? 1.12 : 1.02, cabTop = v === 'boxy' ? 1.66 : 1.56, TINT = '#262c3a';
    const graphic = v === 'hero' ? '#8fe23a' : v === 'winged' ? '#e8b21f' : '#1d1d24'; // (the hero's lime green flames)
    const zRear = tunerBody(pb, { L: length, W: width, bodyTop, wheelZ, wheelR, color, flareColor: darker(color, 0.78) });
    pb.taper(bodyTop, cabTop,
      { x: width / 2 - 0.12, z0: v === 'boxy' ? -1.5 : -1.35, z1: 0.75 },
      { x: width / 2 - 0.32, z0: v === 'boxy' ? -1.05 : -0.75, z1: 0.05 }, TINT); // cabin glass
    pb.box(0, cabTop + 0.04, v === 'boxy' ? -0.5 : -0.35, width - 0.66, 0.09, v === 'boxy' ? 1.05 : 0.78, color); // roof
    // liveries
    if (v === 'boxy') for (const s2 of [-1, 1]) {
      pb.box(s2 * 0.3, bodyTop + 0.012, 1.3, 0.24, 0.03, 1.8, '#f4f4f0'); // racing stripes over hood, roof and deck
      pb.box(s2 * 0.3, cabTop + 0.09, -0.5, 0.24, 0.03, 1.0, '#f4f4f0');
      pb.box(s2 * 0.3, bodyTop + 0.012, -1.85, 0.24, 0.03, 0.75, '#f4f4f0');
    } else for (const sx of [-1, 1]) { // angular side graphics (tribal-ish shards) along the doors, between the arches
      const x = sx * (width / 2 + 0.012);
      for (const [z0, z1, y0, y1] of [[0.85, 0.3, 0.62, 0.8], [0.45, -0.2, 0.58, 0.86], [0.05, -0.68, 0.6, 0.89]]) {
        const c = [];
        for (let i = 0; i < 8; i++) { // a slanted shard: thin box whose top edge leans back
          const t = i & 4 ? 1 : 0, up = i & 2 ? 1 : 0, out = i & 1 ? 0.03 : 0;
          c.push([x + sx * out, (up ? y1 : y0) + (t ? -0.1 : 0.1) * up, (t ? z1 : z0) + (up ? -0.25 : 0)]);
        }
        pb.hexa(sx < 0 ? c.map((_, k) => c[k ^ 1]) : c, graphic); // (mirrored: keep bit 0 on +x, or the left side's faces turn inward and cull)
      }
    }
    // wings: the hero's tall silver one on silver posts, the fastback's ducktail, tall plates on the boxy and winged coupes
    if (v === 'fastback') pb.box(0, bodyTop + 0.08, -length / 2 + 0.25, width - 0.3, 0.1, 0.4, darker(color, 0.85));
    else {
      const wy = v === 'hero' ? 1.58 : v === 'winged' ? 1.5 : 1.42, wz = -length / 2 + 0.32, wing = v === 'hero' ? '#d3d6de' : '#1d1d24';
      for (const sx of [-1, 1]) pb.box(sx * (width / 2 - 0.3), (bodyTop + wy) / 2, wz + 0.05, 0.12, wy - bodyTop, 0.22, wing);
      pb.box(0, wy, wz, width - 0.1, 0.07, 0.5, wing);
      for (const sx of [-1, 1]) pb.box(sx * (width / 2 - 0.05), wy - 0.06, wz, 0.04, 0.22, 0.56, '#1d1d24'); // end plates
    }
    // lights (the headlights on the fenders' noses, the tail lights on the tail), bumper, mirrors
    for (const s2 of [-1, 1]) {
      pb.box(s2 * 0.85, 0.84, length / 2 - 0.155, 0.46, 0.12, 0.06, '#fffbe6', LAMP.head);
      pb.box(s2 * (width / 2 - 0.42), bodyTop - 0.2, zRear - 0.02, 0.58, 0.2, 0.06, '#ff3046', LAMP.tail);
      pb.box(s2 * (width / 2 + 0.09), bodyTop + 0.1, 0.55, 0.14, 0.12, 0.22, darker(color, 0.85));
    }
    pb.box(0, 0.5, length / 2 - 0.05, width - 0.2, 0.18, 0.12, '#1d1d24'); // front lip
    pb.box(0, 0.58, zRear - 0.05, width - 0.06, 0.24, 0.14, darker(color, 0.85)); // rear bumper
    for (const s2 of [-0.3, 0.3]) pb.box(s2, 0.52, zRear - 0.14, 0.16, 0.12, 0.12, '#9aa0ad'); // twin exhausts
  } else if (kind === 'suv') {
    // a family SUV in the sedan's toy proportions, taller and boxier: big wheels in dark plastic arches over a dark
    // cladding band, a high flat hood, a long glasshouse to a tailgate raked forward a touch (not a wagon's upright
    // back), body-colour pillars splitting it into three windows a side, roof rails, a roof spoiler, tall tail lamps
    // in the rear corners
    length = 5.0; width = 2.35; wheelZ = 1.62; wheelX = 1.07; wheelR = 0.58;
    const L = length, W = width, bodyTop = 1.36, cabTop = 2.2, CLAD = TRIM, zr = -L / 2 + 0.06, zt = zr + SUV_RAKE;
    pb.box(0, (0.56 + bodyTop) / 2, 0, W, bodyTop - 0.56, L - 0.1, color); // body y 0.56 … 1.36
    pb.box(0, 0.47, 0, W - 0.1, 0.26, L - 0.9, darker(color, 0.62)); // sill / underbody shadow band
    for (const sx of [-1, 1]) pb.box(sx * (W / 2 + 0.012), 0.66, 0, 0.03, 0.2, L - 0.5, CLAD); // cladding along the doors' foot
    pb.box(0, bodyTop + 0.03, 1.72, W - 0.4, 0.06, 1.2, darker(color, 1.08)); // flat hood panel
    pb.box(0, bodyTop + 0.01, 1.08, W - 0.26, 0.05, 0.08, TRIM); // shut line at the glass
    // the glasshouse: a raked windscreen up front, the back flush with the tailgate at its foot and leaning forward
    const xb = W / 2 - 0.07, xt = W / 2 - 0.2;
    pb.taper(bodyTop, cabTop, { x: xb, z0: zr, z1: 1.04 }, { x: xt, z0: zt, z1: 0.38 }, GLASS);
    for (const sx of [-1, 1]) {
      for (const [z0, z1] of [[-0.28, -0.1], [-1.46, -1.3]]) slantPillar(pb, sx, z0, z1, bodyTop, cabTop, xb, xt, color); // B, C
      slantPillar(pb, sx, zr - 0.01, -1.85, bodyTop, cabTop, xb, xt, color, zt - 0.01, -1.85); // the wide D, leaning with the back
    }
    rearPanel(pb, zr, zt, bodyTop, cabTop, xb, xt, color, '#2c3442', 0.15); // the tailgate round its darker glass
    pb.box(0, cabTop + 0.05, (zt + 0.38) / 2, W - 0.36, 0.12, 0.42 - zt, color); // roof panel
    for (const sx of [-1, 1]) pb.box(sx * (W / 2 - 0.32), cabTop + 0.14, -0.85, 0.07, 0.07, 2.1, TRIM); // roof rails
    pb.box(0, cabTop + 0.08, zt - 0.08, W - 0.5, 0.08, 0.22, darker(color, 0.86)); // roof spoiler over the tailgate glass
    // fender flares over every wheel, in the dark cladding
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pb.box(sx * (W / 2 + 0.06), wheelR + 0.24, sz * wheelZ, 0.16, 0.36, wheelR * 2 + 0.48, CLAD);
    }
    // front: an upright grille between the lamps; fat two-tone bumpers both ends, a skid plate under the front one
    pb.box(0, bodyTop - 0.24, L / 2 - 0.02, W - 1.2, 0.34, 0.06, TYRE);
    for (const sz of [-1, 1]) {
      pb.box(0, 0.7, sz * (L / 2 + 0.06), W + 0.12, 0.38, 0.3, BUMPER);
      pb.box(0, 0.46, sz * (L / 2 + 0.04), W - 0.1, 0.14, 0.26, CLAD);
    }
    pb.box(0, 0.5, L / 2 + 0.2, W - 1.0, 0.1, 0.06, HUB); // skid plate
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.38), bodyTop - 0.22, L / 2 + 0.03, 0.5, 0.26, 0.08, '#fffbe6', LAMP.head); // headlights
      pb.box(s * (W / 2 - 0.08), bodyTop - 0.22, L / 2 + 0.03, 0.14, 0.18, 0.08, '#ffb21a'); // indicators
      pb.box(s * (W / 2 - 0.14), bodyTop - 0.2, -L / 2 - 0.03, 0.22, 0.42, 0.08, '#ff3046', LAMP.tail); // tall tail lamps, up to the glass
      pb.box(s * (W / 2 + 0.1), bodyTop + 0.14, 0.86, 0.16, 0.16, 0.26, darker(color, 0.85)); // mirrors
    }
  } else if (kind === 'pickup') {
    // a full-size pickup in the same toy style: a tall square nose with a big grille, a crew cab, and an open bed
    // behind it — dark liner floor, the rear wheel wells showing, a tailgate with its handle; chunky arches,
    // running boards, amber marker lamps over the windscreen, big tow mirrors
    length = 5.5; width = 2.35; wheelZ = 1.75; wheelX = 1.07; wheelR = 0.58;
    const L = length, W = width, bodyTop = 1.34, cabTop = 2.1, LINER = TRIM;
    const cabBack = -0.62, zr = cabBack + 0.02, bedZ0 = -L / 2 + 0.04, bedZ1 = cabBack - 0.1, bedFloor = 0.96, wall = 0.1;
    const bedZ = (bedZ0 + bedZ1) / 2, bedL = bedZ1 - bedZ0;
    // the nose and cab: full width from the grille back to the cab's back wall
    pb.box(0, (0.56 + bodyTop) / 2, (L / 2 - 0.05 + cabBack) / 2, W, bodyTop - 0.56, L / 2 - 0.05 - cabBack, color);
    pb.box(0, 0.47, -0.1, W - 0.1, 0.26, L - 1.0, darker(color, 0.62)); // sill / underbody shadow band
    pb.box(0, bodyTop + 0.04, 1.78, W - 0.36, 0.08, 1.4, darker(color, 1.08)); // the hood's raised dome
    pb.box(0, bodyTop + 0.01, 1.0, W - 0.26, 0.05, 0.08, TRIM); // shut line at the glass
    const xb = W / 2 - 0.07, xt = W / 2 - 0.2;
    pb.taper(bodyTop, cabTop, { x: xb, z0: zr, z1: 0.96 }, { x: xt, z0: zr, z1: 0.32 }, GLASS); // the crew cab's glass
    for (const sx of [-1, 1]) for (const [z0, z1] of [[-0.2, -0.04], [zr - 0.01, zr + 0.12]]) {
      slantPillar(pb, sx, z0, z1, bodyTop, cabTop, xb, xt, color); // B between the doors' windows, C at the cab's back
    }
    rearPanel(pb, zr, zr, bodyTop, cabTop, xb, xt, color, '#2c3442', 0.2); // the cab's back wall and its window
    pb.box(0, cabTop + 0.05, (zr + 0.36) / 2, W - 0.36, 0.12, 0.38 - zr, color); // roof panel
    for (let i = -1; i <= 1; i++) pb.box(i * 0.42, cabTop + 0.14, 0.27, 0.18, 0.06, 0.08, '#ffb21a'); // cab roof marker lamps
    // the bed: side walls and a front wall in the paint (rail caps on top), a liner floor, the tailgate at the back
    pb.box(0, bedFloor + 0.02, bedZ + 0.05, W - 2 * wall, 0.04, bedL - 0.1, LINER); // floor
    for (const sx of [-1, 1]) {
      pb.box(sx * (W / 2 - wall / 2), (0.56 + bodyTop) / 2, bedZ, wall, bodyTop - 0.56, bedL, color); // side wall
      pb.box(sx * (W / 2 - wall / 2), bodyTop + 0.02, bedZ, wall + 0.02, 0.04, bedL, TRIM); // rail cap
      pb.box(sx * (W / 2 - wall - 0.17), bedFloor + 0.14, -wheelZ, 0.34, 0.26, wheelR * 2 + 0.2, LINER); // the wheel well, in the bed
    }
    pb.box(0, (bedFloor + bodyTop) / 2, bedZ1 + 0.05, W - 2 * wall, bodyTop - bedFloor, 0.1, color); // the bed's front wall
    pb.box(0, (0.6 + bodyTop) / 2, bedZ0 + 0.05, W - 0.02, bodyTop - 0.6, 0.1, color); // tailgate
    pb.box(0, bodyTop - 0.12, bedZ0 - 0.005, 0.36, 0.08, 0.03, TRIM); // its handle
    // chunky arches, and a running board under the doors
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pb.box(sx * (W / 2 + 0.06), wheelR + 0.24, sz * wheelZ, 0.16, 0.36, wheelR * 2 + 0.48, darker(color, 0.8));
    }
    for (const sx of [-1, 1]) pb.box(sx * (W / 2 + 0.07), 0.44, 0.15, 0.18, 0.06, 1.5, TRIM);
    // front: a big grille between the lamps, a fat bumper; rear: a step bumper, tall tail lamps on the bed's corners
    pb.box(0, bodyTop - 0.3, L / 2 - 0.02, W - 0.9, 0.5, 0.06, TYRE);
    pb.box(0, bodyTop - 0.3, L / 2 + 0.005, W - 1.3, 0.06, 0.03, BUMPER); // a bar across it
    pb.box(0, 0.72, L / 2 + 0.04, W + 0.12, 0.4, 0.3, BUMPER);
    pb.box(0, 0.48, L / 2 + 0.02, W - 0.1, 0.14, 0.26, TRIM);
    pb.box(0, 0.66, -L / 2 - 0.08, W + 0.06, 0.28, 0.26, BUMPER); // step bumper
    pb.box(0, 0.47, -L / 2 - 0.06, W - 0.4, 0.12, 0.2, TRIM);
    for (const s of [-1, 1]) {
      pb.box(s * (W / 2 - 0.3), bodyTop - 0.24, L / 2 + 0.005, 0.44, 0.3, 0.06, '#fffbe6', LAMP.head); // headlights
      pb.box(s * (W / 2 - 0.06), bodyTop - 0.24, L / 2 - 0.02, 0.12, 0.22, 0.06, '#ffb21a'); // indicators
      pb.box(s * (W / 2 - 0.08), 1.1, -L / 2 + 0.005, 0.16, 0.42, 0.06, '#ff3046', LAMP.tail); // tail lamps
      pb.box(s * (W / 2 + 0.14), bodyTop + 0.16, 0.78, 0.2, 0.2, 0.26, darker(color, 0.85)); // big tow mirrors
    }
  } else if (kind === 'sport') {
    // the hero: a '70s muscle coupe, as on the game's icon — long hood with a power bulge, fastback
    // glasshouse in near-black glass, ducktail, and the rear the chase cam lives behind: a black tail
    // panel with two wide glowing light bars, a chrome bumper and a plate
    length = 5.0;
    width = 2.4;
    // a short, well-damped suspension and wheels tucked in under the arches: the top of a tyre (2 × wheelR)
    // must stay below the hood line (bodyTop) even at full body roll, or the front tyres poke up through
    // the hood in the corners and over bumps
    wheelR = 0.5;
    wheelZ = 1.6;
    wheelX = 1.04;
    const bodyTop = 1.16, cabTop = 1.68, TINT = '#20242f', CHROME = '#d4d6de';
    // Rounded wheel arches cut into the body's sides, a thin darker flare round each. Standing still or at full lock
    // (the fronts steer ±0.45 rad) no tyre touches the body: each arch is wide enough at the shoulders for a steered
    // tyre's corners and cut back to a core inside its inner corner, its wall dark. The body leans on the un-leaned
    // wheels (updateVisual: roll ±0.07, pitch ±0.035 rad: up to 15 cm at a corner, nearly all the body there is over
    // a tyre), so leaning hard the tyre tucks up behind the arch's edge like a compressed spring, never out through
    // the hood. Body side and flare both stand well inside the tyre's outer face: nothing flickers against it.
    const zEnd = length / 2 - 0.05, A = 0.62, H = 0.62, FLARE = 0.045, coreX = 0.54, sideX = width / 2;
    sportArches(pb, { wheelZ, wheelR, A, H, flare: FLARE, coreX, sideX, top: bodyTop, color, flareColor: darker(color, 0.8) });
    pb.box(0, (0.5 + bodyTop) / 2, 0, width, bodyTop - 0.5, 2 * (wheelZ - A), color); // the doors, between the arches
    for (const sz of [-1, 1]) pb.box(0, (0.5 + bodyTop) / 2, sz * (wheelZ + A + zEnd) / 2, width, bodyTop - 0.5, zEnd - wheelZ - A, color); // nose, tail
    pb.box(0, 0.42, 0, width - 0.12, 0.24, 2 * (wheelZ - A) - 0.04, darker(color, 0.62)); // sill / underbody shadow band, under the doors
    pb.box(0, 0.4, 0, 2 * coreX - 0.1, 0.2, length - 0.9, darker(color, 0.62)); // … and on under the core
    pb.box(0, 0.84, 0, width + 0.02, 0.05, 2 * (wheelZ - A) - 0.06, darker(color, 0.74)); // side crease along the doors
    pb.box(0, bodyTop + 0.05, 1.5, 0.95, 0.1, 1.6, darker(color, 1.1)); // hood power bulge
    pb.box(0, bodyTop + 0.01, 0.66, width - 0.3, 0.05, 0.08, TRIM); // shut line at the glass
    pb.taper(bodyTop, cabTop, { x: width / 2 - 0.1, z0: -1.95, z1: 0.62 }, { x: width / 2 - 0.3, z0: -0.92, z1: -0.04 }, TINT); // fastback
    pb.box(0, cabTop + 0.04, -0.48, width - 0.64, 0.1, 0.86, color); // roof
    pb.box(0, bodyTop + 0.07, -length / 2 + 0.16, width - 0.16, 0.08, 0.26, darker(color, 0.86)); // ducktail lip
    // front: chrome bumper, dark grille, quad headlights
    pb.box(0, 0.62, length / 2 + 0.08, width + 0.06, 0.2, 0.22, CHROME);
    pb.box(0, bodyTop - 0.22, length / 2 + 0.02, width - 0.5, 0.3, 0.06, '#15151b');
    for (const s of [-1, 1]) for (const k of [0.42, 0.78]) pb.box(s * (width / 2 - k), bodyTop - 0.22, length / 2 + 0.05, 0.3, 0.24, 0.05, '#fffbe6', LAMP.head);
    // rear: black tail panel, two wide light bars, chrome bumper, plate
    pb.box(0, bodyTop - 0.24, -length / 2 - 0.02, width - 0.14, 0.38, 0.06, '#15151b');
    for (const s of [-1, 1]) pb.box(s * 0.6, bodyTop - 0.24, -length / 2 - 0.055, 0.88, 0.2, 0.05, '#ff5a2e', LAMP.tail);
    pb.box(0, 0.62, -length / 2 - 0.08, width + 0.06, 0.2, 0.22, CHROME);
    pb.box(0, 0.62, -length / 2 - 0.2, 0.62, 0.24, 0.03, '#ece6cf'); // plate
    for (const s of [-1, 1]) pb.box(s * (width / 2 + 0.1), bodyTop + 0.12, 0.5, 0.16, 0.14, 0.24, darker(color, 0.85)); // mirrors
  } else {
    // chunky toy proportions: tall wheels in flared arches, a short glasshouse, fat bumpers
    wheelR = 0.54;
    const bodyTop = 1.2;
    const cabTop = 1.92;
    pb.box(0, (0.5 + bodyTop) / 2, 0, width, bodyTop - 0.5, length - 0.1, color);
    pb.box(0, 0.42, 0, width - 0.12, 0.24, length - 0.9, darker(color, 0.62)); // sill / underbody shadow band
    // raised hood panel + a dark shut line where it meets the glass
    pb.box(0, bodyTop + 0.03, 1.62, width - 0.5, 0.07, 1.1, darker(color, 1.08));
    pb.box(0, bodyTop + 0.01, 1.06, width - 0.3, 0.05, 0.08, TRIM);
    pb.taper(
      bodyTop, cabTop,
      { x: width / 2 - 0.08, z0: -1.45, z1: 1.05 },
      { x: width / 2 - 0.26, z0: -1.05, z1: 0.45 },
      GLASS
    );
    pb.box(0, cabTop + 0.05, -0.3, width - 0.5, 0.12, 1.55, color); // roof panel
    // fender flares over every wheel
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pb.box(sx * (width / 2 + 0.06), wheelR + 0.22, sz * wheelZ, 0.16, 0.34, wheelR * 2 + 0.46, darker(color, 0.8));
    }
    // fat two-tone bumpers
    for (const sz of [-1, 1]) {
      pb.box(0, 0.66, sz * (length / 2 + 0.06), width + 0.12, 0.36, 0.3, BUMPER);
      pb.box(0, 0.44, sz * (length / 2 + 0.04), width - 0.1, 0.12, 0.26, TRIM);
    }
    for (const s of [-1, 1]) {
      pb.box(s * (width / 2 - 0.42), bodyTop - 0.2, length / 2 + 0.03, 0.56, 0.28, 0.08, '#fffbe6', LAMP.head); // headlights
      pb.box(s * (width / 2 - 0.08), bodyTop - 0.2, length / 2 + 0.03, 0.14, 0.18, 0.08, '#ffb21a'); // indicators
      pb.box(s * (width / 2 - 0.4), bodyTop - 0.22, -length / 2 - 0.03, 0.56, 0.26, 0.08, '#ff3046', LAMP.tail); // tail lights
      pb.box(s * (width / 2 + 0.1), bodyTop + 0.12, 0.92, 0.16, 0.14, 0.24, darker(color, 0.85)); // mirrors
    }
    if (kind === 'police') {
      // classic black-and-white: white doors and roof, push bar, red / blue roof lightbar
      for (const s of [-1, 1]) pb.box(s * (width / 2 + 0.012), 0.86, -0.15, 0.03, 0.56, 2.15, '#f4f4f0');
      pb.box(0, cabTop + 0.115, -0.3, width - 0.48, 0.02, 1.5, '#f4f4f0');
      pb.box(0, cabTop + 0.2, -0.25, 1.5, 0.12, 0.38, '#1b1c22');
      for (const s of [-1, 1]) pb.box(s * 0.4, cabTop + 0.33, -0.25, 0.64, 0.16, 0.32, s < 0 ? '#ff3a46' : '#3a7dff', s < 0 ? LAMP.policeR : LAMP.policeB);
      pb.box(0, 0.62, length / 2 + 0.32, width - 0.5, 0.42, 0.1, '#2a2b32');
      for (const s of [-1, 1]) pb.box(s * (width / 2 - 0.55), 0.5, length / 2 + 0.25, 0.1, 0.6, 0.12, '#2a2b32');
    }
    if (kind === 'taxi') {
      // a black-and-white checker band along both flanks
      const run = length - 1.4, n = Math.round(run / 0.17), sq = run / n;
      for (const sx of [-1, 1]) for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) {
        pb.box(sx * (width / 2 + 0.012), 0.98 + (r - 0.5) * 0.15, -run / 2 + (i + 0.5) * sq, 0.03, 0.15, sq, (i + r) % 2 ? '#f4f4f0' : '#1d1d24');
      }
      // the roof topper with TAXI on both faces; the player's cab switches it (lit = for hire, taxi.js)
      const topY = cabTop + 0.36, topZ = -0.3;
      pb.box(0, cabTop + 0.15, topZ, 0.56, 0.08, 0.22, '#2a2b32'); // mount
      pb.box(0, topY, topZ, 1.12, 0.36, 0.4, '#fff3c4', steerable ? LAMP.topper : LAMP.sign);
      taxiLettering(pb, topY, topZ, 0.2);
    }
  }

  // The body shell leans (roll / pitch) around axle height like it sits on springs; the wheels stay on
  // the un-leaned chassis so all four tyres are always planted on the road.
  const shellCount = pb.pos.length / 3;
  const built = pb.build();
  built.shellCount = shellCount;
  const PIVOT = wheelR;
  const body = new THREE.Group();
  body.name = 'body';
  body.position.y = PIVOT;
  const shell = assembleVehicle(built);
  shell.position.y = -PIVOT;
  body.add(shell);
  root.add(body);
  const wp = new PartBuilder();
  // round rims: a light disc on the tyre's outer face and a darker six-sided cap on it (16 triangles a wheel)
  const capColor = darker(hubColor, 0.66);
  const hubs = (pbb, x, y, z, s) => {
    pbb.rim(x + s * 0.292, y, z, wheelR * 0.62, s, hubColor);
    pbb.rim(x + s * 0.304, y, z, wheelR * 0.2, s, capColor, 6);
  };
  const wheelAt = heavy ? (pbb, x, y, z, s) => heavyWheel(pbb, x, y, z, wheelR, heavy.tyreW, s, heavy.wheel)
    : (pbb, x, y, z, s) => { pbb.wheel(x, y, z, wheelR, 0.56, TYRE); hubs(pbb, x, y, z, s); };
  const rearZ = wheelZRear ?? -wheelZ;
  // (a big vehicle's lathed wheels: the same for every one of its kind and variant, so cached like its body)
  cachedParts(wp, heavy && PART_KINDS.has(kind) ? `wheels|${kind}|${variant}|${steerable}` : null, () => {
    for (const s of [-1, 1]) wheelAt(wp, s * wheelX, wheelR, rearZ, s);
    if (!steerable) for (const s of [-1, 1]) wheelAt(wp, s * wheelX, wheelR, wheelZ, s);
    if (extraAxle != null) for (const s of [-1, 1]) wheelAt(wp, s * wheelX, wheelR, extraAxle, s);
  });
  root.add(assembleVehicle(wp.build()));
  const frontWheels = [];
  if (steerable) {
    for (const s of [-1, 1]) {
      const wb = new PartBuilder();
      wheelAt(wb, 0, 0, 0, s);
      const w = assembleVehicle(wb.build());
      w.position.set(s * wheelX, wheelR, wheelZ);
      root.add(w);
      frontWheels.push(w);
    }
  }
  root.add(contactShadow(length, width));
  // brake lights: a bright overlay just proud of the tail lenses, shown while braking (rides with the body)
  const bp = new PartBuilder();
  if (heavy) for (const [x, y, z, w, h] of heavy.brakes) bp.box(x, y, z - 0.065, w, h, 0.02, '#ffffff');
  else if (kind === 'bus' || kind === 'tourbus' || kind === 'tourcoach' || kind === 'plow') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.3), kind === 'bus' ? 0.82 : kind === 'tourcoach' ? 0.9 : kind === 'plow' ? 0.95 : 0.85, -length / 2 - 0.06, 0.34, 0.44, 0.04, '#ffffff');
  else if (kind === 'van') for (const s of [-1, 1]) bp.box(s * 0.95, 0.95, -2.86, 0.44, 0.34, 0.04, '#ffffff');
  else if (kind === 'sport') for (const s of [-1, 1]) bp.box(s * 0.6, 0.92, -length / 2 - 0.085, 0.92, 0.24, 0.03, '#ffffff');
  else if (kind === 'fire') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.25), 1.05, -length / 2 + 0.13, 0.36, 0.36, 0.03, '#ffffff');
  else if (kind === 'ambulance') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.18), 1.2, -length / 2 + 0.08, 0.26, 0.46, 0.03, '#ffffff');
  else if (kind === 'garbage') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.17), 1.25, -length / 2 - 0.02, 0.22, 0.3, 0.04, '#ffffff');
  else if (kind === 'suv') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.14), 1.16, -length / 2 - 0.08, 0.26, 0.46, 0.03, '#ffffff');
  else if (kind === 'pickup') for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.08), 1.1, -length / 2 - 0.04, 0.2, 0.46, 0.03, '#ffffff');
  else if (kind === 'import' || kind === 'tuner') { const bt = kind === 'tuner' && variant % 3 === 0 ? 1.12 : 1.02; for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.42), bt - 0.2, -length / 2 + 0.085, 0.62, 0.24, 0.03, '#ffffff'); }
  else for (const s of [-1, 1]) bp.box(s * (width / 2 - 0.4), 0.98, -length / 2 - 0.08, 0.6, 0.3, 0.04, '#ffffff');
  const brake = new THREE.Mesh(bp.build().geometry, brakeMaterial);
  brake.visible = false;
  shell.add(brake);
  // Headlights. Player models (steerable): exactly two real SpotLights at the lamp housings (castShadow off: no
  // extra shadow pass) and a soft radial glow sprite at each lens — no beams, fans or cones. All other vehicles
  // (AI traffic, buses, parked alarms) get one shared soft elliptical ground pool instead (night only).
  const { beam, headlights, headGlows } = attachLamps(root, { steerable, lenses: steerable ? frontLenses(built, length, width) : null, length, width });
  underglow(root, kind, variant, width, length);
  // the fire engine's deck gun: a turret on the roof (yaw on the group, barrel raised 25°), nozzle at `nozzle`
  let turret = null, nozzle = null;
  if (kind === 'fire') {
    const tb = new PartBuilder(), up = (25 * Math.PI) / 180, L = 1.5;
    if (heavy) {
      rbox(tb, 0, 0.12, 0, 0.62, 0.24, 0.62, 0.06, '#c3c8d0');
      rbox(tb, 0, 0.38, 0, 0.32, 0.32, 0.32, 0.08, '#c8202a');
    } else {
      tb.box(0, 0.12, 0, 0.62, 0.24, 0.62, '#cfd2da');
      tb.box(0, 0.36, 0, 0.3, 0.3, 0.3, '#c8202a');
    }
    const c = [], bx = 0.1, by = 0.1;
    for (let i = 0; i < 8; i++) { // barrel: a long box tipped up by `up`
      const t = i & 4 ? L : 0, sx = i & 1 ? bx : -bx, sy = i & 2 ? by : -by;
      c.push([sx, 0.4 + t * Math.sin(up) + sy * Math.cos(up), t * Math.cos(up) - sy * Math.sin(up)]);
    }
    tb.hexa(c, '#d9dce4');
    tb.box(0, 0.4 + L * Math.sin(up), L * Math.cos(up), 0.26, 0.26, 0.14, '#b5862e'); // brass nozzle
    turret = new THREE.Group();
    turret.name = 'deck-gun';
    turret.position.set(0, 2.9, 0.95);
    turret.add(assembleVehicle(tb.build()));
    shell.add(turret);
    nozzle = new THREE.Vector3(0, 0.4 + (L + 0.1) * Math.sin(up), (L + 0.1) * Math.cos(up));
  }
  // the ambulance's rear doors: two panels hinged at the back corners (rotation.y opens them outwards)
  let doors = null;
  if (kind === 'ambulance') {
    doors = [-1, 1].map((sx) => {
      // (car-heavy.js's module has corner posts with the tail lamps up them: its doors close between those)
      const db = new PartBuilder(), w = heavy ? width / 2 - 0.22 : width / 2 - 0.02;
      if (heavy) ambulanceDoor(db, sx, w);
      else {
        db.box((-sx * w) / 2, 1.75, -0.04, w, 2.5, 0.08, '#f4f4f0');
        db.box((-sx * w) / 2, 1.45, -0.09, w, 0.34, 0.02, '#d42a30'); // stripe
        db.box((-sx * w) / 2, 2.35, -0.09, w * 0.6, 0.6, 0.02, '#2c3442'); // window
      }
      const g = new THREE.Group();
      g.name = sx < 0 ? 'door-left' : 'door-right';
      g.position.set(sx * (heavy ? w + 0.01 : width / 2), 0, -length / 2 + 0.05);
      g.add(assembleVehicle(db.build()));
      g.userData.side = sx;
      shell.add(g);
      return g;
    });
  }
  return { root, body, shell, built, frontWheels, length, width, wheelX, wheelZ, wheelR, brake, beam, headlights, headGlows, turret, nozzle, doors, seats };
}

// --- Player car --------------------------------------------------------------------------
export const PHYS = {
  maxSpeed: 44,
  accel: 25,
  brake: 44,
  reverseMax: 13,
  reverseAccel: 15,
  rolling: 1.1,
  drag: 0.0034,
  hbDecel: 6,
  grip: 13,
  gripDrift: 3.4,
  gripHandbrake: 1.35,
  slipToForward: 0.3,
  steerRate: 11,
  maxYaw: 2.6,
  lean: 1, // body roll / pitch in the corners: the softer the suspension, the more it leans
  mass: 0.4, // against traffic in car-to-car hits (sedans 1, vans 1.6, buses 5)
};
// per-vehicle handling on top of PHYS: the big ones (the open-top double-decker, the fire engine) pull away
// slowly, top out lower, take longer to stop and turn, and are heavy — traffic they hit gets shoved, they
// barely flinch
const HEAVY = { accel: 11, maxSpeed: 28, brake: 27, reverseMax: 7, reverseAccel: 6, maxYaw: 1.45, steerRate: 6.5, grip: 11, gripDrift: 4.2, mass: 3.2 };
// the engine tops out higher than the open-top bus (a quicker run between alarms); every other figure is
// HEAVY's, so it still pulls away, brakes, steers and takes hits like the heavy rig it is
const FIRE = { ...HEAVY, maxSpeed: 34 };

// The four cars get a handling profile of their own, on top of PHYS:
// • the sports car is the balanced one: grip everywhere, crisp steering, and a rear that steps out predictably
//   at the limit (a firm but forgiving drift grip).
const SPORT = {
  maxSpeed: 46, accel: 26.5, brake: 46, grip: 14.5, gripDrift: 3.1, gripHandbrake: 1.25,
  slipToForward: 0.34, steerRate: 12.5, maxYaw: 2.85, mass: 0.44, lean: 1,
};
// • the cruiser is heavy and planted: a big mass (traffic barely moves it), the highest top speed and a strong
//   pull, wide-set grip and a slow, low-rate steering lock so it leans toward understeer through fast corners.
const POLICE = {
  maxSpeed: 48, accel: 27.5, brake: 46, reverseMax: 12, reverseAccel: 14, hbDecel: 7,
  grip: 15.5, gripDrift: 4.6, gripHandbrake: 2.3, slipToForward: 0.22,
  steerRate: 8, maxYaw: 2.3, mass: 1, lean: 0.8,
};
// • the tuner is the light, twitchy one: quick steering lock, more yaw, a loose rear under drift and a tight
//   handbrake grip, so it turns in hard and holds a powerslide, with a punchy mid-range pull.
const TUNER = {
  maxSpeed: 44, accel: 28, brake: 47, rolling: 1, hbDecel: 5,
  grip: 11, gripDrift: 1.9, gripHandbrake: 0.85, slipToForward: 0.45,
  steerRate: 17, maxYaw: 3.15, mass: 0.32, lean: 1.1,
};
// • the cab is soft and steady: a lower top speed and a gentle pull, a wide turning circle, a heavier body that
//   rolls in the corners, and enough grip to keep the fare's ride calm.
const TAXI = {
  maxSpeed: 38, accel: 19, brake: 36, reverseMax: 11, reverseAccel: 12, rolling: 1.5, hbDecel: 6.5,
  grip: 13.5, gripDrift: 4, gripHandbrake: 1.7, slipToForward: 0.24,
  steerRate: 7.5, maxYaw: 2.05, mass: 0.7, lean: 1.35,
};
const VEHICLE_PHYS = { tourbus: HEAVY, tourcoach: HEAVY, fire: FIRE, sport: SPORT, police: POLICE, import: TUNER, taxi: TAXI };

const TALL_ONLY = (it) => it.tag === 'tall';
const NO_CUT = (it) => !it.tag?.cut; // trench / ramp-pit walls belong to street level and below

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class PlayerCar {
  constructor(scene, city, effects) {
    this.scene = scene;
    this.model = buildCarModel('sport', '#dd2b2b', { steerable: true }); // the icon's red muscle coupe
    this.xray = makeXray(this.model.built);
    this.model.shell.add(this.xray); // x-ray hull is built in shell coordinates
    scene.add(this.model.root);
    this.city = city;
    this.effects = effects;
    this.kind = 'sport';
    this.phys = { ...PHYS, ...VEHICLE_PHYS.sport }; // Free Drive's own handling from the first frame
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector2();
    this.heading = 0;
    this.angVel = 0;
    this.steer = 0;
    this.speed = 0;
    this.slip = 0;
    this.drifting = false;
    this.impact = 0;
    this.roll = 0;
    this.pitch = 0;
    this.half = this.model.length / 2;
    this.circles = [1.45, 0, -1.45].map((off) => ({ off, r: 1.15, x: 0, z: 0 }));
    this.trails = [null, null];
    this.smokeClock = 0;
    this._res = {};
    this._prevSpeed = 0;
    this.skidding = false;
    this.wallTouch = 0;
    this.wallNx = 0;
    this.wallNz = 0;
    this.ride = 0; // curb / lawn height above the street grade (smoothed)
    this.rampAt = null; // a lifting bridge's leaf under (x, z) (bridge-lift.js), or null
    this.onWater = null; // is (x, z) over the river? (bridge-lift.js)
    this.splash = null; // the river took the car (bridge-lift.js splashes and respawns it)
    this.rampLaunch = null; // the jump off a bascule leaf's tip (bridge-lift.js): { vy, y, g, scale } or null
    this.flying = false; // off a bridge ramp: ballistic until a deck is under us or the river takes us
    this.vy = 0;
    this.flightG = 9.81; // the flight's gravity (a bridge jump's arc is the bridge's own: bridge-lift.js)
    this.flightPitch = 0;
    this.landTilt = 0; // pitch left over from the flight, slammed down after a landing …
    this.landLift = 0; // … and height (the nose comes down onto the deck behind the rear wheels)
    this.land = null; // { t, T, tilt, lift }: that slam
    this.thump = 0; // a hard landing's jolt for the camera (main.js shakes it, then clears it)
    this.elev = 0; // height of the raised deck we're driving on (0 = street level)
    this.deck = null;
    this.locked = false; // stabilizers down (Fire Dispatch turret mode): the truck holds where it stopped
    this._deckQ = [];
    this._slope = { x: 0, z: 0 };
  }

  reset(x, z, heading) {
    this.elev = 0;
    this.deck = null;
    this.flying = false;
    this.vy = 0;
    this.landTilt = 0;
    this.landLift = 0;
    this.land = null;
    this._landFrom = null;
    this.ride = this.city.surface.heightAt(x, z);
    this.pos.set(x, groundAt(x, z) + this.ride, z);
    this._snapContact = true;
    this.heading = heading;
    this.vel.set(0, 0);
    this.angVel = 0;
    this.steer = 0;
    this.speed = 0;
    this.slip = 0;
    this.drifting = false;
    this.spin = null;
    this.wobble = null;
    this.trails = [null, null];
    this.updateContact(0);
    this.syncModel();
  }

  /**
   * Spin out (busted by the police in a street race): the tyres let go and the car spins round `dir` (±1)
   * as it slides to a stop over `len` seconds, whatever the controls say.
   */
  spinOut(dir = 1, len = 2.4) {
    const v = Math.hypot(this.vel.x, this.vel.y);
    // (yaw: the way it was going — the camera holds that view while it spins, cameraRig.js)
    this.spin = { t: len, len, w: dir * (4.4 + Math.random() * 0.8), yaw: v > 2 ? Math.atan2(this.vel.x, this.vel.y) : this.heading };
  }

  /**
   * A near spin-out (the first police hit): the tail steps out and the tyres lose most of their grip for
   * `len` s, then the car gathers itself back. It costs speed, but it never takes the controls away.
   */
  kick(dir = 1, len = 1.1) {
    this.wobble = { t: len, len, w: dir * (2.1 + Math.random() * 0.5) };
  }

  /** Snap onto the nearest real street, facing the legal (one-way aware) direction closest to `heading`. */
  placeOnRoad(map, x, z, heading) {
    let best = null, bestD = Infinity;
    for (const e of map.edges) {
      if (e.minor || e.closed) continue; // never snap into a road works block (or the dining street)
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        if (L2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const px = ax + dx * t, pz = az + dz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d < bestD) {
          const L = Math.sqrt(L2);
          bestD = d;
          best = { e, px, pz, ux: dx / L, uz: dz / L };
        }
      }
    }
    if (!best) return;
    const { e } = best;
    let sign = best.ux * Math.sin(heading) + best.uz * Math.cos(heading) >= 0 ? 1 : -1;
    if (sign > 0 && e.one === -1) sign = -1;
    if (sign < 0 && e.one === 1) sign = 1;
    const ux = best.ux * sign, uz = best.uz * sign;
    const lane = e.one ? 0 : Math.min(2.2, e.w / 4); // centre of a one-way, right half of a two-way
    this.reset(best.px - uz * lane, best.pz + ux * lane, Math.atan2(ux, uz));
    // placed on a raised street? start up on its deck, not underneath it
    const decks = this.city.decks, d = decks?.byEdge.get(e);
    if (d) {
      this.elev = decks.heightAt(d, decks.nearest(d, this.pos.x, this.pos.z, {}).s);
      this.deck = this.elev > 0.02 ? d : null;
      this._snapContact = true;
      this.updateContact(0);
      this.syncModel();
    }
  }

  /** Out-of-bounds recovery. */
  resetToRoad(map) {
    this.placeOnRoad(map, this.pos.x, this.pos.z, this.heading);
  }

  /** Swap the body (Free Drive sports car ↔ Police Pursuit cruiser) keeping position and motion. */
  setModel(kind, color) {
    const old = this.model;
    this.scene.remove(old.root);
    old.built.geometry.dispose();
    this.model = buildCarModel(kind, color, { steerable: true });
    this.kind = kind;
    this.phys = { ...PHYS, ...(VEHICLE_PHYS[kind] ?? {}) };
    this.xray = makeXray(this.model.built);
    this.model.shell.add(this.xray);
    this.scene.add(this.model.root);
    this.half = this.model.length / 2;
    this.fitCircles();
    this.updateVisual(0);
  }

  /** Collision circles along the body: three for a car, more for the fire engine. */
  fitCircles() {
    const L = this.model.length, n = Math.max(3, Math.round((L - 2.3) / 1.45) + 1), span = Math.max(2.9, L - 2.3);
    const r = Math.max(1.15, this.model.width / 2 - 0.05);
    this.circles = Array.from({ length: n }, (_, i) => ({ off: span / 2 - (span * i) / (n - 1), r, x: 0, z: 0 }));
  }

  update(dt, input, traffic) {
    this._input = input; // (updateVisual turns the wheels from it: a burnout spins the rears, the handbrake locks them)
    if (this.locked) { this._input = null; this.hold(dt); return; }
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    this.impact = 0;
    this._fromX = this.pos.x;
    this._fromZ = this.pos.z;
    for (let i = 0; i < steps; i++) this.step(h, input, traffic);
    const b = this.city.bounds;
    if (!Number.isFinite(this.pos.x) || this.pos.x < b.minX || this.pos.x > b.maxX || this.pos.z < b.minZ || this.pos.z > b.maxZ)
      this.resetToRoad(this.city.map);
    this.updateLevel(dt);
    if (this.flying) this.fly(dt); // off a bridge ramp: in the air until a deck or the river takes us
    else {
      const yBefore = this.pos.y, pitchBefore = this.groundPitch ?? 0;
      this.updateContact(dt);
      // a landing: rear wheels first, then the nose slams down onto the deck
      if (this._landFrom != null) {
        this.land = { t: 0, T: 0.32, tilt: this._landFrom.pitch - (this.groundPitch ?? 0), lift: this._landFrom.y - this.pos.y };
        this._landFrom = null;
      }
      // off the tip of a lifted bridge's leaf, with no floor under us: the jump (bridge-lift.js gives the arc),
      // or just the drop for a car that crept off the end
      const floor = this.rampAt?.(this.pos.x, this.pos.z);
      if (floor != null && floor <= WATER_Y) {
        const jump = Math.abs(this.speed) > 2 ? this.rampLaunch?.() : null;
        this.flying = true;
        this._airT = 0;
        this.pos.y = jump?.y ?? yBefore; // (fall for it from where we were, rather than snapping down)
        this.vy = jump?.vy ?? 0;
        this.flightG = jump?.g ?? 9.81;
        if (jump && jump.scale < 1) {
          this.vel.multiplyScalar(jump.scale);
          this.speed *= jump.scale;
        }
        this.flightPitch = jump?.pitch ?? pitchBefore; // (the ramp's angle, held all the way across)
      }
    }
    if (this.land) { // (falling faster and faster, like a nose coming down: 1 − (t/T)²)
      const L = this.land, f = Math.max(0, 1 - (L.t / L.T) ** 2);
      this.landTilt = L.tilt * f;
      this.landLift = L.lift * f;
      if ((L.t += dt) > L.T) { this.land = null; this.landTilt = this.landLift = 0; this.thump = Math.max(this.thump, 0.55); }
    }
    this.updateVisual(dt);
    this.emitEffects(dt, input);
    // brake lights while slowing on the brake or the handbrake (not while reversing on S)
    this.model.brake.visible = (input.brake && this.speed > 0.5) || (input.handbrake && Math.abs(this.speed) > 1);
  }

  /** Stabilizers down: the truck stays put (brake lights on) until the mission lets it go. */
  hold(dt) {
    this.vel.set(0, 0);
    this.speed = 0;
    this.slip = 0;
    this.angVel = 0;
    this.steer = 0;
    this.drifting = false;
    this.impact = 0;
    this.updateContact(dt);
    this.updateVisual(dt);
    this.model.brake.visible = true;
  }

  step(dt, input, traffic) {
    const P = this.phys ?? PHYS;
    input.vehicleSpeed = this.speed; // (touch controls: braking hard while steering at speed = the handbrake)
    if (this.flying) {
      // in the air the tyres have nothing to push on: no throttle, brakes or steering — it carries on as it left
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.y * dt;
      this.collide(traffic);
      return;
    }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    let vF = this.vel.x * fx + this.vel.y * fz;
    let vL = this.vel.x * rx + this.vel.y * rz;
    const hb = input.handbrake;

    let a = 0;
    const thr = input.throttleAxis, brk = input.brakeAxis; // analog (touch) or 0 / 1 (keys)
    // race extras (race.js sets them each frame): drift-exit / slipstream acceleration, the NOS shot
    const vmax = P.maxSpeed + (this.topBoost ?? 0), acc = P.accel * (this.accelMul ?? 1);
    if (input.throttle) a += vF < -0.5 ? P.brake * thr : acc * thr * Math.max(0, 1 - (vF / vmax) ** 2);
    else if (this.nos && vF > 2) a += acc * 0.6 * Math.max(0, 1 - (vF / vmax) ** 2); // NOS shoves you on even off the throttle
    if (input.brake) a -= vF > 0.5 ? P.brake * brk : P.reverseAccel * brk * Math.max(0, 1 - (-vF / P.reverseMax) ** 2);
    const sgn = Math.sign(vF);
    vF += a * dt;
    const drag = P.rolling + P.drag * vF * vF + (hb ? P.hbDecel : 0);
    const before = vF;
    vF -= Math.sign(vF) * drag * dt;
    if (Math.sign(vF) !== Math.sign(before)) vF = 0;
    if (!input.throttle && !input.brake && sgn !== 0 && Math.sign(vF) !== sgn) vF = 0;

    const speedAbs = Math.abs(vF);
    if (hb && speedAbs > 6) this.drifting = true;
    if (this.drifting && !hb && Math.abs(vL) < 1.2) this.drifting = false;
    // scraping a wall: tyres let go a little so the car slides along it instead of grinding to a halt
    const scraping = this.wallTouch > 0;
    if (scraping) this.wallTouch -= dt;
    // spinning out: next to no grip, and the slide scrubs the speed off
    const spin = this.spin?.t > 0 ? this.spin : null;
    if (spin) { spin.t -= dt; const f = Math.exp(-1.1 * dt); vF *= f; vL *= f; }
    // a police hit steps the tail out for a moment and the tyres let go a little: recoverable, never a spin
    const wob = this.wobble?.t > 0 ? this.wobble : null;
    if (wob) { wob.t -= dt; vF *= Math.exp(-0.5 * dt); }
    const baseGrip = hb ? P.gripHandbrake : this.drifting ? P.gripDrift : P.grip;
    const grip = spin ? P.gripHandbrake * 0.35 : (wob ? Math.min(baseGrip, P.grip * 0.4) : baseGrip) * (scraping ? 0.3 : 1);
    const keep = Math.exp(-grip * dt);
    const lost = vL * (1 - keep);
    vL *= keep;
    if (!hb && vF > 2) vF = Math.min(vmax, vF + Math.abs(lost) * P.slipToForward);

    const target = input.steerAxis;
    this.steer += (target - this.steer) * Math.min(1, dt * P.steerRate);
    const turn = smoothstep(0, 7, speedAbs) * (1 - 0.42 * Math.min(1, speedAbs / P.maxSpeed));
    const transfer = input.brake && vF > 4 ? 1.12 : input.throttle && speedAbs > P.maxSpeed * 0.8 ? 0.94 : 1;
    let yawTarget = this.steer * P.maxYaw * turn * transfer * (vF >= 0 ? 1 : -1);
    if (hb) yawTarget *= 1.5;
    else if (this.drifting) yawTarget *= 1.25;
    if (spin) yawTarget = spin.w * Math.min(1, (spin.t / spin.len) * 1.6) * Math.min(1, 0.35 + Math.abs(vF) / 10); // (winding down as it stops)
    if (wob) yawTarget += wob.w * Math.max(0, wob.t / wob.len); // (the hit steps the tail out; it winds off as the car recovers)
    this.angVel += (yawTarget - this.angVel) * Math.min(1, dt * (this.drifting ? 7.5 : 14));
    this.heading += this.angVel * dt;
    if (scraping && speedAbs > 2) {
      // swing the nose to run along the wall (unless it's a near head-on hit)
      const into = -(fx * this.wallNx + fz * this.wallNz);
      if (into > 0.02 && into < 0.94) {
        let tx = -this.wallNz, tz = this.wallNx;
        if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
        if (vF < 0) { tx = -tx; tz = -tz; } // reversing: align the tail instead
        const target = vF < 0 ? Math.atan2(-tx, -tz) : Math.atan2(tx, tz);
        this.heading += angleDiff(this.heading, target) * Math.min(1, dt * 5 * Math.min(1, speedAbs / 8));
      }
    }

    this.vel.set(fx * vF + rx * vL, fz * vF + rz * vL);
    this.speed = vF;
    this.slip = vL;
    // gravity along the grade (gentle — Chicago's rises are a few per cent)
    if (Math.abs(this.speed) > 1) {
      const g = groundSlope(this.pos.x, this.pos.z, this._slope);
      this.vel.x -= 9.81 * g.x * dt * 0.8;
      this.vel.y -= 9.81 * g.z * dt * 0.8;
    }
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.y * dt;
    this.collide(traffic);
  }

  collide(traffic) {
    const world = this.city.world, decks = this.city.decks;
    const res = this._res;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // up on a deck, street-level props (lamps, piers, barricades below) are out of reach; buildings aren't
    // up on a deck only buildings reach us (its parapets are checked below); street clutter is underneath
    const filter = this.deck || this.elev > 2.5 ? TALL_ONLY : this.elev > 0.5 ? NO_CUT : null;
    // the fire engine at speed (over 60% of its top speed) mows down lamp posts and traffic-light poles: any
    // it touches is knocked off its footing (poles.js, via onPole) before it can stop the truck — no speed lost
    const mow = this.kind === 'fire' && this.onPole && !filter && Math.abs(this.speed) > 0.6 * (this.phys ?? PHYS).maxSpeed;
    for (const c of this.circles) {
      const cx = this.pos.x + fx * c.off, cz = this.pos.z + fz * c.off;
      // (any car snaps a gate arm, `snap`, at more than a crawl: water-plant.js)
      if (mow || (this.onPole && !filter && Math.abs(this.speed) > 3)) for (const it of world.near(cx, cz, c.r + 0.5)) {
        if (it.off || it.tag?.pole == null) continue;
        if (it.tag.snap ? !world.resolveCircle(cx, cz, c.r, res, (o) => o === it).hit : !mow || Math.hypot(it.x - cx, it.z - cz) > c.r + it.r) continue;
        this.onPole(it.tag.pole);
      }
      world.resolveCircle(cx, cz, c.r, res, filter);
      if (res.hit) this.contact(res.x - cx, res.z - cz, res.nx, res.nz, c.off, null, null, !!res.item?.tag?.grip);
      if (decks && this.elev > 0.5) {
        const cx2 = this.pos.x + fx * c.off, cz2 = this.pos.z + fz * c.off;
        decks.world.resolveCircle(cx2, cz2, c.r, res, decks.atLevel(this.elev));
        if (res.hit) this.contact(res.x - cx2, res.z - cz2, res.nx, res.nz, c.off, null);
      }
      if (decks) {
        // a flat lid's railings up on the avenue, the tunnel walls under it down in the trench: only our own level's
        const cx3 = this.pos.x + fx * c.off, cz3 = this.pos.z + fz * c.off;
        decks.levelWorld.resolveCircle(cx3, cz3, c.r, res, decks.atLevel(this.elev));
        if (res.hit) this.contact(res.x - cx3, res.z - cz3, res.nx, res.nz, c.off, null);
      }
    }
    if (!traffic) return;
    for (const car of traffic.cars) {
      if (car.prop) continue; // street furniture loose in the traffic (a sanitation stop's dumpster): it handles the car itself
      if (car.pool && !car.path) continue; // stood down: hidden, off the streets (it keeps its last spot: never placed, the origin)
      if (Math.abs((car.elev ?? 0) - this.elev) > 2) continue; // different level
      const dx0 = car.pos.x - this.pos.x, dz0 = car.pos.z - this.pos.z;
      if (dx0 * dx0 + dz0 * dz0 > 100) continue;
      for (const c of this.circles) {
        const cx = this.pos.x + fx * c.off, cz = this.pos.z + fz * c.off;
        for (const o of car.circles) {
          const dx = cx - o.x, dz = cz - o.z;
          const rs = c.r + o.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rs * rs) continue;
          const d = Math.sqrt(d2) || 1e-4;
          const nx = dx / d, nz = dz / d, depth = rs - d;
          this.carContact(nx, nz, depth, c.off, car, traffic, o.x + nx * o.r, o.z + nz * o.r);
        }
      }
    }
  }

  /**
   * Car-to-car hit: a momentum exchange where the player counts as 0.4 against traffic (sedans 1,
   * vans 1.6, buses 5), restitution 0.5. Rear-ending a stopped sedan at 20 m/s shoves it off at ~9 m/s
   * and stops us with a slight bounce back; a van throws us back ~4 m/s, a bus ~8 m/s and barely moves.
   * (The tour bus and the fire engine count as 3.2: they plough on and barely turn.)
   */
  carContact(nx, nz, depth, off, car, traffic, px, pz) {
    const MP = (this.phys ?? PHYS).mass, MA = car.mass ?? 1, E = 0.5;
    const hitSpeed = Math.hypot(this.vel.x, this.vel.y); // our speed going into the hit (pursuit takedowns)
    const share = car.knock ? MA / (MP + MA) : 1; // a free-sliding car gets shoved out of the overlap too
    this.pos.x += nx * depth * share;
    this.pos.z += nz * depth * share;
    if (car.knock) { car.knock.x -= nx * depth * (1 - share); car.knock.z -= nz * depth * (1 - share); }
    const v = traffic.velocityOf(car, this._ov ?? (this._ov = {}));
    const rel = (this.vel.x - v.x) * nx + (this.vel.y - v.z) * nz;
    if (rel >= 0) return;
    const J = (-(1 + E) * rel) / (1 / MP + 1 / MA);
    this.vel.x += (J / MP) * nx;
    this.vel.y += (J / MP) * nz;
    // the contact's offset across the car: `side` turns it into the way the hit pushes the tail
    const hfx = Math.sin(this.heading), hfz = Math.cos(this.heading);
    const hx = hfx * off, hz = hfz * off, side = hz * nx - hx * nz;
    if (-rel > 2.5) {
      this.angVel += Math.max(-1.4, Math.min(1.4, 0.028 * side * -rel * Math.min(1, MA) * Math.min(1, (0.4 * MA) / MP)));
    }
    this.impact = Math.max(this.impact, -rel);
    if (-rel > 0.4 && Math.abs(side) > 1e-4) this.hitDir = side > 0 ? 1 : -1; // (a race reads it to fishtail or spin the right way)
    if (traffic.onPlayerHit?.(car, hitSpeed, -rel, px, pz)) return; // a takedown stops the suspect dead instead (a race's squad car rides it out)
    traffic.impulse(car, (-J / MA) * nx, (-J / MA) * nz, px, pz, -rel);
  }

  contact(dx, dz, nx, nz, off, car, traffic, grip = false) {
    this.pos.x += dx;
    this.pos.z += dz;
    const vn = this.vel.x * nx + this.vel.y * nz;
    if (vn >= 0) return;
    // a pile of steel pipe or a stranded truck (pipe-spill.js: `grip`) doesn't let a car glide along it: pushing
    // into one scrubs most of the slide off too, so you're stopped there till you back off or steer away
    if (grip) {
      const tx = this.vel.x - nx * vn, tz = this.vel.y - nz * vn;
      this.vel.x = nx * vn + tx * 0.35;
      this.vel.y = nz * vn + tz * 0.35;
    }
    const speed = Math.hypot(this.vel.x, this.vel.y) || 1e-3;
    const bounce = car ? 0.35 : 0.18;
    if (!car) {
      this.wallTouch = 0.15;
      this.wallNx = nx;
      this.wallNz = nz;
    }
    this.vel.x -= nx * vn * (1 + bounce);
    this.vel.y -= nz * vn * (1 + bounce);
    // grazing contacts keep their speed and slide; only square-on hits scrub it
    const squareness = Math.min(1, -vn / speed);
    this.vel.multiplyScalar(1 - 0.3 * squareness * Math.min(1, -vn / 14));
    const hfx = Math.sin(this.heading), hfz = Math.cos(this.heading);
    const hx = hfx * off, hz = hfz * off, side = hz * nx - hx * nz; // which way the hit pushes the tail
    if (-vn > 2.5) {
      // small yaw kick that turns the car along the wall instead of pinning it
      this.angVel += Math.max(-1.4, Math.min(1.4, 0.028 * side * -vn));
    }
    this.impact = Math.max(this.impact, -vn);
    if (-vn > 0.4 && Math.abs(side) > 1e-4) this.hitDir = side > 0 ? 1 : -1;
    if (car && traffic) traffic.bump(car, -nx * -vn * 0.35, -nz * -vn * 0.35);
  }

  /**
   * Which level are we on? Decks are entered only at their ramp foot (or carried on continuously once
   * up there); a deck overhead is just a roof. Leaving a deck at height (no parapet stops you) falls.
   */
  updateLevel(dt) {
    const decks = this.city.decks;
    if (!decks) return;
    const c = decks.query(this.pos.x, this.pos.z, this._deckQ);
    let best = null, bd = Infinity;
    for (const q of c) {
      // (a path's end may open off raised ground, where elev is still 0: Millennium Park's terrace)
      const from = q.deck.foot && !this.deck && Math.abs(this.elev) < 0.02 ? this.city.surface.heightAt(this.pos.x, this.pos.z) : this.elev;
      const dd = Math.abs(q.y - from);
      if (dd < bd) { bd = dd; best = q; }
    }
    if (best && bd < (this.elev > 0.3 ? 1.5 : 0.7)) {
      this.elev = best.y;
      this.deck = best.deck;
    } else if (this.elev > 0) {
      const onto = this.deck?.foot && Math.abs(this.city.surface.heightAt(this.pos.x, this.pos.z) - this.elev) < 0.8; // off a path's end onto ground at its height
      this.deck = null;
      this.elev = onto || this.elev < 0.8 ? 0 : Math.max(0, this.elev - 14 * dt);
    }
    // down in an underpass dip / a Lower Wacker ramp: our level is the floor below the street
    if (!this.deck && this.elev <= 0.02) {
      const f = this.city.surface.heightAt(this.pos.x, this.pos.z, this.elev < -1); // (in a tunnel: its floor, not the cover over it)
      this.elev = f < -0.05 ? f : 0;
    }
  }

  /** Deck height (m above grade) under a wheel while we're up on a deck. */
  deckHeight(x, z) {
    const d = this.deck, decks = this.city.decks;
    if (!d) return 0;
    const n = decks.nearest(d, x, z, this._wn ?? (this._wn = {}));
    return decks.heightAt(d, n.s);
  }

  /**
   * Exact tyre contact: sample the drivable surface (terrain grade + curb / lawn / bridge-deck height)
   * under each of the four wheels. The chassis sits on the plane through them, so every tyre is flush
   * with the road on grades, bridge approaches and decks. Curb steps go through stiff per-wheel springs
   * (no float, no bounce); the terrain part is exact.
   */
  updateContact(dt) {
    if (this.flying) return; // in the air: fly() owns the height
    const m = this.model, surf = this.city.surface;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = fz, rz = -fx; // rx/rz = car's local +x
    // a live bascule leaf under the car (bridge-lift.js): the deck climbs with the leaf, and the open gap
    // between the two leaves has no floor at all
    const ramp = this.rampAt?.(this.pos.x, this.pos.z);
    if (ramp != null) {
      const same = (v) => (v == null || v < ramp - 0.6 ? ramp : v); // never nose-dive at the gap
      const ahead = same(this.rampAt(this.pos.x + fx * 1.6, this.pos.z + fz * 1.6));
      const behind = same(this.rampAt(this.pos.x - fx * 1.6, this.pos.z - fz * 1.6));
      this.pos.y = ramp;
      this.ride = ramp - groundAt(this.pos.x, this.pos.z);
      this.groundPitch = -Math.atan2(ahead - behind, 3.2);
      this.groundRoll = 0;
      this._snapContact = false;
      return;
    }
    const k = Math.min(1, dt * 24);
    const h = this._wheelH ?? (this._wheelH = [0, 0, 0, 0]);
    const g = this._wheelG ?? (this._wheelG = [0, 0, 0, 0]);
    let i = 0;
    for (const sz of [1, -1]) for (const sx of [1, -1]) {
      const x = this.pos.x + fx * m.wheelZ * sz + rx * m.wheelX * sx, z = this.pos.z + fz * m.wheelZ * sz + rz * m.wheelX * sx;
      g[i] = groundAt(x, z);
      const local = this.elev > 0.02 ? this.deckHeight(x, z) : surf.heightAt(x, z, this.elev < -1);
      h[i] = this._snapContact ? local : h[i] + (local - h[i]) * k;
      i++;
    }
    this._snapContact = false;
    const y = [0, 1, 2, 3].map((j) => g[j] + h[j]); // front-left, front-right, rear-left, rear-right (local ±x)
    const front = (y[0] + y[1]) / 2, rear = (y[2] + y[3]) / 2, left = (y[0] + y[2]) / 2, right = (y[1] + y[3]) / 2;
    this.pos.y = (front + rear) / 2;
    this.groundPitch = -Math.atan2(front - rear, 2 * m.wheelZ);
    this.groundRoll = Math.atan2(left - right, 2 * m.wheelX);
    this.ride = this.pos.y - groundAt(this.pos.x, this.pos.z);
  }

  /** The height of whatever would hold the car up at (x, z): the ground, a deck, or a lifting bridge's leaf. */
  supportAt(x, z) {
    const r = this.rampAt?.(x, z);
    if (r != null) return r;
    const h = this.elev > 0.02 ? this.deckHeight(x, z) : this.city.surface.heightAt(x, z, this.elev < -1);
    return groundAt(x, z) + h;
  }

  /** In the air off a bridge ramp: fall until a deck is under us, or the river takes the car. */
  fly(dt) {
    this.vy -= (this.flightG ?? 9.81) * dt;
    this.pos.y += this.vy * dt;
    this.groundPitch = this.flightPitch; // (it holds the ramp's angle all the way across)
    this.groundRoll = 0;
    if (this.pos.y <= WATER_Y + 0.45 && this.onWater?.(this.pos.x, this.pos.z)) {
      this.flying = false; // in the river: bridge-lift.js splashes and puts us back on the road
      this.vy = 0;
      this.splash?.();
      return;
    }
    // held at that angle, one end of the car hangs lowest: whichever pair of wheels meets the deck first lands it
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), wz = this.model.wheelZ, p = this.flightPitch;
    const hx = Math.cos(p) * wz, hy = -Math.sin(p) * wz; // (pitch < 0 is nose up: the front wheels sit higher)
    const travel = this.vel.x * fx + this.vel.y * fz;
    this._airT = (this._airT ?? 0) + dt;
    let touched = false;
    for (const s of [-1, 1]) {
      if (this._airT < 0.2 && s * travel < 0) continue; // (the trailing wheels are still just clearing the ramp's lip)
      const x = this.pos.x + fx * hx * s, z = this.pos.z + fz * hx * s, y = this.pos.y + hy * s;
      const sup = this.supportAt(x, z);
      if (y > sup) continue;
      // came up short: out of the gap into the end of the far leaf, below its tip — knocked back, and down
      const from = this.rampAt?.(x - (this.pos.x - this._fromX), z - (this.pos.z - this._fromZ));
      if (from != null && from <= WATER_Y && sup - y > 0.4) {
        this.pos.x = this._fromX;
        this.pos.z = this._fromZ;
        this.vel.multiplyScalar(-0.15);
        this.speed *= -0.15;
        this.impact = Math.max(this.impact, 8);
        return;
      }
      touched = true;
    }
    if (!touched) return;
    // down on a deck again (the far leaf, or the far bank): the body settles onto it from where it was
    const from = { pitch: this.flightPitch, y: this.pos.y };
    this.pos.y = this.supportAt(this.pos.x, this.pos.z);
    this.flying = false;
    this.vy = 0;
    this._snapContact = true;
    this._landFrom = from;
  }

  syncModel() {
    const r = this.model.root;
    r.position.copy(this.pos);
    r.position.y += this.landLift ?? 0;
    r.rotation.order = 'YXZ';
    r.rotation.y = this.heading;
    r.rotation.x = (this.groundPitch ?? 0) + (this.landTilt ?? 0);
    r.rotation.z = this.groundRoll ?? 0;
    if (this._shadowOf !== this.model) { this._shadowOf = this.model; this._shadow = r.getObjectByName('contact-shadow'); }
    if (this._shadow) this._shadow.visible = !this.flying; // (off the ground: no patch hanging under the car)
  }

  updateVisual(dt) {
    this.syncModel();
    const accel = (this.speed - this._prevSpeed) / Math.max(dt, 1e-4);
    this._prevSpeed = this.speed;
    const lean = (this.phys ?? PHYS).lean ?? 1; // softer suspension leans more (the cab), a firm one less (the cruiser)
    const rollT = Math.max(-0.07, Math.min(0.07, -this.angVel * this.speed * 0.0042 * lean));
    const pitchT = Math.max(-0.035, Math.min(0.035, -accel * 0.0018 * lean));
    this.roll += (rollT - this.roll) * Math.min(1, dt * 16);
    this.pitch += (pitchT - this.pitch) * Math.min(1, dt * 16);
    this.model.body.rotation.z = this.roll;
    this.model.body.rotation.x = this.pitch;
    if (this.model.setWheels) this.turnWheels(dt);
    else for (const w of this.model.frontWheels) w.rotation.y = this.steer * 0.45;
    // headlights follow the night: intensity 0 by day, full after dark (lights stay visible so the shader
    // never recompiles at dusk)
    const lit = lampLevels.head.value;
    for (const s of this.model.headlights) s.intensity = HEADLIGHT.intensity * lit;
    for (const g of this.model.headGlows) g.material.opacity = 0.45 * lit;
  }

  /**
   * The high-detail models' wheels (car-hq.js): the fronts steer as the old ones did (±0.45 rad at full lock) and
   * roll with the car's speed along its nose. The rears follow the drive: locked on the handbrake, spinning up well
   * past the road speed in a burnout (the same test as emitEffects' smoke), turning a little faster than the road in
   * a power slide.
   */
  turnWheels(dt) {
    const R = this.model.wheelR, inp = this._input, v = this.speed, TAU = Math.PI * 2;
    let vr = v;
    if (inp?.handbrake && Math.abs(v) > 0.5) vr = 0;
    else if (inp?.throttle && v >= 0 && v < 7 && !this.flying) vr = Math.max(v, 17);
    else if (this.drifting && inp?.throttle) vr = v * 1.12 + 2;
    this.wheelSpinF = ((this.wheelSpinF ?? 0) + (v * dt) / R) % TAU;
    this.wheelSpinR = ((this.wheelSpinR ?? 0) + (vr * dt) / R) % TAU;
    this.model.setWheels(this.steer * 0.45, this.wheelSpinF, this.wheelSpinR);
  }

  emitEffects(dt, input) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    const speedAbs = Math.abs(this.speed);
    const burnout = input.throttle && this.speed >= 0 && this.speed < 7;
    const skidding =
      ((this.drifting || Math.abs(this.slip) > 3.2) && speedAbs > 4) || (input.brake && this.speed > 12) || (input.handbrake && speedAbs > 4);
    this.skidding = skidding;
    const wz = -this.model.wheelZ, wx = this.model.wheelX;
    const y = this.pos.y + 0.03;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const x = this.pos.x + fx * wz + rx * wx * s, z = this.pos.z + fz * wz + rz * wx * s;
      if (skidding) {
        const t = this.trails[i];
        if (t && Math.hypot(x - t.x, z - t.z) > 0.25) {
          this.effects.skids.add(t.x, t.z, x, z, Math.max(t.y, y), 0.3);
          this.trails[i] = { x, z, y };
        } else if (!t) this.trails[i] = { x, z, y };
      } else this.trails[i] = null;
    }
    if (skidding || burnout) {
      // A hard slide makes the thickest plume; plain braking (no slip, no handbrake) only a light puff
      const hardSlide = this.drifting || Math.abs(this.slip) > 3.2 || input.handbrake;
      // Many small, short-lived puffs that overlap into one cloud: fewer gaps than big balls
      const rate = burnout && !skidding ? 0.04 : hardSlide ? 0.03 : 0.07;
      const base = hardSlide ? 0.36 : 0.24;
      this.smokeClock -= dt;
      while (this.smokeClock < 0) {
        this.smokeClock += rate;
        for (const s of [-1, 1]) {
          const jx = (Math.random() - 0.5) * 0.5, jz = (Math.random() - 0.5) * 0.5;
          const x = this.pos.x + fx * wz + rx * wx * s + jx, z = this.pos.z + fz * wz + rz * wx * s + jz;
          this.effects.smoke.spawn(
            x, this.pos.y + 0.35, z,
            -this.vel.x * 0.1 + (Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 0.5, -this.vel.y * 0.1 + (Math.random() - 0.5) * 1.2,
            base + Math.random() * 0.24,
            hardSlide ? 0.55 + Math.random() * 0.3 : 0.45 + Math.random() * 0.2
          );
        }
        // puffs along the rear axle fill the gap between the two wheels
        for (let f = 0; f < 2; f++) {
          this.effects.smoke.spawn(
            this.pos.x + fx * wz + (Math.random() - 0.5) * 0.9, this.pos.y + 0.3, this.pos.z + fz * wz + (Math.random() - 0.5) * 0.9,
            -this.vel.x * 0.1 + (Math.random() - 0.5) * 1.1, 0.3 + Math.random() * 0.5, -this.vel.y * 0.1 + (Math.random() - 0.5) * 1.1,
            base * 0.85 + Math.random() * 0.2,
            hardSlide ? 0.5 + Math.random() * 0.28 : 0.4 + Math.random() * 0.2
          );
        }
      }
    } else this.smokeClock = 0;
  }
}
