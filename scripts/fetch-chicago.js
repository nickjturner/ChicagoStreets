#!/usr/bin/env node
/**
 * One-time map bake: OpenStreetMap (Overpass API) → data/chicago-loop.json
 *
 *   npm run fetch-map                         # reuse cached Overpass responses if present
 *   npm run fetch-map -- --refresh            # force fresh downloads
 *   npm run fetch-map -- --bbox=S,W,N,E       # bake a different / bigger area
 *
 * Default area: Chicago Ave (north) → Ida B. Wells Dr (south), Chicago River (west) → Lake Michigan (east).
 * All heavy geometry (road buffers, sidewalk blocks, river + lake clipping, parks, railings,
 * building:part massing, cleaned colliders, road graph, bridge spans, barricade spots) happens
 * here so the app only extrudes. Output: metres, +x east, +z south, origin = fixed Loop datum (41.88575, −87.62625).
 *
 * Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ClipperLib from 'clipper-lib';
import { filletPolyline } from '../src/path.js';

const { Clipper, ClipperOffset, PolyTree, PolyType, ClipType, PolyFillType, JoinType, EndType } = ClipperLib;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = path.join(ROOT, 'data', 'chicago-loop.json');
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache');

const argv = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  })
);
// east edge reaches past the end of Navy Pier (−87.5985) so the whole pier + Centennial Wheel are in; the south
// edge sits just below Roosevelt Rd (its centreline runs z ≈ 2016 → 2060 east → west), so the freight embankment's
// inner face (16 m in from the edge) lands right behind its south side at z ≈ 2080
const [S, W, N, E] = argv.bbox ? String(argv.bbox).split(',').map(Number) : [41.86688, -87.64, 41.9048, -87.5955];

// --- projection: local tangent plane around a FIXED origin (the original Loop bake's centre), so
// growing the map never shifts existing world coordinates (spawn points, tests, tuning notes)
const [LAT0, LON0] = argv.origin ? String(argv.origin).split(',').map(Number) : [41.88575, -87.62625];
const RAD = Math.PI / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * LAT0 * RAD) + 1.175 * Math.cos(4 * LAT0 * RAD);
const M_LON = 111412.84 * Math.cos(LAT0 * RAD) - 93.5 * Math.cos(3 * LAT0 * RAD);
const proj = (lon, lat) => [(lon - LON0) * M_LON, (LAT0 - lat) * M_LAT];
const [minX, maxZ] = proj(W, S);
const [maxX, minZ] = proj(E, N);
const r1 = (v) => Math.round(v * 10) / 10;
const rp = (pts) => pts.map(([x, z]) => [r1(x), r1(z)]);
const inBounds = (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;

// --- Overpass (several small cached queries — gentler on the public servers) ---------------
const bb = `${S},${W},${N},${E}`;
// amenity=* values that are a shop front or a place to eat (src/shopfronts.js); the rest (theatres, churches, parking…) aren't
const SHOP_AMENITY = 'restaurant|cafe|bar|pub|fast_food|ice_cream|food_court|biergarten|nightclub|pharmacy';
const crop = `${S - 0.012},${W},${N + 0.012},${E + 0.02}`; // shoreline ways past the map edge
const QUERIES = {
  buildings: `[out:json][timeout:180];(way["building"](${bb});relation["building"](${bb});way["building:part"](${bb});relation["building:part"](${bb}););out body;>;out skel qt;`,
  roads: `[out:json][timeout:180];(way["highway"](${bb});node["highway"="traffic_signals"](${bb}););out body;>;out skel qt;`,
  open: `[out:json][timeout:180];(way["leisure"~"^(park|garden)$"](${bb});relation["leisure"~"^(park|garden)$"](${bb});way["landuse"~"^(grass|recreation_ground|meadow)$"](${bb});relation["landuse"~"^(grass|recreation_ground|meadow)$"](${bb});way["place"="square"](${bb});way["natural"="water"](${bb});relation["natural"="water"]["name"!="Lake Michigan"](${bb});way["waterway"="riverbank"](${bb});relation["waterway"="riverbank"](${bb}););out body;>;out skel qt;`,
  trees: `[out:json][timeout:90];node["natural"="tree"](${bb});out body;`,
  // Lake Michigan is one enormous relation: take only its shoreline ways near us, with inline geometry.
  lake: `[out:json][timeout:120];relation["natural"="water"]["name"="Lake Michigan"](${bb})->.lake;way(r.lake)(${crop});out geom;`,
  // railway tracks (Metra, Amtrak, freight) with inline geometry: the yards and lines the model draws
  rail: `[out:json][timeout:120];way["railway"="rail"](${bb});out geom tags;`,
  // curbside parking OSM maps as its own strips beside the carriageway (amenity=parking + parking=street_side …)
  parking: `[out:json][timeout:120];(way["amenity"="parking"]["parking"~"^(street_side|lane|on_kerb|half_on_kerb|layby)$"](${bb});node["amenity"="parking"]["parking"~"^(street_side|lane|on_kerb|half_on_kerb|layby)$"](${bb}););out tags geom;`,
  // shops and places to eat (points, or areas by their centre): the app dresses their street-level fronts
  pois: `[out:json][timeout:120];(node["shop"](${bb});node["disused:shop"](${bb});node["amenity"~"^(${SHOP_AMENITY})$"](${bb});way["shop"](${bb});way["amenity"~"^(${SHOP_AMENITY})$"](${bb}););out tags center;`,
};
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Returns [json, fromCache]. */
async function overpass(name, query) {
  const hash = createHash('sha1').update(query).digest('hex').slice(0, 12);
  const cacheFile = path.join(CACHE_DIR, `overpass-${name}-${hash}.json`);
  if (!argv.refresh && existsSync(cacheFile)) return [JSON.parse(await readFile(cacheFile, 'utf8')), true];
  for (const url of ENDPOINTS) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        console.log(`• ${name}: querying ${new URL(url).host} (attempt ${attempt}) …`);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'chicago-streets-prototype/0.3 (static map bake)' },
          body: 'data=' + encodeURIComponent(query),
        });
        const text = await res.text();
        if (res.ok && text.trimStart().startsWith('{')) {
          const json = JSON.parse(text);
          if (json.remark) throw Object.assign(new Error(`server remark: ${json.remark}`), { retry: true });
          await mkdir(CACHE_DIR, { recursive: true });
          await writeFile(cacheFile, text);
          return [json, false];
        }
        const msg = text.match(/<strong[^>]*>Error<\/strong>:([^<]+)/i)?.[1]?.trim() ?? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160);
        throw Object.assign(new Error(`${res.status}: ${msg}`), { retry: [429, 502, 503, 504].includes(res.status) || /timeout|too busy|rate_limited/i.test(msg) });
      } catch (e) {
        console.warn(`  ✗ ${e.message}`);
        if (!e.retry || attempt === 4) break;
        await sleep(attempt * 12000);
      }
    }
  }
  throw new Error(`Overpass query "${name}" failed on all endpoints`);
}

// --- small geometry kit --------------------------------------------------------------------
const area = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return a / 2;
};
const centroid = (ring) => {
  let x = 0, z = 0;
  for (const p of ring) { x += p[0]; z += p[1]; }
  return [x / ring.length, z / ring.length];
};
const inRing = (x, z, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
const inPoly = (x, z, p) => inRing(x, z, p.outer) && !p.holes.some((h) => inRing(x, z, h));
const bboxOf = (ring) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
};
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a], [bx, bz] = pts[b];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      // distance to the chord (or to the point itself when the chord is degenerate, e.g. closed rings)
      const d = L < 1e-6 ? Math.hypot(pts[i][0] - ax, pts[i][1] - az) : Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const simplifyRing = (ring, tol) => simplify(ring.concat([ring[0]]), tol).slice(0, -1);
const plLength = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
function plSample(pts, s) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc + L >= s || i === pts.length - 1) {
      const t = L ? Math.max(0, Math.min(1, (s - acc) / L)) : 0;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    acc += L;
  }
  return pts[pts.length - 1];
}
function plSub(pts, s0, s1) {
  const out = [plSample(pts, s0)];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc > s0 && acc < s1) out.push(pts[i]);
  }
  out.push(plSample(pts, s1));
  return out;
}
/** Liang–Barsky clip of a polyline to the bbox; returns inside pieces with cut flags. */
function clipPolyline(pts) {
  const pieces = [];
  let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    let t0 = 0, t1 = 1, ok = true;
    const dx = x1 - x0, dz = z1 - z0;
    for (const [p, q] of [[-dx, x0 - minX], [dx, maxX - x0], [-dz, z0 - minZ], [dz, maxZ - z0]]) {
      if (p === 0) { if (q < 0) ok = false; }
      else {
        const r = q / p;
        if (p < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; }
        else { if (r < t0) ok = false; else if (r < t1) t1 = r; }
      }
    }
    if (!ok) { if (cur) { pieces.push(cur); cur = null; } continue; }
    const a = [x0 + dx * t0, z0 + dz * t0], b = [x0 + dx * t1, z0 + dz * t1];
    if (!cur) cur = { pts: [a], startIdx: t0 === 0 ? i - 1 : -1, endIdx: -1 };
    cur.pts.push(b);
    cur.endIdx = t1 === 1 ? i : -1;
    if (t1 < 1) { pieces.push(cur); cur = null; }
  }
  if (cur) pieces.push(cur);
  return pieces.filter((p) => plLength(p.pts) > 1);
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.slice().reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// --- clipper wrappers (integer centimetres) ------------------------------------------------
const SC = 100;
const toPath = (ring) => ring.map(([x, z]) => ({ X: Math.round(x * SC), Y: Math.round(z * SC) }));
const fromPath = (p) => p.map((q) => [q.X / SC, q.Y / SC]);
const pathsOf = (polys) => polys.flatMap((p) => [toPath(p.outer), ...p.holes.map(toPath)]);
const oriented = (ring, ccw) => (Clipper.Orientation(toPath(ring)) === ccw ? ring : ring.slice().reverse());
const normPaths = (polys) => polys.flatMap((p) => [toPath(oriented(p.outer, true)), ...p.holes.map((h) => toPath(oriented(h, false)))]);
function treeToPolys(tree) {
  const out = [];
  const visit = (node) => {
    const poly = { outer: fromPath(node.Contour()), holes: [] };
    for (const h of node.Childs()) {
      poly.holes.push(fromPath(h.Contour()));
      for (const o of h.Childs()) visit(o);
    }
    out.push(poly);
  };
  for (const n of tree.Childs()) visit(n);
  return out;
}
function boolOp(type, subj, clipPaths, fill = PolyFillType.pftNonZero) {
  const c = new Clipper();
  c.AddPaths(subj, PolyType.ptSubject, true);
  if (clipPaths?.length) c.AddPaths(clipPaths, PolyType.ptClip, true);
  const tree = new PolyTree();
  c.Execute(type, tree, fill, fill);
  return treeToPolys(tree);
}
function offsetPolys(polys, delta) {
  const co = new ClipperOffset(2, 0.2 * SC);
  co.AddPaths(pathsOf(polys), JoinType.jtRound, EndType.etClosedPolygon);
  const tree = new PolyTree();
  co.Execute(tree, delta * SC);
  return treeToPolys(tree);
}
function bufferLines(lines, endType = EndType.etOpenRound) {
  const groups = new Map();
  for (const l of lines) {
    const k = l.half.toFixed(1);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(toPath(l.pts));
  }
  const all = [];
  for (const [k, paths] of groups) {
    const co = new ClipperOffset(2, 0.2 * SC);
    co.AddPaths(paths, JoinType.jtRound, endType);
    const sol = [];
    co.Execute(sol, Number(k) * SC);
    all.push(...sol);
  }
  return boolOp(ClipType.ctUnion, all, null);
}
const bigEnough = (min) => (p) => Math.abs(area(p.outer)) >= min;
const roundPoly = (p) => ({ outer: rp(p.outer), holes: p.holes.map(rp) });
const BBOX_POLY = { outer: [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]], holes: [] };
const BBOX_PATHS = pathsOf([BBOX_POLY]);

// --- tag helpers -----------------------------------------------------------------------------
const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const AI_CLASSES = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const PATHS = { footway: 2.4, path: 2.4, cycleway: 3, pedestrian: 5, bridleway: 2.4 };
const DEFAULT_W = { motorway: 14, trunk: 14, primary: 16, secondary: 14, tertiary: 12, unclassified: 10, residential: 10, living_street: 7, service: 6 };
// Below-grade / lower-deck roads (Lower Wacker, Lower Michigan, …) never render on the surface.
const underground = (t) =>
  (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') || (Number(t.layer) < 0 && t.tunnel !== 'building_passage') || Number(t.level) < 0 || t.location === 'underground' || t.indoor === 'yes' ||
  /^((north|south|east|west) )?lower /i.test(t.name ?? '');
const parseLen = (v) => {
  if (v == null) return null;
  const m = String(v).trim().match(/^(-?[\d.]+)\s*(m|ft|')?/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return /ft|'/i.test(m[2] ?? '') ? n * 0.3048 : n;
};
function roadWidth(t, oneway) {
  const w = parseLen(t.width);
  if (w > 3 && w < 40) return w;
  const lanes = parseInt(t.lanes, 10);
  if (lanes > 0) return Math.min(24, lanes * 3.4 + (oneway ? 1 : 2));
  if (t.highway === 'service') return t.service === 'alley' ? 5 : 6;
  return DEFAULT_W[t.highway.replace('_link', '')] ?? (t.highway.endsWith('_link') ? 7 : 9);
}
const onewayDir = (t) => {
  const o = t.oneway;
  if (o === 'yes' || o === 'true' || o === '1') return 1;
  if (o === '-1' || o === 'reverse') return -1;
  if (t.junction === 'roundabout' || t.highway === 'motorway') return 1;
  return 0;
};
const shortName = (n) =>
  n
    ? n
        .replace(/^North /, 'N ').replace(/^South /, 'S ').replace(/^East /, 'E ').replace(/^West /, 'W ')
        .replace(/ Street$/, ' St').replace(/ Avenue$/, ' Ave').replace(/ Drive$/, ' Dr').replace(/ Boulevard$/, ' Blvd')
        .replace(/ Parkway$/, ' Pkwy').replace(/ Court$/, ' Ct').replace(/ Place$/, ' Pl').replace(/ Road$/, ' Rd')
    : '';
const baseName = (n) => shortName(n).replace(/^[NSEW] /, '').replace(/ (St|Ave|Dr|Blvd|Pkwy|Ct|Pl|Rd)$/, '');
const NAMED_COLOURS = {
  white: '#f2f2f0', black: '#2b2b2e', grey: '#8a8a8a', gray: '#8a8a8a', lightgrey: '#c8c8c8', lightgray: '#c8c8c8', darkgrey: '#5a5a5a',
  darkgray: '#5a5a5a', silver: '#c0c0c0', beige: '#e0cfa9', tan: '#d2b48c', brown: '#8a5a3c', red: '#a8463a', maroon: '#7a3328',
  orange: '#c9763c', yellow: '#e0c35a', cream: '#efe4c8', ivory: '#f2ecd8', sandybrown: '#d9a66b', blue: '#5c7a9c', lightblue: '#a9c3d9',
  green: '#5f8a5a', darkslategray: '#3c4b4f', slategray: '#6d7a88', gold: '#d4b052',
};
const colourOf = (v) => {
  if (!v) return null;
  const s = String(v).trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((c) => c + c).join('');
  return NAMED_COLOURS[s.replace(/[\s_-]/g, '')] ?? null;
};
const materialOf = (v) => {
  const s = String(v ?? '').toLowerCase();
  if (/glass|mirror/.test(s)) return 'glass';
  if (/metal|steel|alumin/.test(s)) return 'metal';
  if (/brick|terracotta|clay/.test(s)) return 'brick';
  if (/stone|lime|marble|granite|sand|plaster/.test(s)) return 'stone';
  if (/concrete|cement|block/.test(s)) return 'concrete';
  return null;
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ==========================================================================================
const t0 = Date.now();
const raw = {};
for (const [name, q] of Object.entries(QUERIES)) {
  const [json, cached] = await overpass(name, q);
  raw[name] = json;
  if (!cached) await sleep(2500); // be polite between live queries
}
const nodes = new Map(), ways = new Map(), rels = new Map();
for (const name of ['buildings', 'roads', 'open', 'trees']) {
  for (const el of raw[name].elements) {
    if (el.type === 'node') {
      const prev = nodes.get(el.id);
      nodes.set(el.id, { lon: el.lon, lat: el.lat, tags: el.tags ?? prev?.tags });
    } else if (el.type === 'way') {
      const prev = ways.get(el.id);
      ways.set(el.id, { id: el.id, nodes: el.nodes, tags: el.tags ?? prev?.tags ?? {} });
    } else if (el.type === 'relation' && el.tags) rels.set(el.id, el);
  }
}
console.log(`• OSM: ${nodes.size} nodes, ${ways.size} ways, ${rels.size} relations (+ ${raw.lake.elements.length} lake shoreline ways)`);

const P = (id) => {
  const n = nodes.get(id);
  return n ? proj(n.lon, n.lat) : null;
};
const wayPts = (w) => w.nodes.map(P).filter(Boolean);
const closed = (w) => w.nodes.length >= 4 && w.nodes[0] === w.nodes[w.nodes.length - 1];

/** Join multipolygon member ways into closed rings. */
function assembleRings(wayIds) {
  const segs = wayIds.map((id) => ways.get(id)?.nodes).filter((a) => a && a.length > 1).map((a) => a.slice());
  const rings = [];
  while (segs.length) {
    let ring = segs.pop();
    let guard = 0;
    while (ring[0] !== ring[ring.length - 1] && guard++ < 50000) {
      const end = ring[ring.length - 1];
      const i = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (i < 0) break;
      let s = segs.splice(i, 1)[0];
      if (s[0] !== end) s = s.reverse();
      ring = ring.concat(s.slice(1));
    }
    if (ring[0] === ring[ring.length - 1] && ring.length >= 4) rings.push(ring.map(P).filter(Boolean));
  }
  return rings;
}
function featurePolys(test) {
  const out = [];
  for (const w of ways.values()) if (test(w.tags) && closed(w)) out.push({ outer: wayPts(w).slice(0, -1), holes: [], tags: w.tags, id: w.id });
  for (const r of rels.values()) {
    if (!test(r.tags)) continue;
    const outers = assembleRings(r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.ref));
    const inners = assembleRings(r.members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => m.ref));
    for (const o of outers) {
      const ring = o.slice(0, -1);
      out.push({ outer: ring, holes: inners.map((h) => h.slice(0, -1)).filter((h) => h.length >= 3 && inRing(h[0][0], h[0][1], ring)), tags: r.tags, id: r.id });
    }
  }
  return out.filter((p) => p.outer.length >= 3);
}

// --- water: Chicago River + Lake Michigan --------------------------------------------------
const riverFeatures = featurePolys((t) => t.natural === 'water' || t.waterway === 'riverbank').filter(
  (p) => /river|slip/i.test(`${p.tags.water ?? ''} ${p.tags.name ?? ''}`) || p.tags.waterway === 'riverbank' || Math.abs(area(p.outer)) > 15000
);
let river = boolOp(ClipType.ctIntersection, normPaths(riverFeatures), BBOX_PATHS).filter(bigEnough(200));

// Lake: chain the nearby shoreline ways, then close the chain far to the east (the lake side).
const shoreWays = raw.lake.elements.filter((e) => e.type === 'way' && e.geometry?.length > 1).map((e) => e.geometry.map((g) => [g.lon, g.lat]));
const ptKey = ([lon, lat]) => `${lon.toFixed(7)},${lat.toFixed(7)}`;
const chains = [];
{
  const segs = shoreWays.map((s) => s.slice());
  while (segs.length) {
    let chain = segs.pop();
    for (let grew = true; grew; ) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const [cs, ce, ss, se] = [ptKey(chain[0]), ptKey(chain[chain.length - 1]), ptKey(s[0]), ptKey(s[s.length - 1])];
        if (ce === ss) chain = chain.concat(s.slice(1));
        else if (ce === se) chain = chain.concat(s.slice().reverse().slice(1));
        else if (cs === se) chain = s.concat(chain.slice(1));
        else if (cs === ss) chain = s.slice().reverse().concat(chain.slice(1));
        else continue;
        segs.splice(i, 1);
        grew = true;
        break;
      }
    }
    chains.push(chain);
  }
}
const spanning = chains.filter((c) => Math.min(...c.map((p) => p[1])) < S && Math.max(...c.map((p) => p[1])) > N);
let lake = [];
if (spanning.length) {
  const chain = spanning.sort((a, b) => b.length - a.length)[0].map(([lon, lat]) => proj(lon, lat));
  const farX = Math.max(...chain.map((p) => p[0])) + 5000;
  const ring = [...chain, [farX, chain[chain.length - 1][1]], [farX, chain[0][1]]];
  lake = boolOp(ClipType.ctIntersection, [toPath(ring)], BBOX_PATHS, PolyFillType.pftEvenOdd).filter(bigEnough(500));
  // sanity: Millennium Park must be dry — if not, we closed the wrong side
  const [px, pz] = proj(-87.6226, 41.8826);
  if (lake.some((p) => inPoly(px, pz, p))) lake = boolOp(ClipType.ctDifference, BBOX_PATHS, pathsOf(lake)).filter(bigEnough(500));
}
// --- the compressed Museum Campus --------------------------------------------------------------
// The real campus (Field Museum, Shedd Aquarium, Adler Planetarium, Northerly Island) lies just south of
// the map. Here each museum keeps its real east–west position but moves up to just south of Balbo Dr, on
// land made out of the south end of Monroe Harbor: the Field Museum where Lake Shore Drive used to run (the
// Drive now swings west at Balbo to pass it), the Shedd north-east of it on its own round-ended peninsula — as
// on the real campus, the Shedd's west portico and the Field Museum's north steps open onto one forecourt —
// the Adler on its peninsula at the end of the Solidarity Dr causeway, and Northerly Island carrying on south.
const CAMPUS = maxZ > 1900 && maxX > 1800;
const SHEDD_Z = 1342; // the Shedd's east–west axis (museum-campus.js builds round it)
const ringAt = (cx, cz, r, n = 28) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r]);
const arcAt = (cx, cz, r, a0, a1, step) => { const out = []; for (let a = a0; a <= a1 + 1e-6; a += step) out.push([r1(cx + Math.cos((a * Math.PI) / 180) * r), r1(cz + Math.sin((a * Math.PI) / 180) * r)]); return out; };
const CAMPUS_LAND = (CAMPUS ? [
  // the campus: the Shedd's peninsula (its north shore carries Grant Park's lakefront on east, its round end
  // wraps the Oceanarium), then the harbour shore bowing gently south past Soldier Field to Roosevelt
  // (its north-west corner meets the end of the harbour's water-level walk: no notch of water left between them)
  { outer: [[760, 1404], [834, 1404], [834, 1212], [843, 1212], [848, 1226], [849, 1233], [860, 1244], [890, 1251], [950, 1254], [1000, 1255], [1040, 1255],
    ...arcAt(1064, SHEDD_Z, 88, -90, 30, 10), [1150, 1412], [1160, 1438], [1168, 1452],
    [1172, 1540], [1178, 1640], [1180, 1740], [1176, 1840], [1166, 1920], [1150, 1998], [760, 1998]] },
  // the causeway, flaring out into the Adler's peninsula (room for the lakefront trail round the turning loop)
  { outer: [[1150, 1452], [1440, 1452], [1478, 1449], [1510, 1440], [1538, 1425], [1562, 1408], [1588, 1398], [1600, 1500], [1545, 1528], [1150, 1528]] },
  { outer: ringAt(1628, 1484, 100) }, // the Adler's peninsula
  { outer: [[1508, 1540], [1700, 1530], [1745, 1600], [1752, 1760], [1738, 1900], [1702, 1990], [1645, 2040], [1575, 2042], [1528, 2000], [1504, 1900], [1494, 1760], [1496, 1620]], name: 'Northerly Island' },
  // the forecourt in front of the Field Museum and the Shedd, from the rerouted Drive's kerb to the old shore:
  // already land (the Drive's old line through Grant Park, bare paving till now) — campus lawn, not made land
  { outer: [[773, 1222], [836, 1222], [836, 1404], [655, 1407], [661, 1397], [670, 1384], [679, 1372], [690, 1361], [724, 1325], [735, 1313], [746, 1299], [754, 1287], [762, 1274], [768, 1262], [772, 1245], [773, 1233]], dry: true },
  // and the rest of the parkland east of the Drive, beside the campus and south of it to the freight line, so the
  // campus lawn runs on unbroken to the Drive's kerb and the embankment (no kerb lines across the turf)
  { outer: [[646, 1400], [762, 1400], [762, 2000], [646, 2000]], dry: true },
  { outer: [[646, 1996], [1149, 1996], [1150, 2010], [1150, 2030], [1147, 2043], [1141, 2056], [1133, 2068], [1122, 2080], [1118, 2100], [646, 2100]], dry: true }, // (inside the real shore)
] : []).map(({ outer, name, dry }) => ({ outer, holes: [], name: name ?? 'Museum Campus', ...(dry ? { dry } : {}) }));
const inCampusLand = (x, z) => CAMPUS_LAND.some((p) => inRing(x, z, p.outer));
const inMadeLand = (x, z) => CAMPUS_LAND.some((p) => !p.dry && inRing(x, z, p.outer)); // (the old lake level: no lidar)
if (CAMPUS) {
  // the real Adler peninsula's tip pokes into the map's south edge: lake again (it lives up by Balbo now)
  const wet = boolOp(ClipType.ctIntersection, normPaths([{ outer: [[1560, 2050], [maxX + 10, 2050], [maxX + 10, maxZ + 10], [1560, maxZ + 10]], holes: [] }]), BBOX_PATHS);
  lake = boolOp(ClipType.ctUnion, [...normPaths(lake), ...normPaths(wet)], null).filter(bigEnough(500));
  // (all of it: the forecourt piece also takes the sliver of harbour OSM leaves along the old shore, now inland)
  lake = boolOp(ClipType.ctDifference, normPaths(lake), normPaths(CAMPUS_LAND)).filter(bigEnough(500));
  river = boolOp(ClipType.ctDifference, normPaths(river), normPaths(CAMPUS_LAND)).filter(bigEnough(200));
}
river = boolOp(ClipType.ctDifference, pathsOf(river), pathsOf(lake)).filter(bigEnough(200));
const water = [...river.map((p) => ({ ...p, kind: 'river' })), ...lake.map((p) => ({ ...p, kind: 'lake' }))];
let land = boolOp(ClipType.ctDifference, BBOX_PATHS, pathsOf(water)).filter(bigEnough(50));
const inWater = (x, z) => water.some((p) => inPoly(x, z, p));
const inRiver = (x, z) => river.some((p) => inPoly(x, z, p));
console.log(`• water: ${river.length} river + ${lake.length} lake polygon(s) (${shoreWays.length} shoreline ways → ${chains.length} chains, ${spanning.length} spanning); land: ${land.length}`);

