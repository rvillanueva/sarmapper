import {
  listBehaviors,
  parseDataQuery,
  renderDataIndex,
  renderLlmsTxt,
  renderLookup,
} from './dataMarkdown';

const ORIGIN = 'https://example.test';

describe('dataMarkdown', () => {
  it('lists leaf behaviors without dispersion pseudo-nodes', () => {
    const behaviors = listBehaviors();
    expect(behaviors.length).toBeGreaterThan(50);
    expect(behaviors.some(b => b.hierarchy.includes('dispersion'))).toBe(false);
  });

  it('parses both query styles', () => {
    expect(parseDataQuery(new URLSearchParams('profile=Hiker&terrain=mtn'))).toEqual({
      profile: 'hiker',
      environment: undefined,
      terrain: 'mtn',
    });
    expect(parseDataQuery(new URLSearchParams('b=hiker,temperate,mtn'))).toEqual({
      profile: 'hiker',
      environment: 'temperate',
      terrain: 'mtn',
    });
  });

  it('renders an exact lookup', () => {
    const { status, body } = renderLookup(ORIGIN, { profile: 'angler', environment: 'temperate', terrain: 'flat' });
    expect(status).toBe(200);
    expect(body).toContain('**Matched**: `angler,temperate,flat`');
    expect(body).not.toContain('closest available');
    expect(body).toContain('| 50% | 1.6 |');
    expect(body).toContain(`${ORIGIN}/?b=angler,temperate,flat`);
  });

  it('falls back to the closest profile and says so', () => {
    const { status, body } = renderLookup(ORIGIN, { profile: 'angler', environment: 'urban' });
    expect(status).toBe(200);
    expect(body).toContain('closest available');
  });

  it('returns 404 with valid keys for an unknown profile', () => {
    const { status, body } = renderLookup(ORIGIN, { profile: 'wizard' });
    expect(status).toBe(404);
    expect(body).toContain('`hiker`');
  });

  it('renders the index and llms.txt with absolute links', () => {
    expect(renderDataIndex(ORIGIN)).toContain(`](${ORIGIN}/data.md?profile=abduction)`);
    const llms = renderLlmsTxt(ORIGIN);
    expect(llms.startsWith('# SAR Mapper\n\n> ')).toBe(true);
    expect(llms).toContain(`${ORIGIN}/data.md`);
  });
});
