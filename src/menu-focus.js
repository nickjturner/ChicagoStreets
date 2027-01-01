// menu-focus.js — moving a menu's focus with a game controller. While the controller was the last thing used, <html>
// has the class `pad-nav` and the focused control wears a bold ring (style.css): the browser's own :focus-visible is a
// hairline on some buttons, and in Safari may not show at all once the mouse or a finger has been used.
let on = false;
const set = (v) => { if (v !== on) { on = v; document.documentElement.classList.toggle('pad-nav', v); } };
export const padNav = () => set(true);
if (typeof window !== 'undefined') for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => set(false), true);

/**
 * The control to go to from `from` in the direction (dx, dy), by where they sit on the screen: the nearest that way,
 * those in line with it first. Nothing further that way: sideways it wraps to the next / previous in page order
 * (down and up stay put). null when there is nowhere to go.
 */
export function nextFocus(list, from, dx, dy) {
  const i = list.indexOf(from);
  if (i < 0) return list[0] ?? null;
  const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bd = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2 - ax, y = b.top + b.height / 2 - ay;
    const along = dx ? x * dx : y * dy, off = dx ? Math.abs(y) : Math.abs(x);
    if (along < 4 || (dx && off > (a.height + b.height) / 2)) continue; // (sideways: only along its own row)
    const d = along + off * (dx ? 2 : 0.4);
    if (d < bd) { bd = d; best = el; }
  }
  if (best || !dx) return best;
  return list[(i + dx + list.length) % list.length];
}
