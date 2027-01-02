// materials.js — the CJS2 "toy diorama" look: flat pastel colours, MeshToonMaterial with a hard
// 3-step ramp, and cool violet shadows. No textures but one (the shop windows / blade signs: shop-atlas.js), no outlines.
import * as THREE from 'three';
import { noiseTexture } from './noise-tex.js';
import { shopAtlas, ROOMS, ROOM_DEPTH, CUTOUT_DEPTH, SHOW_DEPTH, FINE_DEPTH, FLOOR_DEPTH, ATLAS_W, ATLAS_H, TILE } from './shop-atlas.js';

// Palette k-means-sampled from Car Jack Streets 2 footage (~/Desktop/CJS): pastel facades, lavender-grey asphalt,
// pale lilac sidewalks, olive-lime greenery, cyan water, red steel — and cool violet shadows
// (the violet comes from the lavender sky light filling everything the sun can't reach).
export const PALETTE = {
  sky: '#cfc9e6',
  asphalt: '#9e9fa9', // (Chicago's pale weathered grey, lighter than the CJS2 footage's lavender)
  asphaltDark: '#90919c',
  sidewalk: '#b5afcb',
  landBody: '#9893bd',
  dioramaBase: '#5f5888',
  water: '#5fd0e2',
  lake: '#58c8e0',
  glint: '#effdff',
  grass: '#9da830',
  leaf: '#9fb63a',
  leaf2: '#7fa232',
  leafShade: '#5f7d26', // the shaded lower boughs of a canopy
  leafSun: '#bcd35c', // its sunlit crown
  pine: '#86a83a',
  trunk: '#6b4a3a',
  laneYellow: '#e3c24a',
  laneWhite: '#eceaf4',
  skid: '#36334f',
  smoke: '#f3f1f8',
  elevated: '#6f7fa3',
  rail: '#d4d6e4',
  tie: '#5f4b55',
  platform: '#c9c3dd',
  canopy: '#4f9cba',
  bridgeSteel: '#d84a4c',
  bridgeHouse: '#ecd0b8',
  bridgeRoof: '#c94448',
  railing: '#dcd8ea',
  hvac: '#e6e2ee',
  hvac2: '#aeaacb',
  waterTower: '#c08a6c',
  waterTowerRoof: '#7f5a50',
  lampPost: '#f6dfe2',
  lampHead: '#fff4ea',
  signalPole: '#3b3839', // Chicago's signal poles, mast arms and sign posts: painted near-black, not the old lavender
  // Chicago street furniture
  curb: '#ddd8ea',
  sawhorseWood: '#b88a5c',
  treeGrate: '#5d5874',
  streetSign: '#168a6a', // Chicago's teal-green street-name blades
  signText: '#f6f7f2',
  ctaBlue: '#1d5aa8',
  ctaDark: '#23262f',
  ctaPost: '#7d8492',
  stall: '#e6e4ef',
  window: '#d6d4e4',
  plaza: '#c9c3dc',
  table: '#b7b0d4',
  path: '#ddd3bd',
  cpdBlue: '#2c55c4',
  policeWhite: '#f4f6fb',
};

// --- the comic filters' material tags (comic.js) ---------------------------------------------------
// The colour target's alpha carries one tag per pixel, so a filter can treat a whole category of
// surface differently with no extra pass and no extra geometry. Filter 3 (?filter=3) reads them as its
// three outline tiers:
//   1     a normal surface (buildings, kerbs, road paint …): Tier 2, a subtle line that fades with distance
//   0.94  Tier 1: vehicles, pedestrians, boats, movable bridges, active props — a full crisp line
//   0.5   Tier 3: ground, water, snow (natural surfaces) — no line at all
//   0.25  foliage (leaves, bushes) — Filter 3's own class: a light, soft charcoal edge, never Tier 1/2 ink
//   0.06  Tier 2: thin street furniture (lamp posts, signal arms, signposts) — a light line
// Each tag is read in its own narrow band (comic.js), so the alpha-blended things in the scene (skids,
// the soft shadow under a tree) match none of them.
export const THIN_TAG = 0.06;
export const TIER1_TAG = 0.94;
export const NATURAL_TAG = 0.5;
const TIER1_MARK = `gl_FragColor.a = ${TIER1_TAG}; // (comic.js: Tier 1, full crisp ink)`;
const NATURAL_MARK = `gl_FragColor.a = ${NATURAL_TAG}; // (comic.js: Tier 3, natural surface: no ink)`;
const THIN_MARK = `gl_FragColor.a = ${THIN_TAG}; // (comic.js: this pixel is thin street furniture)`;

/**
 * Mark an opaque material as Tier 1: Filter 3 runs its Filter 2 pass on these pixels, so the object keeps
 * the same ink, cel and contact shading in both filters. Use it for every part of a Tier 1 thing (flames,
 * smoke, beacons, warning lamps, brake lights) that is not already on vehicleMaterial(). The material must
 * be opaque (transparent overlays cannot carry the alpha tag).
 */
export function tagTier1(mat) {
  mat.blending = THREE.NoBlending; // (the tier tag in the alpha lands as written)
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    prev?.call(mat, sh, renderer);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${TIER1_MARK}`);
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : mat.type}-tier1`;
  mat.needsUpdate = true;
  return mat;
}

// ---------------------------------------------------------------------------
// Cel-shading ramp: 3 hard steps. Step 0 = sun contributes nothing, so faces turned away
// from the sun read exactly like cast shadows (lavender ambient only) — as in CJS2.
let gradientMap = null;
export function getGradientMap() {
  if (!gradientMap) {
    const data = new Uint8Array([0, 150, 255]); // away / grazing / facing the sun
    gradientMap = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.generateMipmaps = false;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

let carGradientMap = null;
/**
 * The cars' own cel ramp (car-hq.js): the same three tones, but the lit step starts lower (dotNL 0.2, not 1/3) and each
 * step's edge is softened a little. A winter sun is only ~25° up at noon (≥ 14° in the game), so a level hood sat right on
 * the city ramp's lit edge, and the slight curve of a car's hood wandered it across the panel in a jagged line.
 */
export function getCarGradientMap() {
  if (!carGradientMap) {
    const N = 128, data = new Uint8Array(N), step = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < N; i++) {
      const d = ((i + 0.5) / N) * 2 - 1; // (three's toon looks the ramp up at dotNL · 0.5 + 0.5)
      data[i] = Math.round(150 * step(-0.26, -0.18, d) + 105 * step(0.16, 0.24, d));
    }
    carGradientMap = new THREE.DataTexture(data, N, 1, THREE.RedFormat);
    carGradientMap.minFilter = THREE.LinearFilter;
    carGradientMap.magFilter = THREE.LinearFilter;
    carGradientMap.generateMipmaps = false;
    carGradientMap.needsUpdate = true;
  }
  return carGradientMap;
}

// ---------------------------------------------------------------------------
const unlitCache = new Map();
/** Unlit flat colour (sign bulbs, neon) — reads the same in sun or shadow. */
export function unlit(color) {
  let m = unlitCache.get(color);
  if (!m) unlitCache.set(color, (m = new THREE.MeshBasicMaterial({ color })));
  return m;
}

// ---------------------------------------------------------------------------
// Night lighting (driven by time-of-day.js). Everything that glows after dark reads one shared
// uniform, so dusk → night is a single number change: no per-lamp lights, no shader recompiles.
export const nightLevel = { value: 0 }; // 0 = day … 1 = full night
export const lampLevels = { head: { value: 0 }, tail: { value: 0 }, polR: { value: 0 }, polB: { value: 0 }, polW: { value: 0 }, top: { value: 0 }, amber: { value: 0 } }; // vehicle lenses + police / fire lightbars + the player cab's TAXI topper + the winter plows' beacons
/** Materials only worth drawing after dark (light pools, headlight beams): hidden by day. */
export const nightOnly = new Set();

const litCache = new Map();
/** Toon material that glows `glow` at night (lamp heads, bridgehouse windows, the theatre marquee). */
export function toonLit(color, glow, { offset = 0 } = {}) {
  const key = `${color}|${glow}|${offset}`;
  let m = litCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), emissive: glow });
  if (offset !== 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = offset;
    m.polygonOffsetUnits = offset;
  }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uNight;');
  };
  m.customProgramCacheKey = () => 'cjs2-night-lit';
  litCache.set(key, m);
  return m;
}

