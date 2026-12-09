/**
 * Lost-person movement strategies, after Syrotuck and Koester (Lost Person
 * Behavior, 2008). Every simulated agent picks one strategy. The strategy
 * sets how strongly each terrain cue pulls on its choice of heading at each
 * step.
 *
 * The weights here are reasonable defaults, not fitted values. Calibrate them
 * against local incident data where you have it.
 */
export type StrategyId =
  | 'random'
  | 'route'
  | 'direction'
  | 'viewEnhancing'
  | 'downhill'
  | 'drainage';

export interface StrategyWeights {
  /** Tendency to keep the current heading (correlated random walk). */
  persistence: number;
  /** Pull toward the agent's intended heading (from dispersion stats). */
  intent: number;
  /** Bonus for stepping onto / staying on a trail. */
  trailFollow: number;
  /** Pull toward a trail sensed within `senseRadius`. */
  trailAttract: number;
  /** Bonus for stepping onto / staying on a road. */
  roadFollow: number;
  roadAttract: number;
  /** Pull toward streams / drainages. */
  streamAttract: number;
  /** Positive = prefers going downhill, negative = prefers uphill. */
  downhill: number;
  /** How much steep ground (high Tobler cost) is avoided. */
  slopeAversion: number;
}

export const STRATEGIES: Record<StrategyId, StrategyWeights & { label: string; description: string }> = {
  random: {
    label: 'Random traveling',
    description: 'Wanders with little purpose. Uses trails when it comes across them.',
    persistence: 1.0, intent: 0.4, trailFollow: 0.8, trailAttract: 0.5,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 0, downhill: 0.4, slopeAversion: 1.0,
  },
  route: {
    label: 'Route traveling',
    description: 'Seeks out and follows trails and roads.',
    persistence: 1.6, intent: 0.6, trailFollow: 3.0, trailAttract: 2.5,
    roadFollow: 2.5, roadAttract: 2.0, streamAttract: 0, downhill: 0.2, slopeAversion: 1.2,
  },
  direction: {
    label: 'Direction traveling',
    description: 'Holds a bearing cross-country and mostly ignores trails.',
    persistence: 2.5, intent: 2.2, trailFollow: 0.3, trailAttract: 0,
    roadFollow: 0.3, roadAttract: 0, streamAttract: 0, downhill: 0, slopeAversion: 0.6,
  },
  viewEnhancing: {
    label: 'View enhancing',
    description: 'Climbs to high ground to get a view.',
    persistence: 1.4, intent: 0.5, trailFollow: 1.0, trailAttract: 0.6,
    roadFollow: 0.5, roadAttract: 0.2, streamAttract: 0, downhill: -2.5, slopeAversion: 0.5,
  },
  downhill: {
    label: 'Downhill',
    description: 'Takes the path of least effort, which is usually downhill.',
    persistence: 1.0, intent: 0.3, trailFollow: 0.8, trailAttract: 0.4,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 0.5, downhill: 2.5, slopeAversion: 1.2,
  },
  drainage: {
    label: 'Drainage following',
    description: 'Follows streams and drainages, usually downstream.',
    persistence: 1.3, intent: 0.3, trailFollow: 0.8, trailAttract: 0.3,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 2.5, downhill: 1.5, slopeAversion: 1.0,
  },
};

export type StrategyMix = Partial<Record<StrategyId, number>>;

export interface MovementProfile {
  /** Mix of strategies the agents are drawn from (weights need not sum to 1). */
  strategies: StrategyMix;
  /** Walking speed on flat open ground, km/h. */
  speedKmh: number;
  /** Speed multiplier when on a trail or road. */
  trailSpeedFactor: number;
  /** Fraction of elapsed time spent moving (rest, sleep, shelter). */
  movingFraction: number;
  /** Steepest grade (rise/run) the subject will walk. 1.0 is 45°. */
  maxGrade: number;
  /** Distance at which trails/roads/streams are noticed (metres). */
  senseRadius: number;
}

const DEFAULT_PROFILE: MovementProfile = {
  strategies: { route: 0.35, random: 0.25, direction: 0.15, downhill: 0.1, viewEnhancing: 0.1, drainage: 0.05 },
  speedKmh: 3.5,
  trailSpeedFactor: 1.35,
  movingFraction: 0.45,
  maxGrade: 1.0,
  senseRadius: 150,
};

const p = (overrides: Partial<MovementProfile>): MovementProfile => ({ ...DEFAULT_PROFILE, ...overrides });

/**
 * Movement profiles keyed by the first element of the LPB behavior
 * hierarchy (for example `hiker` or `child1to3`).
 */
