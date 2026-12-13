// Building the city is one long run of work behind the splash: ~9 s on an M3, longer on a phone. A page is only
// laid out again for a turned phone once it has the main thread back, so a phone turned sideways mid-build (a
// home-screen app launched sideways opens upright and turns) kept the splash portrait-shaped, the rest of the
// screen bare page colour, until the build was done. So the build hands the thread back between its steps
// whenever it has held it for a tenth of a second: a turn is then seen to within a step.
let since = performance.now();

/** `await breathe()` between steps of a long build: a pause (a task's turn) when it's due, otherwise nothing. */
export function breathe() {
  if (performance.now() - since < 100) return null;
  return new Promise((resolve) =>
    setTimeout(() => {
      since = performance.now();
      resolve();
    }, 0),
  );
}
