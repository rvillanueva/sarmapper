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
  /**
   * How a subject on the trail network picks its way (see the engine):
   *  - `local`: decides each junction by what it sees down each branch.
   *  - `destination`: picks a place on the network ahead, in its direction of
   *    travel, and follows the shortest route there, with wrong turns.
   *  - `summit`: as `destination`, heading for a nearby high point.
   */
  navigation: 'local' | 'destination' | 'summit';
}

export const STRATEGIES: Record<StrategyId, StrategyWeights & { label: string; description: string }> = {
  random: {
    label: 'Random traveling',
    description: 'Wanders with little purpose. Uses trails when it comes across them.',
    persistence: 1.0, intent: 0.4, trailFollow: 0.8, trailAttract: 0.5,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 0, downhill: 0.4, slopeAversion: 1.0, navigation: 'local',
  },
  route: {
    label: 'Route traveling',
    description: 'Seeks out and follows trails and roads.',
    persistence: 1.6, intent: 0.6, trailFollow: 3.0, trailAttract: 2.5,
    roadFollow: 2.5, roadAttract: 2.0, streamAttract: 0, downhill: 0.2, slopeAversion: 1.2, navigation: 'destination',
  },
  direction: {
    label: 'Direction traveling',
    description: 'Holds a bearing cross-country and mostly ignores trails.',
    persistence: 2.5, intent: 2.2, trailFollow: 0.3, trailAttract: 0,
    roadFollow: 0.3, roadAttract: 0, streamAttract: 0, downhill: 0, slopeAversion: 0.6, navigation: 'local',
  },
  viewEnhancing: {
    label: 'View enhancing',
    description: 'Climbs to high ground to get a view.',
    persistence: 1.4, intent: 0.5, trailFollow: 1.0, trailAttract: 0.6,
    roadFollow: 0.5, roadAttract: 0.2, streamAttract: 0, downhill: -2.5, slopeAversion: 0.5, navigation: 'summit',
  },
  downhill: {
    label: 'Downhill',
    description: 'Takes the path of least effort, which is usually downhill.',
    persistence: 1.0, intent: 0.3, trailFollow: 0.8, trailAttract: 0.4,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 0.5, downhill: 2.5, slopeAversion: 1.2, navigation: 'local',
  },
  drainage: {
    label: 'Drainage following',
    description: 'Follows streams and drainages, usually downstream.',
    persistence: 1.3, intent: 0.3, trailFollow: 0.8, trailAttract: 0.3,
    roadFollow: 0.6, roadAttract: 0.3, streamAttract: 2.5, downhill: 1.5, slopeAversion: 1.0, navigation: 'local',
  },
};

export type { ProfileOverrides };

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
  /**
   * On-route behavior: how subjects who start on a trail or road travel the
   * network and where they leave it. See `TrailBehavior`.
   */
  trail: TrailBehavior;
  /**
   * Chance that a step onto ground steeper than `maxGrade` ends in a fall.
   * Such steps are strongly avoided but not impossible (poor visibility,
   * descending the wrong side), so the model can end subjects below cliffs.
   */
  fallChance: number;
}

/**
 * How subjects who start on the trail/road network behave. Most lost hikers
 * start on a trail and become lost at a decision point: a junction, a
 * summit, a trail that fades out, or simply by stepping off the route. In
 * the incident database the common sequence is: leave the trail, then
 * descend, often into a drainage. All values are heuristic estimates.
 */
