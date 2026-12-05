import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so the build works from any path (Cloudflare Pages, sub-folders, file previews).
  base: './',
  server: { port: 5188, open: false },
  build: {
    // three.js alone is ~600 kB minified; that's expected for this prototype.
    chunkSizeWarningLimit: 900,
  },
});
