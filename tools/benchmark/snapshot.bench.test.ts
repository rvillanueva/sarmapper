/**
 * Take a terrain generation: sample the calibration backtest's last known
 * points, fetch their terrain once, and freeze it under
 * tools/benchmark/terrain/<generation>-<source>/ (see terrainStore.ts).
 *
 * BENCH_SOURCE=open (default) uses USGS 3DEP elevation and OpenStreetMap
 * (OpenDataTerrainProvider): these generations can be committed, with the
 * attribution in tools/benchmark/terrain/README.md. BENCH_SOURCE=mapbox
 * uses Mapbox tiles, as the app does; those stay local (git-ignored).
 *
 *   npm run benchmark:snapshot
 *   BENCH_GENERATION=2026-12-winter BENCH_POINTS=3 npm run benchmark:snapshot
 *
 * Skipped by a plain `npm run benchmark` (it needs BENCH_SNAPSHOT=1, which
 * the script sets).
 *
 * Settings: BENCH_GENERATION (default: today's date), BENCH_POINTS per
 * region (default 2), BENCH_SEED (default 1), BENCH_PROFILES (the profiles
 * whose distance rings the stored radius must cover).
 *
 * Calibration runs then read the newest generation, or the one named in
 * BENCH_TERRAIN. Take a new generation when the map data or the tile
 * loading changes; keep old ones to compare against.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import type TerrainGrid from '../../src/services/simulation/TerrainGrid';
import OpenDataTerrainProvider from './OpenDataTerrainProvider';
import { DEFAULT_PROFILES, createSource, samplePoints, type TerrainSourceName } from './sampling';
import { TERRAIN_DIR, decodeTerrain, encodeTerrain, networkSummary, writeGeneration, type TerrainManifest } from './terrainStore';

it.skipIf(process.env.BENCH_SNAPSHOT !== '1')('takes a terrain generation for the calibration backtest', async () => {
  const sourceName = (process.env.BENCH_SOURCE ?? 'open') as TerrainSourceName;
  if (sourceName !== 'open' && sourceName !== 'mapbox') throw new Error(`BENCH_SOURCE must be open or mapbox, not ${sourceName}`);
  // The source is part of the name, so Mapbox generations can be kept out of git.
  const base = process.env.BENCH_GENERATION ?? new Date().toISOString().slice(0, 10);
  const generation = base.endsWith(`-${sourceName}`) ? base : `${base}-${sourceName}`;
  const pointsPerRegion = Number(process.env.BENCH_POINTS ?? 2);
  const seed = Number(process.env.BENCH_SEED ?? 1);
  const profiles = process.env.BENCH_PROFILES?.split(',') ?? DEFAULT_PROFILES;
  if (fs.existsSync(path.join(TERRAIN_DIR, generation))) {
    throw new Error(`Terrain generation "${generation}" already exists; pick another BENCH_GENERATION.`);
  }

  const manifest: TerrainManifest = {
    generation,
    createdAt: new Date().toISOString(),
    commit: gitCommit(),
    source: sourceName,
    sourceDescription: '',
    seed,
    pointsPerRegion,
    profiles,
    points: [],
  };
  const source = createSource(sourceName, m => console.log(m));
  manifest.sourceDescription = source.description;
  const grids = new Map<string, TerrainGrid>();
  let bytes = 0;
  for await (const { point, grid } of samplePoints({ seed, pointsPerRegion, profiles, source })) {
    // Check the round trip before keeping it. Rounding and simplification
    // may move a vertex here and there, but the network must hold.
    const encoded = encodeTerrain(grid);
    const decoded = decodeTerrain(encoded);
    const before = networkSummary(grid.network);
    const after = networkSummary(decoded.network);
    const off = (a: number, b: number, tolerance: number) => Math.abs(a - b) > Math.max(2, Math.abs(a) * tolerance);
    if (
      decoded.spec.width !== grid.spec.width ||
      off(before.trailM, after.trailM, 0.005) ||
      off(before.roadM, after.roadM, 0.005) ||
      off(before.junctions, after.junctions, 0.01) ||
      off(before.deadEnds, after.deadEnds, 0.01)
    ) {
      throw new Error(`Snapshot of ${point.id} did not round-trip: ${JSON.stringify({ before, after })}`);
    }
    bytes += encoded.length;
    manifest.points.push(point);
    grids.set(point.id, grid);
    console.log(
      `${point.id.padEnd(32)} ${point.onTrail ? 'trail' : 'open '} ${grid.spec.width}×${grid.spec.height} @ ${grid.cellSize} m` +
      `  ${(encoded.length / 1024).toFixed(0)} KiB  trail ${(after.trailM / 1000).toFixed(0)} km (${pct(after.trailM, before.trailM)})` +
      `  junctions ${after.junctions} (${pct(after.junctions, before.junctions)})${point.warnings.length ? `  ⚠ ${point.warnings.join('; ')}` : ''}`,
    );
  }
  if (source instanceof OpenDataTerrainProvider) {
    manifest.servers = ['elevation.nationalmap.gov (3DEPElevation ImageServer)', `build.protomaps.com/${source.build}.pmtiles`];
  }
  writeGeneration(manifest, grids);
  console.log(`Wrote ${manifest.points.length} points, ${(bytes / 1024 / 1024).toFixed(1)} MiB, to ${path.join(TERRAIN_DIR, generation)}`);
}, 2 * 60 * 60 * 1000);

function pct(a: number, b: number) {
  const d = b ? ((a - b) / b) * 100 : 0;
  return `${d >= 0 ? '+' : ''}${d.toFixed(2)}%`;
}

function gitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
}
