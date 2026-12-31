// Real street names on the green blades (the signal posts and mast arms: street-furniture.js; the plain street-name
// posts: props.js), as Chicago letters them: white capitals in a condensed road-sign face on teal green, the
// direction letter small at the blade's left end, the suffix small at its right ("W  MADISON  ST"), the name big
// between, and a fine white border right at the blade's edge. Every name is lettered once into one shared canvas
// atlas (text only, on green; each cell in three zones: letter, name, suffix); a blade's face is one panel whose
// shader draws the border round its own rounded edge, pins the letter and suffix zones to its ends and centres the
// name between, so long and short blades keep the lettering's proportions. The panel carries a `slot` per vertex (a post's two blades) and its size in metres
// (`panel`); the instance colour's r / g is the cell each slot shows (PropSet's colours, so only instances in sight are
// drawn). Cell 0 is a blank blade.
import * as THREE from 'three';
import { freeCanvasWhenUploaded } from './free-array.js';
import { PALETTE, getGradientMap, THIN_TAG } from './materials.js';

const CELL_W = 256, CELL_H = 48, COLS = 8, ROWS = 22; // 2048 × 1056 in all
const SUFFIX = { Ave: 'Av', Avenue: 'Av', Street: 'St', Drive: 'Dr', Boulevard: 'Blvd', Place: 'Pl', Court: 'Ct', Parkway: 'Pkwy', Road: 'Rd', Expressway: 'Expy', Terrace: 'Ter' };
const EDGE = 0.011, GAP = 0.014, CORNER = 0.03; // the white border's width, the green between it and the lettering, the blade's corner radius (m)
const PRE = 28, SUF = 214; // a cell's zones: [0, PRE) the direction letter, [PRE, SUF) the name, [SUF, CELL_W) the suffix (px)
const SUFFIXES = new Set(['AV', 'ST', 'DR', 'BLVD', 'PL', 'CT', 'PKWY', 'RD', 'TER', 'WAY', 'EXPY', 'PLAZA']);

/** A street's name as its sign reads, `{ pre, body, suf }` in capitals (the direction letter and suffix apart), or null. */
export function signName(raw) {
  if (!raw) return null;
  let s = raw.trim()
    .replace(/^Upper North\s+/, 'N ')
    .replace(/\bUpper\s+/, '') // (Upper Wacker's sign says Wacker Dr)
    .replace(/\bJean Baptiste Point DuSable\b/, 'DuSable')
    .replace(/\bBus Lane$/, 'St')
    .replace(/\bCourt (East|West)$/, 'Ct');
  const words = s.split(/\s+/), last = words.length - 1;
  if (SUFFIX[words[last]]) words[last] = SUFFIX[words[last]];
  const up = words.map((w) => w.toUpperCase());
  const pre = up.length > 1 && /^[NSEW]$/.test(up[0]) ? up.shift() : '';
  const suf = up.length > 1 && SUFFIXES.has(up[up.length - 1]) ? up.pop() : '';
  return { pre, body: up.join(' '), suf };
}

let canvas = null, g = null, tex = null, mat = null, face = null;
const cells = new Map(); // sign text → its cell
function atlas() {
  if (tex) return tex;
  canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * ROWS;
  g = canvas.getContext('2d');
  if (g) { g.fillStyle = PALETTE.streetSign; g.fillRect(0, 0, canvas.width, canvas.height); }
  tex = freeCanvasWhenUploaded(new THREE.CanvasTexture(canvas)); // (every name is lettered while the city is built, before it's first drawn)
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4; // (a blade seen edge-on down the street)
  cells.set('', 0);
  return tex;
}
/** The lettering's face: a condensed road-sign one where the machine has one, else a bold sans squeezed to match. */
function letterFace() {
  if (face) return face;
  face = { family: 'Arial, Helvetica, sans-serif', squeeze: 0.8, cap: 0.72 };
  const probe = (f) => { g.font = `40px ${f}`; return g.measureText('MADISON WACKER 0123').width; };
  for (const [family, squeeze, cap] of [['"DIN Condensed"', 1, 0.7], ['"Arial Narrow"', 1, 0.72], ['"Roboto Condensed"', 1, 0.71]]) {
    if (probe(`${family}, monospace`) !== probe('monospace')) { face = { family: `${family}, Arial, sans-serif`, squeeze, cap }; break; }
  }
  return face;
}

/** The atlas cell showing a street's name (lettered on first use); 0, the blank blade, for none or a full atlas. */
export function nameCell(raw) {
  const n = signName(raw);
  if (!n) return 0;
  atlas();
  const key = `${n.pre}|${n.body}|${n.suf}`;
  if (cells.has(key)) return cells.get(key);
  const id = cells.size;
  if (id >= COLS * ROWS) return 0;
  cells.set(key, id);
  if (g) {
    const { family, squeeze, cap } = letterFace();
    const x0 = (id % COLS) * CELL_W, y0 = Math.floor(id / COLS) * CELL_H;
    const big = `bold ${34 / cap}px ${family}`, small = `bold ${21 / cap}px ${family}`; // (capitals 34 px and 21 px tall)
    // a word centred on cx, squeezed to the face's width and to fit `room`, its capitals `capH` tall centred in the cell
    const word = (text, font, capH, cx, room) => {
      g.font = font;
      const w = g.measureText(text).width, k = Math.min(squeeze, room / Math.max(1, w));
      g.save();
      g.translate(x0 + cx - (w * k) / 2, y0 + CELL_H / 2 + capH / 2);
      g.scale(k, 1);
      g.fillText(text, 0, 0);
      g.restore();
    };
    g.save();
    g.beginPath();
    g.rect(x0, y0, CELL_W, CELL_H);
    g.clip();
    g.fillStyle = PALETTE.signText;
    g.textBaseline = 'alphabetic';
    if (n.pre) word(n.pre, small, 21, PRE / 2, PRE - 8);
    word(n.body, big, 34, (PRE + SUF) / 2, SUF - PRE - 12);
    if (n.suf) word(n.suf, small, 21, (SUF + CELL_W) / 2, CELL_W - SUF - 6);
    g.restore();
  }
  tex.needsUpdate = true;
  return id;
}