// --- hand-made grade separations north of the river -------------------------------------------
// OSM puts these stretches on the hidden lower level, which leaves the streets as dead ends at the raised
// avenues. SURFACE: lower-level ways (by name, wholly inside a box) that become real streets; the level
// solver below then raises the avenue over them (Upper Michigan / Upper Wabash) and the street passes beneath
// and comes back up. DIVES: a street that slopes down into a tunnel mouth at `mouth` (the lower level carries
// on out of sight beneath the avenue): the last DIVE_LEN m become a ramp pit and the street ends at its top.
const SURFACE = [
  { name: 'E Grand Ave', box: [115, 200, -680, -650] }, // under the Shops at North Bridge and Upper Michigan
  { name: 'E Hubbard St', box: [-50, -20, -490, -475] }, // under Upper Wabash
  { name: 'E Illinois St', box: [-50, 160, -585, -560] }, // under Upper Wabash, then on to Michigan
  { name: 'N Rush St', box: [65, 80, -640, -595] }, // under the Gwen's plaza bridge in the North Bridge building
];
const DIVES = [
  // Kinzie dives under Wabash (`under: n` would hold the avenue up as a deck over the tunnel's first n m; Wabash
  // stays at street level here, so the tunnel mouth opens under its kerb like Illinois's under Michigan)
  { name: /^E (Kinzie|North Water) St$/, mouth: [-56.4, -391.5] },
  { name: /^E Illinois St$/, mouth: [151, -575] }, // Illinois dives under Michigan
  // Post Pl dives under Wacker (user, 2026-12-17: it used to dead-end against Upper Wacker's south kerb, its end
  // poking through onto the avenue): OSM stops it 6 m short of the kerb, so `extend` carries it on to the mouth
  // first and the pit's portal opens right under Wacker's kerb
  { name: /^N Post Pl$/, mouth: [-709, -113], extend: 8 },
  // two links that run down a median and end where the lower level begins (user, 2026-12-17: their pits, dug along the
  // hidden tunnel's line, came out as short stubby slots that didn't read as the road going down): each link dives in
  // its own lane instead — Randolph Dr's median link into Lower Randolph by Stetson (boxed in by the U-turn loop round
  // its end) and Upper Wacker's median slip lane into Lower Wacker by Field Blvd
  { way: 230772157, mouth: [379, 153] },
  { way: 124538354, mouth: [699, -212] },
  // …and beside it Randolph Dr's westbound lanes, which come up out of Lower Randolph there: they climb out of their
  // own pit instead of starting from sawhorses across the lanes
  { way: 24220275, mouth: [378, 143] },
  // S Wacker south of the Eisenhower (user, 2026-12-18: "tunnel access ramps … cleaned up"): the two links up out of
  // Lower Wacker by Harrison — to S Wacker northbound and up Franklin's west side — started 8 m apart at one shared
  // stub of a pit (dug along a 12 m hidden connector, 1.3 m deep, angled off into the island's corner). Each now climbs
  // out of its own pit in its own lane.
  { way: 614566931, mouth: [-746.1, 1204.4] },
  { way: 337681339, mouth: [-742, 1198.1] },
];
const DIVE_LEN = 36;
const diveMatch = (dv, r) => (dv.way ? r.id === dv.way : dv.name.test(r.name ?? '')); // (a dive names its street, or an unnamed link by OSM way)
// HOLD: an upper-level avenue kept at full deck height along a stretch (no sag between its crossings), as
// { name (or way: OSM id), box: [x0, x1, z0, z1] }. Wabash used to be held up Kinzie → Illinois; the user wants it at
// street level from the river to Grand (2026-12-17).
// The Outer Drive Bridge (user, 2026-12-17: "raised from south of the river until it passes Navy Pier … raised over the
// point, not connected to Water St"): Lake Shore Drive rides one level viaduct from the river's south bank over the
// river, DuSable Park, the Ogden Slip, Illinois and Grand, coming down north of Grand; both river spans become fixed
// high bridges. The Navy Pier exit ramp stays up with it across the slip, then comes down to Illinois.
const LSD_NAME = 'N Jean Baptiste Point DuSable Lake Shore Dr';
const HOLD = [
  { name: LSD_NAME, box: [985, 1040, -702, -258] },
  { way: 24800188, box: [1010, 1060, -530, -365] }, // the Navy Pier exit ramp
  // The Eisenhower (user, 2026-12-18: "a single continuous engineered corridor"): one level deck from the Old Post
  // Office's west face, through its tunnel, over the river (the raised-for-good bascule, now a high bridge) and across
  // the Wacker / Franklin interchange to the top of the ramp down to Wells. It used to sag to street level at the post
  // office's east portal and climb 3.6 m again inside the tunnel, and wobble ±0.15 m over the interchange.
  { name: 'Eisenhower Expressway', box: [-1090, -730, 1095, 1150] },
];
// LIDS: the avenue stays flat (a slab `y` m up, no parapets) and the street below drops the whole clearance
// into a tunnel beneath it. DIPS: a street held down at `depth` along a stretch (its ramps at `grade`; only
// junctions stay at grade) — Grand's tunnel under the Shops at North Bridge and Michigan; Hubbard and Illinois
// under Wabash (user, 2026-12-17: Wabash flat at street level, both cross streets tunnel under it, ramps at the
// 7 % real-viaduct ceiling — each trench box spans Wabash's carriageway + sidewalks so the floor is level under
// the whole slab; the ramps stop short of the State and Rush junctions, which stay at grade).
const LIDS = [
  { upper: 'N Michigan Ave', lower: 'E Grand Ave', y: 0.08 },
  { upper: 'N Wabash Ave', lower: 'E Hubbard St', y: 0.08 },
  { upper: 'N Wabash Ave', lower: 'E Illinois St', y: 0.08 },
];
const DIPS = [
  { name: 'E Grand Ave', box: [100, 192, -675, -655], depth: 4.92, grade: 0.12 },
  { name: 'E Hubbard St', box: [-47, -23, -490, -474], depth: 4.92, grade: 0.07 },
  { name: 'E Illinois St', box: [-50, -26, -580, -564], depth: 4.92, grade: 0.07 },
];
// CROSS: where OSM carries one street over another on a bridge but the street should cross it at grade, the
// two share one junction node at `at` (the under-street's vertex there snaps onto the over-street's) and the
// over-street's bridge pieces within `reach` m become plain streets (no bridge / layer), so nothing is raised
// and traffic turns there; `signal` puts traffic lights on the new junction (OSM has none for a bridge). Orleans
// over Kinzie by the Merchandise Mart (user, 2026-12-17: flatten the Mart's surroundings — no viaduct, no deck on
// the Kinzie service drive beside the Mart).
const CROSS = [{ over: 'N Orleans St', under: 'W Kinzie St', at: [-890, -375], reach: 45, signal: true }];
const crossSignals = []; // OSM node ids of CROSS junctions that get traffic lights
// JOINS: a street OSM leaves dead-ended a few metres short of another at the same level (where the hidden
// lower level surfaces between them) is carried on to meet it at the vertex `to`; the portal at its old
// end stays open (no barricade, no ramp pit). With `onto` (a street name) and no vertex at `to`, a new junction
// vertex is spliced into that street's line nearest `to`.
const JOINS = [
  { name: 'E Illinois St', end: [465, -584], to: [454, -583] }, // Illinois from Columbus → the Cityfront turnaround
  // St Clair from Grand ends 10 m short of Upper Illinois, where Lower St Clair drops to Lower Illinois; carried on
  // to a T with Illinois instead of a sawhorse line (user, 2026-12-23: "remove the sawhorses at St Clair and Illinois")
  { name: 'N Saint Clair St', end: [298.4, -589.1], to: [298.7, -579.9], onto: 'E Illinois St' },
];
// UTURNS: an opening `len` m long through a divided road's median, with a one-way crossover from the carriageway
// passing nearest `at` (one that runs on to a dead end at the freight line) square across to the one nearest `to`.
// Blocks, lawns and garden beds are all cut from the road buffers, so the crossover (`len` m wide) takes the
// median's kerb, lawn and hedge bed out of the way.
const UTURNS = [
  // North Lake Shore Drive: the northbound lanes end at the freight wall north of Oak St and the hedge bed down
  // the median boxed cars in there — its last 15 m (50 ft) before the wall opened up to turn back south
  { name: /Lake Shore Dr$/, cls: 'motorway', at: [141.4, -2091.5], to: [123, -2088], len: 15 },
];
// LAKE SHORE DRIVE SOUTH OF THE RIVER, simplified for play (user, 2026-12-17: "we don't want to match the real
// structure, especially the 2 tier bridge — the real road is a mess"): the Drive runs flat from the Outer Drive
// Bridge to its one overpass over Randolph. DROP_WAYS are the real interchange's links that came off it there — the
// Lower LSD ↔ Lower Wacker ramps (in the game every one of them ended at a barricaded pit, and the southbound deck
// had to climb 5 m off the bridge to fly over them), the lakeside link down to Lower LSD from Randolph Dr, and Upper
// Wacker's slip lane from the Drive along the Riverwalk. LINKS (below) lays Wacker on east at grade to meet it.
const DROP_WAYS = new Set([
  24952978, 24955148, 79715561, 79715562, 23888716, 48785391, // Lower LSD ↔ Lower Wacker ramps by the bridge's south end
  230777335, 124538356, // Wacker → southbound LSD, down the median to Randolph
  24955112, 1178481543, // the Drive → Upper Wacker slip lane along the Riverwalk
  59583576, 48784576, 187346254, // Randolph Dr → Lower LSD along the lakeside
  // north of the river, the Lower LSD link up the median from the Ogden Slip to Grand (it started at a dead end in the
  // median and merged into the northbound lanes at a junction pinned at street level: a 3.9 m drop in 21 m off the deck)
  992412468, 59583578,
  // Water St ends at its turning circle by the 400 Lake Shore towers (user, 2026-12-17): the short streets that ran on
  // east from the circle toward the Drive go (the Drive passes overhead on its viaduct, no way up to it)
  1361811956, 1361811957, 1361811959, 1491867954,
  // the Eisenhower's median crossover between the river and the Old Post Office (user, 2026-12-18): the median barrier
  // runs unbroken from the bridge abutment into the tunnel's centre wall
  1569275812,
  // S Wacker north of the Eisenhower (user, 2026-12-18): a 52 m surfaced piece of a Lower Wacker link lying inside the
  // lanes of the riverside carriageway, down to the hidden level at both ends — its portal sawhorses stood in the lanes
  194705199,
  // …and the Lower Wacker ramp beside it (user, 2026-12-18, picked "one-lane ramp"): it was a 2-lane pit fed by two 1-lane
  // links, one from the Wacker split and this one, a 220 m trunk link up beside Wacker from Harrison that only led into
  // the pit — so the slot lined up with neither. Without it the pit takes its one feeder's lane, in line with it.
  24953260,
  // Roosevelt Rd at the Drive (user, 2026-12-22: "clean these roads up to make the area look more natural"): the link
  // that U-turned from the eastbound lanes back into the westbound ones across the median, just short of the junction
  902555113,
  // …the 21 m stub of the old ramp down to the Drive's southbound lanes, dead-ending in Roosevelt's south sidewalk, and the
  // last 5 m of the real Drive's link up to Roosevelt from the south (the south-edge cut kept it: its round end bit a
  // half-moon out of Roosevelt's south sidewalk)
  56731056, 626135475,
]);
// OPEN_WAYS: streets OSM has shut to traffic for a while (access=no) that the game keeps open as normal streets.
// E Lake St from State to Wabash, closed under the 'L' for the State/Lake station rebuild (user, 2026-12-21): without
// it the block was solid sidewalk between the buildings and Lake St ended at Wabash.
const OPEN_WAYS = new Set([48785421]);
// TRIM_WAYS: a way cut short at its vertex nearest `at`, as { id, at: [x, z] }, keeping the part from its first
// point. (The 400 Lake Shore driveway that ran on under the Drive into DuSable Park used to be trimmed here; since
// 2026-12-17 Water St ends at its turning circle and the whole driveway is in DROP_WAYS.)
const TRIM_WAYS = [];
// SOLID_PARAPETS: where a deck's parapet is a solid concrete barrier (taller, no open steel railing) — boxes
// [x0, x1, z0, z1]. The Drive's viaduct over DuSable Park (user, 2026-12-17), river bridge to the Ogden Slip.
const SOLID_PARAPETS = [[985, 1065, -500, -330]];
// ENCLOSED_DECKS: decks walled solid down to the ground along both sides (with colliders), open only where a street
// at grade passes underneath — nobody drives into the dead space under them (user, 2026-12-17). Boxes [x0, x1, z0, z1]:
// the Outer Drive viaduct north of the river (its Grand Ave / Illinois St underpasses stay open) and the Drive's
// overpass at the top of Randolph (Randolph Dr and the links beneath it stay open).
// The Eisenhower from the river's west bank into and through the Old Post Office (user, 2026-12-18): retaining walls
// down to the ground the whole way, so the abutment, the walls and the portal read as one corridor.
const ENCLOSED_DECKS = [[930, 1115, -945, -175], [820, 1070, -110, 330], [-1090, -897, 1100, 1150]];
// DIVIDERS: a continuous concrete wall down the median between a local road and the carriageways beside it, so nobody
// cuts across: the local N Lake Shore Dr and the Drive from Erie St to the north corner (user, 2026-12-17). `corridor`
// names the roads on the far side (the Drive and the links between them); the wall stands midway between the kerbs
// and opens only where it would stand on another street (Chicago Ave crossing both; the links joining at Erie and
// Chestnut).
const DIVIDERS = [{ local: 'N Lake Shore Dr', corridor: /(Jean Baptiste Point DuSable Lake Shore Dr|_link)$/, x0: 500, z0: -1690, z1: -948 }];
// UNIFORM: carriageways held at one width / lane count along a stretch (`box` [x0, x1, z0, z1] holds the whole way).
// Along Grant Park OSM steps the Drive between 4, 5 and 6 lanes for the turn bays at Monroe and Jackson; every step
// left a 1.7 m jog in the kerb, the median and the park's edge (user, 2026-12-17: "road edges, medians and park
// boundaries sit flush") — so the Drive keeps the 5 lanes it runs on south to the Museum Campus.
// The local N Lake Shore Dr from Erie St to the north corner is held to 13 m / 4 lanes: at OSM's 15.6 m its pavement ran
// into the Drive's (up to 2 m of overlap), leaving no median for the dividing wall (DIVIDERS) to stand in.
const UNIFORM = [
  { name: /Lake Shore Dr$/, cls: 'trunk', box: [600, 900, 280, 1240], w: 18, lanes: 5 },
  { name: /^N Lake Shore Dr$/, cls: /^(tertiary|residential)$/, box: [500, 960, -1700, -940], w: 13, lanes: 4 },
  // the Upper Wacker → Lower Wacker ramp by Michigan Ave: OSM's 14 m / 4 lanes ran 1–2.3 m into Upper Wacker's own lanes,
  // so its pit was trimmed narrower than the ramp and the pit wall stood in its lanes
  { way: 48785119, w: 7.8, lanes: 2 },
  // the Eisenhower's eastbound lanes east of the river (user, 2026-12-18: clean up the interchange at the bridge start):
  // OSM widens them from the bridge's 3 lanes to 4 (14.6 m) right at the abutment, where they ran 0.3–0.9 m into the
  // westbound lanes and left no median; kept at the bridge's 11.2 m / 3 lanes all the way to Wells St, so the median
  // barrier has its own strip down the middle
  { name: /^Eisenhower Expressway$/, cls: 'motorway', box: [-840, -610, 1124, 1142], w: 11.2, lanes: 3 },
  // Roosevelt's eastbound lanes keep their 3 lanes on to the Drive (user, 2026-12-22): OSM drops them to 2 (7.8 m) for the
  // last 80 m, where the U-turn link (DROP_WAYS) peeled off
  { way: 145826646, w: 11.2, lanes: 3 },
  { way: 1287253577, w: 11.2, lanes: 3 },
];
// LINKS: hand-laid at-grade streets. A plain [x, z] point is a new vertex; { at: [x, z] } joins the street there —
// an existing vertex within 1.5 m, or else spliced into the nearest street line within 2.5 m — and `signal` lights
// that junction.
const LINKS = [
  // Wacker Dr carries on east from Field Blvd to Lake Shore Drive at grade, meets the southbound lanes, crosses the
  // median and meets the northbound lanes (both junctions signalised), and the Breakwater Access road along the
  // river mouth comes in opposite it. It bends south to meet the Drive 88 m short of the Outer Drive Bridge, so the
  // Drive climbs from the junction onto the raised bridge at ~5.5 % (the real-viaduct grade)
  { name: 'E Wacker Dr', cls: 'tertiary', w: 14, pts: [{ at: [731, -202] }, [800, -203.5], [900, -202.5], [935, -200], [960, -193.5], [983, -181], { at: [1004.7, -172], signal: true }, { at: [1024.1, -172], signal: true }] },
  { name: 'N Breakwater Access', cls: 'service', w: 6, pts: [{ at: [1024.1, -172] }, { at: [1042.7, -192.4] }] },
  // the road in to the South Stadium Lot (user, 2026-12-22): Roosevelt Rd carries on east across the Drive as a two-lane
  // drive (signalised where the northbound lanes leave Roosevelt), then eases south into the lot's centre aisle
  // (tailgate.js: the lot sits 0.42 m up on the lawn — its ramp lies over this road's last stretch, which runs on under
  // the lot's slab so the lawn is cut clear for it)
  { name: 'S Special Olympics Dr', cls: 'tertiary', w: 10, lanes: 2, pts: [{ at: [634, 2029.6], signal: true }, [668, 2029.6], [678, 2030.3], [688, 2032.2], [698, 2034.8], [708, 2037.4], [718, 2039.3], [728, 2040], [764, 2040]] },
];
const droppedIds = new Set(); // node ids of DROP_WAYS (a turning circle keeps them as junction points)
const surfaced = (t, pts) => SURFACE.some((c) => shortName(t.name) === c.name && pts.every(([x, z]) => x >= c.box[0] && x <= c.box[1] && z >= c.box[2] && z <= c.box[3]));
// OPEN BLOCKS: a block that a hand-placed parking lot (LOTS, below) fills whole. The service alleys and
// driveways OSM draws across it are dropped, so the lot reads as one open field instead of roads through it.
const OPEN_BLOCKS = [
  { box: [-118, -45, 1258, 1410] }, // W Harrison St → W Balbo Dr, beside S State St
];
// GAS STATIONS: the five real filling stations inside the map (OSM amenity=fuel, as of December 2026), each built as one
// generic, unbranded station (src/gas-stations.js). `site` = the parcel [x0, x1, z0, z1]:
// inside it, the block (inside its sidewalk ring, clear of the neighbours, a raised apron left in front of the store)
// drops to a street-level concrete forecourt, joined to the streets by wide curb cuts at `entries`; the service lanes
// OSM draws across it go (the forecourt is one paved field). `canopy` = the OSM building=roof outline over the pumps (by
// way id), or { at, along, len, dep } where it can't stand where OSM has it; `store` = the shop's OSM footprint (claimed:
// no generic building there) and/or `shop`, its ring drawn by hand; `sign` = the price sign's spot, at the corner.
const FUEL_STATIONS = [
  // 350 W Chicago Ave, the NW corner of Chicago & Orleans: the canopy along Chicago, the store against the storage block
  { id: 'chicago-orleans', at: [-930, -1218], site: [-951, -905, -1244, -1198.5], canopy: 210679889, store: 210679905, entries: [[-944, -1212], [-913.8, -1226], [-913.8, -1240]], sign: [-918.5, -1216.8] },
  // 750 N Wells St, the SW corner of Chicago & Wells: the store at the back, a small canopy toward Chicago Ave
  { id: 'chicago-wells', at: [-672, -1185], site: [-704.4, -658, -1204.5, -1159], canopy: 210679102, store: 210679101, entries: [[-679.5, -1191.3], [-664.6, -1180]], sign: [-670.2, -1186.4] },
  // 631 N LaSalle Dr, the NE corner of LaSalle & Ontario: a long canopy along Ontario, the store behind it
  { id: 'lasalle-ontario', at: [-488, -845], site: [-523, -457, -881, -832], canopy: 210679089, store: 210679090, entries: [[-509, -835.6], [-466, -835.6], [-520.8, -870]], sign: [-515.6, -841.6] },
  // 50 W Ida B. Wells Dr: the whole width of the narrow block between Federal and Dearborn, on the north side of Congress
  // (OSM's shop is a 3 m sliver: the store is drawn 10 m deep behind it; the canopy turns to run between the two curb cuts)
  { id: 'congress-dearborn', at: [-268, 1100], site: [-290, -245, 1086, 1120], canopy: { at: [-267.5, 1098.6], along: [0, 1], len: 16, dep: 12 }, shop: [[-279.4, 1077], [-261.3, 1077], [-261.3, 1087], [-279.4, 1087]], entries: [[-281.8, 1098.6], [-253.1, 1098.6]], sign: [-257.6, 1105.4] },
  // 1221 S Wabash Ave, the SE corner of Roosevelt & Wabash: the freight line now runs right behind it, so the canopy turns
  // to face Roosevelt (the way in and out, a curb cut onto each outer pump lane and one by the store), and the store's
  // front half stands before the wall, facing Roosevelt across the forecourt
  { id: 'roosevelt-wabash', at: [60, 2058], site: [38, 102, 2040, 2076.5], canopy: { at: [60.5, 2061.5], along: [1, 0], len: 25, dep: 10 }, store: 153273215, entries: [[50, 2041.8], [71, 2041.8], [93, 2041.8]], sign: [41.9, 2047.9] },
];
const inFuelSite = (x, z) => FUEL_STATIONS.some(({ site: [x0, x1, z0, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
let fuelLanesDropped = 0;

// --- roads ---------------------------------------------------------------------------------
const roads = [];
const footpaths = [];
const lowerWays = []; // level −1: Lower Wacker, Lower Michigan, tunnels (hidden below the street deck)
const undergroundNodes = new Map();
for (const w of ways.values()) {
  let t = w.tags;
  if (!t.highway || t.area === 'yes') continue;
  // streets under reconstruction (e.g. the Lake St bascule bridge) render and drive as their real class
  if (t.highway === 'construction' && DRIVE.has(t.construction)) t = { ...t, highway: t.construction, construction_site: 'yes' };
  if (PATHS[t.highway]) {
    if (underground(t)) continue;
    const pts = wayPts(w);
    const wTag = parseLen(t.width);
    if (pts.length >= 2) footpaths.push({ pts, w: wTag > 1 && wTag < 12 ? wTag : PATHS[t.highway], layer: parseInt(t.layer, 10) || 0, bridge: !!(t.bridge && t.bridge !== 'no') });
    continue;
  }
  if (!DRIVE.has(t.highway)) continue;
  if (t.highway === 'service' && /parking_aisle|driveway|drive-through/.test(t.service ?? '')) continue;
  if ((t.access === 'private' || t.access === 'no') && !OPEN_WAYS.has(w.id)) continue;
  const lift = underground(t) && surfaced(t, w.nodes.map(P).filter(Boolean));
  if (underground(t) && !lift) {
    // only real streets diving below grade get barricaded (not garage ramps / alleys / driveways)
    if (t.highway !== 'service') for (const id of w.nodes) undergroundNodes.set(id, w);
    const lp = wayPts(w);
    if (lp.length >= 2 && t.highway !== 'service') lowerWays.push({ way: w.id, name: shortName(t.name) ?? '', cls: t.highway, layer: parseInt(t.layer, 10) || -1, lvl: -1, w: r1(roadWidth(t, onewayDir(t) !== 0)), pts: rp(lp) });
    continue;
  }
  const one = onewayDir(t);
  const width = roadWidth(t, one !== 0);
  const ptsAll = w.nodes.map((id) => [id, P(id)]).filter(([, p]) => p);
  if (ptsAll.length < 2) continue;
  // an open parking-lot block is one field: no alley or driveway runs across it
  if (t.highway === 'service' && OPEN_BLOCKS.some((b) => ptsAll.every(([, [x, z]]) => x >= b.box[0] && x <= b.box[1] && z >= b.box[2] && z <= b.box[3]))) continue;
  // nor across a gas station's forecourt (its pump lanes)
  if (t.highway === 'service' && ptsAll.every(([, [x, z]]) => inFuelSite(x, z))) { fuelLanesDropped++; continue; }
  // a street running along (or just outside) the map edge would only show as a sliver hugging the wall
  const edgeHugger = ptsAll.every(([, [x, z]]) => x - minX < 10 || maxX - x < 10 || z - minZ < 10 || maxZ - z < 10);
  if (edgeHugger) continue;
  const lanesTag = parseInt(t.lanes, 10);
  roads.push({
    id: w.id,
    ids: ptsAll.map(([id]) => id),
    pts: ptsAll.map(([, p]) => p),
    name: shortName(t.name),
    cls: t.highway,
    w: width,
    lanes: lanesTag > 0 ? lanesTag : Math.max(one ? 1 : 2, Math.round(width / 3.6)),
    one,
    bridge: t.bridge && t.bridge !== 'no' ? 1 : 0,
    layer: lift ? -1 : parseInt(t.layer, 10) || 0, // (a surfaced lower way stays the lower road at its crossings)
    ai: AI_CLASSES.has(t.highway) && !t.construction_site ? 1 : 0,
    ...(lift ? { surfaced: 1 } : {}),
    // (service roads: OSM's service=* kind and whether it's mapped running under a building — see ALLEYS below)
    ...(t.highway === 'service' ? { svc: t.service ?? '', passage: t.tunnel === 'building_passage' || (t.covered && t.covered !== 'no') ? 1 : 0 } : {}),
  });
}
{
  const before = roads.length;
  for (let i = roads.length - 1; i >= 0; i--) if (DROP_WAYS.has(roads[i].id)) { for (const id of roads[i].ids) droppedIds.add(id); roads.splice(i, 1); }
  for (const t of TRIM_WAYS) {
    const r = roads.find((q) => q.id === t.id);
    const i = r ? r.pts.findIndex(([x, z]) => Math.hypot(x - t.at[0], z - t.at[1]) < 1.5) : -1;
    if (i < 1) { console.warn(`  ! trim ${t.id}: no vertex near ${t.at}`); continue; }
    r.pts = r.pts.slice(0, i + 1); r.ids = r.ids.slice(0, i + 1);
  }
  let evened = 0;
  for (const u of UNIFORM) for (const r of roads) {
    if (u.way) { if (r.id === u.way && (r.w !== u.w || r.lanes !== u.lanes)) { r.w = u.w; r.lanes = u.lanes; evened++; } continue; }
    const [x0, x1, z0, z1] = u.box;
    if (!u.name.test(r.name ?? '') || !(u.cls instanceof RegExp ? u.cls.test(r.cls) : r.cls === u.cls) || !r.pts.every(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) continue;
    if (r.w !== u.w || r.lanes !== u.lanes) { r.w = u.w; r.lanes = u.lanes; evened++; }
  }
  console.log(`• simplified Lake Shore Drive south of the river: ${before - roads.length} interchange link ways dropped; ${evened} carriageway ways evened to one width along Grant Park`);
}
// --- the south end: Lake Shore Drive swings west at Balbo round the (moved-up) Field Museum, Solidarity Dr
// runs out along the causeway to the Adler, and nothing runs on south of Roosevelt Rd (the freight line is
// right behind it) ---------------------------------------------------------------------------------------
const customRoads = new Set();
if (CAMPUS) {
  const LSD = /Lake Shore Dr$/, CUT = 1232, BEND = 205, SB_X = 612, NB_X = 634, Z_BALBO = 1390, Z_SOL = 1612;
  const ease = (z, x0, x1) => { const t = Math.max(0, Math.min(1, (z - CUT) / BEND)); return x0 + ((x1 - x0) * (1 - Math.cos(Math.PI * t))) / 2; };
  // 1) both carriageways leave their old line at CUT
  const cutAt = {};
  for (let i = roads.length - 1; i >= 0; i--) {
    const r = roads[i];
    if (!LSD.test(r.name ?? '') || r.pts.every(([x]) => x < 520)) continue;
    const south = r.pts.map(([, z]) => z > CUT);
    if (!south.some(Boolean)) continue;
    if (south.every(Boolean)) { roads.splice(i, 1); continue; }
    const k = south.findIndex((v, j) => j > 0 && v !== south[j - 1]);
    const [ax, az] = r.pts[k - 1], [bx, bz] = r.pts[k], t = (CUT - az) / (bz - az), p = [r1(ax + (bx - ax) * t), CUT];
    const side = p[0] < 750 ? 'sb' : 'nb', id = `lsd-cut-${side}`;
    cutAt[side] = { p, road: r };
    if (!south[0]) { r.pts = [...r.pts.slice(0, k), p]; r.ids = [...r.ids.slice(0, k), id]; }
    else { r.pts = [p, ...r.pts.slice(k)]; r.ids = [id, ...r.ids.slice(k)]; }
  }
  const roos = roads.filter((r) => /^[EW] Roosevelt Rd$/.test(r.name ?? ''));
  const roosNode = (x, z) => {
    let best = null;
    for (const r of roos) r.pts.forEach((q, j) => { const d = Math.hypot(q[0] - x, q[1] - z); if (!best || d < best.d) best = { d, id: r.ids[j], p: q }; });
    return best;
  };
  const sbEnd = roosNode(612, 2014), nbStart = roosNode(623, 2030);
  if (!cutAt.sb || !cutAt.nb || !sbEnd || !nbStart || sbEnd.d > 6 || nbStart.d > 6) console.warn(`  ! campus: Lake Shore Drive reroute skipped (cuts ${Object.keys(cutAt)}, Roosevelt ends ${sbEnd?.d}/${nbStart?.d})`);
  else {
    // 1b) the northbound lanes leave Roosevelt square, on their own line (user, 2026-12-22): OSM's node sits 10.6 m short
    //     of it, so the carriageway fanned out on a 53 m diagonal — Roosevelt's eastbound lanes run on to NB_X instead
    //     (and on east from there as the road in to the stadium lot: LINKS)
    {
      const r = roos.find((q) => q.ids.includes(nbStart.id)), j = r.ids.indexOf(nbStart.id), prev = r.pts[j === 0 ? 1 : j - 1];
      const t = (NB_X - prev[0]) / (nbStart.p[0] - prev[0]), p = [NB_X, r1(prev[1] + (nbStart.p[1] - prev[1]) * t)];
      for (const q of roads) q.ids.forEach((id, k) => { if (id === nbStart.id) q.pts[k] = p; });
      nbStart.p = p;
    }
    // 2) the new line: ease west over BEND m (across Balbo), then straight down past the museums to Roosevelt
    const line = (side) => {
      const x0 = cutAt[side].p[0], x1 = side === 'sb' ? SB_X : NB_X, zs = new Set([Z_BALBO, Z_SOL]);
      for (let z = CUT + 12; z < CUT + BEND; z += 12) zs.add(z);
      for (let z = CUT + BEND; z < 1990; z += 60) zs.add(z);
      return [...zs].sort((a, b) => a - b).map((z) => [r1(ease(z, x0, x1)), z]);
    };
    const named = (side, pts) => pts.map(([x, z]) => (z === Z_BALBO ? `balbo-${side}` : z === Z_SOL ? `sol-${side}` : `lsd-${side}-${z}`));
    const sbPts = [cutAt.sb.p, ...line('sb'), sbEnd.p];
    const sbIds = ['lsd-cut-sb', ...named('sb', line('sb')), sbEnd.id];
    const nbLine = line('nb'), nbPts = [nbStart.p, ...nbLine.slice().reverse(), cutAt.nb.p];
    const nbIds = [nbStart.id, ...named('nb', nbLine).reverse(), 'lsd-cut-nb'];
    const base = (r) => ({ name: r.name, cls: r.cls, w: r.w, lanes: r.lanes, one: 1, bridge: 0, layer: 0, ai: 1 });
    // (`butt`: the northbound lanes start square off Roosevelt — a round end bulged 3.6 m past its far kerb)
    const sb = { id: -9101, ids: sbIds, pts: sbPts, ...base(cutAt.sb.road) }, nb = { id: -9102, ids: nbIds, pts: nbPts, ...base(cutAt.nb.road), butt: 1 };
    roads.push(sb, nb);
    customRoads.add(sb).add(nb);
    const xAt = (side, z) => ease(z, cutAt[side].p[0], side === 'sb' ? SB_X : NB_X);
    // 3) Balbo ends at the new Drive (its stub on to the old line goes)
    const xSB = xAt('sb', Z_BALBO), xNB = xAt('nb', Z_BALBO);
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      if (r.name !== 'E Balbo Dr' || !r.pts.some(([x]) => x > xSB - 4)) continue;
      const keep = r.pts.map(([x]) => x < xSB - 4);
      if (!keep.some(Boolean)) { roads.splice(i, 1); continue; }
      const east = r.pts[r.pts.length - 1][0] > r.pts[0][0];
      const pts = r.pts.filter((_, j) => keep[j]), ids = r.ids.filter((_, j) => keep[j]);
      const add = [['balbo-sb', [r1(xSB), Z_BALBO]], ['balbo-nb', [r1(xNB), Z_BALBO]]];
      if (east) for (const [id, q] of add) { ids.push(id); pts.push(q); }
      else for (const [id, q] of add) { ids.unshift(id); pts.unshift(q); }
      r.pts = pts; r.ids = ids;
    }
    // 4) whatever ran east of the new line south of Balbo (the old Drive's links, the campus service roads) goes
    const eastOf = ([x, z]) => z > 1380 && x > xAt('nb', z) + 8;
    for (let i = roads.length - 1; i >= 0; i--) if (!customRoads.has(roads[i]) && (roads[i].pts.every(eastOf) || roads[i].pts.every(([x, z]) => inCampusLand(x, z)))) roads.splice(i, 1);
    // 5) Solidarity Dr: off the Drive south of the Field Museum, east to the old Shedd corner, north (as the
    //    real Museum Campus Dr does) and out along the causeway to a turning loop at the Adler — the bend kept
    //    well in from the harbour, so the lakefront trail has its lawn along the shore
    const solPts = [[SB_X, Z_SOL], [NB_X, Z_SOL], [700, 1612], [800, 1612], [900, 1612], [960, 1612], [990, 1609], [1012, 1600], [1027, 1584], [1035, 1562],
      [1038, 1538], [1044, 1516], [1058, 1500], [1080, 1491], [1110, 1489], [1192, 1489], [1260, 1489], [1360, 1489], [1440, 1489], [1504, 1489]];
    const sol = { id: -9103, name: 'E Solidarity Dr', cls: 'unclassified', w: 11.2, lanes: 2, one: 0, bridge: 0, layer: 0, ai: 1,
      ids: solPts.map((_, i) => (i === 0 ? 'sol-sb' : i === 1 ? 'sol-nb' : i === solPts.length - 1 ? 'sol-loop' : `sol-${i - 1}`)), pts: solPts };
    // (in two halves: a closed way with one junction would collapse to nothing in the graph)
    const half = (id, ids, pts) => ({ id, name: 'E Solidarity Dr', cls: 'unclassified', w: 8, lanes: 1, one: 1, bridge: 0, layer: 0, ai: 1, ids, pts });
    const loopA = half(-9104, ['sol-loop', 'sol-l1', 'sol-l2', 'sol-l3'], [[1504, 1489], [1522, 1512], [1548, 1520], [1570, 1504]]);
    const loopB = half(-9105, ['sol-l3', 'sol-l4', 'sol-l5', 'sol-l6', 'sol-loop'], [[1570, 1504], [1572, 1476], [1550, 1458], [1522, 1464], [1504, 1489]]);
    roads.push(sol, loopA, loopB);
    customRoads.add(sol).add(loopA).add(loopB);
    console.log(`• campus: Lake Shore Drive swings west at Balbo (x ${r1(xSB)} / ${r1(xNB)}) round the Field Museum to Roosevelt; Solidarity Dr out to the Adler`);
  }
  // 6) Roosevelt Rd is the last street: everything south of its south curb goes; streets crossing it end at it
  if (roos.length) {
    const curb = new Map();
    for (const r of roos) for (let s0 = 0, L = plLength(r.pts); s0 <= L; s0 += 4) { const [x, z] = plSample(r.pts, s0); const k = Math.round(x / 10); curb.set(k, Math.max(curb.get(k) ?? -Infinity, z + r.w / 2)); }
    const keys = [...curb.keys()].sort((a, b) => a - b);
    const curbAt = (x) => {
      const k = x / 10;
      if (k <= keys[0]) return curb.get(keys[0]);
      if (k >= keys[keys.length - 1]) return curb.get(keys[keys.length - 1]);
      let i = 1;
      while (keys[i] < k) i++;
      const a = keys[i - 1], b = keys[i], t = (k - a) / (b - a);
      return curb.get(a) * (1 - t) + curb.get(b) * t;
    };
    const roosIds = new Set(roos.flatMap((r) => r.ids));
    let dropped = 0, trimmed = 0;
    const deadEnds = [];
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      if (roos.includes(r) || customRoads.has(r)) continue;
      const south = r.pts.map(([x, z]) => z > curbAt(x) + 1);
      if (!south.some(Boolean)) continue;
      if (south.every(Boolean)) { roads.splice(i, 1); dropped++; continue; }
      const runs = [];
      let cur = null;
      for (let j = 0; j < r.pts.length; j++) {
        if (!south[j]) { cur ??= { ids: [], pts: [] }; cur.ids.push(r.ids[j]); cur.pts.push(r.pts[j]); }
        else if (cur) { runs.push(cur); cur = null; }
      }
      if (cur) runs.push(cur);
      const atRoos = (q) => roosIds.has(q.ids[0]) || roosIds.has(q.ids[q.ids.length - 1]);
      const kept = runs.filter((q) => q.pts.length >= 2 && (atRoos(q) || plLength(q.pts) > 40));
      for (const q of kept) if (!atRoos(q) && r.cls !== 'service') deadEnds.push(`${r.name ?? r.cls} @ ${q.pts[q.pts.length - 1].map(Math.round)}`);
      roads.splice(i, 1, ...kept.map((q, k) => ({ ...r, id: k ? `${r.id}~s${k}` : r.id, ids: q.ids, pts: q.pts })));
      trimmed++;
    }
    console.log(`• south edge: Roosevelt Rd is the last street — ${dropped} ways south of it dropped, ${trimmed} trimmed back to it${deadEnds.length ? ` (dead ends: ${deadEnds.join('; ')})` : ''}`);
  }
}

// --- stacked decks: a bridge / raised way that runs *under* a higher drivable deck for most of its
// length is a lower level (the Outer Drive Bridge's lower roadway, its service ways and the Lakefront
// Trail under Lake Shore Drive). Only the top deck exists on the surface of the diorama.
const segDist = (x, z, pts) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
const ptsBox = (pts, pad) => { const b = bboxOf(pts); return { x0: b.x0 - pad, x1: b.x1 + pad, z0: b.z0 - pad, z1: b.z1 + pad }; };
function underHigherDeck(way) {
  if (!way.bridge && !(way.layer > 0)) return false;
  const bb = ptsBox(way.pts, 30);
  const higher = roads.filter((o) => o !== way && o.layer > way.layer && o.pts.some(([x, z]) => x > bb.x0 && x < bb.x1 && z > bb.z0 && z < bb.z1));
  if (!higher.length) return false;
  const L = plLength(way.pts);
  let n = 0, under = 0;
  for (let s = 0; s <= L; s += 2) {
    const [x, z] = plSample(way.pts, Math.min(s, L));
    n++;
    // truly stacked = our centreline runs inside the higher carriageway; service roads / links tucked
    // into the slot between twin upper decks count too (side-by-side streets never do)
    const minor = !way.cls || way.cls === 'service' || /_link$/.test(way.cls);
    if (higher.some((o) => segDist(x, z, o.pts) < (minor ? o.w / 2 + way.w / 2 + 2 : o.w / 2 * 0.8))) under++;
  }
  return under / n >= 0.6;
}
const stacked = roads.filter(underHigherDeck);
for (const r of stacked) roads.splice(roads.indexOf(r), 1);
const stackedPaths = footpaths.filter(underHigherDeck);
for (const f of stackedPaths) footpaths.splice(footpaths.indexOf(f), 1);
if (argv.verbose) for (const r of stacked) console.log(`    hidden: ${r.name || "(unnamed)"} ${r.cls} layer ${r.layer} at (${r.pts[0].map(Math.round)})`);
console.log(`• stacked decks: ${stacked.length} lower-level roads + ${stackedPaths.length} paths hidden under upper decks`);
// dives: the street ends DIVE_LEN m short of its tunnel mouth; that stretch becomes a ramp pit (carved with
// the Lower Wacker portals below). Any piece of the street beyond the mouth goes with it.
const diveRamps = [];
DIVES.forEach((dv, k) => {
  // (`extend`: a street whose end stops within that many metres of the mouth is carried on to it)
  if (dv.extend) for (const r of roads) {
    if (!diveMatch(dv, r)) continue;
    const near = ([x, z]) => Math.hypot(x - dv.mouth[0], z - dv.mouth[1]);
    const last = r.pts.length - 1, p = [r1(dv.mouth[0]), r1(dv.mouth[1])];
    if (near(r.pts[last]) < dv.extend && near(r.pts[last]) > 0.5) { r.pts.push(p); r.ids.push(`dive${k}-mouth`); }
    else if (near(r.pts[0]) < dv.extend && near(r.pts[0]) > 0.5) { r.pts.unshift(p); r.ids.unshift(`dive${k}-mouth`); }
  }
  // the street reaching the mouth with room for the whole ramp behind it
  let best = null;
  for (const r of roads) {
    if (!diveMatch(dv, r)) continue;
    const L = plLength(r.pts);
    let acc = 0, m = null;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], l = Math.hypot(bx - ax, bz - az) || 1e-6;
      const t = Math.max(0, Math.min(1, ((dv.mouth[0] - ax) * (bx - ax) + (dv.mouth[1] - az) * (bz - az)) / (l * l)));
      const d = Math.hypot(ax + (bx - ax) * t - dv.mouth[0], az + (bz - az) * t - dv.mouth[1]);
      if (!m || d < m.d) m = { r, s: acc + l * t, d, L };
      acc += l;
    }
    if (!m || m.d > 6) continue;
    m.fromStart = m.s > L / 2; // approach from the way's start (the kept part) toward the mouth
    if ((m.fromStart ? m.s : L - m.s) < DIVE_LEN + 5) continue;
    if (!best || m.d < best.d) best = m;
  }
  if (!best) { console.warn(`  ! dive ${dv.name}: no street with room for a ramp at the mouth`); return; }
  const { r, fromStart } = best, sM = best.s, sTop = fromStart ? sM - DIVE_LEN : sM + DIVE_LEN;
  const ramp = fromStart ? plSub(r.pts, sTop, sM) : plSub(r.pts, sM, sTop).reverse();
  // truncate at the ramp top (a fresh dead-end node there)
  const cum = [0];
  for (let i = 1; i < r.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]));
  const top = plSample(r.pts, sTop), id = `dive${k}`;
  const keep = r.pts.map((_, i) => (fromStart ? cum[i] < sTop - 0.5 : cum[i] > sTop + 0.5));
  const pts = r.pts.filter((_, i) => keep[i]), ids = r.ids.filter((_, i) => keep[i]);
  if (fromStart) { pts.push(top); ids.push(id); } else { pts.unshift(top); ids.unshift(id); }
  r.pts = pts; r.ids = ids;
  // a stub of the same street carrying on from the mouth (North Water St under Wabash) goes too
  const [ex, ez] = ramp[ramp.length - 1], [fx, fz] = ramp[ramp.length - 2];
  for (let i = roads.length - 1; i >= 0; i--) {
    const o = roads[i];
    if (o === r || !diveMatch(dv, o) || plLength(o.pts) > DIVE_LEN + 10) continue;
    const ends = [o.pts[0], o.pts[o.pts.length - 1]];
    const at = ends.findIndex(([x, z]) => Math.hypot(x - ex, z - ez) < 1.5);
    if (at < 0) continue;
    const [ox, oz] = ends[1 - at];
    if ((ox - ex) * (ex - fx) + (oz - ez) * (ez - fz) > 0) roads.splice(i, 1);
  }
  const ul = Math.hypot(ex - fx, ez - fz) || 1;
  const under = dv.under ? [[ex, ez], [ex + ((ex - fx) / ul) * dv.under, ez + ((ez - fz) / ul) * dv.under]] : null; // the tunnel's line beyond the mouth
  diveRamps.push({ road: r, id, top, ramp, back: fromStart ? r.pts[r.pts.length - 2] : r.pts[1], under });
});
// --- railways: the tracks at grade and on their embankments (never the ones underground or under a roof) ----
const rails = [];
const metraPieces = []; // the Metra Electric down the Grant Park cut: redrawn as one sunk three-track line (below)
const isMetraElectric = (pts) => pts.every(([x, z]) => x > 150 && z > 500); // (everything east of Michigan, south of Monroe)
// Union Station's south side (user spec): no tracks north of Polk St, and south of it no yards — just a sunk
// four-track line (below). Every OSM track west of the South Branch and south of Jackson goes: the approach, the
// Amtrak / Metra / BNSF yards, the stub under the post office and the platforms' open ends by Van Buren.
const unionPieces = [];
const isUnionSouth = (pts) => pts.every(([x, z]) => x < -700 && z > 800);
for (const w of raw.rail?.elements ?? []) {
  const t = w.tags ?? {};
  if (w.type !== 'way' || !w.geometry || t.tunnel || t.covered === 'yes' || Number(t.layer) < 0) continue;
  for (const piece of clipPolyline(w.geometry.map((g) => proj(g.lon, g.lat)))) {
    if (plLength(piece.pts) < 8) continue;
    const [mx, mz] = plSample(piece.pts, plLength(piece.pts) / 2);
    if (mx > 1000 && mz < 0) continue; // (an old spur along Navy Pier)
    if (isMetraElectric(piece.pts)) { if (t.usage === 'main') metraPieces.push(piece.pts); continue; }
    if (isUnionSouth(piece.pts)) { if (t.usage === 'main') unionPieces.push(piece.pts); continue; }
    rails.push({ pts: rp(simplify(piece.pts, 0.3)), ...(t.usage === 'main' ? { main: 1 } : {}), ...(t.bridge && t.bridge !== 'no' ? { br: 1 } : {}), name: t.name ?? t.operator ?? '' });
  }
}
console.log(`• railways: ${rails.length} track pieces (${rails.filter((r) => r.main).length} on main lines); the Metra Electric from ${metraPieces.length} main-line pieces, Union Station's south side from ${unionPieces.length}`);
const joinedIds = new Set(); // old dead ends of JOINS streets: their portals stay open
JOINS.forEach((j, k) => {
  const near = ([x, z], [qx, qz]) => Math.hypot(x - qx, z - qz) < 2;
  const r = roads.find((o) => o.name === j.name && (near(o.pts[0], j.end) || near(o.pts[o.pts.length - 1], j.end)));
  let hit = null;
  for (const o of roads) {
    const i = o === r || (j.onto && o.name !== j.onto) ? -1 : o.pts.findIndex((p) => near(p, j.to));
    if (i >= 0) { hit = { o, i }; break; }
  }
  if (!hit && j.onto) { // splice a vertex into the street line nearest `to`
    const [x, z] = j.to;
    let best = null;
    for (const o of roads) if (o !== r && o.name === j.onto) for (let i = 1; i < o.pts.length; i++) {
      const [ax, az] = o.pts[i - 1], dx = o.pts[i][0] - ax, dz = o.pts[i][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const p = [ax + dx * t, az + dz * t], d = Math.hypot(x - p[0], z - p[1]);
      if (d < 2.5 && (!best || d < best.d)) best = { o, i, p, d };
    }
    if (best) {
      best.o.pts.splice(best.i, 0, [r1(best.p[0]), r1(best.p[1])]);
      best.o.ids.splice(best.i, 0, `join-${k}`);
      hit = { o: best.o, i: best.i };
    }
  }
  if (!r || !hit) { console.warn(`  ! join ${j.name}: no dead end at ${j.end} or no street vertex at ${j.to}`); return; }
  const atStart = near(r.pts[0], j.end), id = hit.o.ids[hit.i], p = hit.o.pts[hit.i];
  joinedIds.add(atStart ? r.ids[0] : r.ids[r.ids.length - 1]);
  if (atStart) { r.ids.unshift(id); r.pts.unshift(p); } else { r.ids.push(id); r.pts.push(p); }
  console.log(`• join: ${j.name} carried on from ${j.end} to ${hit.o.name} at ${p}`);
});
UTURNS.forEach((u, k) => {
  const ways = roads.filter((r) => u.name.test(r.name ?? '') && r.cls === u.cls);
  const snap = (r, [x, z]) => { // the nearest point of r: { d, i (the segment ending at vertex i), p }
    let best = null;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], dx = r.pts[i][0] - ax, dz = r.pts[i][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const p = [ax + dx * t, az + dz * t], d = Math.hypot(x - p[0], z - p[1]);
      if (!best || d < best.d) best = { r, d, i, p };
    }
    return best;
  };
  const nearest = (q, skip) => ways.filter((r) => r !== skip).map((r) => snap(r, q)).sort((a, b) => a.d - b.d)[0];
  const from = nearest(u.at), toWay = from && nearest(u.to, from.r), to = toWay && snap(toWay.r, from.p);
  if (!from || !to || from.d > 4 || toWay.d > 4) { console.warn(`  ! u-turn ${k}: no carriageways at ${u.at} / ${u.to}`); return; }
  const vertex = (s, id) => { // a vertex of s.r at s.p (an existing one within 1 m, or a new one)
    const p = [r1(s.p[0]), r1(s.p[1])];
    for (const j of [s.i - 1, s.i]) if (Math.hypot(s.r.pts[j][0] - p[0], s.r.pts[j][1] - p[1]) < 1) return { id: s.r.ids[j], p: s.r.pts[j] };
    s.r.pts.splice(s.i, 0, p);
    s.r.ids.splice(s.i, 0, id);
    return { id, p };
  };
  const a = vertex(from, `uturn-${k}-a`), b = vertex(to, `uturn-${k}-b`);
  roads.push({ id: -9200 - k, ids: [a.id, b.id], pts: [a.p, b.p], name: from.r.name, cls: from.r.cls, w: u.len, lanes: 1, one: 1, bridge: 0, layer: 0, ai: from.r.ai, uturn: 1 });
  console.log(`• u-turn: ${from.r.name} — a ${u.len} m opening through the median at ${a.p} → ${b.p} (${r1(Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]))} m across)`);
});
LINKS.forEach((lk, k) => {
  const ids = [], pts = [];
  let joined = 0;
  lk.pts.forEach((q, j) => {
    if (Array.isArray(q)) { ids.push(`link-${k}-${j}`); pts.push([r1(q[0]), r1(q[1])]); return; }
    const [x, z] = q.at;
    let hit = null; // an existing vertex
    for (const r of roads) r.pts.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < 1.5 && (!hit || d < hit.d)) hit = { d, id: r.ids[i], p }; });
    if (!hit) { // a street line: splice a vertex in
      let best = null;
      for (const r of roads) for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], dx = r.pts[i][0] - ax, dz = r.pts[i][1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const p = [ax + dx * t, az + dz * t], d = Math.hypot(x - p[0], z - p[1]);
        if (d < 2.5 && (!best || d < best.d)) best = { r, i, p, d };
      }
      if (best) {
        const p = [r1(best.p[0]), r1(best.p[1])], id = `link-${k}-${j}`;
        best.r.pts.splice(best.i, 0, p);
        best.r.ids.splice(best.i, 0, id);
        hit = { id, p };
      }
    }
    if (!hit) { console.warn(`  ! link ${lk.name}: nothing to join at ${q.at}`); ids.push(`link-${k}-${j}`); pts.push([r1(x), r1(z)]); return; }
    joined++;
    ids.push(hit.id); pts.push(hit.p);
    if (q.signal) crossSignals.push(hit.id);
  });
  roads.push({ id: -9300 - k, ids, pts, name: lk.name, cls: lk.cls, w: lk.w, lanes: lk.lanes ?? Math.max(2, Math.round(lk.w / 3.6)), one: 0, bridge: 0, layer: 0, ai: AI_CLASSES.has(lk.cls) ? 1 : 0 });
  console.log(`• link: ${lk.name} laid at grade ${pts[0]} → ${pts[pts.length - 1]} (${r1(plLength(pts))} m, ${joined} junction(s))`);
});
for (const c of CROSS) {
  const d = ([x, z]) => Math.hypot(x - c.at[0], z - c.at[1]);
  const vertexNear = (name) => {
    let best = null;
    for (const r of roads) {
      if (r.name !== name) continue;
      r.pts.forEach((p, i) => { if (d(p) < 6 && (!best || d(p) < best.d)) best = { r, i, d: d(p) }; });
    }
    return best;
  };
  const o = vertexNear(c.over), u = vertexNear(c.under);
  if (!o || !u) { console.warn(`  ! cross ${c.over} × ${c.under}: no vertex of each within 6 m of ${c.at}`); continue; }
  // (every way through the under-street's vertex: two OSM ways of it usually meet there)
  const was = u.r.ids[u.i];
  for (const r of roads) r.ids.forEach((id, i) => { if (id === was) { r.ids[i] = o.r.ids[o.i]; r.pts[i] = o.r.pts[o.i]; } });
  if (c.signal) crossSignals.push(o.r.ids[o.i]);
  const flat = roads.filter((r) => r.name === c.over && (r.bridge || r.layer > 0) && r.pts.some((p) => d(p) < c.reach));
  for (const r of flat) { r.bridge = 0; r.layer = 0; }
  console.log(`• at-grade crossing: ${c.under} meets ${c.over} at ${o.r.pts[o.i].map(r1)} (${flat.length} bridge way(s) of ${c.over} made plain street)`);
}
// --- ALLEYS (user, 2026-12-18): service roads vs the buildings — the city flows before it's exact ----------------
// OSM maps some alleys and driveways running *under* buildings (tunnel=building_passage / covered=*: Holden Ct,
// Calhoun Pl, hotel drives, loading docks), and its alley lines (many traced from TIGER) sit up to ~2 m off the real
// gap between the building footprints. So, before the graph is built:
//  1. a real through-alley (service=alley, joined to the network at both ends) that runs under a building is kept,
//     and later the building is cut open along it (an open-air slot, never a tunnel: clearOfAlleys);
//  2. every other service road loses the stretches inside buildings, and whatever is left that ends against a
//     building and is shorter than ALLEY.stub goes (no little roads disappearing into walls) — repeated, so an
//     alley that only led to a dropped passage goes with it;
//  3. what's left is fitted to the gap between the footprints either side (the line moved to the middle of it, the
//     width narrowed to it but never below ALLEY.minW), one straight line per segment;
//  4. the buildings are then trimmed back out of every service road (clearOfAlleys, after the height dice).
const ALLEY = { probe: 7, maxGap: 12, maxShift: 2.5, minW: 4.4, stub: 30, slotMax: 90, deep: 0.5, run: 2, face: 1.5 };
const alleyFeet = (() => { // ground-standing building outlines straight from OSM (the generic ones, landmarks' and heroes')
  const skip = new Set(['roof', 'no', 'canopy', 'carport', 'construction_site', 'bridge']);
  const out = [];
  for (const f of featurePolys((t) => t.building && !skip.has(t.building) && !underground(t))) {
    const minLv = parseFloat(f.tags['building:min_level']);
    const m = parseLen(f.tags.min_height) ?? (minLv > 0 ? minLv * 3.8 : 0);
    if (m >= 3 || Math.abs(area(f.outer)) < 45) continue; // (up on columns, or furniture-sized)
    out.push({ rings: [f.outer, ...f.holes], outer: f.outer, holes: f.holes, b: bboxOf(f.outer) });
  }
  return out;
})();
const ALLEY_CELL = 40, alleyGrid = new Map();
alleyFeet.forEach((f) => {
  for (let cx = Math.floor(f.b.x0 / ALLEY_CELL); cx <= Math.floor(f.b.x1 / ALLEY_CELL); cx++)
    for (let cz = Math.floor(f.b.z0 / ALLEY_CELL); cz <= Math.floor(f.b.z1 / ALLEY_CELL); cz++) {
      const k = `${cx},${cz}`;
      if (!alleyGrid.has(k)) alleyGrid.set(k, []);
      alleyGrid.get(k).push(f);
    }
});
const feetNear = (x0, z0, x1, z1) => {
  const out = new Set();
  for (let cx = Math.floor(Math.min(x0, x1) / ALLEY_CELL); cx <= Math.floor(Math.max(x0, x1) / ALLEY_CELL); cx++)
    for (let cz = Math.floor(Math.min(z0, z1) / ALLEY_CELL); cz <= Math.floor(Math.max(z0, z1) / ALLEY_CELL); cz++) for (const f of alleyGrid.get(`${cx},${cz}`) ?? []) out.add(f);
  return out;
};
const ringGap = (x, z, ring) => segDist(x, z, ring.concat([ring[0]]));
/** How deep (x, z) lies inside a building footprint (0 = outside). */
const coverDepth = (x, z) => {
  for (const f of feetNear(x, z, x, z)) {
    if (x < f.b.x0 || x > f.b.x1 || z < f.b.z0 || z > f.b.z1 || !inPoly(x, z, f)) continue;
    return Math.min(...f.rings.map((r) => ringGap(x, z, r)));
  }
  return 0;
};
/** Distance from (x, z) to the nearest footprint within `R` m (0 inside one, Infinity if none). */
const footGap = (x, z, R) => {
  let best = Infinity;
  for (const f of feetNear(x - R, z - R, x + R, z + R)) {
    if (x < f.b.x0 - R || x > f.b.x1 + R || z < f.b.z0 - R || z > f.b.z1 + R) continue;
    if (inPoly(x, z, f)) return 0;
    for (const r of f.rings) best = Math.min(best, ringGap(x, z, r));
  }
  return best;
};
/** Distance along the ray (x, z) + t·(dx, dz) to the first footprint wall, up to L (else Infinity). */
const wallAlong = (x, z, dx, dz, L) => {
  let best = Infinity;
  for (const f of feetNear(x, z, x + dx * L, z + dz * L)) for (const ring of f.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], ex = ring[i][0] - ax, ez = ring[i][1] - az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
    if (t > 0 && t <= L && t < best && u >= 0 && u <= 1) best = t;
  }
  return best;
};
/** Sub-polyline s0 → s1 of a road, carrying its vertex ids (new ids for the cut ends). */
function roadSub(r, s0, s1, idA, idB) {
  const L = plLength(r.pts), pts = [], ids = [];
  if (s0 <= 0) { pts.push(r.pts[0]); ids.push(r.ids[0]); } else { pts.push(plSample(r.pts, s0).map(r1)); ids.push(idA); }
  let acc = 0;
  for (let i = 1; i < r.pts.length - 1; i++) {
    acc += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
    if (acc > s0 + 0.05 && acc < s1 - 0.05) { pts.push(r.pts[i]); ids.push(r.ids[i]); }
  }
  if (s1 >= L) { pts.push(r.pts[r.pts.length - 1]); ids.push(r.ids[r.ids.length - 1]); } else { pts.push(plSample(r.pts, s1).map(r1)); ids.push(idB); }
  return { pts, ids };
}
{
  // (OSM service roads at grade; a closed loop drive's first/last vertex is no dead end, so loops are left alone)
  const plain = (r) => r.cls === 'service' && typeof r.id === 'number' && r.id > 0 && !r.bridge && !r.layer && !r.uturn && !r.surfaced && r.ids[0] !== r.ids[r.ids.length - 1];
  const offMap = ([x, z]) => x <= minX + 1 || x >= maxX - 1 || z <= minZ + 1 || z >= maxZ - 1;
  const useCount = () => { const m = new Map(); for (const r of roads) for (const id of new Set(r.ids)) m.set(id, (m.get(id) ?? 0) + 1); return m; };
  // an end that leads on: another road (or a hidden lower one) meets it there, or it runs off the map
  const joined = (r, i, uses) => (uses.get(r.ids[i]) ?? 0) >= 2 || undergroundNodes.has(r.ids[i]) || offMap(r.pts[i]);
  const stats = { slots: [], cut: [], gone: [], stubs: [] };
  // 1–2: what runs under a building
  let uses = useCount();
  for (const r of roads.slice()) {
    if (!plain(r)) continue;
    const L = plLength(r.pts), runs = [];
    let a = null;
    for (let s = 0; s <= L + 1; s += 1) { // (one sample past the end closes a run that reaches it)
      const inside = s <= L && coverDepth(...plSample(r.pts, Math.min(s, L))) > ALLEY.deep;
      if (inside && a === null) a = s;
      if (!inside && a !== null) { if (s - 1 - a >= ALLEY.run) runs.push([a, s - 1]); a = null; }
    }
    if (!runs.length) continue;
    const under = runs.reduce((t, [p, q]) => t + q - p, 0), first = joined(r, 0, uses), last = joined(r, r.pts.length - 1, uses);
    if (r.svc === 'alley' && first && last && under <= ALLEY.slotMax) { r.slot = 1; stats.slots.push(`${r.name || r.id} (${Math.round(under)} m under)`); continue; }
    // keep the open stretches, each stopping at the wall; a stretch that no longer leads anywhere, or only runs a
    // short way from a street to a wall, goes
    const pull = ALLEY.deep + 0.3, keep = [];
    let s0 = 0;
    for (const [p, q] of [...runs, [L + pull, L + pull]]) {
      const lo = s0, hi = Math.min(L, p - pull);
      if (hi - lo >= 1) {
        const intoWall = lo > 0 || hi < L, leads = (lo <= 0 && first) || (hi >= L && last);
        if (leads && !(intoWall && hi - lo < ALLEY.stub)) keep.push(roadSub(r, lo, hi, `${r.id}~w${keep.length}a`, `${r.id}~w${keep.length}b`));
      }
      s0 = q + pull;
    }
    roads.splice(roads.indexOf(r), 1, ...keep.map((q, k) => ({ ...r, id: k ? `${r.id}~w${k}` : r.id, ids: q.ids, pts: q.pts })));
    (keep.length ? stats.cut : stats.gone).push(`${r.name || r.id} (${Math.round(under)} m under${keep.length ? `, ${Math.round(keep.reduce((t, q) => t + plLength(q.pts), 0))} m kept` : ''})`);
  }
  // a short service road with a dead end against a building (a nub into a wall, or what led to a dropped passage)
  for (let pass = 0; pass < 6; pass++) {
    uses = useCount();
    const gone = roads.filter((r) => {
      if (!plain(r) || r.slot) return false;
      const n = r.pts.length - 1, ends = [0, n].filter((i) => !joined(r, i, uses));
      return ends.length && ends.some((i) => footGap(...r.pts[i], ALLEY.face) <= ALLEY.face) && (ends.length === 2 || plLength(r.pts) < ALLEY.stub);
    });
    if (!gone.length) break;
    for (const r of gone) { roads.splice(roads.indexOf(r), 1); stats.stubs.push(`${r.name || r.id} (${Math.round(plLength(r.pts))} m)`); }
  }
  // 3: fit what's left to the gap between the buildings either side — one straight line per segment through the
  // readings (so the alley stays straight: no wiggle round a recessed door), a junction where it meets a street
  // running straight through sliding along that street so the whole alley moves over; a junction with another alley
  // (or at a corner) stays put and the segment swings about it
  uses = useCount();
  const lsq = (q) => {
    const n = q.length, mt = q.reduce((s, p) => s + p.t, 0) / n, mo = q.reduce((s, p) => s + p.off, 0) / n;
    const vt = q.reduce((s, p) => s + (p.t - mt) ** 2, 0), b = vt > 1e-6 ? q.reduce((s, p) => s + (p.t - mt) * (p.off - mo), 0) / vt : 0;
    return { a: mo - b * mt, b };
  };
  const clampShift = (v) => Math.max(-ALLEY.maxShift, Math.min(ALLEY.maxShift, v));
  /** The street line a junction may slide along: exactly one street runs straight through it, and no other service road. */
  const slideLine = (r, i) => {
    const id = r.ids[i];
    if (typeof id !== 'number' || undergroundNodes.has(id) || offMap(r.pts[i])) return null;
    const nb = [];
    for (const o of roads) {
      if (o === r || !o.ids.includes(id)) continue;
      if (o.cls === 'service' || o.bridge || o.layer || o.uturn) return null;
      o.ids.forEach((q, k) => { if (q === id) { if (k > 0) nb.push(o.pts[k - 1]); if (k < o.ids.length - 1) nb.push(o.pts[k + 1]); } });
    }
    if (nb.length !== 2) return null;
    const [a, b] = nb, p = r.pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 2 || Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / l > 0.3) return null; // (a bend in the street: stays)
    return { a, b };
  };
  const cross = (p, q, a, b) => { // the lines p→q and a→b meet at a + t(b − a)
    const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1], den = sx * rz - sz * rx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((p[0] - a[0]) * rz - (p[1] - a[1]) * rx) / den;
    return { t, at: [a[0] + sx * t, a[1] + sz * t] };
  };
  let fitted = 0, narrowed = 0, slid = 0, maxMove = 0;
  for (const r of roads) {
    if (!plain(r)) continue;
    const n = r.pts.length, fits = [], gaps = [];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az] = r.pts[k], [bx, bz] = r.pts[k + 1], L = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1), nx = -uz, nz = ux, rd = [];
      for (let s = 1; s < L; s += 2) {
        const x = ax + ux * s, z = az + uz * s;
        if (coverDepth(x, z) > 0) continue;
        const dl = wallAlong(x, z, nx, nz, ALLEY.probe), dr = wallAlong(x, z, -nx, -nz, ALLEY.probe);
        if (!(dl + dr <= ALLEY.maxGap) || Math.abs(dl - dr) / 2 > ALLEY.maxShift) continue;
        rd.push({ t: s / L, off: (dl - dr) / 2, gap: dl + dr });
      }
      gaps.push(...rd.map((q) => q.gap));
      let fit = null;
      if (rd.length >= 3) {
        const spread = rd[rd.length - 1].t - rd[0].t;
        // (readings over half the segment or more: a sloping line; fewer: just the middle of what was read)
        const line = (q) => (spread >= 0.5 ? lsq(q) : { a: q.map((p) => p.off).sort((u, v) => u - v)[q.length >> 1], b: 0 });
        fit = line(rd);
        const good = rd.filter((q) => Math.abs(q.off - (fit.a + fit.b * q.t)) <= 0.4); // (recessed doors, loading bays)
        if (good.length >= 3) fit = line(good);
      }
      fits.push(fit && { at0: clampShift(fit.a), at1: clampShift(fit.a + fit.b), nx, nz });
    }
    if (!fits.some(Boolean)) continue;
    // each vertex: where the fitted line(s) of its segment(s) put it
    const want = r.pts.map((p, k) => {
      const c = [fits[k - 1] && [fits[k - 1].nx * fits[k - 1].at1, fits[k - 1].nz * fits[k - 1].at1], fits[k] && [fits[k].nx * fits[k].at0, fits[k].nz * fits[k].at0]].filter(Boolean);
      return c.length ? [p[0] + c.reduce((s, v) => s + v[0], 0) / c.length, p[1] + c.reduce((s, v) => s + v[1], 0) / c.length] : p;
    });
    const pts = r.pts.map((p, k) => {
      const fixed = (uses.get(r.ids[k]) ?? 0) >= 2 || undergroundNodes.has(r.ids[k]) || offMap(p);
      if (!fixed) return want[k];
      // an end on a street running straight through: slide it to where the fitted alley line (its first fitted
      // segment's, when the mouth across the sidewalk has no walls to read) meets the street
      if (k !== 0 && k !== n - 1) return p;
      const order = k === 0 ? [0, 1] : [n - 2, n - 3], j = order.find((q) => q >= 0 && q < fits.length && fits[q]);
      const seg = j == null ? null : fits[j], line = seg && (j === order[0] || Math.hypot(r.pts[order[0] + (k === 0 ? 1 : 0)][0] - p[0], r.pts[order[0] + (k === 0 ? 1 : 0)][1] - p[1]) < 20) && slideLine(r, k);
      if (!line) return p;
      const f0 = [r.pts[j][0] + seg.nx * seg.at0, r.pts[j][1] + seg.nz * seg.at0], f1 = [r.pts[j + 1][0] + seg.nx * seg.at1, r.pts[j + 1][1] + seg.nz * seg.at1];
      const hit = cross(f0, f1, line.a, line.b);
      if (!hit || hit.t < 0.05 || hit.t > 0.95 || Math.hypot(hit.at[0] - p[0], hit.at[1] - p[1]) > ALLEY.maxShift) return p;
      return hit.at;
    });
    const move = Math.max(...pts.map((q, k) => Math.hypot(q[0] - r.pts[k][0], q[1] - r.pts[k][1])));
    if (move >= 0.15) {
      pts.forEach((q, k) => {
        if (q === r.pts[k]) return;
        const at = [r1(q[0]), r1(q[1])], fixed = (uses.get(r.ids[k]) ?? 0) >= 2;
        if (fixed) { for (const o of roads) o.ids.forEach((id, j) => { if (id === r.ids[k]) o.pts[j] = at; }); slid++; }
        else r.pts[k] = at;
      });
      maxMove = Math.max(maxMove, move);
      fitted++;
    }
    // the width: the gap the walls leave (less a hand's breadth), never below ALLEY.minW and never wider than before
    if (gaps.length >= 3) {
      const w = Math.max(ALLEY.minW, Math.min(r.w, r1(gaps.sort((u, v) => u - v)[gaps.length >> 1] - 0.2)));
      if (w < r.w) { r.w = w; narrowed++; }
    }
  }
  const list = (a) => (argv.verbose && a.length ? `\n    ${a.join('\n    ')}` : '');
  console.log(`• alleys: ${stats.slots.length} through-alleys under buildings kept (opened up later)${list(stats.slots)}`);
  console.log(`• alleys: ${stats.cut.length} service roads cut back to the building faces${list(stats.cut)}; ${stats.gone.length} gone whole${list(stats.gone)}`);
  console.log(`• alleys: ${stats.stubs.length} short dead-end service roads against a building dropped${list(stats.stubs)}`);
  console.log(`• alleys: ${fitted} service roads fitted to the gap between the buildings (moved up to ${r1(maxMove)} m, ${slid} street junctions slid along the street), ${narrowed} narrowed to it (≥ ${ALLEY.minW} m)`);
}
const refs = new Map();
for (const r of roads) r.ids.forEach((id, i) => refs.set(id, (refs.get(id) ?? 0) + (i === 0 || i === r.ids.length - 1 ? 2 : 1)));
// a closed way (a turning circle) keeps the vertices where dropped streets used to leave it as graph nodes — with no
// junction left but its own ends it would fold to a zero-length edge and drop out of the graph
for (const r of roads) if (r.ids.length > 3 && r.ids[0] === r.ids[r.ids.length - 1]) for (const id of r.ids.slice(1, -1)) if (droppedIds.has(id)) refs.set(id, Math.max(2, refs.get(id) ?? 0));
const isGraphNode = (id) => (refs.get(id) ?? 0) >= 2;
const nodeIndex = new Map();
const gNodes = [];
const nodeFor = (k, x, z, extra = {}) => {
  if (nodeIndex.has(k)) return nodeIndex.get(k);
  const i = gNodes.length;
  gNodes.push({ x, z, ...extra });
  nodeIndex.set(k, i);
  return i;
};
const edges = [];
const exits = [];
let cutCounter = 0;
for (const r of roads) {
  let start = 0;
  for (let i = 1; i < r.ids.length; i++) {
    if (!isGraphNode(r.ids[i]) && i !== r.ids.length - 1) continue;
    const ids = r.ids.slice(start, i + 1), pts = r.pts.slice(start, i + 1);
    start = i;
    for (const piece of clipPolyline(pts)) {
      const kA = piece.startIdx >= 0 ? ids[piece.startIdx] : `cut${cutCounter++}`;
      const kB = piece.endIdx >= 0 ? ids[piece.endIdx] : `cut${cutCounter++}`;
      const pa = piece.pts[0], pb = piece.pts[piece.pts.length - 1];
      const a = nodeFor(kA, pa[0], pa[1], { boundary: piece.startIdx < 0 });
      const b = nodeFor(kB, pb[0], pb[1], { boundary: piece.endIdx < 0 });
      if (a === b) continue;
      const e = { a, b, pts: simplify(piece.pts, 0.25), road: r };
      edges.push(e);
      if (piece.startIdx < 0) exits.push({ edge: e, atStart: true });
      if (piece.endIdx < 0) exits.push({ edge: e, atStart: false });
    }
  }
}
// prune short dead-end stubs (not map exits, not below-grade portals): they only make odd road nubs
{
  const portalNode = new Set();
  for (const [k, i] of nodeIndex) if (undergroundNodes.has(k)) portalNode.add(i);
  let pruned = 0;
  for (let pass = 0; pass < 4; pass++) {
    const deg = new Array(gNodes.length).fill(0);
    for (const e of edges) { deg[e.a]++; deg[e.b]++; }
    const kill = edges.filter((e) => {
      if (plLength(e.pts) >= 15) return false;
      return [e.a, e.b].some((n) => deg[n] === 1 && !gNodes[n].boundary && !portalNode.has(n)) && deg[e.a] + deg[e.b] > 1;
    });
    if (!kill.length) break;
    for (const e of kill) { edges.splice(edges.indexOf(e), 1); const x = exits.findIndex((q) => q.edge === e); if (x >= 0) exits.splice(x, 1); }
    pruned += kill.length;
  }
  console.log(`• road stubs: pruned ${pruned} short dead-end nubs`);
}
const degree = new Array(gNodes.length).fill(0);
for (const e of edges) { degree[e.a]++; degree[e.b]++; }
let signalCount = 0;
for (const n of nodes.values()) {
  if (n.tags?.highway !== 'traffic_signals') continue;
  const [x, z] = proj(n.lon, n.lat);
  let best = -1, bd = 14;
  gNodes.forEach((g, i) => {
    if (degree[i] < 3) return;
    const d = Math.hypot(g.x - x, g.z - z);
    if (d < bd) { bd = d; best = i; }
  });
  if (best >= 0 && !gNodes[best].signal) { gNodes[best].signal = 1; signalCount++; }
}
for (const id of crossSignals) {
  const i = nodeIndex.get(id);
  if (i != null && degree[i] >= 3 && !gNodes[i].signal) { gNodes[i].signal = 1; signalCount++; }
}
console.log(`• roads: ${roads.length} ways → ${edges.length} edges, ${gNodes.length} nodes, ${signalCount} signalised junctions (${fuelLanesDropped} gas-station pump lanes dropped)`);

