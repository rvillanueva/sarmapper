/**
 * Frozen terrain for the benchmarks, so they run offline and against the
 * same ground every time.
 *
 * A *generation* is a directory of snapshots taken together:
 *
 *   tools/benchmark/terrain/<generation>/manifest.json
 *   tools/benchmark/terrain/<generation>/<point id>.terrain.gz
 *
 * Each snapshot is one built TerrainGrid: elevation, land classes, the trail
 * and road lines the network is built from, and the area the lines cover.
 * Loading rebuilds the network and distance fields with the current code,
 * so changes to TrailNetwork or the engine are tested against frozen data.
 * Changes to tile fetching or rasterization (MapboxTerrainProvider,
 * paintLine/paintPolygon) are not: take a new generation for those.
 *
 * Format (gzipped): a 4-byte little-endian header length, a JSON header,
 * then binary sections listed in the header:
 *  - elevation: Int32, decimetres, delta-coded along each row
 *  - land: Uint8 land classes
 *  - lineKinds: Uint8 RouteKind per line; lineNames: Int32 index into
 *    header.names (−1 for none); lineLengths: Int32 points per line
 *  - points: Int32 centimetres (x, y), delta-coded within each line
 *
 * Rounding can move a vertex across a snapping threshold in TrailNetwork,
 * so a rebuilt network can differ from the live one by an edge or two in
 * tens of thousands. The stored generation is the reference, not the live
 * fetch it came from.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import TerrainGrid from '../../src/services/simulation/TerrainGrid';
import TrailNetwork, { type Coverage, type RouteKindValue, type RouteLine } from '../../src/services/simulation/TrailNetwork';
import type { GridSpec } from '../../src/services/simulation/TerrainGrid';

export const TERRAIN_DIR = path.resolve(__dirname, 'terrain');
const FORMAT_VERSION = 1;
/** Line points are stored in units of 1/POINT_SCALE metres. */
const POINT_SCALE = 100;

interface SnapshotHeader {
  version: number;
  spec: GridSpec;
  hasElevation: boolean;
  coverage: Coverage | null;
  names: string[];
  sections: { name: string; offset: number; length: number }[];
}

export function encodeTerrain(grid: TerrainGrid): Buffer {
  const { width, height } = grid.spec;
  const elevation = new Int32Array(width * height);
  for (let row = 0; row < height; row++) {
    let prev = 0;
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const v = Math.round(grid.elevation[i] * 10);
      elevation[i] = v - prev;
      prev = v;
    }
  }
  const lines = grid.routeLines ?? [];
  const names: string[] = [];
  const nameIndex = new Map<string, number>();
  const kinds = new Uint8Array(lines.length);
  const nameRefs = new Int32Array(lines.length);
  const lengths = new Int32Array(lines.length);
  const pointCount = lines.reduce((n, l) => n + l.points.length, 0);
  const points = new Int32Array(pointCount * 2);
  let p = 0;
  lines.forEach((line, i) => {
    kinds[i] = line.kind;
    lengths[i] = line.points.length;
    if (line.name) {
      let idx = nameIndex.get(line.name);
      if (idx == null) {
        idx = names.length;
        names.push(line.name);
        nameIndex.set(line.name, idx);
      }
      nameRefs[i] = idx;
    } else nameRefs[i] = -1;
    let px = 0;
    let py = 0;
    for (const [x, y] of line.points) {
      const qx = Math.round(x * POINT_SCALE);
      const qy = Math.round(y * POINT_SCALE);
      points[p++] = qx - px;
      points[p++] = qy - py;
      px = qx;
      py = qy;
    }
  });

  const parts: [string, Uint8Array][] = [
    ['elevation', new Uint8Array(elevation.buffer)],
    ['land', grid.land],
    ['lineKinds', kinds],
    ['lineNames', new Uint8Array(nameRefs.buffer)],
    ['lineLengths', new Uint8Array(lengths.buffer)],
    ['points', new Uint8Array(points.buffer)],
  ];
  const sections: SnapshotHeader['sections'] = [];
  let offset = 0;
  for (const [name, bytes] of parts) {
    sections.push({ name, offset, length: bytes.byteLength });
    offset += bytes.byteLength;
  }
  const header: SnapshotHeader = {
    version: FORMAT_VERSION,
    spec: grid.spec,
    hasElevation: grid.hasElevation,
    coverage: grid.network?.coverage ?? null,
    names,
    sections,
  };
  const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(headerBytes.length, 0);
  return zlib.gzipSync(Buffer.concat([len, headerBytes, ...parts.map(([, b]) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))]), { level: 9 });
}

