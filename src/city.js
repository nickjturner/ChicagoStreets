// city.js — turns the baked OpenStreetMap snapshot into merged, cel-shaded CJS2-style diorama
// geometry (one mesh per material colour), plus collision footprints, ride-height surfaces and
// camera occluders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { StaticBuilder, GEO, place } from './builder.js';
import { cellAt } from './mesh-work.js';
import { spawnMeshWorker } from './mesh-stream.js';
import { treeAt } from './trees.js';
import { buildLandmarks } from './landmarks.js';
import { buildGrantParkSouth, GRANT_PARK_SOUTH, COURTS } from './museum-campus.js';
import { buildRails } from './rails.js';
import { buildMetraElectric, buildUnionCut } from './metra.js';
import { buildPrintersRow, buildDearbornParkWall } from './south-loop.js';
import { buildBridges, markOpenBridges, liftableBridges, lBridges, L_DECK } from './bridges.js';
import { initTerrain, drapeGeometry, liftBox, groundAt } from './terrain.js';
import { Decks } from './roads.js';
import { buildRiverwalk, RW_Y } from './riverwalk.js';
import { buildBeaches } from './beaches.js';
import { prepWashingtonSquare, buildWashingtonSquare } from './washington-square.js';
import { prepPrintersRowPark, buildPrintersRowPark } from './printers-row-park.js';
import { prepIntlSchool } from './intl-school.js';
import { prepContemporaryArt } from './contemporary-art.js';
import { buildLakeShorePark } from './lake-shore-park.js';
import { prepChasePlaza } from './chase-plaza.js';
import { MCC_ID, MCC_WALL, buildMCC } from './mcc.js';
import { buildOcclusionGrid } from './occlusion.js';
import { buildProps, PropSet } from './props.js';
import { PALETTE, signalMaterials, signalHaloMaterials, beaconMaterials, lightPool, thinLampMaterial, toonVC } from './materials.js';
import { cobraLamp, twinLamp, signalPole, signalArm, signalArmHead, signalBlade, signalLenses, signalHalos, signalPost, armNames, postNames, SIGNAL, POST } from './street-furniture.js';
import { nameCell, nameSignMaterial } from './street-names.js';
import { Poles } from './poles.js';
import { CollisionWorld, SurfaceMap } from './collision.js';
import { SLAB_H, WATER_Y, HEIGHT_SCALE, CTA, mulberry32, inRing, inPoly, distToL } from './mapData.js';
import { Polyline, offsetPolyline } from './path.js';
import { VIEW_CEILING } from './cameraRig.js';
import { buildMuddyWatersMural } from './mural.js';
import { buildOldPostOffice, isPostOffice } from './post-office.js';
import { buildArcade } from './arcades.js';
import { CLASSIC_FRONTS, buildClassicFront } from './lasalle.js';
import { buildJewelersSign } from './jewelers.js';
import { buildCongressHotel } from './congress-hotel.js';
import { SIGNATURE, prepSignature } from './signature.js';
import { LIB_STATION, buildLibraryStation } from './library-station.js';
import { planEisenhower, buildEisenhower } from './eisenhower.js';
import { planShopfronts, emitShopfronts, prepShoppingStreets } from './shopfronts.js';
import { EasterEggs, SEASON, KELLY_GREEN } from './easter-eggs.js';
import { buildSidewalkCrowd } from './sidewalk-crowd.js';
import { buildParkCrowds } from './park-crowds.js';
import { WINDOW_SEASON } from './shop-atlas.js';
import { prepMillennium, buildMillennium } from './millennium.js';
import { prepFreight, buildFreight, FRINGE } from './freight.js';
import { buildParking } from './parking.js';
import { buildTailgateLot } from './tailgate.js';
import { buildGasStations } from './gas-stations.js';
import { prepKerbs, buildStreetParking, ParkedCars } from './street-parking.js';
import { AlleyDumpsters } from './alley-dumpsters.js';
import { prepBuckingham, buildBuckingham } from './buckingham.js';
import { prepNavyPier, buildNavyPier } from './navy-pier.js';
import { prepWaterPlant, buildWaterPlant } from './water-plant.js';
import { prepHarbor, buildHarbor } from './harbor.js';
import { prepMaggieDaley, buildMaggieDaley } from './maggie-daley.js';
import { prepButlerField, buildButlerField } from './butler-field.js';
import { prepRiverfront, buildRiverfront } from './riverfront-store.js';
import { buildStreetDining } from './street-dining.js';
import { planRoadWorks, buildRoadWorks } from './road-works.js';
import { planCraneSites, planScaffoldLocations, buildCraneSites, updateCraneSites } from './crane-sites.js';
import { buildPopcornStands } from './popcorn.js';
import { applyWinterLook, buildDibs } from './winter.js';
import { WINTER } from './calendar.js';
import { prepMagMile, buildMagMile } from './mag-mile.js';
import { buildStateStreet } from './state-street.js';
import { ParkEvents } from './park-events.js';
import { breathe } from './breathe.js';

const UP = [0, 1, 0];

// --- small helpers -------------------------------------------------------------------------
/** Inside a keep-clear zone? The list runs to a couple of thousand entries (wall strips, court fences, the Metra cut)
 *  and every lamp, tree and prop asks — and the sidewalk crowd asks five times every 1.5 m of a block's walk line as
 *  you drive. So the zones are filed by KEEP_CELL square of their bounding box (the list only ever grows: new entries
 *  are filed at the next ask) and a point tests only its own square's. */
const KEEP_CELL = 32; // m
const keepIndex = new WeakMap(); // list → { n: entries filed so far, cells: Map(square → entries) }
function inKeepClear(list, x, z) {
  let ix = keepIndex.get(list);
  if (!ix) keepIndex.set(list, (ix = { n: 0, cells: new Map() }));
  while (ix.n < list.length) {
    const c = list[ix.n++];
    let x0, x1, z0, z1;
    if (c.poly) {
      const b = c._bb = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [px, pz] of c.poly) { b[0] = Math.min(b[0], px); b[1] = Math.max(b[1], px); b[2] = Math.min(b[2], pz); b[3] = Math.max(b[3], pz); }
      [x0, x1, z0, z1] = b;
    } else if (c.r) [x0, x1, z0, z1] = [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
    else [x0, x1, z0, z1] = [c.x0, c.x1, c.z0, c.z1];
    // (a zone with a NaN bound never matched a point: it's filed nowhere)
    for (let i = Math.floor(x0 / KEEP_CELL); i <= Math.floor(x1 / KEEP_CELL); i++) for (let j = Math.floor(z0 / KEEP_CELL); j <= Math.floor(z1 / KEEP_CELL); j++) {
      const k = i * 65536 + j;
      (ix.cells.get(k) ?? ix.cells.set(k, []).get(k)).push(c);
    }
  }
  const here = ix.cells.get(Math.floor(x / KEEP_CELL) * 65536 + Math.floor(z / KEEP_CELL));
  if (here) for (const c of here) {
    if (c.poly) {
      const b = c._bb;
      if (x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && inRing(x, z, c.poly)) return true;
    } else if (c.r ? Math.hypot(x - c.x, z - c.z) < c.r : x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
  }
  return false;
}
const flat = (pts) => pts.flat();
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];
function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
/** Thin oriented rectangle around segment a→b. */
function segmentRect(ax, az, bx, bz, half) {
  const L = Math.hypot(bx - ax, bz - az) || 1;
  const rx = (-(bz - az) / L) * half, rz = ((bx - ax) / L) * half;
  return [[ax + rx, az + rz], [bx + rx, bz + rz], [bx - rx, bz - rz], [ax - rx, az - rz]];
}

// Grounded Chicago palette, kept flat and outline-free for the CJS2 toy look:
//   stone  — warm limestone / cream / tan (classic Loop, Michigan Ave, River North)
//   tower  — muted slate / steel blue-grey / sand (mid- and high-rise glass & steel)
//   brick  — brick / terracotta (lower, older structures)
// Each family carries its window-glass colour, flat-roof colour and window treatment (shader style).
const FAMILIES = {
  stone: { walls: ['#e6dac3', '#efe5d0', '#d8c6a3', '#cdb994', '#e2d3b4'], glass: '#7f8ba3', roof: '#cfc6b3', style: 1 },
  tower: { walls: ['#8e99aa', '#a3b1c2', '#b9c3cd', '#7c8798', '#d2c5a7', '#c6beaf'], glass: '#c9d4e0', roof: '#9da3ae', style: 3 },
  brick: { walls: ['#b8705a', '#c48266', '#a8644f', '#9d5d4a', '#c98f70'], glass: '#5f6a80', roof: '#a69389', style: 1 },
  // only reached via OSM building:colour — Mies-black steel towers and Cor-ten rust (Daley Center)
  dark: { walls: ['#565d6c', '#7a4e3e'], glass: '#8d98ac', roof: '#7d818c', style: 3 },
  // true black steel and smoked glass, given by OSM id (MIES_BLACK) and kept out of the building:colour snapping
  mies: { walls: ['#25272d'], glass: '#363d4a', roof: '#3b3e46', style: 3 },
};
// Federal Plaza (user, 2026-12-19): Mies's Kluczynski tower and the one-storey post office pavilion beside the
// Flamingo are black, as built
const MIES_BLACK = new Set([64391487, 73743541]);
// a small fixed set of trims per family (cornice slab, parapet wall, light coping rim, penthouse)
const TRIMS = {
  stone: { cornice: '#efe6d2', parapet: '#ddd0b6', coping: '#f6f0e3', penthouse: '#b8ae9a' },
  tower: { cornice: '#c9cfda', parapet: '#aab2c0', coping: '#e2e6ee', penthouse: '#7d8597' },
  brick: { cornice: '#e4d6ba', parapet: '#a8685a', coping: '#efe5d1', penthouse: '#8f6458' },
  dark: { cornice: '#8b919e', parapet: '#626a79', coping: '#a3a9b5', penthouse: '#4f5663' },
  mies: { cornice: '#2e3037', parapet: '#25272d', coping: '#454952', penthouse: '#1f2126' },
};
const ALL_WALLS = Object.entries(FAMILIES).filter(([fam]) => fam !== 'mies').flatMap(([fam, f]) => f.walls.map((hex) => ({ fam, hex, c: new THREE.Color(hex) })));
/** Snap an OSM building:colour to the nearest palette wall so tagged buildings stay on-palette. */
function nearestWall(hex) {
  const c = new THREE.Color(hex);
  let best = ALL_WALLS[0], bd = Infinity;
  for (const w of ALL_WALLS) {
    const d = (w.c.r - c.r) ** 2 + (w.c.g - c.g) ** 2 + (w.c.b - c.b) ** 2;
    if (d < bd) { bd = d; best = w; }
  }
  return best;
}
function paletteFor(b, rng) {
  if (MIES_BLACK.has(b.id)) return { fam: FAMILIES.mies, wall: FAMILIES.mies.walls[0] };
  const classic = CLASSIC_FRONTS.get(b.id); // the LaSalle banks' pale limestone (lasalle.js)
  if (classic) return { fam: FAMILIES.stone, wall: classic.wall };
  if (b.id === MCC_ID) return { fam: FAMILIES.stone, wall: MCC_WALL }; // the MCC's tan precast (mcc.js)
  const sig = SIGNATURE.get(b.id); // the churches, the casino, 35 E Wacker, 150 N Michigan (signature.js)
  if (sig?.wall) return { fam: FAMILIES[sig.fam ?? 'stone'], wall: sig.wall };
  if (b.c) {
    const w = nearestWall(b.c);
    return { fam: FAMILIES[w.fam], wall: w.hex };
  }
  const H = b.H;
  let fam;
  if (b.mat === 'glass' || b.mat === 'metal') fam = 'tower';
  else if (b.mat === 'brick') fam = 'brick';
  else if (b.mat === 'stone' || b.mat === 'concrete') fam = 'stone';
  else if (H >= 110) fam = rng() < 0.72 ? 'tower' : 'stone';
  else if (H >= 45) fam = rng() < 0.45 ? 'stone' : rng() < 0.65 ? 'tower' : 'brick';
  else fam = rng() < 0.55 ? 'brick' : 'stone';
  return { fam: FAMILIES[fam], wall: pick(FAMILIES[fam].walls, rng) };
}

