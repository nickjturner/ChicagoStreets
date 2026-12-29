// water-burst.js — a smashed hydrant's water, in the city's cel-shaded toon style.
//
// Modelled on a real sheared hydrant: the base stays bolted to the pavement and a narrow white column shoots out
// of its broken pipe, slows near the top and breaks into a bubbling foam crown that rains drops back down all
// round. The ground goes dark where it pools, with white water splashing where the drops land and churning round
// the stub, and the pool spills over the kerb into the street. After a few seconds at full force it settles to a low bubbling
// leak over the stub that keeps going until the hydrant is restored (out of shot).
//
//   • Water (one mesh per burst): the column and its rounded crown, shaped in the vertex shader from a handful of
//     uniforms, so the geyser can rise, surge, lean and shrink to the leak without new geometry. Lit by the scene's toon light (darker after dark, banded by the real sun), and alpha-cut by a
//     scrolling noise rather than blended: the outline keeps breaking up and moving, as water's does, while every
//     kept pixel stays crisp and writes depth for the comic filter's ink.
//   • Ground (one mesh per burst): the pool, on pavement-level and road-level grids draped on the ground and a strip
//     on the kerb face, cut at the kerb line found under the hydrant. Alpha-blended, but it leaves the colour
//     target's alpha alone, so the comic filter's surface tags underneath still read.
//   • Shared by every burst: the broken stubs (instanced, Tier 1 like the hydrant), the falling drops (stretched
//     along their flight) and the foam puffs that bubble at the crown and splash up where the water comes down.
//
// Everything is pooled: MAX_BURSTS slots, built once; a spawn only refills the slot's ground mesh.
import * as THREE from 'three';
import { noiseTexture } from './noise-tex.js';
import { groundAt } from './terrain.js';
import { SLAB_H } from './mapData.js';
import { NATURAL_TAG, nightLevel } from './materials.js';

const MAX_BURSTS = 8;
const RISE_TIME = 0.35; // s for the column to shoot up to full height
const FULL_TIME = 5.5; // s at full force before it settles
const SETTLE_TIME = 1.5; // s to ebb down to the leak
const JET_H = 4.5; // m: the column's top at full force (fits the chase camera's view)
const LEAK_H = 0.42; // m: the column's top while it leaks (a bubbling dome just over the stub)
const STUB_TOP = 0.26; // m: the broken pipe's rim
const WET_FULL = 2.35; // m: the wet patch's radius once it has spread
const SPRAY_NEAR = 170; // m: no new drops or puffs for a burst further than this from the player
const TAU = Math.PI * 2;

const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

// --- the water: the column and its bubbling crown -----------------------------------------------------------
const COL_ROWS = 22, COL_SEG = 20; // column rows (the last few round over the crown) × faces round it
const CAP_S = 1.25; // s runs 0 … 1 up the column (outlet → top), then 1 … CAP_S over the rounded crown

/** The column's geometry (unit rows: shaped by the material). Set its boundingSphere to where it stands. */
export function buildWaterGeometry() {
  const aP = [], idx = [];
  for (let j = 0; j <= COL_ROWS; j++) {
    const s = (j / COL_ROWS) * CAP_S;
    for (let i = 0; i <= COL_SEG; i++) aP.push(s, (i / COL_SEG) * TAU);
  }
  for (let j = 0; j < COL_ROWS; j++) for (let i = 0; i < COL_SEG; i++) {
    const a = j * (COL_SEG + 1) + i, b = a + COL_SEG + 1; // (a: this row, b: the next one up)
    idx.push(a, b, a + 1, a + 1, b, b + 1); // front face outward (see the normal in the vertex shader)
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((aP.length / 2) * 3), 3)); // (shaped in the shader)
  geo.setAttribute('aP', new THREE.Float32BufferAttribute(aP, 2));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2.6, 0), 2.9); // (covers the full column, lean included)
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 5.3, 1));
  return geo;
}

const WATER_VERT_PARS = /* glsl */ `
uniform float uTime, uY0, uH, uROut, uRTop, uCapH, uWob, uSeed;
uniform vec2 uLean;
attribute vec2 aP; // s along the flow, angle round the axis
varying vec2 vP;
varying float vAlong;`;

