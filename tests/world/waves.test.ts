import { describe, expect, it, vi } from 'vitest';
import { SEA_GRID_OFFSETS_H, type WaveGridFile } from '../../src/domain/seaLayers/grid';
import { parseSeaGrid, stepNear, STEP_REACH_MS, waveHeightAt } from '../../src/world/data/seaGrid';
import { createWaveLayer, fillCoast, waveColour, waveField } from '../../src/world/layers/waves';

const file: WaveGridFile = {
  version: 1, generated_utc: '2026-12-22T00:00:00Z', model: 'fixture', step_deg: 90, lat_min: -45, lon_min: -180, nlat: 2, nlon: 4,
  steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: [1, null, 2, 3, 4, 5, 6, 7] }],
};

describe('wave grid', () => {
  it('reads anything but a full ok envelope as unknown', () => {
    for (const body of [null, { ok: false, error: 'FEATURE_OFF' }, { status: 'bilinmiyor', data: null }, { status: 'ok', data: {} }])
      expect(parseSeaGrid(body)).toEqual({ status: 'unknown' });
    expect(parseSeaGrid({ status: 'ok', data: file, stale: true })).toMatchObject({ status: 'ok', source: { model: 'fixture', stale: true } });
  });

  it('never shows a step beyond the model times', () => {
    const at = Date.parse('2026-12-22T00:00:00Z');
    expect(stepNear(['2026-12-22T00:00:00Z', '2026-12-22T03:00:00Z'], at + 2 * 3_600_000)).toBe(1);
    expect(stepNear(['2026-12-22T00:00:00Z'], at + STEP_REACH_MS + 1)).toBeNull();
    expect(stepNear([], at)).toBeNull();
  });

  it('has a published step for every hour of the two days ahead', () => {
    const start = Date.parse('2026-12-22T00:00:00Z');
    const published = SEA_GRID_OFFSETS_H.map((h) => new Date(start + h * 3_600_000).toISOString());
    for (let h = 0; h <= 48; h++) expect(stepNear(published, start + h * 3_600_000)).not.toBeNull();
  });

  it('gives the cell value at a point, across the date line, and null on land or off the grid', () => {
    expect(waveHeightAt(file, 0, -180, -45)).toBe(1);
    expect(waveHeightAt(file, 0, 179, -45)).toBe(1);
    expect(waveHeightAt(file, 0, -90, -45)).toBeNull();
    expect(waveHeightAt(file, 0, 0, 135)).toBeNull();
  });

  it('fills empty cells beside the sea for drawing only, and leaves a far one empty', () => {
    // The row goes all the way round the globe, so its two ends are neighbours.
    expect(fillCoast([2, null, null, null, null, null, null, null, null, 4], 1, 10)).toEqual([2, 2, 2, 2, null, null, 4, 4, 4, 4]);
  });

  it('colours the smoothed height, so an even sea is one even colour', () => {
    const calm: WaveGridFile = { ...file, step_deg: 10, lat_min: -80, nlat: 17, nlon: 36, steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: Array(17 * 36).fill(2.5) }] };
    const pixels = waveField(calm, 0, 64);
    const seen = new Set<string>();
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3]) seen.add(pixels.slice(i, i + 3).join());
    expect([...seen]).toEqual([waveColour(2.5).join()]);
    expect(pixels[3]).toBe(0); // beyond the grid's last row nothing is painted
  });

  it('defers invisible wave-raster synthesis above zoom 9 and reuses cached looks across day/dark flips (K1c)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToDataUrl = HTMLCanvasElement.prototype.toDataURL;
    let toDataUrlCalls = 0;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: () => {},
    })) as unknown as typeof origGetContext;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => {
      toDataUrlCalls += 1;
      return `data:image/png;base64,stub-${toDataUrlCalls}`;
    });

    try {
      let zoom = 1.6;
      const zoomListeners = new Set<() => void>();
      const updateImage = vi.fn();
      const sources = new Map<string, { url: string; updateImage: typeof updateImage }>();
      const layers = new Map<string, unknown>();
      const mockMap = {
        getZoom: () => zoom,
        on: (ev: string, fn: () => void) => {
          if (ev === 'zoom') zoomListeners.add(fn);
        },
        off: (ev: string, fn: () => void) => {
          if (ev === 'zoom') zoomListeners.delete(fn);
        },
        addSource: (id: string, spec: { url: string }) => {
          sources.set(id, { url: spec.url, updateImage });
        },
        getSource: (id: string) => sources.get(id),
        removeSource: (id: string) => sources.delete(id),
        addLayer: (layer: { id: string }) => layers.set(layer.id, layer),
        getLayer: (id: string) => layers.get(id),
        removeLayer: (id: string) => layers.delete(id),
        setLayoutProperty: () => {},
      };

      const layer = createWaveLayer('land');
      layer.setQuality({ waveDetail: 'reduced', dprCap: 1 });
      layer.mount(mockMap as never);
      layer.setGrid(file);
      const t0 = Date.parse('2026-12-22T00:00:00Z');
      layer.update(
        { atMs: t0, anchorMs: t0, offsetH: 0, mode: 'live' },
        { lon: 27, lat: 30, zoom: 1.6, pitch: 0, bearing: 0 },
      );
      layer.setLook('day');
      const baselineCalls = toDataUrlCalls;
      expect(baselineCalls).toBe(2); // initial 'dark' + 'day'

      // Jumping to a ship at zoom 17.3 (> maxzoom 9) where sun is dusk ('dark') must NOT synthesize an invisible 512x512 PNG,
      // and returning to planet at zoom 1.6 ('day') must do 0 `toDataURL` and 0 `updateImage` calls!
      zoom = 17.3;
      layer.setLook('dark');
      expect(layer.step()).toBe(0);
      expect(toDataUrlCalls).toBe(baselineCalls);
      expect(updateImage).toHaveBeenCalledTimes(1); // only the earlier initial 'day' switch

      zoom = 1.6;
      layer.setLook('day');
      for (const fn of zoomListeners) fn();
      expect(toDataUrlCalls).toBe(baselineCalls);
      expect(updateImage).toHaveBeenCalledTimes(1);

      // Even toggling 'dark' <-> 'day' directly at zoom 1.6 hits the bounded 4-entry cache with 0 new `toDataURL` calls.
      layer.setLook('dark');
      layer.setLook('day');
      expect(toDataUrlCalls).toBe(baselineCalls);

      layer.dispose();
      expect(zoomListeners.size).toBe(0);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toDataURL = origToDataUrl;
    }
  });
});
