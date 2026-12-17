// boat-traffic.js — the river's rules of the road, so no boat ever sails through another. Every boat on the
// water (the tours and water taxis in boats.js, the flotilla in bridge-lift.js) keeps an entry here with its
// footprint (centre, heading, half length / half width) and speed, and asks limit() how fast it may go:
//   • a boat ahead in its own water (the same way, or across its bow) slows it down, to a stop if need be;
//   • when two boats each have the other ahead (converging at a loop's turn), the lower rank gives way — the
//     flotilla, then the tours, then the taxis — unless it is already across the other's bow, in which case
//     it carries on clear and the other waits;
//   • a boat about to swing round (a loop's turn) looks at where its own path takes it over the next few
//     seconds (conflict()) and waits short of the turn while a boat that outranks it comes through;
//   • meeting one head-on, both stand off their lanes (dodge(): away from the other, to starboard if they're
//     dead in line), and caught up by a faster boat that outranks it, a boat stands aside for it — until
//     there's water between them, then each eases back.
// Lanes keep boats going the same way apart, so this only bites at the loop ends, at Wolf Point, and in a
// flotilla's own line.

const MARGIN = 1.2; // m of clear water either side a boat wants
const LOOK = 3.5; // s of travel a boat looks ahead
const DODGE = 9; // m a boat may stand off its lane to let one by

export class Fleet {
  constructor() {
    this.boats = [];
  }

  /**
   * A boat's entry: { x, z, hx, hz (unit heading), hl, hw, speed, rank, active, at }, kept up to date by its owner.
   * `at(t, out)` (optional) puts where its own route has it t seconds on into out {x, z, hx, hz}.
   */
  add(entry) {
    this.boats.push({ x: 0, z: 0, hx: 0, hz: 1, speed: 0, active: true, ...entry });
    return this.boats[this.boats.length - 1];
  }

  remove(entry) {
    const i = this.boats.indexOf(entry);
    if (i >= 0) this.boats.splice(i, 1);
  }

  /** How far ahead of b (clear water from its bow) boat o's footprint lies in b's lane, or null if not in it. */
  gapAhead(b, o, look) {
    const dx = o.x - b.x, dz = o.z - b.z;
    const along = dx * b.hx + dz * b.hz;
    if (along <= 0) return null; // beside or behind: its own lookout
    const lat = dx * b.hz - dz * b.hx;
    const c = Math.abs(b.hx * o.hx + b.hz * o.hz), s = Math.sqrt(Math.max(0, 1 - c * c));
    const ea = o.hl * c + o.hw * s, el = o.hl * s + o.hw * c; // its extent along / across our heading
    if (Math.abs(lat) > b.hw + el + MARGIN) return null;
    const gap = along - ea - b.hl;
    return gap > look ? null : gap;
  }

  /** The fastest boat b may go (it wants `want` m/s) without running into anything ahead. */
  limit(b, want) {
    let lim = want;
    b.waitFor = null; // (the boat it's slowing for, if any: conflict() reads it)
    const look = 8 + Math.max(b.speed, want) * LOOK;
    for (const o of this.boats) {
      if (o === b || !o.active) continue;
      const dx = o.x - b.x, dz = o.z - b.z, r = look + b.hl + o.hl + 4;
      if (dx * dx + dz * dz > r * r) continue;
      const gap = this.gapAhead(b, o, look);
      if (gap == null) continue;
      // (if it ever comes to touching, the lower rank gets itself clear and the other waits)
      if (this.outranks(o, b) && this.touches(b, o, 0)) continue;
      const back = this.gapAhead(o, b, 8 + o.speed * LOOK);
      if (back != null) {
        // each has the other ahead: the lower rank gives way, unless it's already right across the other's
        // bow (then it carries on clear, and the other waits); head-on there's no getting across, so the
        // lower one waits while it stands aside
        const headOn = b.hx * o.hx + b.hz * o.hz < -0.5;
        if (this.outranks(b, o) ? gap >= 2 : !headOn && back < 2) continue;
      }
      const v = Math.max(0, (gap - 3) * 0.35);
      if (v < lim) { lim = v; b.waitFor = o; }
    }
    return lim;
  }

  outranks(b, o) {
    return b.rank > o.rank || (b.rank === o.rank && b.id < o.id);
  }

