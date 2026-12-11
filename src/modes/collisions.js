// collisions.js — the three hit tiers every mode scores against.
//
//   • Major: another vehicle or a solid static object at 15 mph or more. car.js sets the player's raw
//     `impact` (m/s of closing speed), and IMPACT_MAJOR is 15 mph in m/s.
//   • Minor: another vehicle or a solid static object under 15 mph — a real knock, but a light one.
//   • Bump: a destructible object/prop — a rental bike rack, a street sign, a bollard, a trash can, a
//     newspaper box or a bus shelter. props.js counts them on the player as `player.bumps`.
//
// These are arcade weights, not a simulation: KNOCK is the share of a mode's collision budget each tier
// spends (a Major pays in full, a Minor about a third, a Bump a fifth). A Bump always costs something —
// never free — but it is never the price of hitting a car or a wall.
export const MPH = 0.44704; // m/s per mph
export const IMPACT_MAJOR = 15 * MPH; // m/s: 15 mph — at or above it, a vehicle/static hit is Major
export const IMPACT_TOUCH = 0.8; // m/s: a lighter scrape than this is not counted as a hit at all
export const KNOCK = { major: 1, minor: 0.35, bump: 0.2 }; // share of a mode's collision budget

/** The tier of a non-prop hit at closing speed `impact` (m/s): 'major', 'minor' or null (a scrape). */
export function hitTier(impact) {
  return impact >= IMPACT_MAJOR ? 'major' : impact >= IMPACT_TOUCH ? 'minor' : null;
}
