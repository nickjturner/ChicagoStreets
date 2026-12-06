# Chicago Streets

A toy-diorama driving game set in downtown Chicago: the Loop, the river, Streeterville, Navy Pier and the
Magnificent Mile up to Division St, built from real map data with Three.js. Flat-shaded, outline-free,
cel-lit — drive under the L, over the river bridges and down Lower Wacker. The lighting follows the
real time in Chicago: the sun takes its true path for today's date, and after dark the windows,
streetlamps, theatre marquee and car lights come on.

**Play:** https://nickjturner.github.io/ChicagoStreets/

**Bi-level River North:** Upper Wabash rides over the streets beneath it: Hubbard and Illinois pass under and come
back up, and Kinzie slopes down into a tunnel mouth below it. Grand drops into a tunnel under the Shops at North Bridge
and a flat Michigan Avenue, Illinois dives into a tunnel just short of Michigan, and Rush passes under the Gwen's bridge
through the North Bridge building. East of Michigan, Illinois runs on from the Cityfront turnaround straight through to
Columbus Drive. Street-level parking lots fill the block between Wabash, Rush, Hubbard and Illinois
and the gaps by Illinois & Columbus and Fairbanks & Ohio: painted stalls, lot lights, an attendant's booth and about a
quarter of the stalls taken.

**Buckingham Fountain** stands in a great pink granite plaza between Columbus Drive and Lake Shore Drive: the
quatrefoil basin with its lawn ring and stone coping, the three-tier pink marble fountain with its tall central jet,
four pairs of bronze sea horses spouting arcs, hedged flower beds along the drives, four little statue fountains and
green-roofed pavilions on the corners, and the round rose gardens north of the plaza. Hand-made grade
separations and lots like these live in the `SURFACE` / `DIVES` / `HOLD` / `LIDS` / `DIPS` / `JOINS` / `LOTS` tables in
`scripts/fetch-chicago.js`.

**Street life:** Michigan Avenue, State Street and Wacker Drive are lined with Chicago's classic dark-green twin-globe
iron lamps, glowing warm white after dark. Tight clusters of blue, red and yellow newspaper boxes stand on the busy
corners of the Loop and River North. On the river, four architecture tour boats cruise alongside four yellow-and-black
water taxis. The taxis keep to the Chicago clock shown in the sky:
they run from 7 am to 9 pm, then tie up at the Riverwalk stops for the night (any without a free berth slip away out
of sight), so the river is quiet in the small hours.

**Eating out:** all year, little sidewalk cafés (bistro tables, planters, a stanchion rope) line the Financial
District's LaSalle, Adams, Monroe and Jackson sidewalks. From May to September the Riverwalk fills with summer patios
(umbrellas, bar counters, strings of warm bulbs), and the 400 block of N Clark St (Kinzie to Hubbard) closes for street
dining: barricades, tables down the middle of the street, lights strung overhead, and traffic routes round it.
Diners fill the tables, and you hear the chatter as you pass.

**Summer in the park** (by the Chicago calendar; preview with `?month=6` … `?month=9`):
- **June and September:** the Blues Festival and the Jazz Festival. A band plays on the Pritzker Pavilion stage, the
  Great Lawn is full of blankets with dancers down at the front, and a pop-up stage by Cloud Gate has its own crowd.
  The singers' soul-revue shuffle drifts over the park.
- **July:** Taste of Chicago's food tents ring Cloud Gate, with people queueing at the hatches. Lollapalooza takes
  over the park east of Millennium Park: a big stage with LED screens and a packed, bouncing crowd, with Wicker Park
  Beats blasting out of the PA as you drive by.
- **August:** Movies in the Park. A big screen on the Pritzker stage plays in the evening, and the lawn is covered in
  picnic blankets. A soft soundtrack drifts over the park.

**Winter** (January and February; preview with `?month=1`): snow covers the sidewalks, plazas, parks and flat roofs,
the trees are frosted and the planters wear snow caps, and the streets turn to grey slush. Your rear wheels leave
dark tire tracks, and so do the cars around you. Two orange Streets & Sanitation salt trucks with yellow plow blades
work the main routes, amber beacons flashing. Along the residential and side streets, folding chairs (and the odd
bucket or cone) hold shovelled-out parking spots: Chicago "dibs".

**The camera** flies like a helicopter chasing the car: it trails a little at speed, swings out wide through
corners so you can see a slide, then settles back behind you. It behaves the same at 60 Hz and on 120 Hz+ displays.

