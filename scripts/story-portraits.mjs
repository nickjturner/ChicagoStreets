// story-portraits.mjs — the Story Mode characters' profile pictures (src/story/characters/*-portrait.png), photographed
// in the game itself so they match its figures: each one's head and shoulders, in its own toon shading and comic ink,
// against a flat backdrop in their colour, the camera on the sun's side. Re-run it after changing how people look.
//
// usage: (with the dev server running) node scripts/story-portraits.mjs [http://localhost:5188/?mode=free]
// Needs Google Chrome (CHROME=/path/to/chrome to use another). Writes 256 × 256 PNGs.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] ?? 'http://localhost:5188/?mode=free';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/story/characters');
const W = 1600, H = 900, SIZE = 256;
const NAMES = ['rob', 'lawson', 'dwayne', 'jewel', 'dispatch', 'cfd-dispatch', 'ems-dispatch', 'transit-dispatch'];

// in the page: the characters (Rob, Lawson and Dwayne are the game's own prefabs; Jewel and the dispatchers exist only
// as portraits, built here on the same figure), the backdrop and the camera; window.__shoot(name) poses one
const SETUP = `
  const c = window.__chicago, THREE = c.THREE;
  const { walkingPerson, torsoBand, onTorso, limb } = await import('/src/easter-eggs.js'), { vehicleMaterial } = await import('/src/materials.js');
  const { armDown } = await import('/src/people.js');
  const { createRob } = await import('/src/story/characters/rob.js'), { createLawson } = await import('/src/story/characters/lawson.js'), { createDwayne } = await import('/src/story/characters/dwayne.js');
  const canvas = c.renderer.domElement;
  for (const el of document.body.children) if (!el.contains(canvas)) el.style.display = 'none';
  let el = canvas; while (el.parentElement && el.parentElement !== document.body) { for (const sib of el.parentElement.children) if (sib !== el && !sib.contains(canvas)) sib.style.display = 'none'; el = el.parentElement; }
  const stripes = (col) => (pb) => { const f = pb.fig; for (let y = f.T[2].y - 0.04; y > f.T[0].y + 0.05; y -= 0.095) torsoBand(pb, f, y, 0.045, col, 0.012);
    for (const s of [-1, 1]) { const arm = pb.rig?.arms?.[s]; if (!arm) continue; const { S, E, W } = armDown(f, s);
      const at = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      for (const u of [0.18, 0.5, 0.82]) limb(arm, at(S, E, u - 0.08), at(S, E, u + 0.08), [0.134, 0.14], [0.124, 0.13], col);
      for (const u of [0.3, 0.72]) limb(arm, at(E, W, u - 0.08), at(E, W, u + 0.08), [0.106, 0.11], [0.09, 0.094], col); } };
  // a dispatcher's headset (over the hair, a cup at each ear, the mic boom to the mouth), badges and shoulder boards
  const uniform = ({ badge, patch, boards, stripe, capped = false }) => (pb) => {
    const f = pb.fig, H = f.head, k = 0.104, cy = H.eye + 0.005, ry = H.top - cy + 0.016;
    const P = (t) => [Math.sin(t) * k, cy + Math.cos(t) * ry, -0.006];
    if (!capped) for (let i = 0; i < 10; i++) limb(pb, P(-1.5 + (i * 3) / 10), P(-1.5 + ((i + 1) * 3) / 10), [0.022, 0.016], [0.022, 0.016], '#1b1d24');
    for (const sx of [-1, 1]) pb.box(sx * 0.1, H.eye - 0.014, -0.006, 0.024, 0.05, 0.048, '#26282f');
    limb(pb, [0.104, H.eye - 0.03, 0.012], [0.052, H.y0 + 0.045, 0.098], [0.01, 0.01], [0.009, 0.009], '#1b1d24');
    pb.box(0.046, H.y0 + 0.043, 0.1, 0.02, 0.016, 0.018, '#2a2c33');
    if (badge) onTorso(pb, f, 1.27, 1.33, 0.095, 0.045, badge, { lift: 0.016 });
    if (patch) onTorso(pb, f, 1.27, 1.33, -0.095, 0.05, patch, { lift: 0.016 });
    if (stripe) torsoBand(pb, f, 1.2, 0.028, stripe, 0.014);
    if (boards) for (const sx of [-1, 1]) pb.box(sx * (f.shoulder[0] - 0.01), f.sh + 0.012, 0, 0.07, 0.014, 0.1, boards);
  };
  const looks = {
    rob: { bg: '#66507f', make: () => createRob().group },
    lawson: { bg: '#3f5a70', make: () => createLawson().group },
    dwayne: { bg: '#4a6496', make: () => createDwayne({ variant: 'casual' }).group },
    jewel: { bg: '#66507f', make: () => walkingPerson({ sex: 'f', hairStyle: 'long', hat: false, hair: '#5a3a24', skin: '#e7b48f', coat: '#f4f2ec', style: 'tee', sleeve: 'long', legs: '#2c3a5a', arms: 'down', decorate: stripes('#17171c') }, vehicleMaterial()).group },
    dispatch: { bg: '#66507f', make: () => walkingPerson({ sex: 'm', hairStyle: 'short', hat: false, hair: '#2a1d16', skin: '#d29b72', coat: '#26355f', legs: '#26355f', shirt: '#dbe4f5', tie: '#121725', arms: 'down', decorate: uniform({ badge: '#ffd84a', patch: '#2c55c4' }) }, vehicleMaterial()).group },
    'cfd-dispatch': { bg: '#7a3d2e', make: () => walkingPerson({ sex: 'm', hairStyle: 'crop', hat: false, hair: '#3a2a20', skin: '#e0aa85', coat: '#262b33', legs: '#262b33', shirt: '#dfe5ee', tie: '#c8202a', arms: 'down', decorate: uniform({ badge: '#c8202a', boards: '#ffd84a', stripe: '#c9ced6' }) }, vehicleMaterial()).group },
    'ems-dispatch': { bg: '#356f72', make: () => walkingPerson({ sex: 'f', hairStyle: 'ponytail', hat: false, hair: '#2a1d16', skin: '#c98d63', coat: '#1d4e57', legs: '#1d4e57', style: 'jacket', shirt: '#f2f6f7', arms: 'down', decorate: uniform({ badge: '#2c55c4', boards: '#dfe8ec', stripe: '#dfe8ec' }) }, vehicleMaterial()).group },
    'transit-dispatch': { bg: '#123240', make: () => walkingPerson({ sex: 'm', hairStyle: 'crop', hair: '#1f1815', skin: '#c98e69', coat: '#2a6c8a', legs: '#1f5670', style: 'jacket', shirt: '#f7f4e8', cap: '#1f5670', capStyle: 'police', capBand: '#1f5670', capChecks: '#1f5670', arms: 'down', decorate: uniform({ badge: '#ffd23f', boards: '#f7f4e8', capped: true }) }, vehicleMaterial()).group },
  };
  const sun = (() => { let s = null; c.scene.traverse((o) => { if (o.isDirectionalLight && !s) s = o; }); return s; })();
  const toSun = new THREE.Vector3().subVectors(sun.position, sun.target.position); toSun.y = 0; toSun.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
  const base = c.player.pos.clone().add(new THREE.Vector3(0, 40, 0));
  window.__shoot = (name) => {
    window.__cur?.forEach((o) => c.scene.remove(o));
    const L = looks[name], g = L.make(); g.position.copy(base); g.rotation.y = Math.atan2(toSun.x, toSun.z) + 0.24; g.traverse((o) => { o.frustumCulled = false; });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: L.bg })); wall.position.copy(base).addScaledVector(toSun, -1.4).add(new THREE.Vector3(0, 1.5, 0)); wall.lookAt(base.clone().addScaledVector(toSun, 5).add(new THREE.Vector3(0, 1.5, 0)));
    c.scene.add(g, wall); window.__cur = [g, wall];
    const eye = base.clone().addScaledVector(toSun, 2.5).add(new THREE.Vector3(0, 1.64, 0)), look = base.clone().add(new THREE.Vector3(0, 1.57, 0));
    c.rig.update = function () { const cm = this.camera; cm.position.copy(eye); cm.lookAt(look); cm.fov = 10.5; cm.updateProjectionMatrix(); cm.updateMatrixWorld(); };
  };`;

