# Stored terrain for the benchmarks

Each directory is a terrain *generation*: the calibration backtest's sampled
last known points with the terrain around them, frozen so the backtest runs
offline and gives the same answer every time. See `../terrainStore.ts` for the
file format and the "Stored terrain" section of the project README for how to
take and use generations.

Generations ending in `-open` are built from open data and are committed:

- **Elevation:** USGS 3D Elevation Program (3DEP), from the National Map's
  3DEPElevation ImageServer. US Government work, public domain.
- **Trails, roads, streams and water:** © OpenStreetMap contributors, read from
  a [Protomaps](https://protomaps.com) daily planet build. Available under the
  [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/);
  see <https://www.openstreetmap.org/copyright>.

The `*.terrain.gz` files in those generations are derived from OpenStreetMap
data and are made available under the ODbL, with the attribution above. Each
`manifest.json` records the Protomaps build and the date the data was taken.

Generations ending in `-mapbox` are built from Mapbox tiles. Mapbox's terms
restrict storing and redistributing their data, so they are git-ignored and
stay on the machine that took them.
