// park-events.js — Millennium Park and Grant Park through the summer, on the Chicago calendar (preview with
// ?month=6 … 9; each event keeps its hours on the clock shown in the sky):
//   • June & September — the Blues Festival / Jazz Festival: a band playing on the Jay Pritzker Pavilion stage
//     (bobbing in time), dancers on their feet in the red fixed seating, the Great Lawn behind it all picnic
//     blankets with groups of friends on them, and a small pop-up
//     stage by Cloud Gate with its own band and crowd. Near the park you hear the singers' jump-blues band.
//   • July — Taste of Chicago: food tents (the Christkindlmarket huts and tents, minus the wreaths) in two long
//     rows on the deck by Cloud Gate, facing each other across a walkway, with two rows of picnic tables down
//     the walkway between them, people queueing at the hatches, people sitting at the tables, and the chatter.
//   • July — Lollapalooza: a big festival stage in Butler Field, the park block south of Monroe Drive (Columbus
//     to Lake Shore Drive) with LED screens, a band and a packed, bouncing crowd inside steel barriers; Wicker
//     Park Beats pours out of the PA as you drive near.
//   • May – September — summer concerts at the Northerly Island pavilion: a band on the stage under the white
//     tent peaks and a crowd bouncing across the seating fan; drive out along the causeway and you hear them.
//   • August — Movies in the Park at the Pritzker: a big outdoor screen on the stage (blank by day; in the
//     evening it lights up and plays a few low-poly film scenes in turn, a faint projector beam after dark)
//     and a crowd on picnic blankets across the Great Lawn. Near the park, a soft soundtrack.
//   • May – September, by day — a day at the beach on Oak Street, Ohio Street and 12th Street Beaches (beaches.js): towels
//     with sunbathers and people sitting looking out at the lake, striped parasols, coolers and beach balls,
//     people paddling at the water's edge and swimmers out past them inside a line of buoys, lifeguards up in
//     their chairs and, on Oak Street, beach volleyball on the dry sand by the wall. Near it, the crowd's chatter.
// Crowds are instanced (blankets, bodies, heads; standing crowds bounce in the vertex shader with their
// own timing per person); stages are merged vertex-coloured toon; screens are unlit vertex colour. No lights.
// Crowded events are fenced with steel barriers (crowdBarrier) so a car cannot drive through the people.
import * as THREE from 'three';
import { vehicleMaterial, dancerMaterial } from './materials.js';
import { drapeY, groundAt } from './terrain.js';
import { inRing, mulberry32 } from './mapData.js';
import { MONTH, HAIR, OUTFITS, pickSkin, person, merge, dance, stall, frustum, limb } from './easter-eggs.js';
import { PartBuilder, LAMP } from './car.js';
import { SUMMER } from './calendar.js';
import { pavilionStage } from './museum-campus.js';
import { sandY } from './beaches.js';
import { pushGeo } from './street-dining.js';

const BLANKETS = ['#e8505b', '#3fa7d6', '#f2c94c', '#3fae6b', '#f08a4b', '#9b6fd6', '#f4f2ec', '#e85a8a'];
const MOVIE_HOURS = (h) => h >= 19 || h < 0.5; // the film runs from dusk to after midnight
const FEST_HOURS = (h) => h >= 11 && h < 22.5; // festival gates open → curfew
const TASTE_HOURS = (h) => h >= 11 && h < 21;
const PAVILION_HOURS = (h) => h >= 11 && h < 23; // matinée → the encore
const BEACH_HOURS = (h, night) => h >= 9 && h < 21 && night < 0.3; // the summer months' daylight: morning swimmers → sundown
const near = (x, z, cx, cz, r0, r1) => { const d = Math.hypot(x - cx, z - cz); return d >= r1 ? 0 : Math.min(1, (r1 - d) / (r1 - r0)) ** 2; };

export class ParkEvents {
  constructor(ctx) {
    this.ctx = ctx;
    this.clock = 0;
    this.stats = {};
    this.events = []; // { hours, show(on), update?(dt, night, on), sound?(x, z, out, on), on }
    const P = ctx.map.pritzker;
    const tryBuild = (name, fn) => {
      try {
        const e = fn();
        if (e) {
          e.show(false); // nothing on show until the clock says the event is on (no crowd or fence on a paused load)
          this.events.push(e);
          this.stats[name] = e.stats ?? true;
        }
      } catch (err) { console.warn(`park event "${name}" skipped:`, err); }
    };
    if (MONTH === 8 && P) tryBuild('movies', () => this.buildMovieNight(ctx));
    if ((MONTH === 6 || MONTH === 9) && P) tryBuild(MONTH === 6 ? 'bluesFest' : 'jazzFest', () => this.buildMusicFest(ctx, MONTH === 6 ? 'blues' : 'jazz'));
    if (MONTH === 7) {
      tryBuild('taste', () => this.buildTaste(ctx));
      tryBuild('lollapalooza', () => this.buildLolla(ctx));
    }
    const isle = ctx.map.landmarks?.find((l) => l.kind === 'northerly');
    if (SUMMER && isle) tryBuild('pavilion', () => this.buildPavilion(ctx, isle));
    if (SUMMER) for (const F of ctx.beaches ?? []) tryBuild(F.name, () => this.buildBeachDay(ctx, F));
  }

  // --- May – September, by day: a day at the beach (Oak Street, Ohio Street and 12th Street Beaches) ------------------
  buildBeachDay(ctx, F) {
    const oak = /oak/i.test(F.name), rng = mulberry32([...F.name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7171)), group = new THREE.Group();
    group.name = `beach-day-${F.name}`;
    const { rows, m } = F;
    const at = (k, d) => { const [x, z] = F.at(k, d); return { x, z, y: drapeY(x, sandY(d), z) }; };
    const row = (k) => rows[Math.max(0, Math.min(m, Math.round(k)))];
    const inland = (k) => { const r = row(k); return Math.atan2(r.nx, r.nz); }; // local +z toward the wall
    const seaward = (k) => inland(k) + Math.PI; // … toward the water
    const taken = [], free = (p, r) => taken.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > q.r + r);
    const fixed = new PartBuilder(); // the lifeguard chairs, the volleyball courts (one merged mesh)
    const lbox = (X, Y, Z, rot) => (lx, ly, lz, sx, sy, sz, color) => rotBox(fixed, X + lx * Math.cos(rot) + lz * Math.sin(rot), Y + ly, Z - lx * Math.sin(rot) + lz * Math.cos(rot), sx, sy, sz, rot, color);

