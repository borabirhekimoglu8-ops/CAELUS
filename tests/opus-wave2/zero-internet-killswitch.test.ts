import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getOfflineModeSnapshot,
  installOfflineFetchGuard,
  resetOfflineModeTelemetry,
  setOfflineModeEnabled,
} from '../../src/core/offlineModeController';
import { diffContracts, scanContractRisks } from '../../src/domain/compliance/contract-clause-diff';
import { DecisionLedger, generateVaultIdentity } from '../../src/domain/compliance/crypto-pqc-vault';
import {
  FACTOR_WEIGHTS,
  handleInsuranceScoreRequest,
  scoreInsuranceRisk,
  type InsuranceRiskInput,
} from '../../src/domain/compliance/insurance-actuarial';
import { calculateLaytime } from '../../src/domain/compliance/laytime-demurrage';
import {
  assertComplianceUnlocked,
  buildSanctionsIndex,
  ComplianceLockError,
  screenVessel,
} from '../../src/domain/compliance/sanctions-darkfleet';
import { ADOPTED_Z_FACTORS, projectCiiTrajectory } from '../../src/domain/regulations/cii-trajectory-2035';
import { detectAisSpoofing } from '../../src/domain/sync/ais-spoofing-detector';
import { syncPairBidirectional, VesselOfficeReplica } from '../../src/domain/sync/crdt-vessel-office';
import { buildNmeaSentence, encodeAisType1Sentence, replayNmeaLog } from '../../src/domain/sync/nmea-iec61162-adapter';
import { runCompoundShock } from '../../src/workers/wasm/compound-shock.worker';
import { solveFleetAssignment } from '../../src/workers/wasm/highs-fleet-milp.worker';
import { runMonteCarloRisk } from '../../src/workers/wasm/montecarlo.worker';
import { solveSlotGame } from '../../src/workers/wasm/nash-gametheory.worker';

