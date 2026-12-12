/**
 * Frozen terrain for the benchmarks, so they run offline and against the
 * same ground every time.
 *
 * A *generation* is a directory of snapshots taken together:
 *
 *   tools/benchmark/terrain/<generation>/manifest.json
 *   tools/benchmark/terrain/<generation>/<point id>.terrain.br
 *
 * Each snapshot is one built TerrainGrid: elevation, land classes, the trail
 * and road lines the network is built from, and the area the lines cover.
 * Loading rebuilds the network and distance fields with the current code,
 * so changes to TrailNetwork or the engine are tested against frozen data.
 * Changes to tile fetching or rasterization (the terrain providers,
 * paintLine/paintPolygon) are not: take a new generation for those.
 *
 * Format 2 (brotli): a 4-byte little-endian header length, a JSON header,
 * then binary sections listed in the header, integers as zigzag varints:
 *  - elevation: decimetres, delta-coded along each row
 *  - land: one byte per cell
 *  - lineKinds: one byte (RouteKind) per line
 *  - lineNames: index into header.names + 1 (0 for none), per line
 *  - lineLengths: points per line
 *  - points: decimetres (x, y), delta-coded within each line
 *
 * Lines are stored compactly. Pieces cut at tile edges are joined back up,
 * and vertices that move a line by less than SIMPLIFY_M are dropped, except
 * where the line touches another line's vertex: the network's junctions are
 * shared vertices, so those stay. Format 1 (gzip, Int32 sections,
 * centimetre points, lines as loaded) can still be read.
 *
 * The stored generation is the reference, not the live fetch it came from:
 * rounding and simplification make the rebuilt network differ slightly
 * (a few vertices, well under a percent of trail length).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import TerrainGrid from '../../src/services/simulation/TerrainGrid';
import TrailNetwork, { type Coverage, type RouteKindValue, type RouteLine } from '../../src/services/simulation/TrailNetwork';
import type { GridSpec } from '../../src/services/simulation/TerrainGrid';

export const TERRAIN_DIR = path.resolve(__dirname, 'terrain');
export const SNAPSHOT_EXTENSION = '.terrain.br';
const FORMAT_VERSION = 2;
/** Line points are stored in units of 1/POINT_SCALE metres. */
const POINT_SCALE = 10;
/** Vertices closer than this to the simplified line are dropped (metres). */
const SIMPLIFY_M = 1;
/** Line ends this close are the same point (tile seams), metres. */
const JOIN_M = 0.05;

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
  const elevation: number[] = [];
  for (let row = 0; row < height; row++) {
    let prev = 0;
    for (let col = 0; col < width; col++) {
      const v = Math.round(grid.elevation[row * width + col] * 10);
      elevation.push(v - prev);
      prev = v;
    }
  }
  const lines = compactLines(grid.routeLines ?? []);
  const names: string[] = [];
  const nameIndex = new Map<string, number>();
  const kinds = new Uint8Array(lines.length);
  const nameRefs: number[] = [];
  const lengths: number[] = [];
  const points: number[] = [];
  lines.forEach((line, i) => {
    kinds[i] = line.kind;
    lengths.push(line.points.length);
    let ref = 0;
    if (line.name) {
      let idx = nameIndex.get(line.name);
      if (idx == null) {
        idx = names.length;
        names.push(line.name);
        nameIndex.set(line.name, idx);
      }
      ref = idx + 1;
    }
    nameRefs.push(ref);
    let px = 0;
    let py = 0;
    for (const [x, y] of line.points) {
      const qx = Math.round(x * POINT_SCALE);
      const qy = Math.round(y * POINT_SCALE);
      points.push(qx - px, qy - py);
      px = qx;
      py = qy;
    }
  });

  const parts: [string, Uint8Array][] = [
    ['elevation', writeVarints(elevation)],
    ['land', grid.land],
    ['lineKinds', kinds],
    ['lineNames', writeVarints(nameRefs)],
    ['lineLengths', writeVarints(lengths)],
    ['points', writeVarints(points)],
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
  const raw = Buffer.concat([len, headerBytes, ...parts.map(([, b]) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))]);
  return zlib.brotliCompressSync(raw, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
    },
  });
}

