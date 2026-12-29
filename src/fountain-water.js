// fountain-water.js — Buckingham Fountain's moving water, made from the smashed hydrant's pieces (water-burst.js).
//
//   • The great central jet: the hydrant's column (torn, surging outline; aqua and foam-white cel tones), 22 m tall,
//     breaking up at the top into a froth of foam bubbles that rains drops back onto the upper bowls.
//   • Every arc (the tiers spilling outward, the ring of jets round the lower basin, the sea horses' spouts and the
//     corner statues'): a tube along its parabola, flow streaks running down it, torn by the same scrolling noise,
//     breaking into drops near its end.
//   • Where water comes down: churning white foam patches on the water, with bubbles splashing up.
//
// Lit by the scene's toon light like everything else, with a glow after dark (the real fountain is floodlit). One
// draw call each for the jet, the arcs, the foam patches, the drops and the bubbles. The particles only run while
// the fountain is actually drawn and the camera is within reach.
import * as THREE from 'three';
import { makeWaterMaterial, buildWaterGeometry, makeSprays, dropShape, puffShape } from './water-burst.js';
import { noiseTexture } from './noise-tex.js';
import { nightLevel } from './materials.js';

const GLOW = 0.55; // after-dark glow of the floodlit water
const LIFT = 0.22; // the arcs' own brightness by day (water under a tier's rim never goes stone-grey)
const NEAR = 260; // m: the camera within this for the drops and bubbles to run
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);

// --- the arcs: tubes along their parabolas ---------------------------------------------------------------------
const ARC_SEGS = 14, ARC_SIDES = 6;

const ARC_VERT_PARS = /* glsl */ `
uniform float uTime;
attribute vec4 aF; // metres along, angle round the tube, 0…1 along, seed
varying vec4 vF;`;

const ARC_VERT = /* glsl */ `#include <begin_vertex>
  // surges running down the arc
  transformed += objectNormal * ( 0.035 * sin( aF.x * 3.0 - uTime * 11.0 + aF.w * 7.0 ) * ( 0.4 + aF.z ) );
  vF = aF;`;

const ARC_FRAG_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uScroll, uGlow, uNight, uLift;
uniform vec3 uAqua;
varying vec4 vF;`;

// the hydrant column's look along a tube: noise sampled on a small circle round the tube (no seam), scrolling
// down the flow; the outline and the far end tear away the most, the end breaking up into drops
const ARC_FRAG = /* glsl */ `
  {
    vec2 cu = vec2( cos( vF.y ), sin( vF.y ) ) * 0.07;
    float fres = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
    vec4 t1 = texture2D( uNoise, vec2( 0.5 + cu.x + vF.w, cu.y + ( vF.x - uScroll ) * 0.3 ) );
    float n = t1.b * 0.6 + t1.g * 0.4;
    float brk = smoothstep( 0.62, 1.0, vF.z );
    if ( n < 0.04 + smoothstep( 0.4, 0.95, fres ) * 0.3 + brk * 0.6 ) discard;
    float streak = texture2D( uNoise, vec2( 0.21 + cu.x * 2.0 + vF.w, cu.y * 2.0 + ( vF.x - uScroll * 1.2 ) * 0.12 ) ).g;
    diffuseColor.rgb = mix( uAqua, vec3( 1.0 ), max( step( 0.42, streak ), step( 0.5, brk + 0.1 ) ) );
  }`;

function makeArcMaterial() {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const u = (mat.userData.u = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uGlow: { value: GLOW }, uNight: nightLevel, uLift: { value: LIFT },
    uAqua: { value: new THREE.Color('#b4e3f6') }, uNoise: { value: noiseTexture() },
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${ARC_VERT_PARS}`)
      .replace('#include <begin_vertex>', ARC_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${ARC_FRAG_PARS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${ARC_FRAG}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ( uLift + uGlow * uNight );');
  };
  mat.customProgramCacheKey = () => 'fountain-arc-v2';
  return mat;
}

