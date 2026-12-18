import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const MAP_SOURCE = 'data/chicago-loop.json';
const MAP_GZIP = 'chicago-loop.json.gz';

/**
 * The baked map is 3 MB of JSON. Ship it gzip-compressed: dev serves /chicago-loop.json.gz straight
 * from data/chicago-loop.json and builds emit it as a static asset. mapData.js unpacks raw gzip with
 * DecompressionStream, or reads JSON directly when a static host marks it Content-Encoding: gzip.
 */
function compressedMap() {
  let command = 'serve';
  let cached = null;
  let cachedMtime = 0;
  const gzip = () => {
    const stat = statSync(MAP_SOURCE);
    if (cached && stat.mtimeMs === cachedMtime) return cached;
    cachedMtime = stat.mtimeMs;
    cached = gzipSync(readFileSync(MAP_SOURCE), { level: 9 });
    return cached;
  };
  return {
    name: 'compressed-map',
    configResolved(config) {
      command = config.command;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (pathname !== `/${MAP_GZIP}` && !pathname.endsWith(`/${MAP_GZIP}`)) return next();
        try {
          const body = gzip();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/gzip');
          res.setHeader('Content-Length', body.length);
          res.setHeader('Cache-Control', 'no-cache');
          res.end(body);
        } catch (err) {
          next(err);
        }
      });
    },
    buildStart() {
      if (command !== 'build') return;
      this.addWatchFile(MAP_SOURCE);
      this.emitFile({ type: 'asset', fileName: MAP_GZIP, source: gzip() });
    },
  };
}

/**
 * Offline play: writes dist/sw.js from src/sw-template.js with the core files the game needs to start
 * (entry chunks and their static imports, the mesh worker, styles, the baked map and public/: manifest,
 * icons, splash) plus a version stamp derived from every built file, so every deploy that changes
 * anything installs a fresh cache. Lazy chunks are cached at runtime when first fetched.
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
      for (const f of built) {
        hash.update(f);
        const item = bundle[f];
        if (item.type === 'chunk') hash.update(item.code);
        else if (item.type === 'asset') hash.update(typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      // Precache only what startup needs. Dynamic-import chunks (missions, race routes, audio,
      // moving-truck spots …) are fetched and cached on demand by the service worker's fetch handler.
      const core = new Set();
      const addChunk = (item) => {
        if (!item || item.type !== 'chunk' || core.has(item.fileName)) return;
        core.add(item.fileName);
        for (const imp of item.imports ?? []) addChunk(bundle[imp]);
      };
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && (item.isEntry || /(^|\/)mesh-worker-/.test(item.fileName))) addChunk(item);
      }
      const assets = Object.values(bundle).filter((item) => item.type === 'asset').map((item) => item.fileName);
      const files = [...new Set(['./', 'index.html', ...core, ...assets, ...pub])].filter((f) => f !== 'sw.js');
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
    // three.js (~600 kB minified) is a vendor chunk; missions, race routes, audio and moving-truck spots
    // are separate chunks loaded on demand. Every initial chunk stays under 900 kB.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }],
        },
      },
    },
  },
  plugins: [compressedMap(), offlineServiceWorker()],
});
