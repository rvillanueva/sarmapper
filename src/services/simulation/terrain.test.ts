import { describe, expect, it, vi } from 'vitest';
import MapboxTerrainProvider from './MapboxTerrainProvider';
import { decodeTerrainRGB, latToTileY, lngToTileX, tileXToLng, tileYToLat, tilesCovering } from './tiles';
import { containmentRank, renderDensityPixels } from './SimulationLayer';

const ORIGIN = { lng: -119.35, lat: 37.77 };

function encode(h: number): [number, number, number] {
  const v = Math.round((h + 10000) * 10);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

describe('tiles', () => {
  it('round-trips tile coordinates', () => {
    const z = 13;
    expect(tileXToLng(lngToTileX(ORIGIN.lng, z), z)).toBeCloseTo(ORIGIN.lng, 9);
    expect(tileYToLat(latToTileY(ORIGIN.lat, z), z)).toBeCloseTo(ORIGIN.lat, 9);
  });

  it('decodes Terrain-RGB', () => {
    const [r, g, b] = encode(2345.6);
    expect(decodeTerrainRGB(r, g, b)).toBeCloseTo(2345.6, 1);
  });

  it('lists covering tiles', () => {
    const tiles = tilesCovering({ west: -119.4, south: 37.7, east: -119.3, north: 37.8 }, 12);
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.every(t => t.z === 12)).toBe(true);
  });
});

describe('MapboxTerrainProvider', () => {
  it('builds an elevation grid from Terrain-RGB tiles', async () => {
    // Every DEM tile: elevation rises 1 m per pixel to the east.
    const decodeImage = vi.fn(async () => {
      const data = new Uint8ClampedArray(256 * 256 * 4);
      for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x++) {
          const [r, g, b] = encode(1000 + x);
          const i = (y * 256 + x) * 4;
          data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
        }
      }
      return { width: 256, height: 256, data };
    });
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('terrain-rgb')) return new Response(new Uint8Array([1]), { status: 200 });
      return new Response('nope', { status: 404 });
    });
    const provider = new MapboxTerrainProvider({
      accessToken: 'test',
      fetch: fetchMock as unknown as typeof fetch,
      decodeImage,
    });
    const { grid, warnings } = await provider.load(ORIGIN, 2000);
    expect(grid.hasElevation).toBe(true);
    const z = grid.elevationAt(0, 0);
    expect(z).toBeGreaterThanOrEqual(1000);
    expect(z).toBeLessThanOrEqual(1256);
    // Vector tiles 404 → trails ignored, but the run still works.
    expect(warnings.some(w => w.includes('Trail'))).toBe(true);
    expect(fetchMock.mock.calls.every(([u]) => String(u).includes('access_token=test'))).toBe(true);

    // A second load in the same area is served from the cache.
    const calls = fetchMock.mock.calls.length;
    await provider.load(ORIGIN, 2000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('fetches street tiles at z13+ (where trails exist) and limits coverage instead of zooming out', async () => {
    const urls: string[] = [];
    const provider = new MapboxTerrainProvider({
      accessToken: 'x',
      maxVectorTiles: 25,
      fetch: (async (u: string) => {
        urls.push(String(u));
        return new Response('', { status: 404 });
      }) as unknown as typeof fetch,
    });
    const { warnings } = await provider.load(ORIGIN, 30000);
    const vectorZooms = urls
      .filter(u => u.includes('streets'))
      .map(u => Number(u.split('mapbox-streets-v8/')[1].split('/')[0]));
    expect(vectorZooms.length).toBeLessThanOrEqual(25);
    expect(Math.min(...vectorZooms)).toBeGreaterThanOrEqual(13);
    expect(warnings.some(w => w.includes('within about'))).toBe(true);
  });

  it('falls back to flat terrain when nothing loads', async () => {
    const provider = new MapboxTerrainProvider({
      accessToken: 'x',
      fetch: (async () => new Response('', { status: 403 })) as unknown as typeof fetch,
    });
    const { grid, warnings } = await provider.load(ORIGIN, 1000);
    expect(grid.hasElevation).toBe(false);
    expect(warnings).toHaveLength(2);
  });
});

describe('density rendering', () => {
  it('ranks cells by cumulative probability', () => {
    const d = new Float32Array([0.5, 0.3, 0.2, 0]);
    const r = containmentRank(d);
    expect(r[0]).toBeCloseTo(0.5);
    expect(r[1]).toBeCloseTo(0.8);
    expect(r[2]).toBeCloseTo(1.0);
    expect(r[3]).toBe(1);
  });

  it('leaves cells outside the 95% region transparent', () => {
    const d = new Float32Array([0.9, 0.06, 0.04, 0]);
    const px = renderDensityPixels(d, 2, 2);
    expect(px[3]).toBeGreaterThan(0);
    expect(px[2 * 4 + 3]).toBe(0);
    expect(px[3 * 4 + 3]).toBe(0);
  });
});
