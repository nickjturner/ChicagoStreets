// comic.js — the comic filters. Both draw the scene into their own target (colour + depth + stencil)
// and finish it with one full-screen pass. No game material is changed, and no extra pass is added.
//
//   profile 'ink'  (?filter=1)  the print look: thin ink on every edge, a little more colour.
//   profile 'semi' (?filter=2)  semi-cel, the default: crisp ink kept for what is near the camera (vehicles, props,
//                             objectives), lighter on the far walls, the surface detail and the soft
//                             contact shadows of the normal mode kept, plus a gentle 2-step cel on the
//                             near things for arcade contrast.
//
// `?filter=0` turns it off, `?filter=1` and `?filter=2` pick a look (2 is the default), C toggles while you drive.
// Tuning: every look value is a uniform in `comic.uniforms` (see TUNING below), and `comic.apply()`
// takes a patch of them. In DEV they are live: `__chicago.comic.apply({ uInk: 0.8 })`.
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 ); // a 2×2 plane already in clip space
}
`;

// Shared pieces: depth in metres, the display-space working colour, and the depth-curvature test.
const COMMON = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uInk;       // line strength 0…1
uniform float uLine;      // line reach, in device pixels
uniform float uSat;       // colour strength
uniform float uContrast;
uniform vec3 uInkColor;
uniform float uLeafInk;   // line weight on foliage (leaves, bushes): 0.2 takes the rim off the canopy
uniform vec3 uLeafColor;  // and the soft edge it keeps is this dark green

varying vec2 vUv;

#include <packing>

// metres in front of the camera (perspective depth is not linear: this makes far edges readable)
float viewZ( vec2 uv ) {
  float d = texture2D( tDepth, uv ).x;
  if ( d >= 1.0 ) return 4000.0;
  return -perspectiveDepthToViewZ( d, uNear, uFar );
}

// the picture as it reads to the eye, where the grade and the ink test behave
vec3 display( vec3 c ) { return pow( max( c, 0.0 ), vec3( 1.0 / 2.2 ) ); }

// depth curvature either side of this pixel along both axes, per metre of depth: a silhouette (or
// the crease where a wheel meets the road) is high, the middle of a wall is near zero
float curvature( float z, vec2 step ) {
  float curve = abs( viewZ( vUv - vec2( step.x, 0.0 ) ) + viewZ( vUv + vec2( step.x, 0.0 ) ) - 2.0 * z )
              + abs( viewZ( vUv - vec2( 0.0, step.y ) ) + viewZ( vUv + vec2( 0.0, step.y ) ) - 2.0 * z );
  return curve / max( z, 0.001 );
}

// a step in colour (a window frame, a lane line, a checker on a taxi)
float borderInk( vec3 draw, vec2 px ) {
  return length( display( texture2D( tDiffuse, vUv - vec2( px.x, 0.0 ) ).rgb ) - draw )
       + length( display( texture2D( tDiffuse, vUv + vec2( px.x, 0.0 ) ).rgb ) - draw )
       + length( display( texture2D( tDiffuse, vUv + vec2( 0.0, px.y ) ).rgb ) - draw )
       + length( display( texture2D( tDiffuse, vUv - vec2( 0.0, px.y ) ).rgb ) - draw );
}

vec3 grade( vec3 draw ) {
  float lum = dot( draw, vec3( 0.299, 0.587, 0.114 ) );
  draw = mix( vec3( lum ), draw, uSat );
  return clamp( ( draw - 0.5 ) * uContrast + 0.5, 0.0, 1.0 );
}

// 1 on a leaf, 0 elsewhere: the foliage material writes 0.25 into the colour target's alpha (materials.js
// toonFoliageVC), everything else lands 1.0. The taps reach a little past the pixel so the line just
// outside a canopy — where the depth silhouette puts it — steps off the leaves too.
float leafMask() {
  vec2 o = 1.5 / uResolution;
  float a = min( texture2D( tDiffuse, vUv ).a, min(
    min( texture2D( tDiffuse, vUv - vec2( o.x, 0.0 ) ).a, texture2D( tDiffuse, vUv + vec2( o.x, 0.0 ) ).a ),
    min( texture2D( tDiffuse, vUv - vec2( 0.0, o.y ) ).a, texture2D( tDiffuse, vUv + vec2( 0.0, o.y ) ).a ) ) );
  return 1.0 - smoothstep( 0.55, 0.9, a );
}

void finish( vec3 draw, float ink, vec3 inkColor ) {
  draw = mix( draw, inkColor, clamp( ink * uInk, 0.0, 1.0 ) );
  gl_FragColor = vec4( pow( max( draw, 0.0 ), vec3( 2.2 ) ), 1.0 );
  #include <colorspace_fragment>
}
`;

