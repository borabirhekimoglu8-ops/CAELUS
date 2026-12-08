import { describe, expect, it } from 'vitest';
import {
  buildWhiteSpaceCorridorsGeoJson,
  scanWhiteSpaceCorridors,
} from '../../src/automation/WhiteSpaceCorridorFinder';
import { scanProactiveWatchlistAlerts } from '../../src/automation/WatchlistAlertEngine';
import {
  CINEMATIC_DEMO_CHAPTERS,
  getDemoChapterAtSecond,
  TOTAL_GUIDED_DEMO_DURATION_SEC,
} from '../../src/automation/GuidedCinematicDemo';
import { TEST_HSC_VESSEL, TEST_ROPAX_VESSEL } from '../fixtures/vesselTestFixtures';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('CAELUS Dalga 2 — Küresel Boş Hat Keşifçisi, Proaktif Watchlist ve 3-Dk Jüri Demosu', () => {
  it('Seçilen hızlı katamaran için yüksek potansiyelli, düşük rekabetli boş deniz koridorları keşfeder', () => {
    const hsc = TEST_HSC_VESSEL;
    const report = scanWhiteSpaceCorridors({
      vessel: hsc,
      minRangeNm: 10,
      maxRangeNm: 260,
      regionFilter: 'all',
      maxResults: 6,
    });

    expect(report.opportunities.length).toBeGreaterThanOrEqual(4);
    expect(report.scannedPairsCount).toBeGreaterThanOrEqual(report.feasiblePairsCount);

    // Puan sırası azalan olmalı
    for (let i = 1; i < report.opportunities.length; i++) {
      expect(report.opportunities[i - 1].whiteSpaceScore).toBeGreaterThanOrEqual(
        report.opportunities[i].whiteSpaceScore
      );
    }

    // En üstteki öneriler bakir (0 rakip) veya düşük rekabetli olmalı
    expect(report.opportunities[0].competitorCount).toBeLessThanOrEqual(1);
    expect(report.opportunities[0].whiteSpaceScore).toBeGreaterThanOrEqual(70);

    // Her öneride gerçek deniz rotası ve yeterli UKC olmalı
    for (const op of report.opportunities) {
      expect(op.distanceNm).toBeGreaterThanOrEqual(10);
      expect(op.distanceNm).toBeLessThanOrEqual(260);
      expect(op.seaRoute.pathCoords.length).toBeGreaterThanOrEqual(2);
      expect(op.seaRoute.minChannelDepthMeters).toBeGreaterThanOrEqual(report.vesselDraftMeters + 1.0);
      expect(op.operableDaysPct).toBeGreaterThanOrEqual(60);
      expect(findForbiddenJargon(op.rationaleTr)).toEqual([]);
    }

    // Harita GeoJSON katmanı geçerli üretilmeli
    const geo = buildWhiteSpaceCorridorsGeoJson(report.opportunities);
    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features.length).toBe(report.opportunities.length);
    expect(geo.features[0].geometry.type).toBe('LineString');
  });

  it('Büyük açık deniz Ro-Pax gemisi için küresel uzun menzilli havzaları da tarar', () => {
    const ropax = TEST_ROPAX_VESSEL;
    const report = scanWhiteSpaceCorridors({
      vessel: ropax,
      minRangeNm: 40,
      maxRangeNm: 900,
      regionFilter: 'all',
      maxResults: 8,
    });

    expect(report.opportunities.length).toBeGreaterThanOrEqual(4);
    const regions = new Set(report.opportunities.map((o) => o.regionTag));
    expect(regions.size).toBeGreaterThanOrEqual(2);
  });

  it('Watchlist Alert Engine yalnızca gerçek fiyat düşüşü, gerçek AIS hedefi, yaptırım ve fırtına eşiğinde alarm üretir (Zero-Fake)', () => {
    const calmEmpty = scanProactiveWatchlistAlerts({
      activeCorridorCode: 'TRSEF-GRSMI',
      windSpeedKnots: 8,
      waveHeightMeters: 0.4,
    });
    expect(calmEmpty).toEqual([]);

    const alerts = scanProactiveWatchlistAlerts({
      activeCorridorCode: 'TRSEF-GRSMI',
      windSpeedKnots: 26,
      waveHeightMeters: 2.1,
      includeSanctionsFeed: true,
      observedCompetitorFare: {
        operatorName: 'Ege Hattı',
        previousFareEur: 45,
        currentFareEur: 38,
      },
      observedAisTarget: {
        vesselName: 'HSC SAMOS RUNNER',
        imo: '8607933',
        speedKnots: 28.2,
      },
    });

    const kinds = new Set(alerts.map((a) => a.kind));
    expect(kinds.has('competitor_price_drop')).toBe(true);
    expect(kinds.has('new_ais_vessel')).toBe(true);
    expect(kinds.has('sanctions_change')).toBe(true);
    expect(kinds.has('storm_squall')).toBe(true);

    for (const a of alerts) {
      expect(findForbiddenJargon(`${a.titleTr} ${a.summaryTr}`)).toEqual([]);
    }
  });

  it('3-Dk Sinematik Jüri Sunum Modu tam 180 sn sürer ve 4 dilde sıfır jargonlu anlatım sunar', () => {
    expect(TOTAL_GUIDED_DEMO_DURATION_SEC).toBe(180);
    expect(CINEMATIC_DEMO_CHAPTERS.length).toBe(9);
    expect(getDemoChapterAtSecond(0).id).toBe('home_intro');
    expect(getDemoChapterAtSecond(175).id).toBe('open_ship_studio_360');

    for (const ch of CINEMATIC_DEMO_CHAPTERS) {
      for (const loc of ['tr', 'en', 'el', 'fr'] as const) {
        expect(ch.titleByLocale[loc].trim().length).toBeGreaterThan(5);
        expect(ch.narrationByLocale[loc].trim().length).toBeGreaterThan(30);
        expect(findForbiddenJargon(ch.titleByLocale[loc])).toEqual([]);
        expect(findForbiddenJargon(ch.narrationByLocale[loc])).toEqual([]);
      }
    }
  });
});
