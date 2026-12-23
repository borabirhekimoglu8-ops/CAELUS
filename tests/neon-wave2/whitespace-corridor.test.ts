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
  it('Açık hattın limanından geminin menzilindeki limanları gerçek mesafeyle listeler', () => {
    const report = scanWhiteSpaceCorridors({
      vessel: TEST_HSC_VESSEL,
      originUnlocode: 'NLRTM',
      minRangeNm: 10,
      maxRangeNm: 260,
      maxResults: 6,
    });

    expect(report.opportunities.length).toBeGreaterThanOrEqual(4);
    expect(report.opportunities.some((o) => o.origin.unlocode === 'NLRTM')).toBe(true);
    expect(report.scannedPairsCount).toBeGreaterThanOrEqual(report.feasiblePairsCount);
    expect(report.feasiblePairsCount).toBeGreaterThanOrEqual(report.opportunities.length);
    expect(new Set(report.opportunities.map((o) => o.corridorCode)).size).toBe(report.opportunities.length);

    for (const op of report.opportunities) {
      expect(op.distanceNm).toBeGreaterThanOrEqual(10);
      expect(op.distanceNm).toBeLessThanOrEqual(260);
      expect(op.seaRoute.pathCoords.length).toBeGreaterThanOrEqual(2);
      expect(op.oneWayMinutes).toBeCloseTo((op.distanceNm / TEST_HSC_VESSEL.serviceSpeedKnots) * 60, -1);
      expect(findForbiddenJargon(`${op.rationaleTr} ${op.competitorStatusTr}`)).toEqual([]);
    }

    const geo = buildWhiteSpaceCorridorsGeoJson(report.opportunities);
    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features.length).toBe(report.opportunities.length);
    expect(geo.features[0].geometry.type).toBe('LineString');
  });

  it('Büyük açık deniz Ro-Pax gemisi için dünyanın birçok bölgesini tarar', () => {
    const report = scanWhiteSpaceCorridors({
      vessel: TEST_ROPAX_VESSEL,
      minRangeNm: 40,
      maxRangeNm: 900,
      regionFilter: 'all',
      maxResults: 8,
    });

    expect(report.opportunities.length).toBeGreaterThanOrEqual(4);
    expect(new Set(report.opportunities.map((o) => o.regionTag)).size).toBe(4);
  });

  it('Her bölge süzgeci sonuç verir ve sonuçlar o bölgededir', () => {
    for (const regionFilter of ['mediterranean_aegean', 'europe_north_sea', 'asia_pacific', 'americas_africa'] as const) {
      const report = scanWhiteSpaceCorridors({ vessel: TEST_HSC_VESSEL, minRangeNm: 10, maxRangeNm: 260, regionFilter });
      expect(report.opportunities.length, regionFilter).toBeGreaterThanOrEqual(2);
      expect(report.opportunities.every((o) => o.regionTag === regionFilter)).toBe(true);
    }
  });

  it('Su çekimi ya da boyu bilinmeyen gemiye limana uyuyor demez, sıfır metre yazmaz', () => {
    const report = scanWhiteSpaceCorridors({
      vessel: { ...TEST_HSC_VESSEL, draftMeters: 0, loaMeters: 0 },
      minRangeNm: 10,
      maxRangeNm: 260,
      maxResults: 12,
    });
    expect(report.vesselDraftMeters).toBeNull();
    expect(report.vesselLoaMeters).toBeNull();
    expect(report.opportunities.length).toBeGreaterThan(0);
    expect(report.opportunities.every((o) => o.portFit === 'unknown')).toBe(true);
  });

  it('Servis hızı bilinmeyen gemi için menzilde liman yok demez, hızın eksik olduğunu bildirir', () => {
    const report = scanWhiteSpaceCorridors({ vessel: { ...TEST_HSC_VESSEL, serviceSpeedKnots: 0 } });
    expect(report.speedKnown).toBe(false);
    expect(report.opportunities).toEqual([]);
    expect(scanWhiteSpaceCorridors({ vessel: TEST_HSC_VESSEL }).speedKnown).toBe(true);
  });

  it('Kaynağı olmayan talep, rakip, puan ve kazanç rakamı üretmez', () => {
    const report = scanWhiteSpaceCorridors({ vessel: TEST_HSC_VESSEL, minRangeNm: 10, maxRangeNm: 260, maxResults: 12 });
    for (const op of report.opportunities) {
      expect(op).not.toHaveProperty('aisDemandScore');
      expect(op).not.toHaveProperty('operableDaysPct');
      expect(op).not.toHaveProperty('estimatedAnnualEbitdaEur');
      expect(op.tripContributionEur).toBeNull();
      // Rakip kaydı yoksa "rakip yok" denmez; durum bilinmiyordur.
      if (op.recordedCompetitors === 0) expect(op.competitorStatusTr).toMatch(/bilinmiyor|unknown/i);
      expect(op.rationaleTr).not.toMatch(/bulunmuyor|rakip yok|potansiyel/i);
    }
  });

  it('Ölçüsü bilinmeyen liman için derinlik ve boy uygunluğu iddia etmez', () => {
    const report = scanWhiteSpaceCorridors({
      vessel: TEST_HSC_VESSEL,
      originUnlocode: 'NLRTM',
      minRangeNm: 10,
      maxRangeNm: 260,
      maxResults: 12,
    });
    const unknown = report.opportunities.filter((o) => o.portFit === 'unknown');
    expect(unknown.length).toBeGreaterThan(0);
    for (const op of unknown) expect(op.rationaleTr).toMatch(/bilinmiyor|unknown/i);
  });

  it('Sefer katkısını yalnızca verilen fiyat, doluluk ve yakıt rakamlarından hesaplar', () => {
    const v = TEST_HSC_VESSEL;
    const [op] = scanWhiteSpaceCorridors({
      vessel: v,
      minRangeNm: 10,
      maxRangeNm: 260,
      fareEur: 50,
      loadFactorPct: 60,
      fuelPriceEurPerTon: 700,
    }).opportunities;
    const fuelT = ((op.distanceNm / v.serviceSpeedKnots) * v.fuelBurnKgPerHourAtService) / 1000;
    expect(op.tripContributionEur).not.toBeNull();
    expect(Math.abs(op.tripContributionEur! - (v.paxCapacity * 0.6 * 50 - fuelT * 700))).toBeLessThan(20);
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