const WATER_VERT_SHAPE = /* glsl */ `
  float s = aP.x, ang = aP.y;
  vec2 dir = vec2( cos( ang ), sin( ang ) );
  float y, r, dy, dr;
  if ( s <= 1.0 ) {
    // narrow at the broken pipe, widening as it slows; surges run up it and its section is never quite round
    y = mix( uY0, uH, s );
    r = mix( uROut, uRTop, pow( s, 1.6 ) );
    dy = uH - uY0;
    dr = ( uRTop - uROut ) * 1.6 * pow( max( s, 0.001 ), 0.6 );
    r *= 1.0 + uWob * ( 0.16 * sin( y * 2.4 - uTime * 12.0 + uSeed ) + 0.08 * sin( ang * 3.0 + y * 1.9 - uTime * 8.0 + uSeed ) );
  } else {
    // the rounded, lumpy crown where it breaks into foam
    float q = ( s - 1.0 ) / ${(CAP_S - 1).toFixed(2)} * 1.5707963;
    y = uH + uCapH * sin( q ) * ( 1.0 + uWob * 0.18 * sin( ang * 3.0 + uTime * 7.0 + uSeed ) );
    r = uRTop * cos( q ) * ( 1.0 + uWob * 0.1 * sin( ang * 4.0 + uTime * 9.0 + uSeed ) );
    dy = uCapH * cos( q );
    dr = -uRTop * sin( q );
  }
  float h = clamp( ( y - uY0 ) / max( uH - uY0, 0.01 ), 0.0, 1.3 );
  vec2 off = uLean * h * h + uWob * 0.05 * h * vec2( sin( y * 1.3 - uTime * 5.0 + uSeed ), cos( y * 1.1 - uTime * 4.3 ) );
  vec3 wPos = vec3( dir.x * r + off.x, y, dir.y * r + off.y );
  vec3 objectNormal = normalize( vec3( dir.x * dy, -dr, dir.y * dy ) );
  vAlong = y;
  vP = aP;`;

const WATER_FRAG_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uScroll, uLeak, uGlow, uNight;
uniform vec3 uAqua;
varying vec2 vP;
varying float vAlong;`;

// cut away by a scrolling noise: the silhouette (grazing faces) and the top wear away the most, so the outline
// keeps tearing and moving; two flat tones (aqua and foam white) for the cel look, the light does the rest
const WATER_FRAG_CUT = /* glsl */ `
  {
    float s = vP.x, around = vP.y * 0.15915494;
    float fres = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
    vec4 t1 = texture2D( uNoise, vec2( around, ( vAlong - uScroll ) * 0.2 ) );
    float n = t1.b * 0.6 + t1.g * 0.4;
    float top = smoothstep( 0.7, 1.2, s );
    float edge = smoothstep( 0.3, 0.92, fres );
    if ( n < 0.04 + edge * 0.5 + top * 0.5 + smoothstep( 0.98, 1.15, s ) * 0.45 ) discard;
    float streak = texture2D( uNoise, vec2( around * 2.0, ( vAlong - uScroll * 1.3 ) * 0.11 + 0.37 ) ).g;
    float white = max( step( 0.47, streak ), step( 0.5, top + uLeak * 0.3 + 0.2 ) );
    diffuseColor.rgb = mix( uAqua, vec3( 1.0 ), white );
  }`;

/** The column's material: per-use uniforms in `mat.userData.u` (uY0 / uH: outlet and top, m; uGlow: after-dark glow). */
export function makeWaterMaterial() {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const u = (mat.userData.u = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uY0: { value: STUB_TOP - 0.04 }, uH: { value: JET_H }, uROut: { value: 0.12 }, uRTop: { value: 0.36 },
    uGlow: { value: 0 }, uNight: nightLevel,
    uCapH: { value: 0.3 }, uWob: { value: 1 }, uSeed: { value: 0 }, uLean: { value: new THREE.Vector2() }, uLeak: { value: 0 },
    uAqua: { value: new THREE.Color('#a6dcf4') }, uNoise: { value: noiseTexture() },
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${WATER_VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', WATER_VERT_SHAPE)
      .replace('#include <begin_vertex>', 'vec3 transformed = wPos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_FRAG_PARS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${WATER_FRAG_CUT}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uGlow * uNight;');
  };
  mat.customProgramCacheKey = () => 'hydrant-water-v10';
  return mat;
}

// --- the ground: the pool, its landing foam and where it spills over the kerb ---------------------------------
const GRID = 18, GRID_HALF = 2.9; // pavement / road grids: GRID × GRID cells over ±GRID_HALF m
const KERB_SEGS = 16; // kerb face: segments along the kerb, over ±GRID_HALF m
const GRID_VERTS = (GRID + 1) * (GRID + 1);
const STRIP_VERTS = (KERB_SEGS + 1) * 2;
const GROUND_VERTS = GRID_VERTS * 2 + STRIP_VERTS;

function buildGroundGeometry() {
  const idx = [];
  const grid = (b) => {
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = b + j * (GRID + 1) + i, c = a + GRID + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  };
  const strip = (b) => { // (layGround lays each pair top, bottom: the face looks out into the street)
    for (let i = 0; i < KERB_SEGS; i++) {
      const a = b + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  };
  grid(0);
  grid(GRID_VERTS);
  strip(GRID_VERTS * 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(GROUND_VERTS * 3), 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(GROUND_VERTS * 3), 3));
  geo.setAttribute('aD', new THREE.Float32BufferAttribute(new Float32Array(GROUND_VERTS * 2), 2)); // kind, on
  geo.setIndex(idx);
  return geo;
}

const GROUND_VERT_PARS = /* glsl */ `
attribute vec2 aD;
varying vec2 vD;
varying vec3 vLocal;`;

const GROUND_FRAG_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime, uWetR, uRLand, uSpray, uK, uSeed, uHasKerb, uRoadY, uFade;
uniform vec3 uKerb; // xy: unit normal from the hydrant toward the road, z: distance to the kerb line
varying vec2 vD;
varying vec3 vLocal;`;

