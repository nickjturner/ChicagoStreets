// free-array.js — hand a big typed array's memory back now, instead of whenever the browser next collects garbage.
// While the city is built and merged, hundreds of MB of vertex arrays are each used once and dropped. Safari counts
// them until a full collection, which mostly came after the load, and an iPhone kills the page before that. So the
// steps that know an array is finished with free it here. (Only arrays nothing else holds: a freed one reads as empty.)

/** Free the memory behind typed array `a`, if it has the buffer to itself. (Older browsers: left to the collector.) */
export function freeArray(a) {
  const b = a?.buffer;
  if (b && a.byteOffset === 0 && a.byteLength === b.byteLength) b.transfer?.(0); // (moved into an empty buffer: the old one goes at once)
}