export interface TrailBehavior {
  /** Chance a subject starts on the network when the IPP is on or near it. */
  start: number;
  /** Prefer trails (+) or roads (−) when choosing a branch and at the start. */
  trailPreference: number;
  /** Chance per km walked on the network of stepping off it (missed turn, shortcut, call of nature). */
  departPerKm: number;
  /** Extra chance of leaving at each junction (follows a use trail or misses the turn). */
  departAtJunction: number;
  /** Chance of leaving at a summit or other high point (descends the wrong side). */
  departAtHighPoint: number;
  /** Chance of continuing cross-country where a mapped trail ends, rather than turning back. */
  departAtDeadEnd: number;
  /**
   * Chance of taking the wrong branch at each junction while following a
   * planned route (`destination` and `summit` navigation). After a wrong
   * turn the subject heads for the destination by what each branch looks
   * like, and picks the route back up if it meets it again.
   */
  wrongTurn: number;
  /** Strategy mix once off the network. */
  offTrail: StrategyMix;
  /**
   * Scale on trail and road attraction once a subject has left the network.
   * Lost subjects who find a trail again mostly walk out and never become
   * SAR finds, so the ones a search is looking for rarely do.
   */
  offTrailRouteFactor: number;
}

const DEFAULT_TRAIL: TrailBehavior = {
  start: 0.6,
  trailPreference: 1,
  departPerKm: 0.08,
  departAtJunction: 0.04,
  departAtHighPoint: 0.15,
  departAtDeadEnd: 0.3,
  wrongTurn: 0.1,
  offTrail: { downhill: 0.3, drainage: 0.25, random: 0.2, route: 0.15, direction: 0.1 },
  offTrailRouteFactor: 1,
};

const DEFAULT_PROFILE: MovementProfile = {
  strategies: { route: 0.35, random: 0.25, direction: 0.15, downhill: 0.1, viewEnhancing: 0.1, drainage: 0.05 },
  speedKmh: 3.5,
  trailSpeedFactor: 1.35,
  movingFraction: 0.45,
  maxGrade: 1.0,
  senseRadius: 150,
  trail: DEFAULT_TRAIL,
  fallChance: 0.3,
};

type ProfileOverrides = Partial<Omit<MovementProfile, 'trail'>> & { trail?: Partial<TrailBehavior> };

const p = ({ trail, ...overrides }: ProfileOverrides): MovementProfile => ({
  ...DEFAULT_PROFILE,
  ...overrides,
  trail: { ...DEFAULT_TRAIL, ...trail },
});

/** Merge partial overrides (e.g. from a request) into a full profile. */
export function withOverrides(base: MovementProfile, overrides?: ProfileOverrides | null): MovementProfile {
  if (!overrides) return base;
  const { trail, ...rest } = overrides;
  return { ...base, ...rest, trail: { ...base.trail, ...trail } };
}

/**
 * Movement profiles keyed by the first element of the LPB behavior
 * hierarchy (for example `hiker` or `child1to3`).
 */
