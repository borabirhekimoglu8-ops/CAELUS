import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, WebIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import {
  computeMaritimeSeaRoute,
  segmentCrossesAnyLand,
} from '../src/routing/maritimeSeaRouter';
import { computePortTurningBasinAndDrift } from '../src/routing/sweptPathTurningBasin';
import { buildWindWaveParticleLayer } from '../src/map/windWaveParticleLayer';
import {
  applyBridgePaletteToDocument,
  ECDIS_BRIDGE_PALETTES,
} from '../src/theme/ecdisPalettes';
import {
  MAX_GLB_BUDGET_BYTES,
  processAndStoreShipGlbPipeline,
} from '../src/three/photoToGlbBridge';
import { createConfiguredWebIO } from '../src/three/glbVault';
import { computeOpenSceneViewportRatio } from '../src/components/PassageSimulatorShell';
import { webglBudgetGuard } from '../src/webgl/webglBudgetGuard';

vi.mock('../src/map/MaritimeMapScene', () => ({
  MaritimeMapScene: ({ route, globeMode, bridgeLighting, showWindParticles }: any) => {
    React.useEffect(() => webglBudgetGuard.acquire('maplibre-deck', () => {}), []);
    return (
      <div
        data-testid="mock-maritime-map"
        data-projection={globeMode ? 'globe' : 'mercator'}
        data-lighting={bridgeLighting}
        data-wind={String(showWindParticles)}
      >
        {route.origin.unlocode} → {route.destination.unlocode} ({route.totalDistanceNm} NM)
      </div>
    );
  },
}));

import App from '../src/App';

async function buildCurvedShipTestGlb(): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const pos = new Float32Array([
    -2.0, 5.0, -0.4,
     2.0, 5.0, -0.4,
     2.0, 5.0,  0.4,
    -2.0, 5.0,  0.4,
    -1.6, 8.0, -0.35,
     1.8, 8.0, -0.35,
     1.8, 8.0,  0.35,
    -1.6, 8.0,  0.35,
  ]);
  const idx = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
  ]);
  const posAcc = doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf);
  const idxAcc = doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', posAcc).setIndices(idxAcc);
  const mesh = doc.createMesh('Hull').addPrimitive(prim);
  doc.createScene('Scene').addChild(doc.createNode('Ship').setMesh(mesh));
  return new WebIO().writeBinary(doc);
}

