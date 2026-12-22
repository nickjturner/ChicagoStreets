// groceries.js — the downtown grocery stores, where the real ones are: OSM's shop=supermarket points for the
// Trader Joe's, Jewel-Osco and Whole Foods stores inside the map (checked against the chains' store lists, 2026-12):
//   • Trader Joe's — 44 E Ontario St (River North) and 1147 S Wabash Ave (South Loop, at Roosevelt);
//   • Jewel-Osco — 550 N State St (Ohio & State) and 102 W Division St (Clark & Division);
//   • Whole Foods — 3 W Chicago Ave (One Chicago, at State), 255 E Grand Ave (Streeterville, at Columbus) and
//     1101 S Canal St (Southgate Market, by Roosevelt).
// Each is a generic grocery store (no names, no logos): a long glass front onto aisles and produce stands
// (shop-atlas.js), sliding doors under a canopy, a big sign with a plain word on it, and a row of shopping carts by
// the door (props.js: they scatter when you hit them). Built by shopfronts.js on the building fronts given here.
//
// Fronts are given as two points on the building's wall line, p → q ([x, z], world metres), on the OSM building
// `id` (any of its pieces); door / sign / second are where along p → q (0–1) the doors, the main sign and a second,
// smaller sign go (no door: a side front, glass and a sign only).

/** Each store family's colours and sign words (loosely after the real chains' colours; the words are generic). */
export const GROCERY_LOOKS = {
  red: { panel: '#8c2b24', fascia: '#6a2420', canopy: '#8c2b24', word: 'GROCERY' },
  blue: { panel: '#1f3a6a', fascia: '#1f3a6a', canopy: '#24447a', word: 'SUPERMARKET', second: 'PHARMACY', secondPanel: '#a8282e' },
  green: { panel: '#1f4a30', fascia: '#1f4a30', canopy: '#24583a', word: 'MARKET' },
};

export const GROCERS = [
  { name: 'Ontario St', real: "Trader Joe's, 44 E Ontario St", look: 'red', id: 210679148,
    fronts: [{ p: [21.4, -851.5], q: [-12.6, -850.8], door: 0.54, sign: 0.5 }] },
  { name: 'Wabash & Roosevelt', real: "Trader Joe's, 1147 S Wabash Ave", look: 'red', id: 226824871,
    fronts: [{ p: [49.0, 2012.4], q: [48.5, 1985.6], door: 0.78, sign: 0.4 }] },
  { name: 'Ohio & State', real: 'Jewel-Osco, 550 N State St', look: 'blue', id: 205124175,
    fronts: [
      { p: [-168.3, -691.8], q: [-169.1, -733.2], door: 0.5, sign: 0.82, second: 0.15 },
      { p: [-169.9, -734.0], q: [-195.1, -733.4], sign: 0.35 },
    ] },
  { name: 'Clark & Division', real: 'Jewel-Osco, 102 W Division St', look: 'blue', id: 389457630,
    fronts: [
      { p: [-446.0, -2059.5], q: [-445.4, -2029.6], door: 0.42, sign: 0.8, second: 0.12 },
      { p: [-446.1, -2027.8], q: [-471.3, -2027.5], sign: 0.4 },
    ] },
  { name: 'Chicago & State', real: 'Whole Foods, 3 W Chicago Ave', look: 'green', id: 846476842,
    fronts: [
      { p: [-175.8, -1198.4], q: [-203.0, -1197.8], door: 0.6, sign: 0.28 },
      { p: [-174.5, -1174.2], q: [-175.0, -1197.4], sign: 0.7 },
    ] },
  { name: 'Grand & Columbus', real: 'Whole Foods, 255 E Grand Ave', look: 'green', id: 132001018,
    fronts: [
      { p: [481.8, -623.0], q: [480.9, -659.8], door: 0.78, sign: 0.42 },
      { p: [480.1, -660.6], q: [456.9, -660.1], sign: 0.4 },
    ] },
  { name: 'Canal & Roosevelt', real: 'Whole Foods, 1101 S Canal St', look: 'green', id: 155559112,
    fronts: [{ p: [-1059.0, 1959.7], q: [-1060.6, 1912.5], door: 0.3, sign: 0.62 }] },
];
