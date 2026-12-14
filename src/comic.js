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
// Tuning: every look value is a uniform in `comic.uniforms` (see PROFILES below), and `comic.apply()`
// takes a patch of them. In DEV they are live: `__chicago.comic.apply({ uInk: 0.8 })`.
// The ink itself: uEdge / uEdgeSoft set where an edge turns to ink and how narrow that step is (a narrow step =
// crisp ink, a wide one = a soft grey halo); uThinInk is the line weight on thin street furniture (lamp posts,
// traffic-signal arms, signposts), marked in the colour target's alpha by materials.js. The line's reach also
// follows the render resolution: comic.lineScale, comic.setMobile(), comic.setRenderScale().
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
uniform float uLine;      // line reach, in device pixels (set from the render height: see updateLine)
uniform float uSat;       // colour strength
uniform float uContrast;
uniform vec3 uInkColor;
uniform float uLeafInk;   // line weight on foliage (leaves, bushes): 0.2 takes the rim off the canopy
uniform vec3 uLeafColor;  // and the soft edge it keeps is this dark green
uniform float uThinInk;   // line weight on thin street furniture (lamp posts, signal arms, signposts): 0.2
uniform float uEdge;      // edge cut: the depth curvature at which an edge reads as full ink
uniform float uEdgeSoft;  // …and the width of the step either side of it (small = crisp ink, large = soft halo)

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

// The colour target's alpha carries the material tags (materials.js): 1 = a normal surface, 0.25 = foliage
// (toonFoliageVC), 0.06 = thin street furniture (toonThinVC / toonThin / thinLampMaterial). Each tag is read in
// its own narrow band, so the alpha-blended things in the scene (smoke, skids, tree shadows) match neither.

// 1 on a leaf, 0 elsewhere. The taps reach a little past the pixel so the line just outside a canopy —
// where the depth silhouette puts it — steps off the leaves too.
float leafMask() {
  vec2 o = 1.5 / uResolution;
  float a = min( texture2D( tDiffuse, vUv ).a, min(
    min( texture2D( tDiffuse, vUv - vec2( o.x, 0.0 ) ).a, texture2D( tDiffuse, vUv + vec2( o.x, 0.0 ) ).a ),
    min( texture2D( tDiffuse, vUv - vec2( 0.0, o.y ) ).a, texture2D( tDiffuse, vUv + vec2( 0.0, o.y ) ).a ) ) );
  return smoothstep( 0.12, 0.21, a ) * ( 1.0 - smoothstep( 0.32, 0.45, a ) );
}

// 1 on a thin street-furniture pixel (alpha 0.06), 0 elsewhere — foliage (0.25) and ordinary surfaces (1) both
// fall outside the band, and so does anything alpha-blended over an opaque pixel (that stays above 0.5).
float thinTag( vec2 uv ) {
  float a = texture2D( tDiffuse, uv ).a;
  return smoothstep( 0.02, 0.05, a ) * ( 1.0 - smoothstep( 0.11, 0.17, a ) );
}

// 1 where thin street furniture is within s of this pixel. The taps reach out to the line step itself, so a
// pole only a pixel or two wide — where the left and right outlines meet and swallow it — is found whole.
float thinMask( vec2 s ) {
  return max( max( thinTag( vUv ), thinTag( vUv - vec2( s.x, 0.0 ) ) ),
         max( max( thinTag( vUv + vec2( s.x, 0.0 ) ), thinTag( vUv - vec2( 0.0, s.y ) ) ),
              thinTag( vUv + vec2( 0.0, s.y ) ) ) );
}

