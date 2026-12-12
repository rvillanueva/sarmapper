import TerrainGrid, { Land } from './TerrainGrid';
import { distanceTail, runSimulation, type SimulationParams, type SimulationStats } from './engine';
import { containmentThresholds, findHotspots, gaussianBlur } from './hotspots';
import { traceLabels, traceLevels, type Polygon } from './contours';
import { getMovementProfile, withOverrides, type ProfileOverrides, type StrategyId } from './strategies';
import { RouteKind } from './TrailNetwork';
import type { LngLatLike } from './projection';

/** Everything needed to run one simulation; plain data, so it can go to a worker. */
export interface SimulationRequest {
  ipp: LngLatLike;
  direction?: LngLatLike | null;
  behavior: {
    hierarchy: string[];
    /** LPB straight-line distance quantiles in km. */
    distances: number[];
    /** LPB dispersion-angle quantiles in degrees. */
    dispersionAngles?: number[] | null;
  };
  agents?: number;
  seed?: number;
  hoursElapsed?: number | null;
  trackCount?: number;
  /** Override the movement profile chosen from the hierarchy. */
  profile?: ProfileOverrides;
  /** Start subjects on the trail network and walk it (experimental). */
  walkTrails?: boolean;
  /**
   * Pilot runs used to narrow the starting headings so the final dispersion
   * matches LPB (see calibrateDispersion). 0 turns the correction off.
   * Default 2.
   */
  dispersionPilots?: number;
}

export interface SimulationHotspot {
  rank: number;
  lng: number;
  lat: number;
  probability: number;
  areaKm2: number;
  relativePeak: number;
  /** Centred on the IPP, where the IPP marker would hide its badge. */
  nearIpp: boolean;
}

/**
 * A stretch of trail or road between junctions (at most ~1.5 km), ranked by
 * the share of simulated subjects who ended on or beside it. These are
 * hasty-search assignments: subjects found on a trail are usually found by
 * the first teams sent along it.
 */
export interface SimulationTrailSegment {
  rank: number;
  probability: number;
  lengthKm: number;
  kind: 'trail' | 'road';
  name: string | null;
  /** Point on the segment halfway along it. */
  lng: number;
  lat: number;
  coordinates: [number, number][];
}

/** Segments holding less than this share of subjects are not reported. */
const MIN_SEGMENT_PROBABILITY = 0.005;
const MAX_SEGMENTS = 25;

export interface SimulationOutput {
  grid: {
    width: number;
    height: number;
    cellSize: number;
    /** Corners as [lng, lat] in Mapbox image-source order: NW, NE, SE, SW. */
    corners: [[number, number], [number, number], [number, number], [number, number]];
  };
  /** Smoothed probability of final location per cell (sums to ~1). */
  density: Float32Array;
  /** Relative frequency of travel through each cell (sums to 1). */
  pathDensity: Float32Array;
  /** Density thresholds enclosing 25/50/75/95% of the probability. */
  containment: { levels: number[]; thresholds: number[] };
  /** Smoothed containment regions, one MultiPolygon per level in CONTOUR_LEVELS (`level` in whole percent). */
  containmentPolygons: GeoFeatureCollection<{ level: number }>;
  /** Smoothed outline of each hotspot's basin. */
  hotspotPolygons: GeoFeatureCollection<{ rank: number; probability: number; areaKm2: number }>;
  hotspots: SimulationHotspot[];
  /** Ranked trail and road segments (empty without a route network). */
  trailSegments: SimulationTrailSegment[];
  tracks: { strategy: StrategyId; onRoute: boolean; coordinates: [number, number][] }[];
  stats: SimulationStats;
  terrain: { hasElevation: boolean; trailCells: number; roadCells: number; waterCells: number; streamCells: number };
  warnings: string[];
}

export const CONTAINMENT_LEVELS = [0.25, 0.5, 0.75, 0.95];
/** Containment levels drawn as lines on the map. */
export const CONTOUR_LEVELS = [0.5, 0.75, 0.95];

export interface GeoFeatureCollection<P> {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: P;
    geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] };
  }[];
}

/** Pilot runs for the dispersion correction, and agents in each. */
const DISPERSION_PILOTS = 2;
const PILOT_AGENTS = 800;

