// landmark-triangles.mjs — how many triangles a landmark costs, and which source lines they come from (docs/landmarks.md).
//   node scripts/landmark-triangles.mjs                     every landmark, heaviest first
//   node scripts/landmark-triangles.mjs 147489621 [lines]   one building of signature.js, by OSM way id
//   node scripts/landmark-triangles.mjs artinst [lines]     one baked landmark of landmarks.js, by kind
//   node scripts/landmark-triangles.mjs pierGround [lines]  Navy Pier's terrace, stairs, decks, rails and plazas (navy-pier.js)
// "moving" are meshes built as their own objects (the lions, wreaths, wheels), at the detail made at load.
import fs from 'node:fs';
globalThis.location ??= { search: '' };
Error.stackTraceLimit = 40;
const ROOT = new URL('../', import.meta.url), src = (f) => import(new URL(`src/${f}`, ROOT));
const { StaticBuilder } = await src('builder.js'), { Dress } = await src('facade-kit.js'), terrain = await src('terrain.js');
const { TriStore } = await src('tri-store.js');
const { SIGNATURE, prepSignature } = await src('signature.js'), { buildLandmarks } = await src('landmarks.js');
const map = JSON.parse(fs.readFileSync(new URL('data/chicago-loop.json', ROOT)));
prepSignature(map);
(await src('contemporary-art.js')).prepContemporaryArt(map); // (not in the bake)
const { prepNavyPier, buildNavyPier } = await src('navy-pier.js');
(await src('water-plant.js')).prepWaterPlant(map);
(await src('harbor.js')).prepHarbor(map);
prepNavyPier(map); // (levels the ground under the pier)
terrain.initTerrain(map);

let total = 0, lines = new Map();
/** Books n triangles to the line that asked for them: the first one up the stack outside the builder, the kits and navy-pier.js's own little helpers. */
function add(n) {
  if (!n) return;
  total += n;
  const at = new Error().stack.split('\n').filter((l) => !/ at (abs(Box|Obox|Face|Extrude)|ribbon|railing) /.test(l)).map((l) => l.match(/\/src\/([\w-]+\.js):(\d+)/)).find((m) => m && !/^(builder|facade-kit|loop-kit|navy-pier-kit)\.js$/.test(m[1]));
  if (at) lines.set(`${at[1]}:${at[2]}`, (lines.get(`${at[1]}:${at[2]}`) ?? 0) + n);
}
const tri = Dress.prototype.tri;
Dress.prototype.tri = function (...a) { add(1); return tri.apply(this, a); };
const geoTris = (g) => (g.index?.count ?? g.getAttribute('position')?.count ?? 0) / 3;
/** The triangles waiting in a builder. */
function held(B) {
  let n = 0;
  const seen = new Set(), walk = (v) => {
    if (!v || typeof v !== 'object' || seen.has(v) || v.isObject3D || v.isBufferGeometry) return;
    seen.add(v);
    if (v instanceof TriStore) { n += v.count; return; }
    if (v instanceof Map) v.forEach(walk);
    if (v.plain) { walk(v.plain); walk(v.placed); }
  };
  Object.values(B).forEach(walk);
  return n;
}
function count(build) {
  total = 0; lines = new Map();
  const B = new StaticBuilder();
  let inside = false;
  for (const k of Object.getOwnPropertyNames(StaticBuilder.prototype)) {
    if (k === 'constructor' || k[0] === '_' || k === 'bucket' || k === 'build' || typeof B[k] !== 'function') continue;
    const f = B[k].bind(B);
    B[k] = (...a) => { if (inside) return f(...a); inside = true; const was = held(B); try { return f(...a); } finally { inside = false; add(held(B) - was); } };
  }
  const ctx = { B, map, occluders: [], overheads: [], keepClear: [], dynamic: [], treeSpots: [], sigOverhangs: [], poles: [], world: new Proxy({}, { get: () => () => {} }), groundAt: terrain.groundAt, surface: new Proxy({}, { get: (_, k) => (k === 'heightAt' ? terrain.groundAt : () => {}) }) };
  build(B, ctx);
  let moving = 0;
  for (const g of ctx.dynamic) g?.traverse?.((o) => { if (o.isMesh) moving += geoTris(o.geometry) * (o.isInstancedMesh ? o.count : 1); });
  return { still: Math.round(total), moving: Math.round(moving) };
}
const signature = (id) => (B, ctx) => { const b = map.buildings.find((q) => q.id === id); SIGNATURE.get(id).build(B, b, { ...ctx, part: (k) => b.parts?.[k]?.o, ring: b.o }); };
const baked = (kind) => (B, ctx) => buildLandmarks({ ...ctx, map: { ...map, landmarks: map.landmarks.filter((l) => l.kind === kind) } });

const pierGround = (B, ctx) => buildNavyPier(ctx);

const [which, top = 15] = process.argv.slice(2);
if (which) {
  const n = count(which === 'pierGround' ? pierGround : SIGNATURE.has(+which) ? signature(+which) : baked(which));
  if (!n.still && !n.moving) { console.error(`nothing built for "${which}": not an id in signature.js or a kind of landmark`); process.exit(1); }
  console.log(`${which}: ${n.still} triangles${n.moving ? `, and ${n.moving} moving` : ''}`);
  const text = {};
  for (const [at, k] of [...lines].sort((a, b) => b[1] - a[1]).slice(0, +top)) {
    const [f, l] = at.split(':');
    text[f] ??= fs.readFileSync(new URL(`src/${f}`, ROOT), 'utf8').split('\n');
    console.log(String(Math.round(k)).padStart(7), at.padEnd(24), text[f][l - 1].trim().slice(0, 110));
  }
} else {
  const all = [], failed = [], run = (name, f) => { try { all.push([name, count(f)]); } catch (e) { failed.push(`${name}: ${e.message}`); } };
  for (const [id, s] of SIGNATURE) if (s.build && map.buildings.some((b) => b.id === id)) run(`${id} ${s.build.name}`, signature(id));
  for (const kind of new Set(map.landmarks.map((l) => l.kind))) run(kind, baked(kind));
  run('pierGround', pierGround);
  for (const [name, n] of all.sort((a, b) => b[1].still + b[1].moving - a[1].still - a[1].moving)) console.log(String(n.still).padStart(7), String(n.moving || '').padStart(7), name);
  if (failed.length) console.log(`\nnot counted (they need the whole city):\n  ${failed.join('\n  ')}`);
}