const poolCache = new Map();
/** Flat additive pool of lamp light on the ground: hard-edged toon discs, scaled by the night level. */
export function lightPool(color) {
  let m = poolCache.get(color);
  if (m) return m;
  m = new THREE.MeshBasicMaterial({
    color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uNight;');
  };
  m.customProgramCacheKey = () => 'cjs2-light-pool';
  m.visible = false;
  nightOnly.add(m);
  poolCache.set(color, m);
  return m;
}

let vehicleMat = null;
/**
 * Vertex-coloured toon material for vehicles. A per-vertex `lamp` tag (1 = headlight, 2 = tail light)
 * lights the lenses from the shared lamp levels, so every car's lights switch on together at dusk.
 */
export function vehicleMaterial() {
  return (vehicleMat ??= lampToonMaterial('cjs2-vehicle-lamps-v3'));
}

/** Seconds of crowd animation (advanced by the easter eggs each frame). */
export const crowdTime = { value: 0 };
let dancerMat = null;
/**
 * The vehicle toon (lamp tags and all) plus a little vertex-shader dance for crowds merged into one
 * mesh: per-vertex `anim` = (phase, bounce m, sway lean per m of height, feet y) and `animAxis` =
 * (sideways x, sideways z, beats per second). Each figure bobs and leans side to side about its feet;
 * it costs nothing on the CPU and the cluster stays a single draw call.
 */
export function dancerMaterial() {
  return (dancerMat ??= lampToonMaterial('cjs2-dancers-v2', (sh) => {
    sh.uniforms.uTime = crowdTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec4 anim;\nattribute vec3 animAxis;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float dPh = uTime * animAxis.z * 6.2832 + anim.x;
        float dS = sin( dPh );
        float dStep = sin( dPh * 0.5 ); // a slower shuffle under the beat
        transformed.y += anim.y * abs( dS );
        transformed.xz += animAxis.xy * ( dStep * 0.07 ); // feet shifting from side to side
        transformed.xz += animAxis.xy * ( dS * anim.z * max( 0.0, transformed.y - anim.w ) );`);
  }));
}

let crowdMat = null;
/**
 * The crowds (crowd.js, sidewalk-crowd.js): people.js's crowd cuts, instanced, every person their own colours and their
 * own movement. Each vertex's `slot` picks the person's colour it wears (iTop, iBot, iSkin, iHair; slot 4 its own), the
 * vertex colour shading it; its `part` says which limb it is on (1 / 2 legs, 5 / 6 legs under a skirt, 3 / 4 arms: the
 * odd ones on −x), posed about the hips (0.88 m), knees (0.48 m) and shoulders (1.385 m) by iAnim = (stride phase,
 * stride in 1.44 m units: 0 standing, the person's own offset, temperament: 0 at ease, 1 a waver, 2 a cheerer, 3 a
 * dancer, 4 a skater; +8 seated; −1 a figure far off, left as built). The walk (crowdGait) is locked to the ground: the
 * callers advance the phase by the distance covered over a stride that grows with speed (crowd.js gaitStep), and each
 * planted shoe rolls heel → toe with the body riding over it, so its contact never slides. ~60 % stance, the knee bent
 * only to swing the foot through, the arms swinging against the legs (elbows soft), the hips and shoulders turning
 * against each other, a lean into the pace; at rest, breathing and the weight shifted from leg to leg. Each person's own
 * arm swing, cadence and posture come from their offset. All on the crowd clock: nothing per frame for a crowd at rest.
 */
export function crowdMaterial() {
  return (crowdMat ??= lampToonMaterial('cjs2-crowd-v7', (sh) => {
    sh.uniforms.uTime = crowdTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
attribute float slot;
attribute float part;
attribute vec3 iTop;
attribute vec3 iBot;
attribute vec3 iSkin;
attribute vec3 iHair;
attribute vec4 iAnim;
// turns about x (+: what's above the pivot forward, below it back), z, and y (+: the −x side forward)
vec3 crowdTurn( vec3 p, float a ) { float c = cos( a ), s = sin( a ); return vec3( p.x, p.y * c - p.z * s, p.y * s + p.z * c ); }
vec3 crowdTurnZ( vec3 p, float a ) { float c = cos( a ), s = sin( a ); return vec3( p.x * c - p.y * s, p.x * s + p.y * c, p.z ); }
vec3 crowdYaw( vec3 p, float a ) { float c = cos( a ), s = sin( a ); return vec3( p.x * c + p.z * s, p.y, p.z * c - p.x * s ); }
float crowdHash( float x, float k ) { return fract( sin( x * k ) * 43758.5453 ); }
// a skater (temperament 4): the legs push out to the side in turn, the arms held a little out, swinging with them
vec3 crowdSkate( vec3 q, float pt, float ph ) {
  float s1 = max( 0.0, sin( ph ) ), s2 = max( 0.0, -sin( ph ) );
  if ( pt > 0.5 && pt < 2.5 ) return crowdTurnZ( q, pt < 1.5 ? -0.34 * s1 : 0.34 * s2 );
  if ( pt > 2.5 && pt < 4.5 ) { float side = pt < 3.5 ? -1.0 : 1.0; return crowdTurnZ( crowdTurn( q, 0.3 * sin( ph ) * side ), side * ( 0.3 + 0.06 * sin( ph ) ) ); }
  return q;
}
// A planted foot: the leg straight from the hip (0.88 m) to the shoe, rocking on its heel corner (0.075 m behind the
// ankle) until the foot's flat, then on its toe (0.205 m ahead), the body q m on past the foot-flat moment. Returns the
// hip angle and how far the hips sit below their standing height for that corner to touch the ground.
vec2 crowdRock( float q ) {
  if ( q < 0.0 ) { float a = asin( clamp( ( 0.075 + q ) / 0.88319, -1.0, 1.0 ) ) - 0.085022; return vec2( a, 0.88 * cos( a ) - 0.075 * sin( a ) - 0.88 ); }
  float a = asin( clamp( ( q - 0.205 ) / 0.903562, -1.0, 1.0 ) ) + 0.228873;
  return vec2( a, 0.88 * cos( a ) + 0.205 * sin( a ) - 0.88 );
}
// One leg at u of its cycle (0: its heel strike) on a stride of S m, in stance for the first beta of it: (hip angle,
// knee bend, the hips' height it allows or −1 off the ground). In stance the leg stays straight and its contact stays
// put (the body's travel u·S past the strike, 34 % of the stance on the heel); over the last 5 % of it the foot gives
// up the weight (the hips free to drop onto the other leg: no jolt as it lifts). In swing the knee folds at once,
// most (~55° at a full stride) by 30 % of the way, straight again at the next strike, while the thigh comes through
// quickly — a little past the heel's mark by 40 %, back onto it as the leg reaches out — so the foot clears the
// ground without kicking up behind.
vec3 crowdLeg( float u, float beta, float S, float sk, float qhs, vec2 hs, vec2 to ) {
  if ( u < beta ) {
    vec2 r = crowdRock( qhs + u * S );
    return vec3( r.x, 0.0, r.y - 0.04 * sk * smoothstep( beta - 0.05, beta, u ) );
  }
  float s = ( u - beta ) / ( 1.0 - beta );
  float a = mix( to.x, hs.x - 0.08 * sk, smoothstep( 0.0, 0.4, s ) ) + 0.08 * sk * smoothstep( 0.6, 1.0, s );
  float k = 0.95 * sk * sin( 1.5707963 * min( s / 0.3, 1.0 ) ) * ( 1.0 - smoothstep( 0.5, 1.0, s ) );
  return vec3( a, k, -1.0 );
}
// The pose: vertex p (its normal n) of a figure's part pt, by iAnim an at crowd time t.
void crowdPose( inout vec3 p, inout vec3 n, float pt, vec4 an, float t ) {
  float seated = step( 7.5, an.w ), kind = an.w - 8.0 * seated, off = an.z;
  if ( kind > 3.5 ) { // (a skater: as they were)
    vec3 piv = pt > 2.5 && pt < 4.5 ? vec3( 0.0, 1.385, 0.0 ) : vec3( 0.0, 0.88, 0.0 );
    if ( pt > 0.5 ) { p = crowdSkate( p - piv, pt, an.x ) + piv; n = crowdSkate( n, pt, an.x ); }
    p.y += an.y * 0.025 * abs( cos( an.x ) );
    p.x += ( 1.0 - an.y ) * 0.014 * sin( t * 0.7 + off ) * clamp( p.y / 1.7, 0.0, 1.0 );
    return;
  }
  float h1 = crowdHash( off, 12.9898 ), h2 = crowdHash( off, 78.233 ), h3 = crowdHash( off, 39.425 ), h4 = crowdHash( off, 26.651 );
  float S = clamp( an.y * 1.44, 0.0, 1.75 ), walk = smoothstep( 0.05, 0.7, S ), idle = 1.0 - walk, sk = sqrt( clamp( S / 0.9, 0.0, 1.0 ) );
  // the legs: stance shortening with speed, each person's own a touch either way; the second leg half a cycle on
  float beta = 0.61 - 0.03 * smoothstep( 1.1, 1.6, S ) + ( h4 - 0.5 ) * 0.02, qhs = -0.34 * beta * S;
  vec2 hs = crowdRock( qhs ), to = crowdRock( qhs + beta * S );
  float u1 = fract( an.x * 0.15915494 ), u2 = fract( u1 + 0.5 );
  vec3 g1 = crowdLeg( u1, beta, S, sk, qhs, hs, to ), g2 = crowdLeg( u2, beta, S, sk, qhs, hs, to );
  float dy = max( g1.z, g2.z ); // (the body on whichever foot holds it highest: none goes through the ground)
  // at rest: the weight on one leg a while, then the other (the hips over it, the free knee soft), breathing
  float ws = ( smoothstep( -0.55, 0.55, sin( t * ( 0.21 + 0.1 * h2 ) + off * 7.0 ) ) * 2.0 - 1.0 ) * idle * ( 1.0 - seated );
  float shift = 0.018 * ws;
  bool leg = ( pt > 0.5 && pt < 2.5 ) || pt > 4.5, arm = pt > 2.5 && pt < 4.5;
  float side = pt < 1.5 || ( pt > 2.5 && pt < 3.5 ) || ( pt > 4.5 && pt < 5.5 ) ? -1.0 : 1.0;
  if ( leg ) {
    vec3 g = side < 0.0 ? g1 : g2;
    float relax = 0.14 * max( 0.0, -side * ws ), k = g.y + relax, a = g.x - 0.5 * relax;
    // the knee: the shin and shoe, below 0.48 m, eased across the joint so it rounds, not notches; then the hip
    float kw = k * ( 1.0 - smoothstep( 0.44, 0.51, p.y ) );
    if ( kw > 0.0 ) { p = crowdTurn( p - vec3( 0.0, 0.48, 0.018 ), kw ) + vec3( 0.0, 0.48, 0.018 ); n = crowdTurn( n, kw ); }
    p = crowdTurn( p - vec3( 0.0, 0.88, 0.0 ), a ) + vec3( 0.0, 0.88, 0.0 ); n = crowdTurn( n, a );
    vec3 hp = vec3( side * 0.09, 0.88, 0.0 ); // (leaning under the shifted hips, the feet where they stand)
    p = crowdTurnZ( p - hp, -shift / 0.88 ) + hp; n = crowdTurnZ( n, -shift / 0.88 );
    p.x += shift;
  } else {
    if ( arm ) {
      // swinging against the legs (back as its own side's foot reaches forward, a beat behind it), each their own
      // amount, a little more forward than back; the elbow soft, bending further on the forward swing
      float sw = cos( 6.2831853 * ( ( side < 0.0 ? u1 : u2 ) - 0.04 ) ), right = step( 3.5, pt );
      float swing = -0.05 + 0.28 * sk * ( 0.8 + 0.4 * h1 ) * sw * walk + 0.03 * sin( t * 0.8 + off + pt ) * idle;
      float up = smoothstep( 0.55, 0.8, sin( t * 0.33 + off * 1.7 ) ) * idle, raised = -2.7 + 0.18 * sin( t * 5.0 + off );
      float ang = swing;
      if ( kind > 2.5 ) ang = mix( -0.35 - 0.45 * abs( sin( t * 3.3 + off ) ), -2.4 - 0.3 * abs( sin( t * 3.3 + off ) ), up );
      else if ( kind > 1.5 ) ang = mix( swing, raised, up );
      else if ( kind > 0.5 ) ang = mix( swing, raised, up * right );
      float elbow = ( 0.16 + 0.08 * h3 + 0.22 * sk * ( 0.5 - 0.5 * sw ) * walk ) * ( 1.0 - smoothstep( 1.03, 1.11, p.y ) );
      if ( elbow > 0.0 ) { p = crowdTurn( p - vec3( 0.0, 1.07, -0.01 ), -elbow ) + vec3( 0.0, 1.07, -0.01 ); n = crowdTurn( n, -elbow ); }
      p = crowdTurn( p - vec3( 0.0, 1.385, 0.0 ), ang ) + vec3( 0.0, 1.385, 0.0 ); n = crowdTurn( n, ang );
    } else if ( p.y < 0.76 ) {
      // a skirt's or a long coat's hem, carried along by the leg on its side
      float aH = mix( g1.x, g2.x, smoothstep( -0.07, 0.07, p.x ) );
      p.z -= sin( aH ) * ( 0.86 - p.y ) * 0.85 * ( 1.0 - smoothstep( 0.62, 0.76, p.y ) );
    }
    // the hips turning with the legs, the shoulders against them with the arms, the head kept to the front; a lean
    // into the pace (and each their own carriage) from the waist up; the hips over the standing leg, the shoulders
    // back over the feet; breathing
    float hipT = 0.05 * sk * walk * cos( 6.2831853 * u1 ), shT = -0.045 * sk * walk * ( 0.8 + 0.4 * h2 ) * cos( 6.2831853 * ( u1 - 0.04 ) );
    float up1 = arm ? 1.0 : smoothstep( 0.92, 1.32, p.y );
    float yaw = mix( hipT, shT, up1 ) * ( arm ? 1.0 : 1.0 - smoothstep( 1.44, 1.56, p.y ) );
    p = crowdYaw( p, yaw ); n = crowdYaw( n, yaw );
    float tilt = ( 0.045 * S * walk + ( h3 - 0.5 ) * 0.03 ) * ( arm ? 1.0 : smoothstep( 0.84, 1.0, p.y ) );
    p = crowdTurn( p - vec3( 0.0, 0.88, 0.0 ), tilt ) + vec3( 0.0, 0.88, 0.0 ); n = crowdTurn( n, tilt );
    float chest = arm ? 1.0 : smoothstep( 0.95, 1.45, p.y );
    p.x += shift * ( 1.0 - 0.6 * chest );
    p.y += 0.0035 * sin( t * ( 1.45 + 0.35 * h4 ) + off * 3.1 ) * ( arm ? 1.0 : smoothstep( 1.0, 1.38, p.y ) );
  }
  // the body riding over the planted foot (lowest as the feet change, highest as they pass); a dancer's bounce; at rest
  // a slow sway over the feet
  p.y += dy;
  if ( kind > 2.5 ) p.y += 0.045 * abs( sin( t * 3.3 + off ) ) * idle;
  p.z += 0.006 * sin( t * 0.37 + off * 2.3 ) * idle * ( 1.0 - seated ) * p.y;
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  // (temperament −1: a figure far off — no pose at all, it stands as built)
  vec3 cPos = position;
  if ( iAnim.w > -0.5 ) crowdPose( cPos, objectNormal, part, iAnim, uTime );`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed = cPos;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
  vColor.rgb *= slot < 0.5 ? iTop : slot < 1.5 ? iBot : slot < 2.5 ? iSkin : slot < 3.5 ? iHair : vec3( 1.0 );`);
  }));
}

let parkedMat = null;
/** The parked cars' hazard blink (0 / 1) and their headlights flashing with it after dark (0 … the night's
 *  headlight level), both driven by street-parking.js while any alarm is going. */
export const parkedHazard = { value: 0 };
export const parkedHead = { value: 0 };
/**
 * Parked cars (street-parking.js draws them all as BatchedMeshes): the vehicle toon, with each car's paint taken
 * from its batch colour — but only on the `paint` vertices (the body panels, modelled white and shaded grey), so
 * glass, tyres, bumpers and lamps keep their own colours. One model per kind serves every colour. The batch
 * colour's alpha switches a car's lamps on (an alarm): its amber hazard lenses blink with `parkedHazard`, and
 * after dark its headlights flash with them (`parkedHead`).
 */
export function parkedCarMaterial() {
  return (parkedMat ??= lampToonMaterial('cjs2-parked-cars-v3', (sh) => {
    sh.uniforms.uAmber = parkedHazard;
    sh.uniforms.uHead = parkedHead;
    sh.vertexShader = sh.vertexShader
      .replace('vLamp = lamp;', `
        #ifdef USE_BATCHING_COLOR
          vLamp = lamp * step( 0.5, getBatchingColor( getIndirectIndex( gl_DrawID ) ).a );
        #else
          vLamp = lamp;
        #endif`)
      .replace('#include <common>', '#include <common>\nattribute float paint;')
      .replace('#include <color_vertex>', `
        #if defined( USE_COLOR ) || defined( USE_BATCHING_COLOR )
          vColor = vec4( 1.0 );
        #endif
        #ifdef USE_COLOR
          vColor.rgb *= color;
        #endif
        #ifdef USE_BATCHING_COLOR
          vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, paint );
        #endif`);
  }));
}

function lampToonMaterial(key, extra = null, mark = TIER1_MARK) {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true });
  mat.blending = THREE.NoBlending; // (the tier tag in the alpha lands as written)
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHead = lampLevels.head;
    sh.uniforms.uTail = lampLevels.tail;
    sh.uniforms.uPolR = lampLevels.polR;
    sh.uniforms.uPolB = lampLevels.polB;
    sh.uniforms.uPolW = lampLevels.polW;
    sh.uniforms.uTop = lampLevels.top;
    sh.uniforms.uAmber = lampLevels.amber;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lamp;\nvarying float vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = lamp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHead;\nuniform float uTail;\nuniform float uPolR;\nuniform float uPolB;\nuniform float uPolW;\nuniform float uTop;\nuniform float uAmber;\nvarying float vLamp;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${mark}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float isHead = 1.0 - step( 0.5, abs( vLamp - 1.0 ) ), isTail = 1.0 - step( 0.5, abs( vLamp - 2.0 ) );
        float isSign = 1.0 - step( 0.5, abs( vLamp - 3.0 ) );
        float isPolR = 1.0 - step( 0.5, abs( vLamp - 4.0 ) ), isPolB = 1.0 - step( 0.5, abs( vLamp - 5.0 ) ), isPolW = 1.0 - step( 0.5, abs( vLamp - 6.0 ) );
        float isTop = 1.0 - step( 0.5, abs( vLamp - 7.0 ) ), isAmber = 1.0 - step( 0.5, abs( vLamp - 8.0 ) );
        totalEmissiveRadiance += isHead * uHead * vec3( 1.0, 0.93, 0.72 ) + isTail * uTail * vec3( 0.95, 0.1, 0.14 )
          + isSign * uHead * vec3( 1.0, 0.66, 0.22 )
          + isPolR * uPolR * vec3( 1.6, 0.12, 0.14 ) + isPolB * uPolB * vec3( 0.2, 0.45, 1.8 ) + isPolW * uPolW * vec3( 1.5, 1.45, 1.35 )
          + isTop * uTop * vec3( 1.0, 0.78, 0.22 ) + isAmber * uAmber * vec3( 1.7, 0.85, 0.12 );`);
    extra?.(sh);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

let thinLampMat = null;
/** The twin-globe iron lamps (city.js): the vehicle toon, so their globes still glow after dark, marked as
 *  thin street furniture for the comic filters (see toonThinVC). */
export function thinLampMaterial() {
  return (thinLampMat ??= lampToonMaterial('cjs2-twin-lamp-thin-v1', null, THIN_MARK));
}

let muralMat = null;
/**
 * Painted murals: vertex-coloured toon with a little of the paint colour added back, so a mural on a
 * shaded wall still reads as bright paint (a touch dimmer after dark).
 */
export function muralMaterial() {
  if (muralMat) return muralMat;
  muralMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true });
  muralMat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.38 * ( 1.0 - 0.55 * uNight );');
  };
  muralMat.customProgramCacheKey = () => 'cjs2-mural';
  return muralMat;
}

/** Brake-light overlay: unlit bright red, shown per car while it brakes (day or night). Tier 1, so its ink
 *  stays the same in Filter 2 and Filter 3. */
export const brakeMaterial = tagTier1(new THREE.MeshBasicMaterial({ color: '#ff2b3f' }));

// --- soft ground pool (AI traffic, parked alarms) and lens glow (player) -------------------------------
// Both are procedural canvas textures with alpha that feathers to zero inside the quad: no polygon seams.
const POOL_OPACITY = 0.11; // AI traffic ground wash: low, wide and soft (no bright centre)
let poolTex = null;
/**
 * Shared headlight wash on the road (AI traffic, buses, parked alarms): a wide, feathered fan that starts
 * under the bumper, spreads with distance and fades to 0 alpha well inside the quad edge. There is no
 * round centre hotspot: the brightest band is a broad strip right ahead of the car.
 */
export function headlightPoolTexture() {
  if (poolTex) return poolTex;
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = ((x + 0.5) / S) * 2 - 1; // -1 … 1 across the quad's width
    const d = 1 - (y + 0.5) / S; // 0 at the near edge (the bumper end, canvas bottom) … 1 at the far edge
    const half = 0.28 + 0.72 * d; // the fan spreads out with distance from the car
    const q = Math.abs(u) / half;
    // rise off the bumper, fade to 0 well before the far edge, soft across the widening fan
    const a = ss(0, 0.12, d) * (1 - ss(0.18, 0.96, d)) ** 1.35 * (q >= 1 ? 0 : (1 - q * q) ** 2);
    img.data.set([255, 255, 255, Math.round(a * 255)], (y * S + x) * 4);
  }
  g.putImageData(img, 0, 0);
  poolTex = new THREE.CanvasTexture(c);
  return poolTex;
}

let glowTex = null;
/** Radial glow for a headlight lens: a soft gaussian disc fading to 0 at the edge. */
export function headlightGlowTexture() {
  if (glowTex) return glowTex;
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = ((x + 0.5) / S) * 2 - 1, v = ((y + 0.5) / S) * 2 - 1;
    const a = Math.max(0, 1 - Math.hypot(u, v)) ** 2.6;
    img.data.set([255, 255, 255, Math.round(a * 255)], (y * S + x) * 4);
  }
  g.putImageData(img, 0, 0);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

function softPoolMaterial(level, key) {
  const m = new THREE.MeshBasicMaterial({
    color: '#ffeec8', map: headlightPoolTexture(), transparent: true, opacity: POOL_OPACITY, alphaTest: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = level;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor *= uNight;');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

let beamMat = null;
/** Headlight wash on the road ahead of an AI car or bus: one soft additive fan decal, warm, only after dark. */
export function headlightBeamMaterial() {
  if (beamMat) return beamMat;
  beamMat = softPoolMaterial(lampLevels.head, 'cjs2-headlight-pool');
  beamMat.visible = false;
  nightOnly.add(beamMat);
  return beamMat;
}

let parkedBeamMat = null;
/** A parked car's headlight wash (an alarm flashing its headlights after dark): the same soft fan, at parkedHead. */
export function parkedBeamMaterial() {
  if (parkedBeamMat) return parkedBeamMat;
  parkedBeamMat = softPoolMaterial(parkedHead, 'cjs2-parked-pool');
  return parkedBeamMat;
}

// ---------------------------------------------------------------------------
// Chicago bascule-bridge grating: fine steel bars running with the traffic and heavier cross-bars,
// with genuinely open gaps (the girders and the river show through). Openness is drawn with
// antialiased alpha-to-coverage (MSAA) rather than a hard discard, and wherever the bars become too
// fine to resolve (measured per pixel with fwidth — no distance switch) the deck settles smoothly to
// a solid average tone. So it reads the same at the chase camera as up close, with no pop or shimmer.
const grateCache = new Map();
/** `airy`: a fence — from afar it thins to a see-through tone instead of settling solid. */
export function grateMaterial(color, gap = '#3a6478', airy = false) {
  const key = `${color}|${gap}|${airy}`;
  let m = grateCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap() });
  m.alphaToCoverage = true;
  const gapColor = new THREE.Color(gap);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.gapColor = { value: gapColor };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 grate;\nvarying vec2 vGrate;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrate = grate;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGrate;
        uniform vec3 gapColor;
        // 1 on a bar of width frac (fraction of the period), edges antialiased over the pixel footprint fw
        float grateBar(float x, float frac, float fw) {
          float t = fract(x);
          float d = min(t, 1.0 - t);
          float h = frac * 0.5;
          return 1.0 - smoothstep(h - fw, h + fw, d);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 q = vGrate / vec2(1.7, 0.34);            // cross-bars every 1.7 m, bars every 0.34 m
          vec2 fw = fwidth(q);
          float bar = grateBar(q.y, ${airy ? '0.34' : '0.42'}, fw.y);
          float cross = grateBar(q.x, ${airy ? '0.045' : '0.16'}, fw.x);
          float steel = max(bar, cross);
          float blur = smoothstep(0.22, 0.48, fw.y);   // bars smaller than ~2–3 px → average tone
          vec3 c = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, cross);
          vec3 avg = mix(gapColor, diffuseColor.rgb * 0.85, 0.5);
          diffuseColor.rgb = ${airy ? 'c' : 'mix(c, avg, blur)'};
          diffuseColor.a = mix(steel, ${airy ? '0.3' : '1.0'}, blur);       // open gaps (alpha-to-coverage), solid far away
        }`
      );
  };
  m.customProgramCacheKey = () => `cjs2-grate-v3${airy ? '-airy' : ''}`;
  grateCache.set(key, m);
  return m;
}