    // beach volleyball on Oak Street's dry sand along the wall: two courts (16 × 8 m) where the beach is widest
    const players = [];
    if (oak) {
      const wide = rows.map((r, k) => k).filter((k) => rows[k].w >= 38 && k > 4 && k < m - 4).sort((a, b) => rows[b].w - rows[a].w);
      const courts = [];
      for (const k of wide) if (courts.length < 2 && courts.every((c) => Math.abs(c - k) > 8)) courts.push(k);
      for (const k of courts) {
        const r = row(k), c = at(k, r.w - 8.5), rot = inland(k); // (local x along the shore, z in toward the wall)
        taken.push({ x: c.x, z: c.z, r: 10.5 });
        const L = lbox(c.x, c.y, c.z, rot);
        for (const sd of [-1, 1]) L(0, 1.25, sd * 4.6, 0.1, 2.5, 0.1, '#f2f0ea'); // net posts either side, at mid-court
        L(0, 2.52, 0, 0.05, 0.08, 9.2, '#f2f0ea'); // the net: a white top band, a cord along the bottom, the mesh between
        L(0, 1.6, 0, 0.03, 0.03, 9.2, '#3a3b44');
        L(0, 2.06, 0, 0.02, 0.02, 9.2, '#3a3b44');
        for (let lz = -4.4; lz <= 4.41; lz += 0.55) L(0, 2.05, lz, 0.02, 0.9, 0.02, '#3a3b44');
        for (const sd of [-1, 1]) { L(sd * 8, 0.02, 0, 0.08, 0.03, 8, '#2f5fb8'); L(0, 0.02, sd * 4, 16, 0.03, 0.08, '#2f5fb8'); } // the boundary lines
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // two a side, facing the net
          const lx = sx * (2.6 + rng() * 2.6), lz = sz * (1.2 + rng() * 1.6);
          const x = c.x + lx * Math.cos(rot) + lz * Math.sin(rot), z = c.z - lx * Math.sin(rot) + lz * Math.cos(rot);
          players.push({ x, y: c.y, z, rot: rot + (sx > 0 ? -Math.PI / 2 : Math.PI / 2) + (rng() - 0.5) * 0.4 });
        }
        const bx = c.x + 1.2 * Math.cos(rot), bz = c.z - 1.2 * Math.sin(rot); // the ball, mid-rally over the net
        fixed.box(bx, c.y + 3.6, bz, 0.24, 0.24, 0.24, '#f7f3e8');
      }
    }
    // lifeguards up in their white chairs near the water, under a red umbrella
    for (const f of oak ? [0.3, 0.68] : [0.5]) {
      const k = m * f, p = at(k, 6.5), rot = seaward(k), L = lbox(p.x, p.y, p.z, rot), skin = pickSkin(rng);
      taken.push({ x: p.x, z: p.z, r: 3 });
      for (const lx of [-0.55, 0.55]) for (const lz of [-0.45, 0.45]) L(lx, 1.0, lz, 0.12, 2.0, 0.12, '#f4f2ec');
      L(0, 1.95, 0, 1.3, 0.1, 1.05, '#f4f2ec'); // seat
      L(0, 2.4, -0.48, 1.3, 0.8, 0.08, '#f4f2ec'); // back
      L(0, 1.25, 0.62, 1.2, 0.07, 0.3, '#f4f2ec'); // footrest
      for (const y of [0.5, 1.0, 1.5]) L(0, y, -0.5, 1.1, 0.06, 0.06, '#f4f2ec'); // rungs up the back
      L(0, 2.3, -0.08, 0.42, 0.5, 0.26, '#d8343c'); // the lifeguard: red top
      L(0, 2.07, 0.2, 0.38, 0.14, 0.5, '#d8343c'); // red shorts
      L(0, 1.75, 0.46, 0.3, 0.5, 0.12, skin); // legs down to the footrest
      L(0, 2.72, -0.08, 0.26, 0.28, 0.25, skin);
      L(0.5, 2.9, -0.4, 0.06, 2.2, 0.06, '#d9d6cf'); // the umbrella's pole
      pushGeo(fixed, new THREE.ConeGeometry(1.3, 0.5, 8), new THREE.Matrix4().makeTranslation(p.x + 0.5 * Math.cos(rot) - 0.4 * Math.sin(rot), p.y + 4.1, p.z - 0.5 * Math.sin(rot) - 0.4 * Math.cos(rot)), '#d8343c');
    }

    // towels: a loose grid along the shore and up the sand, sunbathers, sitters, parasols, coolers, balls
    const towels = [], lying = [], sitting = [], parasols = [], coolers = [], balls = [];
    const turn = (p, rot, lx, lz) => ({ x: p.x + lx * Math.cos(rot) + lz * Math.sin(rot), z: p.z - lx * Math.sin(rot) + lz * Math.cos(rot) });
    for (let k = 1.5; k < m - 1.5; k += 1.45) {
      const w = F.wAt(k);
      for (let d = 6.5; d < w - 2.5; d += 4.3) {
        if (rng() > (oak ? 0.5 : 0.45)) continue;
        const kk = k + (rng() - 0.5) * 0.6, dd = d + (rng() - 0.5) * 1.8;
        if (dd > F.wAt(kk) - 2.2) continue;
        const p = at(kk, dd);
        if (!free(p, 1.4)) continue;
        taken.push({ x: p.x, z: p.z, r: 1.4 });
        const rot = inland(kk) + (rng() - 0.5) * 0.6, cs = Math.cos(rot), sn = Math.sin(rot);
        towels.push({ ...p, rot });
        const what = rng();
        if (what < 0.5) lying.push({ ...p, rot }); // head up the beach, feet to the water
        else if (what < 0.8) sitting.push({ x: p.x + sn * 0.35, y: p.y, z: p.z + cs * 0.35, rot: rot + Math.PI + (rng() - 0.5) * 0.5 });
        else if (what < 0.9) for (const lx of [-0.27, 0.27]) sitting.push({ x: p.x + cs * lx + sn * 0.35, y: p.y, z: p.z - sn * lx + cs * 0.35, rot: rot + Math.PI + (rng() - 0.5) * 0.4 });
        // (else: an empty towel — they're in the water)
        if (rng() < 0.38) { const q = turn(p, rot, rng() < 0.5 ? -0.95 : 0.95, 0.55); parasols.push({ x: q.x, y: drapeY(q.x, sandY(dd + 0.5), q.z), z: q.z, rot: rng() * 6.28, tx: (rng() - 0.5) * 0.2, tz: (rng() - 0.5) * 0.2 }); }
        if (rng() < 0.14) { const q = turn(p, rot, rng() < 0.5 ? -0.85 : 0.85, -0.5); coolers.push({ x: q.x, y: p.y, z: q.z, rot: rot + (rng() - 0.5) }); }
        if (rng() < 0.05) { const q = turn(p, rot, (rng() - 0.5) * 3, -1.8); balls.push({ x: q.x, y: p.y, z: q.z, rot: 0 }); }
      }
    }
    // at the water's edge: people paddling and standing about looking out; swimmers further out
    const paddlers = [], swimmers = [];
    for (let k = 1; k < m - 1; k += 0.9) {
      if (rng() < 0.3) {
        const n = 1 + Math.floor(rng() * 3), d0 = -2.4 + rng() * 5;
        for (let i = 0; i < n; i++) { const p = at(k + (rng() - 0.5) * 0.5, d0 + (rng() - 0.5) * 1.2); if (free(p, 0.4)) paddlers.push({ ...p, rot: seaward(k) + (rng() - 0.5) * 1.6 }); }
      }
      if (rng() < 0.2) { const [x, z] = F.at(k + (rng() - 0.5) * 0.6, -5 - rng() * 11); swimmers.push({ x, y: -6.42, z, rot: rng() * 6.28 }); }
    }
    // the swimming area's line of buoys
    const buoys = [];
    for (let k = m * 0.08; k < m * 0.92; k += 2) { const [x, z] = F.at(k, -21); buoys.push({ x, y: -5.05, z, rot: 0 }); }
    for (const list of [towels, lying, sitting, parasols]) while (list.length > (oak ? 170 : 110)) list.splice(Math.floor(rng() * list.length), 1); // (phones: a few hundred people a beach)

    // --- the instanced pieces -----------------------------------------------------------------------------------
    const mat = vehicleMaterial(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3(), c = new THREE.Color(), e = new THREE.Euler();
    const instanced = (geo, list, color, { shadow = false, tilt = false } = {}) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        if (tilt) q.setFromEuler(e.set(it.tx, it.rot, it.tz, 'YXZ')); else q.setFromAxisAngle(up, it.rot);
        im.setMatrixAt(i, m4.compose(p3.set(it.x, it.y, it.z), q, one));
        const col = typeof color === 'function' ? color(it, i) : color;
        if (col) im.setColorAt(i, c.set(col));
      });
      finishInstanced(im, shadow);
      group.add(im);
      return im;
    };
    const TOWELS = ['#e8505b', '#3fa7d6', '#f2c94c', '#3fae6b', '#f08a4b', '#9b6fd6', '#f4f2ec', '#e85a8a', '#2ec4b6', '#ff9f1c'];
    const SWIM = ['#e8505b', '#3fa7d6', '#f2c94c', '#2a2f3c', '#3fae6b', '#f08a4b', '#9b6fd6', '#e85a8a', '#1f3f6e', '#f4f2ec'];
    const pickOf = (arr) => () => arr[Math.floor(rng() * arr.length)];
    instanced(boxGeo([[0, 0.015, 0, 0.95, 0.03, 1.85]]), towels, pickOf(TOWELS));
    // sunbathers on their backs (head up the beach): skin, and a swimsuit over the hips
    instanced(boxGeo([[0, 0.1, -0.5, 0.34, 0.14, 0.8], [0, 0.12, 0.32, 0.42, 0.18, 0.56], [0.28, 0.09, 0.3, 0.11, 0.11, 0.6], [-0.28, 0.09, 0.3, 0.11, 0.11, 0.6], [0, 0.15, 0.78, 0.24, 0.22, 0.27]]), lying, () => pickSkin(rng));
    instanced(boxGeo([[0, 0.12, -0.02, 0.4, 0.19, 0.32]]), lying, pickOf(SWIM));
    // people sitting on their towels, looking out at the lake
    instanced(sittingBody(), sitting, pickOf(SWIM));
    instanced(sittingHead(), sitting, () => pickSkin(rng));
    // striped parasols: a white pole, the canopy in two sets of wedges (coloured / white)
    const wedges = (start) => { const pb = new PartBuilder(); for (let i = 0; i < 4; i++) pushGeo(pb, new THREE.ConeGeometry(1.3, 0.5, 2, 1, true, start + (i * Math.PI) / 2, Math.PI / 4), new THREE.Matrix4().makeTranslation(0, 2.35, 0), '#ffffff'); return pb.build().geometry; };
    instanced(boxGeo([[0, 1.1, 0, 0.05, 2.3, 0.05]]), parasols, '#e9e6de', { tilt: true });
    instanced(wedges(0), parasols, pickOf(['#e8505b', '#3fa7d6', '#f2c94c', '#3fae6b', '#f08a4b', '#1f3f6e']), { tilt: true, shadow: true });
    instanced(wedges(Math.PI / 4), parasols, '#f7f4ec', { tilt: true, shadow: true });
    instanced(boxGeo([[0, 0.2, 0, 0.55, 0.36, 0.36]]), coolers, pickOf(['#d8343c', '#2f6fd0', '#3fae6b', '#f2c94c']));
    instanced(boxGeo([[0, 0.42, 0, 0.58, 0.07, 0.39]]), coolers, '#f4f2ec');
    { const pb = new PartBuilder(); pushGeo(pb, new THREE.IcosahedronGeometry(0.22, 1), new THREE.Matrix4().makeTranslation(0, 0.22, 0), '#ffffff'); instanced(pb.build().geometry, balls, pickOf(['#e8505b', '#f2c94c', '#3fa7d6'])); }
    { const pb = new PartBuilder(); pushGeo(pb, new THREE.IcosahedronGeometry(0.3, 0), new THREE.Matrix4(), '#ffffff'); instanced(pb.build().geometry, buoys, (it, i) => (i % 2 ? '#f4f2ec' : '#ff7a1a')); }
    const fixedMesh = new THREE.Mesh(fixed.build().geometry, mat);
    fixedMesh.castShadow = true;
    fixedMesh.receiveShadow = true;
    group.add(fixedMesh);
    // the standing ones bob about a little (the dancer shader): paddlers, swimmers (only their heads and shoulders
    // above the water), and the volleyball players on their toes
    for (const [spots, o] of [[paddlers, { bounce: 0.025, sway: 0.05, freq: 0.45, armsUp: 0.08 }], [swimmers, { bounce: 0.07, sway: 0.05, freq: 0.4, armsUp: 0.3 }], [players, { bounce: 0.14, sway: 0.12, freq: 0.9, armsUp: 0.5 }]]) {
      if (spots.length) group.add(...standingCrowd(spots, rng, o).meshes);
    }
    (ctx.dynamic ??= []).push(group);
    const people = lying.length + sitting.length + paddlers.length + swimmers.length + players.length + (oak ? 2 : 1);
    const ears = rows.filter((_, k) => k % 3 === 0); // (the chatter: the nearest of every third sample)
    return {
      hours: BEACH_HOURS,
      stats: { towels: towels.length, parasols: parasols.length, people },
      show(on) { group.visible = on; },
      sound(x, z, out, on) {
        if (!on) return;
        let d = Infinity;
        for (const r of ears) d = Math.min(d, Math.hypot(r.x - x, r.z - z));
        if (d < 110) out.chatter = Math.max(out.chatter, 0.75 * Math.min(1, (110 - d) / 85) ** 2); // (full by 25 m off the sand)
        out.chatterSize = Math.max(out.chatterSize, 0.55 * Math.min(1, (110 - d) / 85)); // a beachful, not a packed plaza
      },
    };
  }

  // --- May – September: concerts at the Northerly Island pavilion -------------------------------------------------
  buildPavilion(ctx, isle) {
    const rng = mulberry32(512), st = pavilionStage(isle), group = new THREE.Group();
    group.name = 'pavilion-concert';
    // the band on the deck, facing the seats (+x): built facing +z, turned a quarter
    const band = new PartBuilder();
    [['drums', 0, -4.5], ['bass', 6, -1.5], ['keys', -6.5, -2], ['guitar', 3.5, 2], ['guitar', -3, 2.2], ['singer', 0, 4.5]]
      .forEach(([role, x, z], i) => musician(band, role, x, z, i + 2, rng, false, { bounce: 0.14, freq: 1.05 }));
    const bandMesh = dancerMesh(band);
    bandMesh.position.set(st.x - 1, drapeY(st.x, st.deck, st.z), st.z);
    bandMesh.rotation.y = Math.PI / 2;
    group.add(bandMesh);
    // the crowd: the pit in front of the stage, then standing along the seating terraces
    const spots = [];
    for (let r = 11; r < 55; r += 1.7) {
      const k = Math.round((r - 22) / 5), y = r < 19.6 ? 0.35 : 0.35 + Math.max(0, k) * 0.32;
      const n = Math.floor((r * Math.PI * 0.8) / 1.5);
      for (let i = 0; i < n; i++) {
        if (rng() < (r < 20 ? 0.15 : 0.62)) continue;
        const a = -Math.PI * 0.4 + ((i + 0.5) / n) * Math.PI * 0.8, x = st.x + Math.cos(a) * r, z = st.z + Math.sin(a) * r;
        spots.push({ x, y: drapeY(x, y, z), z, rot: Math.atan2(st.x - x, st.z - z) + (rng() - 0.5) * 0.4 });
      }
    }
    while (spots.length > 380) spots.splice(Math.floor(rng() * spots.length), 1); // (phones: keep it a few hundred)
    const crowd = standingCrowd(spots, rng, { bounce: 0.15, sway: 0.1, freq: 1.05, armsUp: 0.4 });
    group.add(...crowd.meshes);
    (ctx.dynamic ??= []).push(group);
    return {
      hours: PAVILION_HOURS,
      stats: { crowd: spots.length },
      show(on) { bandMesh.visible = on; crowd.show(on); },
      sound(x, z, out, on) { if (on) out.lolla = Math.max(out.lolla, near(x, z, st.x + 25, st.z, 60, 300)); }, // the PA carries over the water
    };
  }

  // --- shared pieces ----------------------------------------------------------------------------------------
  /**
   * People sitting on picnic blankets across the Pritzker's Great Lawn, facing the stage, `group` to 4 on each;
   * `dayShare` of them first.
   */
  blanketCrowd(P, rng, { dayShare = 0.25, zFrom = P.lawnZ0 + 3, group = 1 } = {}) {
    const spots = [];
    for (let z = zFrom; z < P.ZC + P.RB - 8; z += 5.1) for (let x = P.cx - P.W; x <= P.cx + P.W; x += 5.4) {
      const px = x + (rng() - 0.5) * 1.6, pz = z + (rng() - 0.5) * 1.4;
      if (!inRing(px, pz, P.lawn) || !inRing(px + 1.3, pz, P.lawn) || !inRing(px - 1.3, pz, P.lawn) || rng() < 0.12) continue;
      spots.push({ x: px, z: pz, day: rng() < dayShare, rot: Math.PI + (rng() - 0.5) * 0.5 });
    }
    spots.sort((a, b) => (b.day ? 1 : 0) - (a.day ? 1 : 0));
    const blanketGeo = boxGeo([[0, 0.02, 0, 2.0, 0.04, 1.6]]);
    const torso = sittingBody(), headGeo = sittingHead();
    const mat = vehicleMaterial();
    const blankets = new THREE.InstancedMesh(blanketGeo, mat, spots.length), people = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3(), c = new THREE.Color();
    let day = [0, 0];
    spots.forEach((s, i) => {
      const y = drapeY(s.x, P.y0 + 0.07, s.z);
      blankets.setMatrixAt(i, m4.compose(p3.set(s.x, y, s.z), q.setFromAxisAngle(up, s.rot), one));
      blankets.setColorAt(i, c.set(BLANKETS[Math.floor(rng() * BLANKETS.length)]));
      const n = group + Math.floor(rng() * (5 - group)), cs = Math.cos(s.rot), sn = Math.sin(s.rot);
      for (let k = 0; k < n; k++) {
        const lx = (k - (n - 1) / 2) * 0.55 + (rng() - 0.5) * 0.1, lz = -0.2 + (rng() - 0.5) * 0.3;
        people.push({ x: s.x + lx * cs + lz * sn, y: y + 0.04, z: s.z - lx * sn + lz * cs, rot: s.rot + (rng() - 0.5) * 0.4 });
      }
      if (s.day) day = [i + 1, people.length];
    });
    const bodies = new THREE.InstancedMesh(torso, mat, people.length), heads = new THREE.InstancedMesh(headGeo, mat, people.length);
    people.forEach((p, i) => {
      m4.compose(p3.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), one);
      bodies.setMatrixAt(i, m4);
      heads.setMatrixAt(i, m4);
      bodies.setColorAt(i, c.set(OUTFITS[Math.floor(rng() * OUTFITS.length)]));
      heads.setColorAt(i, c.set(pickSkin(rng)));
    });
    const meshes = [blankets, bodies, heads];
    for (const m of meshes) finishInstanced(m, false);
    return {
      meshes, n: [spots.length, people.length],
      /** all: everyone; otherwise just the daytime picnickers. */
      show(all) { const [b, p] = all ? [spots.length, people.length] : day; blankets.count = b; bodies.count = heads.count = p; },
    };
  }

  // --- August: Movies in the Park ----------------------------------------------------------------------------
  buildMovieNight(ctx) {
    const P = ctx.map.pritzker, rng = mulberry32(808);
    const group = new THREE.Group();
    group.name = 'movies-in-the-park';
    // the screen: a dark frame on two truss legs, standing on the stage in front of the proscenium
    const SW = 22, SH = 10, sx = P.cx, sz = P.FZ + 2.5, base = P.y0 + 3.2;
    const frame = new PartBuilder();
    frame.box(0, 0, 0, SW + 0.8, SH + 0.8, 0.3, '#1d1e24');
    for (const s of [-1, 1]) frame.box(s * (SW / 2 - 1.5), -(base - P.y0 - 1.75) / 2 - SH / 2 - 0.2, -0.5, 0.35, base - P.y0 - 1.75 + 0.4, 0.35, '#3a3b44');
    const fm = new THREE.Mesh(frame.build().geometry, vehicleMaterial());
    fm.position.set(sx, drapeY(sx, base + SH / 2, sz), sz); // the screen's centre
    fm.castShadow = true;
    group.add(fm);
    // the picture: a blank screen surface + film scenes, unlit vertex colour (brightness set per frame)
    const picMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const surf = new THREE.Mesh(quads([[[-SW / 2, -SH / 2, SW / 2, SH / 2], '#ffffff']]), new THREE.MeshBasicMaterial({ color: '#c9ccd6' }));
    surf.position.set(0, 0, 0.17);
    fm.add(surf);
    const scenes = movieScenes(SW, SH).map((g) => { const m = new THREE.Mesh(g, picMat); m.position.z = 0.19; m.visible = false; fm.add(m); return m; });
    // a faint projector beam from the back of the lawn after dark
    const bz = P.ZC + P.RB * 0.55, by = P.y0 + 4.5, sy = fm.position.y;
    const corners = [[-SW / 2, -SH / 2], [SW / 2, -SH / 2], [SW / 2, SH / 2], [-SW / 2, SH / 2]].map(([x, y]) => [sx + x, sy + y, sz + 0.3]);
    const apex = [sx, drapeY(sx, by, bz), bz], tri = [];
    for (let i = 0; i < 4; i++) tri.push(...apex, ...corners[i], ...corners[(i + 1) % 4]);
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#fff3d0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.visible = false;
    group.add(beam);
    const crowd = this.blanketCrowd(P, rng);
    const fence = crowdBarrier(ctx, P.lawn, (x, z) => drapeY(x, P.y0 + 0.06, z)); // barriers round the Great Lawn
    group.add(...crowd.meshes, fence.mesh);
    (ctx.dynamic ??= []).push(group);
    let scene = 0, swap = 0;
    return {
      hours: MOVIE_HOURS,
      stats: { blankets: crowd.n[0], people: crowd.n[1], barriers: fence.panels },
      show(on) { crowd.show(on); fence.show(on); scenes.forEach((s, i) => { s.visible = on && i === scene; }); },
      update(dt, night, on) {
        if (on) {
          picMat.color.setScalar(0.8 + 0.35 * night); // the picture glows brighter as it gets dark
          if ((swap -= dt) <= 0) { swap = 8; scene = (scene + 1) % scenes.length; scenes.forEach((s, i) => { s.visible = i === scene; }); }
        }
        beam.visible = on && night > 0.25;
        beam.material.opacity = 0.07 * Math.min(1, (night - 0.25) / 0.4);
      },
      sound(x, z, out, on) { if (on) out.movie = Math.max(out.movie, near(x, z, P.cx, P.ZC, 70, 260)); },
    };
  }

  // --- June / September: Blues / Jazz Festival ----------------------------------------------------------------
  buildMusicFest(ctx, kind) {
    const { map } = ctx, P = map.pritzker, rng = mulberry32(kind === 'blues' ? 606 : 909);
    const group = new THREE.Group();
    group.name = `${kind}-festival`;
    const jazz = kind === 'jazz';
    // the band on the Pritzker stage, facing the lawn (+z), bobbing in time (stage-local: z from the proscenium)
    const band = new PartBuilder(), stageY = P.y0 + 1.75;
    const lineup = jazz
      ? [['drums', 0, 4], ['bass', 6, 6.5], ['keys', -7, 5.5], ['sax', 3, 9.5], ['trumpet', -3, 9.5], ['singer', 0, 11.5]]
      : [['drums', 0, 4], ['bass', 6.5, 6.5], ['keys', -7.5, 5.5], ['guitar', -3.5, 9], ['harp', 3.5, 9], ['singer', 0, 11.5]];
    lineup.forEach(([role, x, z], i) => musician(band, role, x, z, i, rng, jazz));
    const bandMesh = dancerMesh(band);
    bandMesh.position.set(P.cx, drapeY(P.cx, stageY, P.FZ), P.FZ);
    group.add(bandMesh);
    // the dancers fill the fixed seating: packed into the pit at the foot of the stage, up out of their seats
    // along every row (thinning toward the back) and a few in the aisles. The lawn is all picnic blankets.
    const lawn = this.blanketCrowd(P, rng, { dayShare: 1, group: 2 });
    const S = P.seats, front = [];
    const stand = (x, y, z) => front.push({ x, y: drapeY(x, y, z), z, rot: Math.PI + (rng() - 0.5) * 0.5 });
    for (let z = S.pit.z0; z <= S.pit.z1; z += 1.05) for (let x = S.x0 + 0.7; x <= S.x1 - 0.7; x += 1.0) {
      if (rng() < 0.15) continue;
      stand(x + (rng() - 0.5) * 0.45, S.pit.y, z + (rng() - 0.5) * 0.35);
    }
    S.rows.forEach((row, i) => {
      const fill = 0.5 - (0.32 * i) / S.rows.length;
      for (const [a, b] of S.sections) for (let x = a + 0.4; x <= b - 0.4; x += 0.8) if (rng() < fill) stand(x + (rng() - 0.5) * 0.2, row.y, row.z + (rng() - 0.5) * 0.15);
      for (const x of S.aisles) if (rng() < 0.15) stand(x + (rng() - 0.5) * 0.4, row.y, row.z + 0.6);
    });
    while (front.length > 420) front.splice(Math.floor(rng() * front.length), 1); // (phones: keep it a few hundred)
    const dancers = standingCrowd(front, rng, { bounce: jazz ? 0.09 : 0.13, sway: 0.1, freq: jazz ? 0.85 : 0.95 });
    const fence = crowdBarrier(ctx, P.lawn, (x, z) => drapeY(x, P.y0 + 0.06, z)); // the Great Lawn fenced off
    group.add(...lawn.meshes, ...dancers.meshes, fence.mesh);
    // the pop-up stage by Cloud Gate, its band and crowd
    const pop = popUpStage(ctx, rng, jazz);
    if (pop) group.add(...pop.meshes);
    (ctx.dynamic ??= []).push(group);
    const bean = map.landmarks.find((l) => l.kind === 'bean');
    return {
      hours: FEST_HOURS,
      stats: { lawn: lawn.n[1], dancers: front.length, popUp: pop ? pop.n : 0, barriers: fence.panels },
      show(on) { lawn.show(on); bandMesh.visible = on; dancers.show(on); fence.show(on); pop?.show(on); },
      sound(x, z, out, on) { // the singers' jump-blues shuffle drifting over the park
        if (!on) return;
        out.singers = Math.max(out.singers, near(x, z, P.cx, P.ZC, 70, 260), bean ? near(x, z, bean.x, bean.z, 40, 180) : 0);
      },
    };
  }

  // --- July: Taste of Chicago --------------------------------------------------------------------------------
  buildTaste(ctx) {
    const { map, surface, world } = ctx;
    if (!map.landmarks.some((l) => l.kind === 'bean')) return null;
    const rng = mulberry32(707);
    // all on the deck by Cloud Gate (the chrome Chicago dog at 247, 340), on one level: two long rows of food
    // stalls facing each other, and two rows of picnic tables down the walkway between them. Nothing on the
    // lower levels.
    const CX = 282.5, CZ = 348; // the layout's centre, on the middle of the lawn (268–298 × 306–388)
    const X0 = 265, X1 = 300.5, Z0 = 310, Z1 = 384.5; // the barrier rectangle
    const ROW_W = 271.5, ROW_E = 293.5, RZ0 = 314, RZ1 = 380; // the two rows, facing each other
    const h0 = surface.heightAt(CX, CZ), y0 = groundAt(CX, CZ) + h0;
    const flat = (x, z) => Math.abs(surface.heightAt(x, z) - h0) < 0.05 && !world.hits(x, z, 0.5);
    const fits = (x, z) => [[0, 0], [-2.2, -1.7], [2.2, -1.7], [-2.2, 1.9], [2.2, 1.9]].every(([a, b]) => flat(x + a, z + b));
    const tents = [], pb = new PartBuilder();
    const add = (x, z, rot) => { if (fits(x, z)) tents.push({ x, z, rot }); };
    for (let z = RZ0; z <= RZ1; z += 6.4) { add(ROW_W, z, Math.PI / 2); add(ROW_E, z, -Math.PI / 2); } // the two rows face into the walkway
    if (!tents.length) return null;
    const SIGNS = ['#e8505b', '#f2c94c', '#3fa7d6', '#3fae6b', '#f08a4b', '#9b6fd6'];
    for (const t of tents) {
      const st = stall(rng() < 0.55 ? 'tent' : 'hut', rng, { wreath: false });
      st.box(0, 3.05, 1.62, 2.6, 0.5, 0.08, SIGNS[Math.floor(rng() * SIGNS.length)]); // the food stand's sign
      merge(pb, st, t.x - CX, groundAt(t.x, t.z) + h0 - y0, t.z - CZ, t.rot);
      const c = Math.cos(t.rot), s = Math.sin(t.rot);
      world.addPolygon([[-2.3, -1.6], [2.3, -1.6], [2.3, 2.0], [-2.3, 2.0]].map(([a, b]) => [t.x + a * c + b * s, t.z - a * s + b * c]));
    }
    // the seating: two rows of picnic tables down the walkway between the stalls (long side along z, a bench
    // either side), clear of the queues at the hatches
    const tables = [];
    for (const x of [279.5, 285.7]) for (let z = 317; z <= 375; z += 3.2) {
      if (!flat(x, z)) continue;
      tables.push({ x, z, rot: Math.PI / 2 });
    }
    for (const t of tables) {
      picnicTable(pb, t.x - CX, groundAt(t.x, t.z) + h0 - y0, t.z - CZ, t.rot);
      world.addCircle(t.x, t.z, 1.1);
    }
    const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    m.position.set(CX, y0, CZ);
    m.castShadow = m.receiveShadow = true;
    m.name = 'taste-of-chicago';
    // people at the hatches, queueing in the court in front of each stall
    const spots = [];
    for (const t of tents) {
      const c = Math.cos(t.rot), s = Math.sin(t.rot), n = 1 + Math.floor(rng() * 4);
      for (let k = 0; k < n; k++) {
        const a = (rng() - 0.5) * 3.6, b = 2.6 + k * 0.75 + rng() * 0.4, px = t.x + a * c + b * s, pz = t.z - a * s + b * c;
        if (world.hits(px, pz, 0.3)) continue;
        spots.push({ x: px, y: groundAt(px, pz) + surface.heightAt(px, pz), z: pz, rot: t.rot + Math.PI + (rng() - 0.5) * 0.6 });
      }
    }
    const people = standingCrowd(spots, rng, { bounce: 0.035, sway: 0.05, freq: 0.75, armsUp: 0 });
    // people sitting at the tables, two to a bench
    const laps = [];
    for (const t of tables) {
      const c = Math.cos(t.rot), s = Math.sin(t.rot);
      for (const b of [-1, 1]) for (const k of [-1, 1]) {
        if (rng() < 0.15) continue; // an empty seat here and there
        const x = t.x + k * 0.55 * c + b * 0.68 * s, z = t.z - k * 0.55 * s + b * 0.68 * c;
        laps.push({ x, y: groundAt(x, z) + surface.heightAt(x, z), z, rot: t.rot + (b > 0 ? Math.PI : 0) });
      }
    }
    const seated = seatedCrowd(laps, rng);
    // the barrier rectangle round the stalls and their queues. It is all on one level, so there is no ramp
    // or step for a car to drive in over.
    const fx0 = X0, fx1 = X1, fz0 = Z0, fz1 = Z1, ring = [];
    const side = (ax, az, bx, bz) => {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 4.5));
      for (let i = 0; i < n; i++) ring.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
    };
    side(fx0, fz0, fx1, fz0);
    side(fx1, fz0, fx1, fz1);
    side(fx1, fz1, fx0, fz1);
    side(fx0, fz1, fx0, fz0);
    const fence = crowdBarrier(ctx, ring, (x, z) => groundAt(x, z) + surface.heightAt(x, z));
    const group = new THREE.Group();
    group.name = 'taste-of-chicago-event';
    group.add(m, ...people.meshes, ...seated.meshes, fence.mesh);
    (ctx.dynamic ??= []).push(group);
    return {
      hours: TASTE_HOURS,
      stats: { tents: tents.length, visitors: spots.length, tables: tables.length, seated: laps.length, barriers: fence.panels },
      show(on) { people.show(on); seated.show(on); fence.show(on); },
      sound(x, z, out, on) {
        if (!on) return;
        out.chatter = Math.max(out.chatter, 0.6 * near(x, z, CX, CZ, 30, 120));
        if (out.chatter > 0.01) out.chatterSize = Math.max(out.chatterSize, 1); // the biggest crowd of the year
      },
    };
  }

  // --- July: Lollapalooza ------------------------------------------------------------------------------------
  buildLolla(ctx) {
    const { world, surface } = ctx;
    const rng = mulberry32(1991);
    // Butler Field, the park block a block south of Maggie Daley Park (Columbus Dr → Lake Shore Dr, Monroe →
    // Jackson): the stage stands at the field's south end facing north up the lawns, as far south as it fits
    // clear of the buildings
    const X0 = 470, X1 = 716, Z0 = 556, Z1 = 808;
    const open = (x, z) => !world.hits(x, z, 1.2) && surface.heightAt(x, z) > -0.5;
    let stage = null;
    for (let z = Z1 - 12; z > Z0 + 120 && !stage; z -= 4) {
      for (const x of [600, 590, 610, 580, 620, 570, 630, 560, 640, 550, 650]) {
        const fp = [];
        for (let a = -18; a <= 18; a += 3) for (let b = -8; b <= 8; b += 4) fp.push([x + a, z + b]);
        if (fp.every(([px, pz]) => open(px, pz))) { stage = { x, z }; break; }
      }
    }
    if (!stage) return null;
    const { x: SX, z: SZ } = stage, sy = groundAt(SX, SZ) + Math.max(0, surface.heightAt(SX, SZ));
    // the stage, built facing +z and turned to face north (−z): deck, back wall, roof on truss towers,
    // speaker stacks, a row of lamps along the roof edge (they glow after dark)
    const pb = new PartBuilder(), W = 34, D = 14, ROOF = 15;
    pb.box(0, 1.0, 0, W, 2.0, D, '#2a2b32');
    pb.box(0, 2.05, 0.5, W - 1, 0.1, D - 2, '#3a3b44');
    pb.box(0, 8, -D / 2 + 0.3, W, 12, 0.6, '#16171c');
    pb.box(0, ROOF, -0.5, W + 4, 0.9, D + 2, '#2f3138');
    for (const tx of [-W / 2 - 1, W / 2 + 1]) for (const tz of [-D / 2, D / 2]) {
      pb.box(tx, ROOF / 2, tz, 1.0, ROOF, 1.0, '#9aa1ad');
      for (let y = 2; y < ROOF; y += 2.5) pb.box(tx, y, tz, 1.15, 0.12, 1.15, '#c9ced8');
    }
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) pb.box(s * (W / 2 - 1.6), 3.1 + k * 1.6, D / 2 - 1.2, 2.4, 1.5, 1.6, '#1a1b20'); // PA stacks
      pb.box(s * (W / 2 + 6), 7.5, D / 2 - 3, 9, 7, 0.6, '#16171c'); // LED screen housings
      pb.box(s * (W / 2 + 6), 2.0, D / 2 - 3, 0.6, 4, 0.6, '#9aa1ad');
    }
    const LIGHTS = ['#ff4fd8', '#3fe0ff', '#ffe14a', '#7cff6a'];
    for (let k = 0; k < 14; k++) pb.box(-W / 2 + 2 + k * ((W - 4) / 13), ROOF - 0.7, D / 2 + 0.6, 0.5, 0.45, 0.5, LIGHTS[k % 4], LAMP.sign);
    const stageMesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    stageMesh.position.set(SX, sy, SZ);
    stageMesh.rotation.y = Math.PI; // facing north, up the lawn
    stageMesh.castShadow = stageMesh.receiveShadow = true;
    stageMesh.name = 'lolla-stage';
    world.addBox(SX - W / 2 - 1.5, SZ - D / 2, SX + W / 2 + 1.5, SZ + D / 2);
    // the LED screens (6×4 panels each side) and the backdrop strips: unlit vertex colour, flipping colour on the beat
    const ledList = [];
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      const x0 = s * (W / 2 + 6) - 4.2 + i * 1.4, y = 4.3 + j * 1.6;
      ledList.push([[x0, y, x0 + 1.35, y + 1.55], LIGHTS[(i + j) % 4]]);
    }
    const screenQuads = ledList.length;
    for (let i = 0; i < 10; i++) ledList.push([[-W / 2 + 4 + i * 2.6, 3.5, -W / 2 + 6.5 + i * 2.6, 13], LIGHTS[i % 4]]); // the backdrop
    const ledGeo = quads(ledList), pos = ledGeo.getAttribute('position');
    for (let v = 0; v < pos.count; v++) pos.setZ(v, v < screenQuads * 6 ? D / 2 - 2.65 : -D / 2 + 0.65);
    const led = new THREE.Mesh(ledGeo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    stageMesh.add(led);
    // the band, bouncing (stage-local, facing +z)
    const band = new PartBuilder();
    [['drums', 0, -3], ['guitar', -7, 1], ['bass', 7, 1], ['singer', 0, 3.5], ['keys', -12, -1]].forEach(([role, x, z], i) => musician(band, role, x, z, i, rng, false, { bounce: 0.2, freq: 1.05 }));
    const bandMesh = dancerMesh(band);
    bandMesh.position.y = 2.1;
    stageMesh.add(bandMesh);
    // the crowd: packed in a fan up the lawn in front of the stage (north of it), bouncing
    const spots = [];
    for (let d = 5; d < 88; d += 1.75) { // (~1000 people: a packed field without a phone-melting vertex count)
      const half = 15 + d * 0.42;
      for (let a = -half; a <= half; a += 1.65) {
        const px = SX + a + (rng() - 0.5) * 0.8, pz = SZ - D / 2 - d + (rng() - 0.5) * 0.7;
        if (px < X0 || px > X1 || pz < Z0 || rng() < 0.12 + d * 0.004 || world.hits(px, pz, 0.35)) continue;
        spots.push({ x: px, y: groundAt(px, pz) + Math.max(0, surface.heightAt(px, pz)), z: pz, rot: Math.atan2(SX - px, SZ - pz) + (rng() - 0.5) * 0.4 });
      }
    }
    const crowd = standingCrowd(spots, rng, { bounce: 0.2, sway: 0.07, freq: 1.05, armsUp: 0.5 });
    // a barrier round the whole festival — the stage and the packed crowd — so no car can drive in among them
    const xs = spots.map((p) => p.x), zs = spots.map((p) => p.z);
    const ring = [
      [Math.min(SX - W / 2, ...xs) - 3, Math.min(SZ - D / 2, ...zs) - 9],
      [Math.max(SX + W / 2, ...xs) + 3, Math.min(SZ - D / 2, ...zs) - 9],
      [Math.max(SX + W / 2, ...xs) + 3, Math.max(SZ + D / 2, ...zs) + 3],
      [Math.min(SX - W / 2, ...xs) - 3, Math.max(SZ + D / 2, ...zs) + 3],
    ];
    const fence = crowdBarrier(ctx, ring, (x, z) => groundAt(x, z) + Math.max(0, surface.heightAt(x, z)));
    const group = new THREE.Group();
    group.name = 'lollapalooza';
    group.add(stageMesh, ...crowd.meshes, fence.mesh);
    (ctx.dynamic ??= []).push(group);
    const colors = LIGHTS.map((c) => new THREE.Color(c)), col = ledGeo.getAttribute('color'), tmp = new THREE.Color();
    let t = 0, lastBeat = -1;
    return {
      hours: FEST_HOURS,
      stats: { crowd: spots.length, stage: [Math.round(SX), Math.round(SZ)], barriers: fence.panels },
      show(on) { crowd.show(on); bandMesh.visible = on; led.visible = on; fence.show(on); },
      update(dt, night, on) {
        if (!on) return;
        t += dt;
        const beat = Math.floor(t * 2.17); // ≈130 BPM, the station's tempo
        if (beat === lastBeat) return;
        lastBeat = beat;
        for (let k = 0; k < col.count / 6; k++) { // each panel jumps to a new colour on the beat
          tmp.copy(colors[(k * 7 + beat * (1 + (k % 3))) % colors.length]).multiplyScalar(0.85 + 0.3 * night);
          for (let v = 0; v < 6; v++) col.setXYZ(k * 6 + v, tmp.r, tmp.g, tmp.b);
        }
        col.needsUpdate = true;
      },
      sound(x, z, out, on) { if (on) out.lolla = Math.max(out.lolla, near(x, z, SX, SZ - 40, 70, 330)); },
    };
  }

  // --- per frame ------------------------------------------------------------------------------------------
  /** `hour` = Chicago hour shown in the sky, `night` = 0 (day) … 1 (night). */
  update(dt, { hour = 12, night = 0 } = {}) {
    this.clock += dt;
    for (const e of this.events) {
      const on = e.hours(hour, night);
      e.on = on;
      e.show(on); // every frame: the crowd and its fences follow the clock, even after a pause or a hidden tab
      e.update?.(dt, night, on);
    }
  }

  /** Proximity music / crowd noise for the listener at (x, z), merged into `out` (the egg levels). */
  soundLevels(x, z, out) {
    out.movie = 0;
    out.lolla = 0;
    out.chatter = 0;
    out.chatterSize = 0;
    for (const e of this.events) e.sound?.(x, z, out, e.on);
    return out;
  }
}

