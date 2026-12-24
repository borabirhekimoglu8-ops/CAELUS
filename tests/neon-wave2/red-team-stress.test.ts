import { describe, expect, it } from 'vitest';
import { runRedTeamDevilsAdvocate } from '../../src/assistant/RedTeamDevilsAdvocate';
import {
  buildSampleDailyVarianceInput,
  generateEndOfDayVarianceBriefing,
} from '../../src/automation/EndOfDayVarianceBot';
import {
  getWarRoomIngestedCompetitors,
  getWarRoomIngestedSailings,
  parseCompetitorTariffSource,
  resetWarRoomIngestedVault,
  SAMPLE_COMPETITOR_BROCHURES,
} from '../../src/automation/CompetitorScreenshotParser';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { evaluateDeterministicQuadCore } from '../../src/core/deterministicQuadEngine';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
} from '../../src/commercial/salesAndClassMaintenance';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

async function buildCorridorFixture() {
  const origin = getPortByUnlocode('TRSEF')!;
  const dest = getPortByUnlocode('GRSMI')!;
  const vessel = TEST_HSC_VESSEL;
  const route = computeMaritimeSeaRoute(origin, dest, vessel.serviceSpeedKnots, {
    vesselLoaMeters: vessel.loaMeters,
    vesselDraftMeters: vessel.draftMeters,
  });
  const evalBundle = await evaluateDeterministicQuadCore({
    route,
    vessel,
    waveHeightMeters: 0.9,
    windSpeedKnots: 15,
    fuelPriceEurPerTon: 815,
    avgTicketFareEur: 38,
    expectedLoadFactorPct: 68,
    shockScenario: 'nominal',
  });
  const commercial = evaluateSixChannelCommercialModel({
    baseOneWayFareEur: 38,
    dailyRoundTrips: evalBundle.optimization.recommendedDailyRoundTrips,
    vesselPaxCapacity: Math.max(180, vessel.paxCapacity),
    expectedLoadFactorPct: 68,
    operatingDaysPerYear: 215,
  });
  const maintenance = evaluateClassAndMaintenanceCosts({
    vessel,
    societyId: vessel.classificationSociety,
    scenario: 'baseline',
  });
  return { route, vessel, evalBundle, commercial, maintenance };
}