// kinds: 0 pavement grid, 1 road grid, 3 kerb face
const GROUND_FRAG = /* glsl */ `
  {
    vec2 p = vLocal.xz;
    float kind = vD.x;
    float sd = uKerb.z - dot( p, uKerb.xy ); // > 0 on the pavement side of the kerb line
    float along = dot( p, vec2( -uKerb.y, uKerb.x ) );
    if ( kind > 0.5 && uHasKerb < 0.5 ) discard;
    if ( vD.y < 0.5 ) discard;
    if ( kind < 0.5 && sd < 0.0 ) discard;
    if ( kind > 0.5 && kind < 1.5 && sd > 0.0 ) discard;
    float r = length( p ), ang = atan( p.y, p.x );
    float wob = 0.1 * sin( ang * 3.0 + uSeed ) + 0.06 * sin( ang * 5.0 - 1.2 + uSeed * 1.7 ) + 0.035 * sin( ang * 9.0 + 0.7 + uSeed * 0.3 );
    float wetR = uWetR * ( 1.0 + wob );
    float inWet = step( r, wetR );
    vec3 col; float a;
    vec3 WET = vec3( 0.09, 0.11, 0.16 ), POOL = vec3( 0.07, 0.12, 0.22 ), RIM = vec3( 0.05, 0.07, 0.12 );
    if ( kind > 2.5 ) {
      // the kerb face: dark where the pool spills over it, white where it pours
      float h = vLocal.y - uRoadY;
      if ( inWet < 0.5 ) discard;
      col = POOL; a = 0.5;
      if ( texture2D( uNoise, vec2( along * 0.5, h * 0.25 + uTime * 0.7 ) ).g > mix( 0.82, 0.69, uK ) ) { col = vec3( 1.0 ); a = 0.9; }
    } else {
      if ( inWet < 0.5 ) discard;
      col = WET; a = 0.42;
      if ( r < wetR * 0.62 ) { col = POOL; a = 0.5; }
      if ( r > wetR - 0.06 ) { col = RIM; a = 0.55; } // (a crisp darker rim, the cel puddle's edge)
      // churning white foam where the drops come down, and boiling up round the stub
      float ringR = uRLand * ( 1.0 + 0.07 * sin( ang * 6.0 + uTime * 2.3 + uSeed ) );
      float band = 1.0 - smoothstep( 0.0, 0.3 + 0.12 * uK, abs( r - ringR ) );
      vec4 fn = texture2D( uNoise, vec2( ang * 0.47746483, r * 0.32 - uTime * 0.45 ) );
      float fz = fn.g * 0.6 + fn.r * 0.4;
      float foot = 1.0 - smoothstep( 0.14, 0.3 + 0.14 * uK, r );
      float foam = max( step( 0.01, band ) * step( 0.8 - 0.5 * band * uSpray, fz ), step( 0.9 - 0.75 * foot, fn.b * 0.5 + fz * 0.5 ) );
      if ( foam > 0.5 ) { col = vec3( 1.0 ); a = 0.92; }
    }
    diffuseColor = vec4( col, a * uFade );
  }`;

