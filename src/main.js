// main.js — loads the baked Chicago Loop map, then bootstraps the renderer, lighting, city,
// player, traffic, the L, boats, camera and HUD.
import { walkingPerson } from './easter-eggs.js';
import './style.css';
import * as THREE from 'three';
import { loadChicagoMap } from './mapData.js';
import { setChunkSize } from './mesh-work.js';
import { Occlusion } from './occlusion.js';
import { buildCity } from './city.js';
import { clearBeefSite } from './easter-eggs.js';
import { updateBeacons, SKY, skyDome, surfaceTime, nightLevel } from './materials.js';
import { TimeOfDay, chicagoDate } from './time-of-day.js';
import { PlayerCar } from './car.js';
import { TrafficSystem, Signals } from './traffic.js';
import { LTrains } from './train.js';
import { groundAt } from './terrain.js';
import { Boats } from './boats.js';
import { SkidMarks, Smoke, Sparks } from './effects.js';
import { CameraRig } from './cameraRig.js';
import { DrawDistance } from './draw-distance.js';
import { Sight } from './sight.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { GamepadControls, PAD_BUTTON } from './gamepad.js';
import { openPhone } from './story/open-phone.js';
import { TouchControls, isTouchDevice } from './touch-controls.js';
import { Winter } from './winter.js';
import { PipeSpill } from './pipe-spill.js';
import { BridgeLift, inGate } from './bridge-lift.js';
import { AmbientEvents } from './ambient.js';
import { EventPanel } from './event-log.js';
import { ModeManager } from './modes/mode-manager.js';
import { Pedestrians } from './pedestrian.js';
import { CarSelect } from './car-select.js';
import { StoryScreen } from './story/story-screen.js';
import { FreeDriveStats } from './modes/free-stats.js';
import { segmentHitsBox } from './collision.js';
import { IMPACT_MAJOR, IMPACT_TOUCH } from './modes/collisions.js';
import { MODES } from './modes/mode-manager.js';
import { TOW } from './tow-rope.js';
import { loadApprovedRoutes, registerApprovedRoute, formatApprovedRouteEntry } from './data/approved-race-routes.js';
import { ComicFilter } from './comic.js';
import { PauseMenu } from './pause-menu.js';
import { ACTIVE, PERF_LABELS, MONTH_LABELS, saveDebug, readSaved } from './debug-mode.js';
import { FramePacer } from './frame-pacer.js';
import { PaintedWhenSeen } from './facade-kit.js';
import { CAMERA_MODES, loadSettings, saveSettings } from './settings.js';
import { KidsControl } from './kids-control.js';
import { cullCrowds } from './crowd.js';

// the splash page (index.html) stays up until the city is built, then fades away
let loading = document.getElementById('loading');
if (!loading) {
  loading = document.createElement('div');
  loading.id = 'loading';
  document.body.appendChild(loading);
}

// offline play (production builds): sw.js caches the whole game after the first visit
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('offline cache unavailable:', err)));
}

start()
  .then(() => {
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 500);
  })
  .catch((err) => {
    console.error(err);
    loading.classList.add('error');
    loading.textContent = `Couldn't start: ${err.message}`;
  });

/** The State St curb outside the Chicago Theatre's marquee (where the player starts), or null. */
function theatreKerb(map) {
  const theatre = (map.landmarks ?? []).find((l) => l.kind === 'theatre');
  if (!theatre) return null;
  // the marquee hangs off the middle of the theatre's west (State St) wall
  const pts = theatre.outlines.flat(), minX = Math.min(...pts.map((p) => p[0]));
  const front = pts.filter((p) => p[0] < minX + 2), mz = front.reduce((a, p) => a + p[1], 0) / front.length;
  let best = null;
  for (const e of map.edges) {
    if (e.minor || !/State/.test(e.name ?? '')) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((minX - ax) * dx + (mz - az) * dz) / (dx * dx + dz * dz || 1)));
      const x = ax + dx * t, z = az + dz * t, d = Math.hypot(minX - x, mz - z);
      if (!best || d < best.d) best = { d, x, z, w: e.w };
    }
  }
  return best ? { x: best.x + best.w / 2 - 1.25, z: mz + 7 } : null; // east curb, northbound, marquee just ahead
}

