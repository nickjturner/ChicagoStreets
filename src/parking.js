// parking.js — street-level surface parking lots (the bake carves them out of a block, inside a sidewalk
// ring, joined to the driveways that reach it): painted stalls in back-to-back rows with aisles between,
// concrete wheel stops, a few lot lights, an attendant's booth and a blue "P" sign by the way in, and
// about a quarter of the stalls taken by parked cars. The parked cars are static and solid with their lamps
// dark; they are drawn with the streets' parked cars (street-parking.js ParkedCars).
import { PALETTE } from './materials.js';
import { mulberry32, inRing } from './mapData.js';
import { PARKED, parkedLength } from './street-parking.js';

const STALL_W = 2.7, STALL_D = 5.4, AISLE = 6.8; // m
const FILL = 0.25; // share of stalls with a car in them
const UP = [0, 1, 0];

export function buildParking(ctx) {
  const { map, B, world, keepClear } = ctx;
  const lots = map.lots ?? [];
  if (!lots.length) return;
  const rng = mulberry32(4242);
  let cars = 0;
  for (const lot of lots) {
    const ring = lot.outer;
    keepClear.push({ poly: ring }); // no street lamps, trees or props inside the lot
    // the stall grid runs along the lot's longest edge
    let best = 0, ang = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], l = Math.hypot(bx - ax, bz - az);
      if (l > best) { best = l; ang = Math.atan2(bz - az, bx - ax); }
    }
    const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux;
    const toW = (u, v) => [u * ux + v * vx, u * uz + v * vz];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of ring) {
      const u = x * ux + z * uz, v = x * vx + z * vz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    // rows across v: a single row against each long side, back-to-back doubles between, an aisle between each
    const span = v1 - v0, mod = 2 * STALL_D + AISLE;
    const k = Math.max(0, Math.floor((span - 0.8 - (2 * STALL_D + AISLE)) / mod));
    const used = 2 * STALL_D + AISLE + k * mod;
    let v = v0 + (span - used) / 2;
    const rows = [{ v, head: -1 }]; // head −1: the stall's head (where the nose goes) is at its low-v end
    v += STALL_D + AISLE;
    for (let i = 0; i < k; i++) {
      rows.push({ v, head: 1 }, { v: v + STALL_D, head: -1 });
      v += 2 * STALL_D + AISLE;
    }
    rows.push({ v, head: 1 });
    // the way in: no stalls near the driveways; end aisles let you drive round
    const drives = (lot.drives ?? []).map(([x, z, dx, dz]) => [x + dx * 6, z + dz * 6, dx, dz]);
    const inside = (x, z) => inRing(x, z, ring);
    const stalls = [];
    for (const r of rows) {
      for (let u = u0 + AISLE; u + STALL_W <= u1 - AISLE; u += STALL_W) {
        const corners = [[u + 0.15, r.v + 0.15], [u + STALL_W - 0.15, r.v + 0.15], [u + STALL_W - 0.15, r.v + STALL_D - 0.15], [u + 0.15, r.v + STALL_D - 0.15]].map(([a, b]) => toW(a, b));
        if (!corners.every(([x, z]) => inside(x, z))) continue;
        const [cx, cz] = toW(u + STALL_W / 2, r.v + STALL_D / 2);
        if (drives.some(([x, z]) => Math.hypot(cx - x, cz - z) < 11)) continue;
        stalls.push({ u, r, cx, cz });
      }
    }
    // paint: a divider either side of each stall, a wheel stop at its head
    const paint = (u, va, vb) => {
      const a = toW(u - 0.06, va), b = toW(u + 0.06, va), c = toW(u + 0.06, vb), d = toW(u - 0.06, vb);
      B.face([a[0], 0.02, a[1]], [b[0], 0.02, b[1]], [c[0], 0.02, c[1]], [d[0], 0.02, d[1]], UP, PALETTE.laneWhite, { cast: false, offset: -2 });
    };
    const rot = Math.atan2(vx, vz); // obox local z along v
    for (const s of stalls) {
      const { u, r } = s;
      paint(u, r.v, r.v + STALL_D);
      if (!stalls.some((o) => o.r === r && Math.abs(o.u - (u + STALL_W)) < 0.01)) paint(u + STALL_W, r.v, r.v + STALL_D);
      const [wx, wz] = toW(u + STALL_W / 2, r.head < 0 ? r.v + 0.75 : r.v + STALL_D - 0.75);
      B.obox(wx, 0.07, wz, 1.7, 0.14, 0.22, rot, PALETTE.curb, { cast: false });
    }
    // lot lights down the middle of each double row, every ~30 m (thin: the comic outline keeps off the pole)
    const LAMP = PALETTE.lampPost, THIN = { thin: true }, poles = [];
    for (const r of rows) {
      if (r.head !== 1 || !rows.some((o) => o.head === -1 && Math.abs(o.v - (r.v + STALL_D)) < 0.01)) continue;
      const runs = stalls.filter((s) => s.r === r);
      if (runs.length < 6) continue;
      const ua = Math.min(...runs.map((s) => s.u)), ub = Math.max(...runs.map((s) => s.u)) + STALL_W;
      const n = Math.max(1, Math.round((ub - ua) / 30));
      for (let i = 0; i < n; i++) {
        const [px, pz] = toW(ua + ((i + 0.5) * (ub - ua)) / n, r.v + STALL_D);
        poles.push([px, pz]);
        B.box(px - 0.3, 0, pz - 0.3, px + 0.3, 0.5, pz + 0.3, PALETTE.curb); // footing
        B.box(px - 0.13, 0.5, pz - 0.13, px + 0.13, 7.6, pz + 0.13, LAMP, THIN);
        for (const sd of [-1, 1]) {
          const [hx, hz] = toW(ua + ((i + 0.5) * (ub - ua)) / n, r.v + STALL_D + sd * 1.3);
          B.beam(px, 7.5, pz, hx, 7.5, hz, 0.14, LAMP, THIN);
          B.obox(hx, 7.36, hz, 0.7, 0.22, 1.0, rot, PALETTE.lampHead, { lit: true });
        }
        world.addCircle(px, pz, 0.35);
      }
    }
    // the attendant's booth beside the first driveway, a blue "P" sign on a mast above its roof (not at a motel's or
    // a drive-in's own lot)
    if (lot.drives?.length && lot.booth !== false) {
      const [x, z, dx, dz] = lot.drives[0];
      const sx = -dz, sz = dx; // to the side of the drive
      const spot = (s, along) => [x + dx * along + sx * s, z + dz * along + sz * s];
      const clearOf = (s) => !lot.drives.slice(1).some(([ox, oz]) => Math.hypot(ox - spot(s, 0)[0], oz - spot(s, 0)[1]) < 4);
      const side = inside(...spot(5.2, 8)) && clearOf(5.2) ? 1 : -1;
      const [bx, bz] = spot(side * 5.2, 8), brot = Math.atan2(dx, dz);
      if (inside(bx, bz)) {
        B.obox(bx, 0.12, bz, 2.8, 0.24, 2.8, brot, PALETTE.curb); // kerbed island
        B.obox(bx, 1.4, bz, 2.0, 2.3, 2.0, brot, '#f2efe6');
        B.obox(bx, 1.75, bz, 2.04, 0.8, 1.6, brot, '#3c4660', { lit: true }); // window band (lit at night)
        B.obox(bx, 2.66, bz, 2.4, 0.22, 2.4, brot, '#d64545'); // roof
        world.addBox(bx - 1.3, bz - 1.3, bx + 1.3, bz + 1.3);
        // the P faces back toward the street (read from the way in: stem left, bowl right)
        B.box(bx - 0.06, 2.77, bz - 0.06, bx + 0.06, 4.3, bz + 0.06, '#9aa1ad');
        const cs = Math.cos(brot), sn = Math.sin(brot), fx = Math.sin(brot), fz = Math.cos(brot);
        B.obox(bx, 4.75, bz, 1.25, 1.25, 0.12, brot, '#2459c9');
        const plate = (a, b, w, h) => B.obox(bx + cs * a - fx * 0.07, 4.75 + b, bz - sn * a - fz * 0.07, w, h, 0.06, brot, '#ffffff', { cast: false });
        plate(0.22, 0, 0.2, 0.9);
        plate(-0.02, 0.35, 0.36, 0.2);
        plate(-0.02, 0.0, 0.36, 0.2);
        plate(-0.24, 0.175, 0.2, 0.55);
      }
    }
    // parked cars: about a quarter full, busiest near the way in
    const target = Math.round(stalls.length * FILL);
    ctx.parkingStats = { stalls: stalls.length, cars: target };
    const way = drives[0];
    const weight = (s) => (way ? 1 / (1 + Math.hypot(s.cx - way[0], s.cz - way[1]) / 35) : 1);
    const pool = stalls.filter((s) => !poles.some(([px, pz]) => Math.hypot(s.cx - px, s.cz - pz) < 3.6)).map((s) => ({ s, w: weight(s) * (0.35 + rng()) }));
    pool.sort((a, b) => b.w - a.w);
    for (const { s } of pool.slice(0, target)) {
      const [kind, color] = PARKED[Math.floor(rng() * PARKED.length)];
      const fwd = s.r.head; // nose toward the stall's head
      const jitterU = (rng() - 0.5) * 0.3, jitterV = (rng() - 0.5) * 0.4;
      // nose 0.3 m short of the stall's head (± the jitter): a long one (a pickup, a van) sticks out into the aisle
      // behind it, never into the stall nose to nose with it (a sedan sits just where it always did)
      const [cx, cz] = toW(s.u + STALL_W / 2 + jitterU, s.r.v + STALL_D / 2 + jitterV + fwd * ((STALL_D - parkedLength(kind)) / 2 - 0.3));
      const yaw = Math.atan2(vx * fwd, vz * fwd) + (rng() - 0.5) * 0.06;
      ctx.parked.add(ctx, kind, color, cx, cz, yaw);
      cars++;
    }
  }
  ctx.parking = { cars };
}