// --- bridges (over-water spans of bridge=* roads) --------------------------------------------
const bridges = [];
for (const e of edges) {
  if (!e.road.bridge) continue;
  const L = plLength(e.pts);
  let s0 = null;
  for (let s = 0; s <= L + 0.5; s += 1) {
    const [x, z] = plSample(e.pts, Math.min(s, L));
    const wet = s <= L && inWater(x, z);
    if (wet && s0 === null) s0 = s;
    if (!wet && s0 !== null) {
      if (s - s0 >= 4) bridges.push({ e, s0: Math.max(0, s0 - 4), s1: Math.min(L, s + 3) });
      s0 = null;
    }
  }
}
// Dual carriageways are mapped as two side-by-side one-way bridges: the sides facing each other get
// no truss / walkway, so the pair reads (and drives) as one wide bridge.
const distTo = (x, z, pts) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
for (const b of bridges) b.pts = plSub(b.e.pts, b.s0, b.s1);
for (const b of bridges) {
  const L = plLength(b.pts);
  b.sides = [-1, 1].map((sgn) => {
    let shared = 0;
    for (const f of [0.25, 0.5, 0.75]) {
      const [x0, z0] = plSample(b.pts, L * f - 0.5), [x1, z1] = plSample(b.pts, L * f + 0.5);
      const ux = x1 - x0, uz = z1 - z0, ul = Math.hypot(ux, uz) || 1;
      const off = sgn * (b.e.road.w / 2 + 3.4);
      const px = (x0 + x1) / 2 - (uz / ul) * off, pz = (z0 + z1) / 2 + (ux / ul) * off;
      if (bridges.some((o) => o !== b && distTo(px, pz, o.pts) < o.e.road.w / 2 + 3.4)) shared++;
    }
    return shared >= 2 ? 0 : 1;
  });
}
console.log(`• bridges: ${bridges.length} spans (${bridges.filter((b) => b.sides.includes(0)).length} paired into dual-carriageway decks)`);
console.log(`  crossings: ${[...new Set(bridges.map((b) => b.e.road.name).filter(Boolean))].join(', ')}`);

// --- vertical levels & grade separations -------------------------------------------------------------
// OSM level per way: tunnel / layer < 0 → −1 (hidden lower level), bridge / layer ≥ 1 → +1 / +2, else 0.
// Layers are *relative* in OSM (Upper Wacker is layer 1 yet meets its cross streets at grade), so a way
// only physically rises where it really passes over another rendered street without a shared node —
// there it rides a deck CLEAR m up, ramping at ≤ GRADE, and it stays at street grade wherever it meets
// an at-grade street (those junction nodes are pinned) or lands on a river bridge.
for (const r of roads) r.lvl = r.surfaced ? 0 : r.layer < 0 ? -1 : r.bridge || r.layer > 0 ? Math.min(2, Math.max(1, r.layer || 1)) : 0;
// Real Chicago viaducts climb at ~4–6 %. A crossing that sits close to junctions can't get a full deck
// height at that grade from the upper road alone, so (like the real city's underpasses) the street below
// dips to share the separation: first the deck rises at ≤ MAX_GRADE, then the lower street sinks at
// ≤ MAX_GRADE for the rest (≤ DIP_MAX), and only if both are boxed in by junctions does the deck steepen.
const CLEAR = 5.0;      // deck top over the street below: 4.1 m headroom under the 0.9 m slab (a CTA bus fits)
const GRADE = 0.055;    // the grade ramps aim for
const MAX_GRADE = 0.07; // first-choice ceiling for both the rise and the dip
const STEEP = 0.12;     // last resort only
const DIP_MAX = 3.2;    // deepest underpass dip
const RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, motorway_link: 6, trunk_link: 5, primary_link: 4, secondary_link: 3, tertiary_link: 2 };
const elevatable = (e) => e.road.lvl >= 1 || /_link$/.test(e.road.cls);
const waterBridgeEdges = new Set(bridges.map((b) => b.e));
const edgeLen = new Map(edges.map((e) => [e, plLength(e.pts)]));
const gradeX = [];
{
  const main = edges.filter((e) => e.road.cls !== 'service');
  const bxs = main.map((e) => { const b = bboxOf(e.pts); return b; });
  for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) {
    const A = bxs[i], Bq = bxs[j];
    if (A.x1 < Bq.x0 || Bq.x1 < A.x0 || A.z1 < Bq.z0 || Bq.z1 < A.z0) continue;
    const e1 = main[i], e2 = main[j];
    if (e1.a === e2.a || e1.a === e2.b || e1.b === e2.a || e1.b === e2.b) continue;
    let s1 = 0;
    for (let p = 1; p < e1.pts.length; p++) {
      const [ax, az] = e1.pts[p - 1], [bx, bz] = e1.pts[p];
      const l1 = Math.hypot(bx - ax, bz - az);
      let s2 = 0;
      for (let q = 1; q < e2.pts.length; q++) {
        const [cx, cz] = e2.pts[q - 1], [dx, dz] = e2.pts[q];
        const l2 = Math.hypot(dx - cx, dz - cz);
        const d1x = bx - ax, d1z = bz - az, d2x = dx - cx, d2z = dz - cz, den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) > 1e-9) {
          const t = ((cx - ax) * d2z - (cz - az) * d2x) / den, u = ((cx - ax) * d1z - (cz - az) * d1x) / den;
          if (t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99) {
            const key = (e) => [e.road.lvl, e.road.layer, e.road.bridge, RANK[e.road.cls] ?? 1];
            const k1 = key(e1), k2 = key(e2);
            let up = 0;
            for (let k = 0; k < 4 && !up; k++) up = Math.sign(k1[k] - k2[k]);
            const [U, Lo, sU, sL] = up >= 0 ? [e1, e2, s1 + l1 * t, s2 + l2 * u] : [e2, e1, s2 + l2 * u, s1 + l1 * t];
            gradeX.push({ upper: U, lower: Lo, sU, sL, x: ax + d1x * t, z: az + d1z * t });
          }
        }
        s2 += l2;
      }
      s1 += l1;
    }
  }
}
// a dive's tunnel runs on beneath the avenue: it counts as a crossing (with no street below to dip), so the
// avenue keeps its full deck over the tunnel mouth
for (const dr of diveRamps) {
  if (!dr.under) continue;
  const [[ax, az], [bx, bz]] = dr.under, d1x = bx - ax, d1z = bz - az;
  for (const e of edges) {
    if (e.road.cls === 'service' || dr.road === e.road) continue;
    let s2 = 0;
    for (let q = 1; q < e.pts.length; q++) {
      const [cx, cz] = e.pts[q - 1], [dx, dz] = e.pts[q], d2x = dx - cx, d2z = dz - cz, l2 = Math.hypot(d2x, d2z), den = d1x * d2z - d1z * d2x;
      if (Math.abs(den) > 1e-9) {
        const t = ((cx - ax) * d2z - (cz - az) * d2x) / den, u = ((cx - ax) * d1z - (cz - az) * d1x) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) gradeX.push({ upper: e, lower: null, sU: s2 + l2 * u, sL: 0, x: ax + d1x * t, z: az + d1z * t });
      }
      s2 += l2;
    }
  }
}
for (const h of HOLD) {
  const [x0, x1, z0, z1] = h.box;
  for (const e of edges) {
    if ((h.way ? e.road.id !== h.way : e.road.name !== h.name) || e.road.cls === 'service') continue;
    const L = edgeLen.get(e);
    for (let s = 0; s <= L; s += 6) {
      const [x, z] = plSample(e.pts, s);
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) gradeX.push({ upper: e, lower: null, sU: s, sL: 0, x, z });
    }
  }
}
for (const c of gradeX) {
  const lid = c.upper && c.lower && LIDS.find((l) => c.upper.road.name === l.upper && c.lower.road.name === l.lower);
  if (lid) Object.assign(c, { lid: lid.y, half: c.lower.road.w / 2 + 1.5, need: CLEAR - lid.y, dmax: CLEAR - lid.y });
}
const dipCfg = (e) => DIPS.find((h) => e.road.name === h.name && e.pts.some(([x, z]) => x > h.box[0] - 120 && x < h.box[1] + 120 && z > h.box[2] - 120 && z < h.box[3] + 120));
for (const h of DIPS) {
  const [x0, x1, z0, z1] = h.box;
  for (const e of edges) {
    if (e.road.name !== h.name || e.road.cls === 'service') continue;
    const L = edgeLen.get(e);
    for (let s = 0; s <= L; s += 4) {
      const [x, z] = plSample(e.pts, s);
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) gradeX.push({ upper: null, lower: e, sU: 0, sL: s, x, z, need: h.depth, dmax: h.depth, grade: h.grade });
    }
  }
}
// pinned at street grade: real junctions with at-grade streets. OSM tags only the structure itself as a
// bridge, so where a viaduct simply carries on as the same road (a plain two-way node) its approach ramp may
// run on down that road — the embankment beyond the bridge way, as in the real city.
const pinned = new Uint8Array(gNodes.length);
{
  const deg = new Array(gNodes.length).fill(0), sig = (n) => !!gNodes[n].signal;
  for (const e of edges) { deg[e.a]++; deg[e.b]++; }
  for (const e of edges) {
    if (elevatable(e)) continue;
    for (const n of [e.a, e.b]) if (deg[n] >= 3 || sig(n)) pinned[n] = 1;
  }
}
// river spans stay on their bascule decks (at grade): the deck may only rise before / after the water
const wetRanges = new Map();
for (const b of bridges) (wetRanges.get(b.e) ?? wetRanges.set(b.e, []).get(b.e)).push([b.s0, b.s1]);
const wetDist = (e, s) => (wetRanges.get(e) ?? []).reduce((m, [a, b]) => Math.min(m, s < a ? a - s : s > b ? s - b : 0), Infinity);
// (map-edge nodes are free: a viaduct simply runs on off the edge of the diorama)
const edgeIdx = new Map(edges.map((e, i) => [e, i]));
const sampleN = (e) => Math.max(2, Math.ceil(edgeLen.get(e) / 4));
const profAt = (ys, L, s) => {
  if (!ys) return 0;
  const n = ys.length - 1, f = Math.max(0, Math.min(n, (s / L) * n)), i = Math.min(n - 1, Math.floor(f));
  return ys[i] + (ys[i + 1] - ys[i]) * (f - i);
};
/**
 * Deck profiles for crossing targets T(c), ramps clamped to `steep`, standing on `base` (≤ 0: the street
 * level, which may itself be sunk in an underpass). Returns Map(edge → ys) + nodeH (absolute heights).
 */