// ===========================================================================================
// (async: the build hands the main thread back between its heavier steps, so a phone turned mid-build is laid
// out again within a step rather than after the whole build: breathe.js)
// focus: where the player starts. Given one (in the game), the static city's meshes are merged off the main thread,
// nearest that spot first: city.meshes (mesh-stream.js) — await its `near` before the first frame, and step() it
// each frame after. Without one (headless builds) they're merged here and now, all of them.
export async function buildCity(map, { focus = null } = {}) {
  if (focus) spawnMeshWorker(); // (loading while the city is laid out)
  WINDOW_SEASON.holidays = SEASON.holidays; // the department stores' show windows dressed for December (shop-atlas.js)
  applyWinterLook(FAMILIES); // December–February: snow on the ground and the roofs, slush on the streets
  prepFreight(map); // the freight corridor round the edge: streets and buildings trimmed back from it
  await breathe();
  prepKerbs(map); // the street-parking bays the bake stepped back into the sidewalks (map.curbAt for curb furniture)
  prepSignature(map); // the churches, the casino, two skyline tops: their real heights, no shop fronts on the churches (signature.js)
  prepMagMile(map); // the little beds in N Michigan Ave's medians give way to its planters
  prepNavyPier(map); // clear the generic park, garden and plaza shapes on Navy Pier: navy-pier.js rebuilds them
  prepWaterPlant(map); // the water plant north of the pier: level ground, the way in from its gates
  prepHarbor(map); // the yacht club's ship floats (harbor.js)
  prepMaggieDaley(map); // the big lawn over its walks comes off (maggie-daley.js)
  prepButlerField(map); // Butler Field: the bake's one lawn off, the real ones on
  const terrain = initTerrain(map); // must exist before anything is draped
  await breathe();
  const B = new StaticBuilder();
  B.solids = []; // the solid blocks on the street, for the occlusion height map (occlusion.js)
  const ctx = {
    map,
    B,
    world: new CollisionWorld(24),
    surface: new SurfaceMap(32),
    occluders: [], // solid volumes the chase camera steers around
    overheads: [], // open structures overhead (the L) — trigger the x-ray outline only
    keepClear: [], // landmark plazas / pools / lawns where no tree, lamp or pole may be placed
    porticoes: [], // the LaSalle banks' loggias on the street line ([[x, z], [x, z]]): no shop front across them
    families: FAMILIES, // building palettes (the blocks beyond the freight line borrow them)
    busStops: [],
    signPosts: [],
    chatter: [], // { x, z, r0, r1 }: where diners / a market crowd chatter (street-dining.js chatterLevel plays them)
  };
  ctx.decks = new Decks(map); // raised streets (grade separations) — geometry built after the colliders
  ctx.poles = new Poles(ctx.world); // lamp posts and signal poles the fire engine can mow down (poles.js)
  const cleared = (x, z) => inKeepClear(ctx.keepClear, x, z);
  ctx.cleared = cleared;
  ctx.parked = new ParkedCars(); // every parked car (the lots', the streets'): drawn together, culled per car
  // (the walks in Ida B. Wells' arcades are open ground under the buildings: nothing is put there — a lamp would stand
  // through the ceiling)
  const arcades = map.buildings.filter((b) => b.arc).map((b) => b.arc.o), aPts = arcades.flat();
  const aBox = aPts.length ? [Math.min(...aPts.map((p) => p[0])), Math.max(...aPts.map((p) => p[0])), Math.min(...aPts.map((p) => p[1])), Math.max(...aPts.map((p) => p[1]))] : null;
  const inArcade = (x, z, r) => !!aBox && x > aBox[0] - r && x < aBox[1] + r && z > aBox[2] - r && z < aBox[3] + r &&
    [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => arcades.some((o) => inRing(x + dx, z + dz, o)));
  ctx.onSidewalk = (x, z, r = 0.45) => ctx.surface.heightAt(x, z) >= SLAB_H - 0.01 && !cleared(x, z) && !ctx.world.hits(x, z, r) && !inArcade(x, z, r);
  // building footprints are only turned into colliders later, so query the data directly
  const bBoxes = map.buildings.map((b) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { b, x0, x1, z0, z1 };
  });
  // (filed by 64 m square, so a probe looks only at the boxes round it, not all two thousand)
  const BCELL = 64, bCells = new Map(), bKey = (ix, iz) => ix * 65536 + iz;
  for (const e of bBoxes)
    for (let ix = Math.floor(e.x0 / BCELL); ix <= Math.floor(e.x1 / BCELL); ix++)
      for (let iz = Math.floor(e.z0 / BCELL); iz <= Math.floor(e.z1 / BCELL); iz++) {
        const k = bKey(ix, iz);
        (bCells.get(k) ?? bCells.set(k, []).get(k)).push(e);
      }
  const nearBoxes = (x, z, r) => {
    const p = Math.abs(r) + 1e-6, out = [];
    for (let ix = Math.floor((x - p) / BCELL); ix <= Math.floor((x + p) / BCELL); ix++)
      for (let iz = Math.floor((z - p) / BCELL); iz <= Math.floor((z + p) / BCELL); iz++) {
        const list = bCells.get(bKey(ix, iz));
        if (list) for (const e of list) out.push(e);
      }
    return out;
  };
  ctx.insideBuilding = (x, z, r = 0) =>
    nearBoxes(x, z, r).some(({ b, x0, x1, z0, z1 }) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r &&
      [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => inRing(x + dx, z + dz, b.o))) ||
    (map.landmarks ?? []).some((l) => l.outlines?.some((o) => inRing(x, z, o)));

  markOpenBridges(map); // the raised Ida B. Wells and Kinzie St bascules: no paint, props or traffic on their leaves
  const eisenhower = planEisenhower(ctx); // the closed approach to the raised Eisenhower span shut to routing; its median barrier's runs (before the decks)
  prepShoppingStreets(map); // the Sullivan Center's rounded corner (its iron front comes with the shops)
  prepMillennium(map); // the park's generic lawns / beds / pools make way for the raised deck
  prepBuckingham(map); // ditto round Buckingham Fountain: the plaza, basin and gardens are built from reference
  prepWashingtonSquare(map); // the bed round its fountain makes way for the walks and the plaza
  prepPrintersRowPark(map); // OSM's round grass bed makes way for the ring walk
  prepIntlSchool(map); // the school on 9th and its pitch over the bake's two lawns there (phantoms now: see buildTrees)
  prepContemporaryArt(map); // the Museum of Contemporary Art, missing from the bake: the park's lawn cut back for it
  prepChasePlaza(map); // the sunken plaza in front of Chase Tower: a hole in its block's slab and the land under it
  prepRiverfront(map); // the glass store on the river: its terrace and steps cut out of the bank
  buildTerrain(ctx);
  buildFreight(ctx); // its embankment, tracks, bridges, portals, street ends, the plinth lip and the train
  buildBlocks(ctx);
  await breathe();
  ctx.beachCount = buildBeaches(ctx); // Oak Street, Ohio Street and 12th Street Beaches: the sand, its wall (before the campus: Northerly Island's path bends round it)
  buildMillennium(ctx); // Millennium Park: the 1.6 m deck, its stairs and ramps, and what stands on it
  buildParking(ctx); // surface parking lots: stalls, lot lights, the booth, parked cars
  const tailgate = buildTailgateLot(ctx); // South Stadium Lot by Soldier Field: oval lot + Sunday tailgates (tailgate.js)
  buildGasStations(ctx); // the five real gas stations: forecourt, canopy over the pumps, the store, the price sign
  buildBuckingham(ctx); // Buckingham Fountain: pink granite plaza, quatrefoil basin, the fountain and its gardens
  buildMarkings(ctx);
  buildBridges(ctx);
  buildRailings(ctx);
  ctx.dividers = buildDividers(ctx); // the concrete wall down the median between the local N Lake Shore Dr and the Drive
  buildLandmarks(ctx);
  buildNavyPier(ctx);
  buildRiverfront(ctx); // the terrace, steps and river wall round the glass store at Michigan Avenue
  await breathe();
  buildGrantParkSouth(ctx, [...(map.landmarks?.some((l) => l.kind === 'field') ? GRANT_PARK_SOUTH : []), ...COURTS]); // ballfields down by Roosevelt; tennis / pickleball where they really are
  buildLakeShorePark(ctx); // the running track and the tennis courts behind the Museum of Contemporary Art
  ctx.railStats = buildRails(ctx); // the yards, the Rock Island embankment out of LaSalle Street Station and its diesel train
  ctx.metraStats = buildMetraElectric(ctx); // the Metra Electric in its sunk channel, bridges over it, its electric trains
  ctx.unionStats = buildUnionCut(ctx); // Union Station's four tracks sunk from Polk to Roosevelt, a Metra diesel and an Amtrak train
  ctx.printersRow = buildPrintersRow(ctx); // café tables along Dearborn (its fronts: shopfronts.js)
  ctx.dearbornPark = buildDearbornParkWall(ctx); // the brick wall round the community behind Dearborn Station
  await breathe();
  buildRiverwalk(ctx);
  buildGardens(ctx);
  ctx.washingtonSquare = buildWashingtonSquare(ctx); // diagonal walks, the fountain plaza, benches, lamps, rows of trees
  ctx.printersRowPark = buildPrintersRowPark(ctx); // Printers Row Park: ring walk round the round lawn, the fountain plaza, benches, lamps, trees
  buildBuildings(ctx);
  await breathe();
  ctx.postOffice = buildOldPostOffice(ctx); // the Eisenhower tunnels through it
  ctx.shopfronts = planShopfronts(ctx); // which fronts get shops / places to eat: the State St + Mag Mile corridors, OSM-mapped shops, Printer's Row (built below)
  ctx.shopfronts.overhangs.push(...(ctx.sigOverhangs ?? [])); // (the casino's banners and marquee: no scaffold up through them)
  for (const [p, q] of ctx.porticoes) ctx.shopfronts.take(p, q); // (the LaSalle banks' columns stay clear)
  ctx.jewelersSign = buildJewelersSign(ctx); // the Jewelers Center's neon blade sign on Wabash (on the overhang list before any scaffold is planned)
  ctx.congressHotel = buildCongressHotel(ctx); // the Congress Plaza Hotel's canopy over its Michigan layby, and the doors under it (ditto; before the furniture: no lamps under it)
  buildColliders(ctx);
  ctx.decks.build(ctx);
  ctx.eisenhower = buildEisenhower(ctx, eisenhower); // median barrier, edge lines, abutments, the I-290 sign gantry, the road crew's closure
  await breathe();
  buildCuts(ctx);
  buildCovers(ctx); // (before the furniture: it keeps the cover clear)
  buildElevated(ctx);
  await breathe();
  buildRamps(ctx);
  const beacons = buildBarricades(ctx);
  const signalGroup = buildSignals(ctx);
  buildFurniture(ctx);
  buildWaterPlant(ctx); // its fences, guard house and gates (after the trees: the scatter stays as it was)
  buildHarbor(ctx); // the lock's gate cabins, the lighthouse
  buildMaggieDaley(ctx); // the footbridge, the skating ribbon, mini golf, the play garden, trees and benches (after the scatter)
  buildButlerField(ctx); // Butler Field and the Petrillo Music Shell (park-events.js's July stage)
  await breathe();
  buildStreetDetails(ctx);
  ctx.magMile = buildMagMile(ctx); // N Michigan Ave's planters, trees and seasonal planting (after the lamps, signals and bus stops: they keep their spots)
  ctx.stateStreet = buildStateStreet(ctx); // State St's planters, Wacker to Jackson, and the tables on its median
  await breathe();
  // this session's road works: 8 blocks shut for the visit (before the scaffold egg's drop locations,
  // so the egg never stands on a closed block, and before any mission picks a start or a stop)
  ctx.roadWorks = planRoadWorks(map, ctx);
  const scaffoldLocations = planScaffoldLocations(map, ctx); // this launch's crane drop locations, plus the old Dearborn spot
  const eggs = new EasterEggs(ctx, scaffoldLocations); // before the props, so street furniture keeps clear of them
  await breathe();
  const dining = buildStreetDining(ctx); // sidewalk cafés (all year), Riverwalk patios + the Clark St dining block (summer)
  await breathe();
  const popcorn = buildPopcornStands(ctx); // two popcorn shops: striped awnings, signs and sidewalk queues (business hours)
  ctx.shops = emitShopfronts(ctx); // the planned shop and restaurant fronts (now the cafés and the popcorn shops have claimed theirs)
  const parkEvents = new ParkEvents(ctx); // Millennium Park's summer (Movies in the Park in August …)
  const dibs = buildDibs(ctx); // December–February: chairs holding shovelled-out parking spots
  buildBounds(ctx);
  const props = buildProps(ctx); // subway entrances, shelters, manholes (static) + smashables (instanced)
  const alleyBins = new AlleyDumpsters(ctx, props); // dumpsters down the alleys: instances asleep, live bins near the player
  await breathe();
  const roadWorks = Object.assign(ctx.roadWorks, { stats: buildRoadWorks(ctx) }); // barriers, cones, signage, the crew and the dug-up road on each closed block
  await breathe();
  // this launch's construction sites: up to 50 valid building frontages, then 8 spread out and clear of the
  // road works. Scaffold, crane and hanging block; no map markers (crane-sites.js)
  const craneSites = planCraneSites(map, ctx);
  const craneGroup = buildCraneSites(ctx, craneSites);
  craneSites.group = craneGroup;
  craneSites.update = (dt, player) => updateCraneSites(ctx, craneGroup, dt, player, craneSites);
  await breathe();
  const streetParking = buildStreetParking(ctx); // cars down the curbs that really have parking, in the bays (last: it keeps clear of all the above)
  await breathe();
  ctx.parked.build(ctx);
  await breathe();
  buildParkCrowds(ctx); // people round Buckingham Fountain and the Bean
  const walkers = buildSidewalkCrowd(ctx); // the people on the sidewalks (after everything they walk round is placed)

  let group, meshes = null;
  if (focus) {
    meshes = B.buildStreamed(focus);
    meshes.onMesh((m) => ctx.poles.index(m)); // where each pole's vertices ended up, as its square comes in
    meshes.start();
    buildStandIns(map, meshes); // plain masses for the far squares until they're in
    group = new THREE.Group();
    group.name = 'city';
    group.add(meshes.group);
  } else group = B.build();
  await breathe();
  group.add(props.group, alleyBins.group, eggs.group, popcorn.group, craneGroup);
  const mural = buildMuddyWatersMural(map); // Kobra's Muddy Waters, 17 N State St
  if (mural) group.add(mural);
  // camera occluders / overhead boxes were authored flat: lift them onto the ground relief
  ctx.occluders.forEach(liftBox);
  const tOcc = performance.now();
  const occlusion = focus ? buildOcclusionGrid(B.solids, map.bounds, groundAt) : null; // (the game only: what the blocks hide)
  if (occlusion && import.meta.env?.DEV) console.info(`occlusion grid: ${B.solids.length} blocks, ${occlusion.solid} squares, ${(performance.now() - tOcc).toFixed(0)} ms`);
  B.solids = null;
  ctx.overheads.forEach(liftBox);
  group.add(signalGroup, beacons);
  for (const g of ctx.dynamic ?? []) group.add(g); // moving landmark parts (the Centennial Wheel)
  ctx.poles.index(group, meshes?.group); // where each pole's vertices ended up in the merged meshes (streamed: as they come)
  group.add(ctx.poles.group);
  const glints = new WaterGlints(map);
  group.add(glints.mesh);
  return {
    group,
    map,
    bounds: map.bounds,
    // what a sight line past the city comes down on: the plinth's top, then the table (draw-distance.js)
    model: { ...map.bounds, pad: PLINTH_PAD, floorY: PLINTH_Y, tablePad: TABLE_PAD, tableY: TABLE_Y },
    world: ctx.world,
    surface: ctx.surface,
    occluders: ctx.occluders,
    overheads: ctx.overheads,
    occlusion, // the solid blocks' height map (occlusion.js), or null in headless builds
    glints,
    terrain,
    busStops: ctx.busStops,
    decks: ctx.decks,
    poles: ctx.poles,
    taxiDocks: ctx.taxiDocks ?? [],
    animated: ctx.animated ?? [],
    freightTrain: ctx.freightTrain ?? null,
    wallDist: map.freight?.wallDist ?? null, // distance to the boundary wall (the camera looks down beside it)
    props,
    alleyBins,
    propSets: ctx.propSets ?? [], // the twin lamps, their pools and the signal lenses (props.js PropSet: main.js culls them)
    roadWorks,
    craneSites,
    eggs,
    dining,
    popcorn,
    walkers,
    parkEvents,
    tailgate,
    dibs,
    parked: ctx.parked,
    streetParking, magMile: ctx.magMile, stateStreet: ctx.stateStreet,
    railStats: ctx.railStats,
    metraStats: ctx.metraStats,
    unionStats: ctx.unionStats,
    commuterTrains: [...(ctx.metraTrains ?? []), ...(ctx.rockIsland ? [ctx.rockIsland.train] : []), ...(ctx.unionTrains ?? [])], // (Metra Electric sets, the Rock Island diesel, Union Station's diesels)
    printersRow: ctx.printersRow,
    dearbornPark: ctx.dearbornPark,
    postOffice: ctx.postOffice,
    jewelersSign: ctx.jewelersSign ?? null, // the sign's spot on the Mallers Building's Wabash wall (Story Day 1 drop-off)
    congressHotel: ctx.congressHotel ?? null, // the Congress Plaza Hotel's doors on Michigan and its layby's curb
    eisenhower: ctx.eisenhower,
    shops: ctx.shops,
    shopfronts: ctx.shopfronts, // (the plan: which building fronts were dressed, and as what)
    stats: B.stats,
    meshes, // (the static city's meshes on their way in: mesh-stream.js; null once built here)
  };
}

/**
 * Stand-ins for the map squares the mesh worker hasn't sent yet (mesh-stream.js): each building's outline (or its
 * mapped parts) raised to its height in its own wall colour, flat roofed, and the tall landmarks the same way, one
 * mesh a square. Only for the first second or two of play, while you're still at the start, and mostly seen through
 * the fog — just so an open view across the city never shows a hole while the far squares come in.
 */
function buildStandIns(map, meshes) {
  const squares = new Map(); // map square → { pos, nrm, col } (plain arrays)
  const bytes = new Map(); // colour → its sRGB bytes
  const rgb = (hex) => bytes.get(hex) ?? bytes.set(hex, ((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255])(new THREE.Color(hex).getHex())).get(hex);
  const mass = (ring, y0, y1, wall, roof) => {
    if (!ring || ring.length < 3 || !(y1 > y0)) return;
    let cx = 0, cz = 0, area = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= ring.length; cz /= ring.length;
    const cell = cellAt(cx, cz);
    if (meshes.ringOf(cell) === 0) return; // (in before the splash)
    for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
    const sq = squares.get(cell) ?? squares.set(cell, { pos: [], nrm: [], col: [] }).get(cell);
    const g = groundAt(cx, cz), Y0 = y0 + g, Y1 = y1 + g;
    // a hair inside the real one, so the two never fight where a building spans squares
    const k = 0.985, pts = ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
    const tri = (a, b, c, n, color) => {
      // wound to face along n
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) [b, c] = [c, b];
      for (const p of [a, b, c]) { sq.pos.push(p[0], p[1], p[2]); sq.nrm.push(n[0], n[1], n[2]); sq.col.push(...color, 255); }
    };
    const wc = rgb(wall), rc = rgb(roof), s = area > 0 ? 1 : -1;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      const n = [(s * (bz - az)) / L, 0, (-s * (bx - ax)) / L]; // outward
      tri([ax, Y0, az], [bx, Y0, bz], [bx, Y1, bz], n, wc);
      tri([ax, Y0, az], [bx, Y1, bz], [ax, Y1, az], n, wc);
    }
    const up = [0, 1, 0];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []))
      tri([pts[a][0], Y1, pts[a][1]], [pts[b][0], Y1, pts[b][1]], [pts[c][0], Y1, pts[c][1]], up, rc);
  };
  for (const b of map.buildings) {
    const { fam, wall } = paletteFor(b, mulberry32((b.id % 2147483646) + 1)); // (its own generator: as buildBuildings draws it)
    if (b.parts?.length) for (const p of b.parts) mass(p.o, (p.m ?? 0) * HEIGHT_SCALE, p.H * HEIGHT_SCALE, p.c ? nearestWall(p.c).hex : wall, fam.roof);
    else mass(b.o, (b.m ?? 0) * HEIGHT_SCALE, Math.max(4, b.H * HEIGHT_SCALE), wall, fam.roof);
  }
  for (const l of map.landmarks ?? []) {
    if (l.kind === 'willis') {
      const h = l.size / 2, c = Math.cos(l.rot ?? 0), sn = Math.sin(l.rot ?? 0);
      mass([[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => [l.x + x * c + z * sn, l.z - x * sn + z * c]), 0, 442 * HEIGHT_SCALE, '#5f5b8c', '#46426e');
    } else if (l.H > 6) for (const o of l.outlines ?? []) mass(o, 0, l.H * HEIGHT_SCALE, '#b9ae9f', '#8f877c');
  }
  const mat = toonVC();
  for (const [cell, sq] of squares) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(sq.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(sq.nrm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(sq.col), 4, true));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'stand-in';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    meshes.addStandIn(cell, mesh);
  }
}

// --- ground ------------------------------------------------------------------------------------
// the model runs a block past the map edge (freight.js), then the plinth's frame; the table runs on 900 m past that
const PLINTH_PAD = FRINGE + 9, PLINTH_Y = -8, TABLE_PAD = 900 + PLINTH_PAD, TABLE_Y = -13;
function buildTerrain({ map, B }) {
  const { minX, maxX, minZ, maxZ } = map.bounds;
  const M = PLINTH_PAD, T = TABLE_PAD;
  B.box(minX - T, TABLE_Y - 1, minZ - T, maxX + T, TABLE_Y, maxZ + T, PALETTE.table, { cast: false }); // the table it sits on
  B.box(minX - M, TABLE_Y, minZ - M, maxX + M, PLINTH_Y, maxZ + M, PALETTE.dioramaBase, { cast: false }); // diorama plinth
  // matte toned asphalt on top; plain river walls down the sides
  for (const q of map.land) {
    const p = q.cut ?? q; // (a terrace cut out of the bank: riverfront-store.js)
    const pits = (map.pits ?? []).filter(({ land }) => inRing(land[0][0], land[0][1], p.outer) && !p.holes.some((h) => inRing(land[0][0], land[0][1], h))).map(({ land }) => land); // (sunken plazas)
    B.extrude(pits.length ? { outer: p.outer, holes: [...p.holes, ...pits] } : p, -8, 0, PALETTE.asphalt, PALETTE.landBody, { cast: false, surface: 'asphalt' }, { cast: false });
  }
  for (const p of map.water) {
    // the river is dyed Kelly green for St Patrick's month (the lake and fountains stay blue)
    const c = p.kind === 'lake' ? PALETTE.lake : SEASON.stPatricks ? KELLY_GREEN : PALETTE.water;
    B.extrude(p, -8, WATER_Y, c, c, { cast: false }); // plain toon water (no flow pattern)
  }
}

