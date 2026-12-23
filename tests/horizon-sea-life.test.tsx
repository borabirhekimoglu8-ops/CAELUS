import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSeaDraws } from '../src/components/caelus/oneScene';
import { HorizonSea } from '../src/sea/HorizonSea';
import { UNKNOWN_SEA } from '../src/sea/forecast';

const engine = vi.hoisted(() => ({ missing: false, made: 0 }));
vi.mock('../src/sea/engine', () => ({
  // Reading the export fails as a chunk that does not download would.
  get createHorizonSea() {
    if (engine.missing) throw new Error('Failed to fetch dynamically imported module');
    return () => {
      engine.made += 1;
      return { set: () => {}, draw: () => {}, dispose: () => {} };
    };
  },
}));

/** What the rest of the page sees: whether it has to wait for the sea. */
const Other = () => <p>{useSeaDraws() ? 'waits' : 'draws'}</p>;

beforeEach(() => {
  engine.missing = false;
  engine.made = 0;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private seen: (all: { intersectionRatio: number }[]) => void) {}
    observe() {
      this.seen([{ intersectionRatio: 1 }]);
    }
    disconnect() {}
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <>
      <HorizonSea forecast={UNKNOWN_SEA} />
      <Other />
    </>
  );

describe('horizon sea life', () => {
  it('gives the page back to the other scene when the engine cannot be loaded', async () => {
    engine.missing = true;
    show();
    await waitFor(() => expect(screen.getByTestId('horizon-sea').dataset.error).toContain('dynamically imported'));
    expect(screen.getByText('draws')).toBeInTheDocument();
    expect(screen.getByTestId('horizon-sea').querySelector('canvas')).toBeNull();
  });

  it('starts again on a new canvas when the graphics memory is taken back', async () => {
    show();
    await waitFor(() => expect(engine.made).toBe(1));
    expect(screen.getByText('waits')).toBeInTheDocument();
    const first = screen.getByTestId('horizon-sea').querySelector('canvas')!;
    act(() => {
      first.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await waitFor(() => expect(engine.made).toBe(2));
    const canvases = screen.getByTestId('horizon-sea').querySelectorAll('canvas');
    expect(canvases).toHaveLength(1);
    expect(canvases[0]).not.toBe(first);
    expect(screen.getByText('waits')).toBeInTheDocument();
  });
});
