// check-modes.mjs — starts every mode and story day in the real game, in headless Chrome, and fails if one doesn't start
// or throws on the way (the deploy runs it first). It once took a footbridge to stop every mode but Free Drive.
//   npm run check:modes              (Chrome as installed; CHROME_PATH for another one)
// It only needs the page to run, not to look right: a small window, and the processor drawing when there's no graphics card.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const LOAD = 180e3, START = 180e3, FRAMES = 5; // ms to load the city, ms for a mode to start, frames each then runs
const root = fileURLToPath(new URL('..', import.meta.url));
// (the dev server: it's what puts the game on window.__chicago. No reloads if a file changes while it runs)
const server = await createServer({ root, logLevel: 'error', server: { port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader', ...(process.env.CI ? ['--use-angle=swiftshader'] : [])],
});
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now(), since = (t) => `${((Date.now() - t) / 1000).toFixed(1)} s`;
  await page.goto(`http://localhost:${server.httpServer.address().port}/?shadows=0`, { timeout: LOAD });
  await page.waitForFunction(() => window.__chicago && (!document.querySelector('#loading') || document.querySelector('#loading.done')), null, { timeout: LOAD });
  console.log(`game loaded in ${since(t0)}`);
  if (errors.length) { failed++; console.log(`FAILED  loading\n  ${errors.splice(0).join('\n  ')}`); }
  const ids = await page.evaluate(async () => Object.keys((await import('/src/modes/mode-manager.js')).MODES));
  for (const id of ids) {
    const t = Date.now();
    const now = await page.evaluate(async ([id, ms, frames]) => {
      const { modes } = window.__chicago, late = new Promise((r) => setTimeout(r, ms, 'timed out'));
      const run = async () => {
        if (!(await modes.set(id)) || modes.id !== id) return `still in ${modes.id}`;
        for (let i = 0; i < frames; i++) await new Promise(requestAnimationFrame);
        return 'ok';
      };
      return Promise.race([run(), late]);
    }, [id, START, FRAMES]).catch((e) => String(e));
    const ok = now === 'ok' && !errors.length;
    if (!ok) failed++;
    console.log(`${ok ? 'ok     ' : 'FAILED '} ${id} (${since(t)})${now === 'ok' ? '' : `: ${now}`}${errors.length ? `\n  ${errors.splice(0).join('\n  ')}` : ''}`);
  }
  console.log(failed ? `MODE CHECK FAILED: ${failed}` : `MODE CHECK PASSED: all ${ids.length} modes start`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