function makeGroundMaterial() {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff', transparent: true, depthWrite: false });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -4;
  mat.polygonOffsetUnits = -4;
  // ordinary alpha blending for the colour, but the colour target's alpha (the comic filter's surface tags) is kept
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  const u = (mat.userData.u = {
    uTime: { value: 0 }, uWetR: { value: 0.5 }, uRLand: { value: 1.1 }, uSpray: { value: 0 }, uK: { value: 1 }, uSeed: { value: 0 },
    uHasKerb: { value: 0 }, uRoadY: { value: -SLAB_H }, uFade: { value: 1 },
    uKerb: { value: new THREE.Vector3(1, 0, 1e3) }, uNoise: { value: noiseTexture() },
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${GROUND_VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvD = aD;\n\tvLocal = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'hydrant-ground-v8';
  return mat;
}

// --- the broken stub left on the pavement ----------------------------------------------------------------
function buildStubGeometry() {
  const parts = [];
  const add = (geo, hex) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  add(new THREE.CylinderGeometry(0.24, 0.25, 0.08, 10).translate(0, 0.04, 0), '#c9ccd6'); // the base flange (as the hydrant's)
  for (let k = 0; k < 6; k++) { // its bolts
    const a = (k / 6) * TAU + 0.3;
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 6).translate(Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2), '#9a9eab');
  }
  // the sheared red riser: open at the top, its rim torn unevenly, dark inside
  const SEG = 12, outer = [], inner = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU, top = STUB_TOP + 0.05 * Math.sin(a * 3 + 0.8) + 0.03 * Math.sin(a * 5);
    outer.push([Math.cos(a), Math.sin(a), top]);
  }
  const pos = [], posIn = [], rim = [];
  for (let i = 0; i < SEG; i++) {
    const [c0, s0, t0] = outer[i], [c1, s1, t1] = outer[i + 1];
    const R = 0.17, r = 0.12, y0 = 0.06;
    pos.push(c0 * R, y0, s0 * R, c0 * R, t0, s0 * R, c1 * R, y0, s1 * R, c1 * R, y0, s1 * R, c0 * R, t0, s0 * R, c1 * R, t1, s1 * R);
    rim.push(c0 * R, t0, s0 * R, c0 * r, t0 - 0.02, s0 * r, c1 * R, t1, s1 * R, c1 * R, t1, s1 * R, c0 * r, t0 - 0.02, s0 * r, c1 * r, t1 - 0.02, s1 * r);
    posIn.push(c0 * r, t0 - 0.02, s0 * r, c0 * r, 0.1, s0 * r, c1 * r, t1 - 0.02, s1 * r, c1 * r, t1 - 0.02, s1 * r, c0 * r, 0.1, s0 * r, c1 * r, 0.1, s1 * r);
  }
  const tri = (arr, hex) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    add(g, hex);
  };
  tri(pos, '#d8323c');
  tri(rim, '#b02831');
  tri(posIn, '#2a2c36');
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const n = parts.reduce((s, g) => s + g.attributes[name].array.length, 0), out = new Float32Array(n);
    let o = 0;
    for (const g of parts) { out.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    geo.setAttribute(name, new THREE.Float32BufferAttribute(out, 3));
  }
  return geo;
}

// --- shared drops and foam puffs ------------------------------------------------------------------------------
export class Spray {
  constructor(parent, max, geometry, material, colors, { gravity = 9.8, drag = 0.25 } = {}) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
    this.max = max;
    this.items = Array.from({ length: max }, () => ({ age: 1, life: 0, ci: 0 }));
    this.next = 0;
    this.gravity = gravity;
    this.drag = drag;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._v = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
    this.colors = colors.map((h) => new THREE.Color(h));
    this.slotColor = new Int8Array(max).fill(-1); // (the colour each instance slot holds now)
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, this.colors[0]);
    this.slotColor.fill(0);
    parent.add(this.mesh);
  }

  /** A new drop / puff (the oldest one is reused when all are flying). */
  spawn(o) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    p.x = o.x; p.y = o.y; p.z = o.z; p.vx = o.vx; p.vy = o.vy; p.vz = o.vz;
    p.size = o.size; p.life = o.life; p.age = 0; p.burst = o.burst; p.splash = !!o.splash;
    p.rot = Math.random() * TAU;
    p.ci = Math.floor(Math.random() * this.colors.length);
    this.mesh.visible = true;
    return p;
  }

  /** Move everything that is flying; the live ones are packed at the front, so only they are drawn. */
  update(dt, shape, onLand) {
    if (!this.mesh.visible) return;
    const { _m, _q, _p, _s, _v, _up, mesh } = this;
    let n = 0, recolour = false;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.age >= p.life) continue;
      p.age += dt;
      p.vx *= damp; p.vz *= damp;
      p.vy = p.vy * damp - this.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.burst && p.vy < 0 && p.y < p.burst.floorAt(p.x, p.z)) { // landed
        p.age = p.life;
        onLand?.(p);
        continue;
      }
      if (p.age >= p.life) continue;
      shape(p, _p, _q, _s, _v, _up);
      mesh.setMatrixAt(n, _m.compose(_p, _q, _s));
      if (this.slotColor[n] !== p.ci) { mesh.setColorAt(n, this.colors[p.ci]); this.slotColor[n] = p.ci; recolour = true; }
      n++;
    }
    mesh.count = n;
    const im = mesh.instanceMatrix;
    im.clearUpdateRanges();
    im.addUpdateRange(0, n * 16);
    im.needsUpdate = true;
    if (recolour) mesh.instanceColor.needsUpdate = true;
    if (!n) mesh.visible = false;
  }
}