function buildBlocks({ map, B, surface }) {
  for (const q of map.blocks) {
    const p = q.cut ?? q;
    const pits = (map.pits ?? []).filter(({ slab }) => inRing(slab[0][0], slab[0][1], p.outer)).map(({ slab }) => slab); // sunken plazas (chase-plaza.js) are holes in it
    B.extrude(pits.length ? { outer: p.outer, holes: [...p.holes, ...pits] } : p, 0, SLAB_H, PALETTE.sidewalk, PALETTE.sidewalk, { surface: 'paving' }); // concrete slabs + joints
    surface.addPolygon(q, SLAB_H);
  }
  for (const p of map.parks) {
    if (p.phantom) continue; // (built over: intl-school.js)
    // manicured turf block (mowing stripes) with a crisp stone edging; the framing walkway around it
    // is the sidewalk paving it sits on
    B.extrude(p, SLAB_H, SLAB_H + 0.1, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, { cast: false });
    surface.addPolygon(p, SLAB_H + 0.1);
    const ring = p.outer;
    if (ring.length >= 3 && ring.length < 400) {
      const right = (() => {
        const [ax, az] = ring[0], [bx, bz] = ring[1], L = Math.hypot(bx - ax, bz - az) || 1;
        return inPoly((ax + bx) / 2 - ((bz - az) / L) * 0.4, (az + bz) / 2 + ((bx - ax) / L) * 0.4, p);
      })();
      B.sweep(ring.flat(), true, right ? 0 : -0.32, right ? 0.32 : 0, SLAB_H + 0.115, SLAB_H + 0.115, PALETTE.curb, { cast: false, sides: false, offset: -1 });
    }
  }
  for (const p of map.plazas ?? []) B.extrude(p.cut ?? p, SLAB_H, SLAB_H + 0.05, PALETTE.plaza, PALETTE.plaza, { cast: false, surface: 'paving' });
}

// --- road paint ----------------------------------------------------------------------------------
function buildMarkings({ map, B, decks }) {
  const Y = 0.02;
  // a liftable bridge's lane paint would hang in the air once its leaves swing up: leave its deck bare
  const noPaint = new Set(liftableBridges(map).map((b) => map.edges[b.edge]).filter(Boolean));
  const a = {}, b = {};
  let lift = () => 0; // paint rides up onto raised decks
  const strip = (pl, s0, s1, l0, l1, color) => {
    for (let s = s0; s < s1 - 0.05; s += 4) {
      const e = Math.min(s1, s + 4);
      pl.sample(s, a);
      pl.sample(e, b);
      const ya = Y + lift(s), yb = Y + lift(e);
      B.face(
        [a.x - a.dz * l0, ya, a.z + a.dx * l0], [a.x - a.dz * l1, ya, a.z + a.dx * l1],
        [b.x - b.dz * l1, yb, b.z + b.dx * l1], [b.x - b.dz * l0, yb, b.z + b.dx * l0],
        UP, color, { offset: -2, sunk: Math.min(ya, yb) < -1 }
      );
    }
  };
  const dashes = (pl, s0, s1, l, color) => {
    for (let s = s0 + 1; s + 3 <= s1 - 1; s += 7.5) strip(pl, s, s + 3, l - 0.08, l + 0.08, color);
  };
  // where highway links merge or fork (every street meeting there a *_link, or a link joining a one-way carriageway
  // of the Drive / a motorway away from any lights) nobody crosses on foot and nobody stops: no zebras, no stop bars
  // (their arms meet at shallow angles, so the stripes would pile up)
  const rampJoin = (n) => {
    const arms = map.adjacency[n.id];
    return arms.every(({ edge }) => /_link$/.test(edge.cls ?? '')) ||
      (!n.signal && arms.every(({ edge }) => /_link$/.test(edge.cls ?? '') || (/^(motorway|trunk)$/.test(edge.cls ?? '') && edge.one)));
  };
  for (const e of map.edges) {
    if (e.minor || e.len < 6 || e.openBridge || noPaint.has(e)) continue;
    lift = (s) => decks.edgeY(e, s);
    const pl = new Polyline(flat(e.pts));
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const s0 = A.clear ? A.clear + 3.5 : 0, s1 = e.len - (N.clear ? N.clear + 3.5 : 0);
    if (s1 - s0 < 4) continue;
    const hw = e.w / 2;
    if (!e.one) {
      for (const off of [-0.24, 0.24]) strip(pl, s0, s1, off - 0.09, off + 0.09, PALETTE.laneYellow);
      const per = Math.max(1, Math.floor(e.lanes / 2));
      for (let k = 1; k < per; k++) for (const sg of [-1, 1]) dashes(pl, s0, s1, (sg * k * hw) / per, PALETTE.laneWhite);
    } else {
      const lw = e.w / Math.max(1, e.lanes);
      for (let k = 1; k < e.lanes; k++) dashes(pl, s0, s1, -hw + k * lw, PALETTE.laneWhite);
    }
    // stop bars across the lanes arriving at a junction
    if (N.clear && e.one !== -1 && !rampJoin(N)) strip(pl, s1 - 0.6, s1, e.one ? -hw + 0.4 : 0.3, hw - 0.4, PALETTE.laneWhite);
    if (A.clear && e.one !== 1 && !rampJoin(A)) strip(pl, s0, s0 + 0.6, -hw + 0.4, e.one ? hw - 0.4 : -0.3, PALETTE.laneWhite);
  }
  // zebra crosswalks on every approach of every junction
  for (const n of map.nodes) {
    if (!n.clear || rampJoin(n)) continue;
    for (const { edge: e, atStart } of map.adjacency[n.id]) {
      if (e.minor || e.len < n.clear + 7 || noPaint.has(e)) continue;
      lift = (s) => decks.edgeY(e, s);
      const pl = new Polyline(flat(e.pts));
      const s = atStart ? n.clear + 0.3 : e.len - n.clear - 3.1;
      const hw = e.w / 2;
      for (let l = -hw + 1; l <= hw - 0.99; l += 1.6) strip(pl, s, s + 2.8, l - 0.4, l + 0.4, PALETTE.laneWhite);
    }
  }
}

/**
 * Median dividing walls (bake: map.dividers — the local N Lake Shore Dr and the Drive, Erie St to the north corner):
 * a plain concrete wall with a coping, solid to every car ('tall', like the Dearborn Park wall) and kept clear of
 * lamps, hydrants and props.
 */
function buildDividers({ map, B, world, keepClear }) {
  const H = 1.15, T = 0.45, WALL = '#cfc9bd', CAP = '#e2ddd2';
  let length = 0;
  for (const dv of map.dividers ?? []) {
    const pts = dv.pts;
    if (pts.length < 2) continue;
    B.sweep(pts.flat(), false, -T / 2, T / 2, 0, H, WALL);
    B.sweep(pts.flat(), false, -T / 2 - 0.06, T / 2 + 0.06, H, H + 0.1, CAP, { cast: false });
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / L) * (T / 2 + 0.05), nz = ((bx - ax) / L) * (T / 2 + 0.05);
      const it = world.addPolygon([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]], 'tall');
      if (it) it.wall = true; // (a patient or a fare is never put on the far side of it)
      keepClear.push({ poly: [[ax + nx * 3, az + nz * 3], [bx + nx * 3, bz + nz * 3], [bx - nx * 3, bz - nz * 3], [ax - nx * 3, az - nz * 3]] });
      length += L;
    }
  }
  return { runs: (map.dividers ?? []).length, length: Math.round(length) };
}

function buildRailings({ map, B }) {
  for (const p of map.railings) B.extrude(p, 0, 1.15, PALETTE.railing);
}

/** Colliders straight from the bake's cleaned, merged, deduplicated rings. */
function buildColliders({ map, world }) {
  for (const ring of map.colliders?.buildings ?? []) world.addPolygon(ring, 'tall'); // blocks at every level
  for (const ring of map.colliders?.water ?? []) world.addPolygon(ring);
}

// --- buildings -------------------------------------------------------------------------------
/**
 * Mitred offset of a simple ring: d > 0 grows it outward, d < 0 shrinks it. Returns null when the
 * result would fold over (insets on thin / complex footprints).
 */
function offsetRing(ring, d) {
  const n = ring.length;
  if (n < 3) return null;
  // which side of the first edge is outside?
  const [ax, az] = ring[0], [bx, bz] = ring[1];
  const el = Math.hypot(bx - ax, bz - az) || 1;
  const lx = -(bz - az) / el, lz = (bx - ax) / el;
  const out = inRing((ax + bx) / 2 + lx * 0.05, (az + bz) / 2 + lz * 0.05, ring) ? -1 : 1;
  const res = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i - 1 + n) % n], c = ring[i], q = ring[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, l2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
    const n1x = (-(c[1] - p[1]) / l1) * out, n1z = ((c[0] - p[0]) / l1) * out;
    const n2x = (-(q[1] - c[1]) / l2) * out, n2z = ((q[0] - c[0]) / l2) * out;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    const cos = Math.max(0.35, mx * n1x + mz * n1z);
    res.push([c[0] + (mx * d) / cos, c[1] + (mz * d) / cos]);
  }
  if (d < 0 && res.some(([x, z]) => !inRing(x, z, ring))) return null;
  return res;
}
const ringArea = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
};

/**
 * OSM sometimes maps a building twice (University Center at State / Ida B. Wells), a tower as its own building on top
 * of a bigger outline (899 S Plymouth at State / 9th), a building's halves whole and again in parts (the
 * InterContinental at Michigan / Illinois), or a part again as a building (Aqua's podium). The shared walls are then
 * drawn twice in one plane and flicker between the two facades. `list` holds every wall ring as drawn — { o, H, m,
 * grp }, rings of one grp (a building the bake split) never compared. Each ring is pulled in just enough that every
 * same-facing wall it shares (over some common height) with a taller ring, as that ring will be drawn, ends up either
 * WALL_INSET or more in front of it or WALL_INSET or more behind it — so the taller ring always owns a shared wall, and
 * pulling one wall in never carries it onto another that used to stand clear. (Stopgap until the bake resolves
 * overlapping outlines itself.) Overlapping rings of the same height would still fight over their roofs, so each
 * goes ROOF_DROP under the one before it. Returns { inset, lower }: ring index → metres in / down (absent = 0).
 */
const WALL_INSET = 0.06, ROOF_DROP = 0.05;
function coplanarInsets(list) {
  const REACH = 0.5, PAR = Math.cos(0.02); // walls up to 50 cm apart (the deepest inset is ~30 cm), parallel to ~1°
  // walls as unit directions, every ring read with the same winding (same direction = same facing)
  const walls = list.map((b) => {
    const o = b.o, out = [];
    let s = 0;
    for (let k = 0, j = o.length - 1; k < o.length; j = k++) s += (o[j][0] - o[k][0]) * (o[j][1] + o[k][1]);
    const sg = s > 0 ? 1 : -1;
    for (let k = 0; k < o.length; k++) {
      const a = o[k], z = o[(k + 1) % o.length], len = Math.hypot(z[0] - a[0], z[1] - a[1]);
      if (len >= 0.5) out.push({ a, z, ux: (sg * (z[0] - a[0])) / len, uz: (sg * (z[1] - a[1])) / len });
    }
    return out;
  });
  // off: how far p stands outside wall e (the outward side, for this winding); at: how far along it
  const off = (e, p) => (p[0] - e.a[0]) * e.uz - (p[1] - e.a[1]) * e.ux, at = (e, p) => (p[0] - e.a[0]) * e.ux + (p[1] - e.a[1]) * e.uz;
  /** For each same-facing stretch rings i and j share: how far i's wall stands outside j's there, [least, most]. */
  const stretches = (i, j) => {
    const out = [];
    for (const e of walls[i]) for (const f of walls[j]) {
      if (e.ux * f.ux + e.uz * f.uz < PAR || Math.abs(off(e, f.a)) > REACH || Math.abs(off(e, f.z)) > REACH) continue;
      const e1 = at(e, e.z), f0 = at(e, f.a), f1 = at(e, f.z);
      const lo = Math.max(Math.min(0, e1), Math.min(f0, f1)), hi = Math.min(Math.max(0, e1), Math.max(f0, f1));
      if (hi - lo < 0.5) continue;
      const p = (t) => [e.a[0] + e.ux * t, e.a[1] + e.uz * t], s0 = off(f, p(lo)), s1 = off(f, p(hi));
      out.push([Math.min(s0, s1), Math.max(s0, s1)]);
    }
    return out;
  };
  // candidates: footprints whose boxes overlap by more than a hair (a sweep along x; ~1,200 pairs on the full map)
  const box = list.map((b) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { x0, x1, z0, z1 };
  });
  const byX = list.map((_, i) => i).sort((p, q) => box[p].x0 - box[q].x0);
  const nb = list.map(() => []), level = [];
  for (let s = 0; s < byX.length; s++) {
    const i = byX[s], a = box[i], A = list[i];
    for (let t = s + 1; t < byX.length && box[byX[t]].x0 < a.x1 - 0.3; t++) {
      const j = byX[t], b = box[j], B = list[j];
      if (b.z0 >= a.z1 - 0.3 || a.z0 >= b.z1 - 0.3 || b.x1 <= a.x0 + 0.3) continue;
      if (B.grp === A.grp) continue; // (split pieces of one building never overlap)
      if (Math.min(A.H, B.H) - Math.max(A.m ?? 0, B.m ?? 0) < 0.5) continue; // no common height
      // level roofs on footprints that overlap at all (party walls drawn into each other included): one goes under — 5 cm
      // where the boxes merely overlap is never seen
      if (Math.abs(A.H - B.H) < ROOF_DROP) level.push([i, j]);
      const ij = stretches(i, j);
      if (!ij.length) continue;
      nb[i].push([j, ij]);
      nb[j].push([i, ij.map(([s0, s1]) => [-s1, -s0])]); // (j's walls stand outside i's by the opposite amount)
    }
  }
  const order = list.map((_, i) => i).sort((p, q) => list[q].H - list[p].H || p - q); // tallest first
  const rank = new Int32Array(list.length);
  order.forEach((i, r) => { rank[i] = r; });
  const inset = new Map();
  for (const i of order) {
    // pulled in d, a wall that stood s outside a taller ring's (itself pulled in dj) sits s + dj − d in front of it:
    // d must stay clear of the band where that is within WALL_INSET either way, so step past each band it lands in
    const bands = [];
    for (const [j, ss] of nb[i]) if (rank[j] < rank[i]) for (const [s0, s1] of ss) {
      const dj = inset.get(j) ?? 0;
      bands.push([s0 + dj - WALL_INSET, s1 + dj + WALL_INSET]);
    }
    let d = 0;
    for (let moved = true; moved; ) {
      moved = false;
      for (const [lo, hi] of bands) if (d > lo && d < hi) { d = hi; moved = true; }
    }
    if (d > 0) inset.set(i, d);
  }
  const under = list.map(() => []), lower = new Map();
  for (const [i, j] of level) (rank[i] > rank[j] ? under[i] : under[j]).push(rank[i] > rank[j] ? j : i);
  for (const i of order) {
    let d = 0;
    for (const j of under[i]) d = Math.max(d, (lower.get(j) ?? 0) + ROOF_DROP);
    if (d > 0) lower.set(i, d);
  }
  return { inset, lower };
}
const shade = (hex, k, add = 0) => {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * k + add); c.g = Math.min(1, c.g * k + add); c.b = Math.min(1, c.b * k + add);
  return `#${c.getHexString()}`;
};

/**
 * Roofline: a projecting cornice slab under the roof edge and a parapet rim around the roof (its top
 * a lighter coping, like the light roof rims in the CJS2 footage). Returns the new top height.
 */
function roofline(B, ring, top, wall, trim) { // eslint-disable-line no-unused-vars
  if (ring.length > 40 || ringArea(ring) < 40 || top > VIEW_CEILING) return top; // tower tops are never on screen
  const corn = offsetRing(ring, 0.45), outer = offsetRing(ring, 0.22), inner = offsetRing(ring, -0.28);
  if (!corn || !outer || !inner) return top;
  if (ringArea(corn) < ringArea(ring)) return top; // folded
  B.extrude({ outer: corn, holes: [] }, top - 0.75, top - 0.05, trim.cornice, trim.cornice);
  B.extrude({ outer, holes: [inner] }, top - 0.05, top + 0.85, trim.coping, trim.parapet);
  return top + 0.85;
}

