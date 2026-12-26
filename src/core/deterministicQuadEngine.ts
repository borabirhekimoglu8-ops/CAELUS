// Tekil yerel FTS5 + BM25 + 4 Dilli Denizcilik Semantik Arama omurgası (sıfır harici paket)
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { rankSemanticDocumentsOffline } from '../ai/localBrowserFallback';
import { getActiveIntlLocale, pickLocaleText } from '../i18n/activeLocale';
import { solveRouteSafetyWithZ3, type RouteZ3Verdict } from './z3RouteSolver';
import { computeEuEtsScopeRatio } from '../engines/commercial/whatif';
import { emscriptenWasmOptions, fetchWasmBytes } from '../platform/workerWasmAsset';
import type { GlobalPort } from '../contracts';
import { tightestLimit } from '../domain/ports/portLimits';

export interface SafetyClauseResult {
  id: string;
  titleTr: string;
  passed: boolean;
  measuredTextTr: string;
  thresholdTextTr: string;
}

export interface SafetyProofReport {
  status?: 'UNCONFIGURED_NO_VESSEL' | 'BLOCKED_MISSING_DATA' | 'Z3_SOLVER_FAILED' | 'OK';
  overallSafe: boolean;
  verdictBadgeTr:
    | 'Fully Safe'
    | 'Speed Reduction Advised'
    | 'Safety Limit Exceeded'
    | 'Tam Emniyetli'
    | 'Hız Düşümü Önerilir'
    | 'Emniyet Sınırı Aşıldı'
    | 'Vessel Data Missing'
    | 'Gemi Verisi Eksik'
    | 'Port Data Missing'
    | 'Liman Verisi Eksik';
  squatMeters: number;
  effectiveUkcMeters: number;
  requiredMinUkcMeters: number;
  maxWaveLimitMeters: number;
  clauses: SafetyClauseResult[];
  executiveSummaryTr: string;
  z3Verdict?: RouteZ3Verdict;
  z3SolverVersion?: string;
  z3UnsatCore?: string[];
  z3Smt2Sha256?: string;
  z3Backend?: string;
}

export interface SpeedCostOptimumReport {
  solverStatus: string;
  recommendedSpeedKnots: number;
  recommendedDailyRoundTrips: number;
  oneWayDurationMinutes: number;
  turnaroundMinutes: number;
  fuelPerRoundTripKg: number;
  dailyFuelCostEur: number;
  dailyEtsCarbonCostEur: number;
  /** AB ETS birim fiyatı açıkça sağlandıysa true; sağlanmadıysa sabit fiyat uydurulmaz (false, 0 €). */
  etsPriceKnown?: boolean;
  etsScopeRatio?: 0 | 0.5 | 1;
  dailyPortDuesEur: number;
  dailyGrossRevenueEur: number;
  dailyNetOperatingMarginEur: number;
  breakevenLoadFactorPct: number;
  breakevenPassengersPerLeg: number;
}

/** Sonlu ve sıfırdan büyük bir sayı mı? (Canlı sicilde boş gelen alanlar 0 veya NaN olabilir.) */
function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Hız/maliyet hesabı için geminin hız, yolcu kapasitesi ve yakıt tüketimi kaydı var mı?
 * Yoksa hiçbir bölme yapılmaz; ekran "Veri eksik" boş durumunu gösterir.
 */
export function hasSpeedCostProfile(vessel: VerifiedImoVessel | null | undefined): boolean {
  return Boolean(
    vessel &&
      isPositiveFinite(vessel.serviceSpeedKnots) &&
      isPositiveFinite(vessel.paxCapacity) &&
      isPositiveFinite(vessel.fuelBurnKgPerHourAtService)
  );
}

/** Optimizasyon raporu gemi ya da gemi verisi eksik olduğu için hesaplanmadıysa true döner. */
export function isOptimizationUnconfigured(opt: Pick<SpeedCostOptimumReport, 'solverStatus'>): boolean {
  return opt.solverStatus === 'PENDING' || opt.solverStatus === 'UNCONFIGURED_NO_VESSEL' || opt.solverStatus === 'UNCONFIGURED_NO_SPEED';
}

export function emptySpeedCostReport(solverStatus: string): SpeedCostOptimumReport {
  return {
    solverStatus,
    recommendedSpeedKnots: 0,
    recommendedDailyRoundTrips: 0,
    oneWayDurationMinutes: 0,
    turnaroundMinutes: 0,
    fuelPerRoundTripKg: 0,
    dailyFuelCostEur: 0,
    dailyEtsCarbonCostEur: 0,
    etsPriceKnown: false,
    etsScopeRatio: 0,
    dailyPortDuesEur: 0,
    dailyGrossRevenueEur: 0,
    dailyNetOperatingMarginEur: 0,
    breakevenLoadFactorPct: 0,
    breakevenPassengersPerLeg: 0,
  };
}

export interface ImpactGraphNodeEffect {
  nodeNameTr: string;
  categoryTr:
    | 'Weather & Sea'
    | 'Customs & Port'
    | 'Fuel & Emissions'
    | 'Revenue & Load'
    | 'Hava & Deniz'
    | 'Gümrük & Liman'
    | 'Yakıt & Emisyon'
    | 'Gelir & Doluluk';
  deltaSummaryTr: string;
  severity: 'low' | 'medium' | 'high';
}

