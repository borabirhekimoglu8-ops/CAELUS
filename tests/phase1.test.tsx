import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { screen, fireEvent } from '@testing-library/dom';
import fs from 'node:fs';
import path from 'node:path';
import { CAELUS_PALETTE, LAYOUT_CONSTANTS } from '../src/theme/caelusPalette';
import {
  formatVesselMetric,
  mapApiVesselToVerifiedImoVessel,
  validateImoNumber,
} from '../src/data/imoVesselsRegistry';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import {
  computeMaritimeSeaRoute,
  segmentCrossesAnyLand,
} from '../src/routing/maritimeSeaRouter';
import { webglBudgetGuard } from '../src/webgl/webglBudgetGuard';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { computeOpenSceneViewportRatio } from '../src/components/PassageSimulatorShell';

// JSDOM ortamında MapLibre WebGL bağlamını hafifçe taklit et (gerçek tarayıcıda tam WebGL çalışır)
vi.mock('../src/map/MaritimeMapScene', () => ({
  MaritimeMapScene: ({ route, globeMode }: any) => (
    <div data-testid="mock-maritime-map" data-globe={String(globeMode)}>
      Deniz Rotası: {route.origin.unlocode} - {route.destination.unlocode}
    </div>
  ),
}));

import App from '../src/App';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('FAZ 1 — Modern Denizcilik SaaS Kabuğu, Harita & 360° Gemi Çekirdek Doğrulaması', () => {
  it('1. Resmi CAELUS v25 renk paleti ve 56px sol çubuk sabitlerini eksiksiz korur', () => {
    expect(CAELUS_PALETTE.abyssBg).toBe('#030A0E');
    expect(CAELUS_PALETTE.sapphirePrimary).toBe('#0C539B');
    expect(CAELUS_PALETTE.coralAlert).toBe('#B9331C');
    expect(CAELUS_PALETTE.brassGold).toBe('#B4996F');
    expect(CAELUS_PALETTE.champagneLight).toBe('#E5CE9F');
    expect(CAELUS_PALETTE.textPrimary).toBe('#CFCFCF');
    expect(CAELUS_PALETTE.textSecondary).toBe('#ACACAC');
    expect(LAYOUT_CONSTANTS.LEFT_RAIL_WIDTH_PX).toBe(56);
    expect(LAYOUT_CONSTANTS.MIN_OPEN_SCENE_RATIO).toBeGreaterThanOrEqual(0.85);
  });

  it('2. Sıfır sabit/örnek gemi: imoVesselsRegistry sabit katalog içermez ve IMO A.600(15) kontrol basamağını zorlar', () => {
    const regSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/data/imoVesselsRegistry.ts'),
      'utf8'
    );
    expect(regSrc).not.toMatch(/VERIFIED_IMO_VESSELS/);

    // Geçerli IMO numaraları geçmeli, kontrol basamağı hatalı olanlar reddedilmeli
    expect(validateImoNumber('8607933')).toBe(true);
    expect(validateImoNumber('9008603')).toBe(true);
    expect(validateImoNumber('8607934')).toBe(false);
    expect(validateImoNumber('1234560')).toBe(false);

    // Gerçek verisi olmayan teknik ölçüler kesinlikle — gösterir
    const unverified = mapApiVesselToVerifiedImoVessel({
      imo: '9008603',
      name: 'MSC America',
      flag: 'PA',
      mmsi: '355028000',
    });
    expect(unverified).not.toBeNull();
    expect(formatVesselMetric(unverified!, unverified!.loaMeters, 1, 'm')).toBe('—');
    expect(formatVesselMetric(unverified!, unverified!.beamMeters, 1, 'm')).toBe('—');
  });

  it('3. Sıfır bloklu prosedürel küp/silindir gemi: Kaynak kodda BoxGeometry ve CylinderGeometry sıfırdır', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = collectSourceFiles(srcRoot);
    for (const file of files) {
      if (file.endsWith('jargonGuard.ts')) continue;
      const code = fs.readFileSync(file, 'utf8');
      expect(code).not.toMatch(/\bBoxGeometry\b/);
      expect(code).not.toMatch(/\bCylinderGeometry\b/);
    }
  });

  it('4. Gerçek deniz rotaları mendirek ve boğaz ara noktalarından geçer; karadan/adadan asla geçmez', () => {
    const pairs: Array<[string, string]> = [
      ['TRSEF', 'GRSMI'],
      ['TRKUS', 'GRSMI'],
      ['TRKUS', 'GRPTH'],
      ['TRCES', 'GRJKH'],
      ['TRAYV', 'GRMYT'],
      ['TRBXN', 'GRKGS'],
      ['TRMRM', 'GRRHO'],
      ['TRIZM', 'GRPIR'],
      ['TRIST', 'GRPIR'],
    ];

    for (const [origCode, destCode] of pairs) {
      const orig = getPortByUnlocode(origCode)!;
      const dest = getPortByUnlocode(destCode)!;
      expect(orig).toBeDefined();
      expect(dest).toBeDefined();

      const route = computeMaritimeSeaRoute(orig, dest, 28.5);
      expect(route.totalDistanceNm).toBeGreaterThan(1.5);
      expect(route.pathCoords.length).toBeGreaterThan(4);
      expect(route.timestamps.length).toBe(route.pathCoords.length);

      // Mendirek çıkışları arası tüm açık deniz segmentlerinin kara poligonlarını kesmediğini doğrula
      const seaInterior = route.pathCoords.slice(1, -1);
      for (let i = 0; i < seaInterior.length - 1; i++) {
        expect(segmentCrossesAnyLand(seaInterior[i], seaInterior[i + 1])).toBe(false);
      }
    }
  });

  it('5. Intel Iris Xe tekil WebGL bütçesi aynı anda en fazla 1 aktif bağlama izin verir', () => {
    let mapReleased = 0;
    let studioReleased = 0;

    webglBudgetGuard.releaseAll();
    expect(webglBudgetGuard.getSnapshot().activeCount).toBe(0);

    webglBudgetGuard.acquire('maplibre-deck', () => {
      mapReleased += 1;
    });
    expect(webglBudgetGuard.getSnapshot().activeCount).toBe(1);
    expect(webglBudgetGuard.getSnapshot().activeOwner).toBe('maplibre-deck');

    // 360° Gemi Stüdyosuna geçildiğinde harita bağlamı anında kapatılır, bütçe 1 kalır
    const releaseStudio = webglBudgetGuard.acquire('ship-studio-360', () => {
      studioReleased += 1;
    });
    expect(mapReleased).toBe(1);
    expect(webglBudgetGuard.getSnapshot().activeCount).toBe(1);
    expect(webglBudgetGuard.getSnapshot().activeOwner).toBe('ship-studio-360');

    releaseStudio();
    expect(studioReleased).toBe(1);
    expect(webglBudgetGuard.getSnapshot().activeCount).toBe(0);
  });

  it('6. Ana Ekran sıfır örnek hat kartı ve sıfır varsayılan gemi ile açılır; PASSAGE >=%85 açık sahne sunar ve sıfır jargon içerir', async () => {
    const { container } = render(<App />);
    expect(screen.getByTestId('home-hub-screen')).toBeInTheDocument();

    // Örnek sabit hat kartı olmamalı; başlatma düğmesi liman seçilene kadar kapalı olmalı
    const launchBtn = screen.getByTestId('launch-passage-btn') as HTMLButtonElement;
    expect(launchBtn.disabled).toBe(true);

    // Ana Ekran metinlerinde sıfır geliştirici jargonu
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // Dinamik UN/LOCODE kalkış (TRSEF) ve varış (GRSMI) limanı seç
    fireEvent.click(screen.getByTestId('origin-port-trigger'));
    fireEvent.click(screen.getByText('Seferihisar / Sigacik (Teos)'));

    fireEvent.click(screen.getByTestId('dest-port-trigger'));
    fireEvent.click(screen.getByText('Samos (Vathy)'));

    expect(launchBtn.disabled).toBe(false);
    // Seçilen rota yalnız plandır: açık sefer yokken denizde gemi sayılmaz
    expect(screen.getByTestId('bugun-daily-cover-sentence').textContent).toContain('0 ships at sea');
    fireEvent.click(launchBtn);

    // PASSAGE simülatörüne geçiş: 56px sol çubuk, kapalı çekmece, sıfır varsayılan gemi
    // The scene opens once the way over water is known; no straight line is drawn meanwhile.
    expect(await screen.findByTestId('passage-simulator-shell', undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByTestId('left-56px-rail')).toBeInTheDocument();
    expect(screen.queryByTestId('passage-single-drawer')).toBeNull();
    expect(screen.getByText('Choose a ship')).toBeInTheDocument();

    // 1920x1080 (ThinkPad X1 Yoga) çözünürlüğünde açık sahne oranı >= %85 (gerçekte ~%95.9)
    const openRatio = computeOpenSceneViewportRatio(1920, 1080, false);
    expect(openRatio).toBeGreaterThanOrEqual(0.85);

    // PASSAGE ekranında da sıfır geliştirici jargonu
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });
});