/** Every arc as one merged tube mesh (positions relative to `o`). */
function buildArcGeometry(arcs, o) {
  const pos = [], nrm = [], af = [], idx = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), N1 = new THREE.Vector3(), N2 = new THREE.Vector3(), R = new THREE.Vector3();
  for (const [k, a] of arcs.entries()) {
    const { ax, ay, az, bx, by, bz, peak, w } = a;
    const hx = bx - ax, hz = bz - az, hl = Math.hypot(hx, hz) || 1;
    N1.set(-hz / hl, 0, hx / hl); // sideways, level
    const rad = w * 0.75, seed = (k * 0.618) % 1;
    const base = pos.length / 3;
    let s = 0, px = ax, py = ay, pz = az;
    for (let j = 0; j <= ARC_SEGS; j++) {
      const t = j / ARC_SEGS;
      P.set(ax + hx * t, ay + (by - ay) * t + peak * 4 * t * (1 - t), az + hz * t);
      T.set(hx, by - ay + peak * 4 * (1 - 2 * t), hz).normalize();
      N2.crossVectors(N1, T).normalize();
      s += Math.hypot(P.x - px, P.y - py, P.z - pz);
      px = P.x; py = P.y; pz = P.z;
      const r = rad * (0.85 + 0.35 * t); // (it spreads as it falls)
      for (let i = 0; i <= ARC_SIDES; i++) {
        const ang = (i / ARC_SIDES) * TAU;
        R.copy(N1).multiplyScalar(Math.cos(ang)).addScaledVector(N2, Math.sin(ang));
        pos.push(P.x + R.x * r - o.x, P.y + R.y * r - o.y, P.z + R.z * r - o.z);
        nrm.push(R.x, R.y, R.z);
        af.push(s, ang, t, seed);
      }
    }
    // wind the quads so their front faces look outward (lit correctly; the open end shows the inside, two-sided)
    const v = (j, i) => base + j * (ARC_SIDES + 1) + i;
    const p0 = new THREE.Vector3().fromArray(pos, v(0, 0) * 3), p1 = new THREE.Vector3().fromArray(pos, v(1, 0) * 3), p2 = new THREE.Vector3().fromArray(pos, v(0, 1) * 3);
    const face = new THREE.Vector3().crossVectors(p1.sub(p0), p2.sub(p0));
    const out = face.dot(new THREE.Vector3().fromArray(nrm, v(0, 0) * 3)) > 0;
    for (let j = 0; j < ARC_SEGS; j++) for (let i = 0; i < ARC_SIDES; i++) {
      const a00 = v(j, i), a10 = v(j + 1, i), a01 = v(j, i + 1), a11 = v(j + 1, i + 1);
      if (out) idx.push(a00, a10, a01, a01, a10, a11);
      else idx.push(a00, a01, a10, a10, a01, a11);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aF', new THREE.Float32BufferAttribute(af, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

// --- foam patches where water comes down ------------------------------------------------------------------------
const FOAM_VERT_PARS = /* glsl */ `
attribute vec4 aS; // −1…1 across the patch (xy), seed, radius m
varying vec4 vS;`;

const FOAM_FRAG_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime, uNight;
varying vec4 vS;`;

// a ragged churning white blob, thinning to flecks and a ring of paler aerated water at its edge
const FOAM_FRAG = /* glsl */ `
  {
    vec2 q = vS.xy;
    float r = length( q );
    if ( r > 1.0 ) discard;
    float ang = atan( q.y, q.x );
    vec4 fn = texture2D( uNoise, vec2( ang * 0.47746483 + vS.z, r * vS.w * 0.3 - uTime * 0.5 + vS.z ) );
    float fz = fn.g * 0.6 + fn.r * 0.4;
    float body = 1.0 - smoothstep( 0.12, 1.0, r );
    vec3 col; float a;
    if ( fz > 0.9 - 0.78 * body ) { col = vec3( 1.0 ); a = 0.92; }
    else if ( fz > 0.62 - 0.45 * body ) { col = vec3( 0.78, 0.95, 1.0 ); a = 0.5; }
    else discard;
    diffuseColor = vec4( col, a );
  }`;

function makeFoamMaterial() {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff', transparent: true, depthWrite: false });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -4;
  mat.polygonOffsetUnits = -4;
  // alpha blending for the colour; the colour target's alpha (the comic filter's surface tags) is left alone
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  const u = (mat.userData.u = { uTime: { value: 0 }, uNight: nightLevel, uNoise: { value: noiseTexture() } });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${FOAM_VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvS = aS;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOAM_FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FOAM_FRAG}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ${GLOW.toFixed(2)} * uNight;`);
  };
  mat.customProgramCacheKey = () => 'fountain-foam-v1';
  return mat;
}