**The edge of the model:** a Chicago-style freight line runs round the west, north and south edges on a
concrete embankment, with steel girder bridges over the river and tunnel portals at the lakefront. A freight
train comes by now and then (it tends to turn up wherever you are). Streets stop at the embankment with a kerb
and a barricade, and the big ones run into dark viaduct openings under the tracks. Past it, the city carries on
for about a block to the model's frame. Near the edge the camera rises, and right beside the wall it looks almost straight down.

**Millennium Park** stands on raised levels, as the real park sits over the rail yards and garages. A 1.6 m
paved deck sits inside a concrete retaining wall along Michigan Ave, with stairs and gentle ramps you can drive
up from Michigan, Randolph, Columbus Dr and Monroe. McCormick Tribune Plaza stays at street level, open to
Michigan Ave. An upper terrace (the hot dog's plaza and the Pritzker Pavilion) overlooks it, with grand stairs
down to the plaza and ramps down to the deck. You'll find:

- Crown Fountain's two glass-block towers either side of a shallow pool you can splash through (their faces
  glow after dark)
- McCormick Tribune Plaza: the cafe's glass front faces tables and umbrellas, or the ice rink with skaters
  from Nov 20 to Jan 31
- a Cloud Gate-sized polished-silver Chicago hot dog curving up at both ends (where the Bean is)
- Wrigley Square's peristyle, the Pritzker Pavilion's trellis over an oval Great Lawn, Lurie Garden, and
  just a few trees

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| R | Tap: next radio station (Blues → House → Indie → Off). Hold: reset onto the nearest road |
| H | Mute / unmute the siren (lights keep flashing) |
| T | Cycle time of day: Live → Dawn → Noon → Dusk → Night |
| 1 – 4 / 0 | Jump to Dawn / Noon / Dusk / Night, or back to Live |
| M | Car Selection Screen (or click the corner garage button): ← → / A D to browse, Enter / Space to pick, Esc / M to close |
| Tab | Big map: the whole city, north up, with you, the objective and a dashed line pointing the way (or click the minimap; Tab / Esc / click to close) |

**Cars and modes:** the Red Sports Car plays **Free Drive**; the Police Cruiser plays **Police Pursuit**; the Fire
Truck plays **Fire Dispatch**; the Ambulance plays **Medevac**; the Import Tuner plays **Street Race**; the Yellow
Cab plays **Taxi Driver**; the red double-decker plays **Open Tour Bus**.

**Taxi Driver:** two or three people stand hailing on street corners round the Loop, River North and Streeterville:
one arm up and waving, with a big yellow diamond spinning over their heads and a yellow diamond on the minimap for
each. Drive near one and you hear their whistle. Pull up beside them under 5 mph and they climb in. The cab's TAXI
topper goes dark, the HUD names where they're going (a landmark or a street corner), and a glowing green ring waits
there. Stop inside it under 5 mph to finish the trip. Every ride is rated out of five stars: you lose one for each
collision on the way (two for a big crash, and smashed street furniture counts) and one for going over the par time
for the distance. The meter (flag fall plus a per-mile rate) and a tip scaled by the stars are shown on a rating card.
Your Fares count, earnings and overall driver rating are saved between visits.

**Open Tour Bus:** an open-top double-decker that starts at the Wrigley Building's gold curb zone on Michigan Avenue.
Hold still there for two seconds and a group of sightseers climbs aboard, filling the top-deck seats one by one, and
a 5:00 clock starts. Eight landmarks show at once as flashing minimap markers and glowing magenta curb rings:
Millennium Park, the Water Tower, the Art Institute, Willis Tower, Daley Plaza, the Merchandise Mart, Navy Pier and
Buckingham Fountain. They're on the minimap (on its rim when out of range), the big map (Tab) and the street all the
time, even before you board: magenta still to see, green once photographed. Pick your own route and order; the arrow
only points you back to the Wrigley Building when it's time. The double-decker is slow to pull away, heavy in the corners and
shrugs off bumps with other cars. Stop in a ring for a Photo Op (camera flashes on the top deck) and that sight is ticked off.
Every photo stop scores 100 × your Sightseeing Combo, which climbs with each landmark you reach cleanly. A collision
resets the combo and costs points and Smoothness. Get back to the Wrigley zone before 0:00 for the tour summary
(sights seen, photo points, the smoothness bonus, knocks, the on-time bonus and time left). Everyone gets off and the
next group boards.