// --- helpers ----------------------------------------------------------------------------------------------
/** A small vertex-coloured (white) geometry from boxes [cx, cy, cz, sx, sy, sz]. */
function boxGeo(list) {
  const pb = new PartBuilder();
  for (const [x, y, z, sx, sy, sz] of list) pb.box(x, y, z, sx, sy, sz, '#ffffff');
  return pb.build().geometry;
}
/** White geometry (the instance colour paints it) drawn by `draw(pb)`. */
function shapeGeo(draw) {
  const pb = new PartBuilder();
  draw(pb);
  return pb.build().geometry;
}
// The crowds' cut-down people, in person()'s proportions (easter-eggs.js) but fewer, tapered blocks: a body
// (legs, torso, arms: 6 blocks) in the outfit colour, and a head (jaw + cranium) in the skin colour.
const WHITE = '#ffffff';
const crowdArm = (pb, s, up) => limb(pb, [s * 0.245, 1.4, 0], up ? [s * 0.33, 1.98, 0.05] : [s * 0.25, 0.82, 0.04], [0.14, 0.15], [0.11, 0.11], WHITE);
const crowdBody = (up) => shapeGeo((pb) => {
  for (const s of [-1, 1]) frustum(pb, 0, 0.9, { x: s * 0.11, w: 0.14, d: 0.15, z: 0.01 }, { x: s * 0.1, w: 0.2, d: 0.24 }, WHITE); // legs
  frustum(pb, 0.83, 1.5, { w: 0.44, d: 0.27 }, { w: 0.34, d: 0.21, z: -0.01 }, WHITE); // torso, shoulders sloping in
  crowdArm(pb, -1, false);
  crowdArm(pb, 1, up);
});
/** Sitting on the ground (a blanket, the sand), legs out in front: body, then head. */
const sittingBody = () => shapeGeo((pb) => {
  frustum(pb, 0.12, 0.68, { w: 0.44, d: 0.27 }, { w: 0.34, d: 0.21, z: -0.01 }, WHITE);
  for (const s of [-1, 1]) frustum(pb, 0.02, 0.2, { x: s * 0.105, w: 0.19, d: 0.52, z: 0.3 }, { x: s * 0.1, w: 0.17, d: 0.48, z: 0.3 }, WHITE); // legs out in front
});
const sittingHead = () => shapeGeo((pb) => frustum(pb, 0.69, 0.97, { w: 0.17, d: 0.19, z: 0.02 }, { w: 0.22, d: 0.26 }, WHITE)); // narrower at the jaw
const crowdHead = () => shapeGeo((pb) => {
  frustum(pb, 1.48, 1.6, { w: 0.155, d: 0.18, z: 0.035 }, { w: 0.24, d: 0.27, z: 0.005 }, WHITE); // jaw
  frustum(pb, 1.6, 1.76, { w: 0.24, d: 0.27, z: 0.005 }, { w: 0.21, d: 0.24, z: -0.005 }, WHITE); // cranium
});

