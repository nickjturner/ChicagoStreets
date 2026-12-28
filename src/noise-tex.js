// noise-tex.js — the one noise texture the whole city shares for its natural grain (the road's aggregate, the
// snow's drifts, the walls' weathering). Made once, the first time a material compiles, and shared by every one of
// them: 256 × 256 RGBA of periodic gradient (Perlin) noise, each channel wrapping seamlessly over the tile. The
// shaders sample it in world space at scales that don't divide one another, so it never shows a repeat or a grid;
// it is mipmapped, so far away it settles to its average instead of shimmering.
//   R: fine grain (64–128 cells across the tile)   G: mid detail (16–64)   B: broad patches (4–16)   A: broad, decorrelated (6–24)
// Each channel is stretched to fill 0…1 (mean ≈ 0.5); the shaders pick the amplitude.
import * as THREE from 'three';

const N = 256;
let tex = null;

/** A hashed unit gradient for lattice point (ix, iy) of one octave. */
function gradAt(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const a = ((h >>> 0) / 4294967296) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Gradient noise over the unit tile with `period` cells across it, wrapping at the tile's edges (≈ −0.7 … 0.7). */
function perlin(u, v, period, seed) {
  const x = u * period, y = v * period, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const dot = (ix, iy, dx, dy) => { const g = gradAt(((ix % period) + period) % period, ((iy % period) + period) % period, seed); return g[0] * dx + g[1] * dy; };
  const a = dot(x0, y0, fx, fy), b = dot(x0 + 1, y0, fx - 1, fy), c = dot(x0, y0 + 1, fx, fy - 1), d = dot(x0 + 1, y0 + 1, fx - 1, fy - 1);
  const sx = fade(fx), sy = fade(fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Octaves of it from `base` cells across the tile, each twice as fine and half as strong. */
function fbm(u, v, base, octaves, seed) {
  let s = 0, amp = 1, norm = 0;
  for (let k = 0; k < octaves; k++) { s += perlin(u, v, base << k, seed + k * 31) * amp; norm += amp; amp *= 0.5; }
  return s / norm;
}

/** The shared noise texture (made on first use). */
export function noiseTexture() {
  if (tex) return tex;
  const chan = [[64, 2, 11], [16, 3, 23], [4, 3, 37], [6, 3, 53]].map(([base, oct, seed]) => {
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out[y * N + x] = fbm(x / N, y / N, base, oct, seed);
    return out;
  });
  const data = new Uint8Array(N * N * 4);
  chan.forEach((c, k) => {
    let lo = Infinity, hi = -Infinity;
    for (const v of c) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const s = 255 / (hi - lo || 1);
    for (let i = 0; i < c.length; i++) data[i * 4 + k] = Math.round((c[i] - lo) * s);
  });
  tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4; // (the road at a glancing angle keeps its grain without smearing)
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
