# Building landmarks

How to design and build a landmark so it is recognisable from the car, plain where it can be, and cheap to draw.

The short version:

1. Work from photos. Get the outline and the big shapes right before any detail.
2. Model only what the two driving cameras can see. Paint the rest.
3. Spend triangles on the few things people recognise the place by.
4. Count before you cut, and look at before and after pictures before you call it done.

## What the player sees

There are two views to design for:

- **The chase camera**, low behind the car, looking along the street. It sees the first two or three floors best.
- **The helicopter camera**, up to about 60 m. It sees roofs, setbacks and the upper walls, from far enough away that
  small depth disappears.

Nobody sees the back of a column, the top of a high ledge, the inside of a deep recess, or a wall that faces an alley.
Put the work into the street fronts first. Skyline tops matter less:
get a tower's outline right, then keep its top plain, since it is only ever seen from a distance.

## What to model and what to paint

| Model it | Paint it |
|---|---|
| The outline: gables, towers, setbacks, roofs | Anything less than about 0.2 m deep |
| Porches, canopies and signs that stand out over the walk | Windows above the lowest floors |
| Ground-floor openings and big arches you drive past | The small blocks under a cornice |
| The front half of large columns | Stone courses, shingles, bricks, timbering, tiles |
| One or two cornices or belts that cast a shadow | Carving, panels, lettering, neon |

Never build:

- faces against a wall, under a soffit or above eye level that no camera reaches;
- repeated thin pieces one at a time (wheat stalks, arrows, railings, beads). Make one solid shape of the bundle, or
  paint it;
- a detail only a still picture taken from a metre away would show;
- long railings, steps or slats in short pieces. Run each piece from bend to bend, and keep steps close in tone, or a big
  flight shimmers from the air.

River, alley and rear walls stay nearly flat.

## Design rules

- **Keep it plain.** Simple mouldings with the right shape and depth beat carved patterns. When unsure, leave it out.
- **Colour does the detailing.** A few crisp, flat areas of light and dark read better than texture. Shadows should be a
  darker tone of the material's own colour. Near-black lines look drawn on.
- **No shops where there are none.** Give a building shop windows only if the real one has them.
- **No real branding.** Signs are generic (PUB, THEATRE, LIBRARY) with no logos, slogans or business names. The style of
  the lettering can follow the real sign.
- **Draw special lettering as shapes** on the canvas, not with a named font: fonts differ from device to device.
- **Match the neighbours.** One finished building makes the one next to it look unfinished.
- **Glass looks like the other glass.** Paint it as `block-37.js`, `chase-tower.js` and `riverfront-store.js` do: a muted
  grey-blue, darker at the foot, slim metal joints, a row of ceiling lights, dull gold after dark. No see-through walls on
  an empty building, no bright streaks, and no shader of its own.
- **Long railings are where triangles go.** Posts and bars as boxes cost over a third of the riverfront walk. Use `rail` in
  `riverfront-store.js`: one swept top rail, flat strips for the middle rail and posts, posts 8.5 m apart.
- **Build the ground too.** Steps, terraces and river walls are part of how a place is recognised. A terrace below street
  level is cut out of the bank with `cut` (`riverfront-store.js`), a sunken plaza inside a block with `map.pits`
  (`chase-plaza.js`).
  Cut everything that lies on that ground: land, sidewalk slab, lawn, `map.plazas` paving and railing. Give it a place in
  `ctx.lowGrounds` and boxes for the camera, and check it from the car's own view down there.
- **Light it for night.** Windows, doors, lamps and neon each need their after-dark paint.
- **Check the ground.** Next to river bridges the street can sag under a long front. Fix that with a level zone
  (`map.flats`), not by bending the building.

## Triangle budget

| What | Aim for |
|---|---|
| A single shopfront or small building | 300 to 1,000 |
| A typical landmark | 3,000 to 5,000 |
| A large or very ornate one | up to about 10,000 |
| A statue you drive past | about 500 |
| A star sculpture, such as an Art Institute lion | about 1,200 near, 500 far |
| A decoration, such as a wreath or a lamp | under 500, far less if repeated |

Current examples: the pub on Wabash 340, the Newberry Library 3,300, the Palmer House 6,900, City Hall 9,400.

Count with:

