import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Offline play: writes dist/sw.js from src/sw-template.js with the full list of files the game needs
 * (built, content-hashed scripts / styles + everything in public/: the baked map, manifest, icons) and
 * a version stamp derived from them, so every deploy that changes anything installs a fresh cache.
 */
function offlineServiceWorker() {
  let publicDir = 'public';
  return {
    name: 'offline-service-worker',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const pub = [];
      const walk = (dir) => {
        for (const name of readdirSync(dir).sort()) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else {
            pub.push(relative(publicDir, path).split('\\').join('/'));
            hash.update(readFileSync(path));
          }
        }
      };
      walk(publicDir);
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map')).sort();
      for (const f of built) hash.update(f);
      const files = [...new Set(['./', 'index.html', ...built, ...pub])].filter((f) => f !== 'sw.js');
      const template = readFileSync('src/sw-template.js', 'utf8');
      hash.update(template);
      const source = template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // Relative asset URLs so the build works from any path (Cloudflare Pages, sub-folders, file previews).
  base: './',
  server: { port: 5188, open: false },
  build: {
    // three.js alone is ~600 kB minified; that's expected for this prototype.
    chunkSizeWarningLimit: 900,
  },
  plugins: [offlineServiceWorker()],
});