/**
 * Starting-heading dispersion (degrees, 25/50/75/95%) that makes the final
 * dispersion on this terrain match the LPB table.
 *
 * Each agent draws its intended heading from the LPB dispersion quantiles,
 * but persistence, slope, trails, drainages and water then bend its path,
 * so end points spread wider around the direction of travel than LPB
 * says. A short pilot run on the actual terrain measures that spread; each
 * starting quantile is then narrowed by the excess at that quantile, and
 * the pilot repeated. Starting quantiles are only ever narrowed (never
 * widened past LPB), kept between 0 and 180° and in increasing order.
 *
 * Narrowing can't fix everything: where terrain alone spreads subjects
 * wider than LPB (often from trail starts), headings bottom out at 0°.
 *
 * Returns the LPB angles unchanged when there is no direction of travel,
 * no dispersion data, or `pilots` is 0.
 */
export function calibrateDispersion(
  terrain: TerrainGrid,
  params: SimulationParams,
  pilots = DISPERSION_PILOTS,
  pilotAgents = PILOT_AGENTS,
): number[] | null {
  const lpb = params.dispersionDeg;
  if (!lpb || lpb.length !== 4 || params.travelBearingDeg == null || pilots <= 0) return lpb ?? null;
  let input = [...lpb];
  for (let i = 0; i < pilots; i++) {
    const pilot = runSimulation(terrain, {
      ...params,
      agents: Math.min(pilotAgents, params.agents),
      // Pilot seeds are apart from the main run's, so its noise isn't baked in.
      seed: (params.seed ?? 1) * 7919 + 104729 * (i + 1),
      dispersionDeg: input,
      trackCount: 0,
    });
    const sim = pilot.stats.dispersionQuantilesDeg;
    if (!sim) break;
    const next = input.map((v, q) => Math.max(0, Math.min(lpb[q], 180, v + lpb[q] - sim[q])));
    // Keep quantiles in order by lowering earlier ones, so a quantile that
    // needs narrowing is never held up by the one before it.
    for (let q = next.length - 2; q >= 0; q--) next[q] = Math.min(next[q], next[q + 1]);
    input = next;
  }
  return input;
}

/** Radius (m) of terrain needed to contain the simulation for this behavior. */
export function requiredRadius(distancesKm: number[]): number {
  return distanceTail(distancesKm) * 1000 * 1.1 + 500;
}

/** Bearing in degrees from a to b, on the local plane. */
export function bearingDeg(a: LngLatLike, b: LngLatLike): number {
  const cos = Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lng - a.lng) * cos;
  const dy = b.lat - a.lat;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/**
 * Run the Monte Carlo engine on a prepared terrain grid and turn the result
 * into geographic output: hotspots, containment levels and display tracks.
 */
