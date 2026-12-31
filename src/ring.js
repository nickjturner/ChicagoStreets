// ring.js — point in polygon for [x, z] rings: the test behind every "is this on the sidewalk / in the water /
// inside a building?" probe, hundreds of thousands of them while the city is being laid out.
//
// The answer is exactly the plain even–odd ray cast's (same edges, same arithmetic, same toggles). Big rings
// (sidewalks round a block, the river, park lawns) just get an index so a probe only looks at the edges that can
// straddle its z: the ring's z span is cut into bands and each edge is filed under every band it touches.

const INDEX = new WeakMap(); // ring → its edge bands (rebuilt if the ring is swapped out or grows / shrinks)
const BIG = 24; // more points than this: index it (on a smaller ring the plain loop is as quick)
const EPS = 1e-6; // m: outside the box by more than this can't be inside (a crossing never lands past the ring's box)

// (No `const [x, z] = ring[i]` in the two loops below: destructuring makes an iterator each time, and over a load's
// probes that was 4 GB of garbage, enough to help an iPhone run out of memory.)
function plain(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], c = ring[j], xi = a[0], zi = a[1], xj = c[0], zj = c[1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function index(ring) {
  const n = ring.length;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const nb = Math.max(1, Math.min(256, Math.ceil(n / 4))), h = (z1 - z0) / nb || 1;
  const band = (z) => Math.min(nb - 1, Math.max(0, Math.floor((z - z0) / h))); // (monotonic in z: an edge spans its bands)
  const start = new Int32Array(nb + 1);
  const each = (fn) => {
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const zi = ring[i][1], zj = ring[j][1];
      if (zi === zj) continue; // a level edge never straddles a z
      for (let b = band(Math.min(zi, zj)), b1 = band(Math.max(zi, zj)); b <= b1; b++) fn(b, i);
    }
  };
  each((b) => start[b + 1]++);
  for (let b = 0; b < nb; b++) start[b + 1] += start[b];
  const edges = new Int32Array(start[nb]), fill = start.slice(0, nb);
  each((b, i) => { edges[fill[b]++] = i; });
  return { n, first: ring[0], last: ring[n - 1], x0, x1, z0, z1, band, start, edges };
}

/** Is (x, z) inside the ring [[x, z]…] (even–odd)? */
export function inRing(x, z, ring) {
  const n = ring.length;
  if (n <= BIG) return plain(x, z, ring);
  let ix = INDEX.get(ring);
  if (!ix || ix.n !== n || ix.first !== ring[0] || ix.last !== ring[n - 1]) INDEX.set(ring, (ix = index(ring)));
  // off the ring's z span no edge straddles z; past its east side no crossing is east of x; past its west side
  // every straddling edge's crossing is, and a closed ring has an even number of those
  if (!(z >= ix.z0 && z < ix.z1) || x > ix.x1 + EPS || x < ix.x0 - EPS) return false;
  const b = ix.band(z), edges = ix.edges;
  let inside = false;
  for (let k = ix.start[b], k1 = ix.start[b + 1]; k < k1; k++) {
    const i = edges[k], j = i === 0 ? n - 1 : i - 1;
    const a = ring[i], c = ring[j], xi = a[0], zi = a[1], xj = c[0], zj = c[1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
