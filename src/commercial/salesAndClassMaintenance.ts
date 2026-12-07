import type { ClassificationSocietyId, VerifiedImoVessel } from '../data/imoVesselsRegistry';

export interface SalesChannelAllocation {
  id:
    | 'direct_web'
    | 'b2b_tursab'
    | 'global_ota'
    | 'tour_cruise'
    | 'corporate_fleet'
    | 'port_box_office';
  channelNameTr: string;
  sharePct: number;
  commissionAndFeePct: number;
  fareMultiplier: number; // Baz bilete göre çarpan (örn. gişe 1.12, tur blok 0.88)
  descriptionTr: string;
}

export interface SalesChannelBreakdownRow extends SalesChannelAllocation {
  annualPassengers: number;
  grossTicketEur: number;
  netYieldPerTicketEur: number;
  annualGrossRevenueEur: number;
  annualCommissionCostEur: number;
  annualNetRevenueEur: number;
}

export interface SixChannelCommercialSummary {
  operatingDaysPerYear: number;
  totalAnnualPassengers: number;
  weightedNetTicketYieldEur: number;
  annualGrossTicketRevenueEur: number;
  annualAncillaryDutyFreeEur: number;
  annualChannelCommissionEur: number;
  annualTotalNetRevenueEur: number;
  channels: SalesChannelBreakdownRow[];
}

export const DEFAULT_SIX_CHANNELS: readonly SalesChannelAllocation[] = [
  {
    id: 'direct_web',
    channelNameTr: '1. Doğrudan Web ve Mobil Satış',
    sharePct: 32,
    commissionAndFeePct: 1.8,
    fareMultiplier: 1.0,
    descriptionTr: 'Şirket web sitesi ve mobil uygulaması; yalnızca sanal POS takas maliyeti.',
  },
  {
    id: 'b2b_tursab',
    channelNameTr: '2. B2B TÜRSAB Seyahat Acenteleri',
    sharePct: 24,
    commissionAndFeePct: 13.5,
    fareMultiplier: 1.0,
    descriptionTr: 'Kapıda vize ve konaklama paketli yetkili bölgesel seyahat acenteleri.',
  },
  {
    id: 'global_ota',
    channelNameTr: '3. Küresel Çevrimiçi Bilet Platformları',
    sharePct: 18,
    commissionAndFeePct: 15.5,
    fareMultiplier: 1.04,
    descriptionTr: 'Ferryhopper, Ferryscanner ve küresel dövizli yabancı turist kanalları.',
  },
  {
    id: 'tour_cruise',
    channelNameTr: '4. Tur Operatörü ve Kruvaziyer Grupları',
    sharePct: 12,
    commissionAndFeePct: 18.0,
    fareMultiplier: 0.9,
    descriptionTr: 'Sezonluk koltuk garantili grup tahsisi ve kıyı turu operatörleri.',
  },
  {
    id: 'corporate_fleet',
    channelNameTr: '5. Kurumsal ve Filo Anlaşmaları',
    sharePct: 6,
    commissionAndFeePct: 5.0,
    fareMultiplier: 0.92,
    descriptionTr: 'Yıllık kurumsal abonman, ada lojistik personeli ve resmi heyet geçişleri.',
  },
  {
    id: 'port_box_office',
    channelNameTr: '6. Liman Gişe ve Son Dakika Satışı',
    sharePct: 8,
    commissionAndFeePct: 3.5,
    fareMultiplier: 1.14,
    descriptionTr: 'İskele terminali gişesinde tavan tarifeli son dakika yolcu satışı.',
  },
];

