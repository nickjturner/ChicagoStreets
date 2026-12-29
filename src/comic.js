// comic.js — the comic filters. Both draw the scene into their own target (colour + depth + stencil)
// and finish it with one full-screen pass, then an anti-aliasing pass (FXAA) to the canvas: the ink is drawn per
// pixel after the MSAA has resolved, so without it every line would stair-step. No game material is changed.
//
//   profile 'ink'  (?filter=1)  the print look: thin ink on every edge, a little more colour.
//   profile 'semi' (?filter=2)  semi-cel: crisp ink kept for what is near the camera (vehicles, props,
//                             objectives), lighter on the far walls, the surface detail and the soft
//                             contact shadows of the normal mode kept, plus a gentle 2-step cel on the
//                             near things for arcade contrast.
//   profile 'filter3' (?filter=3) the three-tier selective outline: Tier 1 (vehicles, people, boats, movable
//                             river bridges, active props) runs the same pass as Filter 2 — same line reach,
//                             ink weight, ink colour, detail ink, cel and contact darkening — so a vehicle
//                             reads the same in Filter 2 and Filter 3; Tier 2 (street furniture, near building
//                             edges) gets a thinner softer line that fades to nothing past a set distance;
//                             Tier 3 (roads, pavements, water, distant skyline) gets no outline at all;
//                             trees and bushes keep a light, soft charcoal edge of their own (uFoliage*)
//                             so the canopies read clearly without flattening their faceted shading.
//                             See FRAG_TIER and PROFILES.filter3.
//
// `?filter=0` turns it off, `?filter=1`, `?filter=2` and `?filter=3` pick a look (3 is the default), V toggles
// while you drive and F cycles every look (0 → 1 → 2 → 3), so they can be compared live in the engine.
// Tuning: every look value is a uniform in `comic.uniforms` (see PROFILES below), and `comic.apply()`
// takes a patch of them. In DEV they are live: `__chicago.comic.apply({ uInk: 0.8 })`.
// The ink itself: uEdge / uEdgeSoft set where an edge turns to ink and how narrow that step is (a narrow step =
// crisp ink, a wide one = a soft grey halo); uThinInk is the line weight on thin street furniture (lamp posts,
// traffic-signal arms, signposts), marked in the colour target's alpha by materials.js. The line's reach also
// follows the render resolution: comic.lineScale, comic.setMobile(), comic.setRenderScale().
import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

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
uniform float uEncode;    // 1: write the display's sRGB into a plain target, for the anti-aliasing pass to read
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
uniform float uCutout;    // 1 = keep the background transparent (off-screen pictures, e.g. the car portraits)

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

void finish( vec3 draw, float ink, vec3 inkColor, float cover ) {
  float k = clamp( ink * uInk, 0.0, 1.0 );
  draw = mix( draw, inkColor, k );
  // cover is the colour target's alpha (the material tag): with uCutout on, the picture keeps its transparent
  // background, and the ink drawn just outside a silhouette carries its own weight as alpha
  gl_FragColor = vec4( pow( max( draw, 0.0 ), vec3( 2.2 ) ), mix( 1.0, max( cover, k ), uCutout ) );
  #include <colorspace_fragment>
  if ( uEncode > 0.5 ) gl_FragColor = sRGBTransferOETF( gl_FragColor );
}
`;

// --- comic=1: ink on every edge, no dots, no grain ------------------------------------------------
const FRAG_INK = /* glsl */ `
${COMMON}