const prof = mkdtempSync(join(tmpdir(), 'portraits-chrome-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${W},${H}`,
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 50; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(200); } }
const tgt = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const run = async (js) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true });
  const ex = r.result?.exceptionDetails ?? r.exceptionDetails;
  if (ex || r.error) throw new Error(ex?.exception?.description ?? ex?.text ?? JSON.stringify(r.error));
};
try {
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  for (let i = 0; i < 240; i++) {
    const r = await send('Runtime.evaluate', { expression: '!!(window.__chicago && window.__chicago.player)', returnByValue: true });
    if (r.result?.result?.value === true) break;
    await sleep(500);
  }
  await run(`window.__chicago.tod.set('noon');`);
  await sleep(8000); // (the city settles: streaming, shadows)
  await run(SETUP);
  const ok = await send('Runtime.evaluate', { expression: 'typeof window.__shoot', returnByValue: true });
  if (ok.result?.result?.value !== 'function') throw new Error('the page setup did not run: ' + JSON.stringify(ok.result));
  const shots = [];
  for (const name of NAMES) {
    await run(`window.__shoot('${name}');`);
    await sleep(1500);
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: (W - H) / 2, y: 0, width: H, height: H, scale: SIZE / H } });
    shots.push([name, r.result.data]);
  }
  // (written only at the end: a file changing under src/ makes the dev server reload the page)
  for (const [name, data] of shots) { writeFileSync(join(OUT, `${name}-portrait.png`), Buffer.from(data, 'base64')); console.log(`${name}-portrait.png`); }
} finally {
  ws.close();
  chrome.kill('SIGKILL');
  try { rmSync(prof, { recursive: true, force: true }); } catch { /* (Chrome may still hold it) */ }
}
process.exit(0);