export function evaluateSixChannelCommercialModel(params: {
  baseOneWayFareEur: number;
  dailyRoundTrips: number;
  vesselPaxCapacity: number;
  expectedLoadFactorPct: number;
  operatingDaysPerYear?: number;
  channels?: readonly SalesChannelAllocation[];
}): SixChannelCommercialSummary {
  const operatingDaysPerYear = params.operatingDaysPerYear ?? 215;
  const channels = params.channels ?? DEFAULT_SIX_CHANNELS;
  const loadRatio = Math.max(0.1, Math.min(0.98, params.expectedLoadFactorPct / 100));
  const dailyPassengers = Math.round(
    params.vesselPaxCapacity * 2 * params.dailyRoundTrips * loadRatio
  );
  const totalAnnualPassengers = dailyPassengers * operatingDaysPerYear;

  let annualGrossTicketRevenueEur = 0;
  let annualChannelCommissionEur = 0;
  let annualNetTicketRevenueEur = 0;

  const rows: SalesChannelBreakdownRow[] = channels.map((ch) => {
    const annualPassengers = Math.round(totalAnnualPassengers * (ch.sharePct / 100));
    const grossTicketEur = Number((params.baseOneWayFareEur * ch.fareMultiplier).toFixed(2));
    const netYieldPerTicketEur = Number(
      (grossTicketEur * (1 - ch.commissionAndFeePct / 100)).toFixed(2)
    );
    const annualGrossRevenueEur = Math.round(annualPassengers * grossTicketEur);
    const annualCommissionCostEur = Math.round(
      annualGrossRevenueEur * (ch.commissionAndFeePct / 100)
    );
    const annualNetRevenueEur = annualGrossRevenueEur - annualCommissionCostEur;

    annualGrossTicketRevenueEur += annualGrossRevenueEur;
    annualChannelCommissionEur += annualCommissionCostEur;
    annualNetTicketRevenueEur += annualNetRevenueEur;

    return {
      ...ch,
      annualPassengers,
      grossTicketEur,
      netYieldPerTicketEur,
      annualGrossRevenueEur,
      annualCommissionCostEur,
      annualNetRevenueEur,
    };
  });

  // Gümrüksüz mağaza (Duty-Free), büfe ikram ve fazla bagaj yan geliri (yolcu başı ~3.40 €)
  const annualAncillaryDutyFreeEur = Math.round(totalAnnualPassengers * 3.4);
  const annualTotalNetRevenueEur = annualNetTicketRevenueEur + annualAncillaryDutyFreeEur;
  const weightedNetTicketYieldEur =
    totalAnnualPassengers > 0
      ? Number((annualNetTicketRevenueEur / totalAnnualPassengers).toFixed(2))
      : params.baseOneWayFareEur;

  return {
    operatingDaysPerYear,
    totalAnnualPassengers,
    weightedNetTicketYieldEur,
    annualGrossTicketRevenueEur,
    annualAncillaryDutyFreeEur,
    annualChannelCommissionEur,
    annualTotalNetRevenueEur,
    channels: rows,
  };
}

export type MaintenanceScenarioId = 'optimistic' | 'baseline' | 'conservative_overhaul';

export interface ClassSocietyRuleProfile {
  id: ClassificationSocietyId;
  nameTr: string;
  feeFactor: number;
  hscBottomInspectionCycle: string;
  dryDockIntervalTr: string;
  waterjetRuleNoteTr: string;
}

export const FIVE_CLASS_SOCIETIES: Record<ClassificationSocietyId, ClassSocietyRuleProfile> = {
  TURK_LOYDU: {
    id: 'TURK_LOYDU',
    nameTr: 'Türk Loydu',
    feeFactor: 0.88,
    hscBottomInspectionCycle: 'Her 12 ayda bir karina / kızaklama muayenesi',
    dryDockIntervalTr: 'Yüksek hızlı teknede yıllık kızak; 5 yıllık özel klas yenileme',
    waterjetRuleNoteTr: 'Yerli tersane erişimiyle hızlı sörvey ve su jeti şaft/kovan kontrolü.',
  },
  DNV: {
    id: 'DNV',
    nameTr: 'DNV Maritime',
    feeFactor: 1.14,
    hscBottomInspectionCycle: 'SOLAS Bölüm X yıllık karina ve yapısal yorulma kontrolü',
    dryDockIntervalTr: 'Her yıl kızaklama + 5 yılda bir kapsamlı su jeti söküm sörveyi',
    waterjetRuleNoteTr: 'Alüminyum gövde kaynak yorulma taraması ve yüksek devir titreşim izleme.',
  },
  BUREAU_VERITAS: {
    id: 'BUREAU_VERITAS',
    nameTr: 'Bureau Veritas (BV)',
    feeFactor: 1.06,
    hscBottomInspectionCycle: 'Yıllık HSC Emniyet Belgesi ve su altı karina denetimi',
    dryDockIntervalTr: '2.5 yıl ara havuz / HSC için yıllık kızak sörveyi',
    waterjetRuleNoteTr: 'Su jeti impeller boşluk toleransı ve yangın yalıtım sörveyi.',
  },
  LLOYDS_REGISTER: {
    id: 'LLOYDS_REGISTER',
    nameTr: "Lloyd's Register (LR)",
    feeFactor: 1.12,
    hscBottomInspectionCycle: 'Yıllık HSC sörveyi ve şaft/su jeti sızdırmazlık testi',
    dryDockIntervalTr: 'Yıllık kızaklama + 5 yıllık özel sörvey döngüsü',
    waterjetRuleNoteTr: 'Yüksek güçlü ana makine TBO kayıt denetimi ve acil duruş testleri.',
  },
  RINA: {
    id: 'RINA',
    nameTr: 'RINA Services',
    feeFactor: 1.04,
    hscBottomInspectionCycle: 'Akdeniz yolcu/HSC standardında yıllık karina ve MES testi',
    dryDockIntervalTr: 'Yıllık karina muayenesi; 30 ayda bir kapsamlı havuzlama',
    waterjetRuleNoteTr: 'Hızlı katamaran tahliye kızakları (MES) ve su jeti hidrolik aktüatör kontrolü.',
  },
};