// a drop: stretched along its flight, longer the faster it goes
export function dropShape(p, P, Q, S, V, UP) {
  P.set(p.x, p.y, p.z);
  const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
  Q.setFromUnitVectors(UP, V.set(p.vx / sp, p.vy / sp, p.vz / sp));
  const w = p.size * (p.age < 0.06 ? p.age / 0.06 : 1);
  S.set(w, w * (1.3 + sp * 0.2), w);
}

// a foam puff: pops up to size, then shrinks away as it drifts
export function puffShape(p, P, Q, S) {
  P.set(p.x, p.y, p.z);
  Q.setFromAxisAngle(_Y, p.rot + p.age * 2);
  const t = p.age / p.life, g = t < 0.22 ? 1 - (1 - t / 0.22) ** 2 : 1 - ((t - 0.22) / 0.78) ** 2;
  const w = p.size * Math.max(0, g);
  S.set(w, w * 0.85, w);
}
const _Y = new THREE.Vector3(0, 1, 0);

/**
 * A pair of shared particle pools: drops (stretched along their flight, no ink) and foam bubbles. `glow`: how much
 * they glow after dark (0 for hydrants; Buckingham's floodlit water uses its own).
 */
export function makeSprays(parent, { drops = 720, puffs = 320, name = 'water', glow = 0 } = {}) {
  const nightGlow = (mat) => {
    if (!glow) return;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev?.call(mat, sh, r);
      sh.uniforms.uNight = nightLevel;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)} * uNight;`);
    };
  };
  const dropMat = new THREE.MeshToonMaterial({ color: '#ffffff' });
  dropMat.blending = THREE.NoBlending; // (the tag lands as written)
  dropMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\tgl_FragColor.a = ${NATURAL_TAG.toFixed(2)}; // (comic.js: no ink)`);
  };
  nightGlow(dropMat);
  dropMat.customProgramCacheKey = () => `water-drop-v2-${glow}`;
  const foamMat = new THREE.MeshToonMaterial({ color: '#ffffff' });
  nightGlow(foamMat);
  if (glow) foamMat.customProgramCacheKey = () => `water-foam-v1-${glow}`;
  const d = new Spray(parent, drops, new THREE.IcosahedronGeometry(1, 0), dropMat, ['#ffffff', '#ffffff', '#ffffff', '#d4f0fc']);
  d.mesh.name = `${name}-drops`;
  const p = new Spray(parent, puffs, new THREE.IcosahedronGeometry(1, 1), foamMat, ['#ffffff', '#ffffff', '#eaf8ff'], { gravity: 1.2, drag: 1.6 });
  p.mesh.name = `${name}-foam`;
  return { drops: d, puffs: p };
}

