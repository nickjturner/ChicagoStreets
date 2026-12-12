// fullscreen.js — the page's own full-screen switch, for the HUD's fullscreen button. A home-screen app
// (the installed PWA) already runs with no browser bars, so it needs no button. iPhone Safari cannot
// put a page in fullscreen at all, so it gets none either (a button that does nothing is worse than no
// button).

/** Is the page already a home-screen app: its own full screen, with no browser bars? (Android: display-mode
 *  fullscreen from the manifest · iOS: standalone, or the old navigator.standalone flag.) */
export function isAppMode() {
  return !!(
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    navigator.standalone === true
  );
}

/** Can this browser fullscreen the page? (iPhone Safari: no.) */
export function canFullscreen() {
  return typeof document.documentElement.requestFullscreen === 'function';
}

/** Enter fullscreen, or leave it. Browsers only allow this straight from a tap, a click or a key press. */
export function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
    return;
  }
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
}