function buildFoamGeometry(spots, o) {
  const pos = [], nrm = [], as = [], idx = [];
  for (const [k, sp] of spots.entries()) {
    const b = pos.length / 3, seed = (k * 0.381) % 1;
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(sp.x + u * sp.r - o.x, sp.y + 0.02 - o.y, sp.z + v * sp.r - o.z);
      nrm.push(0, 1, 0);
      as.push(u, v, seed, sp.r);
    }
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); // (facing up)
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aS', new THREE.Float32BufferAttribute(as, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build the fountain's moving water.
 * @param {object} ctx  the city build context (adds to ctx.dynamic / ctx.animated)
 * @param {{ x:number, z:number, jet:{y0:number, h:number, r0:number, r1:number}, arcs:object[], spots:object[],
 *   pools:{x:number, z:number, r:number, y:number}[], ground:number }} spec
 *   jet: the central column (outlet height, height, radii); arcs: {ax, ay, az, bx, by, bz, peak, w}; spots: foam
 *   patches {x, y, z, r}; pools: water surfaces where drops land (first match wins); ground: anywhere else.
 */
export function buildFountainWater(ctx, spec) {
  const o = new THREE.Vector3(spec.x, 0, spec.z);
  const group = new THREE.Group();
  group.name = 'fountain-water';
  group.position.copy(o);

  // the central jet
  const jetMat = makeWaterMaterial();
  const ju = jetMat.userData.u, J = spec.jet;
  ju.uY0.value = J.y0; ju.uH.value = J.y0 + J.h; ju.uROut.value = J.r0; ju.uRTop.value = J.r1;
  ju.uCapH.value = J.r1 * 0.6; ju.uWob.value = 1; ju.uGlow.value = GLOW;
  const jetGeo = buildWaterGeometry();
  jetGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, J.y0 + J.h / 2, 0), J.h / 2 + J.r1 * 2);
  const jet = new THREE.Mesh(jetGeo, jetMat);
  jet.name = 'fountain-jet';
  jet.receiveShadow = true;

  // the arcs and the foam patches
  const arcMat = makeArcMaterial();
  const arcMesh = new THREE.Mesh(buildArcGeometry(spec.arcs, o), arcMat);
  arcMesh.name = 'fountain-arcs';
  arcMesh.receiveShadow = true;
  const foamMat = makeFoamMaterial();
  const foam = new THREE.Mesh(buildFoamGeometry(spec.spots, o), foamMat);
  foam.name = 'fountain-foam-patches';
  foam.renderOrder = 1;
  group.add(jet, arcMesh, foam);

  // drops and bubbles (world space)
  const sprays = makeSprays(group, { drops: 700, puffs: 520, name: 'fountain', glow: GLOW });
  for (const s of [sprays.drops, sprays.puffs]) s.mesh.position.set(-o.x, 0, -o.z); // (their particles live in world space)
  const floor = {
    floorAt(x, z) {
      for (const p of spec.pools) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return p.y;
      return spec.ground;
    },
  };

  // the particles run only while the fountain is drawn and the camera is near
  let seenAt = -1, camNear = false, clock = 0;
  const _w = new THREE.Vector3();
  const seen = (r, s, camera) => {
    seenAt = clock;
    camera.getWorldPosition(_w);
    camNear = Math.hypot(_w.x - spec.x, _w.z - spec.z) < NEAR;
  };
  jet.onBeforeRender = seen;
  arcMesh.onBeforeRender = seen;

  const acc = { top: 0, drop: 0, land: 0 };
  const topY = J.y0 + J.h;
  const ends = spec.arcs.map((a) => {
    // the arc's velocity at its end (for the drops it throws), per unit of its own run
    const hx = a.bx - a.ax, hz = a.bz - a.az, vy = a.by - a.ay - a.peak * 4;
    const L = Math.hypot(hx, vy, hz) || 1;
    return { x: a.bx, y: a.by, z: a.bz, dx: hx / L, dy: vy / L, dz: hz / L, w: a.w };
  });
  const onLand = (p) => { // a drop coming down splashes a bubble up
    if (Math.random() > 0.4) return;
    const y = floor.floorAt(p.x, p.z);
    sprays.puffs.spawn({ x: p.x, y: y + 0.03, z: p.z, vx: 0, vy: rand(0.4, 0.9), vz: 0, size: p.size * rand(1.6, 2.6), life: rand(0.25, 0.45), burst: null });
  };

  const update = (dt) => {
    clock += dt;
    ju.uTime.value = clock;
    ju.uScroll.value += dt * 11;
    arcMat.userData.u.uTime.value = clock;
    arcMat.userData.u.uScroll.value += dt * 4.5;
    foamMat.userData.u.uTime.value = clock;
    const live = clock - seenAt < 0.5 && camNear;
    if (live) {
      // the froth where the jet breaks up, raining drops back onto the bowls
      acc.top += dt * 70;
      while (acc.top > 1) {
        acc.top -= 1;
        const a = Math.random() * TAU, rr = J.r1 * Math.sqrt(Math.random()) * 1.8;
        sprays.puffs.spawn({
          x: spec.x + Math.cos(a) * rr, y: topY + rand(-1.2, 0.8), z: spec.z + Math.sin(a) * rr,
          vx: Math.cos(a) * rand(0.6, 2.2), vy: rand(0.2, 1.8), vz: Math.sin(a) * rand(0.6, 2.2),
          size: rand(0.18, 0.5), life: rand(0.5, 0.95), burst: null,
        });
      }
      acc.drop += dt * 90;
      while (acc.drop > 1) {
        acc.drop -= 1;
        const a = Math.random() * TAU, rr = J.r1 * Math.random(), vr = rand(0.5, 3.2);
        sprays.drops.spawn({
          x: spec.x + Math.cos(a) * rr, y: topY - rand(0, 1.5), z: spec.z + Math.sin(a) * rr,
          vx: Math.cos(a) * vr, vy: rand(0, 2.5), vz: Math.sin(a) * vr, size: rand(0.04, 0.08), life: 5, burst: floor,
        });
      }
      // every arc's end: a few drops flung on, and bubbles splashing up where it comes down
      acc.land += dt * ends.length * 5;
      while (acc.land > 1) {
        acc.land -= 1;
        const e = ends[(Math.random() * ends.length) | 0], y = floor.floorAt(e.x, e.z);
        if (Math.random() < 0.5) {
          const sp = rand(2, 4);
          sprays.drops.spawn({
            x: e.x, y: Math.max(e.y, y) + 0.1, z: e.z, vx: e.dx * sp + rand(-0.6, 0.6), vy: rand(0.8, 2.2), vz: e.dz * sp + rand(-0.6, 0.6),
            size: e.w * rand(0.12, 0.22), life: 3, burst: floor,
          });
        }
        const a = Math.random() * TAU, rr = e.w * rand(0.5, 3);
        sprays.puffs.spawn({
          x: e.x + Math.cos(a) * rr, y: y + 0.03, z: e.z + Math.sin(a) * rr, vx: Math.cos(a) * 0.4, vy: rand(0.5, 1.3), vz: Math.sin(a) * 0.4,
          size: e.w * rand(0.35, 0.8), life: rand(0.3, 0.55), burst: null,
        });
      }
    }
    sprays.drops.update(dt, dropShape, onLand);
    sprays.puffs.update(dt, puffShape);
  };
  update(0);
  (ctx.dynamic ??= []).push(group);
  (ctx.animated ??= []).push({ update });
  return { group, update };
}