  /** Do two footprints ({x, z, hx, hz, hl, hw}) come within `pad` of each other? (separating axes) */
  touches(a, b, pad) {
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const [nx, nz] of [[a.hx, a.hz], [-a.hz, a.hx], [b.hx, b.hz], [-b.hz, b.hx]]) {
      const ra = (a.hl + pad) * Math.abs(nx * a.hx + nz * a.hz) + (a.hw + pad) * Math.abs(-nx * a.hz + nz * a.hx);
      const rb = b.hl * Math.abs(nx * b.hx + nz * b.hz) + b.hw * Math.abs(-nx * b.hz + nz * b.hx);
      if (Math.abs(dx * nx + dz * nz) > ra + rb) return false;
    }
    return true;
  }

  /**
   * The first time (s) that boat b, following its own path (`ahead`: its footprint centre and heading
   * {x, z, hx, hz, t} a few moments on), would meet a boat that outranks it, on that one's own route (`at`).
   * One it already touches doesn't count: b has to carry on and get clear of it.
   */
  conflict(b, ahead) {
    let first = Infinity;
    for (const o of this.boats) {
      // (one that has stopped for b is waiting on b to get on and clear it)
      if (o === b || !o.active || !this.outranks(o, b) || (o.speed < 0.5 && o.waitFor === b)) continue;
      const r = 40 + b.hl + o.hl + (o.speed + b.speed) * (ahead[ahead.length - 1]?.t ?? 0);
      if ((o.x - b.x) ** 2 + (o.z - b.z) ** 2 > r * r) continue;
      if (this.touches(b, o, 0)) continue;
      const q = { hl: b.hl, hw: b.hw }, p = { hx: o.hx, hz: o.hz, hl: o.hl, hw: o.hw };
      for (const f of ahead) {
        if (f.t >= first) break;
        Object.assign(q, f);
        if (o.at) o.at(f.t, p);
        else { p.x = o.x + o.hx * o.speed * f.t; p.z = o.z + o.hz * o.speed * f.t; }
        if (this.touches(q, p, MARGIN)) { first = f.t; break; }
      }
    }
    return first;
  }

  /**
   * How far off its lane (m, + = to its right) boat b should stand to pass the boats coming the other way, and
   * to let by those that outrank it catching it up from behind, given it already stands `off` off. 0 when
   * there are none.
   */
  dodge(b, off) {
    let want = 0;
    const look = 16 + b.speed * LOOK * 2;
    for (const o of this.boats) {
      if (o === b || !o.active) continue;
      const c = b.hx * o.hx + b.hz * o.hz;
      const dx = o.x - b.x, dz = o.z - b.z;
      const along = dx * b.hx + dz * b.hz;
      if (c < -0.85) { // coming the other way (crossing and turning boats are conflict()'s business)
        if (along < -(b.hl + o.hl) || along > look + b.hl + o.hl + o.speed * LOOK) continue; // passed, or far off
      } else if (c > 0.85 && o.speed > b.speed + 0.5 && this.outranks(o, b)) { // catching us up
        if (along > b.hl + o.hl || along < -(b.hl + o.hl + (o.speed - b.speed) * LOOK * 2 + 10)) continue;
      } else continue;
      const s = Math.sqrt(Math.max(0, 1 - c * c));
      const need = b.hw + o.hl * s + o.hw * Math.abs(c) + MARGIN + 1.2;
      const rel = dx * -b.hz + dz * b.hx + off; // where it is across our lane (+ = to the right of it)
      const to = rel > 0.3 ? Math.min(0, rel - need) : Math.max(0, rel + need);
      if (Math.abs(to) > Math.abs(want)) want = to;
    }
    if (!want) return 0;
    // never stand off into a boat alongside (a taxi in the outer lane)
    for (const o of this.boats) {
      if (o === b || !o.active) continue;
      const dx = o.x - b.x, dz = o.z - b.z;
      if (Math.abs(dx * b.hx + dz * b.hz) > b.hl + o.hl + 4) continue;
      const rel = dx * -b.hz + dz * b.hx + off;
      const c = Math.abs(b.hx * o.hx + b.hz * o.hz), el = o.hl * Math.sqrt(Math.max(0, 1 - c * c)) + o.hw * c;
      const room = b.hw + el + 0.6;
      if (want > 0 && rel > off + 0.5) want = Math.max(Math.min(off, 0), Math.min(want, rel - room));
      else if (want < 0 && rel < off - 0.5) want = Math.min(Math.max(off, 0), Math.max(want, rel + room));
    }
    return Math.max(-DODGE, Math.min(DODGE, want));
  }
}

/** The one fleet every boat on the river belongs to. */
export const fleet = new Fleet();
