// museum-banners.mjs — the pictures on the Art Institute's two entrance banners (src/banners/*.webp, hung by
// src/aic-banners.js), photographed in the game itself so they are in its own toon shading and comic ink: the sets are
// built by scripts/museum-banner-scenes.js. Re-run it after changing them, or how people look.
//
// usage: (with the dev server running) node scripts/museum-banners.mjs [http://localhost:5188/?mode=free] [out folder]
// Needs Google Chrome (CHROME=/path/to/chrome to use another). Writes 560 × 1216 WebPs.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] ?? 'http://localhost:5188/?mode=free';
const OUT = process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), '../src/banners');
const W = 920, H = 2000, OW = 560, OH = 1216;
const NAMES = ['pitchfork', 'sunflowers'];

const SETUP = `
  const c = window.__chicago, THREE = c.THREE, scenes = await import('/scripts/museum-banner-scenes.js');
  const canvas = c.renderer.domElement;
  for (const el of document.body.children) if (!el.contains(canvas)) el.style.display = 'none';
  let el = canvas; while (el.parentElement && el.parentElement !== document.body) { for (const sib of el.parentElement.children) if (sib !== el && !sib.contains(canvas)) sib.style.display = 'none'; el = el.parentElement; }
  // the sets stand 40 m up over the car, lit from the camera's side, a little off its axis (so the cel shadow shows)
  const sun = (() => { let s = null; c.scene.traverse((o) => { if (o.isDirectionalLight && !s) s = o; }); return s; })();
  const toSun = new THREE.Vector3().subVectors(sun.position, sun.target.position); toSun.y = 0; toSun.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.6);
  const base = c.player.pos.clone().add(new THREE.Vector3(0, 40, 0)), D = 9;
  window.__shoot = (name) => {
    window.__cur?.removeFromParent();
    const { group, y0 } = scenes[name]();
    group.position.copy(base); group.rotation.y = Math.atan2(toSun.x, toSun.z); group.traverse((o) => { o.frustumCulled = false; });
    c.scene.add(group); window.__cur = group;
    const look = base.clone().add(new THREE.Vector3(0, y0 + scenes.FRAME.h / 2, 0)), eye = look.clone().addScaledVector(toSun, D);
    c.rig.update = function () { const cm = this.camera; cm.position.copy(eye); cm.lookAt(look); cm.fov = (2 * Math.atan(scenes.FRAME.h / 2 / D) * 180) / Math.PI; cm.aspect = ${W / H}; cm.updateProjectionMatrix(); cm.updateMatrixWorld(); };
  };
  // a photograph scaled down onto the cloth, inside its plain cream hem
  window.__cloth = async (b64) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
    const cv = document.createElement('canvas'); cv.width = ${OW}; cv.height = ${OH};
    const g = cv.getContext('2d'), m = 14; g.imageSmoothingQuality = 'high';
    g.fillStyle = '#f6efdc'; g.fillRect(0, 0, cv.width, cv.height);
    const w0 = cv.width - 2 * m, h0 = cv.height - 2 * m, s = Math.max(w0 / im.width, h0 / im.height); // (cropped, never stretched)
    g.drawImage(im, (im.width - w0 / s) / 2, (im.height - h0 / s) / 2, w0 / s, h0 / s, m, m, w0, h0);
    return cv.toDataURL('image/webp', 0.9).split(',')[1];
  };`;

const prof = mkdtempSync(join(tmpdir(), 'banners-chrome-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${W},${H}`,
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
try {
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
    const ex = r.result?.exceptionDetails;
    if (ex || r.error) throw new Error(ex?.exception?.description ?? ex?.text ?? JSON.stringify(r.error));
    return r.result.result.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { up = await run('return !!window.__chicago?.player;').catch(() => false); if (!up) await sleep(500); }
  if (!up) throw new Error(`the game did not start at ${url}`);
  await run(`window.__chicago.tod.set('noon');`);
  await sleep(6000); // (the time-lapse to noon, the city settling)
  await run(SETUP);
  const shots = [];
  for (const name of NAMES) {
    await run(`window.__shoot('${name}');`);
    await sleep(1200);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    shots.push([name, await run(`return window.__cloth('${r.result.data}');`)]);
  }
  // (written only at the end: a file changing under src/ makes the dev server reload the page)
  mkdirSync(OUT, { recursive: true });
  for (const [name, data] of shots) { writeFileSync(join(OUT, `${name}.webp`), Buffer.from(data, 'base64')); console.log(`${name}.webp`); }
  ws.close();
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  chrome.kill('SIGKILL');
  try { rmSync(prof, { recursive: true, force: true }); } catch { /* (Chrome may still hold it) */ }
}
process.exit(failed ? 1 : 0);