describe('CAELUS Dalga 2 — Kırmızı Takım (Devil’s Advocate), Gün Sonu Sapma ve Rakip Tarife', () => {
  it('Kırmızı Takım deterministik olarak en sert 5 veri-destekli karşı-argümanı çıkarır', async () => {
    const fx = await buildCorridorFixture();
    const res1 = runRedTeamDevilsAdvocate({
      ...fx,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      fuelPriceEurPerTon: 815,
      seed: 20260715,
      monteCarloScenarios: 1200,
    });
    const res2 = runRedTeamDevilsAdvocate({
      ...fx,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      fuelPriceEurPerTon: 815,
      seed: 20260715,
      monteCarloScenarios: 1200,
    });

    // Tam 5 benzersiz, sıralı karşı-argüman
    expect(res1.counterArguments).toHaveLength(5);
    expect(res1.counterArguments.map((a) => a.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(res1.counterArguments.map((a) => a.domain)).size).toBe(5);

    // Opus Monte Carlo + Bileşik Şok + Nash gerçek çıktıları
    expect(res1.monteCarloBaseline.scenarios).toBe(1200);
    expect(res1.monteCarloStressed.cashAtRiskEur).toBeGreaterThan(0);
    expect(res1.compoundShock.perShock.length).toBe(4);
    expect(res1.compoundShock.compoundImpactEur).toBeLessThan(0);
    expect(res1.priceWar.bestResponsePriceEur).toBeGreaterThan(0);

    // %100 deterministik tekrar üretilebilirlik
    expect(res1.overallResilienceScore).toBe(res2.overallResilienceScore);
    expect(res1.monteCarloStressed.p10ProfitEur).toBe(res2.monteCarloStressed.p10ProfitEur);
    expect(res1.compoundShock.compoundImpactEur).toBe(res2.compoundShock.compoundImpactEur);

    // Sıfır yasaklı teknik jargon
    const allText = [
      res1.executiveSummaryTr,
      res1.overallVerdictTr,
      ...res1.counterArguments.flatMap((a) => [
        a.titleTr,
        a.argumentTr,
        a.failureTriggerTr,
        a.mitigationTr,
        a.evidenceEngineLabelTr,
      ]),
    ].join('\n');
    expect(findForbiddenJargon(allText)).toEqual([]);
  });

  it('Düşük nakit rezervi ve yüksek yakıt fiyatında Kırmızı Takım nakit iflasını yakalar', async () => {
    const fx = await buildCorridorFixture();
    const fragile = runRedTeamDevilsAdvocate({
      ...fx,
      avgTicketFareEur: 16,
      expectedLoadFactorPct: 28,
      fuelPriceEurPerTon: 1350,
      cashReserveEur: 40_000,
      creditLineEur: 25_000,
      monteCarloScenarios: 800,
    });
    expect(fragile.compoundShock.compound.survivesHorizon).toBe(false);
    expect(fragile.compoundShock.compound.survivalDays).not.toBeNull();
    expect(fragile.overallResilienceScore).toBeLessThan(65);
    expect(fragile.counterArguments.some((a) => a.severity === 'Critical')).toBe(true);
  });

  it('Gün Sonu Kapanış & Sapma Botu en büyük 3 sapma nedenini ve 4 dilde 60 sn brifing üretir', () => {
    const input = buildSampleDailyVarianceInput({
      corridorCode: 'TRSEF-GRSMI',
      vesselName: 'İDO EGE',
    });
    const report = generateEndOfDayVarianceBriefing(input);

    expect(report.topThreeCauses).toHaveLength(3);
    expect(report.topThreeCauses.map((c) => c.rank)).toEqual([1, 2, 3]);
    expect(report.totalVarianceEur).toBeLessThan(0);
    expect(report.tomorrowSingleActionTr.length).toBeGreaterThan(25);
    expect(report.tomorrowSingleActionExpectedGainEur).toBeGreaterThan(0);
    expect(report.estimatedSpeechSeconds).toBeGreaterThanOrEqual(45);
    expect(report.estimatedSpeechSeconds).toBeLessThanOrEqual(70);

    for (const loc of ['tr', 'en', 'el', 'fr'] as const) {
      expect(report.spokenBriefingByLocale[loc].length).toBeGreaterThan(120);
      expect(findForbiddenJargon(report.spokenBriefingByLocale[loc])).toEqual([]);
    }
  });

  it('Rakip Ekran Görüntüsü / PDF Tarife Ayrıştırıcı sefer saatlerini Savaş Odasına ve SQL kasasına yazar', () => {
    resetWarRoomIngestedVault();
    const sample = SAMPLE_COMPETITOR_BROCHURES[0];
    const parsed = parseCompetitorTariffSource({
      rawText: sample.rawText,
      filename: sample.filename,
      persistToWarRoom: true,
    });

    expect(parsed.operatorName).toBe('Turyol');
    expect(parsed.corridorCode).toBe('TRSEF-GRSMI');
    expect(parsed.sailings.length).toBe(2);
    expect(parsed.lowestOneWayEur).toBe(29);
    expect(parsed.duckDbInsertStatements[0]).toContain('CREATE TABLE IF NOT EXISTS competitor_tariffs');
    expect(parsed.duckDbInsertStatements.length).toBe(3);
    expect(getWarRoomIngestedSailings().length).toBe(2);
    expect(getWarRoomIngestedCompetitors().length).toBe(1);
    expect(findForbiddenJargon(parsed.summaryTr)).toEqual([]);
  });

  it('belgede olmayan sefer, fiyat ve süreyi uydurmaz', () => {
    resetWarRoomIngestedVault();
    // Yazısı okunamayan bir görüntü: sefer yok, kayıt yok, fiyat uyarısı doğuracak giriş yok.
    const image = parseCompetitorTariffSource({ rawText: 'PNG IHDR', filename: 'turyol_tarife.png', persistToWarRoom: true });
    expect(image.sailings).toEqual([]);
    expect(image.lowestOneWayEur).toBeNull();
    expect(image.warRoomEntry).toBeNull();
    expect(getWarRoomIngestedSailings()).toEqual([]);
    expect(getWarRoomIngestedCompetitors()).toEqual([]);

    const noPrice = parseCompetitorTariffSource({ rawText: 'Kuşadası Samos 08:30 kalkış', filename: 'saatler.txt', persistToWarRoom: true });
    expect(noPrice.sailings).toHaveLength(1);
    expect(noPrice.sailings[0]).toMatchObject({ departureTime: '08:30', arrivalTime: null, durationMinutes: null, oneWayAdultEur: null, sameDayReturnEur: null, openReturnEur: null, vesselTypeTr: null });
    expect(noPrice.duckDbInsertStatements[1]).toContain('NULL, NULL, NULL, NULL');
    expect(getWarRoomIngestedCompetitors()).toEqual([]);

    const oneWayOnly = parseCompetitorTariffSource({ rawText: '08:30 Tek yön 10 EUR', filename: 'a.txt', persistToWarRoom: false });
    expect(oneWayOnly.sailings[0]).toMatchObject({ oneWayAdultEur: 10, sameDayReturnEur: null, openReturnEur: null });
  });
});