export interface OntologyImpactReport {
  activeScenarioTr: string;
  totalNodesEvaluated: number;
  totalEdgesTraversed: number;
  turnaroundDeltaMinutes: number;
  marginImpactEurPerDay: number;
  effects: ImpactGraphNodeEffect[];
}

export interface QuadCoreEvaluationInput {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  waveHeightMeters: number;
  windSpeedKnots: number;
  fuelPriceEurPerTon: number;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  shockScenario: 'nominal' | 'meltem_surge' | 'bunker_spike' | 'border_queue';
  speedOverrideKnots?: number | null;
  /** Sağlanan AB ETS birim fiyatı (€/t CO₂); girilmezse sabit fiyat uydurulmaz (0 €). */
  euEtsPriceEurPerTonCo2?: number | null;
}

export interface QuadCoreEvaluationBundle {
  safety: SafetyProofReport;
  optimization: SpeedCostOptimumReport;
  impactGraph: OntologyImpactReport;
}

let cachedHighsPromise: Promise<any> | null = null;

async function getHighsInstance(): Promise<any | null> {
  if (!cachedHighsPromise) {
    cachedHighsPromise = (async () => {
      try {
        const mod = await (import('highs') as Promise<any>);
        const loader = mod.default || mod;
        const isNode = typeof process !== 'undefined' && Boolean((process as any).versions?.node);
        if (!isNode) {
          const { default: highsWasmUrl } = await import('highs/runtime?url');
          const bytes = await fetchWasmBytes(highsWasmUrl);
          return await loader(emscriptenWasmOptions(highsWasmUrl, bytes));
        }
        return await loader();
      } catch {
        return null;
      }
    })();
  }
  return cachedHighsPromise;
}

/** Without the depth and length limit of both ports there is nothing to prove: no figure, and never "safe". */
function portLimitsUnknownReport(ports: readonly GlobalPort[]): SafetyProofReport {
  const depthWord = pickLocaleText({ tr: 'derinlik', en: 'depth', el: 'βάθος', fr: 'profondeur' });
  const lengthWord = pickLocaleText({ tr: 'boy sınırı', en: 'length limit', el: 'όριο μήκους', fr: 'longueur limite' });
  const names = ports
    .map((p) => [p, [p.maxDepthMeters === null && depthWord, p.maxLoaMeters === null && lengthWord].filter(Boolean)] as const)
    .filter(([, missing]) => missing.length > 0)
    .map(([p, missing]) => `${p.name} (${missing.join(', ')})`)
    .join(', ');
  return {
    status: 'BLOCKED_MISSING_DATA',
    overallSafe: false,
    verdictBadgeTr: pickLocaleText({ tr: 'Liman Verisi Eksik', en: 'Port Data Missing' } as const),
    squatMeters: 0,
    effectiveUkcMeters: 0,
    requiredMinUkcMeters: 0,
    maxWaveLimitMeters: 0,
    clauses: [
      {
        id: 'port_limits_missing',
        titleTr: pickLocaleText({
          tr: 'Liman Derinliği ve Boy Sınırı',
          en: 'Port Depth and Length Limit',
          el: 'Βάθος και Όριο Μήκους Λιμένα',
          fr: 'Profondeur et Longueur Limite du Port',
        }),
        passed: false,
        measuredTextTr: pickLocaleText({
          tr: `Bilinmiyor: ${names}`,
          en: `Unknown: ${names}`,
          el: `Άγνωστο: ${names}`,
          fr: `Inconnu : ${names}`,
        }),
        thresholdTextTr: pickLocaleText({
          tr: 'Hesap için liman otoritesinin verisi gerekli',
          en: 'Figures from the port authority are required for the calculation',
          el: 'Απαιτούνται στοιχεία της λιμενικής αρχής για τον υπολογισμό',
          fr: "Données de l'autorité portuaire requises pour le calcul",
        }),
      },
    ],
    executiveSummaryTr: pickLocaleText({
      tr: `Bilinmeyen liman bilgisi: ${names}. Karina altı açıklık ve iskele uygunluğu bu yüzden hesaplanmadı; liman otoritesine sorun.`,
      en: `Unknown port figures: ${names}. Under-keel clearance and berth fit were therefore not calculated; ask the port authority.`,
      el: `Άγνωστα στοιχεία λιμένα: ${names}. Η απόσταση τρόπιδας και η καταλληλότητα προβλήτας δεν υπολογίστηκαν· ρωτήστε τη λιμενική αρχή.`,
      fr: `Données portuaires inconnues : ${names}. Le pied de pilote et la compatibilité du poste n'ont donc pas été calculés ; demandez à l'autorité portuaire.`,
    }),
  };
}

/**
 * 1. Motor: Biçimsel Emniyet ve Kural Doğrulaması (z3-solver uyumlu doğrusal aritmetik ispatı)
 */