export interface AnnualMaintenanceBreakdown {
  society: ClassSocietyRuleProfile;
  scenario: MaintenanceScenarioId;
  scenarioLabelTr: string;
  annualClassSurveyEur: number;
  annualDryDockHullCoatingsEur: number;
  annualMainEngineOverhaulReserveEur: number;
  annualWaterjetPropulsionEur: number;
  annualSolasSafetyCertEur: number;
  totalAnnualMaintenanceEur: number;
}

export function evaluateClassAndMaintenanceCosts(params: {
  vessel: VerifiedImoVessel | null;
  societyId: ClassificationSocietyId;
  scenario: MaintenanceScenarioId;
  annualOperatingHours?: number;
}): AnnualMaintenanceBreakdown {
  const society = FIVE_CLASS_SOCIETIES[params.societyId];
  if (
    !params.vessel ||
    !params.vessel.hasVerifiedParticulars ||
    params.vessel.loaMeters <= 0
  ) {
    return {
      society,
      scenario: params.scenario,
      scenarioLabelTr: 'Gemi Seçilmedi (UNCONFIGURED_NO_VESSEL)',
      annualClassSurveyEur: 0,
      annualDryDockHullCoatingsEur: 0,
      annualMainEngineOverhaulReserveEur: 0,
      annualWaterjetPropulsionEur: 0,
      annualSolasSafetyCertEur: 0,
      totalAnnualMaintenanceEur: 0,
    };
  }
  const loa = params.vessel.loaMeters;
  const kw = params.vessel.mainEngineKw;
  const isCatamaran = params.vessel.hullType === 'catamaran_hsc';
  const opHours = params.annualOperatingHours ?? 1850;

  const scenarioMult =
    params.scenario === 'optimistic'
      ? 0.86
      : params.scenario === 'conservative_overhaul'
        ? 1.32
        : 1.0;

  const scenarioLabelTr =
    params.scenario === 'optimistic'
      ? 'İyimser (Planlı Koruyucu Bakım)'
      : params.scenario === 'conservative_overhaul'
        ? 'Muhafazakâr (Ağır Makine/Su Jeti Revizyon Paylı)'
        : 'Baz Plan (Standart Yıllık Sörvey & Havuzlama)';

  const sizeScale = Math.max(0.85, loa / 38.8);
  const powerScale = Math.max(0.8, kw / 3960);

  const annualClassSurveyEur = Math.round(18500 * sizeScale * society.feeFactor * scenarioMult);
  const annualDryDockHullCoatingsEur = Math.round(
    (isCatamaran ? 44000 : 68000) * sizeScale * scenarioMult
  );
  const annualMainEngineOverhaulReserveEur = Math.round(
    (opHours * 24.5 * powerScale) * scenarioMult
  );
  const annualWaterjetPropulsionEur = Math.round(
    (isCatamaran ? 31500 : 22000) * powerScale * scenarioMult
  );
  const annualSolasSafetyCertEur = Math.round(14200 * sizeScale * scenarioMult);

  const totalAnnualMaintenanceEur =
    annualClassSurveyEur +
    annualDryDockHullCoatingsEur +
    annualMainEngineOverhaulReserveEur +
    annualWaterjetPropulsionEur +
    annualSolasSafetyCertEur;

  return {
    society,
    scenario: params.scenario,
    scenarioLabelTr,
    annualClassSurveyEur,
    annualDryDockHullCoatingsEur,
    annualMainEngineOverhaulReserveEur,
    annualWaterjetPropulsionEur,
    annualSolasSafetyCertEur,
    totalAnnualMaintenanceEur,
  };
}