function buildBuildings(ctx) {
  const { map, B, occluders, overheads, keepClear, porticoes } = ctx;
  // every wall ring as drawn — a building's outline, or its parts and the podium round them — so a wall that two of
  // them share goes to the taller one (coplanarInsets)
  const rings = [], slot = map.buildings.map((b) => {
    if (isPostOffice(b)) return null;
    const add = (o, H, m, grp) => rings.push({ o, H, m: m ?? 0, grp }) - 1;
    if (!b.parts) return { o: add(b.o, b.H, b.m, b.id) };
    return {
      pod: groundCoverage(b) < 0.75 ? add(b.o, Math.min(Math.max(4, b.H), 12), 0, `${b.id}:pod`) : null,
      parts: b.parts.map((p, k) => add(p.o, p.H, p.m, `${b.id}:${k}`)),
    };
  });
  const { inset: insets, lower } = coplanarInsets(rings);
  const shell = (ring, i) => { const d = i == null ? 0 : insets.get(i) ?? 0; return d ? offsetRing(ring, -d) ?? ring : ring; };
  const drop = (i) => (i == null ? 0 : lower.get(i) ?? 0); // (a roof level with an overlapping one goes under it)
  for (const [bi, b] of map.buildings.entries()) {
    if (isPostOffice(b)) continue; // drawn whole, tunnel and all, by post-office.js
    const at = slot[bi];
    const sig = SIGNATURE.get(b.id);
    if (sig?.build) {
      // a building drawn its own way (signature.js): on its footprint, or its parts, as the walls it shares are pulled in
      const part = (k) => (b.parts?.[k] ? shell(b.parts[k].o, at.parts?.[k]) : null);
      const r = sig.build(B, b, { world: ctx.world, keepClear, overheads, part, ring: shell(b.o, at.o), dynamic: (ctx.dynamic ??= []) });
      if (r) {
        const box = (o, y0, y1) => {
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
          for (const [x, z] of o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
          return { minX: x0, maxX: x1, minY: y0, maxY: y1, minZ: z0, maxZ: z1, rings: [o] };
        };
        if (r.arcade) { // (over a covered walk: as an ordinary building's arcade, below)
          const h = b.arc.h;
          occluders.push({ ...r.arcade.ground, minY: 0, maxY: h }, box(b.o, h, r.top));
          overheads.push({ ...r.arcade.strip, minY: h - 0.7, maxY: h + 1.5 });
        } else occluders.push(box(b.o, 0, r.top));
        for (const t of r.boxes ?? []) occluders.push(box(t.ring, r.top, t.top)); // (a tower and its spire over the roof)
        if (r.overhangs) (ctx.sigOverhangs ??= []).push(...r.overhangs);
        if (B.solids && r.solid) B.solids.push({ o: b.o, y1: r.solid }); // (what it hides: occlusion.js)
        continue;
      }
    }
    const rng = mulberry32((b.id % 2147483646) + 1);
    const { fam, wall } = paletteFor(b, rng);
    const style = fam.style === 3 && b.H < 110 ? 2 : fam.style; // mid-rise modern → ribbon windows
    const facade = { style, color: fam.glass };
    const masonry = fam.style === 1;
    const trim = TRIMS[Object.keys(FAMILIES).find((k) => FAMILIES[k] === fam)] ?? TRIMS.stone;
    const H = Math.max(4, b.H * HEIGHT_SCALE);
    const minH = (b.m ?? 0) * HEIGHT_SCALE;
    let topY = H, arcade = null;
    if (b.parts) {
      // where the mapped parts leave most of the outline bare at street level (a tower part mapped over
      // a bigger lot), the rest of the outline stands as a podium — the collider follows the outline, so
      // it must be visible (walls it shares with a taller part are pulled in behind that part: coplanarInsets)
      if (at.pod != null) {
        const pod = shell(b.o, at.pod), podH = Math.min(H, 12) - drop(at.pod);
        B.building({ outer: pod, holes: b.h ?? [] }, 0, podH, wall, facade, fam.roof);
        topY = Math.max(topY, roofline(B, pod, podH, wall, trim));
      }
      // real OSM building:part massing (setbacks, crowns, podiums) — gains rooflines, keeps its shape
      for (const [k, p] of b.parts.entries()) {
        const pWall = p.c ? nearestWall(p.c).hex : wall;
        const roofH = (p.roof?.h ?? 0) * HEIGHT_SCALE;
        const y0 = (p.m ?? 0) * HEIGHT_SCALE, y1 = Math.max(y0 + 1, p.H * HEIGHT_SCALE - roofH) - drop(at.parts[k]);
        const po = shell(p.o, at.parts[k]);
        B.building({ outer: po, holes: p.h ?? [] }, y0, y1, pWall, facade, fam.roof);
        if (roofH > 0.5) B.roof(po, y1, roofH, fam.roof);
        else if (y1 - y0 > 6) topY = Math.max(topY, roofline(B, po, y1, pWall, trim));
      }
    } else {
      const roofH = (b.roof?.h ?? 0) * HEIGHT_SCALE;
      let top = Math.max(minH + 1.5, H - roofH) - drop(at.o);
      const ring = shell(b.o, at.o), area = ringArea(ring);
      const foot = b.arc ? b.arc.h : minH; // (over an arcade the walls start on its ceiling: arcades.js builds below it)
      if (b.arc) arcade = buildArcade(B, b, wall, facade, fam.roof);
      const classic = CLASSIC_FRONTS.has(b.id) && minH <= 0 && roofH <= 0.5 && !b.arc && !b.h?.length
        ? buildClassicFront(B, ring, CLASSIC_FRONTS.get(b.id), wall, facade, fam.roof, offsetRing) : null;
      if (b.id === MCC_ID && minH <= 0 && roofH <= 0.5 && !b.arc) {
        topY = buildMCC(B, top, wall); // the MCC (mcc.js): the slit-windowed triangle on its cut-back base
      } else if (classic) {
        // the LaSalle banks (lasalle.js): the columned base with its loggia, then the plain limestone shaft over it
        porticoes.push(classic.span);
        keepClear.push({ poly: classic.clear });
        B.building({ outer: ring, holes: [] }, classic.y, top, wall, facade, fam.roof);
        topY = roofline(B, ring, top, wall, trim);
        roofDetails(B, ring, top, H, rng);
      } else if (roofH > 0.5) {
        B.building({ outer: ring, holes: b.h ?? [] }, foot, top, wall, facade, fam.roof);
        B.roof(ring, top, roofH, fam.roof);
      } else if (minH <= 0 && masonry && H >= 45 && area >= 450 && !b.h?.length && !b.sullivan) {
        // traditional Loop masonry: a set-back crown tier with its own cornice (not the Sullivan Center: its corner
        // drum runs up to the roof's cornice, shopfronts.js)
        const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
        const inset = Math.max(2.5, Math.min(7, 0.1 * Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))));
        const crown = offsetRing(ring, -inset);
        const split = top * 0.84;
        if (crown && ringArea(crown) > area * 0.3) {
          B.building({ outer: ring, holes: [] }, foot, split, wall, facade, fam.roof);
          roofline(B, ring, split, wall, trim);
          B.building({ outer: crown, holes: [] }, split, top, wall, facade, fam.roof);
          topY = roofline(B, crown, top, wall, trim);
          roofDetails(B, crown, top, H, rng);
        } else {
          B.building({ outer: ring, holes: [] }, foot, top, wall, facade, fam.roof);
          topY = roofline(B, ring, top, wall, trim);
          roofDetails(B, ring, top, H, rng);
        }
      } else {
        B.building({ outer: ring, holes: b.h ?? [] }, foot, top, wall, facade, fam.roof);
        if (minH <= 0) {
          topY = roofline(B, ring, top, wall, trim);
          // glass towers: a darker mechanical penthouse crowning the shaft
          const pent = !masonry && H >= 80 && area >= 400 ? offsetRing(ring, -Math.max(3, Math.sqrt(area) * 0.18)) : null;
          if (pent && ringArea(pent) > area * 0.2) {
            B.building({ outer: pent, holes: [] }, top, top + 6.5, trim.penthouse, { style: 0, color: fam.glass }, fam.roof);
            topY = Math.max(topY, roofline(B, pent, top + 6.5, trim.penthouse, trim));
          } else if (fam !== FAMILIES.mies) roofDetails(B, ring, top, H, rng); // (Mies's roofs stay clean: no water tank)
        }
      }
    }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (arcade) {
      // over an arcade: the ground floor's box under its ceiling, the whole building's above it, and the walk an
      // overhead (driving in shows the car's outline; kept low, so the camera doesn't rise over the roof for it)
      const { ground: g, strip: s } = arcade, h = b.arc.h;
      occluders.push({ ...g, minY: 0, maxY: h });
      occluders.push({ minX: x0, maxX: x1, minY: h, maxY: Math.max(H, topY), minZ: z0, maxZ: z1, rings: [b.o] });
      overheads.push({ ...s, minY: h - 0.7, maxY: h + 1.5 });
    } else occluders.push({ minX: x0, maxX: x1, minY: minH, maxY: Math.max(H, topY), minZ: z0, maxZ: z1, rings: [b.o] }); // (rings: the real footprint, so an angled block's box corners never catch the camera over the street)
  }
}

/** Share of a building's outline covered by its street-level parts (sampled on a coarse grid). */
function groundCoverage(b) {
  const xs = b.o.map((p) => p[0]), zs = b.o.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const step = Math.max(1.5, Math.max(x1 - x0, z1 - z0) / 40), ground = b.parts.filter((p) => (p.m ?? 0) < 1);
  let tot = 0, hit = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
    if (!inRing(x, z, b.o)) continue;
    tot++;
    if (ground.some((p) => inRing(x, z, p.o))) hit++;
  }
  return tot ? hit / tot : 1;
}

function roofDetails(B, ring, y, H, rng) {
  if (y > VIEW_CEILING) return; // above anything the chase camera can show
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); cx += x; cz += z; }
  cx /= ring.length;
  cz /= ring.length;
  const fits = (x, z, hw, hd) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].every(([sx, sz]) => inRing(x + sx * (hw + 1), z + sz * (hd + 1), ring));
  const n = 1 + Math.floor(rng() * 3);
  for (let k = 0; k < n; k++) {
    const hw = 1 + rng() * 1.8, hd = 1 + rng() * 1.5, h = 1 + rng() * 1.4;
    const x = cx + (rng() - 0.5) * (x1 - x0) * 0.5, z = cz + (rng() - 0.5) * (z1 - z0) * 0.5;
    if (!fits(x, z, hw, hd)) continue;
    B.box(x - hw, y, z - hd, x + hw, y + h, z + hd, rng() < 0.6 ? PALETTE.hvac : PALETTE.hvac2);
    B.geometry(GEO.cyl8, place(x, y + h + 0.08, z, 0.6, 0.16, 0.6), '#7c77a8', { cast: false });
  }
  if (H < 26 && rng() < 0.3) {
    const x = cx + (x1 - x0) * 0.2, z = cz - (z1 - z0) * 0.2;
    if (fits(x, z, 1.8, 1.8)) {
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        B.box(x + dx * 1.1 - 0.12, y, z + dz * 1.1 - 0.12, x + dx * 1.1 + 0.12, y + 2.3, z + dz * 1.1 + 0.12, PALETTE.waterTowerRoof);
      B.geometry(GEO.cyl8, place(x, y + 3.6, z, 1.6, 2.6, 1.6), PALETTE.waterTower);
      B.geometry(GEO.cone6, place(x, y + 5.5, z, 1.85, 1.2, 1.85), PALETTE.waterTowerRoof);
    }
  }
  if (H > 110 && rng() < 0.5 && inRing(cx, cz, ring)) {
    const h = 10 + rng() * 14;
    B.box(cx - 0.35, y, cz - 0.35, cx + 0.35, y + h, cz + 0.35, '#f2f2f2');
    B.box(cx - 0.45, y + h - 0.9, cz - 0.45, cx + 0.45, y + h + 0.1, cz + 0.45, '#ef5a48');
  }
}

// --- the 'L' ---------------------------------------------------------------------------------
// The Loop's riveted steel structure, kept to what reads from the chase camera: plain green columns on
// concrete footings at the curbs, knee-braced into transverse girders that carry the twin track girders.
const L_STEEL = '#546a66', L_STEEL_DARK = '#43554f', L_FOOT = '#c3bcae';

/** One column at (x, z): u = along the track, (ix, iz) = towards the track centreline. */
function lColumn(B, x, z, ux, uz, ix, iz, top) {
  const rot = Math.atan2(ux, uz);
  const at = (a, l) => [x + ux * a + ix * l, z + uz * a + iz * l];
  B.obox(x, 0.2, z, 1.1, 0.4, 1.1, rot, L_FOOT, { cast: false }); // concrete footing
  B.obox(x, (0.4 + top) / 2, z, 0.62, top - 0.4, 0.62, rot, L_STEEL); // column shaft
  B.obox(x, top - 0.15, z, 0.85, 0.3, 0.85, rot, L_STEEL_DARK); // capital
  // knee brace up into the cross girder (nothing runs along the curb line to brace against)
  const [sx, sz] = at(0, 0.25), [kx, kz] = at(0, 1.7);
  B.beam(sx, top - 1.8, sz, kx, top, kz, 0.16, L_STEEL);
}

/** Transverse plate girder between a pair of columns: web with a bottom flange. */
function lCrossGirder(B, x, z, ux, uz, half, y0, y1) {
  const rot = Math.atan2(ux, uz), span = half * 2 + 0.8;
  B.obox(x, (y0 + y1) / 2, z, span, y1 - y0, 0.22, rot, L_STEEL); // web (local x = across the street)
  B.obox(x, y0 + 0.07, z, span, 0.14, 0.55, rot, L_STEEL_DARK, { cast: false }); // bottom flange
}

/** The polyline with extra points so no segment is longer than `step` (keeps every original corner). */
function resample(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/**
 * A polyline with the stretches over the given spans ({x0, z0, ux, uz, t0, t1, half}: t0…t1 along the span's axis,
 * within `half` of it) cut out: the runs either side, each ending exactly at the span's edge.
 */
function offLeaves(pts, spans) {
  if (!spans.length || pts.length < 2) return [pts];
  const along = (sp, p) => (p[0] - sp.x0) * sp.ux + (p[1] - sp.z0) * sp.uz;
  const across = (sp, p) => Math.abs((p[0] - sp.x0) * -sp.uz + (p[1] - sp.z0) * sp.ux);
  const inside = (p) => spans.some((sp) => { const t = along(sp, p); return t > sp.t0 + 1e-6 && t < sp.t1 - 1e-6 && across(sp, p) < sp.half; });
  // break each leg where it crosses a span's ends
  const fine = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], cuts = [];
    for (const sp of spans) {
      const ta = along(sp, a), tb = along(sp, b);
      for (const t of [sp.t0, sp.t1]) {
        if ((ta - t) * (tb - t) >= 0) continue;
        const k = (t - ta) / (tb - ta), p = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        if (across(sp, p) < sp.half) cuts.push([k, p]);
      }
    }
    cuts.sort((p, q) => p[0] - q[0]).forEach(([, p]) => fine.push(p));
    fine.push(b);
  }
  const runs = [];
  let run = [];
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1], b = fine[i];
    if (inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) { // over a leaf: leave it out
      if (run.length > 1) runs.push(run);
      run = [];
      continue;
    }
    if (!run.length) run.push(a);
    run.push(b);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

