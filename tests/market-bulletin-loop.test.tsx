import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { bulletinHub } from '../src/services/bulletinHub';
import { I18nProvider } from '../src/i18n';
import { MarketWatchView } from '../src/views/MarketWatch/MarketWatchView';

describe('N6 Regression: MarketWatch cold-boot bulletinHub render stability', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    bulletinHub.stop();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    bulletinHub.stop();
  });

  it('does not trigger React Error #185 (infinite loop) when mounting MarketWatchView on cold empty cache', async () => {
    let resolveGazette: ((res: Response) => void) | null = null;
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/market/gazette')) {
        return new Promise<Response>((resolve) => {
          resolveGazette = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <I18nProvider>
          <MarketWatchView />
        </I18nProvider>
      );
      expect(screen.getByTestId('market-watch-view')).toBeInTheDocument();
      // Repeated idle loads with identical empty arrays must be idempotent (0 listener storms)
      const subSpy = vi.fn();
      const unsub = bulletinHub.subscribe(subSpy);
      bulletinHub.load([]);
      bulletinHub.load([]);
      expect(subSpy).toHaveBeenCalledTimes(0);
      unsub();

      await act(async () => {
        resolveGazette?.(new Response('{}', { status: 503 }));
      });
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });
});