function upProfiles(T, steep, base = () => null, nodeBase = () => 0, final = false) {
  let nodeH;
  const adj = gNodes.map(() => []);
  for (const e of edges) { adj[e.a].push([e, e.b]); adj[e.b].push([e, e.a]); } // ramps may run on through plain continuations
  // pseudo-crossings: a river span with one approach already high stays high (the Outer Drive Bridge) and
  // the other approach ramps up to it at the normal grade, rather than the deck diving onto a bascule
  const extra = [];
  const upsOf = (e) => [...gradeX.filter((c) => c.upper === e).map((c) => ({ s: c.sU, T: T(c), half: c.half ?? 0 })), ...extra.filter((x) => x.e === e)];
  const lowWet = new Map(); // edge → [first low span's start, last one's end] (final pass)
  const rawFn = (e) => {
    const L = edgeLen.get(e), hA = nodeH[e.a], hB = nodeH[e.b];
    const ups = upsOf(e), downs = gradeX.filter((c) => c.lower === e).map((c) => c.sL);
    const b = base(e); // floor profile (≤ 0) or null for plain grade
    const floorAt = (s) => (b ? profAt(b, L, s) : 0);
    // the line between the end nodes the deck never drops below — across a low river span it comes down to the
    // deck and back up on the far side (a straight line from node to node humped the Drive up between the Outer
    // Drive Bridge and the Ogden Slip)
    const wet = lowWet.get(e);
    const lin = wet ? (s) => (s < wet[0] ? hA * (1 - s / wet[0]) : s > wet[1] ? hB * ((s - wet[1]) / (L - wet[1] || 1)) : 0) : (s) => hA + (hB - hA) * (s / L);
    const raw = (s) => {
      const f = floorAt(s);
      let y = Math.max(f, lin(s));
      for (const c of ups) y = Math.max(y, c.T - GRADE * Math.max(0, Math.abs(s - c.s) - (c.half ?? 0))); // (a lid stays flat over the street below)
      y = Math.min(y, hA + steep * s, hB + steep * (L - s)); // always lands on its end nodes
      for (const sc of downs) y = Math.min(y, floorAt(sc) + steep * Math.abs(s - sc)); // never over its own underpass
      return Math.max(f, y);
    };
    return { raw, floorAt, ups, hA, hB, L };
  };
  for (let pass = 0; pass < 2; pass++) {
    nodeH = Float64Array.from(gNodes, (_, i) => nodeBase(i));
    const queue = [];
    const seed = (n, h) => { if (!pinned[n] && h > nodeH[n]) { nodeH[n] = h; queue.push(n); } };
    for (const c of gradeX) {
      if (!c.upper) continue;
      seed(c.upper.a, T(c) - GRADE * Math.max(0, c.sU - (c.half ?? 0)));
      seed(c.upper.b, T(c) - GRADE * Math.max(0, edgeLen.get(c.upper) - c.sU - (c.half ?? 0)));
    }
    for (const x of extra) { seed(x.e.a, x.T - GRADE * x.s); seed(x.e.b, x.T - GRADE * (edgeLen.get(x.e) - x.s)); }
    while (queue.length) {
      queue.sort((a, b) => nodeH[a] - nodeH[b]);
      const n = queue.pop();
      for (const [e, m] of adj[n]) seed(m, nodeH[n] - GRADE * edgeLen.get(e));
    }
    if (pass > 0) break;
    for (const [e, ranges] of wetRanges) {
      if (!/^(motorway|trunk)/.test(e.road.cls)) continue;
      const { raw } = rawFn(e);
      for (const [a, b] of ranges) {
        const ra = raw(a), rb = raw(b), H = Math.max(ra, rb);
        if (H > 3 && Math.min(ra, rb) < H - 0.3) extra.push({ e, s: a, T: H }, { e, s: b, T: H });
      }
    }
    if (!extra.length) break;
  }
  // A deck comes down onto a low river span at most at `spanG` — the real-viaduct ceiling on the Drive / motorways (a
  // 12 % kink at speed off the Outer Drive Bridge read as broken), `steep` on city streets — and the nodes either side
  // are held to the same limit, so the next edge starts where this one ends (a node left above the clamp used to put
  // a step in the deck there).
  const spanG = (e) => (/^(motorway|trunk)/.test(e.road.cls) ? Math.min(steep, MAX_GRADE) : steep);
  if (final) for (const [e, ranges] of wetRanges) {
    const { raw } = rawFn(e), L = edgeLen.get(e), G = spanG(e);
    for (const [a, b] of ranges) {
      if (Math.min(raw(a), raw(b)) > 3) continue; // (a high bridge: no clamp)
      const w = lowWet.get(e);
      lowWet.set(e, w ? [Math.min(w[0], a), Math.max(w[1], b)] : [a, b]);
      for (const [n, cap] of [[e.a, G * a], [e.b, G * (L - b)]]) {
        const h = Math.max(nodeBase(n), Math.min(nodeH[n], cap));
        if (h < nodeH[n] - 0.01) console.log(`    bridge approach: node at ${gNodes[n].x.toFixed(0)},${gNodes[n].z.toFixed(0)} held to ${h.toFixed(2)} m (was ${nodeH[n].toFixed(2)}) beside the ${e.road.name || e.road.cls} span`);
        nodeH[n] = h;
      }
    }
  }
  const out = new Map();
  for (const e of edges) {
    const { raw, floorAt, ups, hA, hB, L } = rawFn(e);
    if (!ups.length && hA <= 0.05 && hB <= 0.05) continue;
    // a river / slip span between two raised stretches becomes a high bridge (flat at the lower of the two
    // ends) instead of dipping down to the water; otherwise the road comes down onto the bascule deck
    const spans = (wetRanges.get(e) ?? []).map(([a, b2]) => {
      const H = Math.min(raw(a), raw(b2));
      const br = bridges.find((q) => q.e === e && q.s0 === a && q.s1 === b2);
      if (final && H > 3 && br) br.h = H;
      return { a, b: b2, H: H > 3 ? H : 0 };
    });
    const n = sampleN(e), ys = [];
    for (let k = 0; k <= n; k++) {
      const s = (L * k) / n;
      let y = raw(s);
      for (const sp of spans) {
        const dist = s < sp.a ? sp.a - s : s > sp.b ? s - sp.b : 0;
        y = sp.H ? (dist === 0 ? sp.H : y) : Math.min(y, (final ? spanG(e) : steep) * dist);
      }
      ys.push(Math.max(floorAt(s), y));
    }
    out.set(e, ys);
  }
  return { out, nodeH };
}
// 1) the deck alone, at real-world grades
const up1 = upProfiles((c) => c.lid ?? CLEAR, MAX_GRADE).out;
const reach1 = new Map(gradeX.map((c) => [c, profAt(up1.get(c.upper), edgeLen.get(c.upper), c.sU)]));
// 2) the street below dips for what's left: plain at-grade streets away from the river and its bridges.
//    A dip may carry through a junction when every street meeting there can sink with it (ramps then
//    simply start from the lower level) — the way Grand, Illinois and Randolph drop beneath the Drive.
const bridgeEnds = bridges.flatMap((b) => [b.pts?.[0], b.pts?.[b.pts.length - 1]]).filter(Boolean);
const dippable = (e) => !elevatable(e) && !wetRanges.has(e) && !e.road.bridge && e.road.lvl === 0 &&
  !e.pts.some(([x, z]) => bridgeEnds.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 30));
const nodeEdges = gNodes.map(() => []);
for (const e of edges) { nodeEdges[e.a].push(e); nodeEdges[e.b].push(e); }
const dipFree = Uint8Array.from(gNodes, (_, n) => (nodeEdges[n].length && nodeEdges[n].every((e) => dippable(e) || elevatable(e)) && nodeEdges[n].some(dippable) &&
  !(nodeEdges[n].length >= 3 && nodeEdges[n].some(dipCfg)) ? 1 : 0)); // (a DIPS street's junctions stay at grade)
const dipGrade = (e) => dipCfg(e)?.grade;
const nodeClr = Float64Array.from(gNodes, (_, n) => Math.max(0, ...nodeEdges[n].map((e) => e.road.w / 2 + 2.5)));
const need = new Map(gradeX.map((c) => [c, c.need ?? Math.max(0, CLEAR - reach1.get(c))]));
const nodeD = new Float64Array(gNodes.length);
{
  const adj = gNodes.map(() => []);
  for (const e of edges) if (dippable(e)) { adj[e.a].push([e, e.b]); adj[e.b].push([e, e.a]); }
  const queue = [];
  const seed = (n, d) => { if (dipFree[n] && d > nodeD[n]) { nodeD[n] = d; queue.push(n); } };
  for (const c of gradeX) {
    if (need.get(c) < 0.2 || !c.lower || !dippable(c.lower)) continue;
    const D = Math.min(c.dmax ?? DIP_MAX, need.get(c)), g = c.grade ?? GRADE;
    seed(c.lower.a, D - g * c.sL);
    seed(c.lower.b, D - g * (edgeLen.get(c.lower) - c.sL));
  }
  while (queue.length) {
    queue.sort((a, b) => nodeD[a] - nodeD[b]);
    const n = queue.pop();
    for (const [e, m] of adj[n]) seed(m, nodeD[n] - (dipGrade(e) ?? GRADE) * edgeLen.get(e));
  }
}
const dips = new Map(); // edge → depth profile (≥ 0)
for (const e of edges) {
  const L = edgeLen.get(e), dA = nodeD[e.a], dB = nodeD[e.b];
  const lows = dippable(e) ? gradeX.filter((c) => c.lower === e && need.get(c) >= 0.2) : [];
  if (!lows.length && dA <= 0.05 && dB <= 0.05) continue;
  const cA = dipFree[e.a] ? 0 : nodeClr[e.a], cB = dipFree[e.b] ? 0 : nodeClr[e.b];
  const n = sampleN(e), ys = [];
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    let d;
    if (dippable(e)) {
      d = Math.max(0, dA + (dB - dA) * (s / L));
      for (const c of lows) d = Math.max(d, Math.min(c.dmax ?? DIP_MAX, need.get(c)) - (c.grade ?? GRADE) * Math.abs(s - c.sL));
      const G = dipGrade(e) ?? MAX_GRADE;
      d = Math.min(d, dA + G * Math.max(0, s - cA), dB + G * Math.max(0, L - s - cB));
    } else d = Math.max(0, dA - MAX_GRADE * s, dB - MAX_GRADE * (L - s)); // a ramp climbing out of a sunk junction
    ys.push(Math.max(0, d));
  }
  if (Math.max(...ys) > 0.05) dips.set(e, ys);
}
const dipAt = (c) => profAt(dips.get(c.lower), edgeLen.get(c.lower), c.sL);
const gradeOf = (ys, L) => { let g = 0; for (let k = 1; k < ys.length; k++) g = Math.max(g, Math.abs(ys[k] - ys[k - 1]) / (L / (ys.length - 1))); return g; };
// 3) final decks, standing on the (possibly sunk) street level: whatever the dip didn't cover, steepening
//    only where both roads are boxed in
const baseOf = new Map([...dips].map(([e, ys]) => [e, ys.map((d) => -d)]));
const { out: up2, nodeH } = upProfiles((c) => c.lid ?? CLEAR - dipAt(c), STEEP, (e) => baseOf.get(e) ?? null, (n) => -nodeD[n], true);
if (argv.verbose || argv.grades) for (const c of gradeX) {
  if (!c.upper) continue;
  if (!c.lower) { console.log(`    ${(c.upper.road.name || c.upper.road.cls).padEnd(34)} held up (tunnel / upper level)  deck ${profAt(up2.get(c.upper), edgeLen.get(c.upper), c.sU).toFixed(1)} @ ${c.x.toFixed(0)},${c.z.toFixed(0)}`); continue; }
  const u = profAt(up2.get(c.upper), edgeLen.get(c.upper), c.sU), d = dipAt(c);
  const gu = up2.get(c.upper) ? gradeOf(up2.get(c.upper), edgeLen.get(c.upper)) : 0;
  console.log(`    ${(c.upper.road.name || c.upper.road.cls).padEnd(34)} over ${(c.lower.road.name || c.lower.road.cls).padEnd(28)} deck ${u.toFixed(1)} − dip ${d.toFixed(1)}  (deck grade ${(gu * 100).toFixed(1)} %, lower len ${edgeLen.get(c.lower).toFixed(0)} at ${c.sL.toFixed(0)}, ends free ${dipFree[c.lower.a]}/${dipFree[c.lower.b]}) @ ${c.x.toFixed(0)},${c.z.toFixed(0)}`);
}
if (argv.grades) for (const [e, ys] of up2) {
  const g = gradeOf(ys, edgeLen.get(e));
  if (g <= MAX_GRADE + 0.003) continue;
  const why = (n) => pinned[n] ? `pinned by ${nodeEdges[n].filter((q) => !elevatable(q)).map((q) => `${q.road.name || ''}(${q.road.cls}${q.road.lvl ? ' lvl' + q.road.lvl : ''}${dippable(q) ? '' : ' fixed'})`).join(',')} d=${nodeD[n].toFixed(1)}` : `free h=${nodeH[n].toFixed(1)}`;
  console.log(`  STEEP ${(e.road.name || e.road.cls).padEnd(30)} L=${edgeLen.get(e).toFixed(0)} g=${(g * 100).toFixed(1)}% max=${Math.max(...ys).toFixed(1)} A[${why(e.a)}] B[${why(e.b)}] @ ${e.pts[0].map(Math.round)}`);
}
let raisedEdges = 0, dippedEdges = 0, maxGrade = 0, steepRamps = 0;
const cuts = [];
const cutPieces = [];
for (const e of edges) {
  const u = up2.get(e), b = baseOf.get(e);
  if (!u && !b) continue;
  const L = edgeLen.get(e), n = (u ?? b).length - 1;
  const ys = [];
  for (let k = 0; k <= n; k++) ys.push(u ? u[k] : b[k]);
  const g = gradeOf(ys, L);
  maxGrade = Math.max(maxGrade, g);
  if (g > MAX_GRADE + 0.003) steepRamps++;
  if (Math.max(...ys) > 0.05) raisedEdges++;
  if (Math.min(...ys) < -0.05) {
    dippedEdges++;
    // carve the sunk stretch out of the ground (the trench floor + walls are drawn by the app)
    let s0 = null;
    for (let k = 0; k <= n + 1; k++) {
      const low = k <= n && ys[k] < -0.03;
      if (low && s0 === null) s0 = Math.max(0, k - 1);
      if (!low && s0 !== null) {
        const a = (L * s0) / n, b2 = (L * Math.min(n, k)) / n;
        const piece = plSub(e.pts, a, b2);
        if (piece.length >= 2) cutPieces.push({ pts: piece, half: e.road.w / 2 });
        s0 = null;
      }
    }
  }
  if (Math.max(...ys.map(Math.abs)) > 0.05) e.prof = ys.map((y) => Math.round(y * 100));
}
// sunk junctions: the whole intersection box goes down with its streets
const sunkNodes = [];
gNodes.forEach((g, i) => {
  if (nodeD[i] <= 0.05) return;
  const arms = nodeEdges[i];
  const hwMax = Math.max(...arms.map((e) => e.road.w / 2));
  const pts = [];
  for (const e of arms) {
    const P = e.a === i ? e.pts : e.pts.slice().reverse();
    const [bx, bz] = P[1], L = Math.hypot(bx - g.x, bz - g.z) || 1, ux = (bx - g.x) / L, uz = (bz - g.z) / L;
    const hw = e.road.w / 2, reach = Math.min(hwMax, L);
    for (const sd of [-1, 1]) pts.push([g.x + ux * reach - uz * hw * sd, g.z + uz * reach + ux * hw * sd]);
  }
  const hull = convexHull(pts);
  if (hull.length >= 3) { cuts.push({ outer: hull, holes: [] }); sunkNodes.push({ n: i, d: r1(nodeD[i]), ring: rp(hull) }); }
});
if (cutPieces.length) cuts.push(...bufferLines(cutPieces, EndType.etOpenButt));
const cutsUnion = cuts.length ? boolOp(ClipType.ctUnion, normPaths(cuts), null) : [];
cuts.length = 0;
cuts.push(...cutsUnion);
if (cuts.length) land = boolOp(ClipType.ctDifference, pathsOf(land), normPaths(cuts)).filter(bigEnough(50));

// --- the Metra Electric: a sunk three-track channel from Monroe St to the freight line (user spec) -----------
// The real tracks run in a cut below Grant Park; OSM's fan of main-line tracks is averaged into one centreline
// (smoothed, a function of z: the line runs north–south), the channel is carved out of the ground and the app
// lays three tracks in it, a tunnel mouth under Monroe St (into the underground Millennium Station) at its north
// end and a portal under the freight embankment at its south end. Streets cross it on bridge decks.
const METRA = { hw: 8.5, depth: 6.6, z0: 563 }; // half-width (3 tracks + side walkways / platforms), depth, start (Monroe's south curb)
/** x where a north–south polyline crosses z (null if it doesn't). */
const xAtZ = (pts, z) => {
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    if ((az - z) * (bz - z) <= 0 && az !== bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
  }
  return null;
};
/** A fan of north–south tracks averaged into one smooth centreline (x a function of z), sampled from za to zb. */
function meanLine(pieces, za, zb) {
  const raw = [];
  for (let z = za; z <= zb; z += 8) {
    const xs = pieces.map((p) => xAtZ(p, z)).filter((v) => v != null);
    if (xs.length) raw.push([z, xs.reduce((a, b) => a + b, 0) / xs.length]);
  }
  const smooth = raw.map(([z], i) => {
    let s = 0, n = 0;
    for (let k = -6; k <= 6; k++) if (raw[i + k]) { s += raw[i + k][1]; n++; }
    return [s / n, z];
  });
  return simplify(smooth, 0.25);
}
let metra = null, metraChannel = [];
if (metraPieces.length) {
  const xAt = xAtZ;
  const line = meanLine(metraPieces, METRA.z0 - 8, maxZ + 8);
  // from Monroe's curb to the south edge (the freight embankment covers the last 16 m), straight on past the
  // last sample if the tracks stopped short of it
  const [pa, pb] = line.slice(-2), xEnd = xAt(line, maxZ) ?? pb[0] + ((pb[0] - pa[0]) * (maxZ - pb[1])) / (pb[1] - pa[1] || 1);
  const pts = [[xAt(line, METRA.z0) ?? line[0][0], METRA.z0], ...line.filter(([, z]) => z > METRA.z0 + 0.5 && z < maxZ - 0.5), [xEnd, maxZ]];
  metra = { pts: rp(pts), hw: METRA.hw, depth: METRA.depth };
  metraChannel = bufferLines([{ pts: plSub(pts, 0, plLength(pts) - 15.5), half: METRA.hw }], EndType.etOpenButt);
  land = boolOp(ClipType.ctDifference, pathsOf(land), normPaths(metraChannel)).filter(bigEnough(50));
  console.log(`• Metra Electric: sunk channel ${Math.round(plLength(pts))} m long (${pts.length} pts, x ${r1(pts[0][0])} → ${r1(pts[pts.length - 1][0])}), ${METRA.hw * 2} m wide, ${METRA.depth} m deep`);
}
// --- Union Station's south side: a sunk four-track line from Polk St to Roosevelt Rd (user spec) ------------------
// The real approach fans out into a dozen tracks and the Amtrak / Metra yards; the model keeps four main tracks in
// a cut like the Metra Electric's, out of a tunnel mouth under Polk St (Union Station lies beyond: no tracks north
// of it) and into another under Roosevelt Rd. OSM's main lines south of Polk are averaged into one centreline,
// its two ends squared up to the streets (the headwalls stand along their curbs); the channel is carved out of
// the ground.
const UNION = { hw: 10.5, depth: 6.6, z0: 1527, z1: 2041, square: 16 }; // half-width (4 tracks + walkways), depth, Polk's south curb → Roosevelt's north curb
let unionCut = null, unionChannel = [];
if (unionPieces.length) {
  const line = meanLine(unionPieces, UNION.z0 - 8, UNION.z1 + 8);
  const { z0, z1, square: q } = UNION;
  const xa = xAtZ(line, z0 + q) ?? line[0][0], xb = xAtZ(line, z1 - q) ?? line[line.length - 1][0];
  const pts = [[xa, z0], [xa, z0 + q], ...line.filter(([, z]) => z > z0 + q + 8 && z < z1 - q - 8), [xb, z1 - q], [xb, z1]];
  unionCut = { pts: rp(pts), hw: UNION.hw, depth: UNION.depth };
  unionChannel = bufferLines([{ pts, half: UNION.hw }], EndType.etOpenButt);
  land = boolOp(ClipType.ctDifference, pathsOf(land), normPaths(unionChannel)).filter(bigEnough(50));
  console.log(`• Union Station south: sunk channel ${Math.round(plLength(pts))} m long (${pts.length} pts, x ${r1(xa)} → ${r1(xb)}), ${UNION.hw * 2} m wide, ${UNION.depth} m deep, tunnel mouths under Polk and Roosevelt`);
}
const inRailCut = (x, z) => metraChannel.some((p) => inPoly(x, z, p)) || unionChannel.some((p) => inPoly(x, z, p));
const shortfall = gradeX.filter((c) => c.upper && c.lower && profAt(up2.get(c.upper), edgeLen.get(c.upper), c.sU) + dipAt(c) < CLEAR - 0.3).length;
const sunkJunctions = sunkNodes.length;
console.log(`• levels: ${gradeX.length} grade-separated crossings → ${raisedEdges} raised deck segments + ${dippedEdges} underpass dips, ${sunkNodes.length} sunk junctions (max grade ${(maxGrade * 100).toFixed(1)} %, ${steepRamps} segments over ${Math.round(MAX_GRADE * 100)} %, ${shortfall} crossings short of full clearance); ${lowerWays.length} lower-level ways kept as hidden level −1`);

// where a street runs ≥ 4.1 m down in its trench, a building spanning it comes right down to the ground (a
// tunnel through it, not an open passage)
const deepZone = (() => {
  const lines = [];
  for (const e of edges) {
    if (!e.prof || Math.min(...e.prof) > -410) continue;
    const L = edgeLen.get(e), n = e.prof.length - 1;
    let a = null;
    for (let k = 0; k <= n + 1; k++) {
      const deep = k <= n && e.prof[k] <= -410;
      if (deep && a === null) a = k;
      if (!deep && a !== null) { lines.push({ pts: plSub(e.pts, (L * a) / n, (L * Math.min(n, k - 1)) / n), half: e.road.w / 2 + 25 }); a = null; }
    }
  }
  return lines.length ? bufferLines(lines, EndType.etOpenButt) : [];
})();

// --- blocks (raised sidewalks) = land − road buffers, curb corners rounded --------------------
const roadBuf = bufferLines(roads.filter((r) => !r.uturn && !r.butt).map((r) => ({ pts: r.pts, half: r.w / 2 })));
let blocks = boolOp(ClipType.ctDifference, pathsOf(land), pathsOf(roadBuf));
// (a carriageway flagged `butt` starts square off the street it leaves: no round end poking past that street's far kerb)
const buttBuf = bufferLines(roads.filter((r) => r.butt).map((r) => ({ pts: r.pts, half: r.w / 2 })), EndType.etOpenButt);
if (buttBuf.length) blocks = boolOp(ClipType.ctDifference, pathsOf(blocks), pathsOf(buttBuf));
// (a U-turn crossover is wider than the carriageways it joins: square ends, so it opens the median and no more)
const uturnBuf = bufferLines(roads.filter((r) => r.uturn).map((r) => ({ pts: r.pts, half: r.w / 2 })), EndType.etOpenButt);
if (uturnBuf.length) blocks = boolOp(ClipType.ctDifference, pathsOf(blocks), pathsOf(uturnBuf));
blocks = offsetPolys(offsetPolys(blocks, -1.5), 1.5).filter(bigEnough(25));

// --- beaches (user, 2026-12-12): Oak Street Beach in the bend of the shore north of Oak St, Ohio Street Beach round
// the cove between Lake Shore Drive and the Olive Park breakwater, and 12th Street Beach along Northerly Island's
// open-lake side. Each is a crescent of sand between two points on the real shore: its
// waterline is the lake's edge (`shore`), its back (`back`, paired point for point) a line up to `w` m inland —
// swelling from nothing at the ends, never within BEACH_CLEAR m of a road's edge — where the app stands a low
// concrete wall that keeps cars off the sand (beaches.js). The sand is cut out of the exported land, the sidewalk
// blocks (so no lawn, plaza, tree or building lands on it) and the lakefront railing.
const BEACH_SPECS = [
  { name: 'Oak Street Beach', from: [452, -1782], to: [236, -2018], w: 44 },
  { name: 'Ohio Street Beach', from: [1034, -846], to: [1214, -925], w: 32 },
  ...(CAMPUS ? [{ name: '12th Street Beach', from: [1731, 1578], to: [1744, 1885], w: 30 }] : []),
];
const BEACH_CLEAR = 9, BEACH_STEP = 3;
const beaches = [];
{
  const lakeRings = lake.flatMap((p) => [p.outer, ...p.holes]);
  const densify = (ring) => {
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    return out;
  };
  const surface = roads.filter((r) => r.lvl !== -1);
  const roadClear = (x, z) => surface.every((r) => segDist(x, z, r.pts) > r.w / 2 + BEACH_CLEAR);
  for (const spec of BEACH_SPECS) {
    // the stretch of the lake's edge between the two ends (the shorter way round its ring)
    let best = null;
    for (const ring of lakeRings) {
      const d = densify(ring);
      const nearest = (p) => d.reduce((acc, q, i) => { const dd = Math.hypot(q[0] - p[0], q[1] - p[1]); return dd < acc[1] ? [i, dd] : acc; }, [0, Infinity]);
      const [ia, da] = nearest(spec.from), [ib, db] = nearest(spec.to);
      if (!best || da + db < best.dd) best = { d, ia, ib, dd: da + db };
    }
    if (!best || best.dd > 40) { console.warn(`  (beach "${spec.name}": no shore near its ends — skipped)`); continue; }
    const { d, ia, ib } = best, n = d.length, fwd = (ib - ia + n) % n, bwd = (ia - ib + n) % n;
    const chain = Array.from({ length: Math.min(fwd, bwd) + 1 }, (_, k) => d[fwd <= bwd ? (ia + k) % n : (ia - k + n) % n]);
    const L = plLength(chain), m = Math.max(6, Math.round(L / BEACH_STEP));
    const shore = Array.from({ length: m + 1 }, (_, k) => plSample(chain, (L * k) / m));
    // inland normals from a smoothed tangent, turned to point away from the water
    const normals = shore.map((_, k) => {
      const a = shore[Math.max(0, k - 3)], b = shore[Math.min(m, k + 3)], tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / tl, (b[0] - a[0]) / tl];
    });
    const [mx, mz] = shore[m >> 1], [nx, nz] = normals[m >> 1];
    if (inWater(mx + nx * 4, mz + nz * 4)) for (const q of normals) { q[0] = -q[0]; q[1] = -q[1]; }
    // the width: a smooth swell, cut back short of the roads and of any other water
    let w = shore.map(([x, z], k) => {
      const t = k / m, swell = Math.sin(Math.PI * t) ** 0.7 * spec.w;
      let s = 0;
      while (s < swell && roadClear(x + normals[k][0] * (s + 1), z + normals[k][1] * (s + 1)) && !inWater(x + normals[k][0] * (s + 1), z + normals[k][1] * (s + 1))) s += 1;
      return k === 0 || k === m ? 0 : s;
    });
    for (let pass = 0; pass < 3; pass++) w = w.map((v, k) => (k === 0 || k === m ? 0 : Math.min(v, (w[k - 1] + 2 * v + w[k + 1]) / 4))); // (smoothed, never widened)
    const back = shore.map(([x, z], k) => [x + normals[k][0] * w[k], z + normals[k][1] * w[k]]);
    const poly = boolOp(ClipType.ctUnion, normPaths([{ outer: [...shore, ...back.slice().reverse()], holes: [] }]), null).filter(bigEnough(50));
    if (!poly.length) continue;
    beaches.push({ name: spec.name, shore: rp(shore), back: rp(back), poly });
    console.log(`• beach: ${spec.name} — ${Math.round(L)} m of shore, up to ${Math.max(...w)} m deep, ${Math.round(poly.reduce((a, p) => a + Math.abs(area(p.outer)), 0))} m²`);
  }
}
const beachPolys = beaches.flatMap((b) => b.poly);
if (beachPolys.length) blocks = boolOp(ClipType.ctDifference, pathsOf(blocks), normPaths(beachPolys)).filter(bigEnough(25));


// --- parks, lawns, plazas, park paths -------------------------------------------------------
const rooftop = (t) => Number(t.layer) > 0 || Number(t.level) > 0 || /roof/i.test(`${t.location ?? ''} ${t['garden:type'] ?? ''} ${t.name ?? ''}`);
// (the hand-made Museum Campus keeps its own layout: OSM's beds and lawns that land on it — the real campus's
// gardens, displaced by the move up to Balbo — go; the big parks that merely overlap it stay)
const onCampus = (f) => CAMPUS && Math.abs(area(f.outer)) < 20000 && (inCampusLand(...centroid(f.outer)) || f.outer.filter(([x, z]) => inCampusLand(x, z)).length >= f.outer.length * 0.3);
// (the flagship burger pavilion's block, Ohio to Ontario and LaSalle to Clark, is the 1950s drive-in's now — see the
// 'drive-in' landmark: the pavilion's beds and paved patches go with it, so the forecourt and the lot round it lie open)
const DRIVE_IN_BLOCK = { x0: -519, x1: -413, z0: -827, z1: -745 };
const inDriveInBlock = (f) => { const [x, z] = centroid(f.outer); return x > DRIVE_IN_BLOCK.x0 && x < DRIVE_IN_BLOCK.x1 && z > DRIVE_IN_BLOCK.z0 && z < DRIVE_IN_BLOCK.z1; };
const greenFeatures = featurePolys(
  (t) => (/^(park|garden)$/.test(t.leisure ?? '') || /^(grass|recreation_ground|meadow)$/.test(t.landuse ?? '')) && !rooftop(t)
).filter((f) => !onCampus(f) && !inDriveInBlock(f));
for (const p of CAMPUS_LAND) greenFeatures.push({ outer: p.outer, holes: [], tags: { leisure: 'park', name: p.name }, id: `campus-${p.name}` }); // the made land is parkland
// OSM leaves the old railway corridor out of Grant Park: now the Metra runs in its narrow channel, the lawns run
// right up to it from Jackson to Roosevelt (plazas left alone). Lawn only — it doesn't count as parkland for
// dropping small buildings (the station headhouses stay).
if (metra) {
  const band = bufferLines([{ pts: metra.pts.filter(([, z]) => z > 600), half: 130 }], EndType.etOpenButt); // (cut to Jackson → Roosevelt by the box)
  let fill = boolOp(ClipType.ctIntersection, normPaths(band), normPaths([{ outer: [[176, 835], [466, 835], [466, 2045], [176, 2045]], holes: [] }]));
  const squares = featurePolys((t) => t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes'));
  if (squares.length) fill = boolOp(ClipType.ctDifference, pathsOf(fill), normPaths(squares));
  for (const p of fill) greenFeatures.push({ outer: p.outer, holes: p.holes, tags: { leisure: 'park', name: 'Grant Park' }, id: 'metra-lawn', lawnOnly: true });
}
// DuSable Park (user, 2026-12-17): the peninsula between the river mouth, the lake, the Ogden Slip and the Drive is
// a lawn (OSM leaves it bare paving) inside a paved promenade along its seawall and the Drive's sidewalk. Lawn only
// — as parkland it would drop its one OSM shed before that shed's turn on the height dice, moving ~470 other
// buildings' heights; the shed goes after its draw instead (PARK_GONE). Its ground is levelled (map.flats).
const DUSABLE_AT = [1085, -420];
const dusableBlock = blocks.find((b) => inPoly(DUSABLE_AT[0], DUSABLE_AT[1], b));
if (dusableBlock) for (const p of offsetPolys([dusableBlock], -5).filter(bigEnough(400))) greenFeatures.push({ outer: p.outer, holes: p.holes, tags: { leisure: 'park', name: 'DuSable Park' }, id: 'dusable-park', lawnOnly: true });
else console.warn('  ! DuSable Park: no sidewalk block on the peninsula');
// Roosevelt Rd at the Drive (user, 2026-12-22: "make the area look more natural"): south of Roosevelt, where the real Drive
// carries on south, OSM's Grant Park stops at the old kerb and left a wedge of bare paving down to the freight wall. The
// campus lawn runs on over it in one sweep, either side of the road in to the stadium lot (no edging line across the
// turf where it met Grant Park's), out to a footpath beside the lawn and beds at the corner. Lawn only (as DuSable).
if (CAMPUS) greenFeatures.push({ outer: [[583, 2030], [700, 2030], [700, 2100], [561, 2100], [564, 2085], [570, 2072], [577, 2064], [583, 2052]], holes: [], tags: { leisure: 'park', name: 'Museum Campus' }, id: 'roosevelt-lawn', lawnOnly: true });
const byName = new Map();
for (const f of greenFeatures) {
  const k = f.tags.leisure === 'park' && f.tags.name ? f.tags.name : '';
  if (!byName.has(k)) byName.set(k, []);
  byName.get(k).push(f);
}
const parks = []; // lawn surfaces, clipped to the sidewalk blocks (roads cut through parks)
const parkAreas = []; // named park outlines, for building exclusion + HUD names
for (const [name, feats] of byName) {
  const union = boolOp(ClipType.ctIntersection, normPaths(feats), BBOX_PATHS);
  if (name) parkAreas.push(...union.map((p) => ({ ...p, name })));
  for (const p of boolOp(ClipType.ctIntersection, pathsOf(union), pathsOf(blocks)).flatMap((q) => offsetPolys([q], -1.2)).filter(bigEnough(40)))
    parks.push({ ...p, name });
}
/** The campus lawn is one sweep of turf: the Grant Park lawns OSM runs on into it (the old Drive's line, the old
 *  shore) stop at its edge instead of drawing their kerbs across it — cut from the finished (framed) lawns, so
 *  the two meet edge to edge with no framing walk between. */
function clipToCampusLawn(lawns) {
  if (!CAMPUS) return lawns;
  const campusNames = new Set(CAMPUS_LAND.map((p) => p.name)), campusLawn = lawns.filter((p) => campusNames.has(p.name));
  const out = [];
  for (const p of lawns) {
    if (campusNames.has(p.name) || !campusLawn.some((c) => p.outer.some(([x, z]) => inRing(x, z, c.outer)) || c.outer.some(([x, z]) => inRing(x, z, p.outer)))) { out.push(p); continue; }
    for (const q of boolOp(ClipType.ctDifference, pathsOf([p]), pathsOf(campusLawn)).filter(bigEnough(40))) out.push({ ...q, name: p.name });
  }
  return out;
}
const parkland = boolOp(ClipType.ctUnion, normPaths(greenFeatures.filter((f) => !f.lawnOnly && (f.tags.leisure === 'park' || /^(grass|recreation_ground|meadow)$/.test(f.tags.landuse ?? '')))), null);
const parklandBoxes = parkland.map((p) => bboxOf(p.outer));
const inParkland = (x, z) => parkland.some((p, i) => {
  const b = parklandBoxes[i];
  return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && inPoly(x, z, p);
});
const plazaFeatures = featurePolys((t) => t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes')).filter((f) => !inDriveInBlock(f));
let plazas = boolOp(ClipType.ctIntersection, normPaths(plazaFeatures), pathsOf(blocks)).filter(bigEnough(30));
// (nor OSM's paved paths: the campus walks are hand-laid — Grant Park's lakefront path stops at the forecourt,
// where museum-campus.js carries the trail on)
if (CAMPUS_LAND.length) plazas = boolOp(ClipType.ctDifference, pathsOf(plazas), normPaths(CAMPUS_LAND)).filter(bigEnough(30));
const parkPaths = [];
/** Open polylines minus polygons (Clipper open-path difference). */
function linesOutside(lines, polys) {
  if (!lines.length) return [];
  const c = new Clipper();
  for (const l of lines) c.AddPath(toPath(l), PolyType.ptSubject, false);
  c.AddPaths(normPaths(polys), PolyType.ptClip, true);
  const tree = new PolyTree();
  c.Execute(ClipType.ctDifference, tree, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return Clipper.OpenPathsFromPolyTree(tree).map(fromPath);
}
const carriageway = bufferLines(roads.filter((r) => r.cls !== 'service').map((r) => ({ pts: r.pts, half: r.w / 2 - 0.3 })));
let pathsClipped = 0;
for (const fp of footpaths) {
  const [mx, mz] = plSample(fp.pts, plLength(fp.pts) / 2);
  if (!inBounds(mx, mz) || !parks.some((p) => inPoly(mx, mz, p))) continue;
  for (const piece of clipPolyline(fp.pts)) {
    const kept = linesOutside([piece.pts], carriageway).filter((q) => plLength(q) > 1.5);
    if (kept.length !== 1 || Math.abs(plLength(kept[0]) - plLength(piece.pts)) > 0.5) pathsClipped++;
    for (const q of kept) {
      const [qx, qz] = plSample(q, plLength(q) / 2);
      if (!parks.some((p) => inPoly(qx, qz, p)) && !plazas.some((p) => inPoly(qx, qz, p))) continue; // scraps in medians etc.
      parkPaths.push({ pts: rp(simplify(q, 0.3)), w: fp.w });
    }
  }
}
console.log(`• park paths: ${pathsClipped} trimmed where they would have crossed a carriageway`);
console.log(`• sidewalk blocks: ${blocks.length}; lawns: ${parks.length} (${parkAreas.length} named park areas); plazas: ${plazas.length}; park paths: ${parkPaths.length}`);

// --- riverbank / lakefront railings with gaps where bridges land ----------------------------
const bridgeCut = bufferLines(bridges.map((b) => ({ pts: plSub(b.e.pts, Math.max(0, b.s0 - 3), b.s1 + 3), half: b.e.road.w / 2 + 4 })));
let railings = boolOp(ClipType.ctDifference, pathsOf(offsetPolys(water, 0.9)), pathsOf(water));
railings = boolOp(ClipType.ctIntersection, pathsOf(railings), pathsOf(land));
railings = boolOp(ClipType.ctDifference, pathsOf(railings), pathsOf(bridgeCut)).filter(bigEnough(1.5));
// (the beaches run down to the water: no railing along their sand — their back wall keeps cars out instead)
if (beachPolys.length) railings = boolOp(ClipType.ctDifference, pathsOf(railings), pathsOf(offsetPolys(beachPolys, 0.3))).filter(bigEnough(1.5));

// --- bridge clearance: decks (+ walkways, trusses, the slot between twin decks) and ~60 m of every
// approach road stay free of buildings (e.g. the Outer Drive Bridge's "Bridge Powerhouse" blocks)
const approachLines = [];
for (const b of bridges) {
  for (const n of [b.e.a, b.e.b]) for (const f of edges) {
    if (f === b.e || (f.a !== n && f.b !== n) || f.road.cls === 'service') continue;
    const pts = f.a === n ? f.pts : f.pts.slice().reverse();
    approachLines.push({ pts: plSub(pts, 0, Math.min(60, plLength(pts))), half: f.road.w / 2 + 1 });
  }
}
const bridgeClear = bufferLines([...bridges.map((b) => ({ pts: b.pts, half: b.e.road.w / 2 + 4.5 })), ...approachLines]);
// every drivable street corridor (minus a 0.3 m tolerance for estimated widths): no building inside it
const roadClearPaths = pathsOf(bufferLines(roads.filter((r) => r.cls !== 'service').map((r) => ({ pts: r.pts, half: Math.max(1, r.w / 2 - 0.3) }))));
const roadStats = { trimmed: 0, dropped: 0, area: 0 };
function clearOfRoads(poly) {
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), roadClearPaths).filter(bigEnough(12));
  const A0 = Math.abs(area(poly.outer)), A1 = rest.reduce((s, p) => s + Math.abs(area(p.outer)), 0);
  if (A0 - A1 < 1) return null;
  roadStats.area += A0 - A1;
  if (A1 < A0 * 0.3) { roadStats.dropped++; return []; }
  roadStats.trimmed++;
  return rest;
}
// ...and every alley / service road at grade (ALLEYS above): its whole width, square at a dead end (no notch into the
// wall it stops at), round where it meets another road. Ground footprints are trimmed back out of it — an open-air
// slot where a through-alley ran under a building — and their building:parts with them (clearOfAlleys / partsWithin).
const alleyClear = (() => {
  const own = roads.filter((r) => r.cls === 'service' && !r.bridge && !r.layer);
  if (!own.length) return [];
  const uses = new Map();
  for (const r of roads) for (const id of new Set(r.ids)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const joints = own.flatMap((r) => [0, r.pts.length - 1].filter((i) => (uses.get(r.ids[i]) ?? 0) >= 2).map((i) => ({ pts: [r.pts[i], [r.pts[i][0] + 0.01, r.pts[i][1]]], half: r.w / 2 })));
  return boolOp(ClipType.ctUnion, normPaths([...bufferLines(own.map((r) => ({ pts: r.pts, half: r.w / 2 })), EndType.etOpenButt), ...(joints.length ? bufferLines(joints) : [])]), null);
})();
const alleyBoxes = alleyClear.map((p) => bboxOf(p.outer));
const alleysOver = (poly) => {
  const b = bboxOf(poly.outer);
  return alleyClear.filter((_, i) => alleyBoxes[i].x1 >= b.x0 && alleyBoxes[i].x0 <= b.x1 && alleyBoxes[i].z1 >= b.z0 && alleyBoxes[i].z0 <= b.z1);
};
const polyArea = (p) => Math.abs(area(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(area(h)), 0);
const perimeter = (ring) => ring.reduce((s, p, i) => s + Math.hypot(p[0] - ring[(i + 1) % ring.length][0], p[1] - ring[(i + 1) % ring.length][1]), 0);
const notSliver = (p) => (2 * polyArea(p)) / perimeter(p.outer) >= 1; // (≈ its width: a strip under 1 m wide left along an alley goes)
const alleyStats = { trimmed: 0, dropped: 0, area: 0, slots: 0, parts: 0 };
/** A footprint minus the service roads; null when none reaches it (nothing to do), [] when hardly anything is left. */
function clearOfAlleys(poly) {
  const near = alleysOver(poly);
  if (!near.length) return null;
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), normPaths(near)).filter(bigEnough(12)).filter(notSliver);
  const A0 = polyArea(poly), A1 = rest.reduce((s, p) => s + polyArea(p), 0);
  if (A0 - A1 < 0.5) return null;
  alleyStats.area += A0 - A1;
  if (A1 < A0 * 0.3) { alleyStats.dropped++; return []; }
  alleyStats.trimmed++;
  if (rest.length > 1) alleyStats.slots++;
  return rest;
}
/** A collider footprint (a building:part's) minus the service roads, kept whole when they only graze it. */
const partClearOfAlleys = (poly) => {
  const near = alleysOver(poly);
  if (!near.length) return [poly];
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), normPaths(near)).filter(bigEnough(1));
  return polyArea(poly) - rest.reduce((s, p) => s + polyArea(p), 0) < 0.5 ? [poly] : rest;
};
/** The building:parts that stand on one trimmed piece of their building, cut to it (raised ones too: no tunnel). */
const partsWithin = (list, piece) => list.flatMap((p) =>
  boolOp(ClipType.ctIntersection, normPaths([{ outer: p.o, holes: p.h ?? [] }]), normPaths([piece])).filter(bigEnough(4)).filter(notSliver).map((q) => ({
    o: rp(q.outer), ...(q.holes.length ? { h: q.holes.map(rp) } : {}), H: p.H, ...(p.m ? { m: p.m } : {}), ...(p.roof ? { roof: p.roof } : {}), ...(p.c ? { c: p.c } : {}),
  })));
