import { afterEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('maplibre-gl', () => ({
  default: {
    addProtocol: () => {},
    Map: class {
      on() {}
      getCanvas() {
        const canvas = document.createElement('canvas');
        canvas.getContext = () => null;
        return canvas;
      }
      remove() {
        calls.push('map.remove');
      }
      resize() {}
      setPixelRatio() {}
      triggerRepaint() {}
    },
  },
}));

import { mountWorldMap } from '../src/world/mapHost';

const hooks = () => ({ releaseScene: () => calls.push('releaseScene'), onPixelRatio: () => {}, onContextRestored: () => {} });
const options = () => ({ style: { version: 8 as const, sources: {}, layers: [] } });

describe('world map host', () => {
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });

  it('creates no map in jsdom but still releases the scene', () => {
    const host = mountWorldMap(document.createElement('div'), options, hooks());
    expect(host.map).toBeNull();
    host.release();
    expect(host.isDisposed()).toBe(true);
    expect(calls).toEqual(['releaseScene']);
  });

  it('releases the scene before it removes the map, once', () => {
    vi.stubGlobal('navigator', { userAgent: 'browser' });
    const host = mountWorldMap(document.createElement('div'), options, hooks());
    expect(host.map).not.toBeNull();
    host.release();
    host.release();
    expect(calls).toEqual(['releaseScene', 'map.remove']);
  });
});