export function decodeTerrain(file: Buffer): TerrainGrid {
  const gzipped = file[0] === 0x1f && file[1] === 0x8b;
  const buf = gzipped ? zlib.gunzipSync(file) : zlib.brotliDecompressSync(file);
  const headerLength = buf.readUInt32LE(0);
  const header = JSON.parse(buf.subarray(4, 4 + headerLength).toString('utf8')) as SnapshotHeader;
  if (header.version !== 1 && header.version !== 2) throw new Error(`Unsupported terrain snapshot version ${header.version}`);
  const v1 = header.version === 1;
  const base = 4 + headerLength;
  const section = (name: string) => {
    const s = header.sections.find(x => x.name === name)!;
    // Copy so typed-array views are aligned.
    return new Uint8Array(buf.subarray(base + s.offset, base + s.offset + s.length));
  };
  const ints = (name: string): ArrayLike<number> => (v1 ? new Int32Array(section(name).buffer) : readVarints(section(name)));

  const grid = new TerrainGrid(header.spec);
  const { width, height } = header.spec;
  const elevation = ints('elevation');
  for (let row = 0; row < height; row++) {
    let v = 0;
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      v += elevation[i];
      grid.elevation[i] = v / 10;
    }
  }
  grid.land.set(section('land'));
  grid.hasElevation = header.hasElevation;

  const scale = v1 ? 100 : POINT_SCALE;
  const kinds = section('lineKinds');
  const nameRefs = ints('lineNames');
  const lengths = ints('lineLengths');
  const points = ints('points');
  const lines: RouteLine[] = [];
  let p = 0;
  for (let i = 0; i < kinds.length; i++) {
    const pts: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (let k = 0; k < lengths[i]; k++) {
      x += points[p++];
      y += points[p++];
      pts.push([x / scale, y / scale]);
    }
    const ref = v1 ? nameRefs[i] : nameRefs[i] - 1;
    lines.push({ points: pts, kind: kinds[i] as RouteKindValue, name: ref >= 0 ? header.names[ref] : undefined });
  }
  if (lines.length) {
    grid.routeLines = lines;
    grid.network = TrailNetwork.fromLines(lines, header.coverage);
    grid.network.setElevation((x, y) => grid.elevationAt(x, y));
  }
  grid.computeDistanceFields();
  return grid;
}

/** Total length of a network's edges, by kind (metres). */
export function networkSummary(network: TrailNetwork | null) {
  const out = { trailM: 0, roadM: 0, nodes: network?.nodeCount ?? 0, junctions: 0, deadEnds: 0 };
  if (!network) return out;
  for (let e = 0; e < network.edgeCount; e++) {
    if (network.edgeKind[e] === 1) out.trailM += network.edgeLength[e];
    else out.roadM += network.edgeLength[e];
  }
  for (let n = 0; n < network.nodeCount; n++) {
    const d = network.degree(n);
    if (d >= 3) out.junctions++;
    else if (d === 1) out.deadEnds++;
  }
  return out;
}

// --- Line compaction ------------------------------------------------------

/** Join pieces cut at tile edges, then simplify, keeping shared vertices. */
export function compactLines(lines: RouteLine[]): RouteLine[] {
  const joined = joinPieces(lines);
  // Vertices within TrailNetwork's 3 m snap of another line's vertex are
  // (or may become) junctions. Buckets of 3 m and their neighbours cover it.
  const B = 3;
  const bucket = (x: number, y: number) => `${Math.round(x / B)},${Math.round(y / B)}`;
  const owners = new Map<string, number>();
  joined.forEach((line, i) => {
    for (const [x, y] of line.points) {
      const k = bucket(x, y);
      const o = owners.get(k);
      if (o == null) owners.set(k, i);
      else if (o !== i) owners.set(k, -1);
    }
  });
  const shared = (x: number, y: number, self: number) => {
    const kx = Math.round(x / B);
    const ky = Math.round(y / B);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const o = owners.get(`${kx + dx},${ky + dy}`);
        if (o != null && o !== self) return true;
      }
    }
    return false;
  };
  return joined.map((line, i) => {
    const keep = new Uint8Array(line.points.length);
    keep[0] = 1;
    keep[line.points.length - 1] = 1;
    line.points.forEach(([x, y], k) => {
      if (shared(x, y, i)) keep[k] = 1;
    });
    // Repeated vertices (a closed loop, a line crossing itself) stay too.
    const seen = new Map<string, number>();
    line.points.forEach(([x, y], k) => {
      const key = bucket(x, y);
      const prev = seen.get(key);
      if (prev != null && k - prev > 1) {
        keep[k] = 1;
        keep[prev] = 1;
      }
      seen.set(key, k);
    });
    let start = 0;
    for (let k = 1; k < line.points.length; k++) {
      if (!keep[k]) continue;
      douglasPeucker(line.points, start, k, keep);
      start = k;
    }
    return { ...line, points: line.points.filter((_, k) => keep[k]) };
  });
}

