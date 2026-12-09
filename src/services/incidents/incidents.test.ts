import { incidents, getIncidentById } from './incidents';
import {
  formatDistance,
  formatTimeMissing,
  getIncidentTags,
  getTimeMissing,
  getBehaviorHierarchy,
  getDisplayedText,
  getSourceLabel,
  getSubjectNameTokens,
  getIncidentBearing,
  getIncidentDistance,
  getMapperHref,
  validateIncident,
  type Incident,
} from './Incident';
import { toIncidentFeatures } from './IncidentsLayer';

const sample: Incident = {
  id: '2020-sample-incident',
  subject: 'Sample Hiker',
  subjectAge: 40,
  subjectSex: 'F',
  groupSize: 1,
  category: 'hiker',
  environment: 'temperate',
  terrain: 'mtn',
  dateMissing: '2020-06-01',
  dateFound: '2020-06-03',
  outcome: 'found_alive',
  locationName: 'Sample Park',
  region: 'California',
  country: 'US',
  lkp: {
    lat: 37,
    lng: -119,
    type: 'trailhead_vehicle',
    description: 'Trailhead',
    precision: 'named_feature',
    uncertaintyM: 100,
    derivation: 'Gazetteer',
  },
  found: {
    lat: 37.01,
    lng: -119,
    type: 'subject_found',
    description: 'Creek',
    precision: 'estimated_from_description',
    uncertaintyM: 500,
    derivation: 'Described in source',
  },
  reportedDistance: null,
  summary: 'A sample.',
  notes: '',
  sources: [{ title: 'Example', url: 'https://example.com' }],
};

describe('incident dataset', () => {
  it('contains incidents', () => {
    expect(incidents.length).toBeGreaterThan(0);
  });

  it('has unique ids', () => {
    const ids = incidents.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(incidents.map((i) => [i.id, i] as const))('%s is valid', (_id, incident) => {
    expect(validateIncident(incident)).toEqual([]);
  });

  it('keeps LKP and find location distinct and plausibly close', () => {
    for (const incident of incidents) {
      const distance = getIncidentDistance(incident);
      expect(distance, incident.id).toBeGreaterThan(0);
      expect(distance, incident.id).toBeLessThan(100_000);
    }
  });

  it('never shows subject names in displayed text', () => {
    for (const incident of incidents) {
      const text = getDisplayedText(incident);
      for (const token of getSubjectNameTokens(incident)) {
        expect(text, `${incident.id}: "${token}"`).not.toMatch(
          new RegExp(`(?<![\\p{L}])${token}(?![\\p{L}])`, 'u'),
        );
      }
    }
  });

  it('is sorted newest first', () => {
    const dates = incidents.map((i) => i.dateMissing);
    expect(dates).toEqual(dates.slice().sort().reverse());
  });

  it('looks up incidents by id', () => {
    expect(getIncidentById(incidents[0].id)).toBe(incidents[0]);
    expect(getIncidentById('nope')).toBeUndefined();
    expect(getIncidentById(null)).toBeUndefined();
  });
});

describe('validateIncident', () => {
  it('accepts a well-formed incident', () => {
    expect(validateIncident(sample)).toEqual([]);
  });

  it('accepts truncated dates', () => {
    expect(validateIncident({ ...sample, dateFound: '2021' })).toEqual([]);
    expect(validateIncident({ ...sample, dateFound: '2020-06' })).toEqual([]);
  });

  it('reports problems', () => {
    const errors = validateIncident({
      ...sample,
      id: 'Bad Id',
      category: 'astronaut',
      dateFound: '2019-01-01',
      lkp: { ...sample.lkp, lat: 123, uncertaintyM: 0 },
      sources: [],
    });
    expect(errors).toEqual([
      'id must be kebab-case',
      'unknown category "astronaut"',
      'dateFound is before dateMissing',
      'lkp: invalid lat',
      'lkp: uncertaintyM must be a positive number',
      'at least one source is required',
    ]);
  });
});

describe('incident geometry', () => {
  it('computes distance and bearing from LKP to find', () => {
    expect(getIncidentDistance(sample)).toBeGreaterThan(1100);
    expect(getIncidentDistance(sample)).toBeLessThan(1120);
    expect(getIncidentBearing(sample)).toBeCloseTo(0);
  });

  it('formats distances', () => {
    expect(formatDistance(444)).toBe('440 m');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(23456)).toBe('23 km');
  });

  it('labels sources by publisher rather than title', () => {
    expect(getSourceLabel({ title: 'Named Person found', url: 'https://www.nps.gov/x' })).toBe(
      'nps.gov',
    );
  });

  it('maps categories to behavior hierarchies', () => {
    expect(getBehaviorHierarchy(sample)).toEqual(['hiker', 'temperate', 'mtn']);
    expect(getBehaviorHierarchy({ ...sample, category: 'other' })[0]).toBe('hiker');
  });

  it('estimates time missing from the dates', () => {
    const missing = (dateMissing: string, dateFound: string) =>
      formatTimeMissing({ ...sample, dateMissing, dateFound });
    expect(getTimeMissing(sample)).toEqual({ days: 2, exact: true });
    expect(missing('2020-06-01', '2020-06-01')).toBe('Under a day');
    expect(missing('2020-06-01', '2020-06-02')).toBe('1 day');
    expect(missing('2020-06-01', '2020-06-22')).toBe('3 weeks');
    expect(missing('2020-06-01', '2021-02-01')).toBe('8 months');
    expect(missing('2013-07-22', '2015-10-14')).toBe('2.2 years');
    expect(missing('1996-07-23', '2009-11-12')).toBe('13 years');
    expect(missing('2010-06-24', '2022-02')).toBe('About 12 years');
  });

  it('tags incidents with behavior, terrain and time missing', () => {
    expect(getIncidentTags(sample)).toEqual([
      { label: 'Behavior', value: 'Hiker' },
      { label: 'Terrain', value: 'Temperate · Mountain' },
      { label: 'Time missing', value: '2 days' },
    ]);
  });

  it('links to the planning map at the last known point', () => {
    expect(getMapperHref(sample)).toBe(
      '/?ipp=-119.000000,37.000000&b=hiker,temperate,mtn',
    );
  });

  it('builds a track, LKP and find feature per incident', () => {
    const features = toIncidentFeatures([sample]);
    expect(features.map((f) => f.properties.kind)).toEqual(['track', 'lkp', 'found']);
    expect(features[0].geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-119, 37],
        [-119, 37.01],
      ],
    });
    expect(features.every((f) => f.properties.id === sample.id)).toBe(true);
  });
});
