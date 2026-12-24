import { afterEach, expect, it, vi } from 'vitest';
import type { WaveGridFile } from '../../src/domain/seaLayers/grid';
import { createSunLayer } from '../../src/world/layers/sun';
import { createWaveLayer } from '../../src/world/layers/waves';

afterEach(() => vi.restoreAllMocks());

// The map turns each picture into a data URL. A canvas on the graphics card makes that wait for all
// map drawing in the queue, and the page stands still while it does.
it('paints the sea light and the sun shade in memory, not on the graphics card', () => {
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: () => {},
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,');
  const map = { on: () => {}, off: () => {}, getZoom: () => 1, addSource: () => {}, getSource: () => undefined, addLayer: () => {}, getLayer: () => undefined, setLayoutProperty: () => {} };
  const at = Date.parse('2026-12-22T00:00:00Z');
  const file: WaveGridFile = { version: 1, generated_utc: '2026-12-22T00:00:00Z', model: 'fixture', step_deg: 90, lat_min: -45, lon_min: -180, nlat: 2, nlon: 4, steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: [1, 1, 2, 3, 4, 5, 6, 7] }] };
  const time = { atMs: at, anchorMs: at, offsetH: 0, mode: 'live' } as const;
  const camera = { lon: 0, lat: 0, zoom: 1, pitch: 0, bearing: 0 };

  const waves = createWaveLayer('land');
  waves.mount(map as never);
  waves.setGrid(file);
  waves.update(time, camera);
  const afterWaves = getContext.mock.calls.length;
  expect(afterWaves).toBeGreaterThan(0);

  const sun = createSunLayer('ships');
  sun.mount(map as never);
  sun.update(time, camera);
  expect(getContext.mock.calls.length).toBeGreaterThan(afterWaves);
  for (const call of getContext.mock.calls) expect(call).toEqual(['2d', { willReadFrequently: true }]);
});