/** A box turned about Y: centre (x, y, z), size (sx across local x, sy, sz along local z), `rot` as in a car. */
function rotBox(pb, x, y, z, sx, sy, sz, rot, color) {
  const c = Math.cos(rot), s = Math.sin(rot), pts = [];
  for (let i = 0; i < 8; i++) {
    const lx = (i & 1 ? 0.5 : -0.5) * sx, ly = (i & 2 ? 0.5 : -0.5) * sy, lz = (i & 4 ? 0.5 : -0.5) * sz;
    pts.push([x + lx * c + lz * s, y + ly, z - lx * s + lz * c]);
  }
  pb.hexa(pts, color);
}

/** A picnic table: a wood top on two leg frames, a bench down each side (its length runs along local x). */
function picnicTable(pb, x, y, z, rot) {
  const top = '#c08a52', bench = '#b07a48', leg = '#7a5535';
  rotBox(pb, x, y + 0.74, z, 1.9, 0.1, 0.85, rot, top); // top
  for (const s of [-1, 1]) {
    rotBox(pb, x + s * 0.68 * Math.sin(rot), y + 0.45, z + s * 0.68 * Math.cos(rot), 1.9, 0.08, 0.3, rot, bench); // bench
    rotBox(pb, x + s * 0.8 * Math.cos(rot), y + 0.37, z - s * 0.8 * Math.sin(rot), 0.1, 0.74, 1.55, rot, leg); // leg frame
  }
}

