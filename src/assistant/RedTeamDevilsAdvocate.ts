/**
 * CAELUS OS · Dalga 2 · Modül 1 (Neon)
 * Uygulama İçi "Kırmızı Takım" (Deterministic Devil's Advocate) Motoru
 *
 * Herhangi bir hat fizibilitesi veya gemi yatırımında tek tıkla deterministik
 * Monte Carlo Risk, Bileşik Şok (Compound Shock) ve Oyun Teorisi (Nash) motorlarını
 * tetikleyerek planı batırabilecek en sert 5 veri-destekli karşı-argümanı çıkarır.
 * %100 deterministik, sıfır halüsinasyon, sıfır teknik jargon.
 */

import {
  runMonteCarloRisk,
  type MonteCarloInput,
  type MonteCarloResult,
} from '../workers/wasm/montecarlo.worker';
import {
  runCompoundShock,
  type CompoundShockInput,
  type CompoundShockResult,
} from '../workers/wasm/compound-shock.worker';
import {
  respondToPriceCut,
  solveSlotGame,
  type MarketModel,
  type OperatorProfile,
  type PriceCutResponse,
  type SlotGameResult,
} from '../workers/wasm/nash-gametheory.worker';
import {
  respondToPriceCutWorker,
  runCompoundShockWorker,
  runMonteCarloRiskWorker,
  solveSlotGameWorker,
} from '../workers/wasm/wasmWorkerClient';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import { getCompetitorsForRoute } from '../commercial/portAgentsAndCompetitors';

export type RedTeamDomainId =
  | 'monte_carlo_tail'
  | 'compound_shock_runway'
  | 'competitor_price_war'
  | 'weather_ukc_operability'
  | 'capex_breakeven_fragility';

export type RedTeamSeverity = 'Kritik' | 'Yüksek' | 'Orta';

export interface RedTeamKeyMetric {
  labelTr: string;
  value: string;
}

export interface RedTeamCounterArgument {
  rank: 1 | 2 | 3 | 4 | 5;
  id: string;
  domain: RedTeamDomainId;
  severity: RedTeamSeverity;
  titleTr: string;
  argumentTr: string;
  quantifiedImpactEur: number;
  failureTriggerTr: string;
  mitigationTr: string;
  evidenceEngineLabelTr: string;
  keyMetrics: RedTeamKeyMetric[];
}

export interface RedTeamPlanInput {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  cashReserveEur?: number;
  creditLineEur?: number;
  vesselCapexEur?: number;
  seed?: number;
  monteCarloScenarios?: number;
}

export interface RedTeamAssessmentResult {
  corridorCode: string;
  corridorLabelTr: string;
  vesselLabelTr: string;
  generatedAtIso: string;
  seed: number;
  overallResilienceScore: number; // 0-100
  overallVerdictTr:
    | 'Yüksek Kırılganlık — Revizyon Şart'
    | 'Koşullu Geçer — Koruma Kalkanı Gerekli'
    | 'Strese Dayanıklı Plan';
  executiveSummaryTr: string;
  counterArguments: [
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
  ];
  monteCarloBaseline: MonteCarloResult;
  monteCarloStressed: MonteCarloResult;
  compoundShock: CompoundShockResult;
  priceWar: PriceCutResponse;
  slotGame: SlotGameResult;
}