function buildElevated(ctx) {
  const { map, B, world, overheads } = ctx;
  const E = map.elevated;
  const Y_COL = L_DECK.beamBottom, Y_BEAM = L_DECK.beamTop, Y_GIRDER = 7.4, Y_TIE = 7.62, Y_RAIL = E.railTop;
  const tmp = {};
  const lift = E.liftAt, fr = map.freight;
  // where a leg crosses the freight line it spans the whole embankment (no columns among the tracks)
  const overRail = (x, z) => { const inward = Math.min(x - fr.b.minX, z - fr.b.minZ, fr.b.maxZ - z); return inward > -4 && inward < fr.W + 4; };
  // the Wells St and Lake St bascules lift the 'L' with them: their leaves carry its track (bridge-lift.js),
  // so the fixed structure stops at each trunnion
  const { wells, lake } = lBridges(map);
  const liftL = liftableBridges(map).filter((b) => wells.includes(b) || lake.includes(b));
  const leafSpans = liftL.map((b) => {
    const [x0, z0] = b.pts[0], [x1, z1] = b.pts[b.pts.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    return { x0, z0, ux: (x1 - x0) / L, uz: (z1 - z0) / L, t0: L * 0.12, t1: L * 0.88, half: b.w / 2 + 12 };
  });
  // --- track structure: twin girders, ties and rails for both tracks of every piece ----------------
  for (const piece of E.pieces) for (const pts0 of offLeaves(piece.kind === 'junction' ? piece.pts.slice(1, -1) : piece.pts, leafSpans)) { // junctions: just the curve
    if (pts0.length < 2) continue;
    // legs that climb over the freight line: resample finely so the girders bend smoothly up the ramp
    const climbs = pts0.some((p) => lift(p[0], p[1]) > 0.01);
    const pts = climbs ? resample(pts0, 4) : pts0;
    const mark = climbs ? B.mark() : null;
    for (const off of [-E.trackOffset, E.trackOffset]) {
      const line = offsetPolyline(pts, off).flat();
      // plate girders under each rail
      B.sweep(line, false, -1.25, -0.88, Y_BEAM, Y_GIRDER, L_STEEL);
      B.sweep(line, false, 0.88, 1.25, Y_BEAM, Y_GIRDER, L_STEEL);
      B.sweep(line, false, -0.84, -0.68, Y_TIE, Y_RAIL, PALETTE.rail, { cast: false });
      B.sweep(line, false, 0.68, 0.84, Y_TIE, Y_RAIL, PALETTE.rail, { cast: false });
      const path = new Polyline(line);
      for (let d = 0.6; d < path.length; d += 1.3) {
        path.sample(d, tmp);
        B.obox(tmp.x, (Y_GIRDER + Y_TIE) / 2, tmp.z, 2.6, Y_TIE - Y_GIRDER, 0.45, Math.atan2(tmp.dx, tmp.dz), PALETTE.tie);
      }
    }
    if (mark) B.warpSince(mark, lift);
    // camera x-ray volumes, in ~40 m chunks so the boxes hug the structure
    for (let i = 0; i < pts.length - 1; ) {
      let j = i + 1, len = 0;
      while (j < pts.length - 1 && len < 40) { len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]); j++; }
      const xs = pts.slice(i, j + 1).map((p) => p[0]), zs = pts.slice(i, j + 1).map((p) => p[1]);
      const ls = pts.slice(i, j + 1).map((p) => lift(p[0], p[1]));
      overheads.push({ minX: Math.min(...xs) - 4, maxX: Math.max(...xs) + 4, minY: Y_BEAM - 0.1 + Math.min(...ls), maxY: 7.9 + Math.max(...ls), minZ: Math.min(...zs) - 4, maxZ: Math.max(...zs) + 4, underL: Y_COL + Math.min(...ls) }); // (underL: the cross beams' underside above the street, for the low chase)
      i = j;
    }
  }

  // --- columns at the curbs + cross beams (never in a cross street, the river or a building) --------
  const edgeBoxes = map.edges.filter((e) => !e.minor).map((e) => {
    const xs = e.pts.map((p) => p[0]), zs = e.pts.map((p) => p[1]);
    return { e, x0: Math.min(...xs) - e.w, x1: Math.max(...xs) + e.w, z0: Math.min(...zs) - e.w, z1: Math.max(...zs) + e.w };
  });
  const nearEdges = (x, z) => edgeBoxes.filter((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1).map((b) => b.e);
  const edgeDir = (e) => { const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1]; const L = Math.hypot(bx - ax, bz - az) || 1; return [(bx - ax) / L, (bz - az) / L]; };
  const wet = (x, z) => map.water.some((w) => inPoly(x, z, w)) || (map.riverwalk?.polys ?? []).some((w) => inPoly(x, z, w));
  const onBridge = (x, z) => map.bridges.some((b) => distToPolyline(x, z, b.pts) < b.w / 2 + 6);
  for (const piece of E.pieces) {
    if (piece.kind === 'junction') continue; // Tower 18 sits over the intersection
    const centre = new Polyline(piece.pts.flat());
    for (let d = 12; d < centre.length - 4; d += 15) {
      centre.sample(d, tmp);
      const ux = tmp.dx, uz = tmp.dz, rx = -uz, rz = ux;
      if (wet(tmp.x, tmp.z) || onBridge(tmp.x, tmp.z) || overRail(tmp.x, tmp.z) || !E.inFrame([tmp.x, tmp.z])) continue;
      const up = lift(tmp.x, tmp.z);
      const roads = nearEdges(tmp.x, tmp.z);
      const crossing = (x, z) => roads.some((e) => { const [ex, ez] = edgeDir(e); return Math.abs(ex * ux + ez * uz) < 0.5 && distToPolyline(x, z, e.pts) < e.w / 2 + 1.5; });
      if (crossing(tmp.x, tmp.z)) continue;
      // the street the L runs along → its curb line
      let street = null, sd = Infinity;
      for (const e of roads) { const [ex, ez] = edgeDir(e); if (Math.abs(ex * ux + ez * uz) < 0.8) continue; const dd = distToPolyline(tmp.x, tmp.z, e.pts); if (dd < sd) { sd = dd; street = e; } }
      const LAT = Math.max(6, Math.min(10, (street ? street.w / 2 : 6.7) + 0.9));
      let placed = 0;
      for (const l of [-LAT, LAT]) {
        const x = tmp.x + rx * l, z = tmp.z + rz * l;
        if (wet(x, z) || crossing(x, z) || world.hits(x, z, 0.6)) continue;
        if (roads.some((e) => distToPolyline(x, z, e.pts) < e.w / 2 - 1)) continue; // stay at the curb
        lColumn(B, x, z, ux, uz, -Math.sign(l) * rx, -Math.sign(l) * rz, Y_COL + up);
        world.addCircle(x, z, 0.55);
        placed++;
      }
      if (placed) lCrossGirder(B, tmp.x, tmp.z, ux, uz, LAT, Y_COL + up, Y_BEAM + up);
    }
  }

  // --- stations: side platforms, canopies, CTA name signs with line-colour dots, street pylons -------
  for (const st of E.stations) {
    const ux = st.dx, uz = st.dz, rx = -uz, rz = ux, rot = Math.atan2(ux, uz);
    const at = (a, l) => [st.x + ux * a + rx * l, st.z + uz * a + rz * l];
    const lib = st.name === LIB_STATION; // (the Library's: its own canopies, trusses and station house, library-station.js)
    const HALF = 30, ROOF = lib ? HALF - 0.3 : 18; // 60 m platforms; the canopy covers only the middle, both ends open to the sky
    if (lib) buildLibraryStation(ctx, st, at, HALF);
    for (const s of [-1, 1]) {
      const [px, pz] = at(0, s * 5.2);
      B.obox(px, 7.52, pz, 3.0, 1.05, HALF * 2, rot, PALETTE.platform, { bottom: true }); // (seen from under the tracks)
      // (what stands on the slab sits exactly on it, flush with its faces: a hair's gap or step between two blocks
      // breaks the ink into flickering dots)
      const [ex, ez] = at(0, s * 3.76);
      B.obox(ex, 8.065, ez, 0.12, 0.04, HALF * 2, rot, CTA.yellow, { cast: false }); // tactile edge strip
      for (let a = -ROOF + 1.5; a <= ROOF - 1.5 && !lib; a += 6.5) {
        const [cx, cz] = at(a, s * 6.2);
        B.box(cx - 0.13, 8.045, cz - 0.13, cx + 0.13, 11.2, cz + 0.13, PALETTE.canopy);
      }
      const [qx, qz] = at(0, s * 5.3);
      if (!lib) B.obox(qx, 11.37, qz, 3.8, 0.34, ROOF * 2, rot, PALETTE.canopy, { bottom: true });
      const [rlx, rlz] = at(0, s * 6.64);
      B.obox(rlx, 8.57, rlz, 0.12, 1.05, HALF * 2, rot, PALETTE.railing);
      // fascia on the street side of the canopy: multi-line colour band + CTA name signs
      const n = st.lines.length;
      for (let k = 0; k < n; k++) {
        const segL = (ROOF * 2) / n;
        const [fx, fz] = at(-ROOF + segL * (k + 0.5), s * 7.23);
        B.obox(fx, 11.66, fz, 0.06, 0.18, segL, rot, CTA[st.lines[k]], { cast: false, glow: true });
      }
      for (const a of [-14, 14]) {
        const [sx, sz] = at(a, s * 7.26);
        B.obox(sx, 10.75, sz, 0.08, 0.72, 7.2, rot, PALETTE.ctaDark, { cast: false });
        // white "station name" lettering block + a row of route-colour dots under it
        const [tx, tz] = at(a - 0.6, s * 7.31);
        B.obox(tx, 10.92, tz, 0.03, 0.2, 4.6, rot, PALETTE.signText, { cast: false, glow: true });
        st.lines.forEach((line, k) => {
          const [dx, dz] = at(a - 2.6 + k * 0.62, s * 7.31);
          B.obox(dx, 10.6, dz, 0.03, 0.22, 0.42, rot, CTA[line], { cast: false, glow: true });
        });
        const [lx, lz] = at(a + 2.75, s * 7.31); // CTA logo tile
        B.obox(lx, 10.75, lz, 0.03, 0.5, 0.9, rot, PALETTE.ctaBlue, { cast: false, glow: true });
        const [wx, wz] = at(a + 2.75, s * 7.33);
        B.obox(wx, 10.75, wz, 0.03, 0.14, 0.6, rot, PALETTE.signText, { cast: false, glow: true });
      }
      overheads.push((() => {
        const pts = [at(-HALF, s * 3.4), at(HALF, s * 3.4), at(-HALF, s * 7.4), at(HALF, s * 7.4)];
        const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
        return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: 7, maxY: 11.8, minZ: Math.min(...zs), maxZ: Math.max(...zs) };
      })());
      // street-level entrance pylon (CTA blue, line dots) on the sidewalk under the platform end
      for (const a of [-HALF + 6, HALF - 6]) {
        for (const lat of [9.5, 11, 12.5]) {
          const [px2, pz2] = at(a, s * lat);
          if (!ctx.onSidewalk(px2, pz2, 0.8)) continue;
          B.box(px2 - 0.09, SLAB_H, pz2 - 0.09, px2 + 0.09, SLAB_H + 4.6, pz2 + 0.09, PALETTE.ctaPost);
          B.obox(px2, SLAB_H + 3.7, pz2, 0.16, 1.6, 0.8, rot + Math.PI / 2, PALETTE.ctaBlue);
          for (const side of [-1, 1]) {
            const ox = px2 + rx * side * 0.09, oz = pz2 + rz * side * 0.09;
            B.obox(ox, SLAB_H + 4.15, oz, 0.03, 0.42, 0.56, rot + Math.PI / 2, PALETTE.signText, { cast: false, glow: true });
            st.lines.slice(0, 5).forEach((line, k) => B.obox(ox, SLAB_H + 3.6 - k * 0.2, oz, 0.03, 0.14, 0.5, rot + Math.PI / 2, CTA[line], { cast: false, glow: true }));
          }
          world.addCircle(px2, pz2, 0.25);
          break;
        }
      }
    }
  }
}

// --- underpass dips: a street sinking under a viaduct runs in a clad trench, with railings on the
// sidewalks above. The floor is a sloped strip in the surface map, so the car simply drives down it.
function buildCuts({ map, B, world, surface, decks }) {
  const WALL = '#c3bcae', BAND = '#a9a293', CAP = '#ddd7ca', RAIL = '#55606e';
  const P = {}, Q = {}, lidQ = [], lidN = {};
  const Lp = (p, l, y) => [p.x - p.dz * l, y, p.z + p.dx * l];
  for (const e of map.edges) {
    if (!e.prof || Math.min(...e.prof) > -5) continue;
    const pl = new Polyline(flat(e.pts)), L = pl.length, hw = e.w / 2;
    // roofed over at street level here (buildCovers): the surface map's street level is the cover, not this floor
    const covers = decks.covers.filter((c) => c.street === e.name);
    const covered = covers.length ? (x, z) => covers.some((c) => x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) : null;
    for (let s = 0; s < L - 1e-3; s += 2) {
      const s1 = Math.min(L, s + 2);
      const ya = Math.min(0, decks.edgeY(e, s)), yb = Math.min(0, decks.edgeY(e, s1));
      if (ya > -0.03 && yb > -0.03) continue;
      pl.sample(s, P);
      pl.sample(s1, Q);
      B.face(Lp(P, -hw, ya), Lp(P, hw, ya), Lp(Q, hw, yb), Lp(Q, -hw, yb), UP, PALETTE.asphalt, { cast: false, surface: 'asphalt', sunk: true });
      surface.addSlope(P.x, P.z, Q.x, Q.z, hw, ya, yb, null, covered);
      for (const sd of [-1, 1]) {
        const nx = P.dz * sd, nz = -P.dx * sd; // faces into the trench
        B.face(Lp(P, sd * hw, ya), Lp(Q, sd * hw, yb), Lp(Q, sd * hw, 0.02), Lp(P, sd * hw, 0.02), [nx, 0, nz], WALL, { sunk: true });
        const band = (y0a, y0b, y1a, y1b) => B.face(Lp(P, sd * (hw - 0.02), y0a), Lp(Q, sd * (hw - 0.02), y0b), Lp(Q, sd * (hw - 0.02), y1b), Lp(P, sd * (hw - 0.02), y1a), [nx, 0, nz], BAND, { sunk: true });
        band(ya, yb, Math.min(0, ya + 0.6), Math.min(0, yb + 0.6)); // darker kerb course along the floor
        if (Math.min(ya, yb) >= -0.35) continue; // (shallow: no drop to guard)
        // the trench's edge, in 1/8 pieces: open to the sky, or under a flat lid (Wabash over Hubbard / Illinois) as far
        // as the lid's own railing (roads.js _lidRails, w/2 + 0.4 out), or under a tunnel cover (Grand under Michigan)
        const K = 8, edge = (t, l) => {
          const ax = P.x - P.dz * sd * l, az = P.z + P.dx * sd * l, bx = Q.x - Q.dz * sd * l, bz = Q.z + Q.dx * sd * l;
          return [ax + (bx - ax) * t, az + (bz - az) * t];
        };
        const lidAt = (t) => {
          const [x, z] = edge(t, hw + 0.2);
          if (covered?.(...edge(t, hw - 0.5))) return true;
          return decks.query(x, z, lidQ).some((c) => c.y < 1 && decks.nearest(c.deck, x, z, lidN).d < c.deck.w / 2 + 0.4);
        };
        const len0 = Math.hypot(Q.x - P.x, Q.z - P.z), rot = Math.atan2(P.dx, P.dz);
        for (let k0 = 0, k = 1, lid0 = lidAt(0.5 / K); k <= K; k++) {
          const lid = k < K ? lidAt((k + 0.5) / K) : null;
          if (lid === lid0) continue;
          const t0 = k0 / K, t1 = k / K, [ax, az] = edge(t0, hw + 0.15), [bx, bz] = edge(t1, hw + 0.15);
          if (lid0) {
            // the tunnel's side wall under the lid: felt only down on the trench floor (decks.levelWorld), so turning
            // under the avenue hits the wall instead of climbing up onto the avenue
            decks.levelWorld.addPolygon(segmentRect(ax, az, bx, bz, 0.18), { y: ya + (yb - ya) * ((t0 + t1) / 2) });
          } else {
            // capping stone + a steel railing on the sidewalk edge above the drop
            const [mx, mz] = edge((t0 + t1) / 2, hw + 0.2), len = (t1 - t0) * len0 + 0.04;
            B.obox(mx, SLAB_H + 0.12, mz, 0.4, 0.24, len, rot, CAP);
            B.obox(mx, SLAB_H + 1.1, mz, 0.09, 0.09, len, rot, RAIL);
            B.obox(mx, SLAB_H + 0.65, mz, 0.05, 0.05, len, rot, RAIL);
            if (k - k0 >= 4) B.box(mx - 0.05, SLAB_H + 0.24, mz - 0.05, mx + 0.05, SLAB_H + 1.1, mz + 0.05, RAIL);
            // one wall line stops you both up on the sidewalk and down in the trench (ignored up on a deck)
            world.addPolygon(segmentRect(ax, az, bx, bz, 0.18), { cut: true });
          }
          k0 = k;
          lid0 = lid;
        }
      }
    }
  }
}