describe('CARBON MİMARİ OMURGA — Küresel SeaRoute, Marka Kabuğu, 4 Görsel Atılım & <3MB GLB Kapısı', () => {
  it('1. Resmi CAELUS logosu (SVG + PNG + favicon) ve src/contracts tip omurgası eksiksiz bağlıdır', () => {
    const svgPath = path.resolve(process.cwd(), 'public', 'brand', 'caelus-logo.svg');
    const pngPath = path.resolve(process.cwd(), 'public', 'brand', 'caelus-logo.png');
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const contractsFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'contracts', 'index.ts'),
      'utf8'
    );

    expect(fs.existsSync(svgPath)).toBe(true);
    expect(fs.existsSync(pngPath)).toBe(true);
    expect(indexHtml).toContain('/brand/caelus-logo.svg');

    for (const contractName of [
      'VesselSpec',
      'GlobalPort',
      'SeaRouteResult',
      'DeterministicProof',
      'RegulatoryOverlay',
      'GlbVaultEntry',
    ]) {
      expect(contractsFile).toContain(`interface ${contractName}`);
    }
  });

  it('2. İki farklı kıta limanı arasında (5 kıtalararası koridor + Ümit Burnu rota bükme) karadan geçmeyen Eurostat Marnet SeaRoute üretir', () => {
    const intercontinentalPairs: Array<[string, string, number]> = [
      ['NLRTM', 'SGSIN', 7500], // Avrupa -> Asya (Süveyş & Malakka)
      ['CNSHA', 'USLAX', 5000], // Asya -> Kuzey Amerika (Trans-Pasifik)
      ['USNYC', 'BRSSZ', 4200], // Kuzey Amerika -> Güney Amerika
      ['TRIST', 'USNYC', 4500], // Avrasya -> Kuzey Amerika (Türk Boğazları & Cebelitarık)
      ['ZACPT', 'AUSYD', 5200], // Afrika -> Okyanusya
    ];

    for (const [origCode, destCode, minExpectedNm] of intercontinentalPairs) {
      const origin = getPortByUnlocode(origCode)!;
      const dest = getPortByUnlocode(destCode)!;
      expect(origin).toBeDefined();
      expect(dest).toBeDefined();

      const route = computeMaritimeSeaRoute(origin, dest, 21.0, {
        vesselLoaMeters: 243.4,
        vesselDraftMeters: 11.8,
      });

      expect(route.routingEngine).toBe('eurostat-marnet');
      expect(route.totalDistanceNm).toBeGreaterThan(minExpectedNm);
      expect(route.pathCoords.length).toBeGreaterThan(25);

      // Mendirek çıkışları arası tüm açık deniz segmentlerinin kıta iç karalarından geçmediğini doğrula
      const openOceanCoords = route.pathCoords.slice(2, -2);
      for (let i = 0; i < openOceanCoords.length - 1; i++) {
        expect(segmentCrossesAnyLand(openOceanCoords[i], openOceanCoords[i + 1])).toBe(false);
      }
    }

    // Sürükle-bırak rota bükme: Rotterdam -> Ümit Burnu açıkları -> Singapur
    const rtm = getPortByUnlocode('NLRTM')!;
    const sin = getPortByUnlocode('SGSIN')!;
    const directSuez = computeMaritimeSeaRoute(rtm, sin, 20.0);
    const bentCape = computeMaritimeSeaRoute(rtm, sin, 20.0, {
      viaPoints: [[17.8, -34.6]],
    });
    expect(bentCape.totalDistanceNm).toBeGreaterThan(directSuez.totalDistanceNm + 2500);

    // Yerleşik küresel UN/LOCODE veri tabanından ek dünya limanları çözümleme (Marsilya, Mumbai, Vancouver)
    expect(getPortByUnlocode('FRMRS')).toBeDefined();
    expect(getPortByUnlocode('INBOM')).toBeDefined();
    expect(getPortByUnlocode('CAVAN')).toBeDefined();
  });

  it('3. Dört görsel atılım: 3B UKC batimetri kesiti, 2.5× LOA dönüş havzası, ECDIS gece görüşü ve GPU rüzgâr parçacık katmanı çalışır', () => {
    const rtm = getPortByUnlocode('NLRTM')!;
    expect(getPortByUnlocode('SGSIN')).toBeDefined();

    // 2.5× LOA manevra dönüş dairesi ve rüzgâr sürüklenme vektörü
    const basin = computePortTurningBasinAndDrift({
      port: rtm,
      vesselLoaMeters: 243.4,
      windSpeedKnots: 18,
      windFromDirectionDeg: 300,
    });
    expect(basin.diameterMeters).toBeCloseTo(243.4 * 2.5, 1);
    expect(basin.radiusMeters).toBeCloseTo(243.4 * 1.25, 1);
    expect(basin.polygonRing.length).toBe(49);

    // Derin su çekimli gemi sığ limana girdiğinde anında sığ su (critical) uyarısı
    const shallowPort = getPortByUnlocode('TRSEF')!; // 6.8m derinlik
    const deepDraftRoute = computeMaritimeSeaRoute(rtm, shallowPort, 20.0, {
      vesselDraftMeters: 6.2,
    });
    expect(
      deepDraftRoute.bathymetryProfile.some((s) => s.shoalingRisk === 'critical')
    ).toBe(true);

    // ECDIS Köprüüstü Gece Görüşü paleti
    applyBridgePaletteToDocument('night');
    expect(document.documentElement.style.getPropertyValue('--caelus-bg')).toBe(
      ECDIS_BRIDGE_PALETTES.night.seaBg
    );
    applyBridgePaletteToDocument('dusk');

    // GPU Rüzgâr & Dalga parçacık katmanı
    const windLayer = buildWindWaveParticleLayer({
      bbox: [-10, 30, 40, 55],
      windSpeedKnots: 16,
      windFromDirectionDeg: 315,
      phaseSec: 2.4,
      nightMode: true,
    });
    expect(windLayer.id).toBe('gpu-wind-wave-particles');
  });

  it('4. Space tuşu ile tek tıkla Zen Modu ve >= %85 açık sahne + WebGLRenderer === 1 bütçesi korunur', async () => {
    render(<App />);
    expect(await screen.findByTestId('header-caelus-logo', undefined, { timeout: 6000 })).toBeInTheDocument();

    // Rotterdam -> Singapur seç ve sahneyi başlat
    fireEvent.click(screen.getByTestId('origin-port-trigger'));
    fireEvent.click(within(screen.getByTestId('origin-port-dropdown')).getByText(/Rotterdam/));
    fireEvent.click(screen.getByTestId('dest-port-trigger'));
    fireEvent.click(within(screen.getByTestId('dest-port-dropdown')).getByText(/Singapore/));
    fireEvent.click(screen.getByTestId('launch-passage-btn'));

    // Sol 56px çubuğun tepesinde resmi CAELUS logosu bağlı olmalı
    // The scene opens once the way over water is known; no straight line is drawn meanwhile.
    expect(await screen.findByTestId('caelus-rail-brand', undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByTestId('voyage-4d-ukc-strip')).toBeInTheDocument();
    expect(computeOpenSceneViewportRatio(1920, 1080, false, false)).toBeGreaterThanOrEqual(0.85);

    // Space tuşu -> Zen Modu (%100 açık sahne)
    // The scene listens for keys from a passive effect, which can run a moment after its first
    // paint. A press that is heard hides the rail at once, so this never presses twice.
    await waitFor(() => {
      fireEvent.keyDown(window, { code: 'Space' });
      expect(screen.queryByTestId('left-56px-rail')).toBeNull();
    });
    expect(computeOpenSceneViewportRatio(1920, 1080, false, true)).toBe(1.0);

    // Tekrar Space tuşu -> Normal görünüm
    fireEvent.keyDown(window, { code: 'Space' });
    expect(screen.getByTestId('left-56px-rail')).toBeInTheDocument();

    // 3B Dünya Küresi (MapLibre GL JS v5 Native Globe) moduna geçildiğinde tekil WebGL bütçesi (<= 1) korunur
    fireEvent.click(screen.getByText('3D World Globe'));
    await screen.findByTestId('mock-maritime-map', {}, { timeout: 5000 });
    expect(screen.getByTestId('mock-maritime-map')).toHaveAttribute('data-projection', 'globe');
    // The map claims the WebGL budget in a passive effect. The lazy scene can commit (so the
    // test id is already in the DOM) a moment before that effect runs on a busy runner, so wait
    // for the claim itself instead of reading it in the same tick.
    await waitFor(() => expect(webglBudgetGuard.getSnapshot().activeOwner).toBe('maplibre-deck'), { timeout: 5000 });
    expect(webglBudgetGuard.getSnapshot().maxBudget).toBe(1);
    expect(webglBudgetGuard.getSnapshot().activeCount).toBeLessThanOrEqual(1);
  });

  it('5. scripts/vessel-to-glb/ boru hattı y=0, gerçek LOA ve < 3 MB bütçesini doğrular', async () => {
    const raw = await buildCurvedShipTestGlb();
    const out = await processAndStoreShipGlbPipeline({
      imo: '9008603',
      rawGlbBytes: raw,
      loaMeters: 243.4,
      draftMeters: 11.8,
      sourceEngine: 'trellis2',
    });

    expect(out.vaultEntry.withinThreeMbBudget).toBe(true);
    expect(out.finalGlbBytes.byteLength).toBeLessThan(MAX_GLB_BUDGET_BYTES);
    expect(out.waterlinePivotY).toBe(0);

    const io = await createConfiguredWebIO();
    const doc = await io.readBinary(out.finalGlbBytes);
    const bounds = getBounds(doc.getRoot().listScenes()[0]);
    expect(bounds.max[0] - bounds.min[0]).toBeCloseTo(243.4, 0);
    expect(bounds.min[1]).toBeCloseTo(-11.8, 0);

    const cliScript = path.resolve(process.cwd(), 'scripts', 'vessel-to-glb', 'index.mjs');
    expect(fs.existsSync(cliScript)).toBe(true);
    const cliLog = execFileSync(
      process.execPath,
      [cliScript, '--imo=9008603', '--loa=243.4', '--draft=11.8'],
      { encoding: 'utf8' }
    );
    expect(cliLog).toContain('IMO_9008603');
  });
});
