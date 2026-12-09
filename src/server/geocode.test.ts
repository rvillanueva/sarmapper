import { describe, expect, it } from 'vitest';
import { mapboxToCandidates, nameFromMapbox, nameFromNominatim, nominatimToCandidates } from './geocode';

describe('nominatimToCandidates', () => {
  it('maps Nominatim results and drops ones without coordinates', () => {
    expect(
      nominatimToCandidates([
        {
          name: 'Glacier Point',
          display_name: 'Glacier Point, Four Mile Trail, Mariposa County, California',
          category: 'tourism',
          type: 'viewpoint',
          lat: '37.7306704',
          lon: '-119.5736664',
        },
        { display_name: 'Nowhere', lat: 'x', lon: '1' },
      ]),
    ).toEqual([
      {
        source: 'openstreetmap',
        name: 'Glacier Point',
        description: 'Glacier Point, Four Mile Trail, Mariposa County, California',
        kind: 'tourism/viewpoint',
        lat: 37.7306704,
        lng: -119.5736664,
      },
    ]);
  });

  it('reads the category from `class` in format=json responses', () => {
    expect(nominatimToCandidates([{ class: 'natural', type: 'peak', lat: '1', lon: '2' }])[0].kind).toBe(
      'natural/peak',
    );
  });

  it('falls back to the first part of display_name for the name', () => {
    expect(nominatimToCandidates([{ display_name: 'Half Dome, Yosemite', lat: '1', lon: '2' }])[0].name).toBe(
      'Half Dome',
    );
  });
});

describe('mapboxToCandidates', () => {
  it('maps Search Box features and drops ones without coordinates', () => {
    expect(
      mapboxToCandidates([
        {
          geometry: { coordinates: [-119.5333, 37.746] },
          properties: {
            name: 'Half Dome',
            full_address: 'Yosemite National Park, California 95389, United States',
            feature_type: 'poi',
            poi_category: ['mountain', 'outdoors'],
          },
        },
        { geometry: { coordinates: [] }, properties: { name: 'Broken' } },
      ]),
    ).toEqual([
      {
        source: 'mapbox',
        name: 'Half Dome',
        description: 'Yosemite National Park, California 95389, United States',
        kind: 'poi/mountain/outdoors',
        lat: 37.746,
        lng: -119.5333,
      },
    ]);
  });
});

describe('nameFromNominatim', () => {
  it('prefers the nearest settlement over the feature', () => {
    expect(
      nameFromNominatim({
        name: 'Meysan Creek',
        category: 'waterway',
        address: { stream: 'Meysan Creek', hamlet: 'Whitney Portal', county: 'Inyo County', state: 'California', 'ISO3166-2-lvl4': 'US-CA' },
      }),
    ).toBe('Whitney Portal, CA');
  });

  it('falls back to the feature, then the county', () => {
    expect(
      nameFromNominatim({
        name: 'Lyell Fork',
        address: { river: 'Lyell Fork', county: 'Madera County', 'ISO3166-2-lvl4': 'US-CA' },
      }),
    ).toBe('Lyell Fork, CA');
    expect(
      nameFromNominatim({ address: { county: 'Skamania County', state: 'Washington', 'ISO3166-2-lvl4': 'US-WA' } }),
    ).toBe('Skamania County, WA');
  });

  it('uses the state name outside the US', () => {
    expect(nameFromNominatim({ address: { village: 'Grindelwald', state: 'Bern', country: 'Switzerland' } })).toBe(
      'Grindelwald, Bern',
    );
  });

  it('returns null with nothing to go on', () => {
    expect(nameFromNominatim({})).toBeNull();
  });
});

describe('nameFromMapbox', () => {
  it('names the containing place with its region code', () => {
    expect(
      nameFromMapbox([
        { properties: { feature_type: 'postcode', name: '93545' } },
        { properties: { feature_type: 'place', name: 'Lone Pine', context: { region: { region_code: 'CA', name: 'California' } } } },
      ]),
    ).toBe('Lone Pine, CA');
  });
});