// --- tunnel covers (roads.js TUNNEL_COVERS): a sunk street roofed over at street level from building line to building
// line. On top the avenue carries straight on — its flat lid decks, plain asphalt in the median gap between them, its
// sidewalks continued across — and nothing of the trench shows; underneath it is a tunnel with a ceiling, and where the
// open trench resumes, a headwall with the trench's railing on it (felt only up at street level: decks.levelWorld).
function buildCovers({ map, B, surface, decks, keepClear, overheads }) {
  const CEIL = -0.9, ROAD_Y = 0.08, CAP = '#ddd7ca', RAIL = '#55606e', HEAD = '#c3bcae', SOFFIT = '#b9b3a6', EXT = 0.3;
  const lids = decks.list.filter((d) => d.lid);
  // on a lid deck as roads.js draws it: over one of its segments, within its half-width, where it is raised at all
  const onLid = (x, z) => {
    for (const d of lids) {
      const b = d.box;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      for (let i = 1; i < d.pts.length; i++) {
        const [ax, az] = d.pts[i - 1], [bx, bz] = d.pts[i], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
        const a = (x - ax) * ux + (z - az) * uz;
        if (a < -0.05 || a > L + 0.05 || Math.abs((z - az) * ux - (x - ax) * uz) > d.w / 2) continue;
        if (decks.heightAt(d, d.cum[i - 1] + Math.max(0, Math.min(L, a))) > 0.03) return true;
      }
    }
    return false;
  };
  const height = (zone) => (zone === 'walk' ? SLAB_H : ROAD_Y); // (a lid deck rides at ROAD_Y too)
  for (const c of decks.covers) {
    const inBox = (x, z) => x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1;
    for (const e of map.edges) {
      if (e.name !== c.street || !e.prof || Math.min(...e.prof) > -100) continue;
      const pl = new Polyline(flat(e.pts)), L = pl.length, hw = e.w / 2, P = {}, A = {};
      const at = (s, l) => { pl.sample(s, A); return [A.x - A.dz * l, A.z + A.dx * l]; };
      let sa = null, sb = null; // the stretch of this edge inside the box
      for (let s = 0; s <= L + 1e-6; s += 0.05) { const [x, z] = at(Math.min(s, L), 0); if (inBox(x, z)) { sa ??= Math.min(s, L); sb = Math.min(s, L); } }
      if (sa == null || sb - sa < 0.1) continue;
      // what is overhead at (s, l): the avenue's lid deck, road between two of its carriageways (the median gap), or
      // its sidewalk carried across (lid on one side only)
      const zone = (s, l) => {
        const [x, z] = at(s, l);
        if (onLid(x, z)) return 'lid';
        pl.sample(s, P);
        let fore = false, aft = false;
        for (let k = 1; k <= 7 && !(fore && aft); k++) {
          fore ||= onLid(x + P.dx * k, z + P.dz * k);
          aft ||= onLid(x - P.dx * k, z - P.dz * k);
        }
        return fore && aft ? 'road' : 'walk';
      };
      // rows across the street, each split into runs of one zone along it (ends found to the centimetre)
      const n = Math.max(2, Math.ceil((2 * hw) / 0.5)), rows = [];
      for (let r = 0; r < n; r++) {
        const lm = -hw + (2 * hw * (r + 0.5)) / n, runs = [];
        let z0 = zone(sa, lm), start = sa, prev = sa;
        for (let t = Math.min(sb, sa + 0.25); ; t = Math.min(sb, t + 0.25)) {
          const zt = zone(t, lm);
          if (zt !== z0) {
            let lo = prev, hi = t;
            for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (zone(m, lm) === z0) lo = m; else hi = m; }
            runs.push([start, (lo + hi) / 2, z0]);
            start = (lo + hi) / 2;
            z0 = zt;
          }
          prev = t;
          if (t >= sb) break;
        }
        runs.push([start, sb, z0]);
        rows.push({ l0: -hw + (2 * hw * r) / n - (r === 0 ? EXT : 0), l1: -hw + (2 * hw * (r + 1)) / n + (r === n - 1 ? EXT : 0), runs });
      }
      rows.forEach(({ l0, l1, runs }, r) => {
        runs.forEach(([r0, r1, zn], i) => {
          if (zn === 'lid' || r1 - r0 < 0.01) return;
          const y = height(zn), q = [at(r0, l0), at(r0, l1), at(r1, l1), at(r1, l0)];
          B.face(...q.map(([x, z]) => [x, y, z]), UP, zn === 'walk' ? PALETTE.sidewalk : PALETTE.asphalt, zn === 'walk' ? { surface: 'paving' } : { surface: 'asphalt' });
          surface.addPolygon({ outer: q, holes: [] }, y);
          // its outer edge, just past the street's kerb line (inside the sidewalk block there; a small step onto the road)
          if (r === 0 || r === rows.length - 1) {
            const l = r === 0 ? l0 : l1, sg = r === 0 ? -1 : 1, [ax, az] = at(r0, l), [bx, bz] = at(r1, l);
            pl.sample((r0 + r1) / 2, P);
            B.face([ax, 0, az], [bx, 0, bz], [bx, y, bz], [ax, y, az], [-P.dz * sg, 0, P.dx * sg], zn === 'walk' ? PALETTE.sidewalk : PALETTE.asphalt);
          }
          // the kerb down to the road along the row (no face at the cover's ends: those are the headwalls)
          for (const [s, other, sign] of [[r0, runs[i - 1]?.[2], -1], [r1, runs[i + 1]?.[2], 1]]) {
            if (!other || height(other) >= y) continue;
            pl.sample(s, P);
            const [ax, az] = at(s, l0), [bx, bz] = at(s, l1);
            B.face([ax, 0, az], [bx, 0, bz], [bx, y, bz], [ax, y, az], [P.dx * sign, 0, P.dz * sign], zn === 'walk' ? PALETTE.sidewalk : PALETTE.asphalt);
          }
        });
      });
      // … and between rows, where the kerb jogs (the avenue widening at a node): a face along the row line, toward the lower side
      for (let r = 0; r + 1 < rows.length; r++) {
        const a = rows[r], b = rows[r + 1], cuts = [...new Set([...a.runs, ...b.runs].flatMap(([r0, r1]) => [r0, r1]))].sort((p, q) => p - q);
        const zoneOf = (row, s) => row.runs.find(([r0, r1]) => s >= r0 && s <= r1)?.[2];
        for (let k = 1; k < cuts.length; k++) {
          const s0 = cuts[k - 1], s1 = cuts[k], sm = (s0 + s1) / 2;
          if (s1 - s0 < 0.01) continue;
          const ya = height(zoneOf(a, sm)), yb = height(zoneOf(b, sm));
          if (ya === yb) continue;
          const l = a.l1, lo = Math.min(ya, yb), hi = Math.max(ya, yb);
          pl.sample(sm, P);
          const toward = ya < yb ? -1 : 1; // the lower row's side (−: row a's, +: row b's)
          const [ax, az] = at(s0, l), [bx, bz] = at(s1, l);
          B.face([ax, lo, az], [bx, lo, bz], [bx, hi, bz], [ax, hi, az], [-P.dz * toward, 0, P.dx * toward], hi === SLAB_H ? PALETTE.sidewalk : PALETTE.asphalt);
        }
      }
      // the tunnel's ceiling
      for (let s = sa; s < sb - 1e-3; s += 2) {
        const s1 = Math.min(sb, s + 2), q = [at(s, -hw), at(s, hw), at(s1, hw), at(s1, -hw)];
        B.face(...q.map(([x, z]) => [x, CEIL, z]), [0, -1, 0], SOFFIT, { sunk: true });
      }
      // its ends on the box: a headwall over the tunnel mouth; where the open trench resumes, the trench's capping stone
      // and railing run across on top, joining the railings along its sides
      for (const [s, sign] of [[sa, -1], [sb, 1]]) {
        const [cx] = at(s, 0), end = Math.abs(cx - c.x0) < 0.3 ? c.ends?.x0 : Math.abs(cx - c.x1) < 0.3 ? c.ends?.x1 : null;
        if (!end) continue;
        pl.sample(s, P);
        const out = [P.dx * sign, 0, P.dz * sign], top = end === 'open' ? SLAB_H : 0;
        const [ax, az] = at(s, -hw - EXT), [bx, bz] = at(s, hw + EXT);
        B.face([ax, CEIL, az], [bx, CEIL, bz], [bx, top, bz], [ax, top, az], out, HEAD, { sunk: true });
        if (end !== 'open') continue;
        const sr = s - sign * 0.2, span = 2 * hw + 0.8, rot = Math.atan2(-P.dz, P.dx);
        const [mx, mz] = at(sr, 0);
        B.obox(mx, SLAB_H + 0.12, mz, 0.4, 0.24, span, rot, CAP);
        B.obox(mx, SLAB_H + 1.1, mz, 0.09, 0.09, span, rot, RAIL);
        B.obox(mx, SLAB_H + 0.65, mz, 0.05, 0.05, span, rot, RAIL);
        for (let l = -hw; l <= hw + 1e-6; l += (2 * hw) / Math.max(1, Math.round(hw))) {
          const [px, pz] = at(sr, l);
          B.box(px - 0.05, SLAB_H + 0.24, pz - 0.05, px + 0.05, SLAB_H + 1.1, pz + 0.05, RAIL);
        }
        const [rx0, rz0] = at(sr, -hw - 0.4), [rx1, rz1] = at(sr, hw + 0.4);
        decks.levelWorld.addPolygon(segmentRect(rx0, rz0, rx1, rz1, 0.2), { y: 0 }); // up at street level only
      }
      // nothing (lamp, tree, hydrant …) stands on the cover over the tunnel; the camera shows the car's outline inside
      const ring = [at(sa, -hw - 0.5), at(sa, hw + 0.5), at(sb, hw + 0.5), at(sb, -hw - 0.5)];
      keepClear.push({ poly: ring });
      const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
      overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: CEIL, maxY: SLAB_H + 0.3, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    }
  }
}

// --- Lower Wacker: ramps dipping below the street into dark tunnel mouths ---------------------------
function buildRamps({ map, B, world, surface }) {
  const stoneC = '#cfc6b4', wallC = '#b4aec4', dark = '#050508';
  const ease = (t) => t * t * (3 - 2 * t);
  for (const r of map.ramps ?? []) {
    const pts = r.pts.filter((p, i) => i === 0 || Math.hypot(p[0] - r.pts[i - 1][0], p[1] - r.pts[i - 1][1]) > 0.05); // no zero-length legs (they'd turn the tunnel mouth)
    if (pts.length < 2) continue;
    const pl = new Polyline(pts.flat());
    const L = pl.length, hw = r.w / 2 + 0.8, D = r.depth;
    const yAt = (s) => -D * (0.15 * ease(Math.min(1, s / (L * 0.3))) + 0.85 * Math.max(0, (s - L * 0.15) / (L * 0.85)));
    const a = {}, b = {};
    for (let s = 0; s < L - 0.01; s += 2) {
      const s1 = Math.min(L, s + 2);
      pl.sample(s, a);
      pl.sample(s1, b);
      const ya = yAt(s), yb = yAt(s1);
      B.face(
        [a.x + a.dz * hw, ya, a.z - a.dx * hw], [a.x - a.dz * hw, ya, a.z + a.dx * hw],
        [b.x - b.dz * hw, yb, b.z + b.dx * hw], [b.x + b.dz * hw, yb, b.z - b.dx * hw],
        UP, PALETTE.asphalt, { cast: false, surface: 'asphalt', sunk: true }
      );
      surface.addSlope(a.x, a.z, b.x, b.z, hw, ya, yb, r.poly.outer); // drivable — down as far as the barricade
    }
    // the street's own lane paint carries on down the ramp (buildMarkings' style): a one-way's white lane dashes, or a
    // two-way's double yellow centre line plus white dashes between its lanes
    const paint = (s0, s1, l0, l1, color) => {
      for (let s = s0; s < s1 - 0.01; s += 1) {
        const e1 = Math.min(s1, s + 1);
        pl.sample(s, a);
        pl.sample(e1, b);
        const ya = yAt(s) + 0.02, yb = yAt(e1) + 0.02;
        B.face([a.x - a.dz * l0, ya, a.z + a.dx * l0], [a.x - a.dz * l1, ya, a.z + a.dx * l1], [b.x - b.dz * l1, yb, b.z + b.dx * l1], [b.x - b.dz * l0, yb, b.z + b.dx * l0], UP, color, { cast: false, offset: -2, sunk: true });
      }
    };
    const dashes = (l) => { for (let s = 1; s + 3 <= L - 0.5; s += 7.5) paint(s, s + 3, l - 0.08, l + 0.08, PALETTE.laneWhite); };
    const rw = r.w / 2, lanes = Math.max(1, r.lanes ?? Math.round(r.w / 3.6));
    if (r.one ?? 0) {
      for (let k = 1; k < lanes; k++) dashes(-rw + (k * r.w) / lanes);
    } else {
      for (const off of [-0.24, 0.24]) paint(0, L - 0.5, off - 0.09, off + 0.09, PALETTE.laneYellow);
      const per = Math.max(1, Math.floor(lanes / 2));
      for (let k = 1; k < per; k++) for (const sg of [-1, 1]) dashes((sg * k * rw) / per);
    }
    // concrete retaining walls lining the pit + a stone parapet at street level (not across the entry)
    const ring = r.poly.outer;
    const [sx, sz] = r.pts[0];
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.3) continue;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, rot = Math.atan2(x1 - x0, z1 - z0);
      B.obox(mx, -D / 2 - 0.4, mz, 0.3, D + 0.8, len, rot, wallC, { cast: false, sunk: true });
      if (Math.hypot(mx - sx, mz - sz) > r.w * 0.6) {
        B.obox(mx, 0.45, mz, 0.4, 0.9, len + 0.2, rot, stoneC);
        // the side walls keep you out of the pit from the street and on the ramp once you're in it
        // (kept just inside the pit edge so they never reach into the neighbouring lanes)
        let nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
        if (!inRing(mx + nx * 0.4, mz + nz * 0.4, ring)) { nx = -nx; nz = -nz; }
        world.addPolygon(segmentRect(x0 + nx * 0.22, z0 + nz * 0.22, x1 + nx * 0.22, z1 + nz * 0.22, 0.2), { cut: true });
      }
    }
    // the CPD sawhorses stand halfway down the ramp (buildBarricades moves the portal line here)
    {
      const m = {};
      pl.sample(L * 0.5, m);
      // span exactly the pit's width there (never out into the neighbouring lanes)
      let lo = Infinity, hi = -Infinity;
      for (let t = -r.w; t <= r.w; t += 0.1) if (inRing(m.x - m.dz * t, m.z + m.dx * t, ring)) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
      if (hi > lo) {
        const c = (lo + hi) / 2;
        r.mid = { x: m.x - m.dz * c, z: m.z + m.dx * c, ax: -m.dz, az: m.dx, y: yAt(L * 0.5), len: Math.max(2, hi - lo - 0.5) };
      }
    }
    // tunnel mouth: stone portal frame around a dark opening, with a green LOWER WACKER sign
    pl.sample(L, b);
    const ux = b.dx, uz = b.dz, rx = -uz, rz = ux, rot = Math.atan2(ux, uz), yF = yAt(L);
    const at = (along, lat) => [b.x + ux * along + rx * lat, b.z + uz * along + rz * lat];
    const H = -yF;
    // the pit's real span across the mouth (it narrows where another street passes over the tunnel's edge): the
    // portal frame fits that span, so no stone reaches out under the neighbouring road, and the frame's top sits just
    // under street level, so nothing ever shows through a road surface laid over it
    let lo = Infinity, hi = -Infinity;
    for (let t = -r.w; t <= r.w; t += 0.1) { const [px, pz] = at(-0.4, t); if (inRing(px, pz, ring)) { lo = Math.min(lo, t); hi = Math.max(hi, t); } }
    if (!(hi > lo)) { lo = -r.w / 2; hi = r.w / 2; }
    const cw = (lo + hi) / 2, span = hi - lo, TOP = -0.04;
    const LH = Math.min(1.2, Math.max(0.56, H * 0.32)); // the lintel's height: shallow on a shallow ramp, so the opening under it stays tall
    // the opening: an unlit black wall from side to side and floor to lintel, just in front of the pit's own end wall
    // (which stands up to 0.15 m short of the ramp's end and would hide it)
    let [ox, oz] = at(-0.1, cw);
    B.obox(ox, yF + (H - LH) / 2, oz, span, H - LH + 0.2, 0.3, rot, dark, { cast: false, glow: true, sunk: true });
    for (const t of [lo - 0.35, hi + 0.35]) {
      const [jx, jz] = at(0.1, t);
      B.obox(jx, yF + (H + TOP) / 2, jz, 0.7, H + TOP, 1.0, rot, stoneC, { sunk: true });
    }
    [ox, oz] = at(0.1, cw);
    B.obox(ox, TOP - LH / 2, oz, span + 0.6, LH, 1.2, rot, stoneC); // the lintel over the opening
    [ox, oz] = at(-0.52, cw);
    const signW = Math.min(span - 1, 5.5);
    if (signW > 1.5) {
      B.obox(ox, -0.29, oz, signW, 0.5, 0.05, rot, PALETTE.streetSign, { cast: false });
      for (let k = -2; k <= 2; k++) {
        if (Math.abs(k * 0.85) + 0.3 > signW / 2) continue;
        const [tx, tz] = at(-0.56, cw + k * 0.85);
        B.obox(tx, -0.27, tz, 0.6, 0.16, 0.03, rot, PALETTE.signText, { cast: false });
      }
    }
  }
}