/**
 * A closed line of steel crowd-control barriers on park ground: a bright top rail, a lower rail, uprights
 * and a post with a foot at every joint, all merged into one mesh, plus a thin collider on each panel so a
 * car cannot push through the crowd. `yAt(x, z)` is the ground height; `ok(x, z)` leaves out a panel the
 * ground cannot hold (a pool, a kerb, a building). show(on) brings the fences out with the crowd and
 * switches their colliders with them, so the park stays open whenever the event is not on.
 */
function crowdBarrier(ctx, ring, yAt, { ok = null } = {}) {
  const pb = new PartBuilder(), colliders = [];
  const STEEL = '#c3c9d4', POST = '#6f7586', TOP = '#eef1f6';
  let panels = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.6) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (ok && !ok(mx, mz)) continue;
    const rot = Math.atan2(dx, dz), y = yAt(mx, mz), sn = Math.sin(rot), cs = Math.cos(rot);
    rotBox(pb, mx, y + 1.06, mz, 0.07, 0.08, L, rot, TOP); // top rail
    rotBox(pb, mx, y + 0.2, mz, 0.05, 0.05, L, rot, STEEL); // lower rail
    for (let s = -L / 2 + 0.55; s < L / 2 - 0.25; s += 1.05) rotBox(pb, mx + sn * s, y + 0.6, mz + cs * s, 0.04, 0.92, 0.04, rot, STEEL); // uprights
    rotBox(pb, ax, y + 0.64, az, 0.1, 1.3, 0.1, rot, POST); // post and foot at each joint
    rotBox(pb, ax, y + 0.04, az, 0.72, 0.08, 0.18, rot, POST);
    const hx = (-dz / L) * 0.32, hz = (dx / L) * 0.32;
    colliders.push(ctx.world.addPolygon([[ax + hx, az + hz], [bx + hx, bz + hz], [bx - hx, bz - hz], [ax - hx, az - hz]]));
    panels++;
  }
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.name = 'crowd-barriers';
  mesh.receiveShadow = true;
  mesh.visible = false; // up only while the event is on
  for (const c of colliders) if (c) c.off = true;
  return { mesh, panels, show(on) { mesh.visible = on; for (const c of colliders) if (c) c.off = !on; } };
}

