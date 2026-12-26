import { describe, it, expect } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import {
  buildSubseaInfrastructureLayers,
  evaluateSubseaInfrastructureProximity,
  GLOBAL_SUBSEA_INFRASTRUCTURE,
} from '../../src/map/SubseaInfraLayer';
import {
  buildSpoofingAnomalyLayers,
  detectKinematicSpoofingJumps,
} from '../../src/map/SpoofingAnomalyLayer';
import { buildAnchorageLayers, shipsAtAnchor } from '../../src/map/AnchorageHeatLayer';
import {
  buildGreenCorridorLayers,
  evaluateGreenBerthSavings,
} from '../../src/map/GreenCorridorLayer';
import {
  buildConvoyTacticalLayers,
  computeSynchronizedConvoyFormation,
  INTEL_IRIS_XE_MAX_DRAW_CALLS,
} from '../../src/map/ConvoyTacticalLayer';
import { evaluateBathymetryUkcCrossSection } from '../../src/map/BathymetryUKCLayer';
import { evaluateHarborTurningBasin } from '../../src/map/TurningBasinLayer';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  TacticalPhysicsOverlaysDrawer,
} from '../../src/components/TacticalPhysicsOverlaysDrawer';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';
import { webglBudgetGuard } from '../../src/webgl/webglBudgetGuard';

describe('CARBON DALGA 2 — Denizaltı Kablo/Boru Koruması, Spoofing, Demirleme, Yeşil Koridor & Konvoy (<120 DrawCall)', () => {
  it('1. Denizaltı fiber kablo / doğalgaz boru hattına <500m demirleme yakınlığında anında kritik uyarı verir', () => {
    const medNautilusPt = GLOBAL_SUBSEA_INFRASTRUCTURE.find(
      (a) => a.id === 'cable-mednautilus'
    )!.coordinates[2]; // [26.82, 37.94]

    // Kablo hattının tam 120 metre yakınına demirleme denemesi
    const nearAnchorPt: [number, number] = [medNautilusPt[0], medNautilusPt[1] + 0.001];
    const nearHits = evaluateSubseaInfrastructureProximity([nearAnchorPt]);
    expect(nearHits[0].minDistanceMeters).toBeLessThan(500);
    expect(nearHits[0].alertLevel).toBe('critical');

    // Açık deniz emniyetli nokta (> 50 km uzakta)
    const safeOceanPt: [number, number] = [-30.0, 25.0];
    const safeHits = evaluateSubseaInfrastructureProximity([safeOceanPt]);
    expect(safeHits[0].alertLevel).toBe('safe');

    const layers = buildSubseaInfrastructureLayers(nearHits);
    expect(layers.length).toBe(2);
  });

  it('2. GNSS Jamming & AIS Spoofing motoru imkânsız hız sıçramalarını (>65 kn) yakalar', () => {
    const jumps = detectKinematicSpoofingJumps([
      {
        mmsi: '271099001',
        vesselName: 'EASTMED RUNNER',
        timestampEpochSec: 1700000000,
        coord: [33.5, 34.5],
      },
      {
        mmsi: '271099001',
        vesselName: 'EASTMED RUNNER',
        timestampEpochSec: 1700000060, // 60 saniye sonra 24 NM uzakta (1440 knot sahte sıçrama!)
        coord: [33.5, 34.9],
      },
    ]);

    expect(jumps).toHaveLength(1);
    expect(jumps[0].anomalyKind).toBe('teleport_jump');
    expect(jumps[0].impliedSpeedKnots).toBeGreaterThan(500);

    const layers = buildSpoofingAnomalyLayers({ jumpEvents: jumps, nightMode: true });
    expect(layers).toHaveLength(2);
    expect(layers[0].props.data).toEqual([]);
    expect(layers[1].props.data).toHaveLength(1);
  });

  it('3. Demirleme ısı sütunları, Kıyı Elektriği (OPS) tasarrufu, Batimetri UKC, 2.5× LOA ve 4 gemili Konvoy <120 drawCall bütçesini korur', () => {
    const rtm = getPortByUnlocode('NLRTM')!;
    const sin = getPortByUnlocode('SGSIN')!;
    const route = computeMaritimeSeaRoute(rtm, sin, 20, {
      vesselLoaMeters: 243.4,
      vesselDraftMeters: 11.8,
    });

    // No live feed, no ships at anchor: the layer never fills in waiting counts of its own.
    const anchorages = shipsAtAnchor([]);
    expect(anchorages).toEqual([]);

    const opsSavings = evaluateGreenBerthSavings({
      destinationUnlocode: 'NLRTM',
      berthHours: 8,
    });
    expect(opsSavings.portHasOps).toBe(true);
    expect(opsSavings.avoidedCo2Tons).toBeGreaterThan(0.5);

    const ukc = evaluateBathymetryUkcCrossSection({
      route,
      vesselDraftMeters: 11.8,
      speedKnots: 20,
    });
    expect(ukc.samples.length).toBeGreaterThan(30);

    const basin = evaluateHarborTurningBasin({
      port: rtm,
      vesselLoaMeters: 243.4,
      windSpeedKnots: 24,
      windFromDirectionDeg: 300,
    });
    expect(basin.basin.diameterMeters).toBeCloseTo(243.4 * 2.5, 1);
    expect(basin.tugAssistanceRequired).toBe(true);

    const convoy = computeSynchronizedConvoyFormation({
      route,
      voyageProgress: 0.4,
      leadVessel: null,
    });
    expect(convoy.members).toHaveLength(4);
    expect(convoy.withinDrawCallBudget).toBe(true);
    expect(convoy.estimatedDrawCalls).toBeLessThan(INTEL_IRIS_XE_MAX_DRAW_CALLS);

    // Tüm Dalga 2 harita katmanlarının toplam deck.gl çizim çağrısı < 120 ve tekil WebGL bütçesi === 1
    const totalDeckLayers =
      buildAnchorageLayers(anchorages).length +
      buildGreenCorridorLayers().length +
      buildConvoyTacticalLayers(convoy).length +
      buildSpoofingAnomalyLayers({}).length;
    expect(totalDeckLayers).toBeLessThan(INTEL_IRIS_XE_MAX_DRAW_CALLS);
    expect(webglBudgetGuard.getSnapshot().maxBudget).toBe(1);

    // Taktik çekmece %100 sade yönetici Türkçesi (sıfır geliştirici jargonu) doğrular
    let toggledKey = '';
    const { container } = render(
      React.createElement(TacticalPhysicsOverlaysDrawer, {
        route,
        vessel: null,
        voyageProgress: 0.3,
        windSpeedKnots: 16,
        windDirectionDeg: 310,
        flags: DEFAULT_WAVE2_MAP_LAYERS,
        onToggleFlag: (k) => {
          toggledKey = k;
        },
      })
    );
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
    fireEvent.click(screen.getByTestId('toggle-layer-convoyTactical'));
    expect(toggledKey).toBe('convoyTactical');
  });
});
