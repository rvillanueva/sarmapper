/**
 * Lost-person dispersion angles: the absolute angle between the direction
 * of travel and the bearing from the IPP to where the subject was found.
 * Values are 25/50/75/95% quantiles in degrees, from Koester's LPB data.
 *
 * The map no longer draws these. The simulation uses them only to spread
 * each agent's intended heading around the direction-of-travel marker,
 * after narrowing them for the terrain (calibrateDispersion in simulate.ts).
 */

interface DispersionRecord {
  hierarchy: string[];
  n: number;
  angles: { p25: number; p50: number; p75: number; p95: number };
}

const DISPERSIONS: DispersionRecord[] = [
  {
    hierarchy: [],
    n: 532,
    angles: {
      p25: 10,
      p50: 30,
      p75: 78,
      p95: 144,
    },
  },
  {
    hierarchy: ["angler"],
    n: 17,
    angles: {
      p25: 28,
      p50: 50,
      p75: 59,
      p95: 111,
    },
  },
  {
    hierarchy: ["child1to3", "temperate"],
    n: 36,
    angles: {
      p25: 0,
      p50: 23,
      p75: 66,
      p95: 137,
    },
  },
  {
    hierarchy: ["child4to6", "temperate"],
    n: 36,
    angles: {
      p25: 0,
      p50: 23,
      p75: 66,
      p95: 137,
    },
  },
  {
    hierarchy: ["child7to9", "temperate"],
    n: 28,
    angles: {
      p25: 21,
      p50: 40,
      p75: 57,
      p95: 146,
    },
  },
  {
    hierarchy: ["child10to12", "temperate"],
    n: 28,
    angles: {
      p25: 21,
      p50: 40,
      p75: 57,
      p95: 146,
    },
  },
  {
    hierarchy: ["child13to15", "temperate"],
    n: 9,
    angles: {
      p25: 0,
      p50: 6,
      p75: 48,
      p95: 139,
    },
  },
  {
    hierarchy: ["climber", "temperate"],
    n: 6,
    angles: {
      p25: 5,
      p50: 28,
      p75: 50,
      p95: 146,
    },
  },
  {
    hierarchy: ["dementia", "temperate"],
    n: 11,
    angles: {
      p25: 11,
      p50: 23,
      p75: 66,
      p95: 70,
    },
  },
  {
    hierarchy: ["despondent", "temperate"],
    n: 6,
    angles: {
      p25: 0,
      p50: 0,
      p75: 3,
      p95: 30,
    },
  },
  {
    hierarchy: ["hiker", "temperate"],
    n: 134,
    angles: {
      p25: 2,
      p50: 23,
      p75: 64,
      p95: 132,
    },
  },
  {
    hierarchy: ["hiker", "dry"],
    n: 28,
    angles: {
      p25: 20,
      p50: 47,
      p75: 124,
      p95: 175,
    },
  },
  {
    hierarchy: ["hunter", "temperate"],
    n: 196,
    angles: {
      p25: 12,
      p50: 45,
      p75: 90,
      p95: 156,
    },
  },
  {
    hierarchy: ["mountainbiker", "dry"],
    n: 28,
    angles: {
      p25: 21,
      p50: 40,
      p75: 57,
      p95: 146,
    },
  },
  {
    hierarchy: ["skiernordic", "dry"],
    n: 22,
    angles: {
      p25: 16,
      p50: 48,
      p75: 149,
      p95: 165,
    },
  },
  {
    hierarchy: ["snowmobiler", "temperate"],
    n: 11,
    angles: {
      p25: 7,
      p50: 11,
      p75: 58,
      p95: 169,
    },
  },
];

/**
 * Dispersion quantiles [p25, p50, p75, p95] for a behavior hierarchy, using
 * the most specific record whose hierarchy is a prefix of it, falling back
 * to the all-subjects record.
 */
export function getDispersionAngles(hierarchy: string[] | null | undefined): number[] {
  const h = hierarchy ?? [];
  let best = DISPERSIONS[0];
  for (const d of DISPERSIONS) {
    const matches = d.hierarchy.every((k, i) => h[i] === k);
    if (matches && d.hierarchy.length > best.hierarchy.length) best = d;
  }
  const { p25, p50, p75, p95 } = best.angles;
  return [p25, p50, p75, p95];
}