const bridgeClearPaths = pathsOf(bridgeClear);
const bridgeStats = { trimmed: 0, dropped: 0 };
function clearOfBridges(poly) {
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), bridgeClearPaths).filter(bigEnough(12));
  const A0 = Math.abs(area(poly.outer)), A1 = rest.reduce((s, p) => s + Math.abs(area(p.outer)), 0);
  if (A0 - A1 < 0.5) return null;
  if (A1 < A0 * 0.3) { bridgeStats.dropped++; return []; }
  bridgeStats.trimmed++;
  return rest;
}

// --- buildings: outlines + building:part massing ---------------------------------------------
const HEROES = {
  willis: { re: /^(willis|sears) tower$/i, at: proj(-87.635915, 41.878876), size: 68.6 },
  marina: { re: /marina city/i, fallback: [proj(-87.62927, 41.88807), proj(-87.62875, 41.88801)] },
};
const SKIP = new Set(['roof', 'no', 'canopy', 'carport', 'construction_site', 'bridge']);
const ROOFS = new Set(['pyramidal', 'hipped', 'gabled', 'dome', 'onion', 'cone', 'round', 'mansard']);
const orphanable = () => false; // parts are judged after attachment
function massing(t, A) {
  const lv = parseFloat(t['building:levels']);
  let H = parseLen(t.height);
  if (!(H > 0) && lv > 0) H = lv * 3.8 + 1;
  if (H > 0 && lv > 0 && H < lv * 2) H = lv * 3.8 + 1; // tagged height far below the floor count → mapping slip
  let m = parseLen(t.min_height);
  const minLv = parseFloat(t['building:min_level']);
  if (!(m > 0) && minLv > 0) m = minLv * 3.8;
  const shape = (t['roof:shape'] ?? '').toLowerCase();
  let roof = null;
  if (ROOFS.has(shape) && H > 0) {
    const rh = parseLen(t['roof:height']) ?? (parseFloat(t['roof:levels']) > 0 ? parseFloat(t['roof:levels']) * 3 : Math.min(Math.sqrt(A) * 0.35, H * 0.3));
    const h = Math.min(rh, H - (m || 0) - 1);
    if (h > 0.5) roof = { shape: /dome|onion|round/.test(shape) ? 'dome' : 'pyramid', h: r1(h) };
  }
  return { H: H > 0 ? H : null, m: m > 0 ? m : 0, roof };
}
// Street furniture & transit boxes (bus shelters, kiosks, booths, subway/elevator headhouses, utility
// cabinets, L platform shelters mapped at street level) and tiny slivers never become buildings or colliders.
const FURNITURE_BUILDING = new Set(['kiosk', 'shelter', 'booth', 'security_booth', 'toilets', 'transportation', 'elevator', 'stairs', 'entrance', 'ticket_booth', 'hut', 'cabin', 'gatehouse', 'guardhouse', 'shed', 'bus_stop']);
const FURNITURE_AMENITY = new Set(['shelter', 'toilets', 'atm', 'telephone', 'vending_machine', 'bicycle_parking', 'bicycle_rental', 'parking_entrance', 'ticket_validator', 'post_box', 'kiosk', 'bench', 'waste_basket']);
const MIN_BUILDING_AREA = 45, MIN_BUILDING_SIDE = 3.5;
const furnitureDrops = {};
function furnitureReason(t, A, minSide) {
  if ((t.tourism === 'artwork' || t.historic || t.memorial) && A >= 12) return null; // public art / monuments stay
  if (t.shelter_type || t.highway === 'bus_stop' || t.highway === 'elevator' || /^(platform|stop_position)$/.test(t.public_transport ?? '') ||
      /^(subway_entrance|train_station_entrance|platform|signal_box)$/.test(t.railway ?? '')) return 'transit stop / shelter / entrance';
  if ((t.building === 'train_station' || t.public_transport === 'station') && A < 600) return 'L platform shelter';
  if (FURNITURE_AMENITY.has(t.amenity) || t.shop === 'kiosk' || FURNITURE_BUILDING.has(t.building)) return 'kiosk / booth / street furniture';
  if (t.building === 'service' && A < 80) return 'utility cabinet';
  if (A < MIN_BUILDING_AREA) return `tiny (< ${MIN_BUILDING_AREA} m²)`;
  if (minSide < MIN_BUILDING_SIDE) return `sliver (< ${MIN_BUILDING_SIDE} m wide)`;
  return null;
}
/**
 * What kind of shop front a set of OSM tags is (src/shopfronts.js dresses it), or null: places to eat and drink by
 * what their blade sign says (cafe / bar / diner / grill, or eat when the cuisine says neither), shops as apparel or
 * goods, and closed for the empty ones. Tagged shops only: building=retail is a retail building, not a kind.
 */
const SHOP_AMENITY_RE = new RegExp(`^(${SHOP_AMENITY})$`);
function shopKind(t) {
  const am = t.amenity ?? '', cu = `${t.cuisine ?? ''};${t.name ?? ''}`.toLowerCase();
  if (t.shop === 'vacant' || (!t.shop && t['disused:shop']) || t.vacant === 'yes') return 'closed';
  if (SHOP_AMENITY_RE.test(am) && am !== 'pharmacy') {
    if (/^(cafe|ice_cream)$/.test(am) || /coffee|espresso|tea|donut|bakery|pastry|juice|bubble/.test(cu)) return 'cafe';
    if (/^(bar|pub|biergarten|nightclub)$/.test(am) || /\b(tavern|pub|saloon|bar)\b/.test(cu)) return 'bar';
    if (/diner|breakfast|pancake|brunch|deli|bagel|sandwich|american/.test(cu)) return 'diner';
    if (/burger|steak|bbq|barbecue|grill|chicken|wings|hot_dog|mexican|taco|kebab|gyro/.test(cu)) return 'grill';
    return 'eat';
  }
  if (am === 'pharmacy') return 'goods';
  if (!t.shop || t.shop === 'kiosk' || t.shop === 'no') return null;
  if (/^(coffee|tea|bakery|pastry|confectionery|chocolate|ice_cream)$/.test(t.shop)) return 'cafe';
  if (/^(clothes|shoes|fashion|boutique|jewelry|department_store|bag|accessories|watches|cosmetics|perfumery|leather|tailor|fashion_accessories|optician|mall)$/.test(t.shop)) return 'apparel';
  return 'goods';
}
const heroFound = { willis: false, marina: [] };
const outlines = [], parts = [];
for (const f of featurePolys((t) => t.building || (t['building:part'] && t['building:part'] !== 'no'))) {
  const t = f.tags;
  const isPart = !!t['building:part'] && !t.building;
  if (!isPart && SKIP.has(t.building)) continue;
  if (underground(t)) continue;
  const outer = simplifyRing(f.outer, 0.35);
  if (outer.length < 3) continue;
  const A = Math.abs(area(outer));
  if (A < 12) continue;
  const [cx, cz] = centroid(outer);
  const name = t.name ?? '';
  if (!isPart || !orphanable(t)) {
    const ob = obbOf(outer);
    const why = isPart ? (FURNITURE_BUILDING.has(t['building:part']) || t.shelter_type ? 'kiosk / booth / street furniture' : null) : furnitureReason(t, A, 2 * Math.min(ob.hw, ob.hd));
    if (why) { furnitureDrops[why] = (furnitureDrops[why] ?? 0) + 1; continue; }
  }
  if (!isPart && HEROES.willis.re.test(name) && A > 2000) { heroFound.willis = true; continue; }
  if (!isPart && HEROES.marina.re.test(name)) {
    const rMax = Math.max(...outer.map(([x, z]) => Math.hypot(x - cx, z - cz)));
    if (A / (Math.PI * rMax * rMax) > 0.6 && rMax < 30) { heroFound.marina.push({ x: cx, z: cz, r: rMax }); continue; }
  }
  const rec = {
    id: f.id, outer, holes: f.holes.map((h) => simplifyRing(h, 0.35)).filter((h) => h.length >= 3), A, cx, cz, name,
    ...massing(t, A), colour: colourOf(t['building:colour']), material: materialOf(t['building:material']),
    ...(!isPart && (t.amenity === 'fire_station' || (t.building === 'fire_station' && !t['disused:amenity'])) ? { fire: true } : {}),
    ...(!isPart && (shopKind(t) || t.building === 'retail') ? { shop: shopKind(t) ?? 'retail' } : {}), // a shop mapped on its building
  };
  (isPart ? parts : outlines).push(rec);
}
console.log(`• street furniture filtered: ${Object.entries(furnitureDrops).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`);
const willis = { x: HEROES.willis.at[0], z: HEROES.willis.at[1], size: HEROES.willis.size };
const marina = heroFound.marina.length >= 2 ? heroFound.marina.slice(0, 2) : HEROES.marina.fallback.map(([x, z]) => ({ x, z, r: 16.5 }));
const nearHero = (x, z) =>
  (Math.abs(x - willis.x) < willis.size / 2 + 6 && Math.abs(z - willis.z) < willis.size / 2 + 6) || marina.some((m) => Math.hypot(x - m.x, z - m.z) < m.r + 4);

// attach parts to the smallest outline that contains them (OSM Simple 3D Buildings)
const outlineBoxes = outlines.map((o) => bboxOf(o.outer));
const orphanParts = [];
for (const p of parts) {
  let best = -1, bestA = Infinity;
  outlines.forEach((o, i) => {
    const b = outlineBoxes[i];
    if (p.cx < b.x0 || p.cx > b.x1 || p.cz < b.z0 || p.cz > b.z1 || o.A >= bestA) return;
    if (inRing(p.cx, p.cz, o.outer)) { best = i; bestA = o.A; }
  });
  if (best >= 0) (outlines[best].parts ??= []).push(p);
  else if (p.A >= MIN_BUILDING_AREA) orphanParts.push(p);
  else furnitureDrops.orphan = (furnitureDrops.orphan ?? 0) + 1;
}
// Narrow "lane core" of every real street (not alleys/service): no collider may block it, and
// buildings whose ground footprint crosses it are split into a ground piece + an elevated span.
const roadCore = bufferLines(roads.filter((r) => r.cls !== 'service').map((r) => ({ pts: r.pts, half: r.w * 0.3 })));
const roadFull = bufferLines(roads.filter((r) => r.cls !== 'service').map((r) => ({ pts: r.pts, half: r.w / 2 })));
const coreBoxes = roadCore.map((p) => bboxOf(p.outer));
const overlapsCore = (poly) => {
  const b = bboxOf(poly.outer);
  const near = roadCore.filter((_, i) => coreBoxes[i].x1 >= b.x0 && coreBoxes[i].x0 <= b.x1 && coreBoxes[i].z1 >= b.z0 && coreBoxes[i].z0 <= b.z1);
  if (!near.length) return 0;
  return boolOp(ClipType.ctIntersection, normPaths([poly]), pathsOf(near)).reduce((a, p) => a + Math.abs(area(p.outer)), 0);
};
const SPAN_CLEARANCE = 6.5;
// --- signature landmarks & public art --------------------------------------------------------
// osm: true  → reuse the real OSM footprint (found at the coordinate), styled by src/landmarks.js
// clear: r   → custom model; any generic building whose centroid is within r metres is removed
const LANDMARK_SPECS = [
  // the South Loop: River City's serpentine terraces on the South Branch, Dearborn Station's clock tower at the foot
  // of Printer's Row, the Union Station power plant across the river, the Hilton on Michigan, and two park pieces
  { id: 'river-city', kind: 'rivercity', xz: [-675, 1595], osm: true, name: /^river city( apartments)?$/i, reach: 150 },
  { id: 'dearborn-station', kind: 'dearborn', xz: [-238, 1546], osm: true, name: /dearborn station/i, reach: 90 },
  { id: 'union-power', kind: 'powerplant', xz: [-765, 1912], osm: true, name: /union station power plant/i, reach: 60 },
  { id: 'hilton', kind: 'hilton', xz: [95, 1471], clear: 75 },
  { id: 'skate-park', kind: 'skatepark', xz: [297, 1883], clear: 0 },
  { id: 'agora', kind: 'agora', xz: [219, 1984], clear: 0 }, // (5 m east of the first placing: clear of the Michigan Ave sidewalk)
  { id: 'macys', kind: 'macys', at: [-87.6276, 41.8834], osm: true, name: /macy|marshall field/i, reach: 110 },
  { id: 'chicago-theatre', kind: 'theatre', at: [-87.6278, 41.8855], osm: true, name: /chicago theat/i, reach: 80 },
  { id: 'cbot', kind: 'cbot', at: [-87.6322, 41.8782], osm: true, name: /board of trade/i, reach: 120 },
  { id: 'wrigley', kind: 'wrigley', at: [-87.6249, 41.8897], osm: true, name: /wrigley/i, reach: 90 },
  { id: 'london-guarantee', kind: 'london', at: [-87.6242, 41.888], osm: true, name: /london guarantee|360 north michigan/i, reach: 80 },
  // stage house = the OSM pavilion strip on the north side; the trellis runs south over the Great Lawn
  { id: 'pritzker', kind: 'pritzker', at: [-87.6219, 41.8835], osm: true, name: /jay pritzker pavilion/i, reach: 150 },
  { id: 'merchandise-mart', kind: 'mart', at: [-87.636, 41.8884], osm: true, name: /merchandise mart/i, reach: 180 },
  // Marina City's saddle-roofed theatre on Dearborn (the music hall): its OSM footprint had no height, so it stood as a
  // 31 m guessed block; dice: it still takes its turn on the height dice, so no other building's height moves
  { id: 'house-of-blues', kind: 'musichall', at: [-87.62911, 41.88826], osm: true, name: /^house of blues$/i, reach: 40, dice: true },
  // parts: its OSM building:parts go to the model (the 45-storey tower on Wacker, the 22-storey wings at the Washington
  // and Madison ends, the lower "seat" to the river); arcade: the roof-only part on a min_level (the colonnade along
  // Wacker) is open underneath, so it's carved out of the collider and the model stands its piers there
  { id: 'civic-opera', kind: 'opera', at: [-87.6373, 41.8823], osm: true, name: /civic opera|lyric opera|opera house/i, reach: 120, parts: true, arcade: true },
  { id: 'hw-library', kind: 'library', at: [-87.6282, 41.8763], osm: true, name: /harold washington library/i, reach: 110 },
  { id: 'art-institute', kind: 'artinst', at: [-87.6237, 41.8796], osm: true, name: /art institute/i, reach: 170 },
  { id: 'tribune-tower', kind: 'tribune', at: [-87.6236, 41.8905], osm: true, name: /tribune tower/i, reach: 90 },
  // Navy Pier's Centennial Wheel (2016, 60 m): OSM maps its rim as a north–south line at −87.60747
  { id: 'centennial-wheel', kind: 'wheel', at: [-87.60747, 41.89171], clear: 34 },
  { id: 'hancock', kind: 'hancock', at: [-87.62306, 41.89889], osm: true, name: /^875 n(orth|\.)? michigan|^john hancock (center|tower)$/i, reach: 90 },
  { id: 'water-tower', kind: 'watertower', at: [-87.62438, 41.89716], osm: true, name: /^(old |historic |chicago )?water tower$/i, reach: 60 },
  { id: 'buckingham', kind: 'buckingham', at: [-87.6189, 41.8758], clear: 26 },
  { id: 'flamingo', kind: 'flamingo', at: [-87.6297, 41.8788], clear: 10 },
  { id: 'picasso', kind: 'picasso', at: [-87.6303, 41.8837], clear: 8 },
  { id: 'bean', kind: 'bean', at: [-87.6233, 41.8827], clear: 14 },
  { id: 'chagall', kind: 'chagall', at: [-87.6298, 41.8813], clear: 13 },
  { id: 'crown-fountain', kind: 'crown', at: [-87.6236, 41.8821], clear: 42 },
  // the Museum Campus, moved up to just south of Balbo (each museum at its real east–west position; xz in metres)
  { id: 'field-museum', kind: 'field', xz: [776, 1498.5], clear: 150, campus: true },
  { id: 'shedd', kind: 'shedd', xz: [1042.5, SHEDD_Z], clear: 100, campus: true }, // north-east of the Field Museum, its portico on the shared forecourt
  { id: 'adler', kind: 'adler', xz: [1628.5, 1482], clear: 60, campus: true },
  { id: 'northerly', kind: 'northerly', xz: [1622, 1790], clear: 10, campus: true },
  // Soldier Field, south of the Field Museum at its real east–west position, between Solidarity Dr and the campus's south shore
  { id: 'soldier-field', kind: 'soldierfield', xz: [792, 1806], clear: 0, campus: true },
  // River North's tourist strip along Ohio St (src/river-north.js): the jungle café on the NE corner of Clark (the giant
  // frog on its roof), the 1960 motel on the NW corner of LaSalle with its coffee shop on the corner, and between them a
  // 1950s drive-in on the Ontario & Clark corner of the flagship burger pavilion's block (the pavilion goes; `site` = the
  // block's corner, a point along its Ontario St curb, and the forecourt's size in metres along / into the block).
  // dice: footprints claimed after the heights were first rolled still take their turn on the height dice.
  { id: 'jungle-cafe', kind: 'junglecafe', xz: [-375.5, -769], osm: true, name: /rainforest cafe/i, reach: 40 },
  { id: 'motel', kind: 'motel', xz: [-570, -768], osm: true, name: /^(ohio house motel|schneider deli)$/i, reach: 50, dice: true },
  { id: 'drive-in', kind: 'drivein', xz: [-466, -786], clear: 30, dice: true, site: { corner: [-415.2, -825.9], toward: [-511.3, -824.1], pad: [30, 38] } },
];
/** Oriented bounding box (rot like obox: local z runs along the longest edge). */
function obbOf(ring) {
  let longest = 0, rot = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > longest) { longest = L; rot = Math.atan2(b[0] - a[0], b[1] - a[1]); }
  }
  while (rot > Math.PI / 4) rot -= Math.PI / 2;
  while (rot < -Math.PI / 4) rot += Math.PI / 2;
  const ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const [x, z] of ring) {
    const a = x * ux + z * uz, b = x * vx + z * vz;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { cx: r1(ux * ca + vx * cb), cz: r1(uz * ca + vz * cb), rot: +rot.toFixed(4), hw: r1((a1 - a0) / 2), hd: r1((b1 - b0) / 2) };
}
const landmarks = [];
const landmarkOutlines = []; // OSM footprints now owned by a landmark
const clearZones = [];
const lotKeepOut = []; // open ground a landmark keeps for itself (the drive-in's forecourt): no parking lot over it
for (const spec of LANDMARK_SPECS) {
  const [x, z] = spec.xz ?? proj(...spec.at);
  if (!inBounds(x, z) || (spec.campus && !CAMPUS)) continue;
  const rec = { id: spec.id, kind: spec.kind, x: r1(x), z: r1(z) };
  if (spec.osm) {
    // named footprints nearby; if none, whatever stands at / right beside the coordinate
    const ringDist = (ring) => {
      let best = Infinity;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, az] = ring[j], [bx, bz] = ring[i];
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return inRing(x, z, ring) ? 0 : best;
    };
    const chosenSet = new Set(spec.name ? outlines.filter((o) => spec.name.test(o.name) && Math.hypot(o.cx - x, o.cz - z) < spec.reach) : []);
    const atPoint = outlines
      .map((o, i) => ({ o, i }))
      .filter(({ i }) => { const b = outlineBoxes[i]; return x > b.x0 - 15 && x < b.x1 + 15 && z > b.z0 - 15 && z < b.z1 + 15; })
      .map(({ o }) => ({ o, d: ringDist(o.outer) }))
      .filter(({ d }) => d < 12)
      .sort((a, b) => a.d - b.d || a.o.A - b.o.A)[0]?.o;
    if (atPoint && !chosenSet.size) chosenSet.add(atPoint); // fallback only: never annex a named landmark's neighbours
    let chosen = [...chosenSet];
    if (!chosen.length) { console.warn(`  ! landmark ${spec.id}: no OSM footprint at the coordinate — skipped`); continue; }
    for (const o of chosen) { o.landmark = spec.id; if (spec.dice) o.dice = true; if (spec.arcade) o.arcade = true; landmarkOutlines.push(o); }
    const H = Math.max(...chosen.map((o) => o.H ?? Math.max(0, ...(o.parts ?? []).map((p) => p.H ?? 0)) ?? 0));
    console.log(`  ${spec.id} ← ${chosen.map((o) => `"${o.name || 'unnamed'}" ${Math.round(o.A)} m² H=${o.H ?? '?'}`).join(', ')}`);
    rec.outlines = chosen.map((o) => rp(o.outer));
    rec.obbs = chosen.map((o) => obbOf(o.outer));
    rec.obb = obbOf(chosen.flatMap((o) => o.outer)); // the whole landmark (all its footprints)
    if (H > 0) rec.H = r1(H);
    if (spec.kind === 'wrigley') {
      // Canonical Wrigley frontage: the mouth of the gap between the two towers on the east (N Michigan Ave)
      // side, plus the curb entry 23 m east of it. The registry dot and race anchor use the entry point so
      // the minimap pin, route anchor and 3D mesh all agree on the N Michigan frontage (not Rush & Hubbard).
      const rings = rec.outlines;
      if (rings.length >= 2) {
        const east = rings.map((r) => r.filter(([px]) => px > x));
        if (east[0].length && east[1].length) {
          let a = null, b = null, bd = Infinity;
          for (const p of east[0]) for (const q of east[1]) {
            const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
            if (d < bd) { bd = d; a = p; b = q; }
          }
          if (a && b) {
            const gx = (a[0] + b[0]) / 2, gz = (a[1] + b[1]) / 2;
            const entry = { x: gx + 23, z: gz + 1 };
            rec.frontage = { x: r1(gx), z: r1(gz) };
            rec.raceAnchor = { x: r1(entry.x), z: r1(entry.z) };
            rec.layby = { x: 149, z: -424 };
            rec.x = r1(entry.x);
            rec.z = r1(entry.z);
          }
        }
      }
    }
    // named building:parts the model wants (the Art Institute's Modern Wing)
    const named = chosen.flatMap((o) => (o.parts ?? []).filter((q) => q.name)).map((q) => ({ name: q.name, o: rp(q.outer), ...(q.H ? { H: r1(q.H) } : {}) }));
    if (spec.kind === 'artinst' && named.length) rec.parts = named;
    // the whole real massing (H = top, m = bottom: a part with a bottom and no top is a roof raised over open ground)
    if (spec.parts) {
      rec.parts = chosen.flatMap((o) => o.parts ?? []).map((q) => ({ o: rp(q.outer), ...(q.H ? { H: r1(q.H) } : {}), ...(q.m ? { m: r1(q.m) } : {}), ...(q.roof ? { roof: q.roof } : {}) }));
      console.log(`    ${rec.parts.length} parts: ${rec.parts.map((q) => (q.H ? `${Math.round(q.H)} m` : `open under ${q.m} m`)).join(', ')}`);
    }
  } else clearZones.push({ x, z, r: spec.clear, ...(spec.dice ? { dice: true } : {}) });
  if (spec.site) {
    // a corner site: u runs along the street front from the block's corner, v square into the block
    const [ox, oz] = spec.site.corner, [tx, tz] = spec.site.toward, L = Math.hypot(tx - ox, tz - oz);
    const ux = (tx - ox) / L, uz = (tz - oz) / L, vx = uz, vz = -ux;
    const [pu, pv] = spec.site.pad, at = (u, v) => [r1(ox + ux * u + vx * v), r1(oz + uz * u + vz * v)];
    rec.site = { x: ox, z: oz, ux: +ux.toFixed(5), uz: +uz.toFixed(5), pad: [pu, pv] };
    [rec.x, rec.z] = at(pu / 2, pv / 2); // (the map's landmark dot)
    lotKeepOut.push({ outer: [at(0, 0), at(pu, 0), at(pu, pv), at(0, pv)], holes: [] });
  }
  landmarks.push(rec);
}
// Chicago Fire Department firehouses at their real addresses (OSM amenity=fire_station footprints)
for (const o of outlines) {
  if (!o.fire || o.landmark || !inBounds(o.cx, o.cz)) continue;
  const company = o.name.match(/(engine|truck|squad)\s+(company\s+)?(\d+)/i);
  if (!company) continue; // support facilities (e.g. Air Mask Services) stay ordinary buildings
  const id = `cfd-${company[1].toLowerCase()}-${company[3]}`;
  o.landmark = id;
  landmarkOutlines.push(o);
  landmarks.push({ id, kind: 'firehouse', x: r1(o.cx), z: r1(o.cz), name: `${company[1].toUpperCase()} ${company[3]}`, outlines: [rp(o.outer)], obb: obbOf(o.outer), A: Math.round(o.A), ...(o.H ? { H: r1(o.H) } : {}) });
  console.log(`  ${id} ← "${o.name}" ${Math.round(o.A)} m² H=${o.H ?? '?'}`);
}
landmarks.push({ id: 'willis', kind: 'willis', x: r1(willis.x), z: r1(willis.z), size: willis.size, rot: 0 });
marina.forEach((m, i) => landmarks.push({ id: `marina-${i + 1}`, kind: 'marina', x: r1(m.x), z: r1(m.z), r: r1(m.r) }));
// Marina City's two corncob towers own a clean circle each: podium / plaza buildings are cut back from it
for (const m of marina) {
  const ring = Array.from({ length: 36 }, (_, i) => [m.x + Math.cos((i / 36) * Math.PI * 2) * (m.r + 1.2), m.z + Math.sin((i / 36) * Math.PI * 2) * (m.r + 1.2)]);
  landmarkOutlines.push({ outer: ring, holes: [], marina: true });
}
// the gas stations' stores: the shop's OSM footprint is the station's own (a one-storey store, src/gas-stations.js), so
// no generic building stands there; it still takes its turn on the height dice (dice), so no other height moves
const fuelStores = new Map(); // station id → { ring, drawn: hand-drawn (not an OSM footprint) }
for (const S of FUEL_STATIONS) {
  const o = S.store ? outlines.find((q) => q.id === S.store) : null;
  if (S.store && !o) console.warn(`  ! gas station ${S.id}: store footprint ${S.store} not found`);
  if (o) { o.landmark = `fuel-${S.id}`; o.dice = true; landmarkOutlines.push(o); }
  const ring = S.shop ?? o?.outer;
  if (!ring) continue;
  if (!o) landmarkOutlines.push({ outer: ring, holes: [] });
  fuelStores.set(S.id, { ring, drawn: !o });
}
/** Generic buildings never overlap a landmark: owned footprints, anything centred inside them, custom clear zones. */
const claimedByLandmark = (o) =>
  !!o.landmark ||
  inCampusLand(o.cx, o.cz) || // the campus is all new (the harbour-side kiosks and pavilions south of it go)
  clearZones.some((c) => Math.hypot(o.cx - c.x, o.cz - c.z) < c.r) ||
  landmarkOutlines.some((l) => l !== o && inRing(o.cx, o.cz, l.outer));
const landmarkBoxes = landmarkOutlines.map((l) => bboxOf(l.outer));
/** Generic footprint minus any landmark footprint it overlaps (null = untouched, [] = nothing left). */
function yieldToLandmarks(poly) {
  const b = bboxOf(poly.outer);
  const hits = landmarkOutlines.filter((l, i) => {
    const lb = landmarkBoxes[i];
    return l !== poly.src && lb.x1 > b.x0 && lb.x0 < b.x1 && lb.z1 > b.z0 && lb.z0 < b.z1;
  });
  if (!hits.length) return null;
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), normPaths(hits.map((l) => ({ outer: l.outer, holes: [] })))).filter(bigEnough(12));
  const A0 = Math.abs(area(poly.outer));
  const A1 = rest.reduce((a, p) => a + Math.abs(area(p.outer)), 0);
  if (A1 > A0 - 1) return null; // only touching
  return A1 < A0 * 0.3 ? [] : rest;
}
console.log(`• landmarks: ${landmarks.map((l) => l.id).join(', ')}`);