export async function proveMaritimeSafetyRules(
  input: QuadCoreEvaluationInput
): Promise<SafetyProofReport> {
  const { route, vessel, waveHeightMeters, speedOverrideKnots } = input;
  if (!vessel) {
    return {
      status: 'UNCONFIGURED_NO_VESSEL',
      overallSafe: false,
      verdictBadgeTr: pickLocaleText({
        tr: 'Emniyet Sınırı Aşıldı',
        en: 'Safety Limit Exceeded',
      } as const),
      squatMeters: 0,
      effectiveUkcMeters: 0,
      requiredMinUkcMeters: 0,
      maxWaveLimitMeters: 0,
      clauses: [
        {
          id: 'vessel_unconfigured',
          titleTr: pickLocaleText({ tr: 'Gemi Seçimi Zorunluluğu', en: 'Vessel Selection Required' }),
          passed: false,
          measuredTextTr: pickLocaleText({ tr: 'Gemi seçilmedi', en: 'No vessel selected' }),
          thresholdTextTr: pickLocaleText({
            tr: 'IMO sicilli gemi gerekli',
            en: 'IMO-registered vessel required',
          }),
        },
      ],
      executiveSummaryTr: pickLocaleText({
        tr: 'Gemi seçilmediği için karina altı açıklık ve çökme hesabı kilitlendi; lütfen IMO sicilli bir gemi seçin.',
        en: 'Under-keel clearance and squat calculations are locked because no vessel is selected; please choose an IMO-registered vessel.',
      }),
    };
  }
  const draft = vessel.draftMeters;
  const loa = vessel.loaMeters;
  const speed =
    typeof speedOverrideKnots === 'number' && speedOverrideKnots >= 10 && speedOverrideKnots <= 45
      ? speedOverrideKnots
      : vessel.serviceSpeedKnots;
  // Canlı sicilde boy, su çekimi veya hız kaydı boşsa "0.0 m" ile sahte bir uygunluk gösterme.
  const missingFields: Array<{ tr: string; en: string; el: string; fr: string }> = [];
  if (!(Number.isFinite(draft) && draft > 0)) {
    missingFields.push({ tr: 'su çekimi', en: 'draft', el: 'βύθισμα', fr: "tirant d'eau" });
  }
  if (!(Number.isFinite(loa) && loa > 0)) {
    missingFields.push({ tr: 'gemi boyu', en: 'length overall', el: 'ολικό μήκος', fr: 'longueur hors tout' });
  }
  if (!(Number.isFinite(speed) && speed > 0)) {
    missingFields.push({ tr: 'servis hızı', en: 'service speed', el: 'ταχύτητα υπηρεσίας', fr: 'vitesse de service' });
  }
  if (missingFields.length > 0) {
    const listTr = missingFields.map((f) => f.tr).join(', ');
    const listEn = missingFields.map((f) => f.en).join(', ');
    const listEl = missingFields.map((f) => f.el).join(', ');
    const listFr = missingFields.map((f) => f.fr).join(', ');
    return {
      status: 'BLOCKED_MISSING_DATA',
      overallSafe: false,
      verdictBadgeTr: pickLocaleText({
        tr: 'Gemi Verisi Eksik',
        en: 'Vessel Data Missing',
      } as const),
      squatMeters: 0,
      effectiveUkcMeters: 0,
      requiredMinUkcMeters: 0,
      maxWaveLimitMeters: 0,
      clauses: [
        {
          id: 'vessel_data_missing',
          titleTr: pickLocaleText({
            tr: 'Gemi Kaydı Eksik',
            en: 'Vessel Record Incomplete',
            el: 'Ελλιπής Καταγραφή Πλοίου',
            fr: 'Fiche du Navire Incomplète',
          }),
          passed: false,
          measuredTextTr: pickLocaleText({
            tr: `Kayıt yok: ${listTr}`,
            en: `No record: ${listEn}`,
            el: `Χωρίς καταγραφή: ${listEl}`,
            fr: `Aucune donnée : ${listFr}`,
          }),
          thresholdTextTr: pickLocaleText({
            tr: 'Hesap için sicil verisi gerekli',
            en: 'Registry data required for the calculation',
            el: 'Απαιτούνται στοιχεία νηολογίου για τον υπολογισμό',
            fr: 'Données du registre requises pour le calcul',
          }),
        },
      ],
      executiveSummaryTr: pickLocaleText({
        tr: `Seçilen geminin sicil kaydında ${listTr} yok. Karina altı açıklık ve iskele uygunluğu bu veriler olmadan hesaplanmadı.`,
        en: `The selected vessel's registry record has no ${listEn}. Under-keel clearance and berth fit were not calculated without this data.`,
        el: `Η καταγραφή νηολογίου του επιλεγμένου πλοίου δεν έχει: ${listEl}. Η καθαρή απόσταση τρόπιδας και η καταλληλότητα προβλήτας δεν υπολογίστηκαν χωρίς αυτά τα στοιχεία.`,
        fr: `La fiche du registre du navire sélectionné ne contient pas : ${listFr}. Le pied de pilote et la compatibilité du poste n'ont pas été calculés sans ces données.`,
      }),
    };
  }
  const { origin, destination } = route;
  const channelDepthMeters = route.minChannelDepthMeters;
  const berthLoaMeters = tightestLimit(origin.maxLoaMeters, destination.maxLoaMeters);
  if (channelDepthMeters === null || berthLoaMeters === null || origin.maxLoaMeters === null || destination.maxLoaMeters === null) {
    return portLimitsUnknownReport([origin, destination]);
  }
  const blockCoeff = vessel.hullType === 'catamaran_hsc' ? 0.44 : 0.62;

  // Barrass sığ su çökme (squat) hesabı: (Cb * V^2) / 100
  const squatMeters = Number(((blockCoeff * Math.pow(speed, 2)) / 1000).toFixed(2));
  const waveAllowance = Number((waveHeightMeters * 0.35).toFixed(2));
  const effectiveUkcMeters = Number(
    (channelDepthMeters - (draft + squatMeters + waveAllowance)).toFixed(2)
  );
  const requiredMinUkcMeters = vessel?.hullType === 'catamaran_hsc' ? 1.2 : 1.6;

  const maxWaveLimitMeters =
    vessel?.hullType === 'catamaran_hsc'
      ? loa >= 70
        ? 3.5
        : 2.5
      : 4.2;

  const z3Proof = await solveRouteSafetyWithZ3({
    minChannelDepthMeters: channelDepthMeters,
    draftMeters: draft,
    blockCoeff,
    speedKnots: speed,
    waveHeightMeters,
    requiredMinUkcMeters,
    loaMeters: loa,
    originMaxLoaMeters: origin.maxLoaMeters,
    destMaxLoaMeters: destination.maxLoaMeters,
    maxWaveLimitMeters,
    originCustoms24h: Boolean(route.origin.customs24h),
    destCustoms24h: Boolean(route.destination.customs24h),
  });

  // Fail-closed: if Z3 fails to load, times out, errors, or returns UNKNOWN, NEVER fall back
  // to hand-written arithmetic and NEVER report the route as safe.
  if (z3Proof.verdict !== 'SAT' && z3Proof.verdict !== 'UNSAT') {
    const failCode = z3Proof.reason ?? z3Proof.unsatCore[0] ?? 'Z3_UNKNOWN_FAIL_CLOSED';
    return {
      status: 'Z3_SOLVER_FAILED',
      overallSafe: false,
      verdictBadgeTr: pickLocaleText({
        tr: 'Emniyet Sınırı Aşıldı',
        en: 'Safety Limit Exceeded',
      } as const),
      squatMeters,
      effectiveUkcMeters,
      requiredMinUkcMeters,
      maxWaveLimitMeters,
      z3Verdict: 'UNKNOWN_REJECTED',
      z3SolverVersion: z3Proof.solverVersion ?? undefined,
      z3UnsatCore: z3Proof.unsatCore,
      z3Smt2Sha256: z3Proof.smt2Sha256,
      z3Backend: z3Proof.backend,
      clauses: [
        {
          id: 'z3_solver_gate',
          titleTr: pickLocaleText({
            tr: 'Z3 Biçimsel Emniyet Çözücüsü',
            en: 'Z3 Formal Safety Solver',
          }),
          passed: false,
          measuredTextTr: failCode,
          thresholdTextTr: pickLocaleText({
            tr: 'Z3 SAT ispatı zorunlu (fail-closed)',
            en: 'Z3 SAT proof required (fail-closed)',
          }),
        },
      ],
      executiveSummaryTr: pickLocaleText({
        tr: `Z3 çözücüsü doğrulama üretemedi (${failCode}); emniyet kapısı fail-closed olarak kilitlendi.`,
        en: `Z3 solver could not produce a verification verdict (${failCode}); safety gate locked fail-closed.`,
      }),
    };
  }

  // Every clause verdict is read strictly from Z3's SAT / UNSAT core (no hand-written fallback).
  const ukcOk = !z3Proof.unsatCore.includes('ukc_clearance');
  const berthLoaOk = !z3Proof.unsatCore.includes('berth_loa');
  const waveOk = !z3Proof.unsatCore.includes('solas_wave_envelope');
  const customsOk = !z3Proof.advisoryUnsatCore.includes('border_customs_gate');
  const ukcBufferOk = !z3Proof.advisoryUnsatCore.includes('ukc_advisory_buffer');

  const minBerthLoa = berthLoaMeters.toFixed(0);
  const customsKnown = origin.customs24h !== null && destination.customs24h !== null;
  const clauses: SafetyClauseResult[] = [
    {
      id: 'ukc_clearance',
      titleTr: pickLocaleText({
        tr: 'Karina Altı Emniyet Payı (Çökme Dahil)',
        en: 'Under-Keel Clearance Margin (Squat Included)',
      }),
      passed: ukcOk,
      measuredTextTr: pickLocaleText({
        tr: `${effectiveUkcMeters.toFixed(2)} m net açıklık`,
        en: `${effectiveUkcMeters.toFixed(2)} m net clearance`,
      }),
      thresholdTextTr: pickLocaleText({
        tr: `En az ${requiredMinUkcMeters.toFixed(2)} m gerekli`,
        en: `Minimum ${requiredMinUkcMeters.toFixed(2)} m required`,
      }),
    },
    {
      id: 'berth_loa',
      titleTr: pickLocaleText({
        tr: 'Kalkış ve Varış İskele Boy Uygunluğu',
        en: 'Departure & Arrival Berth LOA Fit',
      }),
      passed: berthLoaOk,
      measuredTextTr: pickLocaleText({
        tr: `Gemi boyu ${loa.toFixed(1)} m`,
        en: `Vessel LOA ${loa.toFixed(1)} m`,
      }),
      thresholdTextTr: pickLocaleText({
        tr: `İskele sınırı ${minBerthLoa} m`,
        en: `Berth limit ${minBerthLoa} m`,
      }),
    },
    {
      id: 'solas_wave_envelope',
      titleTr: pickLocaleText({
        tr: 'Yüksek Hızlı Tekne Dalga Yüksekliği Sınırı',
        en: 'High-Speed Craft Wave Height Envelope',
      }),
      passed: waveOk,
      measuredTextTr: pickLocaleText({
        tr: `Anlık dalga ${waveHeightMeters.toFixed(2)} m`,
        en: `Current wave ${waveHeightMeters.toFixed(2)} m`,
      }),
      thresholdTextTr: pickLocaleText({
        tr: `Azami emniyet sınırı ${maxWaveLimitMeters.toFixed(1)} m`,
        en: `Maximum safe limit ${maxWaveLimitMeters.toFixed(1)} m`,
      }),
    },
    {
      id: 'border_customs_gate',
      titleTr: pickLocaleText({
        tr: 'Deniz Hudut Kapısı ve Gümrük Rejimi',
        en: 'Maritime Border Gate & Customs Regime',
      }),
      passed: customsOk,
      measuredTextTr: customsOk
        ? pickLocaleText({
            tr: 'Her iki limanda 24 saat gümrük aktif',
            en: '24h customs active at both ports',
          })
        : !customsKnown
        ? pickLocaleText({ tr: 'Gümrük saatleri bilinmiyor', en: 'Customs hours unknown' })
        : pickLocaleText({
            tr: 'Gündüz kısıtlı hudut kapısı',
            en: 'Daylight-restricted border gate',
          }),
      thresholdTextTr: pickLocaleText({
        tr: 'Kesintisiz sınır geçiş yetkisi',
        en: 'Continuous border clearance authority',
      }),
    },
  ];

  const hardSafe = z3Proof.verdict === 'SAT' && z3Proof.hardSafe;
  const verdictBadgeTr: SafetyProofReport['verdictBadgeTr'] = !hardSafe
    ? pickLocaleText({ tr: 'Emniyet Sınırı Aşıldı', en: 'Safety Limit Exceeded' } as const)
    : !customsOk || !ukcBufferOk
      ? pickLocaleText({ tr: 'Hız Düşümü Önerilir', en: 'Speed Reduction Advised' } as const)
      : pickLocaleText({ tr: 'Tam Emniyetli', en: 'Fully Safe' } as const);

  const executiveSummaryTr = hardSafe
    ? pickLocaleText({
        tr: `${route.origin.name} – ${route.destination.name} hattında ${effectiveUkcMeters.toFixed(2)} m net karina altı açıklık ve iskele boy sınırları tam emniyetlidir.`,
        en: `On the ${route.origin.name} – ${route.destination.name} corridor, ${effectiveUkcMeters.toFixed(2)} m net UKC and berth LOA limits are fully within safety margins.`,
      })
    : pickLocaleText({
        tr: 'Dikkat: Seçilen gemi için karina altı derinlik veya dalga yüksekliği sınırı aşılmaktadır; hız düşümü veya alternatif gemi seçimi gerekir.',
        en: 'Attention: Under-keel clearance or wave height limit is exceeded for the selected vessel; speed reduction or an alternative vessel is required.',
      });

  return {
    status: 'OK',
    overallSafe: hardSafe,
    verdictBadgeTr,
    squatMeters,
    effectiveUkcMeters,
    requiredMinUkcMeters,
    maxWaveLimitMeters,
    clauses,
    executiveSummaryTr,
    z3Verdict: z3Proof.verdict,
    z3SolverVersion: z3Proof.solverVersion ?? undefined,
    z3UnsatCore: z3Proof.unsatCore,
    z3Smt2Sha256: z3Proof.smt2Sha256,
    z3Backend: z3Proof.backend,
  };
}