void main() {
  vec4 tex = texture2D( tDiffuse, vUv );
  vec3 draw = display( tex.rgb );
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
  finish( grade( draw ), ink * mix( 1.0, uLeafInk, leaf ), mix( uInkColor, uLeafColor, leaf ), tex.a );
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
  vec4 tex = texture2D( tDiffuse, vUv );
  vec3 draw = display( tex.rgb ); // albedo + the mode's toon shading, kept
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
  finish( grade( draw ), ink * mix( 1.0, uLeafInk, leaf ), mix( uInkColor, uLeafColor, leaf ), tex.a );
}
`;

// --- comic=3: Filter 3, the three-tier selective outline ------------------------------------------
// The alpha tag on each pixel (materials.js) picks the tier: Tier 1 runs Filter 2's own pass (the same
// uniforms: line reach, ink weight, ink colour, detail ink, contact darkening, 2-step cel), so a vehicle
// looks the same in Filter 2 and Filter 3; Tier 2 (near buildings, street furniture) gets a thinner, softer
// line that fades out with distance (uTier2FadeNear … uTier2FadeFar); Tier 3 (ground, water, distant
// skyline) gets no line at all. Tree canopies and bushes (alpha 0.25) keep their own light, soft charcoal
// edge (uFoliageInk …), much softer and thinner than Tier 1 and Tier 2, so they read clearly while their
// flat-shaded toon facets still carry the volume.
const FRAG_TIER = /* glsl */ `
${COMMON}
// Filter 2's semi-cel pass (shared values: see SEMI_TONE)
uniform float uSilFar;    // silhouette weight at long range (1 = no attenuation)
uniform float uDetailInk; // interior colour edges, close up only
uniform float uInkNear;   // m: inside this the line is full weight
uniform float uInkFar;    // m: past this the line is at uSilFar
uniform float uAO;        // contact / crease darkening strength (soft grounding)
uniform float uSkyInk;    // line weight where the edge is against the sky
uniform float uCel;       // 2-step cel strength on near things
uniform float uCelLo;     // luminance of the shadow step's top
uniform float uCelHi;     // …and of the lit step's bottom
uniform float uCelShadow; // tone multiplier for the shadow step
uniform float uCelLit;    // tone multiplier for the lit step
uniform float uCelNear;   // m: the cel is full strength inside this
uniform float uCelFade;   // m: and gone past this
// Filter 3's tiers
uniform float uTier1Ink;      // line weight on Tier 1 (Filter 2's uInk, so the ink matches)
uniform float uTier1Width;    // its width, as a multiple of uTier1Line
uniform float uTier1Line;     // device pixels: Filter 2's line reach (set from the render height)
uniform vec3 uTier1Color;     // its ink colour (Filter 2's uInkColor)
uniform float uTier2Ink;      // line weight on Tier 2 (street furniture, near building edges)
uniform float uTier2Width;    // its width: a multiple of uLine, clamped to stay under uLine
uniform float uTier2Soft;     // the width of its edge step (wider = a slightly softer line)
uniform float uTier2FadeNear; // m: Tier 2 is at full weight inside this…
uniform float uTier2FadeFar;  // …and gone past it, so the distant skyline keeps no line at all
// Foliage (tree canopies, bushes): its own light, soft charcoal edge, never the full ink
uniform float uFoliageInk;      // line weight (low opacity: much softer than Tier 1 and Tier 2)
uniform float uFoliageWidth;    // its width: a multiple of uLine, clamped to stay under Tier 2's line
uniform float uFoliageSoft;     // the width of its edge step (wider = softer than Tier 2's line)
uniform float uFoliageFadeNear; // m: foliage keeps its full soft edge inside this…
uniform float uFoliageFadeFar;  // …and past this it melts into the distance
uniform vec3 uFoliageColor;     // its colour: charcoal with a touch of green, not the black ink

// 1 on a Tier 1 pixel (alpha 0.94) and 0 elsewhere; the band leaves 1.0 (a normal surface) alone
float tier1Tag( vec2 uv ) {
  float a = texture2D( tDiffuse, uv ).a;
  return smoothstep( 0.90, 0.93, a ) * ( 1.0 - smoothstep( 0.97, 0.99, a ) );
}
// 1 on a natural surface (alpha 0.5: asphalt, paving, water, snow) and 0 elsewhere
float naturalTag( vec2 uv ) {
  float a = texture2D( tDiffuse, uv ).a;
  return smoothstep( 0.44, 0.49, a ) * ( 1.0 - smoothstep( 0.58, 0.63, a ) );
}

