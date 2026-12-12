// event-log.js — a light record of the city's dynamic events, so you can check they really come out: the
// ambient emergencies (ambient.js), the session's road works, the crane's pipe drop and a bridge lift.
//
//   • every spawn and pack-up goes into a short ring buffer, with a tally per kind for the session
//     (window.cityEvents in the console: .log, .counts, .active());
//   • ?events adds an on-screen panel (left, under the street banner) listing what is out right now —
//     kind, distance, age and street — with the session's tally under it, and echoes each spawn and
//     pack-up to the console.
// Nothing here changes the game: it only watches.
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const EVENT_DEBUG = params.has('events');

const LOG_MAX = 80;
const log = [];
const counts = {};
let clock = 0; // s of play, advanced by the panel's update

/** Note an event coming out (`what` 'spawn') or packing up ('clear'), with where it is. */
export function logEvent(what, kind, info = {}) {
  if (what === 'spawn') counts[kind] = (counts[kind] ?? 0) + 1;
  const entry = { t: Math.round(clock * 10) / 10, what, kind, ...info };
  log.push(entry);
  if (log.length > LOG_MAX) log.shift();
  if (EVENT_DEBUG) console.info(`[events] ${what} ${kind}${info.street ? ` · ${info.street}` : ''}${info.dist != null ? ` · ${Math.round(info.dist)} m` : ''}`, entry);
}

export const cityEvents = { log, counts, active: () => [] };
if (typeof window !== 'undefined') window.cityEvents = cityEvents;

/**
 * The ?events panel: a small monospace list in the top-left corner, refreshed four times a second.
 * `source()` gives the live markers ({ kind, x, z, street?, age? }); the player's spot gives the distances.
 */
export class EventPanel {
  constructor(source) {
    this.source = source;
    cityEvents.active = source;
    this.t = 0;
    if (!EVENT_DEBUG || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.id = 'event-debug';
    Object.assign(el.style, {
      position: 'fixed', left: '8px', top: '96px', zIndex: 60, pointerEvents: 'none',
      font: '11px/1.35 ui-monospace, Menlo, monospace', color: '#f4f2ff', whiteSpace: 'pre',
      background: 'rgba(24,20,48,0.72)', padding: '6px 8px', borderRadius: '6px', maxWidth: '46vw', overflow: 'hidden',
    });
    document.body.appendChild(el);
    this.el = el;
  }

  update(dt, px, pz) {
    clock += dt;
    if (!this.el || (this.t -= dt) > 0) return;
    this.t = 0.25;
    const list = this.source().map((m) => ({ ...m, d: Math.hypot(m.x - px, m.z - pz) })).sort((a, b) => a.d - b.d);
    const lines = ['CITY EVENTS'];
    for (const m of list) {
      const age = m.age != null ? ` ${Math.round(m.age)}s` : '';
      lines.push(`${m.kind.padEnd(9)} ${String(Math.round(m.d)).padStart(4)} m${age.padStart(5)}  ${(m.street ?? '').slice(0, 22)}`);
    }
    const tally = Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(' · ');
    lines.push('', `seen this session: ${tally || '—'}`);
    this.el.textContent = lines.join('\n');
  }
}
