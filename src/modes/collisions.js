// collisions.js — the two collision tiers the mission modes score against.
//
//   • Major: another vehicle, a building or any solid static obstacle. The player's raw `impact`
//     (m/s of closing speed, set in car.js) is past IMPACT_MAJOR — and past IMPACT_BIG for a hard crash.
//   • Minor: a smashable street prop — a rental bike rack, a street sign, a bollard, a trash can, a
//     newspaper box or a bus shelter. props.js counts them on the player as `player.minors`.
//
// Each mode spends its own budget on a major collision (a star, a chunk of the patient's stability, a
// slice of calm, points off a bust). A minor collision costs MINOR_SHARE of that budget, so knocking a
// bike rack over is a real knock but never the price of hitting a car or a wall.
export const IMPACT_MAJOR = 3.5; // m/s of closing speed that counts as a major collision
export const IMPACT_BIG = 10; // … and as a hard crash (two majors)
export const MINOR_SHARE = 0.25; // a minor collision counts this much of a major one