async function start() {
  const audioReady = import('./audio/index.js'); // separate chunk: starts loading alongside the map
  const map = await loadChicagoMap(); // gzip-compressed map (vite.config.js), unpacked in mapData.js
  clearBeefSite(map); // 666 N Orleans: the bake's low box gives way to the modelled beef stand and its lot
  let pauseMenu = null; // (built once the loop and syncPause exist; callbacks may fire before that)

  // --- renderer / scene --------------------------------------------------------------------
  const mobile = isTouchDevice();
  // Perf test switches: ?shadows=0 drops the sun's shadow pass, ?chunk=400 builds the static city in squares of
  // that size (m), ?occlusion=0 draws what the buildings hide. In debug mode (five taps on the clock: debug-mode.js)
  // the pause menu's debug panel picks NO OCCLUSION, NO SHADOWS or SHORT SHADOWS (a 120 m phone shadow box) too —
  // the home-screen app has no address bar.
  const debug = new URLSearchParams(location.search), perfTest = ACTIVE.perf;
  const noShadows = debug.get('shadows') === '0' || perfTest === 'shadows';
  if (mobile) PaintedWhenSeen.LIMIT = 64e6; // (the landmarks' painted fronts: facade-kit.js)
  // ?traffic=0.5 runs that share of the traffic pool (traffic.js ZONE_CARS); phones run 70 % of it
  const trafficDensity = debug.has('traffic') ? Number(debug.get('traffic')) || 0 : mobile ? 0.7 : 1;
  // Phones build the static city in 200 m squares, not 400: twice the draw calls, but each square's pieces are
  // culled (frustum, fog, the buildings in front) closer to what's really seen, and phones are bound by triangles.
  setChunkSize(Number(debug.get('chunk')) || (mobile ? 200 : 400));
  document.documentElement.classList.toggle('touch-device', mobile); // HUD swaps in the thumb hint
  // Battery: cap the pixel ratio at 1.5. Antialiasing stays on everywhere: the capped ratio leaves hard
  // stair-steps on the skyline and the kerbs, and that costs more than the extra samples. (Phones at 1.25 ×
  // a 0.8 render scale, 2026-12-20, looked like an old CRT and didn't shorten the iPhone's 50 ms frames.)
  const rawDPR = window.devicePixelRatio || 1;
  const DPR = Math.min(rawDPR, 1.5);
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, stencil: true, powerPreference: 'default' });
  renderer.setPixelRatio(DPR);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !noShadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.getElementById('app').appendChild(renderer.domElement);
  // The page keeps no second copy of the city once it's on the graphics card (free-array.js), so if the card loses it
  // (iOS can take it back while the game is in the background) the page starts afresh, with the car where it was.
  const RESUME = 'cs-resume';
  let resume = null;
  try {
    const r = JSON.parse(sessionStorage.getItem(RESUME));
    sessionStorage.removeItem(RESUME);
    if (r && Date.now() - r.at < 3600e3 && [r.x, r.z, r.heading].every(Number.isFinite)) resume = r;
  } catch { /* no storage: from the usual start */ }
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    try { sessionStorage.setItem(RESUME, JSON.stringify({ x: player.pos.x, z: player.pos.z, heading: player.heading, at: Date.now() })); } catch { /* likewise */ }
    location.reload();
  });

  const scene = new THREE.Scene();
  // hazy toy-diorama atmosphere: gradient sky, fog matched to the horizon so far blocks recede
  scene.background = new THREE.Color(SKY.fog);
  scene.fog = new THREE.Fog(SKY.fog, 380, 2000);
  const sky = skyDome();
  scene.add(sky);
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 1, 3200);

  // Comic filters, by the URL's ?filter=: 0 is off, 1 is the print look (thin ink on every edge), 2 is
  // semi-cel (ink kept for what is near the camera, lighter on the far walls, texture and contact shadows
  // kept), 3 is Filter 3 (the three-tier selective outline: crisp on vehicles, people, boats, movable
  // bridges and active props; thinner and distance-faded on street structures and near buildings; a soft
  // charcoal edge on foliage; none on roads, water and the distant skyline). 3 is the default when the
  // parameter is absent or unknown. V toggles a filter on and off, F cycles all four, and one extra
  // full-screen pass runs while it is on. Looks are tuned in comic.uniforms (see PROFILES).
  const filterParam = new URLSearchParams(location.search).get('filter');
  const defaultFilter = filterParam === null ? 3 : Number(filterParam);
  const filterLevel = ACTIVE.filter ?? defaultFilter; // (the debug panel's FILTER, while debug mode is on)
  const level = [0, 1, 2, 3].includes(filterLevel) ? filterLevel : 3;
  // (mobile: the ink is scaled to the small render height, so a pole or truss stays a clean line, not a smear)
  const profile = level === 1 ? 'ink' : level === 3 ? 'filter3' : 'semi';
  const comic = new ComicFilter(renderer, { samples: mobile ? 2 : 4, profile, mobile });
  comic.setEnabled(level !== 0);
  comic.setSize(window.innerWidth, window.innerHeight);

  // Calibrated against CJS2 footage: lit tops come out at ~1.0x their base colour, while shadowed
  // surfaces keep ~30% red/green and ~45% blue — the cool violet shadows of the reference shots.
  //   ambient = 1.41/π · lavender sky ≈ (0.30, 0.31, 0.45);  sun = 2.2/π · near-white ≈ (0.70, 0.69, 0.55)
  // (these are the Noon values; time-of-day.js blends them through dawn, dusk and night)
  const hemi = new THREE.HemisphereLight('#d5d8ff', '#b9a9c4', 1.41);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fffee6', 2.2);
  sun.castShadow = true;
  const wideShadows = !mobile && debug.get('shadows') === 'wide'; // (?shadows=wide: the old desktop box, 4k over 420 m, to compare)
  sun.shadow.mapSize.set(wideShadows ? 4096 : 2048, wideShadows ? 4096 : 2048);
  // (the map made here as three.js would, but for its colour picture, which nothing reads — only its depth is — in one
  // byte a pixel instead of four: 12 MB, and as much less written every frame)
  if (!noShadows) {
    const n = sun.shadow.mapSize.x, map = (sun.shadow.map = new THREE.WebGLRenderTarget(n, n, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
    map.texture.name = 'sun.shadowMap';
    const depth = (map.depthTexture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType));
    depth.name = 'sun.shadowMapDepth';
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
  }
  // A tight orthographic frustum round the player's car, 200 m (phones 190 m) each way, pushed a fixed 70 m ahead of
  // the car along its heading (updateSun), so forward shadow reach is about 270 m and rear reach 130 m and neither
  // depends on speed. The 2k map keeps ~20 cm texels over that span (a quarter of the old 4k / 420 m box's pixels
  // and far fewer casters: Safari ran the old one at a third of the frame). Shadows fade out smoothly over the
  // box's outer fifth (patched in below), so its edge never shows as a line where they pop in.
  const SHADOW_HALF = mobile ? (perfTest === 'short' ? 120 : 190) : wideShadows ? 420 : 200;
  const SHADOW_AHEAD = mobile ? (perfTest === 'short' ? 40 : 60) : wideShadows ? 130 : 70; // m: constant forward offset along the car's heading
  const CASTER_MAX_H = 450; // m: tallest caster (Willis Tower); lets updateSun size the light distance to fit its long shadow
  // The shadow camera sits back along the light far enough (updateSun) that its near plane never cuts off a tall
  // building up-sun: at low sun such a tower throws a shadow across the whole view, and cutting it out makes that
  // shadow pop in when the car drives past the near plane.
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 10, far: 6000 });
  sun.shadow.camera.updateProjectionMatrix();
  // layer 1: pieces the view leaves out because the fog hides them (draw-distance.js) — the shadow pass still
  // draws them within the near shadow tier, so a nearby tower's long shadow at dusk still falls across the street
  sun.shadow.camera.layers.enable(1);
  // The depth bias is a share of the shadow camera's depth range, and that range grows as the sun drops (updateSun):
  // a fixed share came to over a metre along the light in winter, which cut the first metre off every person's
  // and car's shadow (they looked to float). Instead it is held at SHADOW_BIAS_M metres whatever the range;
  // the normal bias does most of the work against acne.
  const SHADOW_BIAS_M = 0.08;
  const setShadowBias = () => { const c = sun.shadow.camera; sun.shadow.bias = -SHADOW_BIAS_M / (c.far - c.near); };
  setShadowBias();
  sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);
  // Fade shadows out toward the shadow box's edge instead of stopping dead at it (the directional / spot
  // shadow lookups only: they're the ones with a frustum test; point-light shadows are left alone).
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll(
    'bool frustumTest = inFrustum && shadowCoord.z <= 1.0;',
    `bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			vec2 edgeRoom = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
			shadowIntensity *= smoothstep( 0.0, 0.2, min( edgeRoom.x, edgeRoom.y ) ); // (ChicagoStreets: soft edge)`,
  );
  // Spot lights (only the player's twin headlights) skip the cel ramp's hard steps on toon surfaces: a lamp
  // about 1 m up puts the ramp's N·L = 1/3 step in a ring ~2.7 m ahead of the bumper, which read as a bright
  // cut-off in front of the hood. A smooth angle falloff replaces it there (and only there: every other light
  // keeps the 3-step ramp), so the beam is one continuous fan from the housings through the lanes.
  THREE.ShaderChunk.lights_toon_pars_fragment = THREE.ShaderChunk.lights_toon_pars_fragment.replace(
    'void RE_IndirectDiffuse_Toon(',
    `void RE_Direct_Spot_Toon( const in IncidentLight directLight, const in vec3 geometryNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {

	vec3 irradiance = vec3( smoothstep( -0.2, 0.45, dot( geometryNormal, directLight.direction ) ) ) * directLight.color;

	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );

}

void RE_IndirectDiffuse_Toon(`,
  );
  // (match the SpotLight loop by its markers, not by whitespace: the bundler minifies the chunk)
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
    /#undef SPOT_LIGHT_MAP_INDEX[\s\S]*?#if \( NUM_SUN_LIGHTS > 0 \)/,
    (block) => block.replace('RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
      `#if defined( TOON )
		RE_Direct_Spot_Toon( directLight, geometryNormal, material, reflectedLight );
		#else
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		#endif`),
  );

  // --- world ---------------------------------------------------------------------------------
  // (the city's meshes are merged nearest the start first, the rest coming in once you're playing: mesh-stream.js)
  const startKerb = theatreKerb(map);
  const city = await buildCity(map, { focus: resume ?? startKerb ?? { x: 0, z: 0 } });
  scene.add(city.group);
  const drawDistance = new DrawDistance(city.group, city.model); // what's under a pixel, or lost in the fog, isn't drawn
  // shadow casters in tiers (draw-distance.js): everything near the car casts; past that only tall building chunks,
  // at any distance (a far tower up to ~1.1 km up-sun can still throw a long shadow into the box at low sun angles)
  drawDistance.shadowNear = 140;
  city.meshes?.onMesh((m) => drawDistance.add(m)); // (and the meshes still to come, as they land)
  if (city.meshes) drawDistance.thin(city.meshes.group); // (the renderer only goes through the ones this frame could draw)
  // what the buildings hide isn't drawn (occlusion.js; ?occlusion=0 or the phone's PERF TEST row turns it off)
  if (city.occlusion && debug.get('occlusion') !== '0' && perfTest !== 'noocc') drawDistance.occlusion = new Occlusion(city.occlusion, groundAt);
  // the heavy pop-ups that stand still come under it too (the Christkindlmarket is ~100k triangles)
  city.eggs.group.traverse((o) => { if (o.isMesh && (o.name === 'egg-christkindlmarket' || o.name === 'egg-macys-holiday')) drawDistance.track(o, { feat: Infinity, low: false }); });

  const signals = new Signals();
  const effects = { skids: new SkidMarks(scene), smoke: new Smoke(scene), sparks: new Sparks(scene) };
  city.craneSites.effects = effects; // dust when a block hits the road
  const player = new PlayerCar(scene, city, effects);
  // Start northbound on Dearborn by Daley Plaza, heading for the L, the river and Marina City.
  const st = map.streets;
  player.placeOnRoad(map, st.Dearborn?.x ?? 0, (st.Washington?.z ?? -140) + 25, Math.PI);
  // Start parked at the State St curb outside the Chicago Theatre's marquee, facing north.
  if (startKerb) player.reset(startKerb.x, startKerb.z, Math.PI);
  if (resume) player.reset(resume.x, resume.z, resume.heading);

  const traffic = new TrafficSystem(scene, map, signals, undefined, { density: trafficDensity });
  // everything else the buildings hide — trains, boats, bridge leaves, crane sites, the easter eggs, the events'
  // vehicles — is drawn in the shadow pass only, mesh by mesh (draw-distance.js watch); never the player's car
  drawDistance.watch(scene, (o) => o === player.model.root || o === city.meshes?.group); // (the static city: its pieces are drawDistance's own)
  traffic.effects = effects; // knocked cars leave skid marks on the road
  traffic.decks = city.decks;
  traffic.city = city; // collisions + surface heights for cars knocked loose
  traffic.setBusStops(city.busStops);
  traffic.init(player);
  city.parked.attach(traffic, map); // parked cars wake into the traffic when something's about to hit them
  traffic.player = player;
  city.craneSites.traffic = traffic; // traffic brakes for a dropped block
  traffic.clearEdges(city.roadWorks.edges); // this session's road works: no car left sitting on a closed block
  city.eggs.traffic = traffic; // pop-ups that close a street (the parade) recycle traffic off it
  const train = new LTrains(scene, map);
  const boats = new Boats(scene, map, 77, city.taxiDocks);
  city.eggs.orleans.boats = boats; // the Orleans St coach times its run to the tour boat below

  // a rare dynamic city event: a river bascule lifts (bell, traffic stopped, the Blues Brothers jump)
  const bridgeLift = new BridgeLift({ map, city, traffic, effects, player });
  scene.add(bridgeLift.group);
  bridgeLift.trains = train; // Wells St and Lake St carry the 'L': trains hold short while they lift
  train.setGates(bridgeLift.trainGates(), inGate);

  if (city.freightTrain) city.freightTrain.focus = player.pos; // the freight train comes by where you are
  const rig = new CameraRig(camera, city.occluders, { width: window.innerWidth, height: window.innerHeight }); // framing scales with the viewport, not the touch flag
  rig.ceilings = city.overheads; // rises over the Old Post Office while you're in its tunnel
  rig.bounds = city.bounds; // and looks down near the model's edge, so you don't see past the freight line
  rig.wallDist = city.wallDist; // right beside the boundary wall it looks straight down
  rig.world = city.world; // the low chase sweeps the city's round pillars / posts too
  rig.setMode(loadSettings().camera); // the camera view picked last visit (heli or low chase)
  // what the camera can see this frame: traffic, ambient events and pop-ups only come and go out of shot
  const sight = new Sight(camera, city.occluders);
  sight.occlusion = drawDistance.occlusion ?? null; // (the buildings' height map: its `strict` test)
  traffic.sight = sight;
  city.eggs.sight = sight;
  // Every material's shaders, built behind the splash. The scene is drawn into the comic filter's target, and three.js
  // builds a program for the target it draws into (its colour space and tone mapping), so compile against that one:
  // against the canvas each program was built again the first time its thing came into view, a hitch each on a phone
  // (some 30 of them in a few minutes' drive: fountains, the lions, the eggs' people, hydrant spray, …).
  const drawTarget = renderer.getRenderTarget();
  if (comic.enabled) renderer.setRenderTarget(comic.target);
  const walker = walkingPerson({ skin: '#d29b72', detail: false }).group; // (the jointed people's own program: none may be about yet)
  scene.add(walker);
  city.props.prewarm(renderer, scene, camera);
  scene.remove(walker);
  walker.traverse((o) => o.geometry?.dispose());
  renderer.setRenderTarget(drawTarget);
  rig.snap(player);

  const hud = new HUD(map);
  const input = new Input();
  rig.input = input; // hands off the controls at a standstill: the camera drifts into its parked orbit
  // Camera view: C, the touch HUD camera icon or the Settings button cycles helicopter chase ↔ low chase.
  // The choice is saved straight away in settings, and a brief toast names the new view.
  let camMode = rig.mode;
  function setCameraMode(mode, announce = true) {
    camMode = rig.setMode(mode);
    rig.snap(player);
    try { saveSettings({ ...loadSettings(), camera: camMode }); } catch { /* private mode: this session only */ }
    hud.setCamera(camMode);
    if (announce) hud.toast(`CAMERA: ${camMode === 'chase' ? 'CHASE' : 'HELI'}`, 1400);
  }
  function cycleCamera() {
    setCameraMode(CAMERA_MODES[(CAMERA_MODES.indexOf(camMode) + 1) % CAMERA_MODES.length]);
  }
  hud.onCameraClick = () => cycleCamera();
  hud.setCamera(camMode);
  const touch = new TouchControls(input); // invisible two-thumb driving on phones / tablets
  // game controller (browser and iOS PWA): left stick steers, A / R2 gas, X / L2 brake, Y camera, Start pause
  let gamepad; // (made once togglePause exists below; polled every frame even while the pause menu holds the game loop)
  // procedural sound (no audio files): starts on the first key / click / tap
  const { GameAudio } = await audioReady;
  const audio = new GameAudio({ hud });
  city.craneSites.audio = audio; // the cable snap and the thud
  bridgeLift.audio = audio; // the warning bell, and the splash when a jump falls short
  bridgeLift.onLiftChange = () => ambient.reroute(); // emergency runs work their way round a bridge that's up
  let bikeHits = 0;
  // R: next radio station
  input.on('KeyR', () => audio.nextStation());
  hud.onRadioClick = () => audio.nextStation();
  input.on('KeyH', () => audio.hornOrSiren()); // horn in ordinary cars, siren mute in emergency vehicles
  // real Chicago time of day, with preview keys: T cycles, 1–4 = dawn / noon / dusk / night, 0 = live
  const tod = new TimeOfDay({ scene, hemi, sun, sky });
  const winter = new Winter(scene, traffic, city); // (does nothing outside January–February)
  input.on('KeyT', () => tod.cycle());
  input.on('KeyC', () => cycleCamera()); // camera view: helicopter chase ↔ low chase
  input.on('KeyV', () => comic.toggle()); // comic look on / off (moved off C for the camera toggle)
  // F: cycle every look (0 → 1 ink → 2 semi-cel → 3 Filter 3), so all styles can be compared while you drive
  input.on('KeyF', () => {
    const n = comic.cycleFilter();
    hud.toast({ 0: 'FILTER OFF', 1: 'FILTER 1 — INK', 2: 'FILTER 2 — SEMI-CEL', 3: 'FILTER 3 — OUTLINE TIERS' }[n]);
  });
  ['live', 'dawn', 'noon', 'dusk', 'night'].forEach((m, i) => input.on(`Digit${i}`, () => tod.set(m)));
  // roadside pedestrians who step out of the way of traffic (ambient figures, taxi hailers and fares)
  const pedestrians = new Pedestrians({ player, traffic, city });
  city.walkers?.attach({ player, traffic, tod }); // the sidewalk crowd: out round the start, by the hour
  city.tailgate?.attachPedestrians(pedestrians); // tailgate fans sidestep vehicles too
  // game modes: Free Drive ↔ Police Pursuit (M, or the corner button)
  const modes = new ModeManager({ player, traffic, hud, map, scene, camera, city, rig, input, pedestrians });
  // after a Story day's completion card: show the splash launch screen for at least 0.5 s while we
  // swap back to Free Drive in the red car at the usual start spot (the splash hides the swap)
  const returnToFreeDrive = () => {
    const MIN_SPLASH_MS = 500;
    const t0 = performance.now();
    let splash = document.getElementById('loading');
    if (!splash) {
      splash = document.createElement('div');
      splash.id = 'loading';
      const img = document.createElement('img');
      img.src = './splash.webp';
      img.alt = 'Chicago Streets';
      img.width = 1440;
      img.height = 393;
      splash.appendChild(img);
      document.body.appendChild(splash);
    } else {
      splash.classList.remove('done');
    }
    splash.style.zIndex = '100'; // over the HUD and Story screens, like the launch splash
    const hideSplash = () => {
      const wait = Math.max(0, MIN_SPLASH_MS - (performance.now() - t0));
      setTimeout(() => {
        splash.classList.add('done');
        setTimeout(() => splash.remove(), 500); // after the 0.45 s fade-out
      }, wait);
    };
    const place = () => {
      if (modes.id !== 'free') return;
      if (startKerb) player.reset(startKerb.x, startKerb.z, Math.PI);
      else player.placeOnRoad(map, st.Dearborn?.x ?? 0, (st.Washington?.z ?? -140) + 25, Math.PI);
      player.vel.set(0, 0);
    };
    if (modes.id === 'free') { place(); hideSplash(); return; }
    modes.set('free').then((ok) => { if (ok) place(); hideSplash(); }).catch((err) => { console.error('return to free drive failed:', err); hideSplash(); });
  };
  modes.deps.onReturnFreeDrive = returnToFreeDrive;
  // Kids Control: the car drives itself at about 50 mph, and follows a route to a mission target;
  // the player's steering, throttle and brake still take over (K, or the pause menu; saved in settings)
  const kids = new KidsControl({ map, traffic, player, modes, input });
  let kidsOn = loadSettings().kids;
  function setKidsControl(on, announce = true) {
    kidsOn = !!on;
    kids.setEnabled(kidsOn);
    touch.setKidsButtons(kidsOn); // touch devices: large left / brake / right buttons at the bottom
    try { saveSettings({ ...loadSettings(), kids: kidsOn }); } catch { /* private mode: this session only */ }
    if (announce) hud.toast(`KIDS CONTROL ${kidsOn ? 'ON' : 'OFF'}`, 1600);
  }
  kids.setEnabled(kidsOn);
  touch.setKidsButtons(kidsOn);
  input.on('KeyK', () => setKidsControl(!kidsOn));
  // the flotilla's real-time roll runs on a live leg of a mission and in Free Drive, but never during a race
  bridgeLift.canFire = () => modes.onTask && modes.id !== 'race';
  // debug / inspector: __chicago.bridgeLift.trigger('in') runs a wave now, .tuning holds every value
  bridgeLift.avoidOf = () => modes.keepClear;
  // ambient emergency and traffic events: crashes, police chases, a building fire, an ambulance or fire engine on a run,
  // a traffic stop, a medical call, a breakdown, a garbage truck at a dumpster — all atmospheric, none of them scored or tied to a mission
  const ambient = new AmbientEvents({ scene, map, city, traffic, player, effects, modes, pedestrians });
  ambient.sight = sight; // (sites and pack-ups out of shot only: round a corner, never in plain view)
  city.alleyBins.attach(scene, traffic, sight); // the alleys' dumpsters wake into the traffic as the player nears them
  ambient.audio = audio; // the crane-recovery cable snap and metallic car-drop impact
  // the flatbed pipe truck: a loaded flatbed drives the ordinary traffic — lanes, signals and turns — and a hard
  // hit spills its pipes across the road
  const pipeSpill = new PipeSpill({ map, city, traffic });
  modes.deps.pipeSpill = pipeSpill; // (Week 2 Day 3 scripts the flatbed's spill on E 11th St)
  scene.add(pipeSpill.group);
  pipeSpill.audio = audio; // the straps' crack and the pipes' clangs
  modes.raceLightbar = (model, kind, strong) => ambient.lightbar(model, kind, strong); // a street race's squad cars flash like the city's (a roadblock's bar bigger); applied when race is built
  // every dynamic event out in the city right now — the ambient ones, this session's road works, the flatbed's
  // spill, a lifting bridge — as markers for the radar and the ?events panel (event-log.js). The construction
  // sites are permanent scenery and carry no markers.
  const cityEvents = () => {
    const out = ambient.markers();
    for (const s of city.roadWorks?.sites ?? []) out.push({ kind: 'works', x: s.x, z: s.z, street: s.edge.name ?? 'alley' });
    const spill = pipeSpill.marker();
    if (spill) out.push(spill);
    for (const m of bridgeLift.markers()) out.push(m); // every bridge that is warning, lifting or open
    return out;
  };
  const eventPanel = new EventPanel(cityEvents);
  const freeStats = new FreeDriveStats({ map }); // Free Drive's lifetime stats (the Car Selection Screen's stats panel)
  bridgeLift.stats = freeStats; // a jump off the leaves counts as a bridge jump there
  const carSelect = new CarSelect({ modes, input, renderer, freeStats, comic }); // the car screen: pick a car, play its mode
  const storyScreen = new StoryScreen({
    input,
    isDevMode: () => document.documentElement.classList.contains('debug-mode'), // (debug mode: reset / unlock-all actions)
    renderer,
    comic,
  }); // Story Mode: Week 1 & Week 2 day cards, week arrows, vehicle portraits and day locks
  modes.deps.onStoryProgress = () => storyScreen.syncProgress(); // the Day 1 mission saved a day: refresh the cards
  storyScreen.onStartDay = (day) => {
    const modeId = day.mode ?? ({ day1: 'storyDay1', day2: 'storyDay2', day3: 'storyDay3', day4: 'storyDay4', day5: 'storyDay5' })[day.mission] ?? null;
    if (!modeId) return false;
    const label = `COULD NOT START ${day.title.toUpperCase()}`;
    const start = async () => {
      // Replaying while already in this story mode: set() returns early for the same mode, so restart it here.
      if (modes.id === modeId && modes.missions[modeId]) {
        modes.cancelPending();
        modes.mission.stop();
        modes.gps.clear();
        modes.mission.start();
        return true;
      }
      return modes.set(modeId);
    };
    start().then((ok) => {
      if (ok) storyScreen.hide();
      else { storyScreen.setNote(label); hud.toast(label, 2400); }
    }).catch((err) => {
      console.error(`${day.title} start failed:`, err);
      storyScreen.setNote(label);
      hud.toast(label, 2400);
    });
    return true;
  };
  input.on('KeyM', () => { if (storyScreen.open) return; hud.toggleBigMap(false); carSelect.show(); });
  // the big map (north up): Tab, or tap / click the minimap; driving waits while it's open
  input.on('Tab', () => { if (!carSelect.open && !pauseMenu?.open && !storyScreen.open) hud.toggleBigMap(); });
  hud.onBigMap = (open) => {
    input.menu = open;
    syncPause(); // a full-screen menu up: no frames, no sound
    input.intercept = open ? (e) => {
      if (e.code === 'Tab' || e.code === 'Escape') { e.preventDefault(); if (!e.repeat) hud.toggleBigMap(false); return true; }
      return false; // the other shortcuts (time of day, radio …) still work
    } : null;
  };

  // the fire engine at speed mows down lamp posts and traffic-light poles (car.js collide → poles.js)
  player.onPole = (id) => {
    if (!city.poles.smash(id, { x: player.vel.x, z: player.vel.y })) return;
    rig.addShake(0.3);
    if (audio.sfx.eng?.ready) audio.sfx.thud(0.55);
    audio.sfx.clatter();
  };

  // Phones don't reliably say when the viewport settles: an iOS home-screen app launched sideways can start
  // with a portrait-shaped (or stale) viewport and report old sizes in its resize events. So the size is
  // re-read a few times a second and just after any rotation, and if the screen is sideways while the page
  // still thinks it's upright, the viewport tag is re-applied, which makes iOS re-measure. (The chin an iOS
  // home-screen app can leave under a page is seen to in the CSS: html runs on past the screen.)
  let vw = 0, vh = 0, nudged = -1e9;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (!w || !h || (w === vw && h === vh)) return;
    vw = w; vh = h;
    renderer.setSize(w, h);
    comic.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    rig.setViewport(w, h);
  }
  const viewportTag = document.querySelector('meta[name="viewport"]');
  const sideways = () => (screen.orientation?.type ?? '').startsWith('landscape') || Math.abs(window.orientation ?? 0) === 90;
  function settle() {
    resize();
    if (touch.rotate) touch.checkOrientation(); // the ROTATE TO LANDSCAPE card goes by the same sizes
    if (mobile && viewportTag && sideways() && window.innerWidth < window.innerHeight && performance.now() - nudged > 1500) {
      nudged = performance.now();
      const content = viewportTag.content;
      viewportTag.content = `${content} `; // the same settings, re-parsed
      requestAnimationFrame(() => { viewportTag.content = content; requestAnimationFrame(resize); });
    }
  }
  const soon = () => { resize(); setTimeout(settle, 150); setTimeout(settle, 600); };
  window.addEventListener('resize', soon);
  window.addEventListener('orientationchange', soon);
  window.visualViewport?.addEventListener('resize', soon);
  screen.orientation?.addEventListener?.('change', soon);
  resize();
  setTimeout(settle, 300);
  let sizeClock = 0;

  // Shadow frustum follows the camera target, snapped to whole shadow texels (no shimmering). The
  // light-space basis is rebuilt only when time-of-day re-aims the sun / moon.
  const lightFwd = new THREE.Vector3(), lightRight = new THREE.Vector3(), lightUp = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let dirVersion = -1;
  const TEXEL = (SHADOW_HALF * 2) / sun.shadow.mapSize.x;
  const focus = new THREE.Vector3();
  function updateSun() {
    if (dirVersion !== tod.dirVersion) {
      dirVersion = tod.dirVersion;
      lightFwd.copy(tod.lightDir).negate();
      lightRight.crossVectors(lightFwd, UP).normalize();
      lightUp.crossVectors(lightRight, lightFwd).normalize();
    }
    // the shadow box keeps a fixed offset ahead of the car along its heading, whatever its speed: shadow
    // coverage does not change when the car speeds up, brakes or stops
    focus.set(
      player.pos.x + Math.sin(player.heading) * SHADOW_AHEAD,
      player.pos.y,
      player.pos.z + Math.cos(player.heading) * SHADOW_AHEAD,
    );
    // world-space shadow-texel snapping in the light's own fixed basis: no shimmer or edge crawl as the car moves
    const r = Math.round(focus.dot(lightRight) / TEXEL) * TEXEL;
    const u = Math.round(focus.dot(lightUp) / TEXEL) * TEXEL;
    const f = focus.dot(lightFwd);
    focus.copy(lightRight).multiplyScalar(r).addScaledVector(lightUp, u).addScaledVector(lightFwd, f);
    sun.target.position.copy(focus);
    // Light distance and far plane grow as the sun drops, so every caster whose shadow can reach the box stays
    // in front of the shadow camera's near plane: up-sun box reach (HALF / sin e) plus the longest shadow
    // (tallest tower / tan e), measured along the light, plus a margin for receivers down-sun of the focus.
    const sinE = Math.max(0.05, Math.abs(tod.lightDir.y));
    const cosE = Math.sqrt(1 - sinE * sinE), tanE = sinE / Math.max(0.05, cosE);
    const sunDist = SHADOW_HALF / tanE + CASTER_MAX_H / sinE + 20;
    const farPlane = sunDist + SHADOW_HALF / tanE + 200;
    sun.position.copy(focus).addScaledVector(tod.lightDir, sunDist);
    if (Math.abs(sun.shadow.camera.far - farPlane) > 1) {
      sun.shadow.camera.far = farPlane;
      sun.shadow.camera.updateProjectionMatrix();
      setShadowBias();
    }
    sun.target.updateMatrixWorld();
  }

  // If something still hides the car (the L overhead, or towers the camera can't dodge),
  // show the player's yellow x-ray outline instead of cutting through the scene.
  const blockers = [...city.occluders, ...city.overheads];
  const probe = new THREE.Vector3();
  function carHidden() {
    const c = camera.position, p = player.pos;
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    for (const [ox, oy, oz] of [[0, 1.2, 0], [fx * 2.1, 0.9, fz * 2.1], [-fx * 2.1, 0.9, -fz * 2.1]]) {
      probe.set(p.x + ox, p.y + oy, p.z + oz);
      const minX = Math.min(c.x, probe.x), maxX = Math.max(c.x, probe.x), minZ = Math.min(c.z, probe.z), maxZ = Math.max(c.z, probe.z);
      for (const o of blockers) {
        if (o.maxX < minX || o.minX > maxX || o.maxZ < minZ || o.minZ > maxZ) continue;
        if (segmentHitsBox(c.x, c.y, c.z, probe.x, probe.y, probe.z, o)) return true;
      }
    }
    return false;
  }

  // --- main loop -----------------------------------------------------------------------------
  // Simulation runs at a fixed 60 Hz in steps from an accumulator, separate from drawing. Physics,
  // traffic, missions and timers see the same dt on every machine (60 Hz, 120 Hz or a slow phone).
  // A frame is drawn only after at least one step (60 fps on a 60 or 120 Hz screen), and phones and
  // tablets draw at a steady 30 fps at any refresh rate (two steps a frame), which stops the judder of a
  // device that can't hold 60 (frame-pacer.js).
  // A slow frame does at most MAX_STEPS steps and drops the rest of its backlog, so the game slows down
  // briefly instead of jumping ahead.
  const STEP = 1 / 60; // s: one fixed simulation step
  const MAX_FRAME = 0.1; // s: clamp elapsed time so a background-tab switch never teleports objects
  const MAX_STEPS = 5; // fixed steps per rendered frame (83 ms of simulation)
  const RENDER_DT = 0.05; // s: clamp the dt given to camera / HUD / audio smoothing
  const pacer = new FramePacer({ maxFrame: MAX_FRAME, fps: mobile ? 30 : 0 });
  // where a drawn frame's time goes (ms, the worst of each HUD window): the fixed steps, the per-frame work before
  // drawing (camera, culling, HUD, audio), and handing the draw calls to WebGL — the readout shows it in debug mode
  const perf = { sim: 0, prep: 0, draw: 0, calls: 0, shadowCalls: 0, tris: 0, steps: 0 };
  {
    renderer.info.autoReset = false; // (calls and triangles counted over the whole frame: every pass)
    hud.perf = perf;
    // (the readout names a test setup, so a screenshot says which)
    perf.mode = [perfTest && PERF_LABELS[perfTest], ACTIVE.month && MONTH_LABELS[ACTIVE.month - 1]].filter(Boolean).join(' · ');
    // the shadow pass's own share (WebGLRenderer calls it on this same object, inside render)
    const sm = renderer.shadowMap, shadowPass = sm.render.bind(sm), info = renderer.info.render;
    sm.render = (...a) => {
      const c0 = info.calls;
      shadowPass(...a);
      perf.frameShadow += info.calls - c0;
    };
    perf.frameShadow = 0;
  }
  let clock = 0, acc = 0;
  // The hardest hit across this frame's steps, for the crash sound. player.update zeroes player.impact
  // at the start of every step, so on a frame that runs two or more steps an early hit would be gone
  // by the time render() hands the audio its once-a-frame reading.
  let frameImpact = 0;
  let paused = false; // (set by syncPause: no animation frames while a menu is up or the tab is hidden)
  /** Proximity sound for the spot (x, z): easter-egg music, Millennium Park events, patio chatter. */
  function soundLevels(x, z) {
    const levels = city.parkEvents.soundLevels(x, z, city.eggs.soundLevels(x, z));
    levels.chatter = Math.max(levels.chatter ?? 0, city.dining.chatterLevel(x, z)); // patios + Taste of Chicago
    levels.chatterSize = Math.max(levels.chatterSize ?? 0, city.dining.chatterSize(x, z)); // how big that crowd is
    levels.christmas = Math.max(levels.christmas ?? 0, train.carolLevel(x, z)); // the Holiday Train's carols (December)
    return levels;
  }
  /** One fixed 60 Hz simulation step: everything that moves, scores, collides or expires. */
  function simulate(dt) {
    clock += dt;
    signals.update(dt);
    tod.update(dt);
    traffic.update(dt, player);
    city.craneSites.update(dt, player); // approach, lift, snap, drop and reset
    city.parked.step(dt, player); // parked cars: shoved ones drawn where they are, settled ones frozen, near ones woken
    city.alleyBins.step(dt, player); // the alleys' dumpsters: near ones live (knocked about, trash flying), the rest asleep
    touch.update(dt);
    modes.update(dt);
    kids.update(dt);
    ambient.update(dt);
    player.update(dt, input, traffic);
    pedestrians.update(dt); // (after both the traffic and the player have moved this step)
    city.walkers?.update(dt); // the sidewalk crowd: who's out at this hour, everyone's walk, out of the cars' way
    city.tailgate.update(dt, { player, traffic, camera, effects }); // South Lot tailgates: prop scatter, fans, footballs, grill smoke
    bridgeLift.update(dt, player); // the flotilla wave: real-time roll, boats, leaves, the jump
    pipeSpill.update(dt, player); // the flatbed's spilled pipes (live pipes shove the car: before the hit shake below)
    // hit feedback: a Major hit (15 mph or more) shakes the camera hard, a Minor one under 15 mph lightly
    if (player.thump) { rig.addShake(player.thump); player.thump = 0; } // a bridge jump's landing
    if (player.impact >= IMPACT_MAJOR) rig.addShake(Math.min(1.2, 0.3 + (player.impact - IMPACT_MAJOR) * 0.06));
    else if (player.impact >= IMPACT_TOUCH) rig.addShake(0.1);
    const smashed = city.props.update(dt, player);
    // smashed some street furniture: a Bump (the lightest tier — never free, but never the price of a crash)
    if (smashed) { rig.addShake(0.18); audio.sfx.clatter(); player.smashes = (player.smashes ?? 0) + smashed; player.bumps = (player.bumps ?? 0) + smashed; }
    const nb = city.props.bikeHits;
    // a docked rental bike row scattered: a light knock, no speed lost, and one Bump
    if (nb !== bikeHits) { player.bumps = (player.bumps ?? 0) + (nb - bikeHits); bikeHits = nb; audio.sfx.clatter(); }
    // a sanitation stop's (or an alley's) dumpster rammed: a Bump too, with a hollow steel clang
    const binned = ambient.contact(player) + city.alleyBins.contact(player);
    if (binned) { rig.addShake(0.22); audio.sfx.binBang(); player.smashes = (player.smashes ?? 0) + binned; player.bumps = (player.bumps ?? 0) + binned; }
    // a moving-truck stop's side-gap box pile scattered: light boxes, minimal speed loss, no Bump
    const boxed = ambient.boxContact(player);
    if (boxed) audio.sfx.clatter();
    city.poles.update(dt, player); // lamp posts / signal poles the fire engine knocked flying
    // Free Drive stats (only in Free Drive): distance, the crash-free streak, roads, landmarks, bridges,
    // smashed street furniture and the radio station played the longest
    freeStats.update(dt, {
      active: modes.id === 'free',
      player,
      bikeHits: city.props.bikeHits,
      busHits: city.props.busHits,
      radio: audio.music,
    });
    for (const a of city.animated) a.update(dt);
    city.eggs.update(dt, player, tod.hour); // pop-up movie nods appear out of sight and leave once you're far away (the singers stay put; the parade keeps 9 am – 8 pm)
    city.parkEvents.update(dt, { hour: tod.hour, night: tod.night }); // Millennium Park's summer events
    city.popcorn.update(tod.hour); // the popcorn shops' queues come out for business hours only
    winter.update(dt, player, traffic); // January–February: tire tracks in the slush, the plows' beacons
    train.update(dt);
    boats.update(dt, { hour: tod.hour, player: player.pos }); // water taxis keep Chicago hours
    effects.smoke.update(dt);
    effects.sparks.update(dt);
    effects.skids.flush();
    city.glints.update(dt);
  }

  /** Once per drawn frame: camera, culling, HUD, audio mix and the draw. `dt` is the game time the frame's
   *  steps covered (clamped to RENDER_DT for the smoothing); `hudDt` is that time unclamped, for the HUD's
   *  10 / 15 Hz timers, so their rates hold on slow frames too. */
  function render(dt, hudDt = dt) {
    const tPrep = performance.now();
    if ((sizeClock -= dt) <= 0) { sizeClock = 0.25; settle(); } // a viewport that changed without telling us
    updateBeacons(clock); // (beacon blink time comes from the fixed-step simulation clock)
    surfaceTime.value = clock;
    rig.focus = modes.mission?.camFocus?.() ?? null; // a sight to swing round and frame (the tour's photo stop)
    rig.pursuit = modes.pursuit; // a street race's nearest cruiser after you (chase framing; never builds the race)
    rig.update(dt, player);
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    city.meshes?.step(mobile); // the far map squares, a few a frame, as the mesh worker sends them
    drawDistance.update(camera, renderer.domElement.height, scene.fog);
    city.walkers?.cull(camera, drawDistance); // the sidewalk crowd: only the walkers on screen and not behind the buildings are drawn
    cullCrowds(camera, drawDistance); // the event crowds (the market, the parade's kerbs, the festivals): likewise, the far ones in their far build
    city.parked.update(camera, drawDistance); // parked cars: the full model close up, the six-box stand-in down the street, none under a pixel or behind the buildings
    traffic.cull(camera, drawDistance.minAngle, drawDistance.occlusion); // traffic the buildings hide: shadow only; under a pixel: not drawn
    city.props.cull(camera, drawDistance); // street props: only the ones in sight (on screen, not behind the buildings) and over a pixel
    city.tailgate.cull(camera, drawDistance); // tailgate grills, chairs, coolers: same per-instance culling
    city.alleyBins.cull(camera, drawDistance); // the alleys' sleeping dumpsters: likewise
    for (const set of city.propSets) set.cull(camera, drawDistance); // the twin lamps, their pools, the signal lenses: likewise (never cut for size)
    sight.update();
    PaintedWhenSeen.step(renderer, camera); // the landmarks' painted fronts, a few ms a frame, ahead of the car
    updateSun();
    player.xray.visible = carHidden();

    hud.update(hudDt, {
      speed: player.speed,
      x: player.pos.x,
      z: player.pos.z,
      heading: player.heading,
      camYaw: rig.yaw,
      traffic: traffic.cars,
      train: train.positions(),
      boats: [...boats.positions(), ...bridgeLift.boatPositions()], // the river's own boats + the flotilla
      clock: tod.label,
      target: modes.target,
      route: modes.route, // the GPS route line (off for the police, the tour bus and the race)
      routeWidth: modes.routeWidth, // m: the narrowest street on the route
      preview: modes.mission?.preview?.(), // the race's ghosted next checkpoint
      finish: modes.mission?.finishMark?.(), // the race's checkered finish: a faded dot on the maps all race
      blips: modes.mission?.blips?.(), // extra minimap markers (the taxi's waiting fares)
      events: cityEvents(), // the city's own events (crashes, fires, runs, road works …): small marks on the maps
    });
    eventPanel.update(dt, player.pos.x, player.pos.z);
    audio.update(dt, {
      vehicle: MODES[modes.id].car[0],
      speed: player.speed,
      throttle: input.throttleAxis, // analog (touch) or 0 / 1 (keys)
      brake: input.brakeAxis, // (the reverse throttle, backing up)
      vmax: player.phys.maxSpeed + (player.topBoost ?? 0), // (the engine eases off toward the top speed)
      rev: input.revAxis, // the throttle held on a race start line: the engine revs in neutral
      nos: !!player.nos,
      skidding: player.skidding,
      slip: player.slip,
      impact: frameImpact, // (the hardest hit across this frame's steps, not just the last step's)
      siren: !!modes.mission?.siren,
      spraying: !!modes.mission?.spraying,
      paused: input.paused || paused,
      radioOn: audio.music.index >= 0,
      alarm: city.parked.alarmSound(camera), // the loudest parked car's alarm in earshot
      sirens: ambient.sirenSound(camera, dt), // ambient squad cars / ambulances / engines in earshot
    }, soundLevels(player.pos.x, player.pos.z));
    // traffic horns (a jam: traffic.js HONK) — heard close by, or further off when it's in view, panned to the camera
    for (const h of traffic.takeHonks()) {
      const d = Math.hypot(h.x - player.pos.x, h.z - player.pos.z);
      if (d > 55 && !sight.sees(h.x, h.z, { y: h.y })) continue;
      const e = camera.matrixWorld.elements, dx = h.x - e[12], dz = h.z - e[14], dc = Math.hypot(dx, dz) || 1, rl = Math.hypot(e[0], e[2]) || 1;
      audio.sfx.carHorn(d, Math.max(-1, Math.min(1, ((dx * e[0] + dz * e[2]) / (dc * rl)) * 0.85)), h.pitch, h.notes);
    }
    const tDraw = performance.now();
    renderer.info.reset();
    perf.frameShadow = 0;
    comic.render(scene, camera); // (plain renderer.render when the comic filter is off)
    perf.prep = Math.max(perf.prep, tDraw - tPrep);
    perf.draw = Math.max(perf.draw, performance.now() - tDraw);
    perf.calls = Math.max(perf.calls, renderer.info.render.calls);
    perf.shadowCalls = Math.max(perf.shadowCalls, perf.frameShadow);
    perf.tris = Math.max(perf.tris, renderer.info.render.triangles);
    perf.occluded = Math.max(perf.occluded ?? 0, drawDistance.occluded); // (pieces the buildings hid)
  }

  function frame(now) {
    // Elapsed time since the last drawn frame (rounded to whole display refreshes, clamped to MAX_FRAME),
    // or -1: a frame the touch 30 fps lock skips. The accumulator feeds the fixed steps.
    const elapsed = pacer.frame(now);
    if (elapsed < 0) return;
    acc += elapsed;
    const tSim = performance.now();
    let steps = 0;
    frameImpact = 0;
    while (acc >= STEP - 1e-9 && steps < MAX_STEPS) { // (the 1e-9: float noise never costs a step)
      simulate(STEP);
      frameImpact = Math.max(frameImpact, player.impact ?? 0);
      acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0; // drop the leftover backlog after a very slow frame
    if (steps) { perf.sim = Math.max(perf.sim, performance.now() - tSim); perf.steps = Math.max(perf.steps, steps); }
    // Draw only when the game moved, and move the camera by the same game time. Drawing between steps
    // (every other refresh on a 120 Hz screen) would show the camera gliding on round a car that hasn't
    // moved — a judder of the hero car. So a 120 Hz screen draws a steady 60 fps.
    if (!steps) return;
    const simDt = steps * STEP;
    render(Math.min(simDt, RENDER_DT), simDt);
  }
  // the map squares round the start: the splash stays up until they're in (the rest stream in while you play)
  await city.meshes?.near;
  PaintedWhenSeen.step(renderer, camera, true); // (the fronts round the start, behind the splash)
  if (import.meta.env.DEV) city.meshes?.done.then((st) => console.info(`city meshes: start area in ${st.nearMs} ms, all in ${st.doneMs} ms`, st.rings));
  pacer.reset(performance.now()); // first frame starts from now: no catch-up for the loading time
  acc = 0;
  renderer.setAnimationLoop(frame);

  // --- pause: the tab / app is backgrounded, a full-screen menu is up, or the phone is in portrait ----
  // No animation frames and a suspended audio context: the battery goes quiet while nothing is on screen.
  function syncPause() {
    const want = document.hidden || hud.bigOpen || carSelect.open || storyScreen.open || pauseMenu?.open || !!touch.rotate?.classList.contains('show');
    if (want === paused) {
      if (paused) audio.suspend(); // (the engine's own visibility handler may have resumed the context)
      return;
    }
    paused = want;
    if (paused) {
      renderer.setAnimationLoop(null);
      audio.suspend();
    } else {
      pacer.reset(performance.now()); // no catch-up burst on the way back
      acc = 0;
      renderer.setAnimationLoop(frame);
      audio.resume();
    }
  }
  document.addEventListener('visibilitychange', syncPause);
  carSelect.onOpen = syncPause;
  storyScreen.onOpen = syncPause;
  window.addEventListener('resize', syncPause);
  window.addEventListener('orientationchange', syncPause);

  // --- pause menu + settings -------------------------------------------------------------------------
  // debug mode: five taps on the HUD clock turn it on or off (debug-mode.js); its panel sits in the pause menu
  const debugOn = () => document.documentElement.classList.contains('debug-mode');
  const setDebugMode = (on) => {
    document.documentElement.classList.toggle('debug-mode', on);
    hud.debug = on;
    if (on) {
      saveDebug({ on: true });
      hud.toast('DEBUG MODE ON · PAUSE FOR THE PANEL', 2200);
      return;
    }
    // off: everything it set goes back (the perf mode and the month were applied at start: reload for those)
    const reload = !!(ACTIVE.perf || ACTIVE.month);
    saveDebug({ on: false, perf: '', month: 0, filter: null });
    comic.setFilter(defaultFilter);
    if (tod.mode !== 'live') tod.set('live');
    hud.toast('DEBUG MODE OFF', 1600);
    if (reload) location.reload();
  };
  document.documentElement.classList.toggle('debug-mode', ACTIVE.on);
  hud.debug = ACTIVE.on;
  hud.onClockTaps = () => setDebugMode(!debugOn());
  const debugControls = {
    isOn: debugOn,
    realMonth: chicagoDate().month,
    perf: () => perfTest, // (in effect this session)
    setPerf: (m) => { saveDebug({ on: true, perf: m }); location.reload(); },
    tod: () => tod.mode,
    setTod: (m) => tod.set(m),
    month: () => readSaved().month,
    setMonth: (m) => { saveDebug({ on: true, month: m }); location.reload(); },
    filter: () => (comic.enabled ? ({ ink: 1, semi: 2, filter3: 3 }[comic.profile] ?? 3) : 0),
    setFilter: (n) => { comic.setFilter(n); saveDebug({ on: true, filter: n }); },
    exit: () => setDebugMode(false),
  };

  pauseMenu = new PauseMenu({
    input, audio, debug: debugControls,
    onOpen: syncPause,
    getCameraMode: () => camMode,
    onCameraToggle: () => cycleCamera(),
    getKidsControl: () => kidsOn,
    onKidsToggle: () => setKidsControl(!kidsOn, false),
    canRestart: () => !!modes.mission?.active, // Restart shows only inside an active mission, never in Free Drive
    onRestart: () => {
      const mission = modes.mission;
      if (!mission) return;
      if (mission.restart) mission.restart(); else { mission.stop(); mission.start(); } // (race: restart with no DNF)
      rig.snap(player);
    },
    onChangeVehicle: () => { carSelect.show(); }, // the pause menu already dismissed itself; the car screen keeps the game paused
    onStory: () => { storyScreen.show(); }, // (likewise the story screen)
    hasGamepad: () => !!gamepad?.connected, // the Controls page shows the controller's buttons while one is connected
  });
  hud.onPauseClick = () => { if (!carSelect.open && !storyScreen.open && !hud.bigOpen) pauseMenu.show(); };
  const togglePause = () => { if (!carSelect.open && !storyScreen.open && !hud.bigOpen) pauseMenu.toggle(); };
  input.on('KeyP', togglePause); // (P pauses; Esc stays free for the browser's fullscreen exit)
  gamepad = new GamepadControls(input, {
    onCamera: () => { if (!input.menu) cycleCamera(); }, // (other menus keep their own buttons)
    onPause: () => togglePause(),
    onRadio: () => { if (storyScreen.open) storyScreen.gamepadWeek(-1); else if (!input.menu) audio.nextStation(); }, // (L1)
    onMap: () => { if (!carSelect.open && !pauseMenu.open && !storyScreen.open) hud.toggleBigMap(); },
    onKids: () => { if (!input.menu) setKidsControl(!kidsOn); }, // (R3, pressing the right stick: like K)
    isMenuOpen: () => pauseMenu.open || carSelect.open || storyScreen.open,
    phone: () => (input.menu || input.paused ? null : openPhone.current), // (a story message: face buttons close it, the sticks scroll it)
    onPadsChange: () => pauseMenu.padsChanged(), // (a controller came or went: the open pause menu's controls follow)
    onMenuNav: (dx, dy) => {
      if (pauseMenu.open) pauseMenu.gamepadNav(dx, dy);
      else if (carSelect.open) carSelect.gamepadNav(dx, dy);
      else if (storyScreen.open) storyScreen.gamepadNav(dx, dy);
    },
    onMenuConfirm: () => {
      if (pauseMenu.open) pauseMenu.gamepadConfirm();
      else if (carSelect.open) carSelect.gamepadConfirm();
      else if (storyScreen.open) storyScreen.gamepadConfirm();
    },
    onMenuBack: () => {
      if (pauseMenu.open) pauseMenu.gamepadBack();
      else if (carSelect.open) carSelect.gamepadBack();
      else if (storyScreen.open) storyScreen.gamepadBack();
    },
  });

  gamepad.onButton(PAD_BUTTON.R1, () => { if (storyScreen.open) storyScreen.gamepadWeek(1); }); // (driving, R1 is the NOS)

  // Dev handle for debugging / automated checks.
  if (import.meta.env.DEV) window.__chicago = {
    THREE, map, city, player, traffic, train, boats, rig, renderer, input, scene, groundAt, tod, modes, comic, carSelect, storyScreen, freeStats, audio, touch, syncPause, pauseMenu, pedestrians, craneSites: city.craneSites, pipeSpill, bridgeLift, ambient, roadWorks: city.roadWorks, drawDistance, sight, fronts: PaintedWhenSeen, tow: TOW, cycleCamera, setCameraMode, // (tow: police-only pursuit leash — edit it live)
    // 400–500-iteration hazard-isolated dual-bake (legalGpsRoute + outlawDirectRoute) -> Approved Routes List
    bakeRoute: async (startId, turnaroundId, trials) => {
      const [{ bakeDualRoute, BAKER }] = await Promise.all([import('./route-baker.js'), loadApprovedRoutes()]); // (both load on demand)
      const { entry, stats } = bakeDualRoute(map, startId, turnaroundId, { trials: trials ?? BAKER.iterations, city });
      const registered = registerApprovedRoute(entry);
      console.log(`Baked ${entry.id}: ${stats.iterations} iterations per set; legalGpsRoute ${entry.legalGpsRoute.bestCleanTimeSec}s / ${entry.legalGpsRoute.distanceMeters}m (${stats.legalGpsRoute.clean}/${stats.legalGpsRoute.trials} clean), outlawDirectRoute ${entry.outlawDirectRoute.bestCleanTimeSec}s / ${entry.outlawDirectRoute.distanceMeters}m (${stats.outlawDirectRoute.clean}/${stats.outlawDirectRoute.trials} clean)`);
      console.log(formatApprovedRouteEntry(entry));
      return { route: entry, stats, registered };
    },
  };
}