// --- CPD "Blues Brothers" sawhorse barricades ------------------------------------------------
function buildBarricades({ map, B, world }) {
  const beacons = { A: [], B: [] }; // (no flashing lights — kept empty)
  for (const src of map.barricades) {
    const mid = src.ramp != null ? map.ramps?.[src.ramp]?.mid : null;
    const bar = mid ? { ...src, ...mid } : src;
    const y0 = bar.y ?? 0, sunk = y0 < -1;
    const n = Math.max(1, Math.round(bar.len / 2.7));
    const spacing = bar.len / n;
    const rot = Math.atan2(bar.ax, bar.az); // local +z runs along the barricade line
    const cs = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i < n; i++) {
      const d = -bar.len / 2 + spacing * (i + 0.5);
      const cx = bar.x + bar.ax * d, cz = bar.z + bar.az * d;
      const W = (lx, ly, lz) => [cx + lx * cs + lz * sn, ly, cz - lx * sn + lz * cs];
      const len = Math.min(2.45, spacing - 0.3); // ~0.3 m gaps between sawhorses — far narrower than a car
      // blue top rail with white "POLICE LINE – DO NOT CROSS" bands, plus a lower rail
      B.obox(cx, y0 + 1.02, cz, 0.12, 0.34, len, rot, PALETTE.cpdBlue, { sunk });
      for (let s = -len / 2 + 0.25; s < len / 2 - 0.2; s += 0.5) {
        const [sx, , sz] = W(0, 0, s + 0.12);
        B.obox(sx, y0 + 1.02, sz, 0.14, 0.26, 0.22, rot, PALETTE.policeWhite, { cast: false, sunk });
      }
      B.obox(cx, y0 + 0.55, cz, 0.1, 0.16, len * 0.9, rot, PALETTE.cpdBlue, { sunk });
      // A-frame legs at both ends
      for (const end of [-1, 1]) {
        const z = end * (len / 2 - 0.15);
        for (const side of [-1, 1]) B.beam(...W(0, y0 + 1.0, z), ...W(side * 0.42, y0, z), 0.09, PALETTE.sawhorseWood, { sunk });
      }
    }
    const hx = bar.ax * (bar.len / 2), hz = bar.az * (bar.len / 2);
    world.addPolygon(segmentRect(bar.x - hx, bar.z - hz, bar.x + hx, bar.z + hz, 0.45), mid ? { cut: true } : undefined);
  }
  const group = new THREE.Group();
  group.name = 'barricade-beacons';
  for (const key of ['A', 'B']) {
    if (!beacons[key].length) continue;
    const mesh = new THREE.Mesh(drapeGeometry(mergeGeometries(beacons[key], false)), beaconMaterials[key]);
    beacons[key].forEach((g) => g.dispose());
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

// --- traffic signals ---------------------------------------------------------------------------
function buildSignals(ctx) {
  const { map } = ctx;
  // every corner's pole and its parts as instances (street-furniture.js; props.js PropSet: only the ones in sight are
  // drawn), each part its pole's (a knocked-down pole flies whole: poles.js)
  // The big junctions (a road ~18 m across or more, or two wide ones) get the mast arm over the road; the rest — most of
  // the city — Chicago's corner post, its heads on the post itself and the street-name blades crossed on top.
  // Every corner of the crossing has one, each turned so its heads face the traffic coming at it from across the
  // junction, and a road split in two carriageways (two nodes a short link apart) gets one on the nose of its median
  // island either side of the crossing, where there is a kerbed one. The mast arm reaches over the far-right lanes of
  // its approach: the NS road's from the NE / SW corners, the EW road's from the SE / NW (`swap`: its arm shows the EW
  // state, its pole's head the NS); the median gets a post. The crossings with the most named streets stand theirs
  // first (no two poles 6.5 m apart), and a slip lane's node just beside one stands only the corners either side of
  // its slip lane, where the crossing proper's kerb has stepped back for it.
  const poles = [], arms = [], heads = [], blades = [], posts = [];
  const CORNERS = [[1, -1, 0, false], [-1, 1, Math.PI, false], [1, 1, -Math.PI / 2, true], [-1, -1, Math.PI / 2, true]];
  const corner = (sx, sz) => CORNERS.find((c) => c[0] === sx && c[1] === sz);
  const SLIDES = [[0, 0], [1.5, 0], [0, 1.5], [3, 0], [0, 3], [4.5, 0], [0, 4.5]];
  const taken = [];
  const named = (n) => map.adjacency[n.id].filter(({ edge: e }) => !e.minor && e.name && !/_link$/.test(e.cls ?? '')).length;
  const junctions = map.nodes.filter((n) => n.signal && n.major >= 3).sort((a, b) => named(b) - named(a) || b.major - a.major || a.id - b.id);
  const isSlip = (e) => !e.minor && (!e.name || /_link$/.test(e.cls ?? ''));
  // a slip node's own legs' directions ([sx, 0] or [0, sz]), or null for a crossing proper
  const slipLegs = (n) => {
    if (!map.adjacency[n.id].some(({ edge: e }) => isSlip(e)) || !junctions.some((o) => o !== n && Math.hypot(o.x - n.x, o.z - n.z) < 10 && named(o) > named(n))) return null;
    return map.adjacency[n.id].filter(({ edge: e }) => isSlip(e)).map(({ edge: e, atStart }) => {
      const p = e.pts, [ax, az] = atStart ? p[0] : p[p.length - 1], [bx, bz] = atStart ? p[1] : p[p.length - 2];
      return Math.abs(bx - ax) > Math.abs(bz - az) ? [Math.sign(bx - ax), 0] : [0, Math.sign(bz - az)];
    });
  };
  const halves = (n) => {
    let hwNS = 0, hwEW = 0;
    for (const { edge: e } of map.adjacency[n.id]) {
      if (e.minor) continue;
      const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1];
      if (Math.abs(bz - az) > Math.abs(bx - ax)) hwNS = Math.max(hwNS, e.w / 2);
      else hwEW = Math.max(hwEW, e.w / 2);
    }
    return [hwNS || hwEW, hwEW || hwNS];
  };
  // the street's name on a node's leg along x (or z) out on the `sign` side, else either way, else a crossing's near by
  // (a slip lane's node); a blade spanning that axis shows it (as atlas cells: [the street along x, along z])
  const legName = (n, axis, sign) => {
    let any = null;
    for (const { edge: e, atStart } of map.adjacency[n.id]) {
      if (e.minor || !e.name || /_link$/.test(e.cls ?? '')) continue;
      const p = e.pts, [ax, az] = atStart ? p[0] : p[p.length - 1], [bx, bz] = atStart ? p[1] : p[p.length - 2];
      const dx = bx - ax, dz = bz - az;
      if ((Math.abs(dx) > Math.abs(dz)) !== (axis === 'x')) continue;
      if (Math.sign(axis === 'x' ? dx : dz) === sign) return e.name;
      any ??= e.name;
    }
    return any;
  };
  const namesAt = (n, sx, sz) => ['x', 'z'].map((axis) => {
    const sign = axis === 'x' ? sx : sz;
    let name = legName(n, axis, sign);
    for (const o of name ? [] : junctions.filter((o) => o !== n && Math.hypot(o.x - n.x, o.z - n.z) < 25).sort((a, b) => Math.hypot(a.x - n.x, a.z - n.z) - Math.hypot(b.x - n.x, b.z - n.z))) {
      if ((name = legName(o, axis, sign))) break;
    }
    return nameCell(name);
  });
  // the first free spot of the candidates; a pole stood there (a post, or with `arm` its mast arm over the road)
  const stand = (cands, [sx, sz, rot, swap], arm, names) => {
    let px, pz;
    for (const [x, z] of cands) {
      if (taken.some(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 < 42)) return; // (a corner another node has stood)
      if (ctx.onSidewalk(x, z, 0.6)) { px = x; pz = z; break; }
    }
    if (px === undefined) return;
    taken.push([px, pz]);
    const id = ctx.poles.add(px, pz, 'signal', arm ? 6.5 : 4.4);
    ctx.poles.collider(id, 0.35);
    const y = groundAt(px, pz) + SLAB_H;
    // a post's first blade spans its local x, its second its local z: the streets along x and z, or turned a quarter, z and x
    const [nx, nz] = names;
    if (!arm) { posts.push({ x: px, y, z: pz, rot, id, swap, cells: swap ? [nz, nx] : [nx, nz] }); return; }
    // the arm over the half of the road its approach drives on (local −x, turned by rot)
    const ax = swap ? 0 : -sx, az = swap ? -sz : 0, len = arm;
    poles.push({ x: px, y, z: pz, rot, id, swap });
    arms.push({ x: px, y, z: pz, rot, id, len });
    heads.push({ x: px + ax * len, y, z: pz + az * len, rot, id, swap });
    blades.push({ x: px + (ax * len) / 2, y, z: pz + (az * len) / 2, rot, id, cells: [swap ? nz : nx, 0] }); // (the arm spans the cross street's way)
  };
  for (const n of junctions) {
    const [hwNS, hwEW] = halves(n), legs = slipLegs(n);
    const big = Math.max(hwNS, hwEW) >= 9 || hwNS + hwEW >= 16;
    for (const c of CORNERS) {
      if (legs && !legs.some(([lx, lz]) => lx === c[0] || lz === c[1])) continue;
      // the corner itself, or (a wide kerb radius, a kiosk in the way) slid back along either kerb a step or three
      const [sx, sz, , swap] = c, cx = n.x + sx * (hwNS + 1.4), cz = n.z + sz * (hwEW + 1.4);
      stand(SLIDES.map(([kx, kz]) => [cx + sx * kx, cz + sz * kz]), c, big && Math.min(6.5, (swap ? hwEW : hwNS) + 1), namesAt(n, sx, sz));
    }
  }
  // the median noses: between two carriageway nodes, out past the crossing street's kerb on either side
  for (const n of junctions) {
    for (const { edge: e, other } of map.adjacency[n.id]) {
      const o = map.nodes[other];
      if (e.minor || e.len > 30 || other < n.id || !o.signal || o.major < 3) continue;
      const mx = (n.x + o.x) / 2, mz = (n.z + o.z) / 2, [hwNS, hwEW] = halves(n);
      const alongZ = Math.abs(o.z - n.z) > Math.abs(o.x - n.x); // the link runs N–S: the split road runs E–W
      for (const s of [1, -1]) {
        const cands = [0, 1.5, 3, 4.5, 6, 7.5].map((k) => alongZ ? [mx + s * (hwNS + 1.4 + k), mz] : [mx, mz + s * (hwEW + 1.4 + k)]);
        const c = alongZ ? corner(s, -s) : corner(s, s);
        stand(cands, c, 0, namesAt(n, c[0], c[1]));
      }
    }
  }
  const group = new THREE.Group();
  group.name = 'signals';
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
  const C = new THREE.Color();
  const set = (geo, mat, list, name, opts, scale = () => 1, cells = false) => {
    if (!list.length) return;
    const ps = new PropSet(geo, mat, list, name, cells, opts);
    list.forEach((l, i) => {
      ps.setMatrixAt(i, M.compose(P.set(l.x, l.y, l.z), Q.setFromAxisAngle(UPV, l.rot), S.set(scale(l), 1, 1)));
      if (cells) ps.setColorAt(i, C.setRGB(l.cells[0], l.cells[1], 0)); // (the atlas cells its blades show: street-names.js)
      ctx.poles.list[l.id].inst.push({ mesh: ps, i });
    });
    group.add(...ps.meshes);
    (ctx.propSets ??= []).push(ps);
  };
  const thin = thinLampMaterial();
  set(signalPole(), thin, poles, 'signal-poles');
  set(signalArm(), thin, arms, 'signal-arms', {}, (l) => l.len);
  set(signalArmHead(), thin, heads, 'signal-heads');
  set(signalBlade(), thin, blades, 'signal-blades');
  set(armNames(), nameSignMaterial(), blades, 'signal-blade-names', { cast: false }, undefined, true);
  // the lenses (never cut for size: a lit lens still shows; no shadow), one set per lens and state: an arm's heads show
  // its road's state, its pole's head the other's; a post's first head the NS state and its second the EW, swapped on
  // the corners turned a quarter
  const lit = { cast: false, feat: Infinity };
  const lenses = (at, list, name, first, second) => {
    for (const [geo, mats, tag] of [[signalLenses(at), signalMaterials, ''], [signalHalos(at), signalHaloMaterials, '-glow']]) {
      set(geo, mats[first], list.filter((l) => !l.swap), `${name}${tag}-${first}`, lit);
      set(geo, mats[second], list.filter((l) => l.swap), `${name}${tag}-${second}`, lit);
    }
  };
  lenses({ y: SIGNAL.armHead.y }, heads, 'signal-lamps', 'NS', 'EW');
  lenses({ x: SIGNAL.poleHead.x, y: SIGNAL.poleHead.y, face: SIGNAL.poleHead.face }, poles, 'signal-pole-lamps', 'EW', 'NS');
  set(signalPost(), thin, posts, 'signal-posts');
  set(postNames(), nameSignMaterial(), posts, 'signal-post-names', { cast: false }, undefined, true);
  lenses({ x: POST.ns.x, y: POST.y, z: POST.ns.z, face: POST.ns.face }, posts, 'signal-post-lamps-a', 'NS', 'EW');
  lenses({ x: POST.ew.x, y: POST.y, z: POST.ew.z, face: POST.ew.face }, posts, 'signal-post-lamps-b', 'EW', 'NS');
  return group;
}

// --- lamp posts & trees --------------------------------------------------------------------------
const POOL_DISC = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
// Michigan Ave, State St and Wacker Dr get Chicago's classic twin-globe iron lamps instead (every ~24 m)
const TWIN_STREETS = /\b(Michigan|State|Wacker)\b/i;
const TWIN_GAP = 24;
// the night pool under each lamp: two stacked discs of one additive material (the inner one doubles up)
const TWIN_POOL = mergeGeometries([POOL_DISC.clone().scale(3.4, 1, 3.4).translate(0, 0.03, 0), POOL_DISC.clone().scale(1.9, 1, 1.9).translate(0, 0.04, 0)], false);

/**
 * The twin-globe lamps as instanced sets (props.js PropSet: only the ones in sight are drawn, lamp by lamp): the
 * lamps themselves (iron + globes in one mesh) and the flat night-only pools of lamplight on the sidewalk under
 * them. Never cut for size (the globes glow after dark); the pools never cast. No real lights.
 */
function buildTwinLamps(ctx, twins) {
  if (!twins.length) return;
  const lamps = new PropSet(twinLamp(), thinLampMaterial(), twins, 'twin-lamps', false, { feat: Infinity });
  const pools = new PropSet(TWIN_POOL, lightPool('#211a0e'), twins, 'twin-lamp-pools', false, { cast: false, feat: Infinity });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), UPV = new THREE.Vector3(0, 1, 0);
  twins.forEach((l, i) => {
    const y = groundAt(l.x, l.z) + SLAB_H;
    lamps.setMatrixAt(i, M.compose(P.set(l.x, y, l.z), Q.setFromAxisAngle(UPV, l.rot), S));
    pools.setMatrixAt(i, M.compose(P.set(l.x, y, l.z), Q.identity(), S));
    ctx.poles.list[l.id].inst.push({ mesh: lamps, i }, { mesh: pools, i, pool: true }); // (smashable: poles.js)
  });
  for (const set of [lamps, pools]) { (ctx.dynamic ??= []).push(...set.meshes); (ctx.propSets ??= []).push(set); }
}

/** The cream street lights as an instanced set (thin-furniture toon; the head's lens lights after dark), each its pole's. */
function buildCobraLamps(ctx, cobras) {
  if (!cobras.length) return;
  const set = new PropSet(cobraLamp(), thinLampMaterial(), cobras, 'cobra-lamps', false);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), UPV = new THREE.Vector3(0, 1, 0);
  cobras.forEach((l, i) => {
    set.setMatrixAt(i, M.compose(P.set(l.x, l.y, l.z), Q.setFromAxisAngle(UPV, l.rot), S));
    if (l.id != null) ctx.poles.list[l.id].inst.push({ mesh: set, i });
  });
  (ctx.dynamic ??= []).push(...set.meshes);
  (ctx.propSets ??= []).push(set);
}

function buildFurniture(ctx) {
  const { map, B, world } = ctx;
  const nearL = (x, z) => distToL(map.elevated, x, z) < 10;
  const twins = []; // { x, z, rot }
  const cobras = []; // { x, z, y, rot, id }: the cream street lights
  // tall cream lamp posts, swan-neck arm reaching over the road (every ~32 m along real streets)
  const t = {};
  const placed = [];
  const crowded = (x, z, d) => { for (let i = placed.length - 1; i >= 0; i--) if (Math.abs(placed[i][0] - x) < d && Math.abs(placed[i][1] - z) < d) return true; return false; };
  for (const e of map.edges) {
    if (!e.ai) continue;
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const pl = new Polyline(flat(e.pts));
    if (TWIN_STREETS.test(e.name ?? '')) {
      // twin-globe lamps along the curb, crossbar parallel to the street (not on / under the raised decks)
      if (ctx.decks?.byEdge?.get(e)) continue;
      for (let s = A.clear + 6; s < e.len - N.clear - 6; s += TWIN_GAP) {
        pl.sample(s, t);
        for (const side of [-1, 1]) {
          const off = side * (map.curbAt(e, side, t.x, t.z) + 0.75); // (behind a parking bay where there is one)
          const x = t.x - t.dz * off, z = t.z + t.dx * off;
          if (nearL(x, z) || crowded(x, z, 9)) continue;
          if (!ctx.onSidewalk(x, z, 0.5) || ctx.decks?.query(x, z).length) continue;
          placed.push([x, z]);
          const id = ctx.poles.add(x, z, 'twin', 4.4);
          twins.push({ x, z, rot: Math.atan2(t.dz, -t.dx), id });
          ctx.poles.collider(id, 0.3);
        }
      }
      continue;
    }
    const deck = ctx.decks?.byEdge?.get(e);
    for (let s = A.clear + 9; s < e.len - N.clear - 9; s += 32) {
      pl.sample(s, t);
      for (const side of [-1, 1]) {
        // a raised road's lamps stand on its parapet, at deck level (never down on the ground beside the viaduct);
        // none where the deck has no parapet (a junction, a river span, alongside another deck) unless it's near grade
        const dy = deck ? ctx.decks.heightAt(deck, s) : 0;
        if (dy > 0.03) {
          const pp = ctx.decks.parapetAt(deck, s, side);
          if (pp) {
            const { x, z, y } = pp;
            if (nearL(x, z) || crowded(x, z, 7)) continue;
            placed.push([x, z]);
            const dx = t.dz * side, dz = -t.dx * side;
            cobras.push({ x, z, y: groundAt(x, z) + y + SLAB_H, rot: Math.atan2(dx, dz), id: null }); // (its foot inside the parapet)
            B.geometry(POOL_DISC, place(x + dx * 3.1, y + 0.05, z + dz * 3.1, 4.4, 1, 4.4), '#251c0e', { pool: true });
            B.geometry(POOL_DISC, place(x + dx * 3.1, y + 0.06, z + dz * 3.1, 2.5, 1, 2.5), '#1d160b', { pool: true });
            continue;
          }
          if (dy > 0.6) continue;
        }
        const off = side * (map.curbAt(e, side, t.x, t.z) + 0.8); // (behind a parking bay where there is one)
        const x = t.x - t.dz * off, z = t.z + t.dx * off;
        if (nearL(x, z) || crowded(x, z, 7)) continue;
        if (!ctx.onSidewalk(x, z, 0.5)) continue;
        if (map.noLamps?.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2])) continue; // (a footbridge overhead: maggie-daley.js)
        placed.push([x, z]);
        const id = ctx.poles.add(x, z, 'lamp', 7.8);
        B.pid = id; // (smashable: poles.js)
        const dx = t.dz * side, dz = -t.dx * side; // arm points back toward the road centre
        cobras.push({ x, z, y: groundAt(x, z) + SLAB_H, rot: Math.atan2(dx, dz), id }); // (street-furniture.js: drawn as instances)
        // after dark: a flat two-step pool of lamplight under the head (no real light), floated just above
        // kerb height so it spills over the curb onto the sidewalk
        B.geometry(POOL_DISC, place(x + dx * 3.1, SLAB_H + 0.03, z + dz * 3.1, 4.4, 1, 4.4), '#251c0e', { pool: true });
        B.geometry(POOL_DISC, place(x + dx * 3.1, SLAB_H + 0.04, z + dz * 3.1, 2.5, 1, 2.5), '#1d160b', { pool: true });
        B.pid = -1;
        ctx.poles.collider(id, 0.3);
      }
    }
  }
  buildTwinLamps(ctx, twins);
  buildCobraLamps(ctx, cobras);
  // Park trees only: a controlled, low-density scatter of stylised clusters inside park / garden lawns
  // (no OSM street trees), kept clear of lawn edges (so never on roads or sidewalks), landmarks,
  // plazas, water and buildings, with a minimum spacing between trunks.
  const rng = mulberry32(99);
  const CELL = 34, EDGE = 5, MIN_GAP = 4.5;
  const trunks = new SpatialGrid(MIN_GAP);
  const edgeDist = (x, z, p) => {
    let best = Infinity;
    for (const ring of [p.outer, ...p.holes]) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, az] = ring[j], [bx, bz] = ring[i];
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
    }
    return best;
  };
  const freeHere = (x, z, lawn) =>
    inPoly(x, z, lawn) && edgeDist(x, z, lawn) > EDGE && ctx.onSidewalk(x, z, 2.2) &&
    !(map.plazas ?? []).some((p) => inPoly(x, z, p)) && !map.water.some((w) => inPoly(x, z, w)) && !trunks.near(x, z, MIN_GAP);
  let i = 0;
  const plant = (x, z) => {
    treeAt(B, x, z, ctx.surface.heightAt(x, z), rng);
    world.addCircle(x, z, 0.4);
    trunks.add(x, z);
    i++;
  };
  // hand-placed rows framing a landmark's grounds first (museum-campus.js), then the scatter round them
  for (const [x, z] of ctx.treeSpots ?? []) {
    if (!ctx.onSidewalk(x, z, 2.2) || map.water.some((w) => inPoly(x, z, w)) || (map.plazas ?? []).some((p) => inPoly(x, z, p)) || trunks.near(x, z, MIN_GAP)) continue;
    plant(x, z);
  }
  // a lawn something else is built over (`phantom`: the school and its pitch, intl-school.js) still takes its turn of
  // the draws, just as it did: judged on the lawn alone (nothing stood on it then) and its trees drawn on nothing — so
  // every park after it keeps its trees
  const NOWHERE = { box() {}, geometry() {}, bucket: () => ({ geos: [] }) };
  const ghostFree = (x, z, lawn) =>
    inPoly(x, z, lawn) && edgeDist(x, z, lawn) > EDGE &&
    !(map.plazas ?? []).some((p) => inPoly(x, z, p)) && !map.water.some((w) => inPoly(x, z, w)) && !trunks.near(x, z, MIN_GAP);
  const ghost = (x, z) => { treeAt(NOWHERE, x, z, 0, rng); trunks.add(x, z); };
  for (const lawn of map.parks) {
    const xs = lawn.outer.map((p) => p[0]), zs = lawn.outer.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    // (asBuilt: a phantom over ground that is still open, judged as it was when it stood: maggie-daley.js)
    if (lawn.bare) continue; // (what is left of a phantom: its trees are dealt with the whole of it)
    if ((x1 - x0) * (z1 - z0) < 250) continue; // slivers / tiny verges stay bare
    const free = lawn.phantom && !lawn.asBuilt ? ghostFree : freeHere, standing = lawn.standing && { outer: lawn.standing, holes: [] }; // (standing: the part of a phantom still there)
    const tree = !lawn.phantom ? plant : standing ? (x, z) => (freeHere(x, z, standing) ? plant : ghost)(x, z) : ghost;
    for (let gx = x0 + CELL / 2; gx < x1; gx += CELL) {
      for (let gz = z0 + CELL / 2; gz < z1; gz += CELL) {
        if (rng() < 0.6) continue; // open lawn between clusters
        const cx = gx + (rng() - 0.5) * CELL * 0.6, cz = gz + (rng() - 0.5) * CELL * 0.6;
        if (!free(cx, cz, lawn)) continue;
        tree(cx, cz);
        const extra = 1 + Math.floor(rng() * 2); // 2–3 trees per cluster
        for (let k = 0; k < extra; k++) {
          const a = rng() * Math.PI * 2, d = MIN_GAP + rng() * 2.5;
          const tx = cx + Math.cos(a) * d, tz = cz + Math.sin(a) * d;
          if (free(tx, tz, lawn)) tree(tx, tz);
        }
      }
    }
  }
  ctx.treeCount = i;
}