```sh
node scripts/landmark-triangles.mjs                  # every landmark, heaviest first
node scripts/landmark-triangles.mjs 147489621        # one building, by its OpenStreetMap way id
node scripts/landmark-triangles.mjs artinst          # one baked landmark, by kind
node scripts/landmark-triangles.mjs pierGround       # Navy Pier's terrace, stairs, decks, rails and plazas
```

For a single building it also lists the source lines that cost the most. Look there first: the big costs are usually
lamps, column capitals and repeated blocks, not walls.

## Building one

1. **Find it.** Look the building up in `data/chicago-loop.json` by its OSM way id: outline (`o`), height (`H`), parts,
   and the shops mapped on it (`pois`). Check the height, because some are guesses.
2. **Collect photos** (Wikimedia Commons is good) of the whole front, the street level, and any sign close up.
3. **Take "before" pictures** from fixed camera spots, so the same views can be compared later.
4. **Write one module**, `src/<name>.js`, with a header comment saying what it is and what it was drawn from. Export its
   entry: `[[ID, { id: ID, wall, fam, build }]]`.
5. **Register it** in `src/signature.js`. The header there lists every option. The common ones:
   - `noShops`: no generated shopfronts or scaffolds on this building.
   - `ownFront: 'bar'`: your module draws that one mapped business. The building's other shops stay generated.
   - `H`, `parts`: replace a wrong height or massing.
6. **Return** `{ top, solid, overhangs }` from `build`: the roof height for the camera, the height below which it hides
   what is behind it, and anything that hangs over the sidewalk, so scaffolds avoid it.
7. **Check it** with the list at the end.

`src/wabash-pub.js` is the best small example, and `src/newberry.js` the best whole building.

## The kits

`src/facade-kit.js` and `src/loop-kit.js` work in a wall's own frame: `t` metres along it, `y` up, `n` out of it.

| Helper | Use |
|---|---|
| `front(B, dress, p, q, inside)` | A wall from `p` to `q`. Give them left to right as seen from the street, or lettering comes out mirrored |
| `W.panel`, `W.skin`, `W.pane` | A painted rectangle, a painted shape with holes, the glass in an opening |
| `W.rib`, `W.sill`, `W.strips` | An upright strip, a ledge, flat strips, all without their hidden faces. Prefer them to `W.box` |
| `W.cove` with `brackets` paint | The row of blocks under a cornice, as one leaning painted band |
| `W.archivolt(..., flat)` | An arch moulding. Pass `true` for `flat` above the street |
| `grid(W, { flat: height })` | Floors of windows: cut into the wall below that height, painted from there up |
| `oriel(..., { tall: 3 })` | Bay windows, drawn three floors at a time |
| `giant` | A large column, front half only |
| `shopFront` | A shop window with a room behind it. Use this rather than flat painted glass |
| `band` | A moulding round the whole building. `skip` leaves out the sides nobody sees |

A `Dress` holds the painted faces and draws them as one mesh. Each region has a paint function, called once for daytime
and once with `emit` set for what glows at night. Each atlas costs memory on phones, so use the smallest size that still
looks sharp and share regions between bays. Beyond 160 m the game paints it at a quarter of the size, so size line widths
and shadows in metres, never pixels. All the atlases together share one limit (64 MB on phones): when a street needs more
than that close up, its farther fronts stay in the small size.

### Sculptures

Sculpt finely, then simplify. That looks far better than sculpting coarsely to the same count (`simplify` in
`src/lion-sculpt.js`). Give the face and other key features more weight, let flat areas become a few large triangles, and
use painted light and dark facets for hair or folds. Use a plain block for the base.

## Easy mistakes

- Glass set deeper than the building's inner wall disappears. Keep it in front.
- The ordinary wall has its own ledges, which can poke through a shallow panel laid over it. Stand the panel further out.
- Surfaces a hair apart flicker. Either separate them clearly or make them flush.
- Browns come out redder and darker in the game than their hex colour. Choose lighter, greyer ones.
- Browser pictures taken too early show a half-built city. Wait for it to load and retake them.
- A change to a kit changes every building that uses it. Look at some of the others too.

## Before you call it done

- [ ] Recognisable from the car without reading the sign.
- [ ] Looked at from up and down the street, across it, from helicopter height, and close up.
- [ ] Looked at after dark, and in winter if it has seasonal parts.
- [ ] Both sides of a hanging sign read the right way round.
- [ ] Triangles counted, and the most expensive lines questioned.
- [ ] Compared with the "before" pictures from the same spots.
- [ ] `npm run build` and `npm run check:routes` pass.