/** The blades' faces: the thin-furniture toon (as the blades' edges), the white border round the panel's rounded edge
 *  and its cell's lettering fitted inside (the cell from the instance colour: r for slot 0, g for slot 1). */
export function nameSignMaterial() {
  if (mat) return mat;
  mat = new THREE.MeshToonMaterial({ map: atlas(), gradientMap: getGradientMap() });
  mat.blending = THREE.NoBlending; // (the tier tag in the alpha lands as written)
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGrid = { value: new THREE.Vector2(COLS, ROWS) };
    sh.uniforms.uEdge = { value: new THREE.Color(PALETTE.signText) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float slot;\nattribute vec2 panel;\nvarying vec2 vPos;\nvarying vec2 vPanel;\nvarying float vCell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING_COLOR
          vCell = slot < 0.5 ? instanceColor.r : instanceColor.g;
        #else
          vCell = 0.0;
        #endif
        vPanel = panel;
        vPos = uv * panel;`)
      .replace('#include <color_vertex>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n\tvColor = vec4( 1.0 ); // (the instance colour is the cells, not a tint)\n#endif');
    const A = (CELL_W / CELL_H).toFixed(4), f = (v) => v.toFixed(4);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uGrid;\nuniform vec3 uEdge;\nvarying vec2 vPos;\nvarying vec2 vPanel;\nvarying float vCell;')
      .replace('#include <map_fragment>', `
        // the blade's rounded outline: outside it nothing, its white border just inside the edge
        vec2 mid = 0.5 * vPanel, q = abs( vPos - mid ) - ( mid - ${f(CORNER)} );
        float inside = ${f(CORNER)} - length( max( q, 0.0 ) ) - min( max( q.x, q.y ), 0.0 );
        if ( inside < 0.0 ) discard;
        // the lettering: as tall as the room inside the border lets (and the cell's width no more than the blade's), the
        // letter's zone at the left end, the suffix's at the right, the name's centred between
        vec2 room = vPanel - 2.0 * ( ${f(EDGE + GAP)} );
        float th = min( room.y, room.x / ${A} ), cw = th * ${A}, x = vPos.x - ${f(EDGE + GAP)};
        float z1 = ${f(PRE / CELL_W)}, z2 = ${f(SUF / CELL_W)}, u;
        if ( x < z1 * cw ) u = x / cw;
        else if ( x > room.x - ( 1.0 - z2 ) * cw ) u = z2 + ( x - room.x + ( 1.0 - z2 ) * cw ) / cw;
        else u = clamp( z1 + ( x - 0.5 * room.x + 0.5 * ( z2 - z1 ) * cw ) / cw, z1 + 0.004, z2 - 0.004 );
        vec2 t = clamp( vec2( u, ( vPos.y - mid.y ) / th + 0.5 ), 0.0, 1.0 );
        vec2 cr = vec2( mod( vCell + 0.01, uGrid.x ) - 0.01, floor( ( vCell + 0.01 ) / uGrid.x ) );
        // (its filtering from the panel's own smooth position, not the zones' jumps: no seams where they meet)
        vec2 dScale = vec2( 1.0 / ( cw * uGrid.x ), 1.0 / ( th * uGrid.y ) );
        vec4 sampledDiffuseColor = textureGrad( map, vec2( ( cr.x + t.x ) / uGrid.x, 1.0 - ( cr.y + 1.0 - t.y ) / uGrid.y ), dFdx( vPos ) * dScale, dFdy( vPos ) * dScale );
        diffuseColor *= sampledDiffuseColor;
        float aa = max( fwidth( inside ), 1e-4 );
        diffuseColor.rgb = mix( diffuseColor.rgb, uEdge, 1.0 - smoothstep( ${f(EDGE)} - aa, ${f(EDGE)} + aa, inside ) );`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\tgl_FragColor.a = ${THIN_TAG}; // (comic.js: thin street furniture)`);
  };
  mat.customProgramCacheKey = () => 'street-name-blade-v3';
  return mat;
}

/** A blade's two faces, w × h on a blade along local x, centred (cx, y), `z` out from its middle; lettering from `slot`. */
export function namePanel(parts, M, cx, y, w, h, z, slot) {
  for (const back of [false, true]) {
    const p = new THREE.PlaneGeometry(w, h), n = p.getAttribute('position').count;
    if (back) p.rotateY(Math.PI); // (its u still runs left to right as seen from that side)
    p.translate(cx, y, back ? -z : z).applyMatrix4(M);
    p.setAttribute('slot', new THREE.Float32BufferAttribute(new Float32Array(n).fill(slot), 1));
    p.setAttribute('panel', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? h : w)), 2));
    parts.push(p);
  }
}