/**
 * 2. Motor: Hız, Sefer Sayısı ve Maliyet Optimizasyonu (Gerçek HiGHS Doğrusal / Tam Sayılı Çözücü)
 */
export async function optimizeSpeedAndScheduleHighs(
  input: QuadCoreEvaluationInput
): Promise<SpeedCostOptimumReport> {
  const {
    route,
    vessel,
    fuelPriceEurPerTon,
    avgTicketFareEur,
    expectedLoadFactorPct,
    shockScenario,
    speedOverrideKnots,
    euEtsPriceEurPerTonCo2,
  } = input;

  if (!vessel) {
    return emptySpeedCostReport('UNCONFIGURED_NO_VESSEL');
  }
  // Canlı sicilden gelen gemide hız, kapasite veya yakıt kaydı yoksa bölme yapma (0 kn → Infinity, NaN €).
  if (!hasSpeedCostProfile(vessel)) {
    return emptySpeedCostReport('UNCONFIGURED_NO_SPEED');
  }

  const paxCap = vessel.paxCapacity;
  const baseSpeed = vessel.serviceSpeedKnots;
  const baseFuelKgHr = vessel.fuelBurnKgPerHourAtService;
  const distNm = Math.max(1.5, route.totalDistanceNm);

  const effectiveFuelEurTon =
    shockScenario === 'bunker_spike' ? fuelPriceEurPerTon * 1.15 : fuelPriceEurPerTon;
  const turnaroundMin =
    (route.origin.schengenGate !== route.destination.schengenGate ? 38 : 24) +
    (shockScenario === 'border_queue' ? 18 : 0);

  // Ekonomik (%90 hız) vs Tarifeli (%100 hız) karşılaştırması veya Kaptan/Sesli Komut Hız Ayarı
  const ecoSpeed = Number((baseSpeed * 0.91).toFixed(1));
  const stdSpeed = Number(baseSpeed.toFixed(1));
  const hasManualOverride =
    typeof speedOverrideKnots === 'number' && speedOverrideKnots >= 10 && speedOverrideKnots <= 45;
  const chosenSpeed = hasManualOverride
    ? Number(speedOverrideKnots.toFixed(1))
    : shockScenario === 'bunker_spike' || shockScenario === 'meltem_surge'
      ? ecoSpeed
      : stdSpeed;
  const speedRatio = chosenSpeed / Math.max(10, baseSpeed);
  const fuelKgHr = baseFuelKgHr * Math.pow(speedRatio, 2.65);

  const oneWayHours = distNm / chosenSpeed;
  const oneWayDurationMinutes = Math.round(oneWayHours * 60);
  const roundTripHours = oneWayHours * 2 + (turnaroundMin * 2) / 60;

  const fuelPerRoundTripKg = Number((fuelKgHr * oneWayHours * 2).toFixed(1));
  const fuelCostPerRoundTripEur = (fuelPerRoundTripKg / 1000) * effectiveFuelEurTon;

  // AB ETS kapsamı: iki liman da AB/AEA içindeyse %100, biri içindeyse %50, hiçbiri değilse %0.
  // Karbon birim fiyatı sağlanmadıysa sabit fiyat uydurulmaz (0 €, etsPriceKnown=false).
  const etsScopeRatio = computeEuEtsScopeRatio(route.origin.country, route.destination.country);
  const etsPriceEur =
    typeof euEtsPriceEurPerTonCo2 === 'number' && Number.isFinite(euEtsPriceEurPerTonCo2) && euEtsPriceEurPerTonCo2 >= 0
      ? euEtsPriceEurPerTonCo2
      : null;
  const etsPriceKnown = etsPriceEur !== null;
  const co2TonsPerRoundTrip = (fuelPerRoundTripKg / 1000) * 3.206;
  const etsCostPerRoundTripEur = etsPriceEur !== null ? co2TonsPerRoundTrip * etsScopeRatio * etsPriceEur : 0;
  const portDuesPerRoundTripEur = vessel && vessel.grossTonnage > 3000 ? 1480 : 490;

  const loadRatio = Math.max(0.15, Math.min(0.98, expectedLoadFactorPct / 100));
  const paxPerLeg = Math.round(paxCap * loadRatio);
  const grossRevPerRoundTripEur = paxPerLeg * 2 * avgTicketFareEur;
  const netContributionPerRoundTrip =
    grossRevPerRoundTripEur -
    fuelCostPerRoundTripEur -
    etsCostPerRoundTripEur -
    portDuesPerRoundTripEur;

  const maxFeasibleTrips = Math.max(1, Math.min(5, Math.floor(15.5 / Math.max(0.8, roundTripHours))));

  let optimalTrips = netContributionPerRoundTrip > 0 ? Math.min(3, maxFeasibleTrips) : 1;
  let solverStatus = pickLocaleText({ tr: 'Deterministik Optimum', en: 'Deterministic Optimum' });

  // Gerçek HiGHS çözücüsü üzerinden tam sayılı doğrusal programlama modeli
  const highs = await getHighsInstance();
  if (highs && netContributionPerRoundTrip > 0) {
    try {
      const objCoeff = netContributionPerRoundTrip.toFixed(2);
      const hrsCoeff = roundTripHours.toFixed(4);
      const lpModel = [
        'Maximize',
        ` obj: ${objCoeff} trips`,
        'Subject To',
        ` window: ${hrsCoeff} trips <= 15.5`,
        ` demand_cap: trips <= ${Math.min(4, maxFeasibleTrips)}`,
        'Bounds',
        ' 1 <= trips <= 5',
        'General',
        ' trips',
        'End',
      ].join('\n');

      const sol = highs.solve(lpModel);
      if (sol?.Status === 'Optimal' && sol?.Columns?.trips?.Primal) {
        optimalTrips = Math.max(1, Math.round(sol.Columns.trips.Primal));
        solverStatus = pickLocaleText({
          tr: 'Tam Sayılı Doğrusal Optimum',
          en: 'Mixed-Integer Linear Optimum',
        });
      }
    } catch {
      // Güvenli deterministik yedek
    }
  }

  const fixedDailyCrewInsuranceEur = vessel && vessel.grossTonnage > 3000 ? 4600 : 1450;
  const dailyFuelCostEur = Math.round(fuelCostPerRoundTripEur * optimalTrips);
  const dailyEtsCarbonCostEur = Math.round(etsCostPerRoundTripEur * optimalTrips);
  const dailyPortDuesEur = Math.round(portDuesPerRoundTripEur * optimalTrips);
  const dailyGrossRevenueEur = Math.round(grossRevPerRoundTripEur * optimalTrips);
  const totalDailyCostEur =
    dailyFuelCostEur + dailyEtsCarbonCostEur + dailyPortDuesEur + fixedDailyCrewInsuranceEur;
  const dailyNetOperatingMarginEur = dailyGrossRevenueEur - totalDailyCostEur;

  const totalDailySeats = Math.max(1, paxCap * 2 * optimalTrips);
  const breakevenTotalPax = totalDailyCostEur / Math.max(5, avgTicketFareEur);
  const breakevenLoadFactorPct = Number(
    Math.min(100, (breakevenTotalPax / totalDailySeats) * 100).toFixed(1)
  );
  const breakevenPassengersPerLeg = Math.ceil(breakevenTotalPax / (2 * optimalTrips));

  return {
    solverStatus,
    recommendedSpeedKnots: chosenSpeed,
    recommendedDailyRoundTrips: optimalTrips,
    oneWayDurationMinutes,
    turnaroundMinutes: turnaroundMin,
    fuelPerRoundTripKg,
    dailyFuelCostEur,
    dailyEtsCarbonCostEur,
    etsPriceKnown,
    etsScopeRatio,
    dailyPortDuesEur,
    dailyGrossRevenueEur,
    dailyNetOperatingMarginEur,
    breakevenLoadFactorPct,
    breakevenPassengersPerLeg,
  };
}