function finishInstanced(m, shadow) {
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.computeBoundingSphere();
  m.castShadow = shadow;
  m.receiveShadow = true;
}

/**
 * A standing crowd at `spots` ({ x, y, z, rot }): instanced bodies (an `armsUp` share with an arm in the air)
 * and heads, each person bobbing and swaying on their own beat (per-instance timing for the dancer shader).
 * show(on) brings them out / sends them home.
 */
export function standingCrowd(spots, rng, { bounce = 0.14, sway = 0.1, freq = 1, armsUp = 0.35 } = {}) {
  const down = crowdBody(false), up = crowdBody(true), head = crowdHead();
  const cheering = spots.map(() => rng() < armsUp);
  const groups = [spots.filter((_, i) => !cheering[i]), spots.filter((_, i) => cheering[i])];
  const mat = dancerMaterial(), meshes = [], c = new THREE.Color();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), upV = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3();
  groups.forEach((list, gi) => {
    if (!list.length) return;
    const n = list.length, A = new Float32Array(n * 4), X = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      A[i * 4] = rng() * 6.28; A[i * 4 + 1] = bounce * (0.6 + rng() * 0.8); A[i * 4 + 2] = sway * (0.5 + rng()); A[i * 4 + 3] = 0;
      X[i * 3] = 1; X[i * 3 + 1] = 0; X[i * 3 + 2] = freq * (0.92 + rng() * 0.16);
    }
    for (const [g, body] of [[gi ? up : down, true], [head, false]]) {
      const geo = g.clone();
      geo.setAttribute('anim', new THREE.InstancedBufferAttribute(A, 4)); // per person: phase, bounce, sway, base
      geo.setAttribute('animAxis', new THREE.InstancedBufferAttribute(X, 3)); // per person: sway axis (local x), beats / s
      const m = new THREE.InstancedMesh(geo, mat, n);
      list.forEach((s, i) => {
        m.setMatrixAt(i, m4.compose(p3.set(s.x, s.y, s.z), q.setFromAxisAngle(upV, s.rot), one));
        m.setColorAt(i, c.set(body ? OUTFITS[Math.floor(rng() * OUTFITS.length)] : pickSkin(rng)));
      });
      finishInstanced(m, false);
      meshes.push(m);
    }
  });
  return { meshes, show(on) { for (const m of meshes) m.visible = on; } };
}

