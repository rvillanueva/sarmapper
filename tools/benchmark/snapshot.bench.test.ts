/**
 * Take a terrain generation: sample the calibration backtest's last known
 * points, fetch their terrain from Mapbox once, and freeze it under
 * tools/benchmark/terrain/<generation>/ (see terrainStore.ts).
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
import { DEFAULT_PROFILES, samplePoints } from './sampling';
import { TERRAIN_DIR, decodeTerrain, encodeTerrain, writeGeneration, type TerrainManifest } from './terrainStore';

it.skipIf(process.env.BENCH_SNAPSHOT !== '1')('takes a terrain generation for the calibration backtest', async () => {
  const generation = process.env.BENCH_GENERATION ?? new Date().toISOString().slice(0, 10);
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
    source: 'Mapbox Terrain-RGB and Streets v8 (z14) tiles, via MapboxTerrainProvider',
    seed,
    pointsPerRegion,
    profiles,
    points: [],
  };
  const grids = new Map<string, TerrainGrid>();
  let bytes = 0;
  for await (const { point, grid } of samplePoints({ seed, pointsPerRegion, profiles })) {
    // Check the round trip before keeping it. Rounding may flip a vertex
    // snap here and there, but no more than that.
    const encoded = encodeTerrain(grid);
    const decoded = decodeTerrain(encoded);
    const edges = grid.network?.edgeA.length ?? 0;
    const edgeDiff = Math.abs((decoded.network?.edgeA.length ?? 0) - edges);
    if (decoded.spec.width !== grid.spec.width || edgeDiff > Math.max(2, edges * 0.001)) {
      throw new Error(`Snapshot of ${point.id} did not round-trip (${edgeDiff} of ${edges} trail edges differ)`);
    }
    bytes += encoded.length;
    manifest.points.push(point);
    grids.set(point.id, grid);
    console.log(
      `${point.id.padEnd(32)} ${point.onTrail ? 'trail' : 'open '} ${grid.spec.width}×${grid.spec.height} @ ${grid.cellSize} m` +
      `  ${(encoded.length / 1024).toFixed(0)} KiB${point.warnings.length ? `  ⚠ ${point.warnings.join('; ')}` : ''}`,
    );
  }
  writeGeneration(manifest, grids);
  console.log(`Wrote ${manifest.points.length} points, ${(bytes / 1024 / 1024).toFixed(1)} MiB, to ${path.join(TERRAIN_DIR, generation)}`);
}, 2 * 60 * 60 * 1000);

function gitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
}
