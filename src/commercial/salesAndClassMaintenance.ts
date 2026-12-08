import type { ClassificationSocietyId, VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { pickLocaleText } from '../i18n/activeLocale';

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

const SIX_CHANNEL_SEEDS: ReadonlyArray<{
  id: SalesChannelAllocation['id'];
  channelName: { tr: string; en: string };
  sharePct: number;
  commissionAndFeePct: number;
  fareMultiplier: number;
  description: { tr: string; en: string };
}> = [
  {
    id: 'direct_web',
    channelName: {
      tr: '1. Doğrudan Web ve Mobil Satış',
      en: '1. Direct Web & Mobile Sales',
    },
    sharePct: 32,
    commissionAndFeePct: 1.8,
    fareMultiplier: 1.0,
    description: {
      tr: 'Şirket web sitesi ve mobil uygulaması; yalnızca sanal POS takas maliyeti.',
      en: 'Direct operator website and mobile app; payment gateway settlement fees only.',
    },
  },
  {
    id: 'b2b_tursab',
    channelName: {
      tr: '2. B2B TÜRSAB Seyahat Acenteleri',
      en: '2. B2B Regional Travel Agencies',
    },
    sharePct: 24,
    commissionAndFeePct: 13.5,
    fareMultiplier: 1.0,
    description: {
      tr: 'Kapıda vize ve konaklama paketli yetkili bölgesel seyahat acenteleri.',
      en: 'Authorized regional travel agencies bundling gate-visa and accommodation packages.',
    },
  },
  {
    id: 'global_ota',
    channelName: {
      tr: '3. Küresel Çevrimiçi Bilet Platformları',
      en: '3. Global Online Ticket Platforms (OTAs)',
    },
    sharePct: 18,
    commissionAndFeePct: 15.5,
    fareMultiplier: 1.04,
    description: {
      tr: 'Ferryhopper, Ferryscanner ve küresel dövizli yabancı turist kanalları.',
      en: 'Ferryhopper, Ferryscanner, and international multi-currency traveler channels.',
    },
  },
  {
    id: 'tour_cruise',
    channelName: {
      tr: '4. Tur Operatörü ve Kruvaziyer Grupları',
      en: '4. Tour Operators & Cruise Groups',
    },
    sharePct: 12,
    commissionAndFeePct: 18.0,
    fareMultiplier: 0.9,
    description: {
      tr: 'Sezonluk koltuk garantili grup tahsisi ve kıyı turu operatörleri.',
      en: 'Seasonal guaranteed-seat group allotments and shore excursion operators.',
    },
  },
  {
    id: 'corporate_fleet',
    channelName: {
      tr: '5. Kurumsal ve Filo Anlaşmaları',
      en: '5. Corporate & Fleet Agreements',
    },
    sharePct: 6,
    commissionAndFeePct: 5.0,
    fareMultiplier: 0.92,
    description: {
      tr: 'Yıllık kurumsal abonman, ada lojistik personeli ve resmi heyet geçişleri.',
      en: 'Annual corporate subscriptions, island logistics staff, and official delegation passages.',
    },
  },
  {
    id: 'port_box_office',
    channelName: {
      tr: '6. Liman Gişe ve Son Dakika Satışı',
      en: '6. Port Box Office & Walk-Up Sales',
    },
    sharePct: 8,
    commissionAndFeePct: 3.5,
    fareMultiplier: 1.14,
    description: {
      tr: 'İskele terminali gişesinde tavan tarifeli son dakika yolcu satışı.',
      en: 'Terminal box-office last-minute passenger sales at ceiling tariff.',
    },
  },
];

export const DEFAULT_SIX_CHANNELS: readonly SalesChannelAllocation[] = SIX_CHANNEL_SEEDS.map(
  (ch) => ({
    id: ch.id,
    get channelNameTr(): string {
      return pickLocaleText(ch.channelName);
    },
    sharePct: ch.sharePct,
    commissionAndFeePct: ch.commissionAndFeePct,
    fareMultiplier: ch.fareMultiplier,
    get descriptionTr(): string {
      return pickLocaleText(ch.description);
    },
  })
);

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
    get nameTr(): string {
      return pickLocaleText({ tr: 'Türk Loydu', en: 'Turk Loydu' });
    },
    feeFactor: 0.88,
    get hscBottomInspectionCycle(): string {
      return pickLocaleText({
        tr: 'Her 12 ayda bir karina / kızaklama muayenesi',
        en: 'Hull bottom / slipway inspection every 12 months',
      });
    },
    get dryDockIntervalTr(): string {
      return pickLocaleText({
        tr: 'Yüksek hızlı teknede yıllık kızak; 5 yıllık özel klas yenileme',
        en: 'Annual slipway for HSC; 5-year special class renewal survey',
      });
    },
    get waterjetRuleNoteTr(): string {
      return pickLocaleText({
        tr: 'Yerli tersane erişimiyle hızlı sörvey ve su jeti şaft/kovan kontrolü.',
        en: 'Rapid survey turnaround with domestic yard access and waterjet shaft/housing check.',
      });
    },
  },
  DNV: {
    id: 'DNV',
    nameTr: 'DNV Maritime',
    feeFactor: 1.14,
    get hscBottomInspectionCycle(): string {
      return pickLocaleText({
        tr: 'SOLAS Bölüm X yıllık karina ve yapısal yorulma kontrolü',
        en: 'SOLAS Chapter X annual hull bottom and structural fatigue inspection',
      });
    },
    get dryDockIntervalTr(): string {
      return pickLocaleText({
        tr: 'Her yıl kızaklama + 5 yılda bir kapsamlı su jeti söküm sörveyi',
        en: 'Annual slipway + 5-year full waterjet disassembly survey',
      });
    },
    get waterjetRuleNoteTr(): string {
      return pickLocaleText({
        tr: 'Alüminyum gövde kaynak yorulma taraması ve yüksek devir titreşim izleme.',
        en: 'Aluminum hull weld fatigue screening and high-RPM vibration monitoring.',
      });
    },
  },
  BUREAU_VERITAS: {
    id: 'BUREAU_VERITAS',
    nameTr: 'Bureau Veritas (BV)',
    feeFactor: 1.06,
    get hscBottomInspectionCycle(): string {
      return pickLocaleText({
        tr: 'Yıllık HSC Emniyet Belgesi ve su altı karina denetimi',
        en: 'Annual HSC Safety Certificate and underwater hull survey',
      });
    },
    get dryDockIntervalTr(): string {
      return pickLocaleText({
        tr: '2.5 yıl ara havuz / HSC için yıllık kızak sörveyi',
        en: '2.5-year intermediate docking / annual slipway survey for HSC',
      });
    },
    get waterjetRuleNoteTr(): string {
      return pickLocaleText({
        tr: 'Su jeti impeller boşluk toleransı ve yangın yalıtım sörveyi.',
        en: 'Waterjet impeller clearance tolerance and fire insulation survey.',
      });
    },
  },
  LLOYDS_REGISTER: {
    id: 'LLOYDS_REGISTER',
    nameTr: "Lloyd's Register (LR)",
    feeFactor: 1.12,
    get hscBottomInspectionCycle(): string {
      return pickLocaleText({
        tr: 'Yıllık HSC sörveyi ve şaft/su jeti sızdırmazlık testi',
        en: 'Annual HSC survey and shaft/waterjet seal pressure test',
      });
    },
    get dryDockIntervalTr(): string {
      return pickLocaleText({
        tr: 'Yıllık kızaklama + 5 yıllık özel sörvey döngüsü',
        en: 'Annual slipway + 5-year special survey cycle',
      });
    },
    get waterjetRuleNoteTr(): string {
      return pickLocaleText({
        tr: 'Yüksek güçlü ana makine TBO kayıt denetimi ve acil duruş testleri.',
        en: 'High-output main engine TBO log audit and crash-stop trials.',
      });
    },
  },
  RINA: {
    id: 'RINA',
    nameTr: 'RINA Services',
    feeFactor: 1.04,
    get hscBottomInspectionCycle(): string {
      return pickLocaleText({
        tr: 'Akdeniz yolcu/HSC standardında yıllık karina ve MES testi',
        en: 'Mediterranean passenger/HSC standard annual hull and MES test',
      });
    },
    get dryDockIntervalTr(): string {
      return pickLocaleText({
        tr: 'Yıllık karina muayenesi; 30 ayda bir kapsamlı havuzlama',
        en: 'Annual hull survey; comprehensive dry-docking every 30 months',
      });
    },
    get waterjetRuleNoteTr(): string {
      return pickLocaleText({
        tr: 'Hızlı katamaran tahliye kızakları (MES) ve su jeti hidrolik aktüatör kontrolü.',
        en: 'Fast catamaran Marine Evacuation System (MES) and waterjet hydraulic actuator check.',
      });
    },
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
      scenarioLabelTr: pickLocaleText({
        tr: 'Gemi Seçilmedi (UNCONFIGURED_NO_VESSEL)',
        en: 'No Vessel Selected (UNCONFIGURED_NO_VESSEL)',
      }),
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
      ? pickLocaleText({
          tr: 'İyimser (Planlı Koruyucu Bakım)',
          en: 'Optimistic (Preventive Maintenance)',
        })
      : params.scenario === 'conservative_overhaul'
        ? pickLocaleText({
            tr: 'Muhafazakâr (Ağır Makine/Su Jeti Revizyon Paylı)',
            en: 'Conservative (Heavy Engine & Waterjet Overhaul Reserve)',
          })
        : pickLocaleText({
            tr: 'Baz Plan (Standart Yıllık Sörvey & Havuzlama)',
            en: 'Baseline Plan (Standard Annual Survey & Dry-Docking)',
          });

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