// --- comic=1: ink on every edge, no dots, no grain ------------------------------------------------
const FRAG_INK = /* glsl */ `
${COMMON}

void main() {
  vec3 draw = display( texture2D( tDiffuse, vUv ).rgb );
  vec2 px = 1.0 / uResolution;
  float z = viewZ( vUv );

  float silhouette = smoothstep( 0.035, 0.11, curvature( z, uLine * px ) );
  float close = 1.0 - smoothstep( 120.0, 260.0, z );   // far window grids would only shimmer
  float border = smoothstep( 0.3, 0.6, borderInk( draw, px ) ) * close * 0.75;

  // foliage keeps a soft dark-green edge instead of an ink rim (it would read as a flat sticker)
  float leaf = leafMask();
  finish( grade( draw ), max( silhouette, border ) * mix( 1.0, uLeafInk, leaf ), mix( uInkColor, uLeafColor, leaf ) );
}
`;

// --- comic=2: semi-cel ----------------------------------------------------------------------------
// Focal ink first: the line is full weight near the camera (the car, traffic, kerbs, props, a fire),
// and fades to a light line on the far walls so their window detail stays readable.
const FRAG_SEMI = /* glsl */ `
${COMMON}
uniform float uSilFar;    // silhouette weight at long range (1 = no attenuation)
uniform float uDetailInk; // interior colour edges, close up only
uniform float uInkNear;   // m: inside this the line is full weight
uniform float uInkFar;    // m: past this the line is at uSilFar
uniform float uAO;        // contact / crease darkening strength (soft grounding)
uniform float uSkyInk;    // line weight where the edge is against the sky (lamp posts, the L, bridges, roofs)
uniform float uCel;       // 2-step cel strength on near things
uniform float uCelLo;     // luminance of the shadow step's top
uniform float uCelHi;     // …and of the lit step's bottom (uCelLo … uCelHi is the soft edge)
uniform float uCelShadow; // tone multiplier for the shadow step
uniform float uCelLit;    // tone multiplier for the lit step
uniform float uCelNear;   // m: the cel is full strength inside this
uniform float uCelFade;   // m: and gone past this (the buildings keep their own shading)

void main() {
  vec3 draw = display( texture2D( tDiffuse, vUv ).rgb ); // albedo + the mode's toon shading, kept
  vec2 px = 1.0 / uResolution;
  float z = viewZ( vUv );
  float close = 1.0 - smoothstep( uInkNear, uInkFar, z ); // 1 near the camera → 0 far off

  // ink: a crisp dark line on silhouettes, full weight close, light on the far walls
  vec2 s = uLine * px;
  float zl = viewZ( vUv - vec2( s.x, 0.0 ) ), zr = viewZ( vUv + vec2( s.x, 0.0 ) );
  float zd = viewZ( vUv - vec2( 0.0, s.y ) ), zu = viewZ( vUv + vec2( 0.0, s.y ) );
  float silhouette = smoothstep( 0.045, 0.13, ( abs( zl + zr - 2.0 * z ) + abs( zd + zu - 2.0 * z ) ) / max( z, 0.001 ) );
  // an edge with open sky on one side (viewZ 4000) keeps a lighter line: no black rim on the skyline
  float sky = max( max( step( 3000.0, zl ), step( 3000.0, zr ) ), max( step( 3000.0, zd ), step( 3000.0, zu ) ) );
  float ink = silhouette * mix( uSilFar, 1.0, close ) * mix( 1.0, uSkyInk, sky );
  // small details keep their own thin line, close up only
  ink = max( ink, smoothstep( 0.35, 0.7, borderInk( draw, px ) ) * uDetailInk * close * close );

  // grounding: a wider, softer band of the same curvature — the shadow that sits under a wheel,
  // a kerb, a hydrant, a table leg, so nothing looks pasted on
  float wide = curvature( z, uLine * 3.5 * px );
  draw *= 1.0 - smoothstep( 0.02, 0.1, wide ) * uAO * close;

  // 2-step cel, near things only: a tone ratio per step, so the textures inside each step survive
  float lum = dot( draw, vec3( 0.299, 0.587, 0.114 ) );
  float nearCel = 1.0 - smoothstep( uCelNear, uCelFade, z );
  draw *= mix( 1.0, mix( uCelShadow, uCelLit, smoothstep( uCelLo, uCelHi, lum ) ), uCel * nearCel );

  // foliage keeps a soft dark-green edge instead of an ink rim (it would read as a flat sticker)
  float leaf = leafMask();
  finish( grade( draw ), ink * mix( 1.0, uLeafInk, leaf ), mix( uInkColor, uLeafColor, leaf ) );
}
`;