/**
 * People sitting on picnic-table benches (`spots` = { x, y, z, rot }, rot facing the table): instanced bodies
 * (thighs under the table, arms out) and heads, each rocking on the seat and shifting about a little.
 */
function seatedCrowd(spots, rng) {
  const body = boxGeo([
    [0, 0.57, 0.2, 0.36, 0.16, 0.46], // thighs, forward under the table
    [-0.1, 0.3, 0.42, 0.14, 0.55, 0.14], [0.1, 0.3, 0.42, 0.14, 0.55, 0.14], // shins
    [0, 0.85, 0, 0.44, 0.54, 0.26], // torso
    [-0.29, 0.88, 0.08, 0.12, 0.46, 0.15], [0.29, 0.88, 0.08, 0.12, 0.46, 0.15], // arms
  ]);
  const head = boxGeo([[0, 1.26, 0, 0.28, 0.3, 0.27], [0, 1.44, -0.02, 0.3, 0.08, 0.29]]);
  const n = spots.length, meshes = [];
  if (!n) return { meshes, show() {} };
  const A = new Float32Array(n * 4), X = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    A[i * 4] = rng() * 6.28; A[i * 4 + 1] = 0.012 * (0.5 + rng()); A[i * 4 + 2] = 0.05 * (0.6 + rng());
    A[i * 4 + 3] = 0.45; // the lean pivots at the seat
    X[i * 3] = 1; X[i * 3 + 1] = 0; X[i * 3 + 2] = 0.35 * (0.9 + rng() * 0.2);
  }
  const mat = dancerMaterial(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), upV = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3(), c = new THREE.Color();
  for (const [g, isBody] of [[body, true], [head, false]]) {
    const geo = g.clone();
    geo.setAttribute('anim', new THREE.InstancedBufferAttribute(A, 4));
    geo.setAttribute('animAxis', new THREE.InstancedBufferAttribute(X, 3));
    const m = new THREE.InstancedMesh(geo, mat, n);
    spots.forEach((s, i) => {
      m.setMatrixAt(i, m4.compose(p3.set(s.x, s.y, s.z), q.setFromAxisAngle(upV, s.rot), one));
      m.setColorAt(i, c.set(isBody ? OUTFITS[Math.floor(rng() * OUTFITS.length)] : pickSkin(rng)));
    });
    finishInstanced(m, false);
    meshes.push(m);
  }
  return { meshes, show(on) { for (const m of meshes) m.visible = on; } };
}

/** A musician (facing +z) with their instrument, merged into `pb` at (x, z) — dancing in time. */
function musician(pb, role, x, z, i, rng, jazz, { bounce = 0.12, freq = 0.95 } = {}) {
  const suit = jazz ? { coat: ['#24242c', '#3a2f55', '#6b2433'][i % 3], legs: '#1c1d25', shirt: '#f4f2ec', tie: '#16161c' } : { coat: OUTFITS[(i * 3) % OUTFITS.length], legs: '#2c2f3c' };
  const held = ['guitar', 'bass', 'sax', 'trumpet', 'keys'].includes(role); // hands out on the instrument
  const p = person({ ...suit, skin: pickSkin(rng), hair: HAIR[Math.floor(rng() * HAIR.length)], arms: held ? 'carry' : 'down' });
  const step = { phase: i * 0.7, bounce: role === 'drums' ? 0.05 : bounce, sway: 0.12, freq };
  if (role === 'drums') { // sitting behind the kit
    const kit = new PartBuilder();
    kit.box(0, 0.5, 0.9, 0.8, 0.8, 0.6, '#c8323c'); // bass drum
    for (const [dx, dz] of [[-0.6, 0.6], [0.6, 0.6]]) kit.box(dx, 0.75, dz, 0.45, 0.3, 0.45, '#c8323c');
    for (const [dx, h] of [[-1.0, 1.35], [1.0, 1.5]]) { kit.box(dx, h / 2, 0.8, 0.04, h, 0.04, '#9aa1ad'); kit.box(dx, h, 0.8, 0.65, 0.03, 0.65, '#e6b84e'); }
    merge(pb, kit, x, 0, z, 0);
    dance(pb, p, x, -0.35, z - 0.2, 0, step);
    return;
  }
  if (role === 'keys') {
    const kb = new PartBuilder();
    kb.box(0, 0.95, 0.55, 1.3, 0.12, 0.4, '#1d1e24');
    kb.box(0, 1.02, 0.6, 1.2, 0.02, 0.25, '#f4f2ec');
    kb.box(0, 0.45, 0.55, 0.08, 0.9, 0.08, '#9aa1ad');
    merge(pb, kb, x, 0, z, 0);
  }
  if (role === 'singer' || role === 'harp') {
    const ms = new PartBuilder();
    ms.box(0, 0.85, 0.5, 0.04, 1.7, 0.04, '#9aa1ad');
    ms.box(0, 1.75, 0.4, 0.07, 0.07, 0.2, '#2b2b30');
    merge(pb, ms, x, 0, z, 0);
  }
  if (role === 'guitar' || role === 'bass') {
    p.box(0.05, 1.2, 0.22, role === 'bass' ? 0.36 : 0.32, 0.42, 0.08, role === 'bass' ? '#3a5fb8' : '#c8323c'); // body
    p.box(0.42, 1.38, 0.22, 0.55, 0.06, 0.05, '#6b4a32'); // neck
  }
  if (role === 'sax') p.box(0.08, 1.25, 0.25, 0.14, 0.5, 0.14, '#e6b84e');
  if (role === 'trumpet') p.box(0, p.fig.head.y0 + 0.04, 0.4, 0.1, 0.1, 0.55, '#e6b84e'); // at the lips
  dance(pb, p, x, 0, z, 0, step);
}