const toonCache = new Map();
/**
 * Cached cel-shaded material.
 * @param {string} color hex
 * @param {{offset?:number, vertexColors?:boolean}} opts  offset < 0 pulls decals (road paint) forward.
 */
export function toon(color, { offset = 0, vertexColors = false } = {}) {
  const key = `${color}|${offset}|${vertexColors}`;
  let m = toonCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), vertexColors });
  if (offset !== 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = offset;
    m.polygonOffsetUnits = offset;
  }
  toonCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------
// The static city (builder.js) is merged by shader, not by colour: every vertex carries its colour in four
// bytes, sRGB as written in the source ('#rrggbb'), and the vertex shader turns it linear with the same curve
// THREE.Color applies to a material colour — so a merged mesh draws exactly what the one-colour meshes did,
// in a fraction of the draw calls.
const SRGB_VERTEX = /* glsl */ `#include <color_vertex>
#ifdef USE_COLOR_ALPHA
  vColor.rgb = mix( pow( vColor.rgb * 0.9478672986 + 0.0521327014, vec3( 2.4 ) ), vColor.rgb * 0.0773993808, step( vColor.rgb, vec3( 0.04045 ) ) );
#endif`;
const srgbVertexColors = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', SRGB_VERTEX); };
const vcToonCache = new Map();
/** Plain cel-shaded material for the static city's vertex-coloured meshes (offset < 0: decals). */
export function toonVC({ offset = 0 } = {}) {
  let m = vcToonCache.get(offset);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true });
  if (offset !== 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = offset;
    m.polygonOffsetUnits = offset;
  }
  m.onBeforeCompile = srgbVertexColors;
  m.customProgramCacheKey = () => 'cjs2-toon-vc';
  vcToonCache.set(offset, m);
  return m;
}

let unlitVCMat = null;
/** unlit() for the static city: the colour per vertex. */
export function unlitVC() {
  if (unlitVCMat) return unlitVCMat;
  const m = (unlitVCMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true }));
  m.onBeforeCompile = srgbVertexColors;
  m.customProgramCacheKey = () => 'cjs2-unlit-vc';
  return m;
}

let foliageMat = null;
/**
 * Tree canopies and bushes (trees.js): the city's vertex-coloured toon with flat shading, so every facet of
 * a low-poly canopy catches the sun on its own and the shape turns in the light instead of reading as a
 * flat disc. It also writes a marker in the colour target's alpha (0.25 = foliage); the comic filters read
 * it to step their ink off the leaves. Blending is off, so that marker lands as written.
 */
export function toonFoliageVC() {
  if (foliageMat) return foliageMat;
  // (the facets come from the builder: geometry() re-normalises every triangle flat, so each face of a canopy
  // catches the sun on its own — MeshToonMaterial has no flatShading flag of its own)
  const m = (foliageMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true }));
  m.blending = THREE.NoBlending;
  m.onBeforeCompile = (sh) => {
    srgbVertexColors(sh);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      '#include <opaque_fragment>\n\tgl_FragColor.a = 0.25; // (comic.js: this pixel is foliage)',
    );
  };
  m.customProgramCacheKey = () => 'cjs2-foliage-vc';
  return m;
}


let plantMat = null;
/**
 * The instanced planting (mag-mile.js): flat-shaded triangles in their own colours, except that a colour over 1 is the
 * instance's own, (colour − 1) times as bright — so one tulip model has green leaves and flowers of any colour. Marked as
 * foliage for the comic filters (see toonFoliageVC).
 */
export function plantingMaterial() {
  if (plantMat) return plantMat;
  const m = (plantMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true, side: THREE.DoubleSide }));
  m.blending = THREE.NoBlending; // (the marker lands as written)
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `vColor = vec4( color, 1.0 );
#ifdef USE_INSTANCING_COLOR
  if ( color.r > 1.0 ) vColor.rgb = instanceColor.rgb * ( color - 1.0 );
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n\tgl_FragColor.a = 0.25; // (comic.js: this pixel is foliage)');
  };
  m.customProgramCacheKey = () => 'cjs2-planting';
  return m;
}

let thinMat = null;
/**
 * Thin street furniture (lamp posts, traffic-signal poles and mast arms, street-name posts): the city's
 * vertex-coloured toon, marked in the colour target's alpha (0.06 = thin). comic.js reads the mark and
 * steps its ink back there (`uThinInk`), so the heavy post-process outline cannot swallow a pole only a
 * pixel or two wide — where the left and right edge lines would meet and read as a dark smudge.
 */
export function toonThinVC() {
  if (thinMat) return thinMat;
  const m = (thinMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true }));
  m.blending = THREE.NoBlending; // (the marker lands as written)
  m.onBeforeCompile = (sh) => {
    srgbVertexColors(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${THIN_MARK}`);
  };
  m.customProgramCacheKey = () => 'cjs2-thin-vc';
  return m;
}