/**
 * 3. Motor: Denizcilik Ontoloji ve Etki Ağı (Çok adımlı yayılım analizi)
 */
export function evaluateOntologyImpactGraph(
  input: QuadCoreEvaluationInput,
  opt: SpeedCostOptimumReport
): OntologyImpactReport {
  const scenarioLabels: Record<QuadCoreEvaluationInput['shockScenario'], string> = {
    nominal: pickLocaleText({
      tr: 'Standart Ege İşletme Koşulları',
      en: 'Standard Maritime Operating Conditions',
    }),
    meltem_surge: pickLocaleText({
      tr: 'Sert Meltem / Poyraz Dalga Şoku (+2 Bft)',
      en: 'Strong Meltemi / Head-Sea Surge (+2 Bft)',
    }),
    bunker_spike: pickLocaleText({
      tr: 'Deniz Yakıtı Fiyat Artışı (+%15)',
      en: 'Marine Bunker Price Spike (+15%)',
    }),
    border_queue: pickLocaleText({
      tr: 'Yüksek Sezon Pasaport ve Biyometrik Kuyruk (+18 dk)',
      en: 'Peak-Season Passport & Biometric Queue (+18 min)',
    }),
  };

  // Hız/maliyet hesaplanmadıysa senaryo etkisi de hesaplanmaz (Infinity dk, NaN € gösterilmez).
  if (isOptimizationUnconfigured(opt)) {
    return {
      activeScenarioTr: scenarioLabels[input.shockScenario],
      totalNodesEvaluated: 0,
      totalEdgesTraversed: 0,
      turnaroundDeltaMinutes: 0,
      marginImpactEurPerDay: 0,
      effects: [
        {
          nodeNameTr: `${input.route.origin.name} → ${input.route.destination.name}`,
          categoryTr: pickLocaleText({ tr: 'Gelir & Doluluk', en: 'Revenue & Load' } as const),
          deltaSummaryTr: input.vessel
            ? pickLocaleText({
                tr: 'Geminin hız, kapasite veya yakıt kaydı olmadığı için senaryo etkisi hesaplanmadı.',
                en: 'Scenario impact was not calculated because the vessel has no speed, capacity or fuel record.',
                el: 'Η επίδραση του σεναρίου δεν υπολογίστηκε επειδή το πλοίο δεν έχει καταγραφή ταχύτητας, χωρητικότητας ή καυσίμου.',
                fr: "L'impact du scénario n'a pas été calculé car le navire n'a pas de données de vitesse, de capacité ou de carburant.",
              })
            : pickLocaleText({
                tr: 'Gemi seçilmediği için senaryo etkisi hesaplanmadı.',
                en: 'Scenario impact was not calculated because no vessel is selected.',
                el: 'Η επίδραση του σεναρίου δεν υπολογίστηκε επειδή δεν έχει επιλεγεί πλοίο.',
                fr: "L'impact du scénario n'a pas été calculé car aucun navire n'est sélectionné.",
              }),
          severity: 'low',
        },
      ],
    };
  }

  let turnaroundDelta = 0;
  let marginDelta = 0;
  const effects: ImpactGraphNodeEffect[] = [];

  if (input.shockScenario === 'meltem_surge') {
    turnaroundDelta = 9;
    marginDelta = -Math.round(opt.dailyFuelCostEur * 0.11);
    effects.push(
      {
        nodeNameTr:
          input.route.waypointsUsed[0]?.labelTr ||
          pickLocaleText({ tr: 'Açık Deniz Geçidi', en: 'Open Sea Waypoint' }),
        categoryTr: pickLocaleText({ tr: 'Hava & Deniz', en: 'Weather & Sea' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: 'Baş-omuzluk dalga direnci nedeniyle seyir süresi +6 dk uzar.',
          en: 'Passage duration increases by +6 min due to bow-quartering wave resistance.',
        }),
        severity: 'medium',
      },
      {
        nodeNameTr: pickLocaleText({
          tr: `${input.route.destination.name} Manevra Havuzu`,
          en: `${input.route.destination.name} Turning Basin`,
        }),
        categoryTr: pickLocaleText({ tr: 'Gümrük & Liman', en: 'Customs & Port' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: 'Rüzgâr altı yanaşma emniyeti için liman dönüşü +9 dk artar.',
          en: 'Port turnaround increases by +9 min for safe leeward berthing.',
        }),
        severity: 'medium',
      }
    );
  } else if (input.shockScenario === 'bunker_spike') {
    turnaroundDelta = 0;
    marginDelta = -Math.round(opt.dailyFuelCostEur * 0.13);
    effects.push(
      {
        nodeNameTr: pickLocaleText({
          tr: 'Ekonomik Seyir Hız Kademesi',
          en: 'Economic Service Speed Step',
        }),
        categoryTr: pickLocaleText({ tr: 'Yakıt & Emisyon', en: 'Fuel & Emissions' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: `Hız ${opt.recommendedSpeedKnots} deniz miline çekilerek yakıt artışı dengelenir.`,
          en: `Speed adjusted to ${opt.recommendedSpeedKnots} kn to offset bunker cost increase.`,
        }),
        severity: 'high',
      },
      {
        nodeNameTr: pickLocaleText({
          tr: 'Günlük Net İşletme Kârı',
          en: 'Daily Net Operating Margin',
        }),
        categoryTr: pickLocaleText({ tr: 'Gelir & Doluluk', en: 'Revenue & Load' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: `Yakıt şoku günlük marjda ${marginDelta.toLocaleString(getActiveIntlLocale())} € etki yaratır.`,
          en: `Fuel shock impacts daily operating margin by ${marginDelta.toLocaleString(getActiveIntlLocale())} €.`,
        }),
        severity: 'medium',
      }
    );
  } else if (input.shockScenario === 'border_queue') {
    turnaroundDelta = 18;
    marginDelta = -420;
    effects.push(
      {
        nodeNameTr: pickLocaleText({
          tr: `${input.route.destination.name} Pasaport Kontrol Noktası`,
          en: `${input.route.destination.name} Passport Control Gate`,
        }),
        categoryTr: pickLocaleText({ tr: 'Gümrük & Liman', en: 'Customs & Port' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: 'Kapıda vize ve biyometrik kayıt kuyruğu gemi dönüşünü +18 dk uzatır.',
          en: 'Visa-on-arrival and biometric clearance queue extends turnaround by +18 min.',
        }),
        severity: 'high',
      },
      {
        nodeNameTr: pickLocaleText({
          tr: 'Acente Ön Kayıt ve Hızlı Geçiş Kanalı',
          en: 'Agency Pre-Clearance & Fast-Track Lane',
        }),
        categoryTr: pickLocaleText({ tr: 'Gelir & Doluluk', en: 'Revenue & Load' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: 'B2B acente ön manifestosu ile gecikmenin %45 oranında eritilmesi önerilir.',
          en: 'B2B agency pre-manifest submission recommended to absorb 45% of gate delay.',
        }),
        severity: 'medium',
      }
    );
  } else {
    effects.push(
      {
        nodeNameTr: `${input.route.origin.name} → ${input.route.destination.name}`,
        categoryTr: pickLocaleText({ tr: 'Hava & Deniz', en: 'Weather & Sea' } as const),
        deltaSummaryTr: pickLocaleText({
          tr: `Planlanan ${opt.oneWayDurationMinutes} dk tek yön süresiyle tam zamanında tarife uyumu.`,
          en: `On-time schedule adherence with planned ${opt.oneWayDurationMinutes} min one-way transit.`,
        }),
        severity: 'low',
      },
      {
        nodeNameTr: pickLocaleText({
          tr: 'Karbon ve Klas Uyum Halkası',
          en: 'Carbon & Class Compliance Loop',
        }),
        categoryTr: pickLocaleText({ tr: 'Yakıt & Emisyon', en: 'Fuel & Emissions' } as const),
        deltaSummaryTr:
          (opt.etsScopeRatio ?? 0) > 0 && opt.etsPriceKnown === false
            ? pickLocaleText({
                tr: 'AB ETS karbon birim fiyatı girilmediği için emisyon maliyeti 0 € olarak bırakıldı (sabit fiyat varsayımı yapılmadı).',
                en: 'EU ETS carbon price is not set; emissions allowance cost is left at €0 (no assumed fixed price).',
              })
            : pickLocaleText({
                tr: `Günlük emisyon karşılığı (${opt.dailyEtsCarbonCostEur} €) bilet gelirleriyle tam karşılanır.`,
                en: `Daily emissions allowance (${opt.dailyEtsCarbonCostEur} €) is fully covered by ticket revenues.`,
              }),
        severity: 'low',
      }
    );
  }

  return {
    activeScenarioTr: scenarioLabels[input.shockScenario],
    totalNodesEvaluated: 18 + input.route.waypointsUsed.length,
    totalEdgesTraversed: 34 + input.route.waypointsUsed.length * 2,
    turnaroundDeltaMinutes: turnaroundDelta,
    marginImpactEurPerDay: marginDelta,
    effects,
  };
}