export const MOVEMENT_PROFILES: Record<string, MovementProfile> = {
  default: DEFAULT_PROFILE,
  hiker: p({ strategies: { route: 0.5, random: 0.15, direction: 0.12, downhill: 0.1, viewEnhancing: 0.08, drainage: 0.05 }, trail: { start: 0.9 } }),
  hunter: p({ strategies: { random: 0.3, direction: 0.25, route: 0.2, downhill: 0.1, drainage: 0.1, viewEnhancing: 0.05 }, maxGrade: 1.2, trail: { start: 0.25, departPerKm: 0.4 } }),
  angler: p({ strategies: { drainage: 0.45, route: 0.25, random: 0.2, downhill: 0.1 }, trail: { start: 0.5, departPerKm: 0.3, offTrail: { drainage: 0.6, downhill: 0.2, random: 0.1, route: 0.1 } } }),
  gatherer: p({ strategies: { random: 0.55, route: 0.15, downhill: 0.15, drainage: 0.1, direction: 0.05 }, movingFraction: 0.35, trail: { start: 0.2, departPerKm: 0.6 } }),
  camper: p({ strategies: { route: 0.4, random: 0.3, downhill: 0.15, drainage: 0.1, viewEnhancing: 0.05 }, trail: { start: 0.6, departPerKm: 0.15 } }),
  climber: p({ strategies: { viewEnhancing: 0.45, route: 0.3, random: 0.15, direction: 0.1 }, maxGrade: 1.6, trail: { start: 0.7, departAtHighPoint: 0.5, offTrail: { downhill: 0.35, viewEnhancing: 0.2, drainage: 0.2, random: 0.15, route: 0.1 } } }),
  runner: p({ strategies: { route: 0.75, random: 0.1, direction: 0.1, downhill: 0.05 }, speedKmh: 6, movingFraction: 0.5, trail: { start: 0.95, departPerKm: 0.04 } }),
  mountainbiker: p({ strategies: { route: 0.8, random: 0.1, downhill: 0.1 }, speedKmh: 8, trailSpeedFactor: 1.8, maxGrade: 0.6, trail: { start: 0.95, departPerKm: 0.02, departAtJunction: 0.02, departAtHighPoint: 0.05, departAtDeadEnd: 0.2, offTrail: { route: 0.5, downhill: 0.3, random: 0.2 } } }),
  horsebackrider: p({ strategies: { route: 0.7, random: 0.15, direction: 0.15 }, speedKmh: 5, maxGrade: 0.7, trail: { start: 0.9, departPerKm: 0.03, departAtDeadEnd: 0.3 } }),
  atv: p({ strategies: { route: 0.85, random: 0.1, direction: 0.05 }, speedKmh: 6, trailSpeedFactor: 3, maxGrade: 0.5, trail: { start: 0.95, trailPreference: 0, departPerKm: 0.02, departAtJunction: 0.01, departAtHighPoint: 0.02, departAtDeadEnd: 0.3, offTrail: { route: 0.6, downhill: 0.2, random: 0.2 } } }),
  fourwd: p({ strategies: { route: 0.9, random: 0.1 }, speedKmh: 4, trailSpeedFactor: 5, maxGrade: 0.4, trail: { start: 0.95, trailPreference: -1, departPerKm: 0.01, departAtJunction: 0.01, departAtHighPoint: 0.02, departAtDeadEnd: 0.2, offTrail: { route: 0.7, downhill: 0.2, random: 0.1 } } }),
  vehicle: p({ strategies: { route: 0.9, random: 0.1 }, speedKmh: 4, trailSpeedFactor: 5, maxGrade: 0.4, trail: { start: 0.95, trailPreference: -1, departPerKm: 0.01, departAtJunction: 0.01, departAtHighPoint: 0.02, departAtDeadEnd: 0.2, offTrail: { route: 0.7, downhill: 0.2, random: 0.1 } } }),
  abandonedvehicle: p({ strategies: { route: 0.65, direction: 0.15, random: 0.1, downhill: 0.1 }, trail: { start: 0.8, trailPreference: -0.5, departPerKm: 0.1 } }),
  snowmobiler: p({ strategies: { route: 0.6, random: 0.2, direction: 0.2 }, speedKmh: 3, trailSpeedFactor: 4, maxGrade: 0.7, trail: { start: 0.8, trailPreference: 0, departPerKm: 0.1 } }),
  skieralpine: p({ strategies: { downhill: 0.5, drainage: 0.2, route: 0.2, random: 0.1 }, speedKmh: 3, trail: { start: 0.6, departPerKm: 0.3, offTrail: { downhill: 0.5, drainage: 0.3, random: 0.1, route: 0.1 } } }),
  skiernordic: p({ strategies: { route: 0.55, downhill: 0.2, random: 0.15, direction: 0.1 }, speedKmh: 4, trail: { start: 0.85, departPerKm: 0.06 } }),
  snowboarder: p({ strategies: { downhill: 0.55, drainage: 0.25, route: 0.1, random: 0.1 }, speedKmh: 2.5, trail: { start: 0.6, departPerKm: 0.35, offTrail: { downhill: 0.5, drainage: 0.35, random: 0.1, route: 0.05 } } }),
  snowshoer: p({ strategies: { route: 0.45, random: 0.2, direction: 0.15, downhill: 0.15, drainage: 0.05 }, speedKmh: 2.5, trail: { start: 0.8, departPerKm: 0.1 } }),
  caver: p({ strategies: { random: 0.6, route: 0.4 }, speedKmh: 1, movingFraction: 0.3, trail: { start: 0.3 } }),
  child1to3: p({ strategies: { random: 0.7, downhill: 0.3 }, speedKmh: 1.5, movingFraction: 0.3, maxGrade: 0.5, senseRadius: 40, trail: { start: 0.3, departPerKm: 0.8, offTrail: { random: 0.6, downhill: 0.3, route: 0.1 } } }),
  child4to6: p({ strategies: { random: 0.5, route: 0.2, downhill: 0.25, viewEnhancing: 0.05 }, speedKmh: 2, movingFraction: 0.35, maxGrade: 0.6, senseRadius: 60, trail: { start: 0.4, departPerKm: 0.5, offTrail: { random: 0.5, downhill: 0.3, route: 0.2 } } }),
  child7to9: p({ strategies: { route: 0.35, random: 0.35, downhill: 0.15, viewEnhancing: 0.1, direction: 0.05 }, speedKmh: 2.5, movingFraction: 0.4, senseRadius: 100, trail: { start: 0.6, departPerKm: 0.25 } }),
  child10to12: p({ strategies: { route: 0.4, random: 0.25, viewEnhancing: 0.15, direction: 0.1, downhill: 0.1 }, speedKmh: 3, movingFraction: 0.4, trail: { start: 0.7, departPerKm: 0.15 } }),
  child13to15: p({ strategies: { route: 0.45, random: 0.2, direction: 0.15, viewEnhancing: 0.1, downhill: 0.1 }, speedKmh: 3.5, trail: { start: 0.75, departPerKm: 0.12 } }),
  dementia: p({ strategies: { direction: 0.5, route: 0.3, random: 0.15, downhill: 0.05 }, speedKmh: 2.5, movingFraction: 0.5, maxGrade: 0.6, senseRadius: 60, trail: { start: 0.6, trailPreference: 0, departPerKm: 0.3, offTrail: { direction: 0.45, random: 0.25, route: 0.2, downhill: 0.1 } } }),
  autistic: p({ strategies: { random: 0.35, drainage: 0.3, route: 0.2, direction: 0.15 }, speedKmh: 3, senseRadius: 80, trail: { start: 0.4, departPerKm: 0.5, offTrail: { drainage: 0.4, random: 0.35, direction: 0.15, route: 0.1 } } }),
  despondent: p({ strategies: { viewEnhancing: 0.35, route: 0.25, random: 0.25, direction: 0.15 }, movingFraction: 0.3, trail: { start: 0.6, departPerKm: 0.3, departAtHighPoint: 0.4, offTrail: { viewEnhancing: 0.35, random: 0.3, direction: 0.2, downhill: 0.15 } } }),
  mentaldisability: p({ strategies: { route: 0.4, random: 0.35, direction: 0.15, downhill: 0.1 }, speedKmh: 2.5, senseRadius: 80, trail: { start: 0.6, departPerKm: 0.2 } }),
  mentalillness: p({ strategies: { random: 0.35, direction: 0.3, route: 0.25, downhill: 0.1 }, trail: { start: 0.5, departPerKm: 0.3 } }),
  substanceabuse: p({ strategies: { random: 0.4, route: 0.3, downhill: 0.2, direction: 0.1 }, speedKmh: 2.5, movingFraction: 0.35, maxGrade: 0.7, trail: { start: 0.5, departPerKm: 0.3 } }),
  worker: p({ strategies: { route: 0.5, random: 0.2, direction: 0.2, downhill: 0.1 }, trail: { start: 0.5, departPerKm: 0.2 } }),
  abduction: p({ strategies: { route: 0.8, random: 0.2 }, speedKmh: 4, trailSpeedFactor: 5, trail: { start: 0.95, trailPreference: -1, departPerKm: 0.01, departAtJunction: 0, departAtHighPoint: 0, departAtDeadEnd: 0.1, offTrail: { route: 0.8, random: 0.2 } } }),
};

export function getMovementProfile(hierarchy: string[] | undefined | null): MovementProfile {
  const key = hierarchy?.[0];
  return (key && MOVEMENT_PROFILES[key]) || DEFAULT_PROFILE;
}