let tier1VCMat = null;
/** toonVC for static city geometry that should pop with the full Tier 1 line (builder.js `tier1`: Macy's clocks). */
export function toonTier1VC() {
  if (tier1VCMat) return tier1VCMat;
  const m = (tier1VCMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true }));
  m.blending = THREE.NoBlending; // (the tier tag in the alpha lands as written)
  m.onBeforeCompile = (sh) => {
    srgbVertexColors(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${TIER1_MARK}`);
  };
  m.customProgramCacheKey = () => 'cjs2-tier1-vc';
  return m;
}

let tier1Mat = null;
/**
 * toon() for the active props the player works with in a mode (hydrants): marked as Tier 1 in the colour
 * target's alpha (0.94), so Filter 3 gives it the same full crisp ink as the vehicles.
 */
export function toonTier1(color, { vertexColors = false } = {}) {
  if (tier1Mat && !vertexColors) return tier1Mat;
  const m = tagTier1(new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), vertexColors }));
  if (!vertexColors) tier1Mat = m;
  return m;
}

const thinToonCache = new Map();
/** toon() (props.js instanced pieces) with the same thin-furniture alpha mark as toonThinVC. */
export function toonThin(color, { vertexColors = false } = {}) {
  const key = `${color}|${vertexColors}`;
  let m = thinToonCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), vertexColors });
  m.blending = THREE.NoBlending; // (the marker lands as written)
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${THIN_MARK}`);
  };
  m.customProgramCacheKey = () => 'cjs2-thin-toon';
  thinToonCache.set(key, m);
  return m;
}

// --- the soft dark patch under a tree: one merged transparent mesh for the whole city -------------------
let treeShadowTex = null;
function treeShadowTexture() {
  if (treeShadowTex) return treeShadowTex;
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1;
    const a = Math.max(0, 1 - Math.hypot(u, v)) ** 1.5; // solid centre, soft round rim
    const g = Math.round(a * 255);
    img.data.set([g, g, g, 255], (y * S + x) * 4); // (an alphaMap reads the green channel)
  }
  ctx.putImageData(img, 0, 0);
  treeShadowTex = new THREE.CanvasTexture(c);
  return treeShadowTex;
}

let treeShadowMat = null;
/** The ground contact patch under a tree (trees.js emits the circles): transparent, no depth write. */
export function treeShadowMaterial() {
  return (treeShadowMat ??= new THREE.MeshBasicMaterial({
    color: '#2a2440', alphaMap: treeShadowTexture(), transparent: true, opacity: 0.45, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
}

const litVCCache = new Map();
/** toonLit() for the static city: the colour and the after-dark glow per vertex (`glow`: sRGB bytes, like the colour). */
export function toonLitVC({ offset = 0 } = {}) {
  let m = litVCCache.get(offset);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true, emissive: '#ffffff' });
  if (offset !== 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = offset;
    m.polygonOffsetUnits = offset;
  }
  m.onBeforeCompile = (sh) => {
    srgbVertexColors(sh);
    sh.uniforms.uNight = nightLevel;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 glow;\nvarying vec3 vGlow;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = mix( pow( glow.rgb * 0.9478672986 + 0.0521327014, vec3( 2.4 ) ), glow.rgb * 0.0773993808, step( glow.rgb, vec3( 0.04045 ) ) );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec3 vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vGlow * uNight;');
  };
  m.customProgramCacheKey = () => 'cjs2-night-lit-vc';
  litVCCache.set(offset, m);
  return m;
}

let poolVCMat = null;
/** lightPool() for the static city: the colour per vertex (night only, like the others). */
export function lightPoolVC() {
  if (poolVCMat) return poolVCMat;
  const m = (poolVCMat = new THREE.MeshBasicMaterial({
    color: '#ffffff', vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  }));
  m.onBeforeCompile = (sh) => {
    srgbVertexColors(sh);
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uNight;');
  };
  m.customProgramCacheKey = () => 'cjs2-light-pool-vc';
  m.visible = false;
  nightOnly.add(m);
  return m;
}

let silhouetteMat = null;/**
 * Past the fog's far end everything is drawn flat fog colour, so a map square lost in the fog is drawn as one
 * unlit mesh of its tall parts in that colour (draw-distance.js keeps it the fog's colour): the same outline
 * against the sky, one draw call instead of one per material.
 */
export function fogSilhouetteMaterial() {
  return (silhouetteMat ??= new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
}

// ---------------------------------------------------------------------------
// X-ray silhouette for the player car when something blocks the view: pass 1 stamps the
// car's whole silhouette into the stencil buffer (hidden or not, so no depth test), pass 2 draws
// an inflated hull only where it is hidden AND outside that stamp — leaving just a yellow outline
// ring round the car. (Stamping only the hidden part let the hulls of the lamps, bumpers and roof
// panel, which sit behind the car's own surface, draw yellow lines over the body wherever it showed
// through, e.g. between the 'L' ties.)
export const XRAY_COLOR = '#ffd84a';
export function xrayMaterials() {
  const mask = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    transparent: true,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const ring = new THREE.MeshBasicMaterial({
    color: XRAY_COLOR,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
    transparent: true,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.KeepStencilOp,
  });
  return { mask, ring };
}

// Traffic-signal lamps (unlit so they pop). Colors are driven by traffic.js Signals.
export const SIGNAL_COLORS = { G: '#3dff86', Y: '#ffcb1f', R: '#ff3b2e' };
// Each head has three lenses (street-furniture.js: an `aspect` per vertex, 0 red at the top, 1 amber, 2 green): the
// one for the axis's state shows its colour, a near-white hot core in its middle (`rim` 0 at the centre), never fogged
// (a lit signal reads down the street through the haze); the other two are dark glass with a hint of their own.
const ASPECT = { R: 0, Y: 1, G: 2 };
function signalMaterial(s) {
  const m = new THREE.MeshBasicMaterial({ color: SIGNAL_COLORS[s], fog: false });
  m.userData.state = { value: ASPECT[s] };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uState = m.userData.state;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aspect;\nattribute float rim;\nvarying float vAspect;\nvarying float vRim;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAspect = aspect;\nvRim = rim;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uState;\nvarying float vAspect;\nvarying float vRim;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 own = vAspect < 0.5 ? vec3( 1.0, 0.05, 0.03 ) : vAspect < 1.5 ? vec3( 1.0, 0.55, 0.01 ) : vec3( 0.04, 0.77, 0.17 );
        if ( abs( vAspect - uState ) > 0.5 ) diffuseColor.rgb = own * 0.09 + vec3( 0.012, 0.013, 0.016 );
        else diffuseColor.rgb = mix( mix( diffuseColor.rgb, vec3( 1.0 ), 0.62 ), diffuseColor.rgb, smoothstep( 0.3, 0.85, vRim ) );`);
  };
  m.customProgramCacheKey = () => 'signal-lens-aspect-v2';
  return m;
}
export const signalMaterials = { NS: signalMaterial('G'), EW: signalMaterial('R') };
// The lit lens's glow: a soft square of light round each lens (street-furniture.js signalHalos, `aspect` as the
// lenses'), only the lit one's drawn, added onto the picture (never fogged; the alpha tags under it left as they are,
// for the comic filter), brighter after dark. Shares its lenses' colour and state.
function signalHaloMaterial(lens) {
  const m = new THREE.MeshBasicMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.CustomBlending });
  m.color = lens.color;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uState = lens.userData.state;
    sh.uniforms.uNight = nightLevel;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aspect;\nvarying float vAspect;\nvarying vec2 vQ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAspect = aspect;\nvQ = uv * 2.0 - 1.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uState;\nuniform float uNight;\nvarying float vAspect;\nvarying vec2 vQ;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if ( abs( vAspect - uState ) > 0.5 ) discard;
        float glow = pow( max( 0.0, 1.0 - length( vQ ) ), 2.4 );
        diffuseColor.rgb *= glow * mix( 0.95, 1.2, uNight );`);
  };
  m.customProgramCacheKey = () => 'signal-lens-halo';
  return m;
}
export const signalHaloMaterials = { NS: signalHaloMaterial(signalMaterials.NS), EW: signalHaloMaterial(signalMaterials.EW) };
/** Show state s ('G' | 'Y' | 'R') on an axis's lenses (and so their glow). */
export function showSignal(axis, s) {
  const m = signalMaterials[axis];
  m.color.set(SIGNAL_COLORS[s]);
  m.userData.state.value = ASPECT[s];
}