export function decodeTerrain(gz: Buffer): TerrainGrid {
  const buf = zlib.gunzipSync(gz);
  const headerLength = buf.readUInt32LE(0);
  const header = JSON.parse(buf.subarray(4, 4 + headerLength).toString('utf8')) as SnapshotHeader;
  if (header.version !== FORMAT_VERSION) throw new Error(`Unsupported terrain snapshot version ${header.version}`);
  const base = 4 + headerLength;
  const section = (name: string) => {
    const s = header.sections.find(x => x.name === name)!;
    // Copy so typed-array views are aligned.
    return new Uint8Array(buf.subarray(base + s.offset, base + s.offset + s.length)).buffer;
  };

  const grid = new TerrainGrid(header.spec);
  const { width, height } = header.spec;
  const elevation = new Int32Array(section('elevation'));
  for (let row = 0; row < height; row++) {
    let v = 0;
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      v += elevation[i];
      grid.elevation[i] = v / 10;
    }
  }
  grid.land.set(new Uint8Array(section('land')));
  grid.hasElevation = header.hasElevation;

  const kinds = new Uint8Array(section('lineKinds'));
  const nameRefs = new Int32Array(section('lineNames'));
  const lengths = new Int32Array(section('lineLengths'));
  const points = new Int32Array(section('points'));
  const lines: RouteLine[] = [];
  let p = 0;
  for (let i = 0; i < kinds.length; i++) {
    const pts: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (let k = 0; k < lengths[i]; k++) {
      x += points[p++];
      y += points[p++];
      pts.push([x / POINT_SCALE, y / POINT_SCALE]);
    }
    lines.push({ points: pts, kind: kinds[i] as RouteKindValue, name: nameRefs[i] >= 0 ? header.names[nameRefs[i]] : undefined });
  }
  if (lines.length) {
    grid.routeLines = lines;
    grid.network = TrailNetwork.fromLines(lines, header.coverage);
    grid.network.setElevation((x, y) => grid.elevationAt(x, y));
  }
  grid.computeDistanceFields();
  return grid;
}

export interface TerrainPoint {
  id: string;
  file: string;
  region: string;
  environment: string;
  terrain: string;
  lkp: { lng: number; lat: number };
  /** Whether the point was moved onto a trail (a trailhead-like start). */
  onTrail: boolean;
  /** Random direction of travel used for the backtest, degrees from north. */
  travelBearingDeg: number;
  /** Radius of terrain around the point, metres. */
  radiusM: number;
  warnings: string[];
}

export interface TerrainManifest {
  generation: string;
  createdAt: string;
  /** Git commit the snapshots were taken with, if known. */
  commit: string | null;
  source: string;
  seed: number;
  pointsPerRegion: number;
  profiles: string[];
  points: TerrainPoint[];
}

export function listGenerations(): string[] {
  if (!fs.existsSync(TERRAIN_DIR)) return [];
  return fs
    .readdirSync(TERRAIN_DIR)
    .filter(d => fs.existsSync(path.join(TERRAIN_DIR, d, 'manifest.json')))
    .sort();
}

/** Resolve a generation name, or the newest one for `latest`. */
export function resolveGeneration(name: string): string {
  const all = listGenerations();
  if (name === 'latest') {
    if (!all.length) throw new Error(`No terrain generations in ${TERRAIN_DIR}. Take one with: npm run benchmark:snapshot`);
    return all[all.length - 1];
  }
  if (!all.includes(name)) throw new Error(`Terrain generation "${name}" not found. Available: ${all.join(', ') || 'none'}`);
  return name;
}

export function readManifest(generation: string): TerrainManifest {
  return JSON.parse(fs.readFileSync(path.join(TERRAIN_DIR, generation, 'manifest.json'), 'utf8'));
}

export function loadSnapshot(generation: string, point: TerrainPoint): TerrainGrid {
  return decodeTerrain(fs.readFileSync(path.join(TERRAIN_DIR, generation, point.file)));
}

export function writeGeneration(manifest: TerrainManifest, grids: Map<string, TerrainGrid>) {
  const dir = path.join(TERRAIN_DIR, manifest.generation);
  fs.mkdirSync(dir, { recursive: true });
  for (const point of manifest.points) fs.writeFileSync(path.join(dir, point.file), encodeTerrain(grids.get(point.id)!));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
}