/** Look presets. `comic.apply(PROFILES[name])` (or the returned filter's own defaults) sets them. */
export const PROFILES = {
  ink: {
    uLine: 0.9, uInk: 1, uSat: 1.14, uContrast: 1.05, uInkColor: '#0e0f1c',
    uLeafInk: 0.2, uLeafColor: '#2f4a1f',
  },
  'semi-cel': {
    uLine: 0.75,         // thinner than the print look: the surface keeps the eye
    uInk: 0.72,
    uSilFar: 0.28,       // far walls: a light line, not a black one
    uSkyInk: 0.5,        // thin ironwork seen against the sky: half weight
    uDetailInk: 0.4,     // window frames, lane paint, checkers — close up
    uInkNear: 70, uInkFar: 210,
    uAO: 0.3,            // soft contact darkening
    uCel: 0.55, uCelLo: 0.3, uCelHi: 0.42, uCelShadow: 0.86, uCelLit: 1.05,
    uCelNear: 35, uCelFade: 120,
    uSat: 1.08, uContrast: 1.03,
    uInkColor: '#1a2030', // a soft blue-black: reads as a drawn line, not a black rim
    uLeafInk: 0.2, uLeafColor: '#2f4a1f',
  },
};

export class ComicFilter {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{samples?:number, profile?:'ink'|'semi'}} opts  samples: MSAA on the scene target
   */
  constructor(renderer, { samples = 4, profile = 'ink' } = {}) {
    this.renderer = renderer;
    this.enabled = false;
    this.profile = profile === 'ink' ? 'ink' : 'semi';

    // The scene target: a colour texture, a depth texture the ink reads, and the stencil buffer the
    // player's x-ray outline writes to.
    const depth = new THREE.DepthTexture(1, 1);
    depth.format = THREE.DepthStencilFormat;
    depth.type = THREE.UnsignedInt248Type;
    depth.minFilter = THREE.NearestFilter;
    depth.magFilter = THREE.NearestFilter;
    this.depth = depth;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      samples,
      stencilBuffer: true,
      depthTexture: depth,
    });

    // One uniform set for both profiles (each shader declares what it uses).
    this.uniforms = {
      tDiffuse: { value: this.target.texture },
      tDepth: { value: depth },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 1 },
      uFar: { value: 3200 },
      uLine: { value: 0.9 },
      uInk: { value: 1 },
      uInkColor: { value: new THREE.Color('#0e0f1c') },
      uLeafInk: { value: PROFILES.ink.uLeafInk },
      uLeafColor: { value: new THREE.Color(PROFILES.ink.uLeafColor) },
      uSat: { value: 1.14 },
      uContrast: { value: 1.05 },
      uSilFar: { value: PROFILES['semi-cel'].uSilFar },
      uDetailInk: { value: PROFILES['semi-cel'].uDetailInk },
      uInkNear: { value: PROFILES['semi-cel'].uInkNear },
      uInkFar: { value: PROFILES['semi-cel'].uInkFar },
      uAO: { value: PROFILES['semi-cel'].uAO },
      uSkyInk: { value: PROFILES['semi-cel'].uSkyInk },
      uCel: { value: PROFILES['semi-cel'].uCel },
      uCelLo: { value: PROFILES['semi-cel'].uCelLo },
      uCelHi: { value: PROFILES['semi-cel'].uCelHi },
      uCelShadow: { value: PROFILES['semi-cel'].uCelShadow },
      uCelLit: { value: PROFILES['semi-cel'].uCelLit },
      uCelNear: { value: PROFILES['semi-cel'].uCelNear },
      uCelFade: { value: PROFILES['semi-cel'].uCelFade },
    };
    this.apply(PROFILES[this.profile === 'semi' ? 'semi-cel' : 'ink']);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.materials = {
      ink: this.material(FRAG_INK),
      semi: this.material(FRAG_SEMI),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.materials[this.profile]);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  material(fragmentShader) {
    return new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
  }

  /** Patch look values: numbers, or a hex string for `uInkColor`. Unknown names are ignored. */
  apply(patch) {
    for (const [name, value] of Object.entries(patch)) {
      const u = this.uniforms[name];
      if (!u) continue;
      if (u.value?.set) u.value.set(value); // a colour
      else u.value = value;
    }
    return this;
  }

  /** 'ink' (?filter=1) or 'semi' (?filter=2, the default). */
  setProfile(name) {
    this.profile = name === 'semi' ? 'semi' : 'ink';
    this.quad.material = this.materials[this.profile];
    this.apply(PROFILES[this.profile === 'semi' ? 'semi-cel' : 'ink']);
    this.updateLine();
  }

  /** Call on every resize, with CSS pixels (the pixel ratio is applied here). */
  setSize(width, height) {
    const dpr = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(width * dpr)), h = Math.max(1, Math.floor(height * dpr));
    this.target.setSize(w, h);
    this.uniforms.uResolution.value.set(w, h);
    this.height = h;
    this.updateLine();
  }

  /** The line keeps its weight on a big screen: the preset's uLine is per 1080 device lines. */
  updateLine() {
    if (!this.height) return;
    const base = PROFILES[this.profile === 'semi' ? 'semi-cel' : 'ink'].uLine;
    this.uniforms.uLine.value = base * Math.max(1, this.height / 1080);
  }

  render(scene, camera) {
    if (!this.enabled) {
      this.renderer.render(scene, camera);
      return;
    }
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(prev);
    this.renderer.render(this.scene, this.camera);
  }

  setEnabled(on) {
    this.enabled = !!on;
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }
}
