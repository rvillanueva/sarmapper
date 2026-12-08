import { describe, expect, it } from 'vitest';
import { getDistance, getRhumbLineBearing } from 'geolib';
import {
  formatLatLng,
  getDirectionPoint,
  mergeBehaviorKeys,
  normalizeBearing,
  parseLatLng,
} from './initialSetup';

describe('parseLatLng', () => {
  it('parses comma separated lat, lng', () => {
    expect(parseLatLng('37.7757, -119.3487')).toEqual({ lat: 37.7757, lng: -119.3487 });
  });

  it('parses whitespace separated values', () => {
    expect(parseLatLng(' 37.7757   -119.3487 ')).toEqual({ lat: 37.7757, lng: -119.3487 });
  });

  it('rejects malformed or out-of-range input', () => {
    expect(parseLatLng('')).toBeNull();
    expect(parseLatLng('37.7')).toBeNull();
    expect(parseLatLng('abc, 12')).toBeNull();
    expect(parseLatLng('91, 0')).toBeNull();
    expect(parseLatLng('0, 181')).toBeNull();
    expect(parseLatLng('1, 2, 3')).toBeNull();
  });

  it('round-trips with formatLatLng', () => {
    const point = { lat: 37.775754, lng: -119.348739 };
    expect(parseLatLng(formatLatLng(point))).toEqual(point);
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

describe('normalizeBearing', () => {
  it('wraps into [0, 360)', () => {
    expect(normalizeBearing(-90)).toBe(270);
    expect(normalizeBearing(360)).toBe(0);
    expect(normalizeBearing(45)).toBe(45);
  });
});

describe('mergeBehaviorKeys', () => {
  it('keeps current keys where parsed values are null', () => {
    expect(mergeBehaviorKeys(['hiker', 'temperate', 'mtn'], ['dementia', null, 'flat'])).toEqual([
      'dementia',
      'temperate',
      'flat',
    ]);
  });
});
