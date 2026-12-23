import { describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({ default: { addProtocol: () => {} } }));

import { coastFile, createGroundLayer, landInTile, landShapes, tileOf } from '../../src/world/layers/ground';

const square = (west: number, south: number, east: number, north: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
});
const land = landShapes({ type: 'FeatureCollection', features: [square(10, 10, 20, 20), square(-180, -90, 180, -80)] });

describe('satellite ground', () => {
  it('places land in Web Mercator and keeps the poles inside the square', () => {
    const [x0, y0, x1, y1] = land[0]!.box;
    expect(x0).toBeCloseTo(190 / 360, 9);
    expect(x1).toBeCloseTo(200 / 360, 9);
    expect(y0).toBeCloseTo(0.44324, 4);
    expect(y1).toBeCloseTo(0.47208, 4);
    expect(land[1]!.box[3]).toBeCloseTo(1, 5);
  });

  it('finds the land of a tile, and none in open sea', () => {
    expect(landInTile(land, 0, 0, 0)).toHaveLength(2);
    expect(landInTile(land, 3, 4, 3)).toEqual([land[0]]);
    expect(landInTile(land, 3, 0, 3)).toEqual([]);
  });

  it('opens with the small coast file and takes the detailed one only close by', () => {
    expect(coastFile(3)).toContain('110m');
    expect(coastFile(4)).toContain('50m');
  });

  it('reads the tile out of its address as z, y, x', () => {
    expect(tileOf('caelus-ground://5/11/18')).toEqual({ z: 5, y: 11, x: 18 });
    expect(tileOf('caelus-ground://5/11')).toBeNull();
  });

  it('draws under the coast line, leaves with the coarse coast, and takes everything with it', () => {
    const layers = new Map<string, { layer: { paint: Record<string, unknown> }; before?: string }>([['coast-light', { layer: { paint: {} } }]]);
    const sources = new Map<string, { maxzoom: number }>();
    const map = {
      addSource: (id: string, s: { maxzoom: number }) => sources.set(id, s),
      getSource: (id: string) => sources.get(id),
      removeSource: (id: string) => sources.delete(id),
      addLayer: (layer: { id: string; paint: Record<string, unknown> }, before?: string) => layers.set(layer.id, { layer, before }),
      getLayer: (id: string) => layers.get(id),
      removeLayer: (id: string) => layers.delete(id),
    };
    const shown = vi.fn();
    const ground = createGroundLayer('coast-light', shown);
    ground.mount(map as never);
    expect(layers.get('world-ground')!.before).toBe('coast-light');
    expect(layers.get('world-ground')!.layer.paint['raster-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0]);
    expect(sources.get('world-ground')!.maxzoom).toBe(8);
    // Nothing has arrived, so no source is named.
    expect(shown).not.toHaveBeenCalled();
    ground.dispose();
    expect(sources.size).toBe(0);
    expect([...layers.keys()]).toEqual(['coast-light']);
  });
});