// The tag found in this pixel or in its four neighbours out to the line step: at a silhouette edge the
// tag sits on one side only, and the line must still read as whole there.
float tier1Mask( vec2 s ) {
  return max( max( tier1Tag( vUv ), tier1Tag( vUv - vec2( s.x, 0.0 ) ) ),
         max( max( tier1Tag( vUv + vec2( s.x, 0.0 ) ), tier1Tag( vUv - vec2( 0.0, s.y ) ) ),
              tier1Tag( vUv + vec2( 0.0, s.y ) ) ) );
}
float naturalMask( vec2 s ) {
  return max( max( naturalTag( vUv ), naturalTag( vUv - vec2( s.x, 0.0 ) ) ),
         max( max( naturalTag( vUv + vec2( s.x, 0.0 ) ), naturalTag( vUv - vec2( 0.0, s.y ) ) ),
              naturalTag( vUv + vec2( 0.0, s.y ) ) ) );
}
// 1 on a foliage pixel (alpha 0.25: toonFoliageVC, the flat-shaded canopies) and 0 elsewhere
float leafTag( vec2 uv ) {
  float a = texture2D( tDiffuse, uv ).a;
  return smoothstep( 0.12, 0.21, a ) * ( 1.0 - smoothstep( 0.32, 0.45, a ) );
}
// The foliage tag in this pixel or its four neighbours out to the edge step: the canopy rim is found whole
float leafAt( vec2 s ) {
  return max( max( leafTag( vUv ), leafTag( vUv - vec2( s.x, 0.0 ) ) ),
         max( max( leafTag( vUv + vec2( s.x, 0.0 ) ), leafTag( vUv - vec2( 0.0, s.y ) ) ),
              leafTag( vUv + vec2( 0.0, s.y ) ) ) );
}