function fmtEur(val: number): string {
  const rounded = Math.round(val);
  const absStr = Math.abs(rounded).toLocaleString('tr-TR');
  return rounded < 0 ? `-${absStr} €` : `${absStr} €`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function severityFromImpact(impactEur: number, urgentFlag: boolean): RedTeamSeverity {
  if (urgentFlag || Math.abs(impactEur) >= 450_000) return 'Kritik';
  if (Math.abs(impactEur) >= 180_000) return 'Yüksek';
  return 'Orta';
}

/**
 * Verilen deniz hattı ve gemi yatırım planına karşı en sert 5 veri-destekli karşı-argümanı
 * deterministik risk, bileşik şok ve rekabet dengesi motorlarıyla hesaplar.
 */
interface PreparedRedTeamContext {
  seed: number;
  scenarios: number;
  corridorCode: string;
  corridorLabelTr: string;
  vesselLabelTr: string;
  operatingDays: number;
  seats: number;
  roundTrips: number;
  fare: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  fixedCostPerDay: number;
  dailyCrewInsuranceEur: number;
  cashReserveEur: number;
  drydockEmergencyCostEur: number;
  maxOpWindKnots: number;
  capexEur: number;
  annualFixedAndOpexEur: number;
  baseAnnualEbitdaEur: number;
  stressedRevenueEur: number;
  stressedEbitdaEur: number;
  ebitdaErosionEur: number;
  stressedPaybackYears: number;
  loadBufferPct: number;
  rivalName: string;
  rivalBaselineFare: number;
  rivalSailingsCount: number;
  rivalAggressiveCutFare: number;
  mcBaseInput: MonteCarloInput;
  mcStressInput: MonteCarloInput;
  compoundInput: CompoundShockInput;
  ourOpProfile: OperatorProfile;
  rivalOpProfile: OperatorProfile;
  marketModel: MarketModel;
  safety: QuadCoreEvaluationBundle['safety'];
  opt: QuadCoreEvaluationBundle['optimization'];
  maintenance: AnnualMaintenanceBreakdown;
  commercial: SixChannelCommercialSummary;
}

function prepareRedTeamContext(input: RedTeamPlanInput): PreparedRedTeamContext {
  const {
    route,
    vessel,
    evalBundle,
    commercial,
    maintenance,
    avgTicketFareEur,
    expectedLoadFactorPct,
    fuelPriceEurPerTon,
  } = input;

  const seed = input.seed ?? 20260715;
  const scenarios = clamp(Math.round(input.monteCarloScenarios ?? 2500), 200, 50_000);
  const corridorCode = `${route.origin.unlocode}-${route.destination.unlocode}`;
  const corridorLabelTr = `${route.origin.name} – ${route.destination.name}`;
  const vesselLabelTr = vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Planlanan Hat Gemisi';

  const opt = evalBundle.optimization;
  const safety = evalBundle.safety;
  const isLargeShip = Boolean(vessel && vessel.grossTonnage > 3000);

  const operatingDays = Math.max(120, Math.round(commercial.operatingDaysPerYear || 215));
  const seats = Math.max(120, vessel?.paxCapacity ?? 449);
  const roundTrips = Math.max(1, opt.recommendedDailyRoundTrips || 2);
  const fare = Math.max(15, avgTicketFareEur);
  const loadMean = clamp(expectedLoadFactorPct / 100, 0.25, 0.92);
  const fuelTonsPerRt = Math.max(0.4, (opt.fuelPerRoundTripKg || 1100) / 1000);
  const dailyCrewInsuranceEur = isLargeShip ? 4600 : 1450;
  const dailyMaintEur = maintenance.totalAnnualMaintenanceEur / operatingDays;
  const fixedCostPerDay = Math.round(dailyCrewInsuranceEur + dailyMaintEur);
  const portCostPerRt = Math.max(250, Math.round((opt.dailyPortDuesEur || 980) / roundTrips));
  const maxOpWindKnots = isLargeShip ? 34 : 26;

  const mcBaseInput: MonteCarloInput = {
    seed,
    scenarios,
    horizonDays: operatingDays,
    roundTripsPerDay: roundTrips,
    seatsPerDeparture: seats,
    fareEurPerPaxLeg: fare,
    loadFactorMean: loadMean,
    loadFactorConcentration: 24,
    windWeibullShape: 2.1,
    windWeibullScaleKnots: isLargeShip ? 18.5 : 15.8,
    cancelThresholdKnots: maxOpWindKnots,
    fuelTonsPerRoundTrip: fuelTonsPerRt,
    fuelPriceEurPerTon: Math.max(450, fuelPriceEurPerTon),
    fuelAnnualVolatility: 0.28,
    localCostShare: 0.42,
    fxAnnualDrift: 0.14,
    fxAnnualVolatility: 0.18,
    fixedCostEurPerDay: fixedCostPerDay,
    portCostEurPerRoundTrip: portCostPerRt,
    carConfidence: 0.95,
  };

  const mcStressInput: MonteCarloInput = {
    ...mcBaseInput,
    seed: (seed + 9973) >>> 0,
    loadFactorMean: clamp(loadMean - 0.14, 0.22, 0.85),
    loadFactorConcentration: 14,
    windWeibullScaleKnots: isLargeShip ? 24.5 : 19.8,
    fuelPriceEurPerTon: Math.round(Math.max(450, fuelPriceEurPerTon) * 1.28),
    fuelAnnualVolatility: 0.46,
    fxAnnualVolatility: 0.30,
  };

  const cashReserveEur = input.cashReserveEur ?? (isLargeShip ? 2_200_000 : 580_000);
  const creditLineEur = input.creditLineEur ?? (isLargeShip ? 1_400_000 : 380_000);
  const drydockEmergencyCostEur = Math.round(
    Math.max(95_000, maintenance.annualDryDockHullCoatingsEur * 1.35)
  );
  const vesselId = vessel?.imo ?? 'PLAN-VESSEL-1';

  const compoundInput: CompoundShockInput = {
    horizonDays: 180,
    vessels: [
      {
        id: vesselId,
        name: vesselLabelTr,
        dailyRevenueEur: Math.round(roundTrips * 2 * seats * loadMean * fare * 0.88),
        dailyOpexEur: Math.round(dailyCrewInsuranceEur + opt.dailyPortDuesEur + opt.dailyEtsCarbonCostEur),
        fuelTonsPerDay: Number((fuelTonsPerRt * roundTrips).toFixed(2)),
        routeIds: [corridorCode],
        maxOperatingWindKnots: maxOpWindKnots,
      },
    ],
    financials: {
      cashEur: cashReserveEur,
      creditLineEur,
      fuelPriceEurPerTon: Math.max(450, fuelPriceEurPerTon),
      dailyOverheadEur: isLargeShip ? 2200 : 950,
      idleFuelFraction: 0.14,
    },
    shocks: [
      {
        kind: 'strait_closure',
        label: 'Sınır / Boğaz Kısıtlaması ve Gümrük Tıkanması (18 Gün)',
        startDay: 18,
        durationDays: 18,
        affectedRouteIds: [corridorCode],
        detourDistanceFactor: 1.32,
        revenueLossFraction: 0.48,
      },
      {
        kind: 'fuel_spike',
        label: 'Küresel Yakıt Sıçraması (+%55, 45 Gün)',
        startDay: 15,
        durationDays: 45,
        priceMultiplier: 1.55,
      },
      {
        kind: 'storm',
        label: 'Sert Fırtına / Meltem Blokajı (9 Gün)',
        startDay: 24,
        durationDays: 9,
        sustainedWindKnots: maxOpWindKnots + 4,
      },
      {
        kind: 'drydock',
        label: 'Plansız Su Jeti / Havuz Arızası (14 Gün)',
        startDay: 52,
        durationDays: 14,
        vesselId,
        costEur: drydockEmergencyCostEur,
      },
    ],
  };

  const competitors = getCompetitorsForRoute(route.origin.unlocode, route.destination.unlocode);
  const primaryRival = competitors[0];
  const rivalName = primaryRival?.operatorName || 'Bölgesel Rakip Operatör';
  const rivalBaselineFare = primaryRival?.oneWayAdultEur || Math.round(fare * 0.94);
  const rivalAggressiveCutFare = Math.max(16, Math.round(rivalBaselineFare * 0.78));
  const rivalSailingsCount = Math.min(3, Math.max(1, Math.round((primaryRival?.weeklyFrequency || 7) / 7) + 1));

  const ourOpProfile: OperatorProfile = {
    name: vesselLabelTr,
    marginalCostEurPerPax: 6.5,
    costPerSailingEur: Math.round(fuelTonsPerRt * fuelPriceEurPerTon * 0.5 + portCostPerRt * 0.5),
    fixedCostEurPerDay: fixedCostPerDay,
    seatsPerSailing: seats,
    minSailingsPerDay: 1,
    maxSailingsPerDay: Math.min(4, Math.max(2, roundTrips + 1)),
    priceCapEur: Math.round(fare * 1.65),
  };

  const rivalOpProfile: OperatorProfile = {
    name: rivalName,
    marginalCostEurPerPax: 6.0,
    costPerSailingEur: Math.round(ourOpProfile.costPerSailingEur * 0.92),
    fixedCostEurPerDay: Math.round(fixedCostPerDay * 0.9),
    seatsPerSailing: Math.max(240, Math.round(seats * 0.9)),
    minSailingsPerDay: 1,
    maxSailingsPerDay: 3,
    priceCapEur: Math.round(rivalBaselineFare * 1.55),
  };

  const marketModel: MarketModel = {
    marketSizePaxPerDay: Math.max(600, Math.round(seats * roundTrips * 2.15)),
    ownPriceSensitivity: Math.max(6.5, Number(((seats * 0.032)).toFixed(2))),
    crossPriceSensitivity: Math.max(3.6, Number(((seats * 0.019)).toFixed(2))),
    frequencyExponent: 1.08,
  };

  const capexEur = input.vesselCapexEur ?? (isLargeShip ? 16_500_000 : 3_200_000);
  const annualFixedAndOpexEur = Math.round(
    (opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur + dailyCrewInsuranceEur) *
      operatingDays +
      maintenance.totalAnnualMaintenanceEur
  );
  const baseAnnualEbitdaEur = commercial.annualTotalNetRevenueEur - annualFixedAndOpexEur;
  const stressedRevenueEur = Math.round(commercial.annualTotalNetRevenueEur * 0.82);
  const stressedEbitdaEur = stressedRevenueEur - Math.round(annualFixedAndOpexEur * 1.12);
  const ebitdaErosionEur = Math.round(stressedEbitdaEur - baseAnnualEbitdaEur);
  const stressedPaybackYears =
    stressedEbitdaEur > 25_000 ? Number((capexEur / stressedEbitdaEur).toFixed(1)) : 99.0;
  const loadBufferPct = Number(
    (expectedLoadFactorPct - opt.breakevenLoadFactorPct).toFixed(1)
  );

  return {
    seed,
    scenarios,
    corridorCode,
    corridorLabelTr,
    vesselLabelTr,
    operatingDays,
    seats,
    roundTrips,
    fare,
    expectedLoadFactorPct,
    fuelPriceEurPerTon,
    fixedCostPerDay,
    dailyCrewInsuranceEur,
    cashReserveEur,
    drydockEmergencyCostEur,
    maxOpWindKnots,
    capexEur,
    annualFixedAndOpexEur,
    baseAnnualEbitdaEur,
    stressedRevenueEur,
    stressedEbitdaEur,
    ebitdaErosionEur,
    stressedPaybackYears,
    loadBufferPct,
    rivalName,
    rivalBaselineFare,
    rivalSailingsCount,
    rivalAggressiveCutFare,
    mcBaseInput,
    mcStressInput,
    compoundInput,
    ourOpProfile,
    rivalOpProfile,
    marketModel,
    safety,
    opt,
    maintenance,
    commercial,
  };
}

function finalizeRedTeamAssessment(
  ctx: PreparedRedTeamContext,
  monteCarloBaseline: MonteCarloResult,
  monteCarloStressed: MonteCarloResult,
  compoundShock: CompoundShockResult,
  slotGame: SlotGameResult,
  priceWar: PriceCutResponse
): RedTeamAssessmentResult {
  const {
    seed,
    scenarios,
    corridorCode,
    corridorLabelTr,
    vesselLabelTr,
    operatingDays,
    expectedLoadFactorPct,
    fuelPriceEurPerTon,
    fixedCostPerDay,
    cashReserveEur,
    drydockEmergencyCostEur,
    maxOpWindKnots,
    capexEur,
    baseAnnualEbitdaEur,
    stressedEbitdaEur,
    ebitdaErosionEur,
    stressedPaybackYears,
    loadBufferPct,
    rivalName,
    rivalBaselineFare,
    rivalAggressiveCutFare,
    mcStressInput,
    safety,
    opt,
  } = ctx;

  const mcDownsideGapEur = Math.round(
    Math.min(
      monteCarloStressed.p10ProfitEur - monteCarloBaseline.p50ProfitEur,
      -monteCarloStressed.cashAtRiskEur
    )
  );
  const mcLossPct = Number((monteCarloStressed.probabilityOfLoss * 100).toFixed(1));
  const shockImpactEur = Math.round(compoundShock.compoundImpactEur);
  const dailyPriceWarLossEur = Math.min(
    0,
    priceWar.bestResponseProfitEur - priceWar.nashBefore.profitUs
  );
  const seasonalPriceWarLossEur = Math.round(dailyPriceWarLossEur * Math.min(120, operatingDays * 0.55));
  const ukcMarginAboveReq = Number(
    (safety.effectiveUkcMeters - safety.requiredMinUkcMeters).toFixed(2)
  );
  const stressedCancelledDays = Number(monteCarloStressed.meanCancelledDays.toFixed(1));
  const dailyContributionEur = Math.max(
    1800,
    Math.round(opt.dailyGrossRevenueEur - opt.dailyFuelCostEur - opt.dailyPortDuesEur)
  );
  const weatherCancelLossEur = -Math.round(
    stressedCancelledDays * (dailyContributionEur + fixedCostPerDay * 0.35)
  );
  const ukcCritical = !safety.overallSafe || ukcMarginAboveReq < 0.65;

  // ── 5 KARŞI-ARGÜMANI OLUŞTUR VE ŞİDDETE GÖRE SIRALA ──
  const rawArgs: Array<Omit<RedTeamCounterArgument, 'rank'>> = [
    {
      id: 'rt-monte-carlo-tail',
      domain: 'monte_carlo_tail',
      severity: severityFromImpact(mcDownsideGapEur, mcLossPct >= 20 || monteCarloStressed.p10ProfitEur < 0),
      titleTr: 'Kuyruk Riski ve Nakit Erimesi: Kötü Sezonda Kâr Marjı Çöküyor',
      argumentTr:
        `${scenarios.toLocaleString('tr-TR')} senaryoluk olasılıksal stres testinde yakıt +%28 artıp doluluk 14 puan gerilediğinde ` +
        `P10 kâr seviyesi ${fmtEur(monteCarloStressed.p10ProfitEur)} düzeyine iniyor (baz P50: ${fmtEur(monteCarloBaseline.p50ProfitEur)}). ` +
        `%95 güvendeki Risk Altındaki Nakit (CaR) ${fmtEur(monteCarloStressed.cashAtRiskEur)}, zarar olasılığı %${mcLossPct} ve ` +
        `kuyruk ortalama sonucu ${fmtEur(monteCarloStressed.expectedShortfallEur)} olarak hesaplandı.`,
      quantifiedImpactEur: mcDownsideGapEur,
      failureTriggerTr: `Yakıt > ${Math.round(fuelPriceEurPerTon * 1.28)} €/ton ve ortalama doluluk < %${Math.round(mcStressInput.loadFactorMean * 100)}`,
      mitigationTr:
        'Sezon öncesi yakıtın en az %45’ini sabit fiyatlı sözleşmeyle koruyun (bunker hedge) ve düşük sezon haftalarında frekansı dinamik olarak 1 sefere indirin.',
      evidenceEngineLabelTr: 'Deterministik Monte Carlo Risk Motoru',
      keyMetrics: [
        { labelTr: 'Stresli P10 Kâr', value: fmtEur(monteCarloStressed.p10ProfitEur) },
        { labelTr: 'Risk Altındaki Nakit (%95)', value: fmtEur(monteCarloStressed.cashAtRiskEur) },
        { labelTr: 'Zarar Olasılığı', value: `%${mcLossPct}` },
      ],
    },
    {
      id: 'rt-compound-shock',
      domain: 'compound_shock_runway',
      severity: severityFromImpact(
        shockImpactEur,
        !compoundShock.compound.survivesHorizon || compoundShock.compound.minimumCashEur < 0
      ),
      titleTr: compoundShock.compound.survivesHorizon
        ? 'Eşzamanlı Çoklu Krizde Likidite Tamponu Ağır Darbe Alıyor'
        : `Eşzamanlı Çoklu Krizde Kasa ${compoundShock.compound.survivalDays}. Günde Tükeniyor`,
      argumentTr:
        `18 günlük sınır/boğaz tıkanması, +%55 yakıt şoku, 9 günlük fırtına blokajı ve 14 günlük plansız havuzlama (${fmtEur(drydockEmergencyCostEur)}) ` +
        `aynı 6 aylık ufukta çakıştığında toplam kümülatif nakit kaybı ${fmtEur(shockImpactEur)} oluyor. ` +
        `En düşük nakit ${compoundShock.compound.dayOfMinimum}. günde ${fmtEur(compoundShock.compound.minimumCashEur)}, ` +
        `tepe günlük nakit yanması ${fmtEur(compoundShock.compound.peakDailyBurnEur)} ve doğrusal olmayan bileşik etkileşim cezası ${fmtEur(compoundShock.interactionEur)}.`,
      quantifiedImpactEur: shockImpactEur,
      failureTriggerTr: compoundShock.compound.survivesHorizon
        ? `Nakit rezervi ${fmtEur(Math.max(0, cashReserveEur - compoundShock.compound.minimumCashEur))} altına inerse kredi limiti zorlanır`
        : `Nakit + kredi limiti ${compoundShock.compound.survivalDays}. günde sıfırlanır`,
      mitigationTr:
        `En az ${fmtEur(Math.round(compoundShock.compound.peakDailyBurnEur * 30 + drydockEmergencyCostEur))} tutarında kullanılmamış rotatif kredi hattı ve yedek kiralık gemi opsiyon sözleşmesi bağlayın.`,
      evidenceEngineLabelTr: 'Bileşik Şok ve Nakit Dayanma Motoru',
      keyMetrics: [
        {
          labelTr: 'Nakit Dayanma',
          value: compoundShock.compound.survivesHorizon
            ? '180+ Gün (Dayanıyor)'
            : `${compoundShock.compound.survivalDays} Gün`,
        },
        { labelTr: 'Bileşik Kriz Etkisi', value: fmtEur(shockImpactEur) },
        { labelTr: 'Tepe Günlük Yanma', value: fmtEur(compoundShock.compound.peakDailyBurnEur) },
      ],
    },
    {
      id: 'rt-price-war',
      domain: 'competitor_price_war',
      severity: severityFromImpact(seasonalPriceWarLossEur, Math.abs(seasonalPriceWarLossEur) >= 220_000),
      titleTr: `${rivalName} %22 Fiyat Kırarsa Sezonluk Kârın Önemli Kısmı Silinir`,
      argumentTr:
        `Koridordaki ana rakip (${rivalName}) tek yön tarifeyi ${rivalBaselineFare} € düzeyinden ${rivalAggressiveCutFare} € seviyesine çekerse ` +
        `oyun teorisi dengesine göre en iyi yanıt fiyatımız ${priceWar.bestResponsePriceEur.toFixed(1)} € (${priceWar.actionTr}) olmaktadır. ` +
        `Fiyatı sabit tutmak günlük kârı ${fmtEur(priceWar.holdPriceProfitEur)} düzeyine, tam eşlemek ise ${fmtEur(priceWar.matchPriceProfitEur)} düzeyine düşürür; ` +
        `optimal tepkide bile sezonluk marj kaybı ${fmtEur(seasonalPriceWarLossEur)} tutarındadır.`,
      quantifiedImpactEur: seasonalPriceWarLossEur,
      failureTriggerTr: `Rakip bilet fiyatı <= ${rivalAggressiveCutFare} € ve agresif frekans artışı`,
      mitigationTr:
        'Doğrudan web + erken rezervasyon + kapıda vize/transfer paketleriyle fiyat rekabetini pakete taşıyın; çıplak bilet indirimine yalnız düşük talep saatlerinde gidin.',
      evidenceEngineLabelTr: 'Oyun Teorisi ve Nash Fiyat Dengesi Motoru',
      keyMetrics: [
        { labelTr: 'Rakip Şok Fiyatı', value: `${rivalAggressiveCutFare} €` },
        { labelTr: 'Optimal Yanıtımız', value: `${priceWar.bestResponsePriceEur.toFixed(1)} € (${priceWar.actionTr})` },
        { labelTr: 'Sezonluk Marj Erozyonu', value: fmtEur(seasonalPriceWarLossEur) },
      ],
    },
    {
      id: 'rt-weather-ukc',
      domain: 'weather_ukc_operability',
      severity: severityFromImpact(weatherCancelLossEur, ukcCritical || stressedCancelledDays >= 26),
      titleTr: ukcCritical
        ? 'Sığ Kanal UKC Payı ve Sert Meltem İptalleri Sefer Sürekliliğini Tehdit Ediyor'
        : 'Sert Meltem / Fırtına İptal Günleri Sabit Giderleri Ölü Kapasiteye Çeviriyor',
      argumentTr:
        `Stresli rüzgâr rejiminde (${mcStressInput.windWeibullScaleKnots.toFixed(1)} kn ölçek, sınır ${maxOpWindKnots} kn) yılda ortalama ` +
        `${stressedCancelledDays} sefer günü iptale düşüyor ve iptal günlerinde gelir sıfırlanırken günlük ${fmtEur(fixedCostPerDay)} sabit gider devam ediyor ` +
        `(toplam etki ${fmtEur(weatherCancelLossEur)}). Ayrıca hattın en sığ noktasındaki net omurga altı açıklığı ` +
        `${safety.effectiveUkcMeters} m (gerekli min. ${safety.requiredMinUkcMeters} m, çökme ${safety.squatMeters} m) olup sert gelgit/dalga bindirmesinde hız düşümü zorunlu hale gelir.`,
      quantifiedImpactEur: weatherCancelLossEur,
      failureTriggerTr: `Sürekli rüzgâr >= ${maxOpWindKnots} kn veya dalga > ${safety.maxWaveLimitMeters} m`,
      mitigationTr:
        'Kuzeyli sert havalarda rüzgâr altı yedek yanaşma liman protokolü imzalayın, sefer saatlerini sabah sakin deniz penceresine (07:30–11:00) kaydırın ve sığ geçişlerde hızı 22 kn ile sınırlayın.',
      evidenceEngineLabelTr: 'Hidrodinamik UKC ve Hava Operasyon Modeli',
      keyMetrics: [
        { labelTr: 'Stresli İptal Günü', value: `${stressedCancelledDays} gün/yıl` },
        { labelTr: 'Net UKC / Sınır', value: `${safety.effectiveUkcMeters} m / ${safety.requiredMinUkcMeters} m` },
        { labelTr: 'Hava Kaynaklı Kayıp', value: fmtEur(weatherCancelLossEur) },
      ],
    },
    {
      id: 'rt-capex-breakeven',
      domain: 'capex_breakeven_fragility',
      severity: severityFromImpact(ebitdaErosionEur, stressedPaybackYears > 7.5 || loadBufferPct < 15),
      titleTr: 'Yatırım Geri Dönüşü ve Maliyet Enflasyonu Başabaş Tamponunu Daraltıyor',
      argumentTr:
        `Planlanan gelir %18 gerileyip işletme/liman/klas giderleri %12 arttığında yıllık net işletme kârı (FAVÖK) ` +
        `${fmtEur(baseAnnualEbitdaEur)} seviyesinden ${fmtEur(stressedEbitdaEur)} seviyesine düşüyor (${fmtEur(ebitdaErosionEur)} daralma). ` +
        `Tahmini ${fmtEur(capexEur)} gemi yatırımının geri dönüş süresi ${stressedPaybackYears >= 99 ? 'karşılanamaz' : `${stressedPaybackYears} yıl`} düzeyine uzarken, ` +
        `başabaş doluluk (%${opt.breakevenLoadFactorPct}) ile planlanan doluluk (%${expectedLoadFactorPct}) arasındaki güvenlik payı hızla eriyor.`,
      quantifiedImpactEur: ebitdaErosionEur,
      failureTriggerTr: `Doluluk %${opt.breakevenLoadFactorPct} başabaş eşiğine yaklaşır veya giderler +%12 aşarsa`,
      mitigationTr:
        'Doğrudan satın alma yerine ilk 2 sezon performans opsiyonlu çıplak gemi kiralama (bareboat charter) modeliyle başlangıç sermaye riskini %65 düşürün.',
      evidenceEngineLabelTr: 'Sermaye Verimliliği ve Başabaş Duyarlılık Motoru',
      keyMetrics: [
        { labelTr: 'Stresli Yıllık FAVÖK', value: fmtEur(stressedEbitdaEur) },
        { labelTr: 'Stresli Geri Dönüş', value: stressedPaybackYears >= 99 ? 'Zararda' : `${stressedPaybackYears} Yıl` },
        { labelTr: 'Başabaş Tamponu', value: `${loadBufferPct >= 0 ? '+' : ''}${loadBufferPct} puan` },
      ],
    },
  ];

  // Şiddet ve parasal etkiye göre en sertten başlayarak 1..5 sırala
  const severityWeight: Record<RedTeamSeverity, number> = {
    Kritik: 3,
    Yüksek: 2,
    Orta: 1,
  };
  const sortedArgs = [...rawArgs].sort((a, b) => {
    const sw = severityWeight[b.severity] - severityWeight[a.severity];
    if (sw !== 0) return sw;
    return Math.abs(b.quantifiedImpactEur) - Math.abs(a.quantifiedImpactEur);
  });

  const counterArguments = sortedArgs.map((item, idx) => ({
    ...item,
    rank: (idx + 1) as 1 | 2 | 3 | 4 | 5,
  })) as [
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
    RedTeamCounterArgument,
  ];

  // Genel Dayanıklılık Skoru (0-100)
  let score = 88;
  if (!compoundShock.compound.survivesHorizon) score -= 28;
  else if (compoundShock.compound.minimumCashEur < cashReserveEur * 0.25) score -= 14;
  score -= Math.min(24, Math.round(monteCarloStressed.probabilityOfLoss * 40));
  if (ukcCritical) score -= 14;
  if (stressedPaybackYears > 8) score -= 12;
  if (Math.abs(seasonalPriceWarLossEur) > 250_000) score -= 10;
  const overallResilienceScore = clamp(score, 12, 95);

  const overallVerdictTr: RedTeamAssessmentResult['overallVerdictTr'] =
    overallResilienceScore < 48
      ? 'Yüksek Kırılganlık — Revizyon Şart'
      : overallResilienceScore < 72
        ? 'Koşullu Geçer — Koruma Kalkanı Gerekli'
        : 'Strese Dayanıklı Plan';

  const criticalCount = counterArguments.filter((a) => a.severity === 'Kritik').length;
  const executiveSummaryTr =
    `${corridorLabelTr} hattında (${vesselLabelTr}) yürütülen Kırmızı Takım stres analizinde ` +
    `${criticalCount} kritik kırılganlık tespit edildi. Genel dayanıklılık puanı ${overallResilienceScore}/100 (${overallVerdictTr}). ` +
    `En büyük tekil tehdit: ${counterArguments[0].titleTr} (${fmtEur(counterArguments[0].quantifiedImpactEur)}).`;

  return {
    corridorCode,
    corridorLabelTr,
    vesselLabelTr,
    generatedAtIso: new Date().toISOString(),
    seed,
    overallResilienceScore,
    overallVerdictTr,
    executiveSummaryTr,
    counterArguments,
    monteCarloBaseline,
    monteCarloStressed,
    compoundShock,
    priceWar,
    slotGame,
  };
}

/**
 * Verilen deniz hattı ve gemi yatırım planına karşı en sert 5 veri-destekli karşı-argümanı
 * deterministik risk, bileşik şok ve rekabet dengesi motorlarıyla senkron hesaplar.
 */
export function runRedTeamDevilsAdvocate(input: RedTeamPlanInput): RedTeamAssessmentResult {
  const ctx = prepareRedTeamContext(input);
  const monteCarloBaseline = runMonteCarloRisk(ctx.mcBaseInput);
  const monteCarloStressed = runMonteCarloRisk(ctx.mcStressInput);
  const compoundShock = runCompoundShock(ctx.compoundInput);
  const slotGame = solveSlotGame(ctx.ourOpProfile, ctx.rivalOpProfile, ctx.marketModel);
  const priceWar = respondToPriceCut(
    ctx.ourOpProfile,
    ctx.rivalOpProfile,
    ctx.marketModel,
    ctx.roundTrips,
    ctx.rivalSailingsCount,
    ctx.rivalAggressiveCutFare
  );
  return finalizeRedTeamAssessment(
    ctx,
    monteCarloBaseline,
    monteCarloStressed,
    compoundShock,
    slotGame,
    priceWar
  );
}

/**
 * Tarayıcı oturumlarında Monte Carlo, Compound Shock ve Nash oyun teorisi hesaplarını
 * Dedicated Web Worker havuzu üzerinden ana iş parçacığını bloklamadan yürütür.
 */
export async function runRedTeamDevilsAdvocateAsync(
  input: RedTeamPlanInput
): Promise<RedTeamAssessmentResult> {
  const ctx = prepareRedTeamContext(input);
  const [monteCarloBaseline, monteCarloStressed, compoundShock, slotGame, priceWar] =
    await Promise.all([
      runMonteCarloRiskWorker(ctx.mcBaseInput),
      runMonteCarloRiskWorker(ctx.mcStressInput),
      runCompoundShockWorker(ctx.compoundInput),
      solveSlotGameWorker(ctx.ourOpProfile, ctx.rivalOpProfile, ctx.marketModel),
      respondToPriceCutWorker(
        ctx.ourOpProfile,
        ctx.rivalOpProfile,
        ctx.marketModel,
        ctx.roundTrips,
        ctx.rivalSailingsCount,
        ctx.rivalAggressiveCutFare
      ),
    ]);
  return finalizeRedTeamAssessment(
    ctx,
    monteCarloBaseline,
    monteCarloStressed,
    compoundShock,
    slotGame,
    priceWar
  );
}
