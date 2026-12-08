import { describe, expect, it } from 'vitest';
import { getDistance, getRhumbLineBearing } from 'geolib';
import {
  bearingBetween,
  getDirectionPoint,
  isValidLatLng,
  mergeBehaviorKeys,
  normalizeBearing,
} from './initialSetup';

describe('isValidLatLng', () => {
  it('accepts in-range coordinates', () => {
    expect(isValidLatLng({ lat: 37.7757, lng: -119.3487 })).toBe(true);
  });

  it('rejects out-of-range or non-finite values', () => {
    expect(isValidLatLng({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: 0, lng: -181 })).toBe(false);
    expect(isValidLatLng({ lat: NaN, lng: 0 })).toBe(false);
  });
});

describe('normalizeBearing', () => {
  it('wraps into [0, 360)', () => {
    expect(normalizeBearing(-90)).toBe(270);
    expect(normalizeBearing(360)).toBe(0);
    expect(normalizeBearing(45)).toBe(45);
  });
});

describe('bearingBetween', () => {
  it('returns the bearing from one point to another', () => {
    expect(bearingBetween({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 0);
    expect(bearingBetween({ lat: 0, lng: 0 }, { lat: -1, lng: 0 })).toBeCloseTo(180, 0);
  });
});

describe('mergeBehaviorKeys', () => {
  it('keeps defaults where parsed values are null', () => {
    expect(mergeBehaviorKeys(['hiker', 'temperate', 'mtn'], ['dementia', null, 'flat'])).toEqual([
      'dementia',
      'temperate',
      'flat',
    ]);
  });
});

describe('getDirectionPoint', () => {
  const origin = { lat: 37.775754, lng: -119.348739 };
  const toGeo = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

  it('places the point at the median distance along the bearing', () => {
    const point = getDirectionPoint(origin, 90, [0.5, 2, 5, 10]);
    expect(getDistance(toGeo(origin), toGeo(point))).toBeCloseTo(2000, -1);
    expect(getRhumbLineBearing(toGeo(origin), toGeo(point))).toBeCloseTo(90, 0);
  });

  it('falls back to 1km when the median distance is missing', () => {
    const point = getDirectionPoint(origin, 0, [0.3, 0]);
    expect(getDistance(toGeo(origin), toGeo(point))).toBeCloseTo(1000, -1);
  });
});