// --- the pooled bursts ------------------------------------------------------------------------------------------
export class HydrantBursts {
  /**
   * @param {THREE.Object3D} parent  the props group
   * @param {{ surface?: { heightAt(x:number, z:number): number }, stubMaterial?: THREE.Material }} opts
   *   surface: height above street grade (finds the kerb); stubMaterial: the hydrant's own (vertex-coloured, Tier 1).
   */
  constructor(parent, { surface = null, stubMaterial = null } = {}) {
    this.parent = parent;
    this.surface = surface;
    const waterGeo = buildWaterGeometry();
    this.bursts = Array.from({ length: MAX_BURSTS }, (_, n) => {
      const node = new THREE.Group();
      node.name = 'hydrant-burst';
      node.visible = false;
      const waterMat = makeWaterMaterial();
      const water = new THREE.Mesh(waterGeo, waterMat);
      water.name = 'hydrant-water';
      water.receiveShadow = true;
      const groundMat = makeGroundMaterial();
      const ground = new THREE.Mesh(buildGroundGeometry(), groundMat);
      ground.name = 'hydrant-wet-ground';
      ground.receiveShadow = true;
      ground.renderOrder = 1;
      node.add(water, ground);
      parent.add(node);
      const b = {
        n, active: false, prop: null, x: 0, y: 0, z: 0, rot: 0, t: 0, node, water, ground, wu: waterMat.userData.u, gu: groundMat.userData.u,
        kerb: null, leanA: 0, leanM: 0, seed: 0, dropAcc: 0, puffAcc: 0, splashAcc: 0, near: true,
        k: 1, H: JET_H, rTop: 0.36, rLand: 1.1, spray: 0,
        floorAt: (x, z) => {
          if (!b.kerb) return b.y - 0.02;
          const sd = b.kerb.d - ((x - b.x) * b.kerb.nx + (z - b.z) * b.kerb.nz);
          return sd >= 0 ? b.y - 0.02 : b.y - SLAB_H - 0.02;
        },
      };
      return b;
    });
    const stubMat = stubMaterial ?? new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true });
    this.stubs = new THREE.InstancedMesh(buildStubGeometry(), stubMat, MAX_BURSTS);
    this.stubs.name = 'hydrant-stubs';
    this.stubs.frustumCulled = false;
    this.stubs.castShadow = true;
    this.stubs.receiveShadow = true;
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_BURSTS; i++) this.stubs.setMatrixAt(i, this._zero);
    parent.add(this.stubs);
    ({ drops: this.drops, puffs: this.puffs } = makeSprays(parent, { drops: 720, puffs: 320, name: 'hydrant' }));
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._one = new THREE.Vector3(1, 1, 1);
    this._onLand = (p) => this.splash(p);
  }

  /** Start a burst for the smashed hydrant `prop` at (x, y, z); when all are in use, the one furthest away goes. */
  spawn(x, y, z, prop = null, from = null) {
    if (prop?.burst?.active) this.end(prop.burst);
    let b = this.bursts.find((q) => !q.active);
    if (!b) {
      const fx = from?.x ?? x, fz = from?.z ?? z;
      b = this.bursts.reduce((a, q) => (Math.hypot(q.x - fx, q.z - fz) > Math.hypot(a.x - fx, a.z - fz) ? q : a));
      this.end(b);
    }
    b.active = true;
    b.prop = prop;
    if (prop) prop.burst = b;
    b.x = x; b.y = y; b.z = z; b.rot = prop?.rot ?? 0;
    b.t = 0; b.dropAcc = 0; b.puffAcc = 0; b.splashAcc = 0;
    b.seed = Math.random() * 100;
    b.leanA = Math.random() * TAU;
    b.leanM = rand(0.12, 0.32);
    b.node.position.set(x, y, z);
    b.node.visible = true;
    b.kerb = this.findKerb(x, z);
    this.layGround(b);
    this.stubs.setMatrixAt(b.n, this._m.compose(this._p.set(x, y, z), this._q.setFromAxisAngle(_Y, b.rot), this._one));
    this.stubs.instanceMatrix.needsUpdate = true;
    this.shape(b, 0);
    return b;
  }

  /** Stop a burst (the hydrant is restored, out of shot): its slot goes back to the pool. */
  end(b) {
    if (!b || !b.active) return;
    if (b.prop && b.prop.burst === b) b.prop.burst = null;
    b.prop = null;
    b.active = false;
    b.node.visible = false;
    this.stubs.setMatrixAt(b.n, this._zero);
    this.stubs.instanceMatrix.needsUpdate = true;
  }

  /**
   * The kerb beside (x, z): rays out to 3.5 m find where the pavement drops to the street; the nearest drop gives
   * the direction, the drops either side of it the kerb line. null when there is no street that close (a plaza).
   */
  findKerb(x, z) {
    const S = this.surface;
    if (!S) return null;
    const low = (px, pz) => S.heightAt(px, pz) < SLAB_H * 0.5;
    const hit = (a) => {
      const dx = Math.cos(a), dz = Math.sin(a);
      for (let r = 0.2; r <= 3.5; r += 0.1) {
        if (!low(x + dx * r, z + dz * r)) continue;
        let lo = r - 0.1, hi = r;
        for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (low(x + dx * m, z + dz * m)) hi = m; else lo = m; }
        return hi;
      }
      return Infinity;
    };
    const N = 36;
    let best = Infinity, ba = 0;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * TAU, r = hit(a);
      if (r < best) { best = r; ba = a; }
    }
    if (!isFinite(best)) return null;
    let nx = Math.cos(ba), nz = Math.sin(ba), d = best;
    const a1 = ba - 0.5, a2 = ba + 0.5, r1 = hit(a1), r2 = hit(a2);
    if (isFinite(r1) && isFinite(r2)) { // the line through the two side hits
      const p1x = Math.cos(a1) * r1, p1z = Math.sin(a1) * r1, p2x = Math.cos(a2) * r2, p2z = Math.sin(a2) * r2;
      let tx = p2x - p1x, tz = p2z - p1z;
      const L = Math.hypot(tx, tz);
      if (L > 0.05) {
        tx /= L; tz /= L;
        let mx = -tz, mz = tx;
        if (mx * nx + mz * nz < 0) { mx = -mx; mz = -mz; }
        const md = p1x * mx + p1z * mz;
        if (md > 0 && Math.abs(md - best) < 0.4) { nx = mx; nz = mz; d = md; }
      }
    }
    return { nx, nz, d };
  }

  /** Drape the slot's ground mesh round the burst: pavement grid, road grid and kerb face. */
  layGround(b) {
    const geo = b.ground.geometry, P = geo.attributes.position.array, Nn = geo.attributes.normal.array, D = geo.attributes.aD.array;
    const S = this.surface, k = b.kerb, y0 = b.y;
    let v = 0;
    const put = (lx, ly, lz, nx, ny, nz, kind, on) => {
      P[v * 3] = lx; P[v * 3 + 1] = ly; P[v * 3 + 2] = lz;
      Nn[v * 3] = nx; Nn[v * 3 + 1] = ny; Nn[v * 3 + 2] = nz;
      D[v * 2] = kind; D[v * 2 + 1] = on;
      v++;
    };
    for (const kind of [0, 1]) {
      for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
        const lx = -GRID_HALF + (i / GRID) * GRID_HALF * 2, lz = -GRID_HALF + (j / GRID) * GRID_HALF * 2;
        const wx = b.x + lx, wz = b.z + lz, g = groundAt(wx, wz);
        const h = S ? S.heightAt(wx, wz) : SLAB_H;
        const sd = k ? k.d - (lx * k.nx + lz * k.nz) : 1;
        let on;
        if (kind === 0) on = Math.abs(sd) < 0.6 && k ? (sd >= 0 ? 1 : 0) : h >= SLAB_H - 0.05 ? 1 : 0;
        else on = Math.abs(sd) < 0.6 && k ? (sd <= 0 ? 1 : 0) : h < 0.05 ? 1 : 0;
        const ly = kind === 0 ? g + (h >= SLAB_H - 0.05 ? h : SLAB_H) - y0 + 0.015 : g - y0 + 0.012;
        put(lx, ly, lz, 0, 1, 0, kind, on);
      }
    }
    // the kerb face where the pool spills over it, just proud of the kerb (top before bottom: it faces the street)
    for (let i = 0; i <= KERB_SEGS; i++) {
      if (!k) { put(0, 0, 0, 0, 1, 0, 3, 0); put(0, 0, 0, 0, 1, 0, 3, 0); continue; }
      const s = -GRID_HALF + (i / KERB_SEGS) * GRID_HALF * 2;
      const kx = k.nx * (k.d + 0.02) - k.nz * s, kz = k.nz * (k.d + 0.02) + k.nx * s;
      const g = groundAt(b.x + kx, b.z + kz) - y0;
      put(kx, g + SLAB_H, kz, k.nx, 0, k.nz, 3, 1);
      put(kx, g, kz, k.nx, 0, k.nz, 3, 1);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
    geo.attributes.aD.needsUpdate = true;
    geo.computeBoundingSphere();
    const u = b.gu;
    u.uHasKerb.value = k ? 1 : 0;
    if (k) u.uKerb.value.set(k.nx, k.nz, k.d);
    u.uRoadY.value = groundAt(b.x + (k ? k.nx * (k.d + 0.3) : 0), b.z + (k ? k.nz * (k.d + 0.3) : 0)) - y0;
    u.uSeed.value = b.seed;
  }

  /** Set the slot's shape for its age: rise, full force, settle, then the leak. */
  shape(b, dt) {
    const t = b.t;
    const k = t < FULL_TIME ? 1 : t < FULL_TIME + SETTLE_TIME ? 1 - smooth((t - FULL_TIME) / SETTLE_TIME) : 0;
    const rise = Math.min(1, t / RISE_TIME), riseE = 1 - (1 - rise) ** 3;
    b.k = k;
    b.H = lerp(LEAK_H, JET_H, k) * lerp(0.12, 1, riseE);
    b.rTop = lerp(0.16, 0.3, k);
    b.rLand = lerp(0.4, 1.1, k); // (where the drops falling off the crown come down)
    const w = b.wu, capH = lerp(0.1, 0.18, k), wob = lerp(0.65, 1, k);
    w.uTime.value = t;
    w.uScroll.value += dt * lerp(1.6, 6.5, k);
    w.uH.value = Math.max(STUB_TOP + 0.05, b.H);
    w.uROut.value = lerp(0.1, 0.12, k);
    w.uRTop.value = b.rTop * lerp(0.6, 1, riseE);
    w.uCapH.value = capH;
    w.uWob.value = wob;
    w.uSeed.value = b.seed;
    b.spray = Math.min(1, Math.max(0, (t - RISE_TIME * 0.6) / 0.3)); // (drops coming down round it)
    w.uLeak.value = 1 - k;
    const lean = b.leanM * k;
    w.uLean.value.set(Math.cos(b.leanA) * lean, Math.sin(b.leanA) * lean);
    const g = b.gu;
    g.uTime.value = t;
    g.uWetR.value = lerp(0.45, WET_FULL, smooth(Math.min(1, t / 2.6)));
    g.uRLand.value = b.rLand;
    g.uSpray.value = b.spray;
    g.uK.value = k;
    g.uFade.value = Math.min(1, t / 0.25);
  }

  /** A drop that lands may throw up a smaller one (only the first time: splashes don't splash). */
  splash(p) {
    if (p.splash || Math.random() > 0.35) return;
    const a = Math.random() * TAU, h = rand(0.4, 1.0);
    this.drops.spawn({ x: p.x, y: p.burst.floorAt(p.x, p.z) + 0.03, z: p.z, vx: Math.cos(a) * h, vy: rand(1.2, 2.3), vz: Math.sin(a) * h, size: p.size * 0.6, life: 0.6, burst: p.burst, splash: true });
  }

  /** Throw this frame's drops and foam puffs for one burst (none for a burst far from the player). */
  emit(b, dt) {
    if (!b.near) return;
    const k = b.k, top = b.y + b.H, lean = b.wu.uLean.value;
    const cx = b.x + lean.x, cz = b.z + lean.y;
    // drops thrown off the crown (and spat from the tip while the column is still rising)
    b.dropAcc += dt * lerp(12, 120, k);
    while (b.dropAcc > 1) {
      b.dropAcc -= 1;
      const a = Math.random() * TAU, rr = Math.random() * b.rTop;
      const vy = k > 0.05 ? rand(0.4, 2.4) * k + 0.4 : rand(0.6, 1.4);
      const T = (vy + Math.sqrt(vy * vy + 2 * 9.8 * Math.max(0.2, b.H))) / 9.8; // time to fall to the pavement
      const vr = (b.rLand * rand(0.55, 1.5)) / T;
      this.drops.spawn({
        x: cx + Math.cos(a) * rr, y: top, z: cz + Math.sin(a) * rr, vx: Math.cos(a) * vr + lean.x * 0.3, vy, vz: Math.sin(a) * vr + lean.y * 0.3,
        size: lerp(0.014, 0.026, k) * rand(0.7, 1.3), life: 3, burst: b,
      });
    }
    // a froth of small foam bubbles where the column breaks up at the top
    b.puffAcc += dt * lerp(14, 75, k);
    while (b.puffAcc > 1) {
      b.puffAcc -= 1;
      const a = Math.random() * TAU, rr = b.rTop * Math.sqrt(Math.random()) * 1.6, f = lerp(0.4, 1, k);
      this.puffs.spawn({
        x: cx + Math.cos(a) * rr, y: top + rand(-0.35, 0.3) * f, z: cz + Math.sin(a) * rr,
        vx: Math.cos(a) * rand(0.3, 1.2) * f, vy: rand(0.1, 0.9) * f, vz: Math.sin(a) * rand(0.3, 1.2) * f,
        size: lerp(0.05, 0.17, k) * rand(0.6, 1.4), life: rand(0.35, 0.75), burst: null,
      });
    }
    // white splashes popping up where the drops come down, and round the stub at the column's foot
    b.splashAcc += dt * (b.spray > 0.5 ? lerp(10, 36, k) : 0);
    while (b.splashAcc > 1) {
      b.splashAcc -= 1;
      const foot = Math.random() < 0.35, a = Math.random() * TAU, rr = foot ? rand(0.18, 0.45) : b.rLand * rand(0.75, 1.25);
      const ox = foot ? 0 : lean.x, oz = foot ? 0 : lean.y; // (the drops come down under the leaning crown)
      const x = b.x + ox + Math.cos(a) * rr, z = b.z + oz + Math.sin(a) * rr;
      this.puffs.spawn({ x, y: b.floorAt(x, z) + 0.04, z, vx: Math.cos(a) * 0.3, vy: rand(0.5, 1.1), vz: Math.sin(a) * 0.3, size: lerp(0.05, 0.12, k) * rand(0.6, 1.4), life: rand(0.3, 0.5), burst: null });
    }
  }

  /** Make every burst piece visible for one compile, so the first smash never hitches. */
  prewarm(renderer, scene, camera) {
    const b = this.bursts[0], was = [b.node.visible, this.drops.mesh.visible, this.puffs.mesh.visible];
    b.node.visible = this.drops.mesh.visible = this.puffs.mesh.visible = true;
    renderer.compile(scene, camera);
    [b.node.visible, this.drops.mesh.visible, this.puffs.mesh.visible] = was;
  }

  update(dt, player = null) {
    let any = false;
    for (const b of this.bursts) {
      if (!b.active) continue;
      any = true;
      b.t += dt;
      b.near = !player || Math.hypot(b.x - player.pos.x, b.z - player.pos.z) < SPRAY_NEAR;
      this.shape(b, dt);
      this.emit(b, dt);
    }
    if (any || this.drops.mesh.visible) this.drops.update(dt, dropShape, this._onLand);
    if (any || this.puffs.mesh.visible) this.puffs.update(dt, puffShape);
  }
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}