// The ink step: a narrow band round uEdge, so an edge is a clean line or nothing at all — a wide band is what
// leaves a soft grey halo round every silhouette.
float edgeStep( float curve ) {
  return smoothstep( uEdge - uEdgeSoft, uEdge + uEdgeSoft, curve );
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

  float silhouette = edgeStep( curvature( z, uLine * px ) );
  float close = 1.0 - smoothstep( 120.0, 260.0, z );   // far window grids would only shimmer
  float border = smoothstep( 0.4, 0.6, borderInk( draw, px ) ) * close * 0.75;

  // foliage keeps a soft dark-green edge instead of an ink rim (it would read as a flat sticker), and thin
  // street furniture keeps only a light one (a heavy line either side of a pole a couple of pixels wide reads
  // as a dark smudge on a phone)
  float leaf = leafMask();
  float thin = thinMask( uLine * px );
  float ink = max( silhouette, border ) * mix( 1.0, uThinInk, thin );
  finish( grade( draw ), ink * mix( 1.0, uLeafInk, leaf ), mix( uInkColor, uLeafColor, leaf ) );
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
  float silhouette = edgeStep( ( abs( zl + zr - 2.0 * z ) + abs( zd + zu - 2.0 * z ) ) / max( z, 0.001 ) );
  // an edge with open sky on one side (viewZ 4000) keeps a lighter line: no black rim on the skyline
  float sky = max( max( step( 3000.0, zl ), step( 3000.0, zr ) ), max( step( 3000.0, zd ), step( 3000.0, zu ) ) );
  float ink = silhouette * mix( uSilFar, 1.0, close ) * mix( 1.0, uSkyInk, sky );
  // small details keep their own thin line, close up only
  ink = max( ink, smoothstep( 0.4, 0.62, borderInk( draw, px ) ) * uDetailInk * close * close );

  // thin street furniture (lamp posts, signal arms, signposts): its ink, and the contact shadow that would
  // pool around it, step back to uThinInk — so a pole a couple of pixels wide stays a pole, not a smear
  float thin = thinMask( s );
  float thinKeep = mix( 1.0, uThinInk, thin );
  ink *= thinKeep;

  // grounding: a wider, softer band of the same curvature — the shadow that sits under a wheel,
  // a kerb, a hydrant, a table leg, so nothing looks pasted on
  float wide = curvature( z, uLine * 3.5 * px );
  draw *= 1.0 - smoothstep( 0.02, 0.1, wide ) * uAO * close * thinKeep;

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
    uThinInk: 0.2,       // lamp posts, signal arms, signposts: a light edge, never a dark smudge
    uEdge: 0.072, uEdgeSoft: 0.007, // crisp ink: a narrow step, so no soft grey halo
  },
  'semi-cel': {
    uLine: 0.75,         // thinner than the print look: the surface keeps the eye
    uInk: 0.72,
    uThinInk: 0.2,       // thin street furniture keeps 20% of the line
    uEdge: 0.088, uEdgeSoft: 0.008, // crisp ink: a narrow step, so no soft grey halo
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
  constructor(renderer, { samples = 4, profile = 'ink', mobile = false, renderScale = 1 } = {}) {
    this.renderer = renderer;
    this.enabled = false;
    this.profile = profile === 'ink' ? 'ink' : 'semi';
    // mobile: the line is scaled to the small render height (see updateLine). renderScale: the scene may be
    // drawn below the canvas size for speed; the ink then samples that smaller target and its line stays 1:1.
    this.mobile = !!mobile;
    this.renderScale = renderScale;
    this.lineScale = 1; // a tuning multiplier on top of the size-derived weight
    this.dpr = 1;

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
      uThinInk: { value: PROFILES['semi-cel'].uThinInk },
      uEdge: { value: PROFILES['semi-cel'].uEdge },
      uEdgeSoft: { value: PROFILES['semi-cel'].uEdgeSoft },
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

  /**
   * Call on every resize, with CSS pixels: the target itself is sized in device pixels (the renderer's pixel
   * ratio × renderScale), and the shader reads that exact size, so its one-pixel taps are one render pixel.
   */
  setSize(width, height) {
    this.cssWidth = width;
    this.cssHeight = height;
    const dpr = this.renderer.getPixelRatio() * this.renderScale;
    this.dpr = dpr;
    const w = Math.max(1, Math.floor(width * dpr)), h = Math.max(1, Math.floor(height * dpr));
    this.target.setSize(w, h);
    this.uniforms.uResolution.value.set(w, h);
    this.height = h;
    this.updateLine();
  }

  /** Draw the scene at `scale` of the canvas size (1 = full). The outline follows the smaller target. */
  setRenderScale(scale) {
    this.renderScale = Math.max(0.25, Math.min(2, scale || 1));
    if (this.cssWidth) this.setSize(this.cssWidth, this.cssHeight);
    return this;
  }

  /** A phone renders far fewer lines than a desktop: its line must be proportionally thinner to match. */
  setMobile(on) {
    this.mobile = !!on;
    this.updateLine();
    return this;
  }

  /**
   * The line's reach in device pixels. The preset's uLine is a weight per 1080 device lines on a desktop. A
   * phone's render height is a few hundred lines, so the same step would cover a much bigger part of the
   * picture and swallow thin poles and bridge trusses: scale the reach with the render height, with a floor
   * so the ink never breaks up.
   */
  updateLine() {
    if (!this.height) return;
    const base = PROFILES[this.profile === 'semi' ? 'semi-cel' : 'ink'].uLine;
    const ref = this.mobile ? 640 : 1080; // device lines the weight was tuned at
    const scale = Math.min(1.5, Math.max(0.4, this.height / ref));
    this.uniforms.uLine.value = base * scale * this.lineScale;
  }

  render(scene, camera) {
    if (!this.enabled) {
      this.renderer.render(scene, camera);
      return;
    }
    // the pixel ratio can change under us (a window dragged to another screen, a browser zoom): re-size the
    // target so the shader keeps sampling at the real render resolution
    const dpr = this.renderer.getPixelRatio() * this.renderScale;
    if (this.cssWidth && Math.abs(dpr - this.dpr) > 1e-3) this.setSize(this.cssWidth, this.cssHeight);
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
