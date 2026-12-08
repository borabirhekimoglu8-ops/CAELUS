import { describe, it, expect } from 'vitest';
import {
  computeCorporateTrustScore,
  fetchRegisteredAgentsForPorts,
  getCompetitorsForRoute,
} from '../src/commercial/portAgentsAndCompetitors';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
  FIVE_CLASS_SOCIETIES,
} from '../src/commercial/salesAndClassMaintenance';
import {
  addCorporateDecisionRecord,
  listCorporateMemorySnapshot,
} from '../src/corporate/gbrainPgliteStore';
import {
  buildStandaloneHtmlReport,
  computeExecutiveFeasibilityMetrics,
} from '../src/components/ExecutiveFeasibilityReportView';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { evaluateDeterministicQuadCore } from '../src/core/deterministicQuadEngine';
import { findForbiddenJargon } from '../src/utils/jargonGuard';

describe('FAZ 3 — OSINT Merkezi, GBrain Yerel Hafıza, Acenteler, 6 Kanal & Klas Bakım, Nihai Rapor', () => {
  const idoEge = TEST_HSC_VESSEL;
  const route = computeMaritimeSeaRoute(
    getPortByUnlocode('TRSEF')!,
    getPortByUnlocode('GRSMI')!,
    idoEge.serviceSpeedKnots
  );

  it('1. Liman acenteleri 0–100 Güven Puanı ve 2026 güncel Ege rakip kıyaslamasını doğru hesaplar', async () => {
    const highTrust = computeCorporateTrustScore({
      isOfficialChamberMember: true,
      corporateDomain: 'teosmarina.com.tr',
      hasCorporateSslDomain: true,
      hasPhysicalQuayOffice: true,
      hasVisaManifestAuth: true,
      yearsActive: 15,
    });
    expect(highTrust.totalScore).toBeGreaterThanOrEqual(90);
    expect(highTrust.totalScore).toBeLessThanOrEqual(100);

    const lowTrust = computeCorporateTrustScore({
      isOfficialChamberMember: false,
      corporateDomain: 'example@gmail.com',
      hasCorporateSslDomain: false,
      hasPhysicalQuayOffice: false,
      hasVisaManifestAuth: false,
      yearsActive: 1,
    });
    expect(lowTrust.totalScore).toBeLessThan(45);

    const { agents } = await fetchRegisteredAgentsForPorts('TRSEF', 'GRSMI', 37.7548, 26.9765);
    expect(agents.length).toBeGreaterThanOrEqual(2);
    expect(agents[0].trustBreakdown.totalScore).toBeGreaterThanOrEqual(85);

    const comps = getCompetitorsForRoute('TRSEF', 'GRSMI');
    expect(comps.some((c) => c.operatorName.includes('İDO'))).toBe(true);
    expect(comps.some((c) => c.operatorName.includes('Turyol'))).toBe(true);
  });

  it('2. 6 kanallı ticari satış modeli ve 5 klas kuruluşu (Türk Loydu, DNV, BV, LR, RINA) bakım senaryoları eksiksiz çalışır', () => {
    const comm = evaluateSixChannelCommercialModel({
      baseOneWayFareEur: 38,
      dailyRoundTrips: 2,
      vesselPaxCapacity: idoEge.paxCapacity,
      expectedLoadFactorPct: 68,
      operatingDaysPerYear: 215,
    });

    expect(comm.channels).toHaveLength(6);
    const totalShare = comm.channels.reduce((acc, c) => acc + c.sharePct, 0);
    expect(totalShare).toBe(100);
    expect(comm.annualTotalNetRevenueEur).toBeGreaterThan(2000000);

    // 5 Klas kuruluşu ve senaryo sıralaması kontrolü
    expect(Object.keys(FIVE_CLASS_SOCIETIES)).toEqual([
      'TURK_LOYDU',
      'DNV',
      'BUREAU_VERITAS',
      'LLOYDS_REGISTER',
      'RINA',
    ]);

    const tlOpt = evaluateClassAndMaintenanceCosts({
      vessel: idoEge,
      societyId: 'TURK_LOYDU',
      scenario: 'optimistic',
    });
    const tlBase = evaluateClassAndMaintenanceCosts({
      vessel: idoEge,
      societyId: 'TURK_LOYDU',
      scenario: 'baseline',
    });
    const dnvHeavy = evaluateClassAndMaintenanceCosts({
      vessel: idoEge,
      societyId: 'DNV',
      scenario: 'conservative_overhaul',
    });

    expect(tlOpt.totalAnnualMaintenanceEur).toBeLessThan(tlBase.totalAnnualMaintenanceEur);
    expect(tlBase.totalAnnualMaintenanceEur).toBeLessThan(dnvHeavy.totalAnnualMaintenanceEur);
  });

  it('3. GBrain (--pglite) yerel ilişkisel veritabanı kaynaklı kararları ve şirket belgelerini kalıcı işler', async () => {
    const initial = await listCorporateMemorySnapshot();
    expect(initial.decisions.length).toBeGreaterThanOrEqual(2);
    expect(initial.documents.length).toBeGreaterThanOrEqual(3);

    const updated = await addCorporateDecisionRecord({
      decisionTitle: 'Çeşme – Sakız Kış Sezonu Hızlı Katamaran Planı',
      corridorCode: 'TRCES-GRJKH',
      citationSource: 'Ticaret Komitesi Kararı #2026-11',
      expectedAnnualEbitdaEur: 510000,
    });
    expect(updated.some((r) => r.corridor_code === 'TRCES-GRJKH')).toBe(true);
  });

  it('4. 4 büyük KPI kartlı Yönetici Nihai Fizibilite Raporu sıfır jargonla indirilebilir .HTML üretir', async () => {
    const evalBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: idoEge,
      waveHeightMeters: 0.85,
      windSpeedKnots: 12,
      fuelPriceEurPerTon: 820,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });
    const comm = evaluateSixChannelCommercialModel({
      baseOneWayFareEur: 38,
      dailyRoundTrips: evalBundle.optimization.recommendedDailyRoundTrips,
      vesselPaxCapacity: idoEge.paxCapacity,
      expectedLoadFactorPct: 68,
    });
    const maint = evaluateClassAndMaintenanceCosts({
      vessel: idoEge,
      societyId: 'TURK_LOYDU',
      scenario: 'baseline',
    });
    const metrics = computeExecutiveFeasibilityMetrics({
      vessel: idoEge,
      evalBundle,
      commercial: comm,
      maintenance: maint,
    });

    const html = buildStandaloneHtmlReport({
      route,
      vessel: idoEge,
      evalBundle,
      commercial: comm,
      maintenance: maint,
      metrics,
    });

    expect(html).toContain('1. Annual Net Operating Profit (EBITDA)');
    expect(html).toContain('2. Break-Even Load Factor');
    expect(html).toContain('3. Payback & 5-Year NPV');
    expect(html).toContain('4. Safety & Class Compliance');
    expect(findForbiddenJargon(html)).toEqual([]);
  });
});
