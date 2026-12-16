// headless-city.js — build the full city in Node with a minimal DOM/canvas stub.
//
// The route baker and validation scripts need the exact same static street-prop colliders as the game
// (lamps, traffic lights, poles). Rather than duplicating the placement rules, they build the real city
// headlessly and read city.poles.list. No renderer, WebGL or browser is needed.
let installed = false;

function installDomStub() {
  if (installed) return;
  installed = true;
  const ctx2d = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'createImageData' || prop === 'getImageData') {
        return (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h });
      }
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'canvas') return null;
      return () => {};
    },
    set() { return true; },
  });
  const makeEl = (tag) => {
    if (tag === 'canvas') {
      return { width: 0, height: 0, style: {}, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {} };
    }
    return {
      style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute() {}, remove() {}, querySelector() { return null; },
    };
  };
  globalThis.document = {
    createElement: makeEl,
    documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
    body: { appendChild() {}, classList: { add() {} } },
    addEventListener() {}, getElementById() { return null; },
  };
  globalThis.window = {
    addEventListener() {}, matchMedia() { return { matches: false }; },
    devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
  };
}

/** Build the full city headlessly for a prepared map. */
export async function buildHeadlessCity(map) {
  installDomStub();
  const { buildCity } = await import('../src/city.js');
  return buildCity(map);
}

/** Solid street-prop colliders from a built city: lamps, twin lamps and traffic signals. */
export function staticPoleColliders(city) {
  return (city.poles?.list ?? []).map((p) => ({
    x: p.x, z: p.z,
    r: p.col?.r ?? (p.kind === 'signal' ? 0.35 : 0.3),
    kind: p.kind,
  }));
}

/** Counts by pole kind, for logging. */
export function staticPoleSummary(props) {
  const out = {};
  for (const p of props) out[p.kind ?? 'pole'] = (out[p.kind ?? 'pole'] ?? 0) + 1;
  return out;
}