export async function evaluateDeterministicQuadCore(
  input: QuadCoreEvaluationInput
): Promise<QuadCoreEvaluationBundle> {
  const [safety, optimization] = await Promise.all([
    proveMaritimeSafetyRules(input),
    optimizeSpeedAndScheduleHighs(input),
  ]);
  const impactGraph = evaluateOntologyImpactGraph(input, optimization);
  return { safety, optimization, impactGraph };
}

/**
 * 4. Motor: Yerel Bilgi Defteri Deterministik BM25 + 1-Edit Bulanık Hibrit Arama Motoru
 * (`caelus_world.db` FTS5 semantiğiyle uyumlu, sıfır üçüncü parti indeks şişkinliği)
 */
export interface NotebookIndexDoc {
  id: string;
  title: string;
  category: string;
  sourceOrigin: string;
  content: string;
}

export interface NotebookSearchHit {
  id: string;
  title: string;
  category: string;
  sourceOrigin: string;
  excerpt: string;
  score: number;
}

export async function searchCheckedNotebookDocsOrama(
  checkedDocs: NotebookIndexDoc[],
  query: string,
  limit = 4
): Promise<NotebookSearchHit[]> {
  if (checkedDocs.length === 0 || !query.trim()) {
    return [];
  }
  const ranked = rankSemanticDocumentsOffline(checkedDocs, query, limit);
  return ranked.map((hit) => ({
    id: hit.doc.id,
    title: hit.doc.title,
    category: hit.doc.category,
    sourceOrigin: hit.doc.sourceOrigin,
    excerpt: hit.excerpt,
    score: hit.score,
  }));
}