void main() {
  vec4 tex = texture2D( tDiffuse, vUv );
  vec3 base = display( tex.rgb );
  vec2 px = 1.0 / uResolution;
  float z = viewZ( vUv );

  // the reaches: Tier 1 uses Filter 2's exact reach (uTier1Line), Tier 2 is thinner and never wider
  // than uLine; the foliage edge is thinner still, with a floor so a phone keeps it
  float w1 = max( 0.2, uTier1Line * uTier1Width );
  float w2 = clamp( uLine * uTier2Width, 0.6, max( 0.6, uLine ) );
  float w3 = min( w2, clamp( uLine * uFoliageWidth, 0.55, max( 0.55, uLine ) ) );

  float tier1 = tier1Mask( px * w1 );
  float body = tier1Tag( vUv );
  float leaf = leafAt( px * max( 1.5, w3 ) );
  float natural = naturalMask( px * w2 ); // asphalt, paving, water, snow (leaves are their own class)
  float fade2 = 1.0 - smoothstep( uTier2FadeNear, uTier2FadeFar, z );

  // --- Tier 1: the same pass Filter 2 gives a near vehicle ------------------------------------------
  vec2 s1 = w1 * px;
  float zl = viewZ( vUv - vec2( s1.x, 0.0 ) ), zr = viewZ( vUv + vec2( s1.x, 0.0 ) );
  float zd = viewZ( vUv - vec2( 0.0, s1.y ) ), zu = viewZ( vUv + vec2( 0.0, s1.y ) );
  float sil1 = edgeStep( ( abs( zl + zr - 2.0 * z ) + abs( zd + zu - 2.0 * z ) ) / max( z, 0.001 ) );
  float close = 1.0 - smoothstep( uInkNear, uInkFar, z );
  float sky = max( max( step( 3000.0, zl ), step( 3000.0, zr ) ), max( step( 3000.0, zd ), step( 3000.0, zu ) ) );
  float thinKeep = mix( 1.0, uThinInk, thinMask( s1 ) );
  float inkS = sil1 * mix( uSilFar, 1.0, close ) * mix( 1.0, uSkyInk, sky );
  inkS = max( inkS, smoothstep( 0.4, 0.62, borderInk( base, px ) ) * uDetailInk * close * close );
  inkS *= thinKeep;

  // contact darkening and the 2-step cel, on the Tier 1 surface itself (same maths as Filter 2)
  float wide = curvature( z, s1 * 3.5 );
  vec3 toned = base * ( 1.0 - smoothstep( 0.02, 0.1, wide ) * uAO * close * thinKeep );
  float lum = dot( toned, vec3( 0.299, 0.587, 0.114 ) );
  float nearCel = 1.0 - smoothstep( uCelNear, uCelFade, z );
  toned *= mix( 1.0, mix( uCelShadow, uCelLit, smoothstep( uCelLo, uCelHi, lum ) ), uCel * nearCel );
  vec3 draw = mix( base, toned, body );

  // --- Tier 2: a thinner, slightly softer line, gone past the fade; Tier 3: never inked --------------
  float sil2 = smoothstep( uEdge - uTier2Soft, uEdge + uTier2Soft, curvature( z, w2 * px ) );
  float ink1 = inkS * uTier1Ink * tier1;                                      // Tier 1: full weight near, own line at any distance
  float ink2 = sil2 * uTier2Ink * ( 1.0 - tier1 ) * fade2 * ( 1.0 - natural ) * ( 1.0 - leaf );

  // foliage: a light, soft charcoal rim on the canopy silhouettes — the toon flat shading keeps the
  // volume, only the rim is inked, and it feathers out with distance
  float fade3 = 1.0 - smoothstep( uFoliageFadeNear, uFoliageFadeFar, z );
  float sil3 = smoothstep( uEdge - uFoliageSoft, uEdge + uFoliageSoft, curvature( z, w3 * px ) );
  float ink3 = sil3 * uFoliageInk * leaf * ( 1.0 - tier1 ) * fade3;

  float ink = max( ink1, max( ink2, ink3 ) );
  float inkSum = max( ink1 + ink2 + ink3, 1e-4 );
  vec3 inkColor = ( ink1 * uTier1Color + ink2 * uInkColor + ink3 * uFoliageColor ) / inkSum;
  finish( grade( draw ), ink, inkColor, tex.a );
}
`;

// The semi-cel shading pass. Filter 3's Tier 1 (vehicles, people, boats, movable bridges, active props) runs
// this same pass with these same values — plus the same grade below — so a vehicle reads the same in Filter 2
// and Filter 3. Tune them once here for both.
const SEMI_TONE = {
  uThinInk: 0.2,       // thin street furniture keeps 20% of the line
  uSilFar: 0.28,       // far walls: a light line, not a black one
  uSkyInk: 0.5,        // thin ironwork seen against the sky: half weight
  uDetailInk: 0.4,     // window frames, lane paint, checkers — close up
  uInkNear: 70, uInkFar: 210,
  uAO: 0.3,            // soft contact darkening
  uCel: 0.55, uCelLo: 0.3, uCelHi: 0.42, uCelShadow: 0.86, uCelLit: 1.05,
  uCelNear: 35, uCelFade: 120,
};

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
    ...SEMI_TONE,
    uEdge: 0.088, uEdgeSoft: 0.008, // crisp ink: a narrow step, so no soft grey halo
    uSat: 1.08, uContrast: 1.03,
    uInkColor: '#1a2030', // a soft blue-black: reads as a drawn line, not a black rim
    uLeafInk: 0.2, uLeafColor: '#2f4a1f',
  },
  // Filter 3 (?filter=3): three tiers of outline instead of one blanket pass.
  filter3: {
    uLine: 0.95, uInk: 1,
    uEdge: 0.078, uEdgeSoft: 0.006, // a narrow step: a clean ink line, no grey halo
    uInkColor: '#101322',           // near-black ink for the Tier 2 lines, a touch cool
    uSat: 1.08, uContrast: 1.03,    // same grade as semi-cel
    ...SEMI_TONE,                   // Filter 2's cel, contact darkening and detail ink (Tier 1 only)
    // Tier 1: vehicles, pedestrians, boats, movable river bridges, active props (hydrants, barriers, beacons) and the
    // landmark details that should pop (Macy's clocks, the holiday horns). Filter 2's colour and reach (#1a2030,
    // uLine 0.75 via uTier1Line), a little heavier than its 0.72 so the silhouettes stand out on the snow.
    uTier1Ink: 0.84, uTier1Width: 1.08, uTier1Color: '#1a2030',
    // Tier 1 on phones: a thinner line, capped so a tall phone target cannot make vehicles, bridges or
    // active props look over-inked. Desktop keeps uTier1Width / the unclamped Filter 2 reach.
    uTier1WidthMobile: 0.62, uTier1LineMaxMobile: 0.55,
    // Tier 2: lamp posts, signals, signs, building corners: thinner than Tier 1, a clean narrow step, gone by 100 m
    uTier2Ink: 0.58, uTier2Width: 0.7, uTier2Soft: 0.022,
    uTier2FadeNear: 60, uTier2FadeFar: 100,
    // Foliage (trees, bushes): a light, soft charcoal edge — much softer and thinner than Tier 1 and Tier 2
    uFoliageInk: 0.34, uFoliageWidth: 0.58, uFoliageSoft: 0.045,
    uFoliageFadeNear: 60, uFoliageFadeFar: 140,
    uFoliageColor: '#232a22',
    // screen-space clamp (device pixels): a phone's short render height must not make the Tier 2 line vanish
    lineMin: 0.7, lineMax: 2.6, lineMaxMobile: 1.8,
    // (unused by this shader, kept so apply() with another preset's patch never leaves a stale value)
    uLeafInk: 0.2, uLeafColor: '#2f4a1f',
  },
};

/** The ?filter= numbers: 0 off, 1 ink, 2 semi-cel, 3 Filter 3. */
export const FILTERS = { 0: null, 1: 'ink', 2: 'semi', 3: 'filter3' };

export class ComicFilter {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{samples?:number, profile?:'ink'|'semi'|'filter3'}} opts  samples: MSAA on the scene target
   */
  constructor(renderer, { samples = 4, profile = 'ink', mobile = false, renderScale = 1 } = {}) {
    this.renderer = renderer;
    this.enabled = false;
    this.profile = profile === 'ink' ? 'ink' : profile === 'filter3' ? 'filter3' : 'semi';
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
      uEncode: { value: 0 },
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
      uCutout: { value: 0 },
      // Filter 3's three tiers (see PROFILES.filter3)
      uTier1Ink: { value: PROFILES.filter3.uTier1Ink },
      uTier1Width: { value: PROFILES.filter3.uTier1Width },
      uTier1Line: { value: PROFILES['semi-cel'].uLine },
      uTier1Color: { value: new THREE.Color(PROFILES.filter3.uTier1Color) },
      uTier2Ink: { value: PROFILES.filter3.uTier2Ink },
      uTier2Width: { value: PROFILES.filter3.uTier2Width },
      uTier2Soft: { value: PROFILES.filter3.uTier2Soft },
      uTier2FadeNear: { value: PROFILES.filter3.uTier2FadeNear },
      uTier2FadeFar: { value: PROFILES.filter3.uTier2FadeFar },
      uFoliageInk: { value: PROFILES.filter3.uFoliageInk },
      uFoliageWidth: { value: PROFILES.filter3.uFoliageWidth },
      uFoliageSoft: { value: PROFILES.filter3.uFoliageSoft },
      uFoliageFadeNear: { value: PROFILES.filter3.uFoliageFadeNear },
      uFoliageFadeFar: { value: PROFILES.filter3.uFoliageFadeFar },
      uFoliageColor: { value: new THREE.Color(PROFILES.filter3.uFoliageColor) },
    };
    this.apply(this.data());

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.materials = {
      ink: this.material(FRAG_INK),
      semi: this.material(FRAG_SEMI),
      filter3: this.material(FRAG_TIER),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.materials[this.profile]);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    // The anti-aliasing pass (FXAA) after the look: the ink is drawn per pixel from the depth the MSAA resolved, so
    // its lines would stair-step where the MSAA smooths everything else (the marquee's foot, the kerbs). The look is
    // drawn into `inked` as the canvas would get it (sRGB, 8-bit: uEncode), and FXAA carries it to the canvas.
    this.inked = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
    this.fxaa = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.inked.texture }, resolution: { value: new THREE.Vector2(1, 1) } },
      vertexShader: VERT,
      fragmentShader: FXAAShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.aaScene = new THREE.Scene();
    const aa = new THREE.Mesh(this.quad.geometry, this.fxaa);
    aa.frustumCulled = false;
    this.aaScene.add(aa);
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

  /** The tuning values of the active look. */
  data() {
    return PROFILES[this.profile === 'semi' ? 'semi-cel' : this.profile];
  }

  /** 'ink' (?filter=1), 'semi' (?filter=2) or 'filter3' (?filter=3, the default). */
  setProfile(name) {
    this.profile = this.materials[name] ? name : 'semi';
    this.quad.material = this.materials[this.profile];
    this.apply(this.data());
    this.updateLine();
    return this;
  }

  /** Pick a look by its ?filter= number: 0 off, 1 ink, 2 semi-cel, 3 Filter 3. */
  setFilter(level) {
    const n = Math.round(Number(level));
    this.setEnabled(n !== 0);
    if (FILTERS[n]) this.setProfile(FILTERS[n]);
    return this;
  }

  /** 0 → 1 → 2 → 3 → 0, so every look can be compared live: returns the new ?filter= number. */
  cycleFilter() {
    const now = this.enabled ? (this.profile === 'ink' ? 1 : this.profile === 'filter3' ? 3 : 2) : 0;
    const next = (now + 1) % 4;
    this.setFilter(next);
    return next;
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
    const p = this.data();
    const ref = this.mobile ? 640 : 1080; // device lines the weight was tuned at
    const scale = Math.min(1.5, Math.max(0.4, this.height / ref));
    // a per-look clamp on the screen-space reach: on a short phone target the scaled line can fall under a
    // pixel (it breaks up) or, on a tall one, cover a whole pole (see PROFILES.filter3.lineMin / lineMax)
    const lo = p.lineMin ?? 0.2;
    const hi = (this.mobile && p.lineMaxMobile) || p.lineMax || 3;
    this.uniforms.uLine.value = Math.min(hi, Math.max(lo, p.uLine * scale * this.lineScale));
    // Filter 3's Tier 1 follows Filter 2's line reach on desktop. On mobile it uses its own thinner
    // multiplier and a tighter max clamp (PROFILES.filter3.uTier1WidthMobile / uTier1LineMaxMobile) so
    // small viewports keep clean, fine ink lines.
    let tier1Line = PROFILES['semi-cel'].uLine * scale * this.lineScale;
    if (this.mobile) {
      const width = p.uTier1WidthMobile ?? 1;
      const max = p.uTier1LineMaxMobile ?? Infinity;
      tier1Line = Math.min(max, Math.max(0.2, tier1Line * width));
    }
    this.uniforms.uTier1Line.value = tier1Line;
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
    const db = this.renderer.getDrawingBufferSize(this.canvasSize ??= new THREE.Vector2()); // (`inked` is the canvas's size)
    if (this.inked.width !== db.x || this.inked.height !== db.y) {
      this.inked.setSize(db.x, db.y);
      this.fxaa.uniforms.resolution.value.set(1 / db.x, 1 / db.y);
    }
    this.uniforms.uEncode.value = 1; // (the look into `inked`, then FXAA to the canvas)
    this.renderer.setRenderTarget(this.inked);
    this.renderer.render(this.scene, this.camera);
    this.uniforms.uEncode.value = 0;
    this.renderer.setRenderTarget(prev);
    this.renderer.render(this.aaScene, this.camera);
  }

  /**
   * Draw a scene through the active look into an off-screen target (the Car Selection Screen portraits)
   * instead of the canvas. `target` is width × height device pixels; the filter's own target is sized to
   * match and restored afterwards, and the background stays transparent (uCutout). With the filter off it
   * is a plain render into the target. `lineScale` multiplies the look's line reach for the picture: a
   * small picture needs a heavier line to read like the full screen.
   */
  renderTo(scene, camera, target, width, height, lineScale = 1) {
    const prev = this.renderer.getRenderTarget();
    if (!this.enabled) {
      this.renderer.setRenderTarget(target);
      this.renderer.render(scene, camera);
      this.renderer.setRenderTarget(prev);
      return;
    }
    const prevW = this.cssWidth, prevH = this.cssHeight, prevLine = this.lineScale;
    const dpr = this.renderer.getPixelRatio() * this.renderScale;
    this.lineScale = lineScale;
    this.setSize(width / dpr, height / dpr); // the filter's target is exactly width × height device pixels
    this.uniforms.uCutout.value = 1;
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;
    try {
      this.renderer.setRenderTarget(this.target);
      this.renderer.render(scene, camera);
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.uniforms.uCutout.value = 0;
      this.lineScale = prevLine;
      this.renderer.setRenderTarget(prev);
      if (prevW) this.setSize(prevW, prevH);
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }
}
