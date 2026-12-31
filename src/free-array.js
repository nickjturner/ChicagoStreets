// free-array.js — hand a big typed array's memory back now, instead of whenever the browser next collects garbage.
// While the city is built and merged, hundreds of MB of vertex arrays are each used once and dropped. Safari counts
// them until a full collection, which mostly came after the load, and an iPhone kills the page before that. So the
// steps that know an array is finished with free it here. (Only arrays nothing else holds: a freed one reads as empty.)

/** Free the memory behind typed array `a`, if it has the buffer to itself. (Older browsers: left to the collector.) */
export function freeArray(a) {
  const b = a?.buffer;
  if (b && a.byteOffset === 0 && a.byteLength === b.byteLength) b.transfer?.(0); // (moved into an empty buffer: the old one goes at once)
}

/** For a BufferAttribute's onUpload: once it's on the graphics card, let the page's own copy go (its `count` stays). Only
 *  for one nothing reads or changes afterwards. A lost graphics context can't be refilled then: main.js starts afresh. */
export function dropWhenUploaded() {
  freeArray(this.array);
  this.array = new this.array.constructor(0);
}

/** Let go of the page's copy of a finished geometry once it's drawn: for one nothing reads, clones or moves afterwards.
 *  Its bounds are worked out first (the culling goes by them). */
export function dropPageCopy(g) {
  if (!g.boundingBox) g.computeBoundingBox();
  if (!g.boundingSphere) g.computeBoundingSphere();
  g.userData = { ...g.userData, boxAt: g.attributes.position.version }; // (draw-distance.js watchBox: the box is up to date)
  for (const a of [...Object.values(g.attributes), g.index]) a?.onUpload(dropWhenUploaded);
  return g;
}

/** Texture `t`, painted on a canvas once and for all: when it's on the graphics card, let the canvas go. (Safari keeps a
 *  painted canvas on the graphics side too, so each was held twice more than it's needed.) */
export function freeCanvasWhenUploaded(t) {
  t.onUpdate = () => {
    const cv = t.image;
    t.image = null;
    if (cv) cv.width = cv.height = 0; // (now, not at some later collection)
  };
  return t;
}
