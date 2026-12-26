import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { computeOpenSceneViewportRatio } from '../src/components/PassageSimulatorShell';
import { webglBudgetGuard } from '../src/webgl/webglBudgetGuard';

vi.mock('../src/map/MaritimeMapScene', () => ({
  MaritimeMapScene: ({ route, globeMode }: any) => (
    <div data-testid="mock-maritime-map" data-globe={String(globeMode)}>
      Harita Sahnesi: {route.origin.unlocode} → {route.destination.unlocode}
    </div>
  ),
}));

import App from '../src/App';

describe('NİHAİ DOĞRULAMA KAPISI (CAELUS v25 Uçtan Uca Denetim)', () => {
  it('Tüm Ana Menü sekmeleri, 56px PASSAGE çekmeceleri, /api/vessels arama + 360° GA planı ve 4 KPI raporu sıfır konsol hatası ve sıfır jargonla çalışır', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/vessels')) {
        return new Response(
          JSON.stringify({
            vessels: [
              {
                imo: '8607933',
                name: 'İDO EGE',
                flag: 'TR',
                mmsi: '271000491',
                callsign: '',
                shipType: 40,
                loaMeters: 38.8,
                beamMeters: 9.4,
                draftMeters: 2.05,
                photoUrl: '/assets/ships/IMO_8607933.webp',
                photoSha256: 'e5811c723f695e5cbba008ed15102daeae8fad4ebbf99f10b1d7ada8f9d2d610',
                photoRegistry: 'ShipSpotting',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/v1/agencies')) {
        return new Response(JSON.stringify({ items: [], next_cursor: null, count: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/sof')) {
        return new Response(JSON.stringify({ items: [], count: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;

    try {
      const { container } = render(<App />);

    // 1. Ana Menü 3 Kurumsal Sekmeyi gez ve sıfır jargon doğrula
    fireEvent.click(await screen.findByTestId('frame-menu-btn', undefined, { timeout: 6000 }));
    fireEvent.click(screen.getByTestId('primary-rail-worldmonitor'));
    await waitFor(
      () => {
        expect(screen.getByTestId('straits-page')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    fireEvent.click(screen.getByTestId('straits-tab-operator'));
    await waitFor(
      () => {
        expect(screen.getByTestId('worldmonitor-tab')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-verification'));
    await waitFor(
      () => {
        expect(screen.getByTestId('verification-page')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-assistant'));
    await waitFor(
      () => {
        expect(screen.getByTestId('voice-assistant-panel')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // 2. Küresel Hat Planlama sekmesine dön, dinamik UN/LOCODE seç ve PASSAGE'a geç
    fireEvent.click(screen.getByTestId('header-caelus-logo'));
    fireEvent.click(screen.getByTestId('origin-port-trigger'));
    fireEvent.click(screen.getByText('Seferihisar / Sigacik (Teos)'));
    fireEvent.click(screen.getByTestId('dest-port-trigger'));
    fireEvent.click(screen.getByText('Samos (Vathy)'));
    fireEvent.click(screen.getByTestId('launch-passage-btn'));

    // 3. >=%85 açık sahne, 56px sol çubuk, üstte sıfır çift hap bar, sıfır varsayılan gemi
    // The scene opens once the way over water is known; no straight line is drawn meanwhile.
    expect(await screen.findByTestId('left-56px-rail', undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(computeOpenSceneViewportRatio(1920, 1080, false)).toBeGreaterThanOrEqual(0.85);
    expect(screen.getByText('Choose a ship')).toBeInTheDocument();

    // 4. Sağ üstten gerçek /api/vessels aramasıyla IMO 8607933 (İDO EGE) seç
    fireEvent.click(screen.getByText('Choose a ship'));
    fireEvent.change(screen.getByTestId('vessel-search-input'), {
      target: { value: '8607933' },
    });
    await waitFor(
      () => {
        expect(screen.getByTestId('vessel-option-8607933')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    fireEvent.click(screen.getByTestId('vessel-option-8607933'));
    expect(screen.getByText(/İDO EGE [•·] IMO 8607933/)).toBeInTheDocument();

    // 5. 360° Gemi görünümüne geç: Çevrimdışı Kademe-1 .glb stüdyosu + Fotoğraf & GA planı
    fireEvent.click(screen.getByText('360° Ship'));
    await waitFor(
      () => {
        expect(screen.getByTestId('ship-studio-360-stage')).toBeInTheDocument();
        expect(screen.getByTestId('studio-tab-3d')).not.toBeDisabled();
      },
      { timeout: 18000 }
    );
    fireEvent.click(screen.getByTestId('studio-tab-ga'));
    await waitFor(
      () => {
        expect(screen.getByText('General Arrangement (GA)')).toBeInTheDocument();
      },
      { timeout: 6000 }
    );
    expect(screen.getByText(/LOA: 38\.8 m/)).toBeInTheDocument();
    expect(webglBudgetGuard.getSnapshot().activeCount).toBeLessThanOrEqual(1);

    // 6. 56px sol çubuktaki 5 çekmeceyi sırayla aç ve 4 KPI Nihai Raporu doğrula
    fireEvent.click(screen.getByText('3D Map'));

    fireEvent.click(screen.getByTestId('rail-btn-route_safety'));
    await waitFor(() => {
      expect(screen.getByTestId('passage-single-drawer')).toBeInTheDocument();
    }, { timeout: 6000 });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('rail-btn-notebook'));
    await waitFor(() => {
      expect(screen.getByText(/Studio Output & Audio Summary/)).toBeInTheDocument();
    }, { timeout: 6000 });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('rail-btn-agents_competitors'));
    await waitFor(() => {
      expect(screen.getByText(/2026 Route & Competitor Tariff Benchmark/)).toBeInTheDocument();
    }, { timeout: 6000 });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('rail-btn-commercial_class'));
    await waitFor(() => {
      expect(screen.getByText(/6-Channel Commercial Sales Model/)).toBeInTheDocument();
    }, { timeout: 6000 });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    fireEvent.click(screen.getByTestId('rail-btn-executive_report'));
    await waitFor(() => {
      expect(screen.getByTestId('executive-4-kpi-grid')).toBeInTheDocument();
    }, { timeout: 6000 });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // 7. Sıfır konsol hatası doğrulaması
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
      consoleErrorSpy.mockRestore();
    }
  }, 45000);
});