/** Tiny uniform grid for minimum-spacing checks. */
class SpatialGrid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  add(x, z) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    if (!this.map.has(k)) this.map.set(k, []);
    this.map.get(k).push([x, z]);
  }
  near(x, z, r) {
    const ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const [px, pz] of this.map.get(this.key(ix + a, iz + b)) ?? []) if ((px - x) ** 2 + (pz - z) ** 2 < r * r) return true;
    }
    return false;
  }
}

// --- designed park pieces: raised garden beds (OSM gardens) and stone-rimmed fountains / basins ------
function buildGardens(ctx) {
  const { map, B, world } = ctx;
  const cleared = (x, z) => inKeepClear(ctx.keepClear, x, z);
  const centre = (ring) => ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]);
  const rng = mulberry32(2024);
  const FLOWERS = ['#e86fb0', '#9b72e8', '#f2d04a', '#f08a4b', '#fbf7ff', '#e8505b'];
  const edgeDist = (x, z, ring) => {
    let best = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  const NOWHERE = { extrude() {}, sweep() {}, geometry() {}, box() {} };
  for (const g of map.gardens ?? []) {
    const B = g.phantom ? NOWHERE : ctx.B; // (built over: it only takes its draws, so the beds after it stay as they were)
    const [cx, cz] = centre(g.outer);
    if ((!g.phantom && cleared(cx, cz)) || ringArea(g.outer) < 20) continue;
    const y0 = SLAB_H, y1 = SLAB_H + 0.42;
    B.extrude(g, y0, y1, WINTER ? '#e6e9f1' : '#5f8c3a', '#c9bfa8'); // raised bed: planting on top (snow in winter), stone planter walls
    const big = ringArea(g.outer) > 120;
    if (g.outer.length < 400) {
      // low clipped hedge on the rim
      const ring = g.outer;
      const [ax, az] = ring[0], [bx, bz] = ring[1], L = Math.hypot(bx - ax, bz - az) || 1;
      const right = inPoly((ax + bx) / 2 - ((bz - az) / L) * 0.4, (az + bz) / 2 + ((bx - ax) / L) * 0.4, g);
      B.sweep(ring.flat(), true, right ? 0.05 : -0.55, right ? 0.55 : -0.05, y1, y1 + (big ? 0.55 : 0.32), '#3f6b33', { cast: big });
    }
    // planting: shrubs and flower clumps on a loose grid
    const xs = g.outer.map((q) => q[0]), zs = g.outer.map((q) => q[1]);
    const cell = big ? 2.6 : 1.6;
    for (let x = Math.min(...xs) + cell / 2; x < Math.max(...xs); x += cell) {
      for (let z = Math.min(...zs) + cell / 2; z < Math.max(...zs); z += cell) {
        if (rng() > 0.5) continue;
        const px = x + (rng() - 0.5) * cell * 0.6, pz = z + (rng() - 0.5) * cell * 0.6;
        if (!inPoly(px, pz, g) || edgeDist(px, pz, g.outer) < 0.8) continue;
        // perennial drifts: the flower colour follows big soft patches, not per-plant noise
        const drift = Math.floor((Math.sin(px * 0.09 + pz * 0.05) + Math.sin(px * 0.04 - pz * 0.11) + 2) * 1.6) % (FLOWERS.length + 2);
        if (drift >= FLOWERS.length || rng() < 0.35) B.geometry(GEO.ico, place(px, y1 + 0.3, pz, 0.6 + rng() * 0.3, 0.4, 0.6 + rng() * 0.3, rng() * 6), WINTER ? (rng() < 0.5 ? '#c9d3c0' : '#eef0f6') : rng() < 0.5 ? '#4f7f36' : '#6a9a3e');
        else if (!WINTER) B.box(px - 0.45, y1, pz - 0.45, px + 0.45, y1 + 0.28, pz + 0.45, FLOWERS[drift], { cast: false, mass: true }); // (no flowers in January)
      }
    }
    // low garden beds: drive-through, no collider
  }
  // fountains / basins: stone rim, light water, jets on the fountains
  const rw = map.riverwalk?.polys ?? [];
  for (const b of map.basins ?? []) {
    const [cx, cz] = centre(b.outer);
    if (cleared(cx, cz)) continue;
    const onRw = rw.some((p) => inPoly(cx, cz, p));
    if (!onRw && map.water.some((w) => inPoly(cx, cz, w))) continue;
    const y0 = onRw ? RW_Y : SLAB_H;
    const rim = offsetRing(b.outer, 0.45);
    if (rim && ringArea(rim) > ringArea(b.outer)) B.extrude({ outer: rim, holes: [b.outer] }, y0, y0 + 0.5, '#ece5d3', '#d8cfba');
    B.extrude({ outer: b.outer, holes: [] }, y0, y0 + 0.34, '#8fe3ef', '#8fe3ef', { cast: false });
    if (b.kind === 'fountain') {
      const n = ringArea(b.outer) > 120 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, r = n > 1 ? Math.sqrt(ringArea(b.outer)) * 0.18 : 0;
        const fx = cx + Math.cos(a) * r, fz = cz + Math.sin(a) * r;
        if (!inPoly(fx, fz, b)) continue;
        B.geometry(GEO.cone6, place(fx, y0 + 1.1, fz, 0.32, 1.6, 0.32), '#f4fdff', { cast: false });
        B.geometry(GEO.cyl8, place(fx, y0 + 0.36, fz, 0.9, 0.04, 0.9), '#f4fdff', { cast: false });
      }
    }
    if (!onRw) world.addPolygon(rim ?? b.outer);
  }
}

// --- Chicago street details: curb caps, green street-name blades, CTA bus stops ------------------
function buildStreetDetails(ctx) {
  const { map, B, world } = ctx;
  // light concrete curb cap along every sidewalk edge (flat ribbon on the sidewalk side of the edge)
  for (const q of map.blocks) {
    const p = q.cut ?? q;
    for (const raw of [p.outer, ...p.holes]) {
      const ring = [];
      for (const c of raw) {
        const last = ring[ring.length - 1];
        if (!last || Math.hypot(c[0] - last[0], c[1] - last[1]) > 0.6) ring.push(c);
      }
      while (ring.length > 3 && Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) < 0.6) ring.pop();
      if (ring.length < 3) continue;
      // which side of travel is sidewalk? probe just right of the longest edge
      let k = 0, best = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L > best) { best = L; k = i; }
      }
      const a = ring[k], b = ring[(k + 1) % ring.length];
      const ux = (b[0] - a[0]) / best, uz = (b[1] - a[1]) / best;
      const right = inPoly((a[0] + b[0]) / 2 - uz * 0.5, (a[1] + b[1]) / 2 + ux * 0.5, p);
      const cap = (pts, closed) => B.sweep(pts.flat(), closed, right ? 0.02 : -0.34, right ? 0.34 : -0.02, SLAB_H + 0.012, SLAB_H + 0.012, PALETTE.curb, { cast: false, sides: false, offset: -1 });
      const paved = map.promenade ? ring.map(([x, z]) => inRing(x, z, map.promenade.outer)) : [], first = paved.indexOf(true);
      if (first < 0) { cap(ring, true); continue; }
      let run = []; // (no kerb under Navy Pier's promenade: the runs of the ring outside it)
      for (let i = 1; i <= ring.length; i++) {
        const j = (first + i) % ring.length;
        if (!paved[j]) { run.push(ring[j]); continue; }
        if (run.length > 1) cap(run, false);
        run = [];
      }
    }
  }

  const rng = mulberry32(4242);
  const nodeDir = (n, e) => {
    const pts = e.a === n.id ? e.pts : e.pts.slice().reverse();
    const [ax, az] = pts[0], [bx, bz] = pts[Math.min(pts.length - 1, 1)];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    return [(bx - ax) / L, (bz - az) / L];
  };
  // Chicago street-name signs: green blades crossing on a corner post at every real intersection without signals (a
  // signalised one's posts carry their own blades: buildSignals), each blade the name of the street it runs along
  for (const n of map.nodes) {
    if (n.major < 3 || n.signal) continue;
    const arms = map.adjacency[n.id].filter((x) => !x.edge.minor);
    const [d1] = arms.map((a) => nodeDir(n, a.edge));
    if (!d1) continue;
    const a2 = arms.find((a) => { const d = nodeDir(n, a.edge); return Math.abs(d[0] * d1[0] + d[1] * d1[1]) < 0.6; });
    if (!a2) continue;
    const d2 = nodeDir(n, a2.edge);
    const named = (a, d) => a.edge.name ?? arms.find((b) => b.edge.name && Math.abs(nodeDir(n, b.edge)[0] * d[0] + nodeDir(n, b.edge)[1] * d[1]) > 0.8)?.edge.name;
    const hw = Math.max(...arms.map((a) => a.edge.w)) / 2 + 1.6;
    // a corner between the two arms
    let cx = d1[0] + d2[0], cz = d1[1] + d2[1];
    const cl = Math.hypot(cx, cz) || 1;
    cx /= cl; cz /= cl;
    let px = n.x + cx * hw * 1.42, pz = n.z + cz * hw * 1.42;
    if (!ctx.onSidewalk(px, pz, 0.5)) {
      px = n.x - cx * hw * 1.42; pz = n.z - cz * hw * 1.42;
      if (!ctx.onSidewalk(px, pz, 0.5)) continue;
    }
    // the post itself is a smashable prop (props.js)
    ctx.signPosts.push({ x: px, z: pz, rot: Math.atan2(d1[0], d1[1]), cells: [nameCell(named(arms[0], d1)), nameCell(named(a2, d2))] });
  }
  // green blades on the signal mast arms too (handled in buildSignals' coordinates)
  // CTA bus stops: blue-and-white sign on a pole at the curb, on the far side of busy junctions
  const stops = [];
  const BUS = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
  for (const e of map.edges) {
    if (!e.ai || !BUS.has(e.cls) || e.len < 70 || e.bridge) continue;
    const dirs = e.one === 1 ? [1] : e.one === -1 ? [-1] : [1, -1];
    for (const dir of dirs) {
      if (rng() > 0.55) continue;
      const pts = dir > 0 ? e.pts : e.pts.slice().reverse();
      const pl = new Polyline(pts.flat());
      const far = map.nodes[dir > 0 ? e.b : e.a];
      const t = {};
      const sStop = Math.max(8, pl.length - far.clear - 10);
      pl.sample(sStop, t);
      const off = map.curbAt(e, dir, t.x, t.z) + 0.75; // right-hand curb (behind a parking bay: the bus zone stays clear of cars)
      const x = t.x - t.dz * off, z = t.z + t.dx * off;
      if (stops.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 70)) continue;
      if (!ctx.onSidewalk(x, z, 0.6) || distToL(map.elevated, x, z) < 4) continue;
      stops.push([x, z]);
      ctx.busStops.push({ x, z, dx: t.dx, dz: t.dz, side: 1, cls: e.cls, edge: e.id, dir, s: sStop });
      const rot = Math.atan2(t.dx, t.dz);
      B.box(x - 0.05, SLAB_H, z - 0.05, x + 0.05, SLAB_H + 3.0, z + 0.05, PALETTE.ctaPost);
      // sign faces up/down the street: white body, CTA-blue header band, red route strip
      B.obox(x, SLAB_H + 2.55, z, 0.05, 0.85, 0.5, rot, PALETTE.signText);
      B.obox(x, SLAB_H + 2.86, z, 0.07, 0.22, 0.52, rot, PALETTE.ctaBlue, { cast: false });
      B.obox(x, SLAB_H + 2.32, z, 0.07, 0.12, 0.52, rot, CTA.red, { cast: false });
      for (const r of [0, 1]) B.obox(x, SLAB_H + 2.6 - r * 0.16, z, 0.07, 0.09, 0.3, rot, PALETTE.ctaDark, { cast: false });
      world.addCircle(x, z, 0.15);
    }
  }
}

function buildBounds({ map, world }) {
  const { minX, maxX, minZ, maxZ } = map.bounds;
  const T = 30;
  // the diorama's edge holds you at every level (on a viaduct too)
  world.addBox(minX - T, minZ - T, maxX + T, minZ + 1, 'tall');
  world.addBox(minX - T, maxZ - 1, maxX + T, maxZ + T, 'tall');
  world.addBox(minX - T, minZ - T, minX + 1, maxZ + T, 'tall');
  world.addBox(maxX - 1, minZ - T, maxX + T, maxZ + T, 'tall');
}

// --- animated water sparkle ----------------------------------------------------------------------
class WaterGlints {
  constructor(map, count = 360) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 1.5, 0.24, 0, 0, 0, 0, -1.5, 0, 0, 1.5, 0, 0, -1.5, -0.24, 0, 0], 3));
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: PALETTE.glint, side: THREE.DoubleSide }), count);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'water-glints';
    this.water = map.water;
    this.boxes = map.water.map((p) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of p.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return { x0, x1, z0, z1 };
    });
    this.flow = [map.river.main, map.river.branch].filter((l) => l.length > 1);
    this.rng = mulberry32(7);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
    this.items = Array.from({ length: count }, () => this.spawn({}, true));
    this.update(0);
  }

  spawn(g, initial = false) {
    const rnd = this.rng;
    for (let tries = 0; tries < 30 && this.water.length; tries++) {
      const k = Math.floor(rnd() * this.water.length);
      const bb = this.boxes[k];
      const x = bb.x0 + rnd() * (bb.x1 - bb.x0), z = bb.z0 + rnd() * (bb.z1 - bb.z0);
      if (!inPoly(x, z, this.water[k])) continue;
      if (this.water[k].kind === 'lake') return Object.assign(g, { x, z, fx: 0.5, fz: 0.3, age: initial ? rnd() * 4 : 0, life: 2.5 + rnd() * 2.5 });
      // drift along the nearest river centreline (the Chicago River runs backwards: lake → west/south)
      let fx = -1, fz = 0, bd = Infinity;
      this.flow.forEach((line, li) => {
        for (let i = 1; i < line.length; i++) {
          const d = Math.hypot(line[i][0] - x, line[i][1] - z);
          if (d >= bd) continue;
          bd = d;
          const L = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) || 1;
          const sgn = li === 0 ? -1 : 1;
          fx = (sgn * (line[i][0] - line[i - 1][0])) / L;
          fz = (sgn * (line[i][1] - line[i - 1][1])) / L;
        }
      });
      return Object.assign(g, { x, z, fx, fz, age: initial ? rnd() * 4 : 0, life: 2.5 + rnd() * 2.5 });
    }
    return Object.assign(g, { x: 0, z: 0, fx: 0, fz: 0, age: 0, life: 0.1 });
  }

  update(dt) {
    const { _m, _q, _p, _s, _y } = this;
    for (let i = 0; i < this.items.length; i++) {
      const g = this.items[i];
      g.age += dt;
      if (g.age >= g.life) this.spawn(g);
      g.x += g.fx * dt * 1.6;
      g.z += g.fz * dt * 1.6;
      const s = Math.sin((g.age / g.life) * Math.PI);
      _q.setFromAxisAngle(_y, Math.atan2(g.fx, g.fz));
      _m.compose(_p.set(g.x, WATER_Y + 0.03, g.z), _q, _s.set(s, 1, s));
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