/** A merged PartBuilder of dancing figures → a mesh on the dancer material (anim / animAxis attributes). */
function dancerMesh(pb) {
  const g = pb.build().geometry;
  const n = g.getAttribute('position').count, A = new Float32Array(n * 4), X = new Float32Array(n * 3);
  for (const d of pb.dances ?? []) for (let i = d.start; i < d.end; i++) {
    A[i * 4] = d.phase; A[i * 4 + 1] = d.bounce; A[i * 4 + 2] = d.sway; A[i * 4 + 3] = d.base;
    X[i * 3] = d.ax; X[i * 3 + 1] = d.az; X[i * 3 + 2] = d.freq;
  }
  g.setAttribute('anim', new THREE.BufferAttribute(A, 4));
  g.setAttribute('animAxis', new THREE.BufferAttribute(X, 3));
  const m = new THREE.Mesh(g, dancerMaterial());
  m.castShadow = true;
  m.name = 'festival-band';
  return m;
}

/** A small pop-up stage on the plaza by Cloud Gate, facing it, with a three-piece band and a crowd. */
function popUpStage(ctx, rng, jazz) {
  const { map, world, surface } = ctx;
  const bean = map.landmarks.find((l) => l.kind === 'bean');
  if (!bean) return null;
  const hb = surface.heightAt(bean.x, bean.z);
  const flat = (x, z) => Math.abs(surface.heightAt(x, z) - hb) < 0.05 && !world.hits(x, z, 0.5);
  let spot = null;
  for (let r = 26; r <= 60 && !spot; r += 4) for (let a = 0; a < Math.PI * 2 && !spot; a += Math.PI / 12) {
    const x = bean.x + Math.cos(a) * r, z = bean.z + Math.sin(a) * r, rot = Math.atan2(bean.x - x, bean.z - z);
    const c = Math.cos(rot), s = Math.sin(rot), pts = [];
    for (let u = -6; u <= 6; u += 2) for (let v = -4; v <= 14; v += 2) pts.push([x + u * c + v * s, z - u * s + v * c]); // the stage and its crowd in front
    if (pts.every(([px, pz]) => flat(px, pz))) spot = { x, z, rot };
  }
  if (!spot) return null;
  const y = groundAt(spot.x, spot.z) + hb;
  const pb = new PartBuilder(), accent = jazz ? '#5b3f9e' : '#1f4f9e';
  pb.box(0, 0.5, 0, 10, 1.0, 6, '#3a3b44');
  pb.box(0, 3.2, -2.9, 10, 4.4, 0.25, accent);
  pb.box(0, 4.6, -2.75, 6, 0.9, 0.08, '#ffe14a', LAMP.sign); // the banner
  for (const sx of [-4.8, 4.8]) for (const sz of [-2.8, 2.8]) pb.box(sx, 2.9, sz, 0.18, 5.8, 0.18, '#9aa1ad');
  pb.box(0, 5.85, 0, 10.6, 0.25, 6.6, accent);
  for (const s of [-1, 1]) pb.box(s * 4.2, 1.8, 2.2, 1.0, 1.6, 0.9, '#1a1b20');
  const stageMesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  stageMesh.position.set(spot.x, y, spot.z);
  stageMesh.rotation.y = spot.rot;
  stageMesh.castShadow = stageMesh.receiveShadow = true;
  stageMesh.name = 'popup-stage';
  const c = Math.cos(spot.rot), s = Math.sin(spot.rot);
  world.addPolygon([[-5, -3], [5, -3], [5, 3], [-5, 3]].map(([a, b]) => [spot.x + a * c + b * s, spot.z - a * s + b * c]));
  const band = new PartBuilder();
  [['guitar', -2.6, 0], ['singer', 0, 1.2], ['bass', 2.6, 0]].forEach(([role, x, z], i) => musician(band, role, x, z, i + 3, rng, jazz));
  const bandMesh = dancerMesh(band);
  bandMesh.position.y = 1.0;
  stageMesh.add(bandMesh);
  const spots = [];
  for (let v = 5; v <= 13; v += 1.3) for (let u = -5; u <= 5; u += 1.3) {
    if (rng() < 0.25) continue;
    const uu = u + (rng() - 0.5) * 0.6, vv = v + (rng() - 0.5) * 0.5;
    spots.push({ x: spot.x + uu * c + vv * s, y, z: spot.z - uu * s + vv * c, rot: spot.rot + Math.PI + (rng() - 0.5) * 0.5 });
  }
  const crowd = standingCrowd(spots, rng, { bounce: 0.1, sway: 0.1, freq: 0.9 });
  // barriers round the stage and its crowd, so a car cannot drive through the audience
  const ring = [[-5.8, -3.8], [5.8, -3.8], [5.8, 14.2], [-5.8, 14.2]].map(([a, b]) => [spot.x + a * c + b * s, spot.z - a * s + b * c]);
  const fence = crowdBarrier(ctx, ring, () => y);
  return { meshes: [stageMesh, fence.mesh, ...crowd.meshes], n: spots.length, show(on) { bandMesh.visible = on; crowd.show(on); fence.show(on); } };
}

// --- the film -------------------------------------------------------------------------------------------
/** Flat coloured quads / triangles on the screen plane: [[x0, y0, x1, y1] | [[x, y] ×3], colour]. */
function quads(list) {
  const pos = [], col = [], c = new THREE.Color();
  for (const [shape, color] of list) {
    c.set(color);
    const tris = shape.length === 4 && typeof shape[0] === 'number'
      ? [[shape[0], shape[1]], [shape[2], shape[1]], [shape[2], shape[3]], [shape[0], shape[1]], [shape[2], shape[3]], [shape[0], shape[3]]]
      : shape;
    for (const [x, y] of tris) { pos.push(x, y, 0); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Three little films: a skyline at dusk over the lake, a red car on a summer road, a ringed planet. */
function movieScenes(W, H) {
  const x0 = -W / 2, x1 = W / 2, y0 = -H / 2, y1 = H / 2, rng = mulberry32(35);
  const band = (a, b, color) => [[x0, y0 + H * a, x1, y0 + H * b], color];
  const skyline = [band(0.62, 1, '#3b2a6e'), band(0.42, 0.62, '#8a3f8e'), band(0.26, 0.42, '#e8735a'), band(0.16, 0.26, '#f2b35a'), band(0, 0.16, '#2f4f8f')];
  for (let x = x0 + 0.4; x < x1 - 1; x += 1.3 + rng() * 1.2) {
    const w = 0.9 + rng() * 1.3, h = H * (0.12 + rng() * 0.38);
    skyline.push([[x, y0 + H * 0.16, x + w, y0 + H * 0.16 + h], '#1d1b2e']);
    for (let k = 0; k < 3; k++) if (rng() < 0.6) skyline.push([[x + 0.25, y0 + H * 0.2 + k * 0.7, x + 0.45, y0 + H * 0.2 + k * 0.7 + 0.3], '#ffd97a']);
  }
  const road = [band(0.45, 1, '#7ec8f0'), [[x1 - 5, y1 - 3.6, x1 - 2.6, y1 - 1.2], '#ffe27a'], band(0, 0.45, '#4f9a4a')];
  for (const [cx, w, h] of [[x0 + 4, 8, 3.2], [0, 10, 2.4], [x1 - 5, 9, 3.6]]) road.push([[[cx - w / 2, y0 + H * 0.45], [cx + w / 2, y0 + H * 0.45], [cx, y0 + H * 0.45 + h]], '#3f8a44']);
  road.push([[x0, y0 + H * 0.1, x1, y0 + H * 0.32], '#5a5f6e']);
  for (let x = x0 + 1; x < x1; x += 3) road.push([[x, y0 + H * 0.2, x + 1.4, y0 + H * 0.22], '#f4f2ec']);
  road.push([[-2.4, y0 + H * 0.22, 2.4, y0 + H * 0.36], '#e0303a'], [[-1.4, y0 + H * 0.36, 1.6, y0 + H * 0.46], '#e0303a'], [[-1.1, y0 + H * 0.37, 1.3, y0 + H * 0.44], '#a9d4f0']);
  for (const wx of [-1.5, 1.5]) road.push([[wx - 0.5, y0 + H * 0.17, wx + 0.5, y0 + H * 0.25], '#1d1d24']);
  const space = [band(0, 1, '#0e1a3a')];
  for (let i = 0; i < 70; i++) { const x = x0 + rng() * W, y = y0 + rng() * H, s = 0.08 + rng() * 0.1; space.push([[x, y, x + s, y + s], '#ffffff']); }
  const ring = [], disc = [];
  for (let k = 0; k < 16; k++) {
    const a0 = (k / 16) * Math.PI * 2, a1 = ((k + 1) / 16) * Math.PI * 2;
    disc.push([[[2, 0.5], [2 + Math.cos(a0) * 2.6, 0.5 + Math.sin(a0) * 2.6], [2 + Math.cos(a1) * 2.6, 0.5 + Math.sin(a1) * 2.6]], k < 8 ? '#f08a4b' : '#d8663a']);
    ring.push([[[2 + Math.cos(a0) * 5, 0.5 + Math.sin(a0) * 0.9], [2 + Math.cos(a1) * 5, 0.5 + Math.sin(a1) * 0.9], [2 + Math.cos(a1) * 4, 0.5 + Math.sin(a1) * 0.7]], '#f2d6a0']);
  }
  space.push(...disc, ...ring);
  return [skyline, road, space].map(quads);
}
