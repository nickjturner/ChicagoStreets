// mesh-worker.js — the static city's meshes, made off the main thread (mesh-stream.js MeshStream): the buckets come in
// once, then each ring of map squares round the player's start goes back as soon as it's done, nearest first, its
// arrays handed over rather than copied. Ring 0 is what the splash waits for; the rest arrives while you play.
import { runPass, cellDistance, setChunkSize } from './mesh-work.js';

self.postMessage({ ready: true }); // (it loaded: mesh-stream.js spawnMeshWorker)

self.onmessage = ({ data }) => {
  const { env, jobs, focus, radii, chunk } = data;
  try {
    setChunkSize(chunk); // (the page's map squares: mesh-stream.js)
    for (let ring = 0; ring < radii.length; ring++) {
      const t0 = performance.now();
      const res = runPass(jobs, env, { ring, focus, radii, last: ring === radii.length - 1 });
      const near = (m) => (m.cell == null ? -1 : cellDistance(m.cell, focus.x, focus.z));
      res.meshes.sort((a, b) => near(a) - near(b)); // (a stable sort: a square's meshes keep their order)
      const transfer = [...res.meshes, ...res.silhouettes].flatMap((m) => [...m.attrs.map((a) => a.array.buffer), ...(m.index ? [m.index.buffer] : [])]);
      self.postMessage({ ring, ...res, ms: performance.now() - t0 }, transfer);
    }
    self.postMessage({ done: true });
  } catch (err) {
    self.postMessage({ error: String(err?.stack ?? err) });
  }
};