// ---------------------------------------------------------------------------
// Facade patterns for real OSM buildings. Per-vertex `facade` = (style, topY, baseY, raised) and
// `facadeColor` (window glass). The fragment shader paints window grids on vertical faces from world
// position — no textures, no extra geometry:
//   1 = punched windows (limestone / brick), 2 = ribbon windows (mid-rise), 3 = glass curtain wall (towers);
//   0.75 = slit-windowed precast concrete, laid out per face (the MCC: mcc.js);
//   0.55 = a round drum's tall narrow windows, laid out per face (the Sullivan Center's corner: shopfronts.js);
//   0.62 = plain coursed stone, 0.66 = one painted opening (a lancet, a rose, a door…) per quad (churches.js, casino.js).
// Far away the grid fades to its average tone so big facades never shimmer. Street level is a lobby (glass between
// piers, now and then a recessed entry, a muted trim band); shops and restaurants get real fronts (shopfronts.js),
// whose windows and blade signs ride in the same meshes as style 4 + 2 × tile + lit (builder.js shopQuad): its left
// edge at facadeColor.x along the wall, in panes of facadeColor.y m. A window is drawn as a room behind the glass
// from the shop atlas's pictures (shop-atlas.js); a sign face is a word from it; tile 14 is no picture: a name
// board's flat lettering, lit after dark; tile 15 is the grocery's room (the atlas's bottom row); 16–19 are the wide
// sign words over the grocery stores, of which a quad shows the middle facadeColor.z of the strip; 20–21 are the
// department stores' show window and sales floor (row 5), their plain greys in the quad's vertex colour (shopTint);
// 22 is the Sullivan Center rotunda's cast iron (the screen over a door or plain glass, by facadeColor.z), drawn flat;
// 23 is the Loop landmarks' fine shops (row 6: two back walls, two cut-outs, picked window by window).
// raised = 1: a part that starts off the ground, so it has no street level.
const FACADE_VERT = /* glsl */ `
attribute vec4 facade;
attribute vec3 facadeColor;
varying vec4 vFacade;
varying vec3 vFacadeColor;
varying vec3 vFacadeW;
varying vec3 vFacadeN;
`;
// the shop rooms' flat colours and sizes (shop-atlas.js), as shader constants
const glslVec3 = (hex) => { const c = new THREE.Color(hex ?? '#000000'); return `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`; };
const SHOP_GLSL = [
  `const float SHOP_D = ${ROOM_DEPTH.toFixed(2)}, SHOP_CUT = ${CUTOUT_DEPTH.toFixed(2)}, SHOP_GROCERY = ${TILE.GROCERY.toFixed(1)}, SHOP_SHOW = ${TILE.SHOW.toFixed(1)};`,
  `const float SHOP_D_SHOW = ${SHOW_DEPTH.toFixed(2)}, SHOP_D_FLOOR = ${FLOOR_DEPTH.toFixed(2)}, SHOP_FINE = ${TILE.FINE.toFixed(1)}, SHOP_D_FINE = ${FINE_DEPTH.toFixed(2)};`,
  `const vec2 SHOP_ATLAS = vec2( ${ATLAS_W.toFixed(1)}, ${ATLAS_H.toFixed(1)} );`,
  ...['wall', 'floor', 'ceil', 'panel'].map((k) => `const vec3 SHOP_${k.toUpperCase()}[${ROOMS.length}] = vec3[${ROOMS.length}]( ${ROOMS.map((r) => glslVec3(r[k])).join(', ')} );`),
  `const float SHOP_BOARDS[${ROOMS.length}] = float[${ROOMS.length}]( ${ROOMS.map((r) => r.boards.toFixed(1)).join(', ')} );`,
].join('\n');
const FACADE_FRAG = /* glsl */ `
varying vec4 vFacade;
varying vec3 vFacadeColor;
varying vec3 vFacadeW;
varying vec3 vFacadeN;
uniform float uNight;
uniform sampler2D uShopAtlas;
uniform sampler2D uNoise;
/** The wall's own grain (noise-tex.js, u along the wall and h up it, in m): broad weathered patches, soft vertical
 *  run-off streaks, a fine grain in the stone or render, and a little grime toward the street. No joints, no grid. */
vec3 wallGrain( vec3 wall, float u, float h ) {
  float broad = texture2D( uNoise, vec2( u / 31.0, h / 43.0 ) + 0.17 ).b;
  float streak = texture2D( uNoise, vec2( u / 6.5, h / 58.0 ) + 0.53 ).g;
  float fine = texture2D( uNoise, vec2( u, h ) / 5.5 + 0.31 ).r;
  float grime = 1.0 - 0.07 * ( 1.0 - smoothstep( 0.0, 8.0, h ) );
  return wall * ( 0.94 + broad * 0.08 + ( streak - 0.5 ) * 0.07 + ( fine - 0.5 ) * 0.07 ) * grime;
}
${SHOP_GLSL}
/** A point (0–1 across, 0–1 up) in the 256 px atlas cell at o (px, from the top left) as a texture uv. */
vec2 shopUV( vec2 o, vec2 q ) {
  q = clamp( q, 0.0, 1.0 );
  return vec2( ( o.x + 3.0 + q.x * 250.0 ) / SHOP_ATLAS.x, 1.0 - ( o.y + 3.0 + ( 1.0 - q.y ) * 250.0 ) / SHOP_ATLAS.y );
}
/**
 * A department store's picture: its plain greys (a show window's backdrop, the sales floor's department boards) in the
 * window's own colour (its vertex colour), at their brightness — #7c7c7c is the colour itself (shop-atlas.js).
 */
vec3 shopTint( vec3 c, vec3 tint ) {
  float hi = max( c.r, max( c.g, c.b ) ), lo = min( c.r, min( c.g, c.b ) ), lum = dot( c, vec3( 0.3, 0.59, 0.11 ) );
  float k = ( 1.0 - smoothstep( 0.03, 0.1, ( hi - lo ) / max( hi, 0.01 ) ) ) * smoothstep( 0.02, 0.05, lum ) * ( 1.0 - smoothstep( 0.45, 0.6, lum ) );
  return mix( c, tint * ( lum / 0.2 ), k );
}
/** A sign's mask (black panel, grey frame, white letters) coloured: the panel in its own colour, cream letters that glow after dark. */
void shopSign( vec3 tex, float lit, inout vec3 col, out vec3 glow ) {
  float letters = smoothstep( 0.62, 0.95, tex.r );
  float frame = smoothstep( 0.25, 0.6, tex.r ) * ( 1.0 - letters );
  vec3 panel = col;
  col = mix( mix( panel, panel * 1.7 + 0.05, frame ), vec3( 0.93, 0.88, 0.76 ), letters );
  glow = ( vec3( 1.0, 0.8, 0.5 ) * letters * 1.2 + panel * frame * 0.5 ) * lit * uNight;
}
float facadePulse( float x, float a, float b, float w ) {
  return smoothstep( a - w, a + w, x ) - smoothstep( b - w, b + w, x );
}
// sin-free hash (stable for large cell indices); inputs are whole numbers so it never flickers per pixel
float facadeHash( vec3 p ) {
  vec3 q = fract( p * 0.1031 );
  q += dot( q, q.zyx + 31.32 );
  return fract( ( q.x + q.y ) * q.z );
}
`;
const FACADE_APPLY = /* glsl */ `
  vec3 facadeGlow = vec3( 0.0 );
  if ( vFacade.x > 3.5 && abs( vFacadeN.y ) < 0.5 ) {
    // a shop window, a blade-sign face or a name board: tile and lit from the style, u across the quad from its left
    // edge (as seen from in front) in panes of vFacadeColor.y m, v up it from baseY to topY
    vec2 tang = normalize( vec2( -vFacadeN.z, vFacadeN.x ) + 1e-5 );
    float code = floor( vFacade.x + 0.5 ) - 4.0;
    float tile = floor( code * 0.5 + 0.01 );
    float lit = code - tile * 2.0;
    float su = ( dot( vFacadeW.xz, tang ) - vFacadeColor.x ) / vFacadeColor.y;
    float sv = clamp( ( vFacadeW.y - vFacade.z ) / max( vFacade.y - vFacade.z, 0.01 ), 0.0, 1.0 );
    if ( tile > 15.5 && tile < 19.5 ) {
      // a wide sign word (over a grocery store): the middle k of its 512 × 64 px strip, left to right across the quad
      float k = vFacadeColor.z > 0.0 ? vFacadeColor.z : 1.0;
      vec2 o = vec2( 512.0, 1024.0 + ( tile - 16.0 ) * 64.0 ), span = vec2( 506.0 * k, 58.0 ) / SHOP_ATLAS;
      vec2 suv = vec2( ( o.x + 3.0 + 253.0 * ( 1.0 - k ) ) / SHOP_ATLAS.x + clamp( su, 0.0, 1.0 ) * span.x, 1.0 - ( o.y + 3.0 ) / SHOP_ATLAS.y - span.y + sv * span.y );
      vec3 tex = textureGrad( uShopAtlas, suv, vec2( dFdx( su ), dFdx( sv ) ) * span, vec2( dFdy( su ), dFdy( sv ) ) * span ).rgb;
      vec3 sc = diffuseColor.rgb;
      shopSign( tex, lit, sc, facadeGlow );
      diffuseColor.rgb = sc;
    } else if ( tile > 13.5 && tile < 14.5 ) {
      // a shop's name board: plain lettering in its own colour, lit after dark
      facadeGlow = diffuseColor.rgb * 0.7 * lit * uNight;
    } else if ( tile > 7.5 && tile < 13.5 ) {
      // a sign: the panel in its own (vertex) colour, its frame a shade lighter, cream letters that glow after dark
      vec2 o = vec2( 512.0 + ( tile - 8.0 ) * 64.0, 768.0 ), span = vec2( 58.0, 250.0 ) / SHOP_ATLAS;
      vec2 suv = vec2( ( o.x + 3.0 ) / SHOP_ATLAS.x + fract( su ) * span.x, 1.0 - ( o.y + 3.0 ) / SHOP_ATLAS.y - span.y + sv * span.y );
      vec3 tex = textureGrad( uShopAtlas, suv, vec2( dFdx( su ), dFdx( sv ) ) * span, vec2( dFdy( su ), dFdy( sv ) ) * span ).rgb;
      vec3 sc = diffuseColor.rgb;
      shopSign( tex, lit, sc, facadeGlow );
      diffuseColor.rgb = sc;
    } else if ( tile > 21.5 && tile < 22.5 ) {
      // cast iron (the Sullivan Center's rotunda, shopfronts.js), by the quad's part (facadeColor z): 0 the screen over
      // a door — the atlas's mask (the lower 192 px of the 128 × 256 cell at 896, 768) in the quad's iron colour, its
      // openings glass — or 1 plain glass. The glass shows the sky and the street, not the store: dark behind, a
      // little warm light after dark.
      float part = floor( vFacadeColor.z + 0.5 );
      vec3 eye = normalize( vFacadeW - cameraPosition );
      float facing = max( -dot( eye, vFacadeN ), 0.03 );
      float refl = 0.22 + 0.5 * pow( 1.0 - facing, 3.0 ) + 0.05 * facadePulse( fract( su * 0.5 + sv * 0.35 ), 0.2, 0.32, 0.03 );
      vec3 glass = mix( vec3( 0.025, 0.03, 0.035 ), mix( vec3( 0.36, 0.42, 0.5 ), vec3( 0.66, 0.73, 0.82 ), sv ) * ( 1.0 - uNight * 0.85 ), clamp( refl, 0.0, 0.8 ) );
      vec3 warmth = vec3( 1.0, 0.8, 0.52 ) * uNight * lit;
      if ( part > 0.5 ) {
        diffuseColor.rgb = glass;
        facadeGlow = warmth * 0.035; // (a lit room far back, not a window to look through)
      } else {
        vec2 o = vec2( 896.0, 768.0 + 64.0 ), span = vec2( 124.0, 188.0 ) / SHOP_ATLAS;
        vec2 suv = vec2( ( o.x + 2.0 ) / SHOP_ATLAS.x + fract( su ) * span.x, 1.0 - ( o.y + 2.0 ) / SHOP_ATLAS.y - span.y + sv * span.y );
        vec3 tex = textureGrad( uShopAtlas, suv, vec2( dFdx( su ), dFdx( sv ) ) * span, vec2( dFdy( su ), dFdy( sv ) ) * span ).rgb;
        diffuseColor.rgb = mix( diffuseColor.rgb * tex.r / 0.18, glass, tex.g ); // (red 118 = the iron's own colour)
        facadeGlow = warmth * 0.2 * tex.g;
      }
    } else {
      // a window, as a room behind the glass (interior mapping): the ray from the eye through this point runs on into
      // a box one pane wide, from 0.5 m under the glass to 0.25 m over it, SHOP_D deep. Its back wall is the tile's
      // picture (two side by side across a double-width window), a cut-out stands SHOP_CUT behind the glass, the side
      // walls / floor / ceiling (with its lights) are shaded flat. Each pane is its own room — a clothes shop shows a
      // different department in each — and each picture in it is mirrored or not, its cut-out there or not.
      // A department store's (tiles 20–21): a show window, SHOP_D_SHOW deep, one of two backdrops pane by pane in the
      // window's own colour (shopTint) with its mannequins always in front; or a look SHOP_D_FLOOR down its sales floor,
      // the clothes shop's rails along the side walls, a clothes shop's or the denim shop's cut-out by the glass. A
      // narrow one (the Sullivan Center's drum) shows the middle of its picture rather than all of it squeezed.
      float seed = facadeHash( vec3( floor( su ), floor( vFacadeColor.x * 0.37 ), tile ) );
      if ( tile < 2.5 ) tile = mod( tile + floor( seed * 2.999 ), 3.0 );
      bool grocer = abs( tile - SHOP_GROCERY ) < 0.5; // (the grocery: room 8, in the atlas's row 4)
      bool dept = tile > SHOP_SHOW - 0.5 && tile < SHOP_SHOW + 1.5, show = dept && tile < SHOP_SHOW + 0.5; // (rooms 9 and 10, in row 5)
      bool fine = abs( tile - SHOP_FINE ) < 0.5; // (the Loop landmarks' shops: room 11, in row 6)
      int ti = grocer ? 8 : show ? 9 : dept ? 10 : fine ? 11 : int( tile + 0.5 );
      float D = show ? SHOP_D_SHOW : dept ? SHOP_D_FLOOR : fine ? SHOP_D_FINE : SHOP_D;
      float H = max( vFacade.y - vFacade.z, 0.01 ), PW = abs( vFacadeColor.y ), np = max( 1.0, floor( PW / 4.4 + 0.5 ) ), rs = floor( seed * 997.0 );
      float cw = ( dept || fine ) && np < 1.5 ? clamp( PW / 4.0, 0.35, 1.0 ) : 1.0; // (the share of the picture across the pane)
      float y0 = -0.5 / H, y1 = 1.0 + 0.25 / H, ys = 1.0 / ( y1 - y0 );
      vec3 eye = normalize( vFacadeW - cameraPosition );
      float facing = max( -dot( eye, vFacadeN ), 0.03 );
      vec3 d = vec3( dot( eye.xz, tang ) / vFacadeColor.y, eye.y / H, facing / D );
      d.x = d.x >= 0.0 ? max( d.x, 1e-4 ) : min( d.x, -1e-4 );
      d.y = d.y >= 0.0 ? max( d.y, 1e-4 ) : min( d.y, -1e-4 );
      vec3 p = vec3( fract( su ), sv, 0.0 );
      vec3 tw = ( vec3( step( 0.0, d.x ), d.y > 0.0 ? y1 : y0, 1.0 ) - p ) / d;
      float t = min( min( tw.x, tw.y ), tw.z );
      vec3 hp = p + d * t;
      float xb = ( 0.5 + ( hp.x - 0.5 ) * cw ) * np, ib = min( floor( xb ), np - 1.0 ); // (which picture along the back wall)
      float fb = step( 0.5, fract( facadeHash( vec3( ib, rs, 7.0 ) ) * 13.1 ) ); // (mirrored or not)
      vec2 bo = grocer ? vec2( 0.0, 1024.0 ) : show ? vec2( step( 0.5, fract( seed * 7.31 ) ) * 256.0, 1280.0 ) : dept ? vec2( 768.0, 1280.0 )
              : fine ? vec2( step( 0.5, fract( seed * 7.31 ) ) * 256.0, 1536.0 )
              : vec2( mod( tile, 4.0 ), floor( tile / 4.0 ) ) * 256.0, span = vec2( 250.0 ) / SHOP_ATLAS;
      // texture gradients from the picture planes' own projections, which run on smoothly over seams and corners
      vec2 qb = vec2( su * np * cw, ( sv - y0 ) * ys ) + vec2( d.x * np * cw, d.y * ys ) / d.z;
      vec3 room;
      float lamp = 0.0;
      // (metres to the nearest edge of the box face the ray hit: the corners darken, so the room reads as a room)
      vec3 hm = vec3( min( hp.x, 1.0 - hp.x ) * PW, min( hp.y - y0, y1 - hp.y ) * H, ( 1.0 - hp.z ) * D );
      // (a side wall shows the same goods, running back from the glass; a sales floor's, the clothes rails every 4.4 m)
      bool rails = dept && !show;
      vec2 qs = rails ? vec2( hp.z * D / 4.4, ( hp.y - y0 ) * ys ) : vec2( 0.06 + 0.88 * hp.z, ( hp.y - y0 ) * ys );
      vec2 gsx = dFdx( qs ) * span, gsy = dFdy( qs ) * span;
      float edge;
      if ( t == tw.z ) {
        room = textureGrad( uShopAtlas, shopUV( bo, vec2( mix( xb - ib, 1.0 - xb + ib, fb ), ( hp.y - y0 ) * ys ) ), dFdx( qb ) * span, dFdy( qb ) * span ).rgb;
        if ( dept ) room = shopTint( room, diffuseColor.rgb );
        edge = min( hm.x, hm.y );
      } else if ( t == tw.x ) { // a side wall, lined with the same goods (the café's, the booths' and a show window's walls are plain)
        vec3 goods = textureGrad( uShopAtlas, shopUV( rails ? vec2( 0.0 ) : bo, rails ? vec2( 0.06 + 0.88 * fract( qs.x ), qs.y ) : qs ), gsx, gsy ).rgb;
        room = ( ti == 3 || ti == 4 || fine ? SHOP_WALL[ ti ] : show ? shopTint( SHOP_WALL[ ti ], diffuseColor.rgb ) : goods ) * ( 0.56 + 0.3 * ( hp.y - y0 ) * ys );
        edge = min( hm.y, hm.z );
      } else if ( d.y < 0.0 ) { // the floor: boards or tiles, darker towards the glass
        float pat = SHOP_BOARDS[ ti ] > 0.5 ? step( 0.5, fract( hp.x * PW * 2.6 ) ) : mod( floor( hp.x * PW * 1.6 ) + floor( hp.z * D * 1.6 ), 2.0 );
        room = SHOP_FLOOR[ ti ] * ( 0.86 + 0.14 * pat ) * ( 0.72 + 0.28 * hp.z );
        edge = min( hm.x, hm.z );
      } else { // the ceiling and its downlights
        lamp = smoothstep( 0.2, 0.11, length( vec2( fract( hp.x * PW / 2.2 ) - 0.5, ( fract( hp.z * D / 1.3 ) - 0.5 ) * 1.3 ) ) ) * ( ti == 5 ? 0.0 : 1.0 );
        room = mix( SHOP_CEIL[ ti ] * 0.72, vec3( 1.0, 0.93, 0.8 ), lamp );
        edge = min( hm.x, hm.z );
      }
      room *= 0.62 + 0.38 * smoothstep( 0.0, 0.7, edge );
      if ( ti < 6 || ti > 7 ) { // the cut-out, in front of whatever's behind it
        float tf = ( ti == 5 ? 0.03 : SHOP_CUT ) / D / d.z;
        vec3 hf = p + d * tf;
        vec2 qf = vec2( su * np * cw, ( sv - y0 ) * ys ) + vec2( d.x * np * cw, d.y * ys ) * tf;
        vec2 gx = dFdx( qf ) * span, gy = dFdy( qf ) * span;
        float xf = ( 0.5 + ( hf.x - 0.5 ) * cw ) * np, jf = min( floor( xf ), np - 1.0 ), sf = facadeHash( vec3( jf, rs, 11.0 ) );
        float ff = step( 0.5, fract( sf * 29.7 ) ), shown = ti == 5 || show || fine ? 1.0 : step( sf, 0.78 ); // (now and then a window with nothing stood in it)
        vec2 fo = grocer ? bo + vec2( 256.0, 0.0 ) : show ? vec2( 512.0, 1280.0 ) : dept ? vec2( step( 0.5, fract( sf * 5.3 ) ) * 512.0, 512.0 ) : fine ? vec2( 512.0 + step( 0.5, fract( seed * 23.7 ) ) * 256.0, 1536.0 ) : bo + vec2( 0.0, 512.0 );
        if ( shown > 0.5 && tf < t && hf.x > 0.0 && hf.x < 1.0 && hf.y > y0 && hf.y < y1 ) {
          vec4 fg = textureGrad( uShopAtlas, shopUV( fo, vec2( mix( xf - jf, 1.0 - xf + jf, ff ), ( hf.y - y0 ) * ys ) ), gx, gy );
          room = fg.rgb + room * ( 1.0 - fg.a ); // (premultiplied)
          lamp *= 1.0 - fg.a;
        }
      }
      // a place to eat: a dark panel across the bottom of the glass (wainscot / café curtain) on a brass rod
      float dining = ( ti == 3 || ti == 4 || ti == 7 ) ? 1.0 : 0.0;
      float panel = dining * ( 1.0 - step( 0.17, sv ) ), rod = dining * ( 1.0 - step( 0.012, abs( sv - 0.18 ) ) ); // (~0.5 m: heads show over it)
      room = mix( room, SHOP_PANEL[ ti ] * ( 0.82 + 0.18 * step( 0.5, fract( dot( vFacadeW.xz, tang ) * 4.5 ) ) ), panel );
      room = mix( room, vec3( 0.42, 0.3, 0.12 ), rod );
      // the glass: the sky and street in it, much more at a glancing look; the room lit from inside (a little by
      // day — it's a lit room, not a picture on the glass — and fully after dark, amber where they eat)
      float glint = facadePulse( fract( su * 0.6 + sv * 0.45 ), 0.18, 0.3, 0.03 );
      float sheen = ( 0.05 + 0.55 * pow( 1.0 - facing, 4.0 ) + 0.1 * smoothstep( 0.6, 1.0, sv ) + 0.07 * glint ) * ( 1.0 - uNight * 0.8 );
      float open = ti == 5 ? 0.0 : 1.0;
      diffuseColor.rgb = mix( room * 0.55, vec3( 0.62, 0.7, 0.78 ), clamp( sheen, 0.0, 0.85 ) );
      // (a supermarket's cool white light; a show window's warm spots, a department store's bright floor)
      vec3 warm = grocer ? vec3( 0.94, 0.98, 1.04 ) : show || fine ? vec3( 1.06, 0.92, 0.76 ) : dept ? vec3( 1.0, 0.97, 0.92 ) : mix( vec3( 1.0, 0.92, 0.8 ), vec3( 1.1, 0.8, 0.46 ), dining );
      facadeGlow = ( room * warm * ( 1.0 - panel * 0.85 ) + vec3( 1.0, 0.9, 0.72 ) * lamp * 0.5 ) * mix( ( dept || fine ? 0.34 : 0.24 ) * open, 0.95 * lit, uNight ) * ( 1.0 - clamp( sheen, 0.0, 0.85 ) * 0.7 );
    }
  } else if ( vFacade.x > 0.6 && vFacade.x < 0.7 && abs( vFacadeN.y ) < 0.5 ) {
    // styles 0.62 / 0.66: the churches' and the casino's walls (churches.js, casino.js). 0.62 = plain coursed stone or
    // brick (a B.building shell): the wall's grain and faint bed joints. 0.66 = one opening painted on its own quad a
    // hair proud of such a wall (builder facadeQuad): vFacadeColor = (its left edge along u, its signed width, its
    // kind); the quad's foot and top bound it, and outside the opening it is the same wall, so it doesn't show.
    // Kinds: 0 a lancet (a pointed arch of lead lights, stone mullions and an oculus when it is wide), 1 a rose
    // (spokes, a ring and a hub), 2 a door (a pointed arch of planks with iron straps), 3 a belfry opening (louvres),
    // 4 a horseshoe arch over a lattice screen, 5 a round-headed window, 6 an open pointed arch (a cloister walk in
    // shadow), 7 a pointed shop window with a poster behind it. Each opening has a dark reveal inside its edge
    // and a moulding round it. Far off it settles to its average. After dark the stained glass glows, as do the
    // lattices and windows (the casino never closes).
    vec2 tang = normalize( vec2( -vFacadeN.z, vFacadeN.x ) + 1e-5 );
    float u = dot( vFacadeW.xz, tang ), hw = vFacadeW.y;
    vec3 wall = wallGrain( diffuseColor.rgb, u, hw );
    float cj = hw / 0.62, cjw = fwidth( cj );
    wall *= 1.0 - facadePulse( fract( cj ), -0.04, 0.04, cjw ) * ( 1.0 - smoothstep( 0.12, 0.35, cjw ) ) * 0.08;
    diffuseColor.rgb = wall;
    if ( vFacade.x > 0.64 ) {
      float W = abs( vFacadeColor.y ), Hq = vFacade.y - vFacade.z, r = W * 0.5;
      float x = ( u - vFacadeColor.x ) * sign( vFacadeColor.y ) - r; // m from the centre line
      float y = hw - vFacade.z; // m up from the foot
      float kind = floor( vFacadeColor.z + 0.5 );
      float aa = max( fwidth( x ), fwidth( y ) ) * 0.75 + 1e-4;
      float far = smoothstep( 0.07, 0.22, aa / max( min( W, Hq ), 0.3 ) );
      float d, ys = Hq - r * 1.732;
      vec2 q = vec2( x, y - Hq * 0.5 );
      if ( kind > 0.5 && kind < 1.5 ) d = min( r, Hq * 0.5 ) - length( q );
      else if ( kind > 3.5 && kind < 5.5 ) { ys = Hq - r; d = min( y > ys ? r - length( vec2( x, y - ys ) ) : r - abs( x ), y ); }
      else d = min( y > ys ? 2.0 * r - length( vec2( abs( x ) + r, y - ys ) ) : r - abs( x ), y );
      float open = smoothstep( -aa, aa, d );
      float rev = 1.0 - smoothstep( 0.05, 0.14 + aa, d );
      float mould = ( 1.0 - open ) * ( 1.0 - smoothstep( 0.03, 0.22 + aa, -d ) );
      vec3 c, avgC, glow = vec3( 0.0 );
      float tr = 0.0; // stone tracery over the opening
      if ( kind < 1.5 ) {
        // lead lights: little panes of deep colour between dark cames; dim by day, glowing after dark
        vec2 cell = vec2( x, y ) / 0.4, cid = floor( cell ), cf = fract( cell ), cw = fwidth( cell );
        float hs = facadeHash( vec3( cid, 13.0 + floor( abs( vFacadeColor.x ) ) ) );
        vec3 pane = hs < 0.38 ? vec3( 0.16, 0.26, 0.62 ) : hs < 0.62 ? vec3( 0.66, 0.14, 0.15 ) : hs < 0.8 ? vec3( 0.78, 0.56, 0.16 ) : hs < 0.9 ? vec3( 0.16, 0.48, 0.28 ) : vec3( 0.55, 0.55, 0.62 );
        float came = 1.0 - facadePulse( cf.x, 0.07, 0.93, cw.x ) * facadePulse( cf.y, 0.07, 0.93, cw.y );
        came *= 1.0 - smoothstep( 0.2, 0.5, max( cw.x, cw.y ) );
        c = mix( mix( vec3( 0.1, 0.11, 0.15 ), pane * 0.42, 0.42 ), vec3( 0.045 ), came * 0.8 ); // (by day, from outside: dark, a hint of colour)
        avgC = vec3( 0.13, 0.12, 0.19 );
        glow = mix( pane * 1.25, vec3( 0.55, 0.42, 0.32 ), far ) * ( 1.0 - came * ( 1.0 - far ) );
        if ( kind < 0.5 ) {
          float n = max( 1.0, floor( W / 1.05 + 0.5 ) ), lx = ( x + r ) / W * n;
          float dm = abs( lx - floor( lx + 0.5 ) ) * W / n;
          if ( n > 1.5 ) {
            tr = ( 1.0 - smoothstep( 0.07, 0.07 + aa, dm ) ) * step( 0.5, lx ) * step( lx, n - 0.5 ) * step( y, ys + r * 0.25 );
            float oc = length( vec2( x, y - ys - r * 0.78 ) );
            tr = max( tr, 1.0 - smoothstep( 0.06, 0.06 + aa, abs( oc - r * 0.4 ) ) );
          }
          if ( Hq > 6.0 ) tr = max( tr, ( 1.0 - smoothstep( 0.07, 0.07 + aa, abs( y - ys * 0.55 ) ) ) );
        } else {
          float R = min( r, Hq * 0.5 ), L = length( q ), a = atan( q.y, q.x ) * 1.909859; // (12 spokes: 12 / 2π)
          float sp = abs( a - floor( a + 0.5 ) ) * 0.5236 * L; // m to the nearest spoke
          tr = ( 1.0 - smoothstep( 0.07, 0.07 + aa, sp ) ) * step( R * 0.2, L );
          tr = max( tr, 1.0 - smoothstep( 0.07, 0.07 + aa, abs( L - R * 0.55 ) ) );
          tr = max( tr, 1.0 - smoothstep( R * 0.18, R * 0.18 + aa, L ) );
        }
      } else if ( kind < 2.5 ) {
        float pl = ( x + r ) / 0.21, pw = fwidth( pl );
        c = vec3( 0.3, 0.19, 0.13 ) * ( 1.0 - facadePulse( fract( pl ), -0.06, 0.06, pw ) * 0.35 );
        c *= 1.0 - ( 1.0 - smoothstep( 0.03, 0.03 + aa, abs( x ) ) ) * 0.6; // (the two leaves)
        float st = min( abs( y - Hq * 0.3 ), abs( y - Hq * 0.62 ) );
        c = mix( c, vec3( 0.07, 0.07, 0.08 ), ( 1.0 - smoothstep( 0.05, 0.05 + aa, st ) ) * 0.85 );
        avgC = vec3( 0.25, 0.16, 0.11 );
      } else if ( kind < 3.5 ) {
        float sl = y / 0.32, sw = fwidth( sl );
        c = mix( vec3( 0.06, 0.06, 0.075 ), wall * 0.42, facadePulse( fract( sl ), 0.0, 0.32, sw ) );
        avgC = vec3( 0.1, 0.1, 0.11 );
      } else if ( kind < 4.5 ) {
        // a lattice screen (diagonal bars) over warm light
        vec2 lg = vec2( x + y, x - y ) / 0.5, lf = fract( lg ), lw = fwidth( lg );
        float bar = max( 1.0 - facadePulse( lf.x, 0.14, 0.86, lw.x ), 1.0 - facadePulse( lf.y, 0.14, 0.86, lw.y ) ) * ( 1.0 - smoothstep( 0.25, 0.5, max( lw.x, lw.y ) ) );
        c = mix( vec3( 0.12, 0.09, 0.07 ), wall * 0.95, bar * 0.9 );
        avgC = mix( vec3( 0.12, 0.09, 0.07 ), wall, 0.45 );
        glow = vec3( 1.0, 0.72, 0.38 ) * 0.55 * ( 1.0 - bar * ( 1.0 - far ) );
      } else if ( kind < 5.5 ) {
        float py = y / max( Hq, 0.1 );
        c = mix( vec3( 0.2, 0.24, 0.33 ), vec3( 0.42, 0.47, 0.56 ), step( 0.55, py ) );
        tr = ( 1.0 - smoothstep( 0.05, 0.05 + aa, abs( x ) ) ) + ( 1.0 - smoothstep( 0.05, 0.05 + aa, abs( y - ys ) ) );
        avgC = vec3( 0.27, 0.31, 0.4 );
        glow = vec3( 1.0, 0.78, 0.45 ) * 0.8 * step( facadeHash( vec3( floor( vFacadeColor.x ), floor( vFacade.z ), 31.0 ) ), 0.7 );
      } else if ( kind < 6.5 ) {
        // kind 6: an open arch (a cloister walk): the shadowed walk inside, its back wall a little lighter low down
        c = mix( wall * 0.3, wall * 0.42, 1.0 - smoothstep( 0.0, Hq * 0.45, y ) );
        avgC = wall * 0.36;
      } else {
        // kind 7: a pointed shop window (the casino's street floor): dark glass catching the sky up top, a red poster
        // standing behind it, warm light inside after dark
        float py = y / max( Hq, 0.1 );
        c = mix( vec3( 0.16, 0.19, 0.26 ), vec3( 0.38, 0.43, 0.52 ), step( 0.62, py ) );
        float poster = step( abs( x ), r * 0.62 ) * step( 0.12, py ) * step( py, 0.55 );
        c = mix( c, mix( vec3( 0.62, 0.1, 0.12 ), vec3( 0.9, 0.86, 0.8 ), step( 0.44, py ) * step( py, 0.48 ) ), poster );
        avgC = vec3( 0.3, 0.2, 0.24 );
        glow = mix( vec3( 1.0, 0.8, 0.5 ) * 0.7, vec3( 1.0, 0.25, 0.2 ) * 0.8, poster );
      }
      tr = clamp( tr, 0.0, 1.0 ) * ( 1.0 - far );
      c = mix( c, wall * 0.86, tr ) * ( 1.0 - rev * 0.55 );
      c = mix( c, avgC, far );
      diffuseColor.rgb = mix( wall * ( 1.0 - mould * 0.16 ), c, open );
      if ( uNight > 0.001 ) facadeGlow = glow * open * ( 1.0 - tr ) * ( 1.0 - rev * 0.6 ) * uNight;
    }
  } else if ( vFacade.x > 0.52 && vFacade.x < 0.6 && abs( vFacadeN.y ) < 0.5 ) {
    // style 0.55: a face of a round drum (the Sullivan Center's corner, shopfronts.js), laid out per face (builder
    // facadeQuad): vFacadeColor = (the face's left edge along u, its signed width, 0). A tall narrow window a storey
    // across the middle of the face (the colonnettes on its joints are geometry), a band of ornament over its head.
    // The storeys line up with the building's own (style 1: 3.9 m from 1.2 m up); whole windows only under the
    // cornice. Far away it settles to the average; after dark some are lit.
    vec2 tang = normalize( vec2( -vFacadeN.z, vFacadeN.x ) + 1e-5 );
    float s = ( dot( vFacadeW.xz, tang ) - vFacadeColor.x ) / vFacadeColor.y;
    float gy = ( vFacadeW.y - 1.2 ) / 3.9, row = floor( gy ), fy = fract( gy );
    vec2 w = vec2( fwidth( s ), fwidth( gy ) );
    float far = smoothstep( 0.18, 0.45, max( w.x * abs( vFacadeColor.y ) / 2.0, w.y ) );
    float body = step( vFacade.z + 0.3, vFacadeW.y ) * step( 1.2 + ( row + 0.86 ) * 3.9, vFacade.y - 0.9 );
    float win = facadePulse( s, 0.15, 0.85, w.x * 0.75 ) * facadePulse( fy, 0.14, 0.86, w.y * 0.75 ) * body;
    float avg = 0.7 * 0.72 * body;
    vec3 wall = diffuseColor.rgb;
    float orn = facadePulse( s, 0.08, 0.92, w.x * 0.75 ) * facadePulse( fy, 0.89, 0.97, w.y * 0.75 ) * body;
    wall = mix( wall, wall * 0.84, orn * ( 1.0 - far ) );
    vec3 glassC = vec3( 0.21, 0.26, 0.37 );
    vec3 glass = mix( glassC, glassC * 0.78 + vec3( 0.26, 0.27, 0.3 ), step( 0.6, fy ) * ( 1.0 - far ) ); // (the upper sash catches the sky)
    diffuseColor.rgb = mix( wall, mix( glass, glassC, far ), mix( win, avg, far ) * 0.92 );
    if ( uNight > 0.001 ) {
      float lit = step( facadeHash( vec3( floor( vFacadeColor.x * 1.7 ), row, 23.0 ) ), 0.45 );
      facadeGlow = vec3( 1.0, 0.76, 0.4 ) * mix( win * lit, avg * 0.45, far ) * 0.9 * uNight;
    }
  } else if ( vFacade.x > 0.6 && vFacade.x < 0.9 && abs( vFacadeN.y ) < 0.5 ) {
    // style 0.75: precast concrete with slit windows (the MCC, mcc.js), laid out per face (builder facadeQuad):
    // vFacadeColor = (the face's left edge along u, its signed width, the niche row's height over the wall's base).
    // Storey-high panels with staggered joints; narrow slits scattered punch-card fashion across the middle of the
    // face, closer and more regular under the row of deep square niches; the rooftop yard's screened slot under the
    // parapet. Far away the slits settle to their average; after dark about half the cells are lit.
    vec2 tang = normalize( vec2( -vFacadeN.z, vFacadeN.x ) + 1e-5 );
    float s = ( dot( vFacadeW.xz, tang ) - vFacadeColor.x ) / vFacadeColor.y;
    float x = s * abs( vFacadeColor.y ), h = vFacadeW.y - vFacade.z, top = vFacade.y - vFacade.z, nh = vFacadeColor.z;
    vec3 wall = diffuseColor.rgb, dark = vec3( 0.13, 0.12, 0.14 );
    float upper = step( nh + 1.0, h );
    vec2 g = vec2( x / mix( 2.4, 1.6, upper ), h / 3.84 );
    vec2 w = fwidth( g );
    float far = smoothstep( 0.15, 0.4, max( w.x, w.y ) );
    vec2 cid = floor( g ), f = fract( g );
    // where the slits go: the middle of the face, clear of the niche row and the parapet
    float field = step( 0.1, s ) * step( s, 0.9 ) * ( 1.0 - step( nh - 0.5, h ) * step( h, nh + 3.2 ) ) * step( h, top - 7.6 );
    float dens = mix( 0.7, 0.6, upper );
    float on = step( facadeHash( vec3( cid.x, floor( cid.y * 0.5 ), 5.0 + upper ) ), dens ) * step( facadeHash( vec3( cid, 9.0 ) ), 0.82 ) * field; // (columns run two storeys or so)
    float sx = 0.22 + 0.56 * facadeHash( vec3( cid.x, floor( cid.y * 0.5 ), 3.0 ) );
    float hw = 0.07 / mix( 1.5, 1.0, upper ); // (half a slit's width in cells: ~0.22 m wide either way)
    float pair = step( facadeHash( vec3( cid.x, floor( cid.y * 0.5 ), 4.0 ) ), 0.4 ) * 0.2; // (now and then two side by side)
    float slit = ( facadePulse( f.x, sx - hw, sx + hw, w.x * 0.75 ) + facadePulse( f.x, sx + pair - hw, sx + pair + hw, w.x * 0.75 ) * step( 0.1, pair ) )
               * facadePulse( f.y, 0.13, 0.85, w.y * 0.75 ) * on;
    float avg = field * dens * 0.82 * 2.8 * hw * 0.72;
    // panel joints: a line at every storey, the vertical joints staggered row to row
    float pj = x / 4.8 + facadeHash( vec3( cid.y, 2.0, 1.0 ) );
    float joint = facadePulse( f.y, -0.02, 0.012, w.y ) + facadePulse( f.y, 0.988, 1.02, w.y ) + facadePulse( fract( pj ), -0.006, 0.006, fwidth( pj ) );
    wall = mix( wall, wall * 0.88, clamp( joint, 0.0, 1.0 ) * ( 1.0 - far ) * 0.8 );
    // the niche row: deep square recesses, in shadow but for the sill's lit lower corner
    vec2 nq = vec2( x / 3.3, ( h - nh ) / 2.3 ), nf = fract( nq ), nw = fwidth( nq );
    float niche = step( 0.1, s ) * step( s, 0.9 ) * facadePulse( nf.x, 0.22, 0.78, nw.x ) * facadePulse( nq.y, 0.0, 1.0, nw.y );
    vec3 nicheC = mix( wall * 0.34, wall * 0.62, step( 0.25, ( nf.x - 0.22 ) / 0.56 - nq.y ) );
    // the yard: a long screened slot under the parapet, dark behind light bars
    float yard = step( 0.06, s ) * step( s, 0.94 ) * facadePulse( h, top - 6.5, top - 4.4, fwidth( h ) );
    float bars = facadePulse( fract( x / 0.45 ), 0.42, 0.58, fwidth( x / 0.45 ) ) * ( 1.0 - far );
    vec3 c = mix( wall, dark, mix( slit, avg, far ) * 0.94 );
    c = mix( c, mix( nicheC, wall * 0.5, far ), niche );
    c = mix( c, mix( dark, wall * 0.72, bars * 0.55 ), yard );
    diffuseColor.rgb = c;
    if ( uNight > 0.001 ) {
      float lit = step( facadeHash( vec3( cid, 17.0 ) ), 0.58 );
      facadeGlow = ( vec3( 1.0, 0.9, 0.72 ) * mix( slit * lit, avg * 0.58, far ) * 0.95 + vec3( 0.7, 0.78, 0.9 ) * yard * 0.18 ) * uNight;
    }
  } else if ( vFacade.x > 0.5 && abs( vFacadeN.y ) < 0.5 ) {
    vec2 tang = normalize( vec2( -vFacadeN.z, vFacadeN.x ) + 1e-5 );
    float u = dot( vFacadeW.xz, tang );
    float h = vFacadeW.y - vFacade.z;
    float top = vFacade.y - vFacade.z;
    vec3 wall = wallGrain( diffuseColor.rgb, u, h );
    // cell size (m) and glazed fraction per style
    vec2 cell = vFacade.x < 1.5 ? vec2( 3.6, 3.9 ) : vFacade.x < 2.5 ? vec2( 4.0, 3.9 ) : vec2( 3.0, 3.9 );
    vec2 glaze = vFacade.x < 1.5 ? vec2( 0.46, 0.55 ) : vFacade.x < 2.5 ? vec2( 0.9, 0.5 ) : vec2( 0.88, 0.78 );
    vec2 g = vec2( u, h - 1.2 ) / cell;
    vec2 w = fwidth( g );
    float far = smoothstep( 0.18, 0.45, max( w.x, w.y ) );
    float m = facadePulse( fract( g.x ), 0.5 - glaze.x * 0.5, 0.5 + glaze.x * 0.5, w.x * 0.75 )
            * facadePulse( fract( g.y ), 0.5 - glaze.y * 0.5, 0.5 + glaze.y * 0.5, w.y * 0.75 );
    m = mix( m, glaze.x * glaze.y, far );
    float raised = step( 0.5, vFacade.w );
    float body = step( mix( 5.6, 1.2, raised ), h ) * step( h, top - 1.4 );
    // masonry: bold vertical pilasters between window pairs (the CJS2 stripe), lighter than the wall
    if ( vFacade.x < 1.5 ) {
      float pil = facadePulse( fract( g.x * 0.5 ), 0.0, 0.11, w.x * 0.4 ) + facadePulse( fract( g.x * 0.5 ), 0.89, 1.0, w.x * 0.4 );
      wall = mix( wall, wall * 1.13 + 0.02, clamp( pil, 0.0, 1.0 ) * body * ( 1.0 - far * 0.6 ) );
    }
    // modern: darker spandrel bands between floors, light mullion lines on curtain walls
    if ( vFacade.x > 1.5 ) {
      float sp = facadePulse( fract( g.y ), 0.9, 1.0, w.y * 0.6 ) + facadePulse( fract( g.y ), 0.0, 0.08, w.y * 0.6 );
      wall = mix( wall, wall * 0.86, clamp( sp, 0.0, 1.0 ) * body * ( 1.0 - far ) );
    }
    // two-tone glass: the upper part of every pane catches the sky
    float pane = fract( g.y );
    vec3 glass = mix( vFacadeColor, vFacadeColor * 0.78 + vec3( 0.26, 0.27, 0.3 ), step( 0.5 + glaze.y * 0.12, pane ) * ( 1.0 - far ) );
    diffuseColor.rgb = mix( wall, glass, clamp( m * body, 0.0, 1.0 ) * 0.92 );
    // street level: a lobby, not a shop — tall glass between stone piers on a granite plinth, one bay in five or so a
    // recessed entry in shadow, a muted trim band over it (no signs: shops get their own fronts, shopfronts.js)
    float ground = 1.0 - raised;
    float lu = u / 6.5, lw = fwidth( lu );
    float lobby = step( 0.55, h ) * step( h, 3.75 ) * ground;
    float lpan = facadePulse( fract( lu ), 0.15, 0.85, lw * 0.75 );
    float lseed = facadeHash( vec3( floor( lu ), floor( vFacade.y * 4.0 + 0.5 ), floor( vFacade.z * 4.0 + 0.5 ) + 3.0 ) );
    float entry = step( lseed, 0.18 );
    float mull = facadePulse( fract( lu ), 0.485, 0.515, lw * 0.75 ); // a central mullion (an entry's door split)
    vec3 lglass = mix( vFacadeColor * 0.5 + 0.03, vFacadeColor * 0.26, entry );
    lglass = mix( lglass, wall * 0.7, mull * ( 1.0 - far ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( wall * 0.86, lglass, lpan ), lobby * ( 1.0 - far * 0.5 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, wall * 0.76, step( h, 0.55 ) * ground ); // the plinth
    diffuseColor.rgb = mix( diffuseColor.rgb, wall * 0.9, step( 4.4, h ) * step( h, 5.0 ) * ground ); // the trim band
    // crown line just under the roof
    diffuseColor.rgb = mix( diffuseColor.rgb, wall * 1.08 + 0.02, step( top - 1.1, h ) * step( h, top - 0.35 ) );
    // after dark: a random share of the windows lit (per cell, per building, per wall), warm in masonry,
    // some cooler white in glass towers; about half the lobbies and every entry softly lit, a cool white. Far away it
    // settles to the average.
    if ( uNight > 0.001 ) {
      float seed = facadeHash( vec3( floor( g ), floor( vFacade.y * 4.0 + 0.5 ) + floor( vFacade.z * 4.0 + 0.5 ) * 7.0 ) );
      float litFrac = vFacade.x < 1.5 ? 0.42 : vFacade.x < 2.5 ? 0.5 : 0.58;
      vec3 tint = mix( vec3( 1.0, 0.76, 0.4 ), vec3( 0.82, 0.9, 1.0 ), step( 0.72, fract( seed * 7.13 ) ) * step( 2.5, vFacade.x ) );
      float lit = mix( step( seed, litFrac ) * m, litFrac * glaze.x * glaze.y, far ) * body;
      float lobbyLit = min( 1.0, step( fract( lseed * 13.7 ), 0.5 ) + entry );
      facadeGlow = ( tint * lit * 0.9 + vec3( 0.86, 0.9, 1.0 ) * lpan * lobby * lobbyLit * ( 1.0 - far * 0.5 ) * 0.2 ) * uNight;
    }
  }
`;
let facadeMat = null;
/** Toon material for building shells carrying facade attributes (the wall colour per vertex, see toonVC). */
export function toonFacade() {
  if (facadeMat) return facadeMat;
  const m = (facadeMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true }));
  m.onBeforeCompile = (shader) => {
    srgbVertexColors(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + FACADE_VERT)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vFacade = facade;
        vFacadeColor = facadeColor;
        vFacadeW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vFacadeN = normalize( mat3( modelMatrix ) * objectNormal );`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FACADE_FRAG)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FACADE_APPLY)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += facadeGlow;');
    shader.uniforms.uNight = nightLevel;
    shader.uniforms.uShopAtlas = { value: shopAtlas() };
    shader.uniforms.uNoise = { value: noiseTexture() };
  };
  m.customProgramCacheKey = () => 'cjs2-facade-v9-vc';
  return m;
}

// ---------------------------------------------------------------------------
// Ground surfaces with personality (world-space, no textures, antialiased + distance-settled):
//   asphalt — matte, low-frequency patching and a fine aggregate grain
//   paving  — sidewalk concrete: slab joints, a slightly varied slab tone
//   water   — toon river / lake: drifting lighter wave bands
export const surfaceTime = { value: 0 };
const SURFACE_COMMON = /* glsl */ `
varying vec3 vSurfW;
varying vec3 vSurfN;
uniform float uTime;
uniform sampler2D uNoise; // (noise-tex.js: R fine grain, G mid detail, B / A broad patches; tiles that never line up)
vec4 sTex( vec2 p ) { return texture2D( uNoise, p ); }
float sHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float sNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sHash( i ), sHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( sHash( i + vec2( 0.0, 1.0 ) ), sHash( i + 1.0 ), f.x ), f.y );
}
`;
const SURFACE_APPLY = {
  // winter: matte packed snow — soft drifts (broad light / shade, the hollows bluer) and a fine packed grain
  snow: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      vec2 p = vSurfW.xz;
      vec4 a = sTex( p / 59.0 ), b = sTex( p / 13.3 + 0.37 ), c = sTex( p / 6.1 + 0.71 ), d = sTex( p / 2.3 + 0.13 );
      float drift = a.b * 0.6 + b.g * 0.4;
      float grain = ( c.r - 0.5 ) * 0.5 + ( d.r - 0.5 ) * 0.3 + ( c.g - 0.5 ) * 0.2;
      diffuseColor.rgb *= 0.92 + drift * 0.11 + grain * 0.09;
      diffuseColor.rgb *= vec3( 1.0 - ( 1.0 - drift ) * 0.025, 1.0 - ( 1.0 - drift ) * 0.012, 1.0 + ( 1.0 - drift ) * 0.04 );
    }
  `,
  // asphalt: broad patching, mid-scale wear and a coarse aggregate grain (settling to its average far away)
  asphalt: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      vec2 p = vSurfW.xz;
      vec4 a = sTex( p / 47.0 ), b = sTex( p / 9.3 + 0.21 ), c = sTex( p / 5.7 + 0.4 ), d = sTex( p / 2.2 + 0.13 );
      float patchy = a.b * 0.55 + b.g * 0.45;
      float grain = ( c.r - 0.5 ) * 0.45 + ( d.r - 0.5 ) * 0.3 + ( c.g - 0.5 ) * 0.25;
      diffuseColor.rgb *= 0.91 + patchy * 0.14 + grain * 0.16;
    }
  `,
  // winter streets: plowed and salted — the pale weathered asphalt with whitish salt blooms drying on it
  wetAsphalt: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      vec2 p = vSurfW.xz;
      vec4 a = sTex( p / 53.0 ), b = sTex( p / 11.0 + 0.3 ), c = sTex( p / 5.7 + 0.6 ), d = sTex( p / 2.2 + 0.15 );
      float patchy = a.b * 0.55 + b.g * 0.45;
      float grain = ( c.r - 0.5 ) * 0.45 + ( d.r - 0.5 ) * 0.3 + ( c.g - 0.5 ) * 0.25;
      diffuseColor.rgb *= 0.9 + patchy * 0.15 + grain * 0.16;
      float salt = smoothstep( 0.58, 0.82, a.a * 0.65 + b.b * 0.35 ) * ( 0.75 + c.g * 0.5 );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.2 + vec3( 0.045, 0.045, 0.055 ), clamp( salt, 0.0, 1.0 ) * 0.5 );
    }
  `,
  paving: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      vec2 q = vSurfW.xz / 1.8;
      vec2 fw = fwidth( q );
      vec2 d = abs( fract( q ) - 0.5 );
      float joint = 1.0 - smoothstep( 0.5 - 0.035 - fw.x, 0.5 - 0.035 + fw.x, max( d.x, d.y ) );
      joint = 1.0 - joint;
      float settle = smoothstep( 0.12, 0.4, max( fw.x, fw.y ) );
      float slab = sHash( floor( q ) );
      diffuseColor.rgb *= mix( ( 0.97 + slab * 0.05 ) * ( 1.0 - joint * 0.1 ), 0.985, settle );
      vec2 p = vSurfW.xz;
      diffuseColor.rgb *= 0.95 + sTex( p / 21.0 ).b * 0.06 + ( sTex( p / 5.0 + 0.5 ).r - 0.5 ) * 0.09; // weathering, grain
    }
  `,
  lawn: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      // manicured turf: soft mowing stripes (world-aligned), settling to flat far away
      float q = vSurfW.x / 5.5;
      float fw = fwidth( q );
      float st = smoothstep( 0.5 - fw, 0.5 + fw, fract( q ) );
      st = mix( st, 0.5, smoothstep( 0.2, 0.5, fw ) );
      diffuseColor.rgb *= 0.965 + st * 0.07;
    }
  `,
  water: /* glsl */ `
    if ( vSurfN.y > 0.5 ) {
      vec2 p = vSurfW.xz;
      float t = uTime;
      // two crossing swell trains, warped by noise → drifting toon ripple bands
      float a = sin( p.x * 0.11 + p.y * 0.06 + t * 0.8 + sNoise( p / 26.0 ) * 5.0 );
      float b = sin( p.x * -0.05 + p.y * 0.13 - t * 0.6 + sNoise( p / 41.0 + 7.0 ) * 5.0 );
      float wave = max( a, b ) * 0.5 + 0.5;
      float fw = fwidth( p.x * 0.12 ) + fwidth( p.y * 0.12 );
      float band = smoothstep( 0.8 - fw, 0.86 + fw, wave ) * ( 1.0 - smoothstep( 0.4, 1.0, fw ) );
      vec3 deep = diffuseColor.rgb * ( 0.9 + sNoise( p / 70.0 ) * 0.1 );
      diffuseColor.rgb = mix( deep, diffuseColor.rgb * 1.18 + vec3( 0.07, 0.08, 0.08 ), band * 0.85 );
    }
  `,
};
const surfaceCache = new Map();
/** Surface patterns swapped for the season (winter.js: lawns and paving under snow). */
export const surfaceRemap = {};
/** Toon material for ground surfaces (asphalt / paving / lawn / water / snow), the colour per vertex (see toonVC). */
export function toonSurface(kind, { offset = 0 } = {}) {
  kind = surfaceRemap[kind] ?? kind;
  const key = `${kind}|${offset}`;
  let m = surfaceCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true });
  m.blending = THREE.NoBlending; // (the Tier 3 tag in the alpha lands as written)
  if (offset !== 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = offset;
    m.polygonOffsetUnits = offset;
  }
  m.onBeforeCompile = (shader) => {
    srgbVertexColors(shader);
    shader.uniforms.uTime = surfaceTime;
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfW;\nvarying vec3 vSurfN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vSurfW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vSurfN = normalize( mat3( modelMatrix ) * objectNormal );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SURFACE_COMMON)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + SURFACE_APPLY[kind])
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${NATURAL_MARK}`);
  };
  m.customProgramCacheKey = () => `cjs2-surface-vc2-${kind}`;
  surfaceCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------
// Sky dome: soft vertical gradient (warm hazy horizon → clear lavender-blue zenith); the fog colour
// matches the horizon so distant blocks melt into the haze.
export const SKY = { horizon: '#e4dcef', zenith: '#a9b0e6', fog: '#dcd5ec' };
export function skyDome(radius = 2900) {
  const geo = new THREE.SphereGeometry(radius, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { horizon: { value: new THREE.Color(SKY.horizon) }, zenith: { value: new THREE.Color(SKY.zenith) } },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: `uniform vec3 horizon; uniform vec3 zenith; varying vec3 vDir;
      void main() { float t = clamp( vDir.y * 2.2, 0.0, 1.0 ); gl_FragColor = vec4( mix( horizon, zenith, t * t * ( 3.0 - 2.0 * t ) ), 1.0 ); }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.name = 'sky';
  return mesh;
}

// Flashing amber beacons on the CPD barricades (two groups blink in alternation).
export const BEACON_ON = '#ffb21a';
export const BEACON_OFF = '#6b4a2a';
export const beaconMaterials = {
  A: new THREE.MeshBasicMaterial({ color: BEACON_ON }),
  B: new THREE.MeshBasicMaterial({ color: BEACON_OFF }),
};
// (the CPD barricade beacons are active props: Tier 1, a full crisp ink in Filter 3)
for (const m of Object.values(beaconMaterials)) tagTier1(m);
export function updateBeacons(t) {
  const on = Math.floor(t * 2.4) % 2 === 0;
  beaconMaterials.A.color.set(on ? BEACON_ON : BEACON_OFF);
  beaconMaterials.B.color.set(on ? BEACON_OFF : BEACON_ON);
}