export const MOVEMENT_PROFILES: Record<string, MovementProfile> = {
  default: DEFAULT_PROFILE,
  hiker: p({ strategies: { route: 0.5, random: 0.15, direction: 0.12, downhill: 0.1, viewEnhancing: 0.08, drainage: 0.05 } }),
  hunter: p({ strategies: { random: 0.3, direction: 0.25, route: 0.2, downhill: 0.1, drainage: 0.1, viewEnhancing: 0.05 }, maxGrade: 1.2 }),
  angler: p({ strategies: { drainage: 0.45, route: 0.25, random: 0.2, downhill: 0.1 } }),
  gatherer: p({ strategies: { random: 0.55, route: 0.15, downhill: 0.15, drainage: 0.1, direction: 0.05 }, movingFraction: 0.35 }),
  camper: p({ strategies: { route: 0.4, random: 0.3, downhill: 0.15, drainage: 0.1, viewEnhancing: 0.05 } }),
  climber: p({ strategies: { viewEnhancing: 0.45, route: 0.3, random: 0.15, direction: 0.1 }, maxGrade: 1.6 }),
  runner: p({ strategies: { route: 0.75, random: 0.1, direction: 0.1, downhill: 0.05 }, speedKmh: 6, movingFraction: 0.5 }),
  mountainbiker: p({ strategies: { route: 0.8, random: 0.1, downhill: 0.1 }, speedKmh: 8, trailSpeedFactor: 1.8, maxGrade: 0.6 }),
  horsebackrider: p({ strategies: { route: 0.7, random: 0.15, direction: 0.15 }, speedKmh: 5, maxGrade: 0.7 }),
  atv: p({ strategies: { route: 0.85, random: 0.1, direction: 0.05 }, speedKmh: 6, trailSpeedFactor: 3, maxGrade: 0.5 }),
  fourwd: p({ strategies: { route: 0.9, random: 0.1 }, speedKmh: 4, trailSpeedFactor: 5, maxGrade: 0.4 }),
  vehicle: p({ strategies: { route: 0.9, random: 0.1 }, speedKmh: 4, trailSpeedFactor: 5, maxGrade: 0.4 }),
  abandonedvehicle: p({ strategies: { route: 0.65, direction: 0.15, random: 0.1, downhill: 0.1 } }),
  snowmobiler: p({ strategies: { route: 0.6, random: 0.2, direction: 0.2 }, speedKmh: 3, trailSpeedFactor: 4, maxGrade: 0.7 }),
  skieralpine: p({ strategies: { downhill: 0.5, drainage: 0.2, route: 0.2, random: 0.1 }, speedKmh: 3 }),
  skiernordic: p({ strategies: { route: 0.55, downhill: 0.2, random: 0.15, direction: 0.1 }, speedKmh: 4 }),
  snowboarder: p({ strategies: { downhill: 0.55, drainage: 0.25, route: 0.1, random: 0.1 }, speedKmh: 2.5 }),
  snowshoer: p({ strategies: { route: 0.45, random: 0.2, direction: 0.15, downhill: 0.15, drainage: 0.05 }, speedKmh: 2.5 }),
  caver: p({ strategies: { random: 0.6, route: 0.4 }, speedKmh: 1, movingFraction: 0.3 }),
  child1to3: p({ strategies: { random: 0.7, downhill: 0.3 }, speedKmh: 1.5, movingFraction: 0.3, maxGrade: 0.5, senseRadius: 40 }),
  child4to6: p({ strategies: { random: 0.5, route: 0.2, downhill: 0.25, viewEnhancing: 0.05 }, speedKmh: 2, movingFraction: 0.35, maxGrade: 0.6, senseRadius: 60 }),
  child7to9: p({ strategies: { route: 0.35, random: 0.35, downhill: 0.15, viewEnhancing: 0.1, direction: 0.05 }, speedKmh: 2.5, movingFraction: 0.4, senseRadius: 100 }),
  child10to12: p({ strategies: { route: 0.4, random: 0.25, viewEnhancing: 0.15, direction: 0.1, downhill: 0.1 }, speedKmh: 3, movingFraction: 0.4 }),
  child13to15: p({ strategies: { route: 0.45, random: 0.2, direction: 0.15, viewEnhancing: 0.1, downhill: 0.1 }, speedKmh: 3.5 }),
  dementia: p({ strategies: { direction: 0.5, route: 0.3, random: 0.15, downhill: 0.05 }, speedKmh: 2.5, movingFraction: 0.5, maxGrade: 0.6, senseRadius: 60 }),
  autistic: p({ strategies: { random: 0.35, drainage: 0.3, route: 0.2, direction: 0.15 }, speedKmh: 3, senseRadius: 80 }),
  despondent: p({ strategies: { viewEnhancing: 0.35, route: 0.25, random: 0.25, direction: 0.15 }, movingFraction: 0.3 }),
  mentaldisability: p({ strategies: { route: 0.4, random: 0.35, direction: 0.15, downhill: 0.1 }, speedKmh: 2.5, senseRadius: 80 }),
  mentalillness: p({ strategies: { random: 0.35, direction: 0.3, route: 0.25, downhill: 0.1 } }),
  substanceabuse: p({ strategies: { random: 0.4, route: 0.3, downhill: 0.2, direction: 0.1 }, speedKmh: 2.5, movingFraction: 0.35, maxGrade: 0.7 }),
  worker: p({ strategies: { route: 0.5, random: 0.2, direction: 0.2, downhill: 0.1 } }),
  abduction: p({ strategies: { route: 0.8, random: 0.2 }, speedKmh: 4, trailSpeedFactor: 5 }),
};

export function getMovementProfile(hierarchy: string[] | undefined | null): MovementProfile {
  const key = hierarchy?.[0];
  return (key && MOVEMENT_PROFILES[key]) || DEFAULT_PROFILE;
}
