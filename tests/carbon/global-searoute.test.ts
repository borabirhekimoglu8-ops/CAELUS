import { describe, it, expect } from 'vitest';
import {
  computeGlobalSeaRouteByUnlocode,
  getMarnetNetworkStats,
} from '../../src/map/SeaRouteAdapter';
import { RouteDragEditor } from '../../src/map/RouteDragEditor';
import { segmentCrossesAnyLand } from '../../src/routing/maritimeSeaRouter';
import { SeaRouteResultSchema } from '../../src/contracts/route';

describe('CARBON GATE 2 — Küresel Eurostat Marnet (42.800+ Düğüm) SeaRoute & Sürükle-Bırak Rota Bükme', () => {
  it('1. 20 km Eurostat Marnet ağı >= 42.800 düğüm içerir', () => {
    const stats = getMarnetNetworkStats();
    expect(stats.nodeCount).toBeGreaterThanOrEqual(42800);
    expect(stats.resolutionKm).toBe(20);
  });

  it('2. Zorunlu koridorlar (NLRTM->SGSIN, GRPIR->FRMRS, TRIZM->GRJKH) karadan geçmeyen geçerli deniz rotası üretir', { timeout: 20000 }, () => {
    const mandatoryCorridors: Array<{
      from: string;
      to: string;
      minNm: number;
      maxNm: number;
    }> = [
      { from: 'NLRTM', to: 'SGSIN', minNm: 7800, maxNm: 9600 },
      { from: 'GRPIR', to: 'FRMRS', minNm: 900, maxNm: 1650 },
      { from: 'TRIZM', to: 'GRJKH', minNm: 45, maxNm: 160 },
    ];

    for (const c of mandatoryCorridors) {
      const route = computeGlobalSeaRouteByUnlocode({
        originUnlocode: c.from,
        destinationUnlocode: c.to,
        serviceSpeedKnots: 20,
        vesselLoaMeters: 185,
        vesselDraftMeters: 8.4,
      });

      const parsed = SeaRouteResultSchema.parse(route);
      expect(parsed.totalDistanceNm).toBeGreaterThanOrEqual(c.minNm);
      expect(parsed.totalDistanceNm).toBeLessThanOrEqual(c.maxNm);
      expect(parsed.crossesLand).toBe(false);

      // Mendirek çıkışları arası tüm açık deniz segmentlerinin kara gövdelerini kesmediğini doğrula
      const seaCoords = route.pathCoords.slice(1, -1);
      for (let i = 0; i < seaCoords.length - 1; i++) {
        expect(segmentCrossesAnyLand(seaCoords[i], seaCoords[i + 1])).toBe(false);
      }
    }
  });

  it('3. RouteDragEditor ara nokta ekleme, taşıma ve sıfırlama işlemlerini tip güvenli yürütür', () => {
    const baseRoute = computeGlobalSeaRouteByUnlocode({
      originUnlocode: 'GRPIR',
      destinationUnlocode: 'FRMRS',
      serviceSpeedKnots: 21,
    });

    const editor = new RouteDragEditor('GRPIR', 'FRMRS');
    editor.insertViaPointOrdered([14.25, 36.15], baseRoute.pathCoords); // Malta güneyi bükme noktası
    expect(editor.getViaPoints()).toHaveLength(1);

    editor.moveViaPoint(0, [11.85, 37.35], baseRoute.totalDistanceNm);
    expect(editor.getViaPoints()[0]).toEqual([11.85, 37.35]);

    const bentRoute = computeGlobalSeaRouteByUnlocode({
      originUnlocode: 'GRPIR',
      destinationUnlocode: 'FRMRS',
      serviceSpeedKnots: 21,
      viaPoints: editor.getViaPoints(),
    });
    expect(bentRoute.viaPoints).toHaveLength(1);
    expect(bentRoute.totalDistanceNm).toBeGreaterThan(900);

    expect(editor.reset()).toEqual([]);
  });
});