const rngH = mulberry32(1871);
// untagged footprints: kiosks / subway entrances stay kiosk-sized, everything else mid-rise-ish
const estimateH = (A) => (A < 60 ? 3.5 : A < 150 ? 6 + rngH() * 4 : A < 300 ? 12 + rngH() * 8 : A < 1500 ? 18 + rngH() * 22 : A < 5000 ? 25 + rngH() * 35 : 30 + rngH() * 50);
const clipToMap = (poly) => {
  const b = bboxOf(poly.outer);
  if (b.x0 >= minX && b.x1 <= maxX && b.z0 >= minZ && b.z1 <= maxZ) return [poly];
  return boolOp(ClipType.ctIntersection, normPaths([poly]), BBOX_PATHS).filter(bigEnough(12));
};
// --- street axes (the 'L' rectangle, stations, HUD) ----------------------------------------------
const axes = {};
for (const r of roads) {
  const k = baseName(r.name);
  if (!k) continue;
  const inside = r.pts.filter(([x, z]) => inBounds(x, z));
  if (inside.length < 2) continue;
  const dx = Math.abs(inside.at(-1)[0] - inside[0][0]), dz = Math.abs(inside.at(-1)[1] - inside[0][1]);
  const axis = dz > dx ? 'ns' : 'ew';
  (axes[k] ??= { ns: [], ew: [] })[axis].push(...inside.map((p) => (axis === 'ns' ? p[0] : p[1])));
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const streets = {};
for (const [k, v] of Object.entries(axes)) {
  if (Math.max(v.ns.length, v.ew.length) < 4) continue;
  streets[k] = v.ns.length >= v.ew.length ? { axis: 'ns', x: r1(median(v.ns)) } : { axis: 'ew', z: r1(median(v.ew)) };
}

// --- the 'L': Loop rectangle over Lake / Wabash / Van Buren / Wells, plus the Wells St (Brown/Purple)
// and Lake St (Green) legs that leave the Loop at Tower 18 and cross the river on the bridges.
// Buildings are trimmed back from this corridor so the structure and trains never slice through them.
const L_RADIUS = 16, L_TRACK = 2.5, L_HALF = 3.75, L_MARGIN = 1.5;
const lAxis = (k, key, fb) => streets[k]?.[key] ?? fb;
// The Loop is a quadrilateral, not a rectangle: the street grid sits ~1.1° off our projection, so each
// side is a least-squares line through its own street *inside the Loop* (a whole-map median of Wabash
// lands ~40 m west of it — straight through Macy's).
const L_STREETS = { w: /\bwells\b/i, e: /\bwabash\b/i, n: /\blake st/i, s: /\bvan buren\b/i };
/** key 'x': x = a + b·z over z∈(lo,hi); key 'z': z = a + b·x over x∈(lo,hi). */
function fitStreet(re, key, lo, hi) {
  let n = 0, st = 0, sv = 0, stt = 0, stv = 0;
  for (const r of roads) {
    if (r.cls === 'service' || !re.test(r.name ?? '')) continue;
    for (const [x, z] of r.pts) {
      const t = key === 'x' ? z : x, v = key === 'x' ? x : z;
      if (t <= lo || t >= hi) continue;
      n++; st += t; sv += v; stt += t * t; stv += t * v;
    }
  }
  if (n < 3) return null;
  const den = n * stt - st * st;
  const b = Math.abs(den) < 1e-9 ? 0 : (n * stv - st * sv) / den;
  return { a: (sv - b * st) / n, b };
}
const meet = (xl, zl) => { const x = (xl.a + xl.b * zl.a) / (1 - xl.b * zl.b); return [x, zl.a + zl.b * x]; };
let lLines = {
  w: { a: lAxis('Wells', 'x', -640), b: 0 }, e: { a: lAxis('Wabash', 'x', 0), b: 0 },
  n: { a: lAxis('Lake', 'z', 0), b: 0 }, s: { a: lAxis('Van Buren', 'z', 985), b: 0 },
};
let lCorners;
for (let it = 0; it < 4; it++) {
  lCorners = [meet(lLines.w, lLines.n), meet(lLines.e, lLines.n), meet(lLines.e, lLines.s), meet(lLines.w, lLines.s)]; // NW NE SE SW
  const zSpan = [Math.max(lCorners[0][1], lCorners[1][1]) + 30, Math.min(lCorners[2][1], lCorners[3][1]) - 30];
  const xSpan = [Math.max(lCorners[0][0], lCorners[3][0]) + 30, Math.min(lCorners[1][0], lCorners[2][0]) - 30];
  lLines = {
    w: fitStreet(L_STREETS.w, 'x', ...zSpan) ?? lLines.w, e: fitStreet(L_STREETS.e, 'x', ...zSpan) ?? lLines.e,
    n: fitStreet(L_STREETS.n, 'z', ...xSpan) ?? lLines.n, s: fitStreet(L_STREETS.s, 'z', ...xSpan) ?? lLines.s,
  };
}
lCorners = [meet(lLines.w, lLines.n), meet(lLines.e, lLines.n), meet(lLines.e, lLines.s), meet(lLines.w, lLines.s)].map(([x, z]) => [r1(x), r1(z)]);
const lRect = { x0: lCorners[0][0], x1: lCorners[1][0], z0: lCorners[0][1], z1: lCorners[3][1] };
const pairs = (flatPts) => { const o = []; for (let i = 0; i < flatPts.length; i += 2) o.push([flatPts[i], flatPts[i + 1]]); return o; };
/** March along a named street (over its bridge) from `from` in direction `dir` to the map edge, centred between carriageways. */
function followStreet(from, dir, re) {
  const cands = roads.filter((r) => r.cls !== 'service' && re.test(r.name ?? ''));
  const nearestOn = (q, pts) => {
    let best = null, bd = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(q[0] - px, q[1] - pz);
      if (d < bd) { bd = d; best = [px, pz]; }
    }
    return { p: best, d: bd };
  };
  const pts = [from];
  let p = from, d = dir;
  for (let i = 0; i < 400; i++) {
    let q = [p[0] + d[0] * 12, p[1] + d[1] * 12];
    const hits = cands.map((r) => nearestOn(q, r.pts)).filter((h) => h.d < 14);
    if (hits.length) {
      const cx = hits.reduce((s, h) => s + h.p[0], 0) / hits.length, cz = hits.reduce((s, h) => s + h.p[1], 0) / hits.length;
      q = [q[0] * 0.3 + cx * 0.7, q[1] * 0.3 + cz * 0.7];
    }
    const nl = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    d = [d[0] * 0.5 + ((q[0] - p[0]) / nl) * 0.5, d[1] * 0.5 + ((q[1] - p[1]) / nl) * 0.5];
    const dl = Math.hypot(d[0], d[1]) || 1;
    d = [d[0] / dl, d[1] / dl];
    const out = q[0] < minX + 4 || q[0] > maxX - 4 || q[1] < minZ + 4 || q[1] > maxZ - 4;
    if (out) {
      const tx = d[0] > 1e-6 ? (maxX - 4 - p[0]) / d[0] : d[0] < -1e-6 ? (minX + 4 - p[0]) / d[0] : Infinity;
      const tz = d[1] > 1e-6 ? (maxZ - 4 - p[1]) / d[1] : d[1] < -1e-6 ? (minZ + 4 - p[1]) / d[1] : Infinity;
      const t = Math.max(0, Math.min(tx, tz));
      pts.push([p[0] + d[0] * t, p[1] + d[1] * t]);
      break;
    }
    pts.push(q);
    p = q;
  }
  return simplify(pts, 0.6);
}
const [NW, NE, , SW] = lCorners;
const unit = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; };
const along = (p, d, t) => [p[0] + d[0] * t, p[1] + d[1] * t];
const legBridge = (re) => bridges.some((b) => re.test(b.e.road.name ?? '') && Math.hypot(b.pts[0][0] - NW[0], b.pts[0][1] - NW[1]) < 500);
// every leg carries on past the map edge — over the freight line, across the fringe city and off the model's
// frame — so trains run on out of sight instead of stopping at a cut-off structure (src/train.js hides them there)
const PAST_EDGE = 185;
const pastEdge = (leg) => {
  if (!leg || leg.length < 2) return leg;
  const a = leg[leg.length - 2], b = leg[leg.length - 1], d = unit(a, b);
  return [...leg, ...rp([along(b, d, PAST_EDGE * 0.5), along(b, d, PAST_EDGE)])];
};
const wellsLeg = pastEdge(legBridge(L_STREETS.w) ? rp(followStreet(NW, unit(SW, NW), L_STREETS.w)) : null); // north from Tower 18
const lakeLeg = pastEdge(legBridge(L_STREETS.n) ? rp(followStreet(NW, unit(NE, NW), L_STREETS.n)) : null); // west from Tower 18
// the South Side 'L' (Green / Orange): out of the Loop at Tower 12 (Wabash / Van Buren), across onto the alley
// between State and Wabash, south over it past Roosevelt and off the southern edge of the map
const SE = lCorners[2];
const southLeg = (() => {
  const stateL = fitStreet(/\bstate st/i, 'x', SE[1] + 60, maxZ - 40), wabashL = fitStreet(L_STREETS.e, 'x', SE[1] + 60, maxZ - 40);
  if (!stateL || !wabashL || maxZ - SE[1] < 300) return null;
  const wab = (z) => wabashL.a + wabashL.b * z, alley = (z) => (stateL.a + stateL.b * z + wab(z)) / 2;
  const pts = [SE, [wab(SE[1] + 24), SE[1] + 24]];
  for (const [dz, k] of [[60, 0.25], [95, 0.6], [130, 0.9], [165, 1]]) pts.push([wab(SE[1] + dz) * (1 - k) + alley(SE[1] + dz) * k, SE[1] + dz]); // the jog over to the alley
  for (let z = SE[1] + 220; z < maxZ - 4; z += 60) pts.push([alley(z), z]);
  pts.push([alley(maxZ - 4), maxZ - 4]);
  return pastEdge(rp(pts));
})();
const lLoop = filletPolyline(lCorners, L_RADIUS, true);
// structure pieces: loop, each leg (stubbed back onto its Loop side), and the two Tower 18 curves
const legOut = (leg) => { let i = 1; while (i < leg.length - 1 && Math.hypot(leg[i][0] - NW[0], leg[i][1] - NW[1]) < 30) i++; return leg[i]; };
const lCentres = [[...lLoop, lLoop[0]]];
if (wellsLeg) lCentres.push([along(NW, unit(NW, SW), L_RADIUS + 4), ...wellsLeg]);
if (lakeLeg) lCentres.push([along(NW, unit(NW, NE), L_RADIUS + 4), ...lakeLeg]);
if (wellsLeg && lakeLeg) {
  lCentres.push(filletPolyline([along(NW, unit(NW, NE), 30), NW, legOut(wellsLeg)], L_RADIUS)); // Lake westbound → Wells northbound
  lCentres.push(filletPolyline([along(NW, unit(NW, SW), 30), NW, legOut(lakeLeg)], L_RADIUS)); // Wells northbound → Lake westbound
}
if (southLeg) { // Tower 12: straight on down Wabash, and the curve off Van Buren
  lCentres.push([along(SE, unit(SE, lCorners[1]), L_RADIUS + 4), ...southLeg]);
  lCentres.push(filletPolyline([along(SE, unit(SE, lCorners[3]), 30), SE, southLeg.find((p) => Math.hypot(p[0] - SE[0], p[1] - SE[1]) >= 30) ?? southLeg[1]], L_RADIUS));
}
const lCorridor = bufferLines(lCentres.map((pts) => ({ pts, half: L_HALF + L_MARGIN })));
const lCorridorPaths = pathsOf(lCorridor);
const lStats = { pieces: 0, parts: 0, area: 0, dropped: 0 };
/** Footprint minus the 'L' corridor (null = untouched). */
function clearOfL(poly) {
  const rest = boolOp(ClipType.ctDifference, normPaths([poly]), lCorridorPaths).filter(bigEnough(12));
  const A0 = Math.abs(area(poly.outer)) - poly.holes.reduce((s, h) => s + Math.abs(area(h)), 0);
  const A1 = rest.reduce((s, p) => s + Math.abs(area(p.outer)) - p.holes.reduce((t, h) => t + Math.abs(area(h)), 0), 0);
  if (A0 - A1 < 0.5) return null;
  lStats.area += A0 - A1;
  if (!rest.length) lStats.dropped++;
  return rest;
}
console.log(`• 'L': Loop corners ${lCorners.map((c) => `(${c.join(', ')})`).join(' ')} · grid skew ${r1((Math.atan(lLines.w.b) * 180) / Math.PI)}° · legs: ${[wellsLeg && 'Wells', lakeLeg && 'Lake', southLeg && 'South Side'].filter(Boolean).join(' + ') || 'none'} (each carried ${PAST_EDGE} m past the edge)`);

// Union Station's yards and the ComEd switchyard beside them are gone (user: the classic power plant by Roosevelt is
// the power station there, not the modern switchyard), and with them the buildings that only served them: the
// Metra car wash and Amtrak's inspection shed (both astride yard tracks), the four ComEd transfer-yard buildings
// and the little sheds among the tracks
const YARD_GONE = new Set([
  56393216, // Metra Car Washing Facility
  8710180, // Amtrak's Inspection Building (relation)
  210541833, 210541834, 210541835, 210541836, // ComEd Transfer Yard Buildings
  210542752, 210542796, 1043321748, 1168380784, // sheds in the yard
]);
const PARK_GONE = new Set([1361811960]); // DuSable Park's one OSM building (an untagged shed that stood as a 22 m guessed block)

// Ida B. Wells Dr (Congress Pkwy) from Michigan to State was widened in the 1950s over its old sidewalks, and the walks
// went into arcades cut through the ground floors on both sides: the fronts stand on a row of piers at the kerb and the
// sidewalk runs under the building behind them. By OSM id. face: the way the front looks (+1 south, −1 north); style:
// arch = round-arched bays (the Auditorium's granite arcade), pier = square piers under a lintel; h = the arcade's
// ceiling, d = its depth from the front, w × pd = a pier's width × depth, pitch = the bay spacing aimed for. The open
// strip comes out of the colliders, the piers go in, and b.arc tells the app what to build.
const ARCADES = new Map([
  [124873917, { face: 1, style: 'arch', h: 7.4, d: 4.8, w: 1.9, pd: 1.0, pitch: 7.2 }], // the Auditorium Building (Michigan → Wabash, north side)
  [147077318, { face: 1, style: 'pier', h: 4.8, d: 4.2, w: 0.9, pd: 0.9, pitch: 7.6 }], // the parking garage west of Wabash
  [124873929, { face: 1, style: 'pier', h: 5.4, d: 4.4, w: 1.2, pd: 1.1, pitch: 6.6 }], // Leiter II, on the State St corner
  [147077307, { face: -1, style: 'pier', h: 5.6, d: 4.8, w: 1.6, pd: 1.3, pitch: 6.4 }], // the Congress Plaza Hotel (Michigan → the alley, south side)
  [147077308, { face: -1, style: 'pier', h: 5.6, d: 4.6, w: 0.9, pd: 0.9, pitch: 7.2 }], // the hotel's garage wing
  [124873933, { face: -1, style: 'pier', h: 5.0, d: 4.2, w: 1.0, pd: 1.0, pitch: 6.6 }], // Wabash → State, south side
]);
const arcadeOpen = [], arcadePiers = [], arcadeStats = [];
const r2 = (v) => Math.round(v * 100) / 100;
/** The arcade along a building piece's Ida B. Wells front (b.arc), or null; its open strip and piers are filed for the colliders. */
function arcadeOf(id, q) {
  const A = ARCADES.get(id);
  if (!A) return null;
  const ring = q.outer, n = ring.length;
  // the front: edges looking the street's way, out at the building's street-side extreme
  const edges = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inRing((ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05, ring)) { nx = -nx; nz = -nz; } // outward
    if (nz * A.face > 0.9) edges.push({ ax, az, bx, bz, L, nx, nz });
  }
  if (!edges.length) return null;
  // (measured along the way they look as a whole: a front a degree or two off the grid still counts end to end)
  const dir = (list) => { let x = 0, z = 0; for (const e of list) { x += e.nx * e.L; z += e.nz * e.L; } const l = Math.hypot(x, z); return [x / l, z / l]; };
  const [ex, ez] = dir(edges), ext = Math.max(...edges.flatMap((e) => [e.ax * ex + e.az * ez, e.bx * ex + e.bz * ez]));
  const front = edges.filter((e) => Math.min(e.ax * ex + e.az * ez, e.bx * ex + e.bz * ez) > ext - 2.5);
  if (front.reduce((s, e) => s + e.L, 0) < 6) return null; // (a sliver's corner, not a front)
  const [nx, nz] = dir(front);
  const tx = -nz, tz = nx, N = (x, z) => x * nx + z * nz, T = (x, z) => x * tx + z * tz, P = (t, m) => [tx * t + nx * m, tz * t + nz * m];
  const c = Math.max(...front.flatMap((e) => [N(e.ax, e.az), N(e.bx, e.bz)]));
  const t0 = Math.min(...front.flatMap((e) => [T(e.ax, e.az), T(e.bx, e.bz)])), t1 = Math.max(...front.flatMap((e) => [T(e.ax, e.az), T(e.bx, e.bz)]));
  // the open strip between the front and the wall set back d behind it, no further along than the front runs (so
  // never past its end piers); the ground floor is the rest
  const cut = c - A.d, band = { outer: [P(t0, cut), P(t1, cut), P(t1, c + 40), P(t0, c + 40)], holes: [] };
  const body = normPaths([{ outer: ring, holes: [] }]);
  const strip = boolOp(ClipType.ctIntersection, body, normPaths([band])).filter(bigEnough(4));
  const ground = boolOp(ClipType.ctDifference, body, normPaths([band])).filter(bigEnough(4));
  if (strip.length !== 1 || ground.length !== 1) { console.warn(`  ! arcade ${id}: the front doesn't cut cleanly (${strip.length} strip, ${ground.length} ground pieces)`); return null; }
  // piers: one flush with each end of the front, the bays between as near the pitch as they divide; each stands on
  // the front's line where it is (the nearer in of its two edges, so it is never proud of the wall above)
  const faceAt = (t) => {
    let best = -Infinity;
    for (const e of front) {
      const ta = T(e.ax, e.az), tb = T(e.bx, e.bz);
      if ((t - ta) * (t - tb) > 0) continue;
      const k = Math.abs(tb - ta) < 1e-6 ? 0 : (t - ta) / (tb - ta);
      best = Math.max(best, N(e.ax, e.az) + k * (N(e.bx, e.bz) - N(e.ax, e.az)));
    }
    return best > -Infinity ? best : c;
  };
  const span = t1 - t0 - A.w, bays = Math.max(1, Math.round(span / A.pitch)), step = span / bays, piers = [];
  for (let i = 0; i <= bays; i++) {
    const t = t0 + A.w / 2 + i * step, f = Math.min(faceAt(t - A.w / 2 + 0.05), faceAt(t + A.w / 2 - 0.05));
    piers.push([r2(t), r2(f)]);
    arcadePiers.push({ outer: [P(t - A.w / 2, f), P(t + A.w / 2, f), P(t + A.w / 2, f - A.pd), P(t - A.w / 2, f - A.pd)], holes: [] });
  }
  arcadeOpen.push(strip[0]);
  arcadeStats.push(`${id} ${A.style} ${r1(t1 - t0)} m × ${bays} bays`);
  return {
    s: A.style, n: [Math.round(nx * 1e4) / 1e4, Math.round(nz * 1e4) / 1e4], c: r2(c), t: [r2(t0), r2(t1)],
    h: A.h, d: A.d, w: A.w, pd: A.pd, p: piers, g: rp(ground[0].outer), o: rp(strip[0].outer),
  };
}
const buildings = [];
const footprints = []; // ground-level footprints → colliders
let inParkDropped = 0, clipped = 0, estimated = 0, withParts = 0, spans = 0;
for (const o of [...outlines, ...orphanParts]) {
  if (!inBounds(o.cx, o.cz) || nearHero(o.cx, o.cz)) continue;
  if (inRailCut(o.cx, o.cz)) continue; // (signal huts down in the Metra Electric's cut)
  if (claimedByLandmark(o)) {
    if (o.landmark) { // landmark bodies still collide (an arcade's open ground doesn't: the model's piers do)
      const open = o.arcade ? (o.parts ?? []).filter((q) => q.m > 0 && !(q.H > 0)) : [];
      const body = open.length ? boolOp(ClipType.ctDifference, normPaths([{ outer: o.outer, holes: [] }]), normPaths(open.map((q) => ({ outer: q.outer, holes: [] })))).filter(bigEnough(12)) : [{ outer: o.outer, holes: [] }];
      footprints.push(...body.flatMap(clipToMap));
    }
    // (claimed after the heights were first rolled: an estimated one still takes its turn on the height dice, so no
    // other building's height moves)
    const dice = o.dice || clearZones.some((c) => c.dice && Math.hypot(o.cx - c.x, o.cz - c.z) < c.r);
    if (dice && !(o.H > 0) && !(o.parts?.some((p) => p.H > 0))) estimateH(o.A);
    continue;
  }
  const partH = o.parts ? Math.max(0, ...o.parts.map((p) => p.H ?? 0)) : 0;
  const H = o.H ?? (partH || null);
  if (inParkland(o.cx, o.cz) && !(H >= 30)) { inParkDropped++; continue; } // pavilions / garage stair-houses in parkland
  let pieces = clipToMap({ outer: o.outer, holes: o.holes });
  // neighbours that overlap a landmark footprint are cut back so nothing clips into the hero model
  let yielded = false;
  pieces = pieces.flatMap((q) => {
    const r = yieldToLandmarks(q);
    if (r === null) return [q];
    yielded = true;
    return r;
  });
  // nothing stands on a bridge deck or its approach
  pieces = pieces.flatMap((q) => {
    const r = clearOfBridges(q);
    if (r === null) return [q];
    yielded = true;
    return r;
  });
  // the 'L' passes over the street: nothing may stand in its corridor
  pieces = pieces.flatMap((q) => {
    const r = clearOfL(q);
    if (r === null) return [q];
    lStats.pieces++;
    yielded = true;
    return r;
  });
  if (!pieces.length) continue;
  if (yielded) o.parts = null;
  if (pieces.length > 1 || pieces[0].outer.length !== o.outer.length) clipped++;
  const est = !(H > 0);
  if (est) estimated++;
  const height = est ? estimateH(o.A) : H;
  if (YARD_GONE.has(o.id) || PARK_GONE.has(o.id)) continue; // (the yards' and the switchyard's sheds: gone, after their draw on the height dice, so no other building's height moves)
  const base = { id: o.id, H: r1(height) };
  if (est) base.est = 1;
  if (o.colour) base.c = o.colour;
  if (o.material) base.mat = o.material;
  if (o.shop) base.shop = o.shop; // (shopfronts.js: dress its street fronts)
  // Printer's Row: the old printing-house lofts along Dearborn between Harrison and Polk are all red brick, with
  // shops and restaurants at street level (the app dresses their fronts)
  if (o.cx > -290 && o.cx < -195 && o.cz > 1240 && o.cz < 1515) { base.mat = 'brick'; base.pr = 1; }
  let partList = null;
  if (o.parts?.length) {
    partList = o.parts
      .filter((p) => !nearHero(p.cx, p.cz))
      .flatMap((p) =>
        clipToMap({ outer: p.outer, holes: p.holes }).flatMap((q) => { const r = clearOfL(q); if (r) lStats.parts++; return r ?? [q]; }).map((q) => ({
          o: rp(q.outer), ...(q.holes.length ? { h: q.holes.map(rp) } : {}),
          H: r1(p.H ?? height), ...(p.m ? { m: r1(p.m) } : {}), ...(p.roof ? { roof: p.roof } : {}), ...(p.colour ? { c: p.colour } : {}),
        }))
      );
    if (partList.length) withParts++;
    else partList = null;
  }
  pieces.forEach((q, i) => {
    // a street really passes through this footprint → ground piece + elevated span over the road
    if (!partList && !(o.m >= 3) && height > SPAN_CLEARANCE + 3 && overlapsCore(q) > 15) {
      const ground = boolOp(ClipType.ctDifference, normPaths([q]), pathsOf(roadFull)).filter(bigEnough(12));
      const air = boolOp(ClipType.ctIntersection, normPaths([q]), pathsOf(roadFull)).filter(bigEnough(12));
      for (const g0 of ground) for (const g of clearOfAlleys(g0) ?? [g0]) {
        buildings.push({ ...base, o: rp(g.outer), ...(g.holes.length ? { h: g.holes.map(rp) } : {}) });
        footprints.push(g);
      }
      for (const a0 of air) {
        const deep = deepZone.length ? boolOp(ClipType.ctIntersection, normPaths([a0]), normPaths(deepZone)).filter(bigEnough(12)) : [];
        const open = deep.length ? boolOp(ClipType.ctDifference, normPaths([a0]), normPaths(deepZone)).filter(bigEnough(12)) : [a0];
        for (const a of open) buildings.push({ ...base, o: rp(a.outer), ...(a.holes.length ? { h: a.holes.map(rp) } : {}), m: SPAN_CLEARANCE });
        for (const a of deep) buildings.push({ ...base, o: rp(a.outer), ...(a.holes.length ? { h: a.holes.map(rp) } : {}) }); // on the ground over the tunnel
      }
      spans++;
      return;
    }
    // ground-standing footprints are cut back out of every street corridor
    const cut = o.m >= 3 ? null : clearOfRoads(q);
    let qs = cut === null ? [q] : cut;
    // ...and out of every alley / service road (an open-air slot where a through-alley ran under it); its parts are
    // cut along with it and stay with the piece they stand on
    let alleyCut = false;
    if (!(o.m >= 3)) qs = qs.flatMap((q1) => { const r = clearOfAlleys(q1); if (r === null) return [q1]; alleyCut = true; return r; });
    qs.forEach((qq, j) => {
      const b = { ...base, o: rp(qq.outer) };
      if (qq.holes.length) b.h = qq.holes.map(rp);
      if (o.m) b.m = r1(o.m);
      const ps = partList && i === 0 && cut === null ? (alleyCut ? partsWithin(partList, qq) : j === 0 ? partList : null) : null;
      if (ps?.length) { b.parts = ps; if (alleyCut) alleyStats.parts++; }
      else if (o.roof && !partList) b.roof = o.roof;
      const arc = !b.parts && !b.m && !b.roof ? arcadeOf(o.id, qq) : null; // (Ida B. Wells' arcades)
      if (arc) b.arc = arc;
      buildings.push(b);
      if (!(o.m >= 3)) footprints.push(qq);
    });
  });
  for (const p of o.parts ?? []) if (!(p.m >= 3) && !nearHero(p.cx, p.cz) && !claimedByLandmark(p)) footprints.push(...clipToMap({ outer: p.outer, holes: [] }).flatMap((q) => clearOfL(q) ?? [q]).flatMap(partClearOfAlleys));
}
console.log(`• road corridors: ${roadStats.trimmed} building footprints trimmed back to the curb, ${roadStats.dropped} removed (${Math.round(roadStats.area)} m²)`);
console.log(`• alley clearance: ${alleyStats.trimmed} building footprints trimmed back out of alleys / service roads (${alleyStats.slots} opened right through, ${alleyStats.parts} pieces keeping their building:parts), ${alleyStats.dropped} removed (${Math.round(alleyStats.area)} m²)`);
console.log(`• bridge clearance: ${bridgeStats.dropped} buildings removed from decks/approaches, ${bridgeStats.trimmed} trimmed back`);
console.log(`• 'L' clearance: trimmed ${lStats.pieces} footprints + ${lStats.parts} building parts (${Math.round(lStats.area)} m² removed, ${lStats.dropped} dropped entirely)`);
// audit: landmark bodies the 'L' would pass through (they keep their hero models, so just report)
for (const l of landmarks) for (const o of l.outlines ?? []) {
  const hit = boolOp(ClipType.ctIntersection, normPaths([{ outer: o, holes: [] }]), lCorridorPaths).reduce((s, p) => s + Math.abs(area(p.outer)), 0);
  if (hit > 1) console.warn(`  ! landmark ${l.id} overlaps the 'L' corridor by ${Math.round(hit)} m²`);
}
console.log(`• buildings: ${buildings.length} (${withParts} with real building:part massing, ${estimated} height-estimated, ${inParkDropped} dropped from parkland, ${clipped} clipped at the map edge, ${spans} split where a street passes under); Willis: ${heroFound.willis ? 'osm' : 'fallback'}, Marina City: ${heroFound.marina.length >= 2 ? 'osm' : 'fallback'}`);

// --- surface parking lots (hand-placed): the open part of a block, inside a sidewalk ring and clear of its
// buildings, lawns and plazas, becomes a street-level asphalt lot (the land shows through), joined to the
// service driveways that already run into it — or given driveways off the nearest streets at `entry` (a point or a list). The
// app paints the stalls and parks the cars. (The Loop lots at Franklin/Randolph, State, and either side of
// Wabash at Harrison reuse the same build: stalls, wheel stops, lot lights, the booth and the parked cars.)
const LOTS = [
  { at: [20, -527], ring: 2.8 }, // Wabash / Hubbard / Rush / Illinois
  { at: [440, -555], ring: 2.8, entry: [445, -578] }, // the gap SW of Illinois & Columbus (way in off Illinois)
  { at: [466, -715], ring: 2.8, entry: [489, -718] }, // the gap SW of Fairbanks & Ohio (way in off Fairbanks)
  // the Loop's vacant parcels
  { at: [-790, 175], ring: 2.8, entry: [-795, 160] }, // the empty lot off N Franklin & W Randolph (way in off Randolph)
  { at: [-75, 1330], ring: 2.8, entry: [-92, 1330] }, // beside State St, Harrison to Balbo (way in off State)
  { at: [-15, 1225], ring: 2.8, entry: [-15, 1200] }, // Wabash & Harrison, west side (way in off Wabash)
  { at: [45, 1230], ring: 2.8, entry: [45, 1245] }, // Wabash & Harrison, east side (way in off Harrison)
  { at: [-589, 1154], ring: 2.8, entry: [-566, 1154] }, // S Financial Pl, west side, north of the building at Ida B. Wells (way in off Financial)
  { at: [-589, 1212], ring: 2.8, entry: [-566, 1212] }, // S Financial Pl, west side, Ida B. Wells to Harrison (way in off Financial)
  { at: [-512, 1195], ring: 2.8, entry: [-562, 1195] }, // S Financial Pl, east side, Ida B. Wells to Harrison (way in off Financial)
  { at: [-810, 978], ring: 2.8, entry: [-810, 984] }, // W Van Buren, north side, S Wacker to S Franklin (way in off Van Buren)
  { at: [-785, 1018], ring: 2.8, entry: [-785, 1003] }, // W Van Buren, south side, S Wacker to S Franklin (way in off Van Buren)
  // Printer's Row: the lot on Dearborn's east side, Harrison to Grace Place (OSM maps only its aisles), ways in where
  // they meet Harrison, Dearborn and Plymouth — the booth by the Harrison one; a wide sidewalk ring so all three streets
  // keep their parking bays (PARK_D + PARK_WALK of walk), and Jones College Prep's drive ending on Plymouth isn't a way in
  { at: [-222, 1300], ring: 5.8, entry: [[-225, 1262], [-232, 1338.5], [-212, 1298]], alleys: false },
  // River North: the drive-in's lot west and south of its forecourt (way in off Ontario; a wide sidewalk ring so Clark St
  // keeps its parking bays, which need PARK_D + PARK_WALK of walk), and the motel's courtyard between its rooms and Ohio
  // St (way in off Ohio; the alleys behind aren't ways in) — no attendant's booth at either
  { at: [-492, -772], ring: 5.8, entry: [-475, -820], booth: false },
  { at: [-585, -760], ring: 2.8, entry: [-585, -749], booth: false, alleys: false },
  // S Wells, west side, 9th to 10th (user, 2026-12-30; OSM maps only its aisles): from the Wells sidewalk to the river,
  // south of River City's drive. box [x0, x1, z0, z1]: the block's open ground runs on north round the planted strip
  // to River City and south to 1010 S Wells, so the lot starts on the strip's line and stops on 10th St's; way in off
  // Wells (the block's service roads are River City's, not ways in)
  { at: [-665, 1725], ring: 2.8, entry: [-615, 1712], alleys: false, box: [-760, -600, 1684, 1763] },
];
/** A driveway from the curb of the street nearest `entry`, square across the sidewalk, `depth` m in (half-width `half`). */
function curbDrive(entry, depth, half) {
  let best = null;
  for (const r of roads) {
    if (r.cls === 'service') continue;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((entry[0] - ax) * dx + (entry[1] - az) * dz) / l2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - entry[0], pz - entry[1]);
      if (!best || d < best.d) best = { d, px, pz, r };
    }
  }
  if (!best) return null;
  const l = best.d || 1, dx = (entry[0] - best.px) / l, dz = (entry[1] - best.pz) / l;
  const cx = best.px + dx * (best.r.w / 2), cz = best.pz + dz * (best.r.w / 2); // the curb
  return { pts: [[cx - dx, cz - dz], [cx + dx * depth, cz + dz * depth]], half, at: [cx, cz, dx, dz], street: best.r.name };
}
const lots = [];
for (const L of LOTS) {
  const blk = blocks.find((b) => inPoly(L.at[0], L.at[1], b));
  if (!blk) { console.warn(`  ! parking lot at ${L.at}: no block there`); continue; }
  const bb = ptsBox(blk.outer, 4), inBox = (p) => p.outer.some(([x, z]) => x > bb.x0 && x < bb.x1 && z > bb.z0 && z < bb.z1);
  const taken = [
    // (wound one way: offsetPolys takes a ring wound the other way for a hole and shrinks it away — Grace Place on Dearborn)
    ...offsetPolys(footprints.filter(inBox).map((f) => ({ outer: oriented(f.outer, true), holes: [] })), 2.2),
    ...offsetPolys([...parks, ...plazas, ...landmarkOutlines.map((l) => ({ outer: l.outer, holes: [] })), ...lotKeepOut].filter(inBox), 1.0),
  ];
  let inner = offsetPolys([blk], -L.ring);
  if (L.box) { const [x0, x1, z0, z1] = L.box; inner = boolOp(ClipType.ctIntersection, normPaths(inner), normPaths([{ outer: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [] }])); }
  if (taken.length) inner = boolOp(ClipType.ctDifference, normPaths(inner), normPaths(taken));
  inner = offsetPolys(offsetPolys(inner.filter(bigEnough(150)), -1), 1).filter(bigEnough(150)); // no slivers
  // no stalls or parked cars under the 'L' (the same corridor the buildings are kept out of)
  inner = inner.flatMap((p) => clearOfL(p) ?? [p]);
  // the open piece holding the lot's anchor point (or the biggest)
  inner.sort((p, q) => (inPoly(L.at[0], L.at[1], q) - inPoly(L.at[0], L.at[1], p)) || Math.abs(area(q.outer)) - Math.abs(area(p.outer)));
  inner = inner.slice(0, 1);
  // driveways: service roads ending at (or in) the block run on through the sidewalk ring into the lot
  const drives = [];
  const near = (x, z) => inPoly(x, z, blk) || segDist(x, z, blk.outer.concat([blk.outer[0]])) < 4;
  for (const r of L.alleys === false ? [] : roads) {
    if (r.cls !== 'service') continue;
    for (const [i, j] of [[0, 1], [r.pts.length - 1, r.pts.length - 2]]) {
      const [x, z] = r.pts[i], [qx, qz] = r.pts[j];
      if (!near(x, z)) continue;
      const l = Math.hypot(x - qx, z - qz) || 1, dx = (x - qx) / l, dz = (z - qz) / l;
      drives.push({ pts: [[qx, qz], [x + dx * (L.ring + 3.5), z + dz * (L.ring + 3.5)]], half: r.w / 2, at: [x, z, dx, dz] });
    }
  }
  if (L.entry && !drives.length) {
    for (const e of Array.isArray(L.entry[0]) ? L.entry : [L.entry]) { // (one way in, or a list of them)
      const d = curbDrive(e, L.ring + 4.5, 3.4);
      if (d) drives.push(d);
    }
  }
  const conn = drives.length ? boolOp(ClipType.ctIntersection, normPaths(bufferLines(drives, EndType.etOpenButt)), normPaths([blk])) : [];
  const lot = boolOp(ClipType.ctUnion, normPaths([...inner, ...conn]), null).filter(bigEnough(200)).sort((a, b) => Math.abs(area(b.outer)) - Math.abs(area(a.outer)))[0];
  if (!lot) continue;
  blocks = boolOp(ClipType.ctDifference, normPaths(blocks), normPaths([lot])).filter(bigEnough(25));
  lots.push({ ...roundPoly(lot), drives: drives.map((d) => d.at.map((v) => +v.toFixed(3))), ...(L.booth === false ? { booth: false } : {}) });
}
console.log(`• parking lots: ${lots.length} (${lots.map((l) => `${Math.round(Math.abs(area(l.outer)))} m², ${l.drives.length} driveways`).join('; ')})`);