function joinPieces(lines: RouteLine[]): RouteLine[] {
  const key = ([x, y]: [number, number]) => `${Math.round(x / JOIN_M)},${Math.round(y / JOIN_M)}`;
  const byStart = new Map<string, number[]>();
  lines.forEach((l, i) => {
    if (l.points.length < 2) return;
    const k = key(l.points[0]);
    (byStart.get(k) ?? byStart.set(k, []).get(k)!).push(i);
  });
  const used = new Uint8Array(lines.length);
  const hasPredecessor = new Uint8Array(lines.length);
  lines.forEach(l => {
    for (const j of byStart.get(key(l.points[l.points.length - 1])) ?? []) {
      if (lines[j] !== l && lines[j].kind === l.kind && lines[j].name === l.name) hasPredecessor[j] = 1;
    }
  });
  const out: RouteLine[] = [];
  // Start chains at pieces nothing continues into, then pick up loops.
  const order = [...lines.keys()].sort((a, b) => hasPredecessor[a] - hasPredecessor[b]);
  for (const i of order) {
    if (used[i] || lines[i].points.length < 2) continue;
    used[i] = 1;
    const points = [...lines[i].points];
    for (;;) {
      const next = (byStart.get(key(points[points.length - 1])) ?? []).find(
        j => !used[j] && lines[j].kind === lines[i].kind && lines[j].name === lines[i].name,
      );
      if (next == null) break;
      used[next] = 1;
      points.push(...lines[next].points.slice(1));
    }
    out.push({ points, kind: lines[i].kind, name: lines[i].name });
  }
  return out;
}

/** Mark the vertices between a and b to keep so the line stays within SIMPLIFY_M. */
function douglasPeucker(pts: [number, number][], a: number, b: number, keep: Uint8Array) {
  if (b - a < 2) return;
  const [ax, ay] = pts[a];
  const [bx, by] = pts[b];
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let worst = -1;
  let worstD = SIMPLIFY_M;
  for (let k = a + 1; k < b; k++) {
    const [px, py] = pts[k];
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d > worstD) {
      worstD = d;
      worst = k;
    }
  }
  if (worst < 0) return;
  keep[worst] = 1;
  douglasPeucker(pts, a, worst, keep);
  douglasPeucker(pts, worst, b, keep);
}

// --- Varints --------------------------------------------------------------

function writeVarints(values: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(values.length * 5);
  let p = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    let z = v >= 0 ? v * 2 : -v * 2 - 1;
    while (z >= 128) {
      out[p++] = (z % 128) | 128;
      z = Math.floor(z / 128);
    }
    out[p++] = z;
  }
  return out.slice(0, p);
}

function readVarints(bytes: Uint8Array): number[] {
  const out: number[] = [];
  let z = 0;
  let mul = 1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    z += (b & 127) * mul;
    if (b < 128) {
      out.push(z % 2 ? -(z + 1) / 2 : z / 2);
      z = 0;
      mul = 1;
    } else mul *= 128;
  }
  return out;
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
  /** `open` (USGS 3DEP + OpenStreetMap) or `mapbox`. */
  source: string;
  sourceDescription: string;
  /** Servers the data came from. */
  servers?: string[];
  seed: number;
  pointsPerRegion: number;
  profiles: string[];
  points: TerrainPoint[];
}

/** Stored generations, oldest first; only those from `source` if given. */
export function listGenerations(source?: string): string[] {
  if (!fs.existsSync(TERRAIN_DIR)) return [];
  return fs
    .readdirSync(TERRAIN_DIR)
    .filter(d => fs.existsSync(path.join(TERRAIN_DIR, d, 'manifest.json')))
    .map(d => readManifest(d))
    .filter(m => !source || m.source === source)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(m => m.generation);
}

/** Resolve a generation name, or `latest`: the newest one from `source`. */
export function resolveGeneration(name: string, source?: string): string {
  const all = listGenerations();
  if (name === 'latest') {
    const fromSource = listGenerations(source);
    if (!fromSource.length) {
      throw new Error(`No ${source ?? ''} terrain generations in ${TERRAIN_DIR}. Take one with: npm run benchmark:snapshot`);
    }
    return fromSource[fromSource.length - 1];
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