export function simulateOnTerrain(
  terrain: TerrainGrid,
  request: SimulationRequest,
  warnings: string[] = [],
  onProgress?: (fraction: number) => void,
): SimulationOutput {
  const profile = withOverrides(getMovementProfile(request.behavior.hierarchy), request.profile);
  const travelBearingDeg = request.direction ? bearingDeg(request.ipp, request.direction) : null;

  const params: SimulationParams = {
    agents: request.agents ?? 5000,
    seed: request.seed,
    distancesKm: request.behavior.distances,
    dispersionDeg: request.behavior.dispersionAngles ?? null,
    travelBearingDeg,
    profile,
    hoursElapsed: request.hoursElapsed ?? null,
    trackCount: request.trackCount ?? 60,
    walkTrails: request.walkTrails ?? false,
  };
  const pilots = request.dispersionPilots ?? DISPERSION_PILOTS;
  const dispersionInputDeg = calibrateDispersion(terrain, params, pilots);
  const result = runSimulation(terrain, { ...params, dispersionDeg: dispersionInputDeg }, onProgress);
  result.stats.dispersionInputDeg = dispersionInputDeg;

  // Smooth according to sample size: fewer agents need more smoothing.
  const sigma = Math.max(1.5, Math.min(4, 120 / Math.sqrt(result.stats.agents)));
  const { hotspots, smoothed, labels } = findHotspots(result.finalDensity, result.width, result.height, {
    sigma,
    containment: 0.9,
    minProbability: 0.015,
    maxHotspots: 8,
  });

  const proj = terrain.projection;
  const toLngLat = (x: number, y: number): [number, number] => {
    const p = proj.toLngLat(x, y);
    return [p.lng, p.lat];
  };
  const hw = terrain.halfWidth;
  const hh = terrain.halfHeight;
  const cellKm2 = (terrain.cellSize / 1000) ** 2;

  let trailCells = 0, roadCells = 0, waterCells = 0, streamCells = 0;
  for (let i = 0; i < terrain.land.length; i++) {
    const l = terrain.land[i];
    if (l === Land.TRAIL) trailCells++;
    else if (l === Land.ROAD) roadCells++;
    else if (l === Land.WATER) waterCells++;
    else if (l === Land.STREAM) streamCells++;
  }

  const toGeo = (polys: Polygon[]): [number, number][][][] =>
    polys.map(poly =>
      poly.map(ring =>
        ring.map(([gx, gy]) => toLngLat(gx * terrain.cellSize - hw, hh - gy * terrain.cellSize)),
      ),
    );
  // Lines are traced from a slightly smoother field than the hotspots so the
  // sparse outer tail reads as one region rather than many specks.
  const contourField = gaussianBlur(smoothed, result.width, result.height, 1.5);
  const contourThresholds = containmentThresholds(contourField, CONTOUR_LEVELS);
  const levelPolys = traceLevels(contourField, result.width, result.height, contourThresholds, {
    minArea: 6,
    minMass: 0.004,
  });
  const hotspotPolys = traceLabels(labels, result.width, result.height, hotspots.length);
  const geoHotspots = hotspots.map(h => {
    const x = h.centroidCol * terrain.cellSize - hw;
    const y = hh - h.centroidRow * terrain.cellSize;
    const [lng, lat] = toLngLat(x, y);
    return {
      rank: h.rank,
      lng,
      lat,
      probability: h.probability,
      areaKm2: h.cells * cellKm2,
      relativePeak: h.relativePeak,
      nearIpp: Math.hypot(x, y) < Math.max(250, terrain.cellSize * 3),
    };
  });

  const trailSegments: SimulationTrailSegment[] = [];
  const net = terrain.network;
  if (net && result.segmentDensity) {
    const order = Array.from(result.segmentDensity.keys())
      .filter(i => result.segmentDensity![i] >= MIN_SEGMENT_PROBABILITY)
      .sort((a, b) => result.segmentDensity![b] - result.segmentDensity![a])
      .slice(0, MAX_SEGMENTS);
    order.forEach((i, r) => {
      const seg = net.segments[i];
      const pts = net.segmentPoints(i);
      const [mx, my] = pointAlong(pts, seg.lengthM / 2);
      const [lng, lat] = toLngLat(mx, my);
      trailSegments.push({
        rank: r + 1,
        probability: result.segmentDensity![i],
        lengthKm: seg.lengthM / 1000,
        kind: seg.kind === RouteKind.TRAIL ? 'trail' : 'road',
        name: seg.name,
        lng,
        lat,
        coordinates: pts.map(([x, y]) => toLngLat(x, y)),
      });
    });
  }

  return {
    grid: {
      width: result.width,
      height: result.height,
      cellSize: result.cellSize,
      corners: [toLngLat(-hw, hh), toLngLat(hw, hh), toLngLat(hw, -hh), toLngLat(-hw, -hh)],
    },
    density: smoothed,
    pathDensity: result.pathDensity,
    containment: {
      levels: CONTAINMENT_LEVELS,
      thresholds: containmentThresholds(smoothed, CONTAINMENT_LEVELS),
    },
    containmentPolygons: {
      type: 'FeatureCollection',
      features: CONTOUR_LEVELS.map((level, i) => ({
        type: 'Feature' as const,
        properties: { level: Math.round(level * 100) },
        geometry: { type: 'MultiPolygon' as const, coordinates: toGeo(levelPolys[i]) },
      })).filter(f => f.geometry.coordinates.length > 0),
    },
    hotspotPolygons: {
      type: 'FeatureCollection',
      features: geoHotspots.map((h, i) => ({
        type: 'Feature' as const,
        properties: { rank: h.rank, probability: h.probability, areaKm2: h.areaKm2 },
        geometry: { type: 'MultiPolygon' as const, coordinates: toGeo(hotspotPolys[i] ?? []) },
      })).filter(f => f.geometry.coordinates.length > 0),
    },
    hotspots: geoHotspots,
    trailSegments,
    tracks: result.tracks.map(t => ({
      strategy: t.strategy,
      onRoute: t.onRoute,
      coordinates: t.points.map(([x, y]) => toLngLat(x, y)),
    })),
    stats: result.stats,
    terrain: { hasElevation: terrain.hasElevation, trailCells, roadCells, waterCells, streamCells },
    warnings,
  };
}

/** The point `distance` metres along a polyline. */
function pointAlong(points: [number, number][], distance: number): [number, number] {
  let left = distance;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len >= left && len > 0) {
      const t = left / len;
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    }
    left -= len;
  }
  return points[points.length - 1];
}