// --- gas stations (FUEL_STATIONS): the parcel inside its sidewalk ring, clear of the neighbours (a raised apron left in
// front of the store), drops to a street-level forecourt joined to the streets by wide curb cuts. Out: the forecourt,
// its driveways, the canopy (centre, long axis, length × depth), the store's ring and the price sign's spot.
const FUEL_RING = 2.8, FUEL_DRIVE = 4.2, CANOPY_MIN_DEP = 9;
// the freight embankment's inner faces (freight.js RAIL.W 16 + PAD 1.6): a store is cut off short of the wall
const FREIGHT_IN = { outer: [[minX + 17.6, minZ + 17.6], [maxX + 50, minZ + 17.6], [maxX + 50, maxZ - 17.6], [minX + 17.6, maxZ - 17.6]], holes: [] };
const fuel = [];
for (const S of FUEL_STATIONS) {
  const blk = blocks.find((b) => inPoly(S.at[0], S.at[1], b));
  const st = fuelStores.get(S.id);
  if (!blk || !st) { console.warn(`  ! gas station ${S.id}: ${blk ? 'no store' : 'no block there'} — skipped`); continue; }
  const [x0, x1, z0, z1] = S.site;
  const siteP = { outer: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [] };
  const store = boolOp(ClipType.ctIntersection, normPaths([{ outer: st.ring, holes: [] }]), normPaths([FREIGHT_IN])).filter(bigEnough(12))[0];
  if (!store) { console.warn(`  ! gas station ${S.id}: the store is behind the freight wall — skipped`); continue; }
  if (st.drawn) footprints.push({ outer: store.outer, holes: [] }); // (a hand-drawn store collides like any building)
  const bb = ptsBox(blk.outer, 4), inBox = (p) => p.outer.some(([x, z]) => x > bb.x0 && x < bb.x1 && z > bb.z0 && z < bb.z1);
  const own = (p) => inRing(...centroid(p.outer), store.outer);
  const taken = [
    ...offsetPolys(footprints.filter((f) => inBox(f) && !own(f)).map((f) => ({ outer: f.outer, holes: [] })), 2.2),
    ...offsetPolys([store], 1.2), // the apron along the store's front
    ...offsetPolys([...parks, ...plazas, ...landmarkOutlines.filter((l) => !own(l)).map((l) => ({ outer: l.outer, holes: [] })), ...lotKeepOut].filter(inBox), 1.0),
  ];
  let court = boolOp(ClipType.ctIntersection, normPaths(offsetPolys([blk], -FUEL_RING)), normPaths([siteP]));
  court = boolOp(ClipType.ctDifference, normPaths(court), normPaths(taken));
  court = offsetPolys(offsetPolys(court.filter(bigEnough(60)), -1), 1).filter(bigEnough(60)); // no slivers
  court.sort((p, q) => (inPoly(S.at[0], S.at[1], q) - inPoly(S.at[0], S.at[1], p)) || Math.abs(area(q.outer)) - Math.abs(area(p.outer)));
  const drives = S.entries.map((e) => curbDrive(e, FUEL_RING + 4.5, FUEL_DRIVE)).filter(Boolean);
  const conn = drives.length ? boolOp(ClipType.ctIntersection, normPaths(bufferLines(drives, EndType.etOpenButt)), normPaths([blk])) : [];
  const lot = boolOp(ClipType.ctUnion, normPaths([...court.slice(0, 1), ...conn]), null).filter(bigEnough(200)).sort((a, b) => Math.abs(area(b.outer)) - Math.abs(area(a.outer)))[0];
  if (!lot) { console.warn(`  ! gas station ${S.id}: no room for a forecourt — skipped`); continue; }
  blocks = boolOp(ClipType.ctDifference, normPaths(blocks), normPaths([lot])).filter(bigEnough(25));
  // the canopy: OSM's roof outline (its long axis, at least CANOPY_MIN_DEP deep) or the spec's own
  let cp;
  if (typeof S.canopy === 'number') {
    const w = ways.get(S.canopy);
    const ring = w ? wayPts(w).slice(0, -1) : [];
    if (ring.length < 3) { console.warn(`  ! gas station ${S.id}: canopy outline ${S.canopy} not found — skipped`); continue; }
    const o = obbOf(ring), long = o.hw >= o.hd;
    const ux = long ? Math.cos(o.rot) : Math.sin(o.rot), uz = long ? -Math.sin(o.rot) : Math.cos(o.rot);
    cp = { at: [o.cx, o.cz], along: [ux, uz], len: 2 * Math.max(o.hw, o.hd), dep: 2 * Math.min(o.hw, o.hd) };
  } else cp = S.canopy;
  const L = Math.hypot(...cp.along), ux = cp.along[0] / L, uz = cp.along[1] / L, dep = Math.max(cp.dep, CANOPY_MIN_DEP);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cp.at[0] + (ux * a * cp.len) / 2 - (uz * b * dep) / 2, cp.at[1] + (uz * a * cp.len) / 2 + (ux * b * dep) / 2]);
  // (the canopy may overhang the sidewalk a little: its corners a metre in must be over the forecourt)
  const outside = corners.filter(([x, z]) => !inPoly(x + Math.sign(cp.at[0] - x), z + Math.sign(cp.at[1] - z), lot)).length;
  if (outside) console.warn(`  ! gas station ${S.id}: ${outside} canopy corner(s) off the forecourt`);
  if (!inPoly(S.sign[0], S.sign[1], lot) || drives.some((d) => segDist(S.sign[0], S.sign[1], d.pts) < d.half + 1)) console.warn(`  ! gas station ${S.id}: the price sign isn't on the forecourt clear of the driveways`);
  fuel.push({
    id: S.id, ...roundPoly(lot), drives: drives.map((d) => d.at.map((v) => +v.toFixed(3))),
    canopy: { x: r1(cp.at[0]), z: r1(cp.at[1]), ux: +ux.toFixed(4), uz: +uz.toFixed(4), len: r1(cp.len), dep: r1(dep) },
    store: rp(store.outer), sign: S.sign,
  });
  console.log(`  ${S.id}: ${Math.round(Math.abs(area(lot.outer)))} m² forecourt, curb cuts on ${drives.map((d) => d.street ?? '?').join(', ')}; canopy ${r1(cp.len)} × ${r1(dep)} m; store ${Math.round(Math.abs(area(store.outer)))} m²`);
}
console.log(`• gas stations: ${fuel.length}`);

// --- colliders: cleaned union of footprints + water edges -------------------------------------
const cleanRings = (polys, minA, keepClear = null) => {
  const paths = Clipper.CleanPolygons(Clipper.SimplifyPolygons(normPaths(polys.map((p) => ({ outer: p.outer, holes: [] }))), PolyFillType.pftNonZero), 0.15 * SC);
  const merged = boolOp(ClipType.ctUnion, paths, null);
  return (keepClear ? boolOp(ClipType.ctDifference, pathsOf(merged.map((p) => ({ outer: p.outer, holes: [] }))), pathsOf(keepClear)) : merged)
    .map((p) => simplifyRing(p.outer, 0.2)) // courtyards are unreachable: collide with the outer ring only
    .filter((r) => r.length >= 3 && Math.abs(area(r)) >= minA)
    .map(rp);
};
// (Ida B. Wells' arcades: the walk under the fronts is open, the piers at the kerb solid)
const colliders = { buildings: [...cleanRings(footprints, 4, [...roadCore, ...arcadeOpen]), ...arcadePiers.map((p) => rp(p.outer))], water: cleanRings(railings, 1) };
console.log(`• colliders: ${colliders.buildings.length} building rings (from ${footprints.length} footprints), ${colliders.water.length} waterfront rings`);
console.log(`• arcades: ${arcadeStats.length} fronts (${arcadeStats.join(' · ')}), ${arcadePiers.length} piers`);

// --- barricades: Lower Wacker portals + map-boundary exits -------------------------------------
const barricades = [];
const addBarricade = (x, z, ax, az, length, kind, own = false) => {
  if (x < minX + 2 || x > maxX - 2 || z < minZ + 2 || z > maxZ - 2) return;
  if (!own && barricades.some((b) => Math.hypot(b.x - x, b.z - z) < 12)) return; // (`own`: a dive's, its street's own pit — two can sit side by side)
  const L = Math.hypot(ax, az) || 1;
  const rec = { x: r1(x), z: r1(z), ax: +(ax / L).toFixed(3), az: +(az / L).toFixed(3), len: r1(length), kind };
  barricades.push(rec);
  return rec;
};
/** Shorten a barricade so it never reaches into another street's lanes (e.g. a ramp forking off LSD). */
function trimBarricade(rec, feeder) {
  const others = roads.filter((o) => o !== feeder && o.cls !== 'service' && o.pts.some(([x, z]) => Math.hypot(x - rec.x, z - rec.z) < 80));
  const blocked = (x, z) => others.some((o) => segDist(x, z, o.pts) < o.w / 2 - 0.3);
  let lo = 0, hi = 0;
  while (lo < rec.len / 2 && !blocked(rec.x - rec.ax * (lo + 0.5), rec.z - rec.az * (lo + 0.5))) lo += 0.5;
  while (hi < rec.len / 2 && !blocked(rec.x + rec.ax * (hi + 0.5), rec.z + rec.az * (hi + 0.5))) hi += 0.5;
  if (lo + hi < 1.5) { rec.drop = 1; return; } // it would stand in another street's lanes
  if (lo + hi < rec.len - 0.01) {
    const mid = (hi - lo) / 2;
    rec.x = r1(rec.x + rec.ax * mid);
    rec.z = r1(rec.z + rec.az * mid);
    rec.len = r1(Math.max(2.6, lo + hi));
  }
}
// Lower Wacker portals: the ramp actually dips below the street into a tunnel mouth
const portalRamps = [];
for (const ex of exits) {
  const pts = ex.atStart ? ex.edge.pts : ex.edge.pts.slice().reverse();
  const [x0, z0] = pts[0];
  const [x1, z1] = plSample(pts, Math.min(5, plLength(pts) * 0.5));
  addBarricade(x1, z1, -(z1 - z0), x1 - x0, ex.edge.road.w + 1, 'boundary');
}
const keptAt = new Map();
for (const r of roads) r.ids.forEach((id, i) => {
  if (!keptAt.has(id)) keptAt.set(id, []);
  keptAt.get(id).push({ r, i });
});
let portals = 0;
for (const [id, uw] of undergroundNodes) {
  if (joinedIds.has(id)) continue;
  const uses = keptAt.get(id)?.filter((u) => u.r.cls !== 'service');
  const p = P(id);
  if (!uses?.length || !p || !inBounds(...p)) continue;
  const ui = uw.nodes.indexOf(id);
  const nb = P(uw.nodes[ui === 0 ? 1 : ui - 1]);
  if (!nb) continue;
  portals++;
  const rampW = roadWidth(uw.tags, onewayDir(uw.tags) !== 0);
  // a dead end: the street ends here — or a fork of streets all starting here and heading away from the tunnel
  // (Lower Wacker surfacing into its Lake Shore Drive links), so the pit opens right where they start
  const ends = uses.every((u) => u.i === 0 || u.i === u.r.ids.length - 1);
  const away = uses.every((u) => { const q = u.r.pts[u.i === 0 ? 1 : u.i - 1]; return (q[0] - p[0]) * (nb[0] - p[0]) + (q[1] - p[1]) * (nb[1] - p[1]) < 0; });
  const deadEnd = ends && (uses.length === 1 || away);
  // the underground way, walking away from the portal node into the tunnel
  const tunnel = (ui === 0 ? uw.nodes : uw.nodes.slice(0, ui + 1).reverse()).map(P).filter(Boolean);
  let rec = null, pitStart = null;
  if (deadEnd) {
    const { r, i } = uses[0];
    const q = r.pts[i === 0 ? 1 : i - 1];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const back = Math.min(4, L * 0.5);
    rec = addBarricade(p[0] + ((q[0] - p[0]) / L) * back, p[1] + ((q[1] - p[1]) / L) * back, -(q[1] - p[1]), q[0] - p[0], r.w + 1, 'lower-wacker');
    if (rec) trimBarricade(rec, r);
    pitStart = 0;
  } else {
    const ux = nb[0] - p[0], uz = nb[1] - p[1];
    const L = Math.hypot(ux, uz) || 1;
    const off = Math.max(...uses.map((u) => u.r.w)) / 2 + 2.5;
    rec = addBarricade(p[0] + (ux / L) * off, p[1] + (uz / L) * off, -uz, ux, rampW + 1, 'lower-wacker');
    if (rec) rec.through = 1; // beside a through street: only meaningful if a ramp pit gets carved
    pitStart = off + 0.6;
  }
  // a street running into its own pit: the pit carries on its carriageway (its width, lanes and one-way paint) so it
  // reads as the same road going down, not a wider / narrower slot cut beside it (user, 2026-12-17); a fork of links
  // or a through street keeps the tunnel's own size
  const feeder = deadEnd && uses.length === 1 ? uses[0].r : null;
  const lane = feeder ? { w: feeder.w, lanes: feeder.lanes, one: feeder.one ? 1 : 0 } : { w: rampW, lanes: Math.max(1, parseInt(uw.tags.lanes, 10) || Math.round(rampW / 3.6)), one: onewayDir(uw.tags) ? 1 : 0 };
  if (rec && tunnel.length >= 2) portalRamps.push({ rec, p, tunnel, pitStart, ...lane, id });
}
for (const dr of diveRamps) {
  const [px, pz] = dr.top, [qx, qz] = dr.back, L = Math.hypot(qx - px, qz - pz) || 1, back = Math.min(4, L * 0.5);
  const rec = addBarricade(px + ((qx - px) / L) * back, pz + ((qz - pz) / L) * back, -(qz - pz), qx - px, dr.road.w + 1, 'lower-wacker', true);
  if (rec) { trimBarricade(rec, dr.road); portalRamps.push({ rec, p: dr.top, tunnel: dr.ramp, pitStart: 0, w: dr.road.w, lanes: dr.road.lanes, one: dr.road.one ? 1 : 0, id: dr.id }); }
}
// Carve each ramp pit: the first ~36 m of the tunnel approach, kept clear of buildings, water and
// every street except the one feeding the portal (so nothing else ever floats over the hole).
const RAMP_LEN = 36, RAMP_DEPTH = 3.8;
const blockedForPits = [...footprints, ...landmarkOutlines.map((l) => ({ outer: l.outer, holes: [] })), ...water, ...bridgeClear]; // never in a bridge approach
const ramps = [];
let trimmedPits = 0;
for (const pr of portalRamps) {
  const L = plLength(pr.tunnel);
  if (L < pr.pitStart + 12) continue;
  const len = Math.min(RAMP_LEN, L - pr.pitStart);
  const pts = plSub(pr.tunnel, pr.pitStart, pr.pitStart + len);
  const feeders = roads.filter((r) => r.ids.includes(pr.id));
  const others = roads.filter((r) => !feeders.includes(r) && r.cls !== 'service');
  let pit = bufferLines([{ pts, half: pr.w / 2 }]);
  // flat (not round) ends: trim to the perpendicular slab between the two end cuts
  const [a0, a1] = [pts[0], pts[1]], [b0, b1] = [pts[pts.length - 2], pts[pts.length - 1]];
  const cut = (p0, p1, back) => {
    const ux = p1[0] - p0[0], uz = p1[1] - p0[1], l = Math.hypot(ux, uz) || 1, nx = -uz / l, nz = ux / l, tx = ux / l, tz = uz / l;
    const o = back ? p1 : p0, s = back ? 1 : -1, W = pr.w + 20;
    return { outer: [[o[0] + nx * W, o[1] + nz * W], [o[0] - nx * W, o[1] - nz * W], [o[0] - nx * W + tx * s * 30, o[1] - nz * W + tz * s * 30], [o[0] + nx * W + tx * s * 30, o[1] + nz * W + tz * s * 30]], holes: [] };
  };
  pit = boolOp(ClipType.ctDifference, normPaths(pit), normPaths([cut(a0, a1, false), cut(b0, b1, true)]));
  const nearOthers = others.filter((r) => r.pts.some(([x, z]) => Math.hypot(x - pts[0][0], z - pts[0][1]) < 120));
  const sub = [...bufferLines(nearOthers.map((r) => ({ pts: r.pts, half: r.w / 2 + 0.5 }))), ...blockedForPits.filter((f) => f.outer.some(([x, z]) => Math.hypot(x - pts[0][0], z - pts[0][1]) < 120))];
  if (sub.length) pit = boolOp(ClipType.ctDifference, normPaths(pit), normPaths(sub));
  // keep the piece that touches the barricade end
  pit = pit.filter(bigEnough(40)).sort((a, b) => Math.hypot(centroid(a.outer)[0] - pts[0][0], centroid(a.outer)[1] - pts[0][1]) - Math.hypot(centroid(b.outer)[0] - pts[0][0], centroid(b.outer)[1] - pts[0][1])).slice(0, 1);
  if (!pit.length) continue;
  // how far down the centreline the pit really reaches → the tunnel mouth sits there
  let reach = 0;
  for (let s = 0; s <= len; s += 0.5) { const [x, z] = plSample(pts, s); if (inPoly(x, z, pit[0])) reach = s; else if (s > 2) break; }
  if (reach < 10) continue;
  // the hole ends at the tunnel mouth: nothing dug past where the ramp goes under (a walled slot left beyond the
  // mouth beside the next street read as concrete across the road — Randolph at Field Blvd)
  if (reach < len - 0.5) {
    const upTo = bufferLines([{ pts: plSub(pts, 0, reach + 0.4), half: pr.w / 2 + 0.05 }], EndType.etOpenButt);
    const kept = boolOp(ClipType.ctIntersection, normPaths(pit), normPaths(upTo)).filter(bigEnough(30)).sort((a, b) => Math.abs(area(b.outer)) - Math.abs(area(a.outer)));
    if (kept.length) { pit = kept.slice(0, 1); trimmedPits++; }
  }
  pr.rec.ramp = ramps.length;
  ramps.push({ pts: rp(plSub(pts, 0, reach).filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 0.05)), w: r1(pr.w), lanes: pr.lanes, one: pr.one, depth: RAMP_DEPTH * Math.min(1, reach / RAMP_LEN) + 0.0, poly: roundPoly(pit[0]) });
}
if (ramps.length) {
  const pitPaths = normPaths(ramps.map((r) => r.poly));
  land = boolOp(ClipType.ctDifference, normPaths(land), pitPaths);
  blocks = boolOp(ClipType.ctDifference, normPaths(blocks), pitPaths).filter(bigEnough(25));
  for (const list of [parks, plazas]) {
    const kept = list.flatMap((p) => boolOp(ClipType.ctDifference, normPaths([p]), pitPaths).filter(bigEnough(4)).map((q) => ({ ...q, ...(p.name ? { name: p.name } : {}) })));
    list.length = 0;
    list.push(...kept);
  }
}
// a portal beside a through street with no carved ramp guards nothing visible (it would only stand
// in a median or across lanes, e.g. on the Lake Shore Drive bridge approach) — drop it
{
  const before = barricades.length;
  for (let i = barricades.length - 1; i >= 0; i--) {
    const b = barricades[i];
    if ((b.kind === 'lower-wacker' && b.through && b.ramp == null) || (b.drop && b.ramp == null)) barricades.splice(i, 1);
  }
  for (const b of barricades) { delete b.through; delete b.drop; }
  ramps.forEach((r, i) => { r.barricade = barricades.findIndex((b) => b.ramp === i); });
  console.log(`• Lower Wacker: ${ramps.length} ramp pits carved into tunnel mouths (of ${portalRamps.length} portals, ${trimmedPits} trimmed back to the mouth); ${before - barricades.length} through-street portals without a ramp left open`);
}
// --- CTA subway entrances: Red Line under State St, Blue Line under Dearborn St (Loop stations) -----
// Real stairwells cut into the sidewalk next to the curb, just past each station corner's crosswalk.
const subway = [];
{
  const SUB = [{ street: 'State', line: 'red' }, { street: 'Dearborn', line: 'blue' }];
  const STOPS = ['Lake', 'Washington', 'Monroe', 'Jackson'];
  const nameOf = (e) => baseName(e.road.name ?? '') ?? '';
  const atNode = new Map();
  for (const e of edges) for (const n of [e.a, e.b]) (atNode.get(n) ?? atNode.set(n, []).get(n)).push(e);
  const W = 2.5, LEN = 7.4;
  const holes = [];
  const fits = (cx, cz, ux, uz) => {
    const rx = -uz, rz = ux;
    const pts = [];
    for (const a of [-LEN / 2 - 0.4, 0, LEN / 2 + 0.4]) for (const l of [-W / 2 - 0.4, 0, W / 2 + 0.4]) pts.push([cx + ux * a + rx * l, cz + uz * a + rz * l]);
    return pts.every(([x, z]) => blocks.some((b) => inPoly(x, z, b))) &&
      !pts.some(([x, z]) => footprints.some((f) => inPoly(x, z, f)) || landmarkOutlines.some((l) => inRing(x, z, l.outer)) || bridgeClear.some((b) => inPoly(x, z, b)) || ramps.some((r) => inPoly(x, z, r.poly)));
  };
  for (const { street, line } of SUB) {
    for (const [n, es] of atNode) {
      const mine = es.filter((e) => nameOf(e) === street && e.road.cls !== 'service');
      const cross = es.find((e) => STOPS.includes(nameOf(e)));
      if (!mine.length || !cross) continue;
      const clear = Math.max(...es.filter((e) => e.road.cls !== 'service').map((e) => e.road.w)) / 2 + 1.5;
      let side = 1;
      for (const e of mine) {
        const pts = e.a === n ? e.pts : e.pts.slice().reverse();
        const L = plLength(pts);
        if (L < clear + 16) continue;
        const s = clear + 4.5 + LEN / 2;
        const [ax, az] = plSample(pts, s - 1), [bx, bz] = plSample(pts, s + 1);
        const ul = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / ul, uz = (bz - az) / ul;
        const [mx, mz] = plSample(pts, s);
        for (const sd of [side, -side]) {
          const off = e.road.w / 2 + 0.55 + W / 2;
          const cx = mx - uz * off * sd, cz = mz + ux * off * sd;
          if (!fits(cx, cz, ux, uz)) continue;
          subway.push({ x: r1(cx), z: r1(cz), ux: +ux.toFixed(3), uz: +uz.toFixed(3), line, station: `${street}/${nameOf(cross)}` });
          const rx = -uz, rz = ux, hl = LEN / 2, hw = W / 2;
          holes.push({ outer: [[cx - ux * hl - rx * hw, cz - uz * hl - rz * hw], [cx + ux * hl - rx * hw, cz + uz * hl - rz * hw], [cx + ux * hl + rx * hw, cz + uz * hl + rz * hw], [cx - ux * hl + rx * hw, cz - uz * hl + rz * hw]], holes: [] });
          break;
        }
        side = -side; // the opposite sidewalk for the next arm
      }
    }
  }
  if (holes.length) {
    const hp = normPaths(holes);
    land = boolOp(ClipType.ctDifference, normPaths(land), hp);
    blocks = boolOp(ClipType.ctDifference, normPaths(blocks), hp).filter(bigEnough(25));
  }
  console.log(`• CTA subway entrances: ${subway.length} stairwells (${subway.filter((q) => q.line === 'red').length} Red / State, ${subway.filter((q) => q.line === 'blue').length} Blue / Dearborn)`);
}
console.log(`• barricades: ${barricades.length} (${barricades.filter((b) => b.kind === 'lower-wacker').length} at ${portals} below-grade portals, ${barricades.filter((b) => b.kind === 'boundary').length} at map exits)`);

// --- street parking: bays for parked cars down the sides of the streets that really have them -----------------
// OSM's `lanes` counts travel lanes only, so the bake's carriageway has no parking lane and that width went to the
// sidewalk (Dearborn's west walk is ~9 m wide where the real street has its parked cars and two-way bike lane).
// Where the real street parks along a side — OSM parking:* tags, OSM's separately mapped street-parking strips, or
// what we know of the street (KERB_PARKING) — and the walk can give PARK_D back and still leave PARK_WALK, the curb
// steps out into a bay wholly outside the travel lanes (traffic, stops and closures all keep to `w`). Bays stop
// short of crosswalks, alleys, driveways, bridge approaches, portals, the rail cuts and the map edge; the app parks
// the cars in them (street-parking.js).
const PARK_D = 2.5; // bay depth: a 2.3 m car with a little room either side
const PARK_T = 2.5; // the curb's 45° return at each end of a bay
const PARK_WALK = 3.0; // sidewalk left between a bay and the building line
const PARK_CORNER = 9.5; // the car zone starts this far past a junction's clearance (the crosswalk + 20 ft, as the city rule)
const PARK_MIN = 6.5; // shortest car zone worth a bay (one car)
// what we know of the real streets: curb parking on these sides (compass side of the curb), box = [x0, x1, z0, z1]
const KERB_PARKING = [
  { re: /\bDearborn St$/, box: [-420, -140, -2200, 1118], sides: 'W' }, // parked cars buffer the two-way bike lane (OSM: left=separate, right=no)
  { re: /\bDearborn St$/, box: [-420, -140, 1118, 2200], sides: 'NSEW' }, // Printer's Row
  { re: /\bWabash Ave$/, sides: 'NSEW' }, // under the L in the Loop too
  { re: /\b(Clark|State|Wells) St$/, box: [-700, 0, -2200, -70], sides: 'NSEW' }, // north of the river
  { re: /\b(Rush|Hubbard|Erie|Huron|Superior) St$|\bChicago Ave$/, sides: 'NSEW' },
  { re: /\bIllinois St$|\bGrand Ave$/, box: [-1200, 150, -800, -400], sides: 'NSEW' }, // River North, west of Michigan
  { re: /\b(Pearson|Chestnut|Walton|Oak|Elm|Maple|Cedar|Locust|Hill|Division|Wendell) St$|\b(Delaware|Bellevue|Walton|Institute) Pl$|\bAstor St$|\bState Pkwy$|\bDewitt Pl$/, sides: 'NSEW' }, // the Gold Coast
  { re: /\b(Saint Clair St|McClurg Ct|Fairbanks Ct)$/, sides: 'NSEW' }, // Streeterville
  { re: /\bLake St$/, box: [-880, 175, -60, 60], sides: 'NSEW' }, // under the L
  { re: /\bVan Buren St$/, box: [-880, 175, 930, 1050], sides: 'NSEW' }, // under the L
  { re: /\b(Federal St|Plymouth Ct)$/, sides: 'NSEW' },
  { re: /\b(Harrison|Polk|8th|9th|11th) St$|\bBalbo Ave$|\bIndiana Ave$/, sides: 'NSEW' }, // the South Loop
];
// never, unless OSM maps parking there: the avenues and drives, the Loop's bus streets, the private and hand-made drives
const NO_KERB_PARKING = [
  { re: /Michigan Ave$|Lake Shore Dr$|Wacker (Dr|Pl)$|LaSalle (Dr|St)$|Ida B\. Wells|Congress|Roosevelt Rd$|\b(Washington|Madison) St$|Columbus Dr$|Streeter Dr$|Solidarity Dr$|Dock St$|\b(Balbo|Monroe|Jackson|Randolph) Dr$|Field Blvd$|Upper |Lower / },
  { re: /Cityfront|North Water|Wolf Point|Merchandise Mart|Harbor Dr|\bNew St$|Park Dr$|Waterside|River Dr$|Westshore|Peshtigo|Benton Pl|South Water|Stetson|Beaubien|Tower Ct|Garage|Entrance|Taxi Lane|Drop Off|Bus Lane|Breakwater/ },
  { re: /\bState St$/, box: [-300, 0, -70, 1118] }, // the State Street mall: buses and wide walks
  { re: /\b(Grand Ave|Illinois St)$/, box: [150, 3000, -800, -400] }, // out to Navy Pier
];
const DEARBORN_PARK = [[-362, 1499], [-114, 1494], [-110, 2036], [-354, 2040]]; // walled (south-loop.js): no bays into it
// hand-placed laybys: a hotel's pull-in for its guests, stepped out of the walk like a bay (deeper, with longer
// returns) whatever the street's parking rule, only where the walk keeps PARK_WALK. `k` names it for the app (the
// Congress Plaza Hotel's canopy hangs over the walk behind it, congress-hotel.js); box = the stretch of curb; way =
// the OSM drive it stands for (not a street of its own in the game, so not a mouth to keep clear of)
const LAYBYS = [
  { k: 'congress', re: /^S Michigan Ave$/, side: 'W', box: [140, 165, 1156, 1181], d: 3.6, t: 4.0, way: 1301638772 }, // 520 S Michigan: OSM's one-way guest drive, in off Michigan at z 1159, back out where the fourth lane starts
];
const kerbParking = [];
{
  const D = PARK_D, T = PARK_T;
  const inBoxOf = (b, x, z) => !b || (x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3]);
  // OSM's parking:* tags, per side of the way (its left / right = our −1 / +1: edges keep the way's direction)
  const YES = /^(lane|street_side|yes|parallel|diagonal|perpendicular|on_street|half_on_kerb|on_kerb|marked|layby|inline|painted_area_only)$/;
  const NO = /^(no|no_parking|no_stopping|no_standing|fire_lane)$/;
  const tagSides = (t) => {
    const out = { [-1]: null, [1]: null };
    const put = (sides, v) => {
      if (v == null) return;
      const y = YES.test(v) ? 'yes' : NO.test(v) ? 'no' : null;
      if (y) for (const s of sides) out[s] ??= y;
    };
    for (const [sides, k] of [[[-1], 'left'], [[1], 'right'], [[-1, 1], 'both']]) {
      put(sides, t[`parking:${k}`]);
      put(sides, t[`parking:lane:${k}`]);
      for (const o of ['parallel', 'diagonal', 'perpendicular']) {
        const v = t[`parking:lane:${k}:${o}`];
        if (v != null) put(sides, /on_street|street_side|on_kerb|half_on_kerb|painted_area_only/.test(v) ? 'yes' : v);
      }
    }
    if (t.parking === 'lane' || t.parking === 'street_side') put([-1, 1], 'yes');
    if (t.parking === 'no') put([-1, 1], 'no');
    return out;
  };
  // polygon layers on a 50 m grid
  const CELL = 50, key = (i, j) => i * 4096 + j;
  const grid = (polys) => {
    const g = new Map();
    for (const p of polys) {
      const b = bboxOf(p.outer);
      for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) (g.get(key(i, j)) ?? g.set(key(i, j), []).get(key(i, j))).push(p);
    }
    return g;
  };
  const hit = (g, x, z) => (g.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []).some((p) => inPoly(x, z, p));
  const walkG = grid(blocks);
  const solidG = grid([...footprints, ...landmarkOutlines.map((l) => ({ outer: l.outer, holes: [] }))]);
  const lawnG = grid(parks);
  const softG = grid([...parks, ...plazas, ...railings, ...cuts, ...bridgeClear, ...ramps.map((r) => r.poly), ...greenFeatures.filter((f) => f.tags.leisure === 'garden')]); // (gardens: the curbside planting beds stay)
  // every other street, alley and driveway, as segments on the grid (for the gaps at their mouths), plus the rail lines
  const segG = new Map();
  const addSeg = (ax, az, bx, bz, half, name, way = null) => {
    const s = { ax, az, bx, bz, half, name, way };
    for (let i = Math.floor((Math.min(ax, bx) - half - 6) / CELL); i <= Math.floor((Math.max(ax, bx) + half + 6) / CELL); i++)
      for (let j = Math.floor((Math.min(az, bz) - half - 6) / CELL); j <= Math.floor((Math.max(az, bz) + half + 6) / CELL); j++) (segG.get(key(i, j)) ?? segG.set(key(i, j), []).get(key(i, j))).push(s);
  };
  const addLine = (pts, half, name, way) => { for (let i = 1; i < pts.length; i++) addSeg(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], half, name, way); };
  for (const r of roads) addLine(r.pts, r.w / 2, r.name ?? '', r.id);
  for (const w of ways.values()) {
    const t = w.tags;
    if (t.highway !== 'service' || !/driveway|parking_aisle|drive-through/.test(t.service ?? '') || underground(t)) continue;
    addLine(wayPts(w), 2.5, '', w.id);
  }
  for (const rl of rails) addLine(rl.pts, 3.5, '#rail');
  if (metra) addLine(metra.pts, metra.hw + 8, '#rail');
  if (unionCut) addLine(unionCut.pts, unionCut.hw + 8, '#rail');
  const nearOther = (x, z, name, own = null) => (segG.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []).some((s) => s.name !== name && (own == null || s.way !== own) && segDist(x, z, [[s.ax, s.az], [s.bx, s.bz]]) < s.half + 2.5); // (own: the OSM drive a layby stands for)
  const offEdge = (x, z) => x - minX < 45 || maxX - x < 45 || z - minZ < 45 || maxZ - z < 45;
  const nearThings = (x, z) =>
    barricades.some((b) => Math.abs(b.x - x) < 25 && Math.abs(b.z - z) < 25) ||
    subway.some((q) => Math.hypot(q.x - x, q.z - z) < 7) ||
    lots.some((l) => l.drives.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 9)) ||
    fuel.some((f) => f.drives.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < FUEL_DRIVE + 5)) ||
    inRing(x, z, DEARBORN_PARK) || (CAMPUS && inCampusLand(x, z));

  // OSM's own street-parking strips → yes / no stretches along an edge side
  const segAll = [];
  for (const e of edges) {
    if (e.road.cls === 'service') continue;
    let acc = 0;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], L = Math.hypot(bx - ax, bz - az);
      segAll.push({ e, ax, az, bx, bz, L, s: acc });
      acc += L;
    }
  }
  const onEdge = (x, z) => {
    let best = null;
    for (const g of segAll) {
      if (Math.min(g.ax, g.bx) - 30 > x || Math.max(g.ax, g.bx) + 30 < x || Math.min(g.az, g.bz) - 30 > z || Math.max(g.az, g.bz) + 30 < z) continue;
      const dx = g.bx - g.ax, dz = g.bz - g.az, t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / (g.L * g.L || 1)));
      const d = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t);
      if (!best || d < best.d) best = { d, e: g.e, s: g.s + t * g.L, sd: -dz * (x - g.ax) + dx * (z - g.az) >= 0 ? 1 : -1 };
    }
    return best;
  };
  const strips = new Map(); // edge → { [sd]: [{ s0, s1, yes, priv }] }
  let mapped = 0;
  for (const el of raw.parking?.elements ?? []) {
    const pts = el.geometry ? el.geometry.map((g) => proj(g.lon, g.lat)) : el.lat != null ? [proj(el.lon, el.lat)] : [];
    if (!pts.length) continue;
    const [cx, cz] = pts.length > 1 ? centroid(pts) : pts[0];
    const at = onEdge(cx, cz);
    if (!at || at.d > at.e.road.w / 2 + 9) continue;
    let s0 = Infinity, s1 = -Infinity;
    for (const [x, z] of pts) { const p = onEdge(x, z); if (p?.e === at.e) { s0 = Math.min(s0, p.s); s1 = Math.max(s1, p.s); } }
    if (!(s1 > s0 + 1)) { s0 = at.s - 3; s1 = at.s + 3; }
    const t = el.tags ?? {};
    const yes = !/no_parking|no_stopping|no_standing/.test(t.restriction ?? '') && t.access !== 'no';
    const sides = strips.get(at.e) ?? strips.set(at.e, { [-1]: [], [1]: [] }).get(at.e);
    sides[at.sd].push({ s0: s0 - 2, s1: s1 + 2, yes, priv: t.access === 'private' });
    mapped++;
  }

  // junction clearances (as the app derives them) and how far a bay keeps back from each end of an edge
  const atNode = gNodes.map(() => []);
  for (const e of edges) { atNode[e.a].push(e); atNode[e.b].push(e); }
  const awayDir = (e, n) => {
    const [p, q] = e.a === n ? [e.pts[0], e.pts[1]] : [e.pts[e.pts.length - 1], e.pts[e.pts.length - 2]];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  };
  const endMargin = (e, n) => {
    const major = atNode[n].filter((o) => o.road.cls !== 'service');
    if (major.length >= 3 || (gNodes[n].signal && major.length >= 2)) return Math.max(...major.map((o) => o.road.w)) / 2 + 1.5 + PARK_CORNER - T;
    if (gNodes[n].boundary || atNode[n].length === 1) return 12;
    const other = major.find((o) => o !== e);
    if (!other) return 0;
    const [ux, uz] = awayDir(e, n), [vx, vz] = awayDir(other, n);
    return other.road.name !== e.road.name || ux * vx + uz * vz > -0.87 ? 8 : 0; // a bend or a change of street
  };

  // is there room for a bay `D` m deep at `s` along edge e's side sd? Plain walk (no building, plaza, lawn, bed,
  // rail, ramp or other street's mouth) where the bay goes, and PARK_WALK of it left behind the bay
  const roomAt = (e, L, hw, sd, s, D, name, own = null) => {
    const [px, pz] = plSample(e.pts, s), [qx, qz] = plSample(e.pts, Math.max(0, s - 0.5)), [wx, wz] = plSample(e.pts, Math.min(L, s + 0.5));
    const ul = Math.hypot(wx - qx, wz - qz) || 1, ux = (wx - qx) / ul, uz = (wz - qz) / ul, ox = -uz * sd, oz = ux * sd;
    const at = (l) => [px + ox * (hw + l), pz + oz * (hw + l)];
    for (const l of [0.4, 1.3, 2.2, D + 0.3]) {
      const [x, z] = at(l);
      if (!hit(walkG, x, z) || hit(solidG, x, z) || hit(softG, x, z) || nearOther(x, z, name, own)) return false;
    }
    for (const l of [D + 1.0, D + 2.0, D + PARK_WALK]) {
      const [x, z] = at(l);
      if (!hit(walkG, x, z) || hit(solidG, x, z) || (l < D + PARK_WALK && hit(lawnG, x, z))) return false;
    }
    const [cx, cz] = at(D / 2);
    return !offEdge(cx, cz) && !nearThings(cx, cz);
  };
  const bays = [];
  const why = { tag: 0, osm: 0, known: 0, residential: 0 };
  const byStreet = new Map();
  for (const e of edges) {
    const r = e.road, name = r.name ?? '';
    if (!name || !/^(primary|secondary|tertiary|unclassified|residential)$/.test(r.cls) || r.bridge || r.layer || e.prof || r.surfaced) continue;
    const L = edgeLen.get(e) ?? plLength(e.pts);
    if (L < 2 * T + PARK_MIN + 4) continue;
    const ts = tagSides(ways.get(r.id)?.tags ?? {});
    const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1], dl = Math.hypot(bx - ax, bz - az) || 1, ex = (bx - ax) / dl, ez = (bz - az) / dl;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const lo = endMargin(e, e.a), hi = L - endMargin(e, e.b);
    if (hi - lo < 2 * T + PARK_MIN) continue;
    const hw = r.w / 2;
    for (const sd of [-1, 1]) {
      const nx = -ez * sd, nz = ex * sd, compass = Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 'E' : 'W') : nz > 0 ? 'S' : 'N';
      const ivs = strips.get(e)?.[sd] ?? [];
      const never = NO_KERB_PARKING.some((q) => q.re.test(name) && inBoxOf(q.box, mx, mz));
      const tag = ts[sd];
      // the whole side, or only OSM's mapped stretches?
      let all = false, src = null;
      if (tag === 'no') continue;
      if (tag === 'yes') { all = true; src = 'tag'; }
      else if (!never && KERB_PARKING.some((q) => q.re.test(name) && inBoxOf(q.box, mx, mz) && q.sides.includes(compass))) { all = true; src = 'known'; }
      else if (!never && r.cls === 'residential') { all = true; src = 'residential'; }
      const yesIv = ivs.filter((q) => q.yes && !(never && q.priv)), noIv = ivs.filter((q) => !q.yes);
      if (!all && !yesIv.length) continue;
      src ??= 'osm';
      const wanted = (s) => !noIv.some((q) => s >= q.s0 && s <= q.s1) && (all || yesIv.some((q) => s >= q.s0 && s <= q.s1));
      // walk the side a metre at a time: is there room for the bay here?
      const ok = (s) => wanted(s) && roomAt(e, L, hw, sd, s, D, name);
      let a = null, prev = null;
      const flush = (b) => {
        if (a == null || b - a < 2 * T + PARK_MIN) { a = null; return; }
        bays.push({ e, sd, a, b, hw });
        const k = byStreet.get(name) ?? byStreet.set(name, { m: 0, src: new Set() }).get(name);
        k.m += b - a - 2 * T;
        k.src.add(src);
        why[src] += b - a - 2 * T;
        a = null;
      };
      for (let s = Math.max(lo, 0.5); s <= hi; s += 1) {
        if (ok(s)) { a ??= s; prev = s; } else if (a != null) flush(prev);
      }
      if (a != null) flush(prev);
    }
  }
  // the hand-placed laybys: the stretch of each curb in its box with room for it (junction clearances kept)
  const laybys = [];
  for (const lb of LAYBYS) {
    for (const e of edges) {
      const r = e.road, name = r.name ?? '';
      if (!lb.re.test(name) || r.bridge || r.layer || e.prof || r.surfaced) continue;
      const L = edgeLen.get(e) ?? plLength(e.pts), hw = r.w / 2;
      const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1], dl = Math.hypot(bx - ax, bz - az) || 1, ex = (bx - ax) / dl, ez = (bz - az) / dl;
      const lo = endMargin(e, e.a), hi = L - endMargin(e, e.b);
      for (const sd of [-1, 1]) {
        const nx = -ez * sd, nz = ex * sd, compass = Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 'E' : 'W') : nz > 0 ? 'S' : 'N';
        if (compass !== lb.side) continue;
        // (the longest run with room, in the box)
        let a = null, b = null, best = null;
        for (let s = Math.max(lo, 0.5); s <= hi + 0.25; s += 0.5) {
          const [px, pz] = plSample(e.pts, Math.min(s, hi));
          if (s <= hi && inBoxOf(lb.box, px, pz) && roomAt(e, L, hw, sd, s, lb.d, name, lb.way)) { a ??= s; b = s; continue; }
          if (a != null && (!best || b - a > best[1] - best[0])) best = [a, b];
          a = null;
        }
        if (best && best[1] - best[0] >= 2 * lb.t + PARK_MIN) laybys.push({ e, sd, a: best[0], b: best[1], hw, D: lb.d, T: lb.t, k: lb.k });
      }
    }
  }
  // carve the bays out of the sidewalk blocks: the curb returns at 45° at each end (a layby's are longer, shallower)
  const polys = [];
  for (const { e, sd, a, b, hw, D: d = D, T: t = T, k } of [...bays, ...laybys]) {
    const ss = [a, a + t];
    for (let s = a + t + 3; s < b - t - 1; s += 3) ss.push(s);
    ss.push(b - t, b);
    const outer = [], inner = [], line = [];
    for (const s of ss) {
      const [px, pz] = plSample(e.pts, s), [qx, qz] = plSample(e.pts, Math.max(0, s - 0.5)), [wx, wz] = plSample(e.pts, Math.min(edgeLen.get(e) ?? plLength(e.pts), s + 0.5));
      const ul = Math.hypot(wx - qx, wz - qz) || 1, ux = (wx - qx) / ul, uz = (wz - qz) / ul, ox = -uz * sd, oz = ux * sd;
      const dep = d * Math.max(0, Math.min(1, (s - a) / t, (b - s) / t));
      outer.push([px + ox * (hw + dep), pz + oz * (hw + dep)]);
      inner.push([px + ox * (hw - 0.5), pz + oz * (hw - 0.5)]);
      line.push([px + ox * hw, pz + oz * hw]);
    }
    polys.push({ outer: [...outer, ...inner.reverse()], holes: [] });
    // the curb line the bay hangs off (from the start of its return to the end of the other), in the edge's direction
    kerbParking.push(k ? { e, sd, line: rp(simplify(line, 0.05)), d, t, k } : { e, sd, line: rp(simplify(line, 0.05)) });
  }
  for (const q of laybys) console.log(`• layby '${q.k}': ${q.e.road.name}, ${r1(q.b - q.a)} m of curb, ${q.D} m deep`);
  for (const lb of LAYBYS) if (!laybys.some((q) => q.k === lb.k)) console.warn(`  ! layby '${lb.k}' found no room`);
  if (polys.length) blocks = boolOp(ClipType.ctDifference, normPaths(blocks), normPaths(polys)).filter(bigEnough(25));
  const metres = bays.reduce((m, q) => m + q.b - q.a - 2 * T, 0);
  console.log(`• street parking: ${bays.length} bays, ${(metres / 1000).toFixed(1)} km of curb (OSM tags ${(why.tag / 1000).toFixed(1)} km, OSM strips ${(why.osm / 1000).toFixed(1)} km [${mapped} mapped], known streets ${(why.known / 1000).toFixed(1)} km, residential ${(why.residential / 1000).toFixed(1)} km)`);
  console.log(`  ${[...byStreet].sort((p, q) => q[1].m - p[1].m).slice(0, 40).map(([n, k]) => `${n} ${Math.round(k.m)} m`).join(' · ')}`);
}

