import { names } from '../../data/behaviors';
import BehaviorProfiles, { type BehaviorProfileNode } from '../statistics/StatisticalBehaviorProfiles';
import StatisticalBehavior, { type BehaviorData } from '../statistics/StatisticalBehavior';

/**
 * Markdown renderings of the lost-person behavior dataset, for LLMs, agents
 * and other non-browser clients. Served by `/data.md` and described by
 * `/llms.txt`.
 */

const profileNames = names.profiles as Record<string, string>;
const environmentNames = names.environments as Record<string, string>;
const terrainNames = names.terrain as Record<string, string>;

export const ENVIRONMENT_KEYS = Object.keys(environmentNames);
export const TERRAIN_KEYS = Object.keys(terrainNames);

const PERCENTILES = ['25%', '50%', '75%', '95%'];

export interface DataQuery {
  profile?: string;
  environment?: string;
  terrain?: string;
}

/** Parse `/data.md` query params. Accepts `profile`/`environment`/`terrain` or the app's `b=a,b,c`. */
export function parseDataQuery(params: URLSearchParams): DataQuery {
  const clean = (v: string | null | undefined) => v?.trim().toLowerCase() || undefined;
  const b = params.get('b');
  if (b) {
    const [profile, environment, terrain] = b.split(',').map(clean);
    return { profile, environment, terrain };
  }
  return {
    profile: clean(params.get('profile')),
    environment: clean(params.get('environment')),
    terrain: clean(params.get('terrain')),
  };
}

/** All behaviors with their own statistics (leaves of the profile tree), in tree order. */
export function listBehaviors(): BehaviorData[] {
  const out: BehaviorData[] = [];
  const walk = (node: BehaviorProfileNode) => {
    if (node.behavior) out.push(node.behavior);
    for (const [key, child] of Object.entries(node.children ?? {})) {
      // `dispersion` children hold angle data, not distances; they're reported via dispersion columns.
      if (key === 'dispersion') continue;
      walk(child);
    }
  };
  for (const node of Object.values(new BehaviorProfiles().profiles)) walk(node);
  return out;
}

function label(key: string): string {
  return profileNames[key] ?? environmentNames[key] ?? terrainNames[key] ?? key;
}

function km(value: number | undefined): string {
  return value ? `${value}` : '—';
}

function deg(value: number | undefined): string {
  return value === undefined ? '—' : `${value}`;
}

function appLink(origin: string, hierarchy: string[]): string {
  return `${origin}/?b=${hierarchy.join(',')}`;
}

function dataLink(origin: string, hierarchy: string[]): string {
  const [profile, environment, terrain] = hierarchy;
  const params = new URLSearchParams({ profile });
  if (environment) params.set('environment', environment);
  if (terrain) params.set('terrain', terrain);
  return `${origin}/data.md?${params}`;
}

function behaviorRow(origin: string, data: BehaviorData): string {
  const behavior = new StatisticalBehavior(data);
  const [profile, environment, terrain] = data.hierarchy;
  const d = behavior.distances;
  return `| [${label(profile)}](${dataLink(origin, data.hierarchy)}) | ${environment ? label(environment) : 'any'} | ${terrain ? label(terrain) : 'any'} | ${behavior.n} | ${km(d[0])} | ${km(d[1])} | ${km(d[2])} | ${km(d[3])} | ${behavior.dispersion.angles.map(deg).join(' / ')} |`;
}

const TABLE_HEADER = [
  '| Profile | Environment | Terrain | n | 25% km | 50% km | 75% km | 95% km | Dispersion 25/50/75/95 ° |',
  '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
];