**Medevac:** calls come in for medical emergencies at Loop intersections: someone down on the sidewalk, a patient by a
building entrance, or a crash with the driver beside the smoking car, marked by a pulsing red cross. Pull up and stop:
the rear doors open, two EMTs carry the stretcher out, load the patient and climb back in. Then race the clock to the
nearest hospital drop-off bay (Northwestern Memorial or Lurie Children's) and stop in it: the clock stops, and two of
the hospital's EMTs come out of the emergency entrance with a stretcher, take the patient from the back doors and wheel
them inside.

**Fire Dispatch:** the fire engine handles like the heavy rig it is (slow to pull away, wide in the corners, and other
cars bounce off it). You start parked outside the nearest firehouse. Calls come in for building fires and burning cars at
Loop intersections (the firehouses' dispatch lights flash), with a countdown set by the distance. Pull up close and
slow down and the roof deck gun swings round and puts the fire out. The tank holds enough for two fires; then the
minimap points you back to the nearest firehouse, where driving into the bay refills it and the next calls begin.

Every mode's calls, starts and finishes stay at least a block (120 m) from the boundary freight line, and fleeing
suspects steer away from it.

**Street Race:** the orange Import Tuner lines up beside three rival tuners (a blue coupe with racing stripes, a red
fastback and a green winged coupe) at a Loop intersection, on the street that faces the finish. After a 3-2-1-GO countdown it's a run across the Loop to a checkered finish
junction at another intersection or a landmark (Daley Plaza, Millennium Park, Willis Tower …), which you can arrive at
from any direction. At Buckingham Fountain the finish is out on the plaza right beside the fountain: off Columbus Drive
and up the walk. No race starts or finishes where the previous one did. Rivals take the quickest route on the real street grid — one-way streets
included, either way. Your position and time are on the HUD; the next race lines up a few
seconds after you cross the line.

In the emergency missions (police, fire, ambulance) the lightbar only runs on a live call, and traffic ahead of you pulls over to the curb to let you
through. An objective out of the minimap's range sits on its outline ring, in its direction.

**Police Pursuit:** dispatch calls in a stolen car somewhere in the Loop. It drives like normal traffic until it's on
screen with you, then floors it, weaving through traffic and crashing into what it can't dodge. Follow the minimap blip
(it sits on the rim when the suspect is out of range), catch it, and ram it at 15 mph or more to pull it over. The next
call comes in 5–15 seconds later. Every chase lasts at least a minute; after that, losing sight of the suspect means it
got away.

On phones and tablets (landscape): drag up / down with your **left thumb** to accelerate / brake, and
drag sideways with your **right thumb** to steer. The small car icon in the corner opens the Car Selection Screen (swipe
to browse, tap a car to drive it). Tap the minimap for the big map of the whole city, and tap again to close it. The RADIO button changes station. The game can be added to the home screen as an
app.

**Sound:** everything is synthesised live with the Web Audio API (no audio files; `src/audio/`), starting on your first
key press, click or tap. The car radio has three stations: **Maxwell Street Blues FM** (a slow shuffle 12-bar blues
with electric piano and vinyl crackle), **Warehouse Jams FM** (Chicago house with an acid bassline) and **Wicker Park
Beats** (indie rock with palm-muted guitar chugs). The drums are a synthesised kit, and the guitars run
through a simulated overdrive amp and speaker cabinet. You also hear the engine (revving through the gears), tyre squeal, crash thuds, sirens on a
live call (police wail, ambulance yelp, the fire truck's slow growl), the fire hose, and chimes when a mission succeeds
or fails. Two singers in black suits, hats and dark glasses are always out dancing by their old cruiser somewhere inside
the L's loop (a new spot each visit). Get within a block of them and you hear their harmonica-and-horns shuffle; near
the parade, an upbeat 1960s rock-and-roll groove. The radio fades down while you're close.

## Running locally

```sh
npm install
npm run dev        # http://localhost:5188
npm run build      # static build in dist/
```

The baked map (`public/chicago-loop.json`) is committed. To re-bake it from OpenStreetMap and USGS
elevation data (cached under `scripts/.cache`):

```sh
npm run fetch-map
```

## Data

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
  Open Database License (ODbL).
- Elevation: USGS National Elevation Dataset (10 m), via [OpenTopoData](https://www.opentopodata.org/).