// --- trees -----------------------------------------------------------------------------------
const trees = [];
for (const n of nodes.values()) {
  if (n.tags?.natural !== 'tree') continue;
  const [x, z] = proj(n.lon, n.lat);
  if (inBounds(x, z)) trees.push([r1(x), r1(z)]);
}

// --- hints: street axes ('L' + stations) and river centrelines (boats, flow, HUD regions) ------
function scanCentreline(alongX, accept) {
  const pts = [];
  const [a0, a1] = alongX ? [minX, maxX] : [minZ, maxZ];
  const [b0, b1] = alongX ? [minZ, maxZ] : [minX, maxX];
  for (let a = a0 + 5; a < a1 - 5; a += 8) {
    let best = null, run = null;
    for (let b = b0; b <= b1 + 1; b += 1) {
      const wet = b <= b1 && (alongX ? inRiver(a, b) : inRiver(b, a));
      if (wet && run === null) run = b;
      if (!wet && run !== null) {
        const c = (run + b) / 2;
        if (b - run > 20 && b - run < 140 && accept(alongX ? a : c, alongX ? c : a) && (!best || b - run > best[1] - best[0])) best = [run, b];
        run = null;
      }
    }
    pts.push(best ? (alongX ? [a, (best[0] + best[1]) / 2] : [(best[0] + best[1]) / 2, a]) : null);
  }
  let bestRun = [], cur = [];
  for (const p of pts) {
    if (p) cur.push(p);
    else { if (cur.length > bestRun.length) bestRun = cur; cur = []; }
  }
  if (cur.length > bestRun.length) bestRun = cur;
  return rp(simplify(bestRun, 1.5));
}
const midX = (minX + maxX) / 2;
const branch = scanCentreline(false, (x) => x < midX - 300);
const branchX = branch.length ? Math.max(...branch.map((p) => p[0])) : minX;
const main = scanCentreline(true, (x) => x > branchX + 25);

// --- designed parks: garden beds, fountains / basins, framed lawn blocks -------------------------
// BEDS_GONE: boxes [x0, x1, z0, z1]; an OSM bed whose centre falls in one is dropped. By Roosevelt and the Drive (user,
// 2026-12-22): slanting strips left over from the real Drive's line south of Roosevelt — across the sidewalk on the
// northbound lanes' east side, its end in the median's nose, and on the lawn by the freight wall.
const BEDS_GONE = [[636, 664, 1960, 2000], [618, 628, 2000, 2024], [570, 595, 2064, 2100]];
const bedGone = (p) => { const [x, z] = centroid(p.outer); return BEDS_GONE.some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1); };
const gardenBeds = boolOp(ClipType.ctIntersection, normPaths(greenFeatures.filter((f) => f.tags.leisure === 'garden')), pathsOf(blocks)).filter(bigEnough(20)).filter((p) => !bedGone(p));
const basinFeatures = featurePolys((t) => t.natural === 'water' || t.amenity === 'fountain' || /^(basin|reflecting_pool|fountain|pond)$/.test(t.water ?? ''))
  .filter((f) => !riverFeatures.some((r) => r.id === f.id) && Math.abs(area(f.outer)) < 3000 && !/buckingham|confluence|slip|harbour/i.test(`${f.tags.name ?? ''} ${f.tags.water ?? ''}`));
// keep the named fountains + the bigger pools inside parks; drop rooftop / podium / courtyard water
// features (layer ≥ 1, covered, private plazas) and anything a landmark already models
const basinDrops = {};
const keepBasin = (f) => {
  const t = f.tags, A = Math.abs(area(f.outer)), [cx, cz] = centroid(f.outer);
  const why = (parseInt(t.layer, 10) || 0) !== 0 || t.covered === 'yes' || t.location ? 'rooftop / podium' :
    clearZones.some((c) => Math.hypot(cx - c.x, cz - c.z) < c.r) || landmarkOutlines.some((l) => inRing(cx, cz, l.outer)) ? 'landmark' :
    t.name ? (A >= 20 ? null : 'tiny') :
    A < 150 ? 'small' : !parkland.some((p) => inPoly(cx, cz, p)) ? 'not in a park' : null;
  if (why) basinDrops[why] = (basinDrops[why] ?? 0) + 1;
  return !why;
};
const basins = basinFeatures.filter(keepBasin).map((f) => ({ ...roundPoly(f), kind: f.tags.amenity === 'fountain' ? 'fountain' : 'basin', ...(f.tags.name ? { name: f.tags.name } : {}) }));
console.log(`  (basins dropped: ${Object.entries(basinDrops).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'})`);
console.log(`• parks: ${gardenBeds.length} garden beds, ${basins.length} fountains / basins`);

// --- the Chicago Riverwalk: a promenade at river level along the south bank of the Main Branch -------
// (Lake Shore Drive → the confluence, then round the corner and down the South Branch's east bank to the Lake St
// bridge), widening into its themed "rooms" between the bridges.
const RW_W = 8, RW_ROOM_W = 14, RW_X = [-960, 985];
// West of where the Main Branch's centreline starts (just past Wells) the bank turns: RW_WEST takes the promenade on
// along the Jetty, under the Franklin–Orleans bridge and down the Confluence's diagonal bank to just short of the
// Lake St bridge (user, 2026-12-12). Its north-west side keeps clear of Wolf Point across the water.
const RW_WEST = { outer: [[-640, -205], [-790, -205], [-860, -132], [-940, -55], [-945, -6], [-640, -6]], holes: [] };
let riverwalk = [];
const rwRooms = [];
if (main.length > 3) {
  const riverOnly = water.filter((p) => p.kind === 'river');
  const southOfMain = { outer: [...main, [main[main.length - 1][0], maxZ + 50], [main[0][0], maxZ + 50]], holes: [] };
  const span = { outer: [[RW_X[0], minZ - 50], [RW_X[1], minZ - 50], [RW_X[1], maxZ + 50], [RW_X[0], maxZ + 50]], holes: [] };
  const reach = boolOp(ClipType.ctUnion, normPaths([southOfMain, RW_WEST]), null);
  const band = (w) => {
    let b = boolOp(ClipType.ctIntersection, pathsOf(offsetPolys(land, w)), pathsOf(riverOnly));
    b = boolOp(ClipType.ctIntersection, pathsOf(b), pathsOf(reach));
    b = boolOp(ClipType.ctIntersection, pathsOf(b), normPaths([span]));
    // the harbour's water-level walk along Grant Park stops where the Shedd's peninsula begins: the lakefront
    // trail carries on up top (museum-campus.js)
    if (CAMPUS) b = boolOp(ClipType.ctDifference, pathsOf(b), normPaths([{ outer: [[760, 1212], [RW_X[1] + 10, 1212], [RW_X[1] + 10, maxZ + 50], [760, maxZ + 50]], holes: [] }]));
    return b;
  };
  // rooms: between consecutive Main Branch bridges (named after the real Riverwalk rooms)
  const mainZ = (x) => { let best = main[0]; for (const q of main) if (Math.abs(q[0] - x) < Math.abs(best[0] - x)) best = q; return best[1]; };
  const crossings = [];
  for (const b of bridges) {
    const [ax, az] = b.pts[0], [bx, bz] = b.pts[b.pts.length - 1];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (mx < RW_X[0] || mx > RW_X[1] || Math.abs(mz - mainZ(mx)) > 45) continue;
    const name = baseName(b.e.road.name ?? '') ?? '';
    if (!crossings.some((c) => Math.abs(c.x - mx) < 25)) crossings.push({ x: mx, name });
  }
  crossings.sort((a, b) => a.x - b.x);
  const THEMES = [[/state/i, /dearborn/i, 'marina'], [/dearborn/i, /clark/i, 'cove'], [/clark/i, /lasalle/i, 'theater'], [/lasalle/i, /wells/i, 'waterplaza'], [/wells/i, /orleans|franklin/i, 'jetty'], [/michigan/i, /columbus/i, 'arcade']];
  for (let i = 1; i < crossings.length; i++) {
    const A = crossings[i - 1], Bc = crossings[i];
    const t = THEMES.find(([p, q]) => (p.test(A.name) && q.test(Bc.name)) || (q.test(A.name) && p.test(Bc.name)));
    if (!t || Bc.x - A.x < 50) continue;
    const x = (A.x + Bc.x) / 2;
    // south bank at x: march south from the centreline until we leave the river
    let z = mainZ(x);
    while (z < maxZ && inRiver(x, z)) z += 0.5;
    rwRooms.push({ x: r1(x), z: r1(z), theme: t[2], half: r1(Math.min(24, (Bc.x - A.x) / 2 - 16)) });
  }
  const roomRects = rwRooms.map((r) => ({ outer: [[r.x - r.half, r.z - 30], [r.x + r.half, r.z - 30], [r.x + r.half, r.z + 5], [r.x - r.half, r.z + 5]], holes: [] }));
  riverwalk = boolOp(ClipType.ctUnion, pathsOf([...band(RW_W), ...(roomRects.length ? boolOp(ClipType.ctIntersection, pathsOf(band(RW_ROOM_W)), normPaths(roomRects)) : [])]), null).filter(bigEnough(60));
}
console.log(`• Riverwalk: ${riverwalk.length} promenade piece(s), ${Math.round(riverwalk.reduce((a, p) => a + Math.abs(area(p.outer)), 0))} m², rooms: ${rwRooms.map((r) => r.theme).join(', ')}`);

// --- elevation: real ground heights → a gently smoothed relief field ----------------------------
// USGS NED 1/3" (10 m, bare earth) via OpenTopoData, falling back to Copernicus 90 m via Open-Meteo,
// then to a flat field. Water cells are ignored (the river and lake stay perfectly flat in game).
const ELEV_STEP = 50;
const ELEV_PROVIDERS = [
  {
    name: 'USGS NED 10 m (opentopodata.org)', batch: 100, gap: 1100,
    url: (b) => `https://api.opentopodata.org/v1/ned10m?locations=${b.map(([lat, lon]) => `${lat.toFixed(6)},${lon.toFixed(6)}`).join('|')}`,
    parse: (j) => j.results?.map((r) => r.elevation),
  },
  {
    name: 'Copernicus GLO-90 (open-meteo.com)', batch: 100, gap: 250,
    url: (b) => `https://api.open-meteo.com/v1/elevation?latitude=${b.map((q) => q[0].toFixed(6)).join(',')}&longitude=${b.map((q) => q[1].toFixed(6)).join(',')}`,
    parse: (j) => j.elevation,
  },
];
async function fetchWithTimeout(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'chicago-streets-prototype/0.3 (static map bake)' } });
  } finally {
    clearTimeout(timer);
  }
}
async function sampleElevation(latlons) {
  const hash = createHash('sha1').update(JSON.stringify(latlons)).digest('hex').slice(0, 12);
  const cacheFile = path.join(CACHE_DIR, `elevation-${hash}.json`);
  if (!argv.refresh && !argv['refresh-elevation'] && existsSync(cacheFile)) return JSON.parse(await readFile(cacheFile, 'utf8'));
  if (argv['no-elevation']) return null;
  for (const P of ELEV_PROVIDERS) {
    try {
      console.log(`• elevation: sampling ${latlons.length} points from ${P.name} …`);
      const values = [];
      for (let i = 0; i < latlons.length; i += P.batch) {
        const batch = latlons.slice(i, i + P.batch);
        let got = null;
        for (let attempt = 1; attempt <= 3 && !got; attempt++) {
          try {
            const res = await fetchWithTimeout(P.url(batch), 20000);
            if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { retry: [429, 500, 502, 503, 504].includes(res.status) });
            got = P.parse(await res.json());
            if (!Array.isArray(got) || got.length !== batch.length) throw new Error('malformed response');
          } catch (e) {
            got = null;
            if (attempt === 3 || e.retry === false) throw e;
            await sleep(attempt * 2500);
          }
        }
        values.push(...got);
        if (i + P.batch < latlons.length) await sleep(P.gap);
      }
      const result = { source: P.name, values };
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(cacheFile, JSON.stringify(result));
      return result;
    } catch (e) {
      console.warn(`  ✗ ${P.name}: ${e.message} — trying the next source`);
    }
  }
  return null;
}
const ecols = Math.ceil((maxX - minX) / ELEV_STEP) + 3, erows = Math.ceil((maxZ - minZ) / ELEV_STEP) + 3;
const ex0 = minX - ELEV_STEP, ez0 = minZ - ELEV_STEP;
const elevPts = [];
for (let r = 0; r < erows; r++) for (let c = 0; c < ecols; c++) {
  const x = ex0 + c * ELEV_STEP, z = ez0 + r * ELEV_STEP;
  elevPts.push([LAT0 - z / M_LAT, LON0 + x / M_LON]);
}
let elevation = null;
const rawElev = await sampleElevation(elevPts);
if (rawElev) {
  const n = ecols * erows;
  const raw = Float64Array.from(rawElev.values, (v) => (Number.isFinite(v) ? v : NaN));
  const valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = ex0 + (i % ecols) * ELEV_STEP, z = ez0 + Math.floor(i / ecols) * ELEV_STEP;
    valid[i] = Number.isFinite(raw[i]) && raw[i] > 100 && raw[i] < 400 && !inWater(x, z) && !inMadeLand(x, z) ? 1 : 0; // (made land: the old lake level)
  }
  // 1) 3×3 median (knocks out lidar spikes from elevated roads, river walls and multi-level streets)
  const med = new Float64Array(n).fill(NaN);
  for (let r = 0; r < erows; r++) for (let c = 0; c < ecols; c++) {
    const v = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < erows && cc >= 0 && cc < ecols && valid[rr * ecols + cc]) v.push(raw[rr * ecols + cc]);
    }
    if (v.length) med[r * ecols + c] = v.sort((a, b) => a - b)[v.length >> 1];
  }
  // 2) normalised Gaussian (σ ≈ 90 m): smooth, and fill water cells from the surrounding land
  const sig = 90 / ELEV_STEP, R = Math.ceil(sig * 3);
  const smooth = new Float64Array(n);
  for (let r = 0; r < erows; r++) for (let c = 0; c < ecols; c++) {
    let sw = 0, sv = 0;
    for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= erows || cc < 0 || cc >= ecols) continue;
      const v = med[rr * ecols + cc];
      if (!Number.isFinite(v)) continue;
      const w = Math.exp(-(dr * dr + dc * dc) / (2 * sig * sig));
      sw += w; sv += w * v;
    }
    smooth[r * ecols + c] = sw > 0 ? sv / sw : NaN;
  }
  const land = [];
  for (let i = 0; i < n; i++) if (valid[i] && Number.isFinite(smooth[i])) land.push(smooth[i]);
  if (land.length > 20) {
    const datum = median(land);
    const cm = Array.from(smooth, (v) => Math.round(Math.max(-2.5, Math.min(4, Number.isFinite(v) ? v - datum : 0)) * 100));
    const lo = Math.min(...land) - datum, hi = Math.max(...land) - datum;
    elevation = { x0: r1(ex0), z0: r1(ez0), step: ELEV_STEP, cols: ecols, rows: erows, datum: r1(datum), source: rawElev.source, cm };
    console.log(`• elevation: ${rawElev.source} · datum ${r1(datum)} m ASL · relief ${r1(lo)} … +${r1(hi)} m after smoothing`);
  }
}
if (!elevation) console.warn('  ! elevation: no source reachable — the city stays flat (bridge approaches still rise)');

// OSM node id of every graph node (map-edge cuts have none)
const osmOf = [];
for (const [k, i] of nodeIndex) if (typeof k === 'number' || /^\d+$/.test(String(k))) osmOf[i] = Number(k);

// --- levelled ground (terrain.js): inside a zone the relief is set to `y`, easing back to the street grade within
// `blend` m of the kerb of each `soft` road. DuSable Park lies between two bridges' approach rises (the Outer Drive
// Bridge, the Ogden Slip) and the slope down to the river mouth — 3.3 m of warp across a flat lawn — so it's levelled
// at its middle's ground height, the seawall level all round, blending up to the Drive along its west side.
const flats = [];
{
  const blk = blocks.find((b) => inPoly(DUSABLE_AT[0], DUSABLE_AT[1], b));
  if (blk) {
    const zone = offsetPolys([blk], 3).sort((a, b) => Math.abs(area(b.outer)) - Math.abs(area(a.outer)))[0]; // (+3 m: the seawall and its railing)
    const demAt = (x, z) => {
      if (!elevation) return 0;
      const { x0, z0, step, cols, rows, cm } = elevation;
      const fx = Math.max(0, Math.min(cols - 1.001, (x - x0) / step)), fz = Math.max(0, Math.min(rows - 1.001, (z - z0) / step));
      const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r, v = (cc, rr) => cm[rr * cols + cc] / 100;
      return (v(c, r) * (1 - tx) + v(c + 1, r) * tx) * (1 - tz) + (v(c, r + 1) * (1 - tx) + v(c + 1, r + 1) * tx) * tz;
    };
    const near = (e) => e.road.cls !== 'service' && e.pts.some(([x, z]) => segDist(x, z, zone.outer.concat([zone.outer[0]])) < e.road.w / 2 + 8);
    const soft = edges.filter(near).map((e) => ({ pts: rp(e.pts), half: r1(e.road.w / 2) }));
    flats.push({ name: 'DuSable Park', outer: rp(zone.outer), y: r1(demAt(...DUSABLE_AT) * 100) / 100, blend: 10, soft });
    console.log(`• levelled ground: DuSable Park at ${flats[0].y} m (${soft.length} road edges blend it back to grade)`);
  }
}
// The Reid, Murdoch building's block, river front and quay (reid-murdoch.js): between the LaSalle and Clark bridges'
// approach rises the ground sagged 1.9 m along its 92 m front, and the draped building with it. Levelled midway between
// the streets' highest and lowest kerbs; the bridges' own walks (3.2 m beside the deck) keep the bridges' grade.
{
  const outer = [[-511, -301], [-402.5, -301], [-402.5, -222.5], [-511, -222.5]];
  const near = (pts, r) => pts.some(([x, z]) => segDist(x, z, outer.concat([outer[0]])) < r);
  const soft = edges.filter((e) => near(e.pts, e.road.w / 2 + 8)).map((e) => ({ pts: rp(e.pts), half: r1(e.road.w / 2) }));
  for (const b of bridges) if (near(b.pts, b.e.road.w / 2 + 8)) soft.push({ pts: rp(b.pts), half: r1(b.e.road.w / 2 + 3.2) });
  flats.push({ name: 'Reid-Murdoch', outer, y: 0.4, blend: 6, soft });
}

// The Civic Opera's river side (opera-house.js): between the Washington and Madison bridges' approach rises the quay sagged
// 1.8 m, and the long blank wall with it. Levelled at the height the bridges' ends meet it; the side streets' walls keep
// their streets' grade, and the rise from Wacker is spread over the building's depth.
flats.push({name: 'Civic Opera', outer: [[-972, 287], [-907, 287], [-907, 421], [-972, 421]], y: 1.2, blend: 6, soft: [{pts: [[-896.7, 281.1], [-926.1, 281.6], [-955.3, 282], [-1011.4, 283.5]], half: 13.3}, {pts: [[-894.1, 425.8], [-962.5, 426.7], [-1024.4, 428.1]], half: 12.6}, {pts: [[-907, 287], [-907, 421]], half: 0, blend: 45}]});

// --- dividing walls (DIVIDERS) ----------------------------------------------------------------------------
const dividers = [];
for (const dv of DIVIDERS) {
  const inZ = ([x, z]) => x >= dv.x0 && z >= dv.z0 && z <= dv.z1;
  const locals = edges.filter((e) => e.road.name === dv.local && e.pts.some(inZ));
  const corridor = edges.filter((e) => e.road.name !== dv.local && dv.corridor.test(e.road.name || e.road.cls));
  const others = edges.filter((e) => e.road.name !== dv.local && !dv.corridor.test(e.road.name || e.road.cls)); // (streets across the median)
  const near = (list, x, z, pad) => list.filter((o) => { const b = bboxOf(o.pts); return x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad; });
  const runs = [];
  for (const e of locals) {
    const L = plLength(e.pts), hw = e.road.w / 2;
    let run = null;
    const flush = () => {
      if (!run) return;
      // smooth the offset along the run (the nearest kerb can flip between a link and the Drive), then place the wall
      const sm = run.map((q, i) => { const w = run.slice(Math.max(0, i - 2), i + 3); return w.reduce((a, b) => a + b.off, 0) / w.length; });
      // (split — never bridge — where the wall would stand on a street crossing the median)
      let piece = [];
      run.forEach((q, i) => {
        const wx = q.x + q.nx * sm[i], wz = q.z + q.nz * sm[i];
        if (near(others, wx, wz, 12).some((o) => segDist(wx, wz, o.pts) < o.road.w / 2 + 0.6)) { if (piece.length >= 2) runs.push(piece); piece = []; } else piece.push([wx, wz]);
      });
      if (piece.length >= 2) runs.push(piece);
      run = null;
    };
    for (let s = 0; s <= L + 1e-6; s += 2) {
      const [x, z] = plSample(e.pts, s), [x0, z0] = plSample(e.pts, Math.max(0, s - 1)), [x1, z1] = plSample(e.pts, Math.min(L, s + 1));
      const tl = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / tl, nz = (x1 - x0) / tl;
      let best = null;
      if (inZ([x, z])) for (const o of near(corridor, x, z, 50)) {
        const d = segDist(x, z, o.pts) - o.road.w / 2;
        if (d > 45 || (best && d >= best.d)) continue;
        // which side of the local road it lies on: probe a point a little toward each side
        const side = segDist(x + nx * 3, z + nz * 3, o.pts) < segDist(x - nx * 3, z - nz * 3, o.pts) ? 1 : -1;
        best = { d, side };
      }
      // a road closer than that is merging in (a link joining at a junction): left open (where the pavements merely
      // overlap a little — the Chestnut link — the wall stands at the local kerb and the link keeps ~3 m of lane)
      if (best && best.d > hw - 2.2) {
        // midway across the median, never inside the local road's own kerb (where the pavements overlap it stands at the kerb)
        const off = Math.max(hw + 0.3, (hw + best.d) / 2);
        (run ??= []).push({ x, z, nx: nx * best.side, nz: nz * best.side, off });
      } else flush();
    }
    flush();
  }
  // pieces meet up end to end (either way round) where the local road carries on through a node, bridging gaps of a
  // few metres unless a street crosses there
  const joined = runs.map((r) => r.slice());
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < joined.length && !merged; i++) for (let j = 0; j < joined.length && !merged; j++) {
      if (i === j) continue;
      const a = joined[i], b = joined[j];
      for (const [ra, rb] of [[false, false], [false, true], [true, false], [true, true]]) {
        const A = ra ? a.slice().reverse() : a, Bq = rb ? b.slice().reverse() : b;
        const [ex, ez] = A[A.length - 1], [sx, sz] = Bq[0], mx = (ex + sx) / 2, mz = (ez + sz) / 2;
        if (Math.hypot(ex - sx, ez - sz) > 6 || near(others, mx, mz, 12).some((o) => segDist(mx, mz, o.pts) < o.road.w / 2 + 0.6)) continue;
        joined[i] = [...A, ...Bq];
        joined.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  for (const r of joined) {
    const pts = r.filter((q, i) => i === 0 || Math.hypot(q[0] - r[i - 1][0], q[1] - r[i - 1][1]) > 0.3); // (joins leave a doubled point)
    if (plLength(pts) >= 6) dividers.push({ pts: rp(simplify(pts, 0.15)) });
  }
  console.log(`• dividing wall: ${dv.local} — ${dividers.length} run(s), ${r1(dividers.reduce((a, d) => a + plLength(d.pts), 0))} m`);
}

// --- shops and places to eat: each OSM point (or shop area's centre) filed under the building it stands in, or the
// nearest one within 6 m (a point dropped on the sidewalk outside), as [x, z, kind]: src/shopfronts.js dresses that
// stretch of the building's street front. (Buildings mapped as shops themselves carry `shop` instead.)
{
  const ground = buildings.filter((b) => !(b.m >= 3)).map((b) => ({ b, box: bboxOf(b.o) }));
  const inLandmark = (x, z) => landmarkOutlines.some((l) => inRing(x, z, l.outer));
  const edgeDist = (x, z, ring) => {
    let d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return d;
  };
  const stats = { filed: 0, snapped: 0, landmark: 0, loose: 0, kinds: {} };
  for (const el of raw.pois.elements) {
    const t = el.tags ?? {}, kind = shopKind(t);
    if (!kind || (el.type !== 'node' && t.building)) continue; // (a shop mapped as its building: `shop` on it)
    const ll = el.type === 'node' ? el : el.center;
    if (!ll) continue;
    const [x, z] = proj(ll.lon, ll.lat);
    if (!inBounds(x, z)) continue;
    if (inLandmark(x, z)) { stats.landmark++; continue; } // (the landmarks' own fronts are modelled)
    let hit = ground.find(({ b, box }) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1 && inRing(x, z, b.o))?.b;
    if (!hit) {
      let bd = 6;
      for (const { b, box } of ground) {
        if (x < box.x0 - bd || x > box.x1 + bd || z < box.z0 - bd || z > box.z1 + bd) continue;
        const d = edgeDist(x, z, b.o);
        if (d < bd) { bd = d; hit = b; }
      }
      if (hit) stats.snapped++;
    }
    if (!hit) { stats.loose++; continue; }
    (hit.pois ??= []).push([r1(x), r1(z), kind]);
    stats.filed++;
    stats.kinds[kind] = (stats.kinds[kind] ?? 0) + 1;
  }
  const own = buildings.filter((b) => b.shop).length;
  console.log(`• shops / places to eat: ${stats.filed} filed under buildings (${stats.snapped} snapped from the sidewalk; ${Object.entries(stats.kinds).map(([k, v]) => `${v} ${k}`).join(', ')}), ${stats.landmark} in landmarks, ${stats.loose} loose; ${own} buildings mapped as shops`);
}

// --- write -----------------------------------------------------------------------------------
const out = {
  meta: {
    name: 'Chicago — Loop, River North & Streeterville',
    bbox: { south: S, west: W, north: N, east: E },
    origin: { lat: LAT0, lon: LON0 },
    units: 'metres; +x east, +z south; origin at the fixed Loop datum (41.88575, -87.62625)',
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors',
    license: 'ODbL 1.0 — https://www.openstreetmap.org/copyright',
  },
  bounds: { minX: r1(minX), maxX: r1(maxX), minZ: r1(minZ), maxZ: r1(maxZ) },
  land: (beachPolys.length ? boolOp(ClipType.ctDifference, pathsOf(land), normPaths(beachPolys)).filter(bigEnough(50)) : land).map(roundPoly), // (the beaches' sand slopes down below it)
  // the promenade is carved out of the rendered river (railings / colliders keep the real bank)
  water: (riverwalk.length
    ? water.flatMap((p) => p.kind !== 'river' ? [p] : boolOp(ClipType.ctDifference, normPaths([p]), pathsOf(riverwalk)).filter(bigEnough(20)).map((q) => ({ ...q, kind: 'river' })))
    : water).map((p) => ({ ...roundPoly(p), kind: p.kind })),
  blocks: blocks.map(roundPoly),
  // big lawns are framed by a concrete walkway (a clean inset from the sidewalk edge)
  parks: clipToCampusLawn(parks.flatMap((p) => (Math.abs(area(p.outer)) > 2500 ? offsetPolys([p], -2.2).filter(bigEnough(40)).map((q) => ({ ...q, name: p.name })) : [p])))
    .map((p) => ({ ...roundPoly(p), ...(p.name ? { name: p.name } : {}) })),
  gardens: gardenBeds.map(roundPoly),
  basins,
  riverwalk: { polys: riverwalk.map(roundPoly), rooms: rwRooms },
  beaches: beaches.map((b) => ({ name: b.name, shore: b.shore, back: b.back })), // waterline + back wall, paired point for point
  parkAreas: parkAreas.map((p) => ({ ...roundPoly(p), name: p.name })),
  plazas: plazas.map(roundPoly),
  paths: [], // OSM footways / paths / steps / cycleways / crossings / sidewalks are not rendered
  railings: railings.map(roundPoly),
  colliders,
  buildings,
  nodes: gNodes.map((n, i) => ({ x: r1(n.x), z: r1(n.z), ...(n.signal ? { sig: 1 } : {}), ...(n.boundary ? { edge: 1 } : {}), deg: degree[i], ...(osmOf[i] ? { osm: osmOf[i] } : {}), ...(nodeH[i] > 0.05 ? { h: r1(nodeH[i]) } : {}), ...(nodeD[i] > 0.05 ? { d: r1(nodeD[i]) } : {}) })),
  edges: edges.map((e) => ({
    a: e.a, b: e.b, pts: rp(e.pts), name: e.road.name, cls: e.road.cls, w: r1(e.road.w), lanes: e.road.lanes,
    ...(e.road.one ? { one: e.road.one } : {}), ...(e.road.bridge ? { br: 1 } : {}), ...(e.road.ai ? { ai: 1 } : {}), ...(e.road.uturn ? { ut: 1 } : {}),
    way: e.road.id, ...(e.road.layer ? { layer: e.road.layer } : {}), ...(e.road.lvl ? { lvl: e.road.lvl } : {}), ...(e.prof ? { prof: e.prof } : {}),
  })),
  lower: lowerWays,
  bridges: bridges.map((b) => ({ edge: edges.indexOf(b.e), pts: rp(b.pts), w: r1(b.e.road.w), name: b.e.road.name, sides: b.sides, s0: r1(b.s0), s1: r1(b.s1), ...(b.h ? { h: r1(b.h) } : {}) })),
  barricades,
  ramps,
  lots,
  fuel, // gas stations: forecourt {outer, holes}, drives [x, z, dx, dz], canopy {x, z, ux, uz, len, dep}, store ring, sign [x, z]
  // street parking bays: the curb line each hangs off (edge direction), its side of the edge (+1 = right), depth + end returns
  parking: { d: PARK_D, t: PARK_T, bays: kerbParking.map((p) => ({ e: edges.indexOf(p.e), sd: p.sd, line: p.line, ...(p.k ? { d: p.d, t: p.t, k: p.k } : {}) })) }, // (a layby: its own depth + returns, and its name)
  cuts: cuts.map(roundPoly),
  sunk: sunkNodes,
  subway,
  rails,
  ...(metra ? { metra } : {}), // the Metra Electric's sunk channel: centreline (north → south), half-width, depth
  ...(unionCut ? { unionCut } : {}), // Union Station's south side, sunk from Polk to Roosevelt: centreline (north → south), half-width, depth
  trees: [], // no OSM street trees: park trees are scattered procedurally inside park lawns
  landmarks,
  streets,
  river: { main, branch },
  elevated: {
    corners: lCorners, radius: L_RADIUS, trackOffset: L_TRACK,
    legs: { ...(wellsLeg ? { wells: wellsLeg } : {}), ...(lakeLeg ? { lake: lakeLeg } : {}), ...(southLeg ? { south: southLeg } : {}) },
  },
  ...(elevation ? { elevation } : {}),
  enclosedDecks: ENCLOSED_DECKS.map(([x0, x1, z0, z1]) => ({ x0, x1, z0, z1 })), // decks walled down to the ground (roads.js)
  dividers, // median walls {pts} (city.js)
  solidParapets: SOLID_PARAPETS.map(([x0, x1, z0, z1]) => ({ x0, x1, z0, z1 })), // decks with solid concrete barriers (roads.js)
  flats, // levelled ground zones {name, outer, y, blend, soft: [{pts, half}]} (terrain.js)
};
await mkdir(path.dirname(OUT_FILE), { recursive: true });
const json = JSON.stringify(out);
await writeFile(OUT_FILE, json);
console.log(`✓ wrote ${path.relative(ROOT, OUT_FILE)} (${(json.length / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`  bounds ${r1(maxX - minX)} × ${r1(maxZ - minZ)} m · ${trees.length} trees · river centrelines ${main.length}/${branch.length} pts`);