describe('Dalga 2 · Zero-Internet Killswitch & 10 Motor Tam Entegrasyon Kapısı', () => {
  beforeEach(() => {
    installOfflineFetchGuard();
    setOfflineModeEnabled(true);
  });

  afterEach(() => {
    resetOfflineModeTelemetry();
  });

  it('Uçak Modu (Killswitch) açıkken harici ağ isteklerini 503 ile bloklar ve tüm 10 Dalga 2 motorunu sıfır internetle çalıştırır', async () => {
    // 0. Harici ağ sızıntısı denemesi ⇒ offlineModeController tarafından anında engellenmeli
    const blockedRes = await window.fetch('https://api.external-telemetry.invalid/v1/ping');
    expect(blockedRes.status).toBe(503);
    expect(getOfflineModeSnapshot().blockedExternalCount).toBe(1);

    // 1. Monte Carlo (10.000 senaryo)
    const mc = runMonteCarloRisk({
      seed: 42,
      scenarios: 10_000,
      horizonDays: 60,
      roundTripsPerDay: 2,
      seatsPerDeparture: 400,
      fareEurPerPaxLeg: 32,
      loadFactorMean: 0.7,
      loadFactorConcentration: 40,
      windWeibullShape: 2.1,
      windWeibullScaleKnots: 15,
      cancelThresholdKnots: 29,
      fuelTonsPerRoundTrip: 1.3,
      fuelPriceEurPerTon: 760,
      fuelAnnualVolatility: 0.28,
      localCostShare: 0.3,
      fxAnnualDrift: 0.15,
      fxAnnualVolatility: 0.2,
      fixedCostEurPerDay: 4200,
      portCostEurPerRoundTrip: 550,
    });
    expect(mc.elapsedMs).toBeLessThan(800);
    expect(mc.p90ProfitEur).toBeGreaterThan(mc.p10ProfitEur);

    // 2. Nash Oyun Teorisi
    const nash = solveSlotGame(
      { name: 'CAELUS', marginalCostEurPerPax: 8, costPerSailingEur: 1700, seatsPerSailing: 420, minSailingsPerDay: 1, maxSailingsPerDay: 3 },
      { name: 'RIVAL', marginalCostEurPerPax: 10, costPerSailingEur: 1900, seatsPerSailing: 380, minSailingsPerDay: 1, maxSailingsPerDay: 3 },
      { marketSizePaxPerDay: 1800, ownPriceSensitivity: 30, crossPriceSensitivity: 12, frequencyExponent: 1.1 }
    );
    expect(nash.recommended).not.toBeNull();

    // 3. Bileşik Şok Stres Testi (Boğaz kapanması + yakıt +%40 + 35 kn fırtına + 1 gemi havuzda)
    const shock = runCompoundShock({
      horizonDays: 120,
      vessels: [
        { id: 'V1', name: 'CAELUS I', dailyRevenueEur: 28_000, dailyOpexEur: 6000, fuelTonsPerDay: 6, routeIds: ['STRAIT-1'], maxOperatingWindKnots: 32 },
        { id: 'V2', name: 'CAELUS II', dailyRevenueEur: 24_000, dailyOpexEur: 5500, fuelTonsPerDay: 5, routeIds: ['AEGEAN-1'], maxOperatingWindKnots: 30 },
        { id: 'V3', name: 'CAELUS III', dailyRevenueEur: 22_000, dailyOpexEur: 5200, fuelTonsPerDay: 4.8, routeIds: ['AEGEAN-2'], maxOperatingWindKnots: 34 },
      ],
      financials: {
        cashEur: 450_000,
        creditLineEur: 150_000,
        fuelPriceEurPerTon: 780,
        dailyOverheadEur: 4500,
      },
      shocks: [
        { kind: 'strait_closure', startDay: 5, durationDays: 40, affectedRouteIds: ['STRAIT-1'], detourDistanceFactor: 1.45, revenueLossFraction: 0.65 },
        { kind: 'fuel_spike', startDay: 5, durationDays: 60, priceMultiplier: 1.4 },
        { kind: 'storm', startDay: 10, durationDays: 8, sustainedWindKnots: 35 },
        { kind: 'drydock', startDay: 5, durationDays: 30, vesselId: 'V3', costEur: 240_000 },
      ],
    });
    expect(shock.compoundImpactEur).toBeLessThan(0);
    expect(shock.perShock).toHaveLength(4);

    // 4. Çoklu Gemi Filo Atama Çözücüsü (Gerçek HiGHS WASM MILP — 4 gemi × 3 hat)
    const milp = await solveFleetAssignment({
      fuelPriceEurPerTon: 760,
      ports: [
        { id: 'CESME', maxLoaMeters: 90, maxDraftMeters: 5.5, weeklyBerthSlots: 40 },
        { id: 'CHIOS', maxLoaMeters: 85, maxDraftMeters: 5.0, weeklyBerthSlots: 35 },
        { id: 'SAMOS', maxLoaMeters: 60, maxDraftMeters: 3.6, weeklyBerthSlots: 28 },
        { id: 'SEFERIHISAR', maxLoaMeters: 65, maxDraftMeters: 4.0, weeklyBerthSlots: 28 },
      ],
      routes: [
        {
          id: 'R-CES-CHI',
          name: 'Çeşme – Sakız',
          originPortId: 'CESME',
          destinationPortId: 'CHIOS',
          distanceNm: 9.5,
          turnaroundHoursPerCall: 0.6,
          expectedPaxPerDeparture: 340,
          fareEurPerPax: 34,
          portDuesEurPerCall: 520,
          minWeeklyRoundTrips: 7,
          maxWeeklyRoundTrips: 21,
        },
        {
          id: 'R-SEF-SAM',
          name: 'Seferihisar – Sisam',
          originPortId: 'SEFERIHISAR',
          destinationPortId: 'SAMOS',
          distanceNm: 26,
          turnaroundHoursPerCall: 0.75,
          expectedPaxPerDeparture: 260,
          fareEurPerPax: 39,
          portDuesEurPerCall: 480,
          minWeeklyRoundTrips: 4,
          maxWeeklyRoundTrips: 14,
        },
        {
          id: 'R-CES-SAM',
          name: 'Çeşme – Sisam',
          originPortId: 'CESME',
          destinationPortId: 'SAMOS',
          distanceNm: 42,
          turnaroundHoursPerCall: 0.8,
          expectedPaxPerDeparture: 290,
          fareEurPerPax: 48,
          portDuesEurPerCall: 560,
          minWeeklyRoundTrips: 0,
          maxWeeklyRoundTrips: 10,
        },
      ],
      vessels: [
        { id: 'HSC-1', name: 'EGE JET 1', paxCapacity: 440, serviceSpeedKnots: 30, fuelTonsPerSeaHour: 0.78, loaMeters: 42, draftMeters: 2.1, crewWatchSets: 2, maintenanceHoursThisWeek: 12 },
        { id: 'HSC-2', name: 'EGE JET 2', paxCapacity: 380, serviceSpeedKnots: 28, fuelTonsPerSeaHour: 0.68, loaMeters: 39, draftMeters: 2.0, crewWatchSets: 2, maintenanceHoursThisWeek: 8 },
        { id: 'ROPAX-1', name: 'IONIAN QUEEN', paxCapacity: 600, serviceSpeedKnots: 20, fuelTonsPerSeaHour: 0.95, loaMeters: 78, draftMeters: 4.2, crewWatchSets: 2, maintenanceHoursThisWeek: 16 },
        { id: 'HSC-DRY', name: 'SPARE CAT', paxCapacity: 320, serviceSpeedKnots: 27, fuelTonsPerSeaHour: 0.6, loaMeters: 36, draftMeters: 1.9, crewWatchSets: 1, maintenanceHoursThisWeek: 0, inDrydock: true },
      ],
    });
    expect(milp.status).toBe('Optimal');
    expect(milp.verification.feasible).toBe(true);
    expect(milp.verification.violations).toEqual([]);
    expect(milp.objectiveEur!).toBeGreaterThan(0);
    // ROPAX-1 (78 m LOA, 4.2 m draft) Sisam hattından (60 m / 3.6 m sınırı) dışlanmış olmalı
    expect(milp.excludedPairs.some((p) => p.vesselId === 'ROPAX-1' && p.routeId === 'R-SEF-SAM')).toBe(true);

    // 5 & 10. NMEA Köprüüstü Replay + AIS Spoofing Tespiti (60 sn aralıklı gerçekçi 18 kn iz)
    const nmeaBatch = [
      buildNmeaSentence('GPRMC,120000.00,A,3818.0000,N,02612.0000,E,22.0,210.0,011226,,,A'),
      encodeAisType1Sentence({ mmsi: '271123456', lat: 38.30, lon: 26.20, sogKnots: 18, cogDeg: 210 }),
      buildNmeaSentence('GPRMC,120100.00,A,3817.7000,N,02611.7500,E,22.0,210.0,011226,,,A'),
      encodeAisType1Sentence({ mmsi: '271123456', lat: 38.2957, lon: 26.1968, sogKnots: 18, cogDeg: 210 }),
    ].join('\n');
    const replay = replayNmeaLog(nmeaBatch);
    const spoofCheck = detectAisSpoofing(replay.aisFixes);
    expect(spoofCheck.vessels[0].verdictTr).toBe('Clean');

    // 6a. Çevrimdışı OFAC / EU / UN Yaptırım & Gölge Filo Tarayıcısı (gerçek yerel CSV varsa 23.878 satır, yoksa sentetik kesit)
    const csvPath = path.resolve(process.cwd(), 'data/offline_cache/opensanctions_maritime.csv');
    const csvText = fs.existsSync(csvPath)
      ? fs.readFileSync(csvPath, 'utf8')
      : [
          '"type","caption","imo","risk","countries","flag","mmsi","id","url","datasets","aliases"',
          '"VESSEL","SHADOW TANKER X","IMO9282479","sanction;mare.shadow","ru","pa","351999888","ofac-test-1","https://opensanctions.org/entities/ofac-test-1","us_ofac_sdn;eu_sanctions_map","MT DARK X"',
        ].join('\n');
    const sanctionsIdx = buildSanctionsIndex(csvText);
    expect(sanctionsIdx.rowCount).toBeGreaterThan(0);

    // İndeksteki gerçek bir OFAC/EU yaptırımlı gemiyi bul ve uyum kilidini doğrula
    const sanctionedSample = sanctionsIdx.entities.find(
      (e) => e.imo && e.programs.some((p) => p === 'OFAC' || p === 'EU' || p === 'UN')
    )!;
    expect(sanctionedSample).toBeDefined();
    const lockedRes = screenVessel(sanctionsIdx, {
      name: sanctionedSample.caption,
      imo: sanctionedSample.imo!,
      indicators: { vesselType: 'tanker', vesselAgeYears: 22, longestAisGapHoursLast90d: 96, piInsurerIsIgMember: false },
    });
    expect(lockedRes.verdict).toBe('LOCKED');
    expect(() => assertComplianceUnlocked(lockedRes)).toThrow(ComplianceLockError);

    // 6b. BIMCO / FONASBA Sözleşme Risk Tarayıcısı & Clause Diff
    const baseContract = [
      '1. Laytime: Loading at 4,000 mt per WWD SHEX UU. Notice of readiness during office hours.',
      '2. Demurrage: Demurrage payable at USD 9,000 per day pro rata. Claims within 90 days.',
      '3. Off-Hire: In the event of breakdown of machinery, hire shall cease for the net loss of time thereby lost.',
      '4. Force Majeure: Force majeure events shall be notified within 48 hours.',
      '5. War and Sanctions: BIMCO CONWARTIME and Sanctions Clause incorporated; London LMAA arbitration.',
    ].join('\n');
    const riderContract = [
      '1. Laytime: Loading at 4,000 mt SHINC WIBON. Notice of readiness at any time day or night; no turn time.',
      '2. Demurrage: Demurrage payable at USD 9,000 per day or part thereof; once on demurrage always on demurrage. Claims within 30 days.',
      '3. Off-Hire: In the event of breakdown or any other cause whatsoever, vessel shall be off-hire.',
      '4. Force Majeure: Force majeure shall not interrupt the running of laytime or demurrage.',
      '5. War and Sanctions: BIMCO CONWARTIME and Sanctions Clause incorporated; London LMAA arbitration.',
    ].join('\n');
    expect(scanContractRisks(riderContract).length).toBeGreaterThan(scanContractRisks(baseContract).length);
    const diff = diffContracts(baseContract, riderContract);
    expect(diff.introducedRisks.some((r) => r.ruleId === 'DEM_PART_THEREOF')).toBe(true);
    expect(diff.introducedRisks.some((r) => r.ruleId === 'OFFHIRE_WHATSOEVER')).toBe(true);
    expect(diff.riskDelta).toBeGreaterThan(0);

    // 7. Laytime & Demurrage
    const lay = calculateLaytime({
      vesselName: 'CAELUS I',
      portName: 'Çeşme',
      operation: 'loading',
      cargoQuantityMt: 4000,
      allowance: { kind: 'rate', tonsPerDay: 4000 },
      norTendered: '2026-07-06T09:00',
      commencement: { kind: 'gencon94' },
      completed: '2026-07-07T16:00',
      terms: 'SHINC',
      demurrageRatePerDay: 9600,
      currency: 'EUR',
    });
    expect(lay.demurrageMinutes).toBe(180); // 3 saat aşım
    expect(lay.demurrageAmount).toBe(1200);

    // 8a. Lloyd's Lab Aktüeryal Sigorta Puanlayıcı (0–1000) + POST /api/insurance/score işleyicisi
    const piSum = Object.values(FACTOR_WEIGHTS).reduce((s, w) => s + w[0], 0);
    const hullSum = Object.values(FACTOR_WEIGHTS).reduce((s, w) => s + w[1], 0);
    expect(piSum).toBe(1000);
    expect(hullSum).toBe(1000);

    const uwPayload: InsuranceRiskInput = {
      asOfYear: 2026,
      vessel: {
        name: 'CAELUS I',
        imo: '9427366',
        type: 'hsc',
        yearBuilt: 2019,
        grossTonnage: 2850,
        classSocietyIacsMember: true,
        flagPerformance: 'white',
      },
      history: {
        pscInspections36m: 6,
        pscDetentions36m: 0,
        pscDeficiencies36m: 2,
        casualties5y: [],
      },
      operations: {
        tradingArea: 'coastal',
        warRiskAreaExposure: false,
        crewStcwCompliancePct: 100,
        ismMajorNonConformities12m: 0,
      },
      compliance: {
        sanctionsVerdict: 'CLEAR',
        darkFleetScore: 0,
        aisSpoofingRiskScore: 0,
        ciiRating: 'B',
      },
    };
    const directUw = scoreInsuranceRisk(uwPayload);
    const httpUw = handleInsuranceScoreRequest('POST', JSON.stringify(uwPayload));
    expect(httpUw.status).toBe(200);
    expect((httpUw.body.result as any).compositeScore).toBe(directUw.compositeScore);
    expect(directUw.compositeScore).toBeLessThan(200);
    expect(directUw.tier).toBe('Preferred');

    // 8b. 2026–2035 CII Yörünge & Retrofit ROI Motoru (MEPC.353(78), MEPC.354(78), MEPC.400(83))
    expect(ADOPTED_Z_FACTORS[2027]).toBe(13.625);
    expect(ADOPTED_Z_FACTORS[2030]).toBe(21.5);
    const cii = projectCiiTrajectory({
      shipType: 'ro_ro_passenger',
      capacity: 15_000, // GT
      baselineYear: 2026,
      annualDistanceNm: 52_000,
      annualFuelTonnes: { MDO_MGO: 5800 },
      annualDriftPct: 0.8,
      fuelPriceEurPerTon: 780,
      euEtsPriceEurPerTco2: 75,
      euEtsCoverageShare: 0.5,
      discountRatePct: 8,
      retrofits: [
        { id: 'HULL-SI', nameTr: 'Silikon Fouling-Release Karina Kaplaması', capexEur: 260_000, fuelSavingPct: 6.5, startYear: 2027 },
        { id: 'PBCF-TRIM', nameTr: 'Pervane Göbek Kanatçığı (PBCF) + Dinamik Trim', capexEur: 190_000, fuelSavingPct: 4.5, startYear: 2027 },
      ],
    });
    expect(cii.rows).toHaveLength(10); // 2026..2035
    expect(cii.rows.find((r) => r.year === 2030)?.zSource).toBe('adopted');
    expect(cii.rows.find((r) => r.year === 2031)?.zSource).toBe('extrapolated');
    expect(cii.roiCombined.npvEur).toBeGreaterThan(0);
    expect(cii.roiCombined.simplePaybackYear).not.toBeNull();

    // 9a & 9b. PQC Kasa ile Kararı Mühürle + CRDT ile Gemi–Ofis Senkronla
    const opsKey = await generateVaultIdentity();
    const ledger = new DecisionLedger(opsKey);
    await ledger.sealDecision({
      engine: 'wave2-gate',
      decisionTr: '10 motor çevrimdışı doğrulandı',
      inputFingerprint: directUw.inputFingerprint,
      outputDigest: `milp=${milp.objectiveEur}|mcP50=${mc.p50ProfitEur}|uw=${directUw.compositeScore}`,
      actor: 'CAELUS-Autonomous-Gate',
      verdict: 'APPROVED',
    });
    expect((await ledger.verify()).valid).toBe(true);

    const shipCrdt = new VesselOfficeReplica('VESSEL-GATE');
    const shoreCrdt = new VesselOfficeReplica('OFFICE-GATE');
    shipCrdt.setRegister('latestChainHead', ledger.chainHead);
    syncPairBidirectional(shipCrdt, shoreCrdt);
    expect(shoreCrdt.getRegister('latestChainHead')).toBe(ledger.chainHead);

    // Tüm 10 motor çalışırken tek bir ek harici ağ isteği bile üretilmemiş olmalı!
    expect(getOfflineModeSnapshot().blockedExternalCount).toBe(1);
  });
});
