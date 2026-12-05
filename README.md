# Chicago Streets

A toy-diorama driving game set in downtown Chicago: the Loop, the river, Streeterville and Navy Pier,
built from real map data with Three.js. Flat-shaded, outline-free, cel-lit — drive under the L, over
the river bridges and down Lower Wacker.

**Play:** https://nickjturner.github.io/ChicagoStreets/

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| R | Reset onto the nearest road |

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