const KEYS_SECTION = () => [
  '## Keys',
  '',
  `- **profile**: ${Object.keys(profileNames).map(k => `\`${k}\``).join(', ')}`,
  `- **environment**: ${ENVIRONMENT_KEYS.map(k => `\`${k}\``).join(', ')}`,
  `- **terrain**: ${TERRAIN_KEYS.map(k => `\`${k}\``).join(', ')}`,
];

const READING_NOTES = [
  '## How to read this',
  '',
  '- **Distances** are straight-line km from the initial planning point (IPP) to where the subject was found. The 25/50/75/95% columns are percentiles: e.g. 50% of subjects were found within the 50% distance.',
  '- **Dispersion** is the angle in degrees between the subject\'s intended direction of travel and where they were found, at the same percentiles.',
  '- **n** is the number of incidents behind the statistic. Small n means less reliable numbers.',
  '- **—** means the source data has no value for that percentile.',
  '- This data supports search planning; it is not a substitute for trained SAR judgment.',
];

export function renderDataIndex(origin: string): string {
  const behaviors = listBehaviors();
  return [
    '# SAR Mapper: lost-person behavior data',
    '',
    `Statistical distances and dispersion angles for ${behaviors.length} lost-person behavior profiles, as used to draw range rings in [SAR Mapper](${origin}/).`,
    '',
    '## Query',
    '',
    'Get the closest matching statistics for a subject (same fallback rules as the map):',
    '',
    `    GET ${origin}/data.md?profile=hiker&environment=temperate&terrain=mtn`,
    '',
    '`environment` and `terrain` are optional. See [/llms.txt](' + origin + '/llms.txt) for full instructions.',
    '',
    ...KEYS_SECTION(),
    '',
    ...READING_NOTES,
    '',
    '## All profiles',
    '',
    ...TABLE_HEADER,
    ...behaviors.map(b => behaviorRow(origin, b)),
    '',
  ].join('\n');
}

export type LookupResult = { status: 200 | 404; body: string };

export function renderLookup(origin: string, query: DataQuery): LookupResult {
  const { profile, environment, terrain } = query;
  if (!profile || !profileNames[profile]) {
    return {
      status: 404,
      body: [
        '# Unknown profile',
        '',
        profile ? `No profile with key \`${profile}\`.` : 'The `profile` parameter is required for a lookup.',
        '',
        ...KEYS_SECTION(),
        '',
        `Full dataset: ${origin}/data.md`,
        '',
      ].join('\n'),
    };
  }

  const requested = [profile, environment, terrain].filter((k): k is string => Boolean(k));
  const behavior = new BehaviorProfiles().getClosestBehaviorByHierarchy(requested);
  const matched = behavior.hierarchy;
  const exact = requested.length === matched.length && requested.every((k, i) => matched[i] === k);
  const variants = listBehaviors().filter(b => b.hierarchy[0] === profile);
  const describe = (h: string[]) => h.map(label).join(' / ');

  const lines = [
    `# ${describe(matched)}`,
    '',
    `- **Requested**: \`${requested.join(',')}\` (${describe(requested)})`,
    `- **Matched**: \`${matched.join(',')}\`${exact ? '' : ' (closest available; the requested combination has no data of its own)'}`,
    `- **Incidents (n)**: ${behavior.n} for distances, ${behavior.dispersion.n ?? '—'} for dispersion`,
    `- **Map**: ${appLink(origin, matched)}`,
    '',
    '| Percentile | Distance from IPP (km) | Dispersion (°) |',
    '| --- | ---: | ---: |',
    ...PERCENTILES.map(
      (p, i) => `| ${p} | ${km(behavior.distances[i])} | ${deg(behavior.dispersion.angles[i])} |`,
    ),
    '',
  ];

  if (variants.length > 1) {
    lines.push(`## Other ${label(profile)} variants`, '', ...TABLE_HEADER, ...variants.map(b => behaviorRow(origin, b)), '');
  }

  lines.push(...READING_NOTES, '');
  return { status: 200, body: lines.join('\n') };
}

export function renderLlmsTxt(origin: string): string {
  return [
    '# SAR Mapper',
    '',
    '> Search and rescue planning map. Drops an initial planning point (IPP), then draws range rings and a dispersion cone from published lost-person behavior statistics. The underlying statistics are available as plain Markdown for LLMs and agents.',
    '',
    '## Instructions for agents',
    '',
    `- To answer "how far do lost <subject type> usually travel?", fetch \`${origin}/data.md?profile=<key>&environment=<key>&terrain=<key>\` and read the table. \`environment\` and \`terrain\` are optional; omit them if unknown.`,
    '- If the exact combination has no data, the response uses the closest available profile and says so on the **Matched** line. Report that to the user.',
    `- To list every profile and its statistics at once, fetch \`${origin}/data.md\` with no parameters.`,
    `- To open the map preloaded with a profile, link the user to \`${origin}/?b=<profile>,<environment>,<terrain>\`. Add \`&ipp=<lng>,<lat>\` to place the IPP.`,
    '- Distances are km from the IPP; dispersion is degrees off the intended direction of travel; both at 25/50/75/95th percentiles. "—" means no data.',
    '- Unknown profile keys return HTTP 404 with the list of valid keys.',
    '',
    ...KEYS_SECTION(),
    '',
    '## Docs',
    '',
    `- [All behavior data](${origin}/data.md): every profile, distances and dispersion, as Markdown tables`,
    `- [Example lookup](${origin}/data.md?profile=hiker&environment=temperate&terrain=mtn): hiker, temperate, mountain`,
    `- [Map](${origin}/): the interactive app (JavaScript required)`,
    '',
  ].join('\n');
}

export const MARKDOWN_HEADERS = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'Cache-Control': 'public, max-age=3600',
  'Access-Control-Allow-Origin': '*',
};
