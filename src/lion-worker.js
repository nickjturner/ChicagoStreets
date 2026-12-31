// lion-worker.js — the Art Institute lions' detailed meshes, sculpted off the main thread (aic-lions.js asks for each
// pose; the arrays are handed back, not copied). The plain far meshes are made on the page at load.
import { sculptLion } from './lion-sculpt.js';

self.onmessage = ({ data: { pose, h, tris } }) => {
  try {
    const m = sculptLion(pose, h, tris);
    self.postMessage({ pose, ...m }, [m.position.buffer, m.normal.buffer, m.color.buffer, m.index.buffer]);
  } catch (err) {
    self.postMessage({ pose, error: String(err?.stack ?? err) });
  }
};
