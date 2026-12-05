# Chicago Streets

A toy-diorama driving game set in downtown Chicago: the Loop, the river, Streeterville, Navy Pier and the
Magnificent Mile up to Division St, built from real map data with Three.js. Flat-shaded, outline-free,
cel-lit — drive under the L, over the river bridges and down Lower Wacker. The lighting follows the
real time in Chicago: the sun takes its true path for today's date, and after dark the windows,
streetlamps, theatre marquee and car lights come on.

**Play:** https://nickjturner.github.io/ChicagoStreets/

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| R | Reset onto the nearest road |
| T | Cycle time of day: Live → Dawn → Noon → Dusk → Night |
| 1 – 4 / 0 | Jump to Dawn / Noon / Dusk / Night, or back to Live |
| M | Switch mode: Free Drive ↔ Police Pursuit (or tap the corner button) |

**Police Pursuit:** dispatch calls in a stolen car somewhere in the Loop. Follow the minimap arrow, catch it, and ram it at
15 mph or more to pull it over. Then the next call comes in.

On phones and tablets (landscape): drag sideways with your **left thumb** to steer, and drag up / down
with your **right thumb** to accelerate / brake. There are no on-screen buttons.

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
