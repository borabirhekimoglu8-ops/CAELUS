import type { CalcEvidence, EvidenceInput } from '../../platform/types';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { CashflowResult, ChannelCollectionRow, OtaComparison, WeekRow } from './cashflow';
import { fmtDayTr, fmtIsoTr, parseIsoDay, WEEKDAY_NAMES_TR } from './dateUtil';
import { nDec, nEur, nInt, nPct, nSignedEur } from './format';
import type { DayCell, MonthSummary, SeasonResult } from './heatmap';
import { HOLIDAY_MULTIPLIERS, WEEKEND_MULTIPLIERS } from './holidays';
import {
  REST_RULES,
  type DayRestSummary,
  type RestComplianceResult,
  type RestViolation,
} from './restHours';
import { DAYS_PER_SERVICE_MONTH, type MemberEvaluation, type RosterSummary } from './stcw';

const weekLabel = (w: WeekRow): string =>
  pickLocaleText({
    tr: `Hafta ${w.index + 1} (${fmtIsoTr(w.startIso)})`,
    en: `Week ${w.index + 1} (${fmtIsoTr(w.startIso)})`,
  });

/* -------------------------------------------------------------------------- */
/*  Cashflow                                                                  */
/* -------------------------------------------------------------------------- */

export const CASH_BASIS_TR =
  'CAELUS revenue/maintenance calculation + daily seasonal index; payment terms and assumptions are editable on screen';

const cashBasis = (): string =>
  pickLocaleText({
    tr: 'CAELUS gelir/bakım hesabı + günlük sezon endeksi; vadeler ve varsayımlar ekranda düzenlenebilir',
    en: CASH_BASIS_TR,
  });

export function weekEvidence(r: CashflowResult, w: WeekRow): CalcEvidence {
  return {
    titleTr: pickLocaleText({
      tr: `${weekLabel(w)} — nakit hesabı`,
      en: `${weekLabel(w)} — cashflow calculation`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Net akış = (Tahsilat + Teminat iadesi) − (Yakıt + Liman + Karbon + Personel + Klas/havuz + Teminat blokesi)',
      en: 'Net flow = (Collections + Guarantee release) − (Fuel + Port + Carbon + Payroll + Class/dry-dock + Guarantee block)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Tahsilat', en: 'Collections' }), value: nEur(w.collectionEur) },
      { labelTr: pickLocaleText({ tr: 'Teminat iadesi', en: 'Guarantee release' }), value: nEur(w.guaranteeReleaseEur) },
      { labelTr: pickLocaleText({ tr: 'Yakıt (peşin)', en: 'Fuel (cash)' }), value: nEur(w.fuelEur) },
      { labelTr: pickLocaleText({ tr: 'Liman masrafları', en: 'Port disbursements' }), value: nEur(w.portEur) },
      { labelTr: pickLocaleText({ tr: 'Karbon', en: 'Carbon (ETS)' }), value: nEur(w.carbonEur) },
      { labelTr: pickLocaleText({ tr: 'Personel', en: 'Payroll' }), value: nEur(w.payrollEur) },
      { labelTr: pickLocaleText({ tr: 'Klas / havuz', en: 'Class / dry-dock' }), value: nEur(w.classEur) },
      { labelTr: pickLocaleText({ tr: 'Teminat blokesi', en: 'Guarantee block' }), value: nEur(w.guaranteeBlockEur) },
      {
        labelTr: pickLocaleText({ tr: 'İşletme günü', en: 'Operating days' }),
        value: nDec(w.operatingDays, 2),
        unit: pickLocaleText({ tr: 'gün', en: 'days' }),
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Giriş', en: 'Inflow' }),
        expression: pickLocaleText({ tr: 'Tahsilat + Teminat iadesi', en: 'Collections + Guarantee release' }),
        value: nEur(w.inflowEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Çıkış', en: 'Outflow' }),
        expression: pickLocaleText({
          tr: 'Yakıt + Liman + Karbon + Personel + Klas + Blokaj',
          en: 'Fuel + Port + Carbon + Payroll + Class + Block',
        }),
        value: nEur(w.outflowEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Net', en: 'Net' }),
        expression: pickLocaleText({ tr: 'Giriş − Çıkış', en: 'Inflow − Outflow' }),
        value: nSignedEur(w.netEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kümülatif nakit', en: 'Cumulative cash' }),
        expression:
          w.index === 0
            ? pickLocaleText({ tr: 'Açılış nakdi + Net', en: 'Opening cash + Net' })
            : pickLocaleText({ tr: 'Önceki hafta + Net', en: 'Previous week + Net' }),
        value: nSignedEur(w.cumulativeEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Kümülatif nakit', en: 'Cumulative cash' }),
    resultValue: nSignedEur(w.cumulativeEur),
    basisTr: cashBasis(),
  };
}

export function minCashEvidence(r: CashflowResult): CalcEvidence {
  const w = r.weeks[r.minCashWeekIndex];
  return {
    titleTr: pickLocaleText({ tr: 'En düşük nakit haftası', en: 'Minimum cash week' }),
    formulaTr: pickLocaleText({
      tr: 'En düşük nakit = min(haftalık kümülatif nakit); kümülatif = önceki + net',
      en: 'Minimum cash = min(weekly cumulative cash); cumulative = prior + net',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Açılış nakdi', en: 'Opening cash' }), value: nEur(r.inputs.openingCashEur) },
      { labelTr: pickLocaleText({ tr: 'Hafta sayısı', en: 'Weeks' }), value: r.weeks.length },
      {
        labelTr: pickLocaleText({ tr: 'OTA tahsilat vadesi', en: 'OTA collection term' }),
        value: `T+${r.inputs.termsDays.global_ota ?? 30}`,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'En düşük nakitli hafta', en: 'Lowest cash week' }),
        expression: pickLocaleText({ tr: 'argmin kümülatif', en: 'argmin cumulative' }),
        value: weekLabel(w),
      },
      {
        labelTr: pickLocaleText({ tr: 'Tampon', en: 'Buffer' }),
        expression: pickLocaleText({ tr: 'Güvenlik tamponu girdisi', en: 'Safety cash buffer input' }),
        value: nEur(r.inputs.bufferEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash' }),
    resultValue: nSignedEur(r.minCashEur),
    basisTr: cashBasis(),
  };
}

export function peakFundingEvidence(r: CashflowResult): CalcEvidence {
  return {
    titleTr: pickLocaleText({ tr: 'Zirve fonlama ihtiyacı', en: 'Peak funding requirement' }),
    formulaTr: pickLocaleText({
      tr: 'Zirve fonlama = max(0, Güvenlik tamponu − En düşük nakit)',
      en: 'Peak funding = max(0, Safety buffer − Minimum cash)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Güvenlik tamponu', en: 'Safety buffer' }), value: nEur(r.inputs.bufferEur) },
      { labelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash' }), value: nSignedEur(r.minCashEur) },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Tampon − en düşük nakit', en: 'Buffer − minimum cash' }),
        expression: `${nEur(r.inputs.bufferEur)} − ${nSignedEur(r.minCashEur)}`,
        value: nSignedEur(r.inputs.bufferEur - r.minCashEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Nakit açığı (tamponsuz)', en: 'Cash deficit (ex-buffer)' }),
        expression: pickLocaleText({ tr: 'max(0, −en düşük nakit)', en: 'max(0, −minimum cash)' }),
        value: nEur(r.peakCashDeficitEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Zirve fonlama ihtiyacı', en: 'Peak funding requirement' }),
    resultValue: nEur(r.peakFundingNeedEur),
    basisTr: cashBasis(),
  };
}

export function crunchCountEvidence(r: CashflowResult): CalcEvidence {
  return {
    titleTr: pickLocaleText({ tr: 'Nakit sıkışıklığı haftaları', en: 'Cash crunch weeks' }),
    formulaTr: pickLocaleText({
      tr: 'Sıkışık hafta: kümülatif nakit < güvenlik tamponu',
      en: 'Crunch week: cumulative cash < safety buffer',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Güvenlik tamponu', en: 'Safety buffer' }), value: nEur(r.inputs.bufferEur) },
      { labelTr: pickLocaleText({ tr: 'Hafta sayısı', en: 'Weeks' }), value: r.weeks.length },
    ],
    steps: r.crunchWeeks.slice(0, 6).map((w) => ({
      labelTr: weekLabel(w),
      expression: pickLocaleText({ tr: 'kümülatif < tampon', en: 'cumulative < buffer' }),
      value: nSignedEur(w.cumulativeEur),
    })),
    resultLabelTr: pickLocaleText({ tr: 'Sıkışık hafta sayısı', en: 'Crunch weeks count' }),
    resultValue: nInt(r.crunchWeeks.length),
    basisTr: cashBasis(),
  };
}

export function collectionTotalEvidence(r: CashflowResult): CalcEvidence {
  const c = r.conservation;
  return {
    titleTr: pickLocaleText({
      tr: 'Toplam tahsilat ve pencere dışına kayan kısım',
      en: 'Total collections & spillover beyond window',
    }),
    formulaTr: pickLocaleText({
      tr: 'Tahakkuk = Pencere içi tahsilat + Pencere dışına kayan (vadeden bağımsız korunum)',
      en: 'Accrual = In-window collections + Beyond-window spillover (term-invariant conservation)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Toplam tahakkuk', en: 'Total accrual' }), value: nEur(c.accrualTotalEur) },
      {
        labelTr: pickLocaleText({ tr: 'Gelir bazı', en: 'Revenue basis' }),
        value:
          r.inputs.revenueBasis === 'net'
            ? pickLocaleText({ tr: 'Net (komisyon düşülmüş)', en: 'Net (after commission)' })
            : pickLocaleText({ tr: 'Brüt', en: 'Gross' }),
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Pencere içi tahsilat', en: 'In-window collections' }),
        expression: pickLocaleText({ tr: 'Σ kanal tahsilatı', en: 'Σ channel collections' }),
        value: nEur(c.collectedInWindowEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Pencere dışına kayan', en: 'Beyond window' }),
        expression: pickLocaleText({ tr: 'Σ (tahsilat günü > 364. gün)', en: 'Σ (collection day > day 364)' }),
        value: nEur(c.beyondWindowEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Fark (korunum)', en: 'Difference (conservation)' }),
    resultValue: nEur(c.differenceEur),
    basisTr: cashBasis(),
  };
}

export function channelEvidence(row: ChannelCollectionRow, basis: 'net' | 'gross'): CalcEvidence {
  return {
    titleTr: pickLocaleText({
      tr: `${row.nameTr} — tahsilat vadesi`,
      en: `${row.nameTr} — collection term`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Tahsilat günü = tahakkuk günü + vade; haftalık tahsilat = Σ o haftaya düşen tahakkuklar',
      en: 'Collection day = accrual day + term; weekly collection = Σ accruals settling in that week',
    }),
    inputs: [
      {
        labelTr:
          basis === 'net'
            ? pickLocaleText({ tr: 'Yıllık net gelir', en: 'Annual net revenue' })
            : pickLocaleText({ tr: 'Yıllık brüt gelir', en: 'Annual gross revenue' }),
        value: nEur(row.annualBasisEur),
      },
      { labelTr: pickLocaleText({ tr: 'Vade', en: 'Term' }), value: `T+${row.termDays}` },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Pencere içi tahsilat', en: 'In-window collections' }),
        expression: pickLocaleText({ tr: 'Σ tahsilat (≤ 364. gün)', en: 'Σ collections (≤ day 364)' }),
        value: nEur(row.collectedInWindowEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Pencere dışına kayan', en: 'Beyond window' }),
        expression: pickLocaleText({ tr: 'Σ tahsilat (> 364. gün)', en: 'Σ collections (> day 364)' }),
        value: nEur(row.beyondWindowEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Pencere içi tahsilat', en: 'In-window collections' }),
    resultValue: nEur(row.collectedInWindowEur),
    basisTr: pickLocaleText({
      tr: 'Kanal payları ve komisyonlar: CAELUS altı kanallı ticari model; vadeler kullanıcı girdisi',
      en: 'Channel shares & commissions: CAELUS 6-channel commercial model; settlement terms from user inputs',
    }),
  };
}

export function bridgeEvidence(
  r: CashflowResult,
  labelTr: string,
  amount: number,
  note: string
): CalcEvidence {
  const inputs: EvidenceInput[] = [
    { labelTr: pickLocaleText({ tr: 'Kalem', en: 'Line item' }), value: labelTr },
    { labelTr: pickLocaleText({ tr: 'Hafta sayısı', en: 'Weeks' }), value: r.weeks.length },
  ];
  return {
    titleTr: pickLocaleText({
      tr: `Şelale kalemi — ${labelTr}`,
      en: `Waterfall item — ${labelTr}`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Kapanış nakdi = Açılış nakdi + Σ haftalık net akış',
      en: 'Closing cash = Opening cash + Σ weekly net cashflow',
    }),
    inputs,
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Kalem toplamı', en: 'Item total' }),
        expression: pickLocaleText({ tr: '52 haftalık toplam', en: '52-week total' }),
        value: nSignedEur(amount),
      },
    ],
    resultLabelTr: labelTr,
    resultValue: nSignedEur(amount),
    basisTr: note,
  };
}

export function comparisonEvidence(c: OtaComparison): CalcEvidence {
  return {
    titleTr: pickLocaleText({
      tr: 'OTA vadesi karşılaştırması: T+15 ↔ T+30',
      en: 'OTA settlement comparison: T+15 ↔ T+30',
    }),
    formulaTr: pickLocaleText({
      tr: 'Fark = T+30 zirve fonlama − T+15 zirve fonlama (diğer tüm girdiler aynı)',
      en: 'Delta = T+30 peak funding − T+15 peak funding (all other inputs equal)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'T+15 en düşük nakit', en: 'T+15 minimum cash' }), value: nSignedEur(c.t15.minCashEur) },
      { labelTr: pickLocaleText({ tr: 'T+30 en düşük nakit', en: 'T+30 minimum cash' }), value: nSignedEur(c.t30.minCashEur) },
      { labelTr: pickLocaleText({ tr: 'T+15 zirve fonlama', en: 'T+15 peak funding' }), value: nEur(c.t15.peakFundingNeedEur) },
      { labelTr: pickLocaleText({ tr: 'T+30 zirve fonlama', en: 'T+30 peak funding' }), value: nEur(c.t30.peakFundingNeedEur) },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'En düşük nakit farkı', en: 'Minimum cash delta' }),
        expression: 'T+30 − T+15',
        value: nSignedEur(c.deltaMinCashEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Zirve fonlama farkı', en: 'Peak funding delta' }),
    resultValue: nSignedEur(c.deltaPeakFundingEur),
    basisTr: cashBasis(),
  };
}

/* -------------------------------------------------------------------------- */
/*  Crew                                                                      */
/* -------------------------------------------------------------------------- */

export const CREW_BASIS_TR =
  'STCW (as amended) II/2, III/2, A-VIII/1; MLC 2006 Standard A1.2; Local Crew Vault (USER_VAULT)';

const crewBasis = (): string =>
  pickLocaleText({
    tr: 'STCW (değişikliklerle) II/2, III/2, A-VIII/1; MLC 2006 Standart A1.2; Yerel Mürettebat Kasası (USER_VAULT)',
    en: CREW_BASIS_TR,
  });

export function memberEvidence(e: MemberEvaluation, todayIso: string): CalcEvidence {
  const n = e.nearest;
  const daysUnit = pickLocaleText({ tr: 'gün', en: 'days' });
  return {
    titleTr: pickLocaleText({
      tr: `${e.roleNameTr} (${e.member.code}) — belge ve hizmet özeti`,
      en: `${e.roleNameTr} (${e.member.code}) — certificates & sea service summary`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Kalan gün = Bitiş tarihi − Bugün; ≤30 / ≤60 / ≤90 gün eşikleri',
      en: 'Days remaining = Expiry date − Today; ≤30 / ≤60 / ≤90 day bands',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Bugün', en: 'Today' }), value: fmtIsoTr(todayIso) },
      { labelTr: pickLocaleText({ tr: 'Belge sayısı', en: 'Certificates' }), value: e.docs.length },
      {
        labelTr: pickLocaleText({ tr: 'En yakın bitiş', en: 'Nearest expiry' }),
        value: n ? `${n.nameTr}: ${fmtIsoTr(n.effectiveExpiryIso)}` : '—',
      },
      { labelTr: pickLocaleText({ tr: 'Toplam deniz günü', en: 'Total sea days' }), value: e.member.totalSeaDays, unit: daysUnit },
      { labelTr: pickLocaleText({ tr: 'Görevde deniz günü', en: 'Sea days in rank' }), value: e.member.rankSeaDays, unit: daysUnit },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'En yakın belge kalan gün', en: 'Nearest certificate days left' }),
        expression: pickLocaleText({ tr: 'Bitiş − Bugün', en: 'Expiry − Today' }),
        value: n ? `${nInt(n.daysLeft)} ${daysUnit}` : '—',
      },
      {
        labelTr: pickLocaleText({ tr: 'Bir üst yeterlik', en: 'Next CoC tier' }),
        expression: e.seaTime.ruleTr,
        value: e.seaTime.nextCertTr ?? pickLocaleText({ tr: 'tanımlı değil', en: 'not defined' }),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gereken toplam hizmet', en: 'Required total sea service' }),
        expression: pickLocaleText({
          tr: `1 ay = ${DAYS_PER_SERVICE_MONTH} gün`,
          en: `1 month = ${DAYS_PER_SERVICE_MONTH} days`,
        }),
        value:
          e.seaTime.requiredTotalDays === null ? '—' : `${nInt(e.seaTime.requiredTotalDays)} ${daysUnit}`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Durum', en: 'Status' }),
    resultValue: n ? n.status.labelTr : '—',
    basisTr: pickLocaleText({
      tr: `${crewBasis()}. Hizmet dayanağı: ${e.seaTime.basisTr}`,
      en: `${crewBasis()}. Sea-service basis: ${e.seaTime.basisTr}`,
    }),
  };
}

export function rosterSummaryEvidence(s: RosterSummary): CalcEvidence {
  return {
    titleTr: pickLocaleText({ tr: 'Sertifika özeti', en: 'Certificate summary' }),
    formulaTr: pickLocaleText({
      tr: 'Sayım = bandına göre belge adedi (süresi dolan, ≤30, ≤60, ≤90 gün)',
      en: 'Counts = certificates by validity band (expired, ≤30, ≤60, ≤90 days)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Görev sayısı', en: 'Roles' }), value: s.roles },
      { labelTr: pickLocaleText({ tr: 'Belge sayısı', en: 'Certificates' }), value: s.docs },
      { labelTr: pickLocaleText({ tr: 'Süresi dolan', en: 'Expired' }), value: s.expired },
      { labelTr: pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days' }), value: s.d30 },
      { labelTr: pickLocaleText({ tr: '60 gün içinde', en: 'Within 60 days' }), value: s.d60 },
      { labelTr: pickLocaleText({ tr: '90 gün içinde', en: 'Within 90 days' }), value: s.d90 },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Geçerli (90 günden uzun)', en: 'Valid (>90 days)' }),
    resultValue: nInt(s.valid),
    basisTr: crewBasis(),
  };
}

export function restResultEvidence(res: RestComplianceResult, templateLabel: string): CalcEvidence {
  const hrUnit = pickLocaleText({ tr: 'saat', en: 'hours' });
  return {
    titleTr: pickLocaleText({
      tr: `Nöbet rotasyonu denetimi — ${templateLabel}`,
      en: `Watch rotation audit — ${templateLabel}`,
    }),
    formulaTr: pickLocaleText({
      tr: `Kurallar: her 24 saatte ≥${REST_RULES.minRestIn24h} sa, her 7 günde ≥${REST_RULES.minRestIn7d} sa, ≤${REST_RULES.maxRestPeriodsPerDay} periyot (biri ≥${REST_RULES.minLongestRestPeriod} sa), dinlenmeler arası ≤${REST_RULES.maxIntervalBetweenRests} sa`,
      en: `Rules: ≥${REST_RULES.minRestIn24h} h per 24 h, ≥${REST_RULES.minRestIn7d} h per 7 days, ≤${REST_RULES.maxRestPeriodsPerDay} periods/day (one ≥${REST_RULES.minLongestRestPeriod} h), interval between rests ≤${REST_RULES.maxIntervalBetweenRests} h`,
    }),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Plan', en: 'Schedule' }),
        value: res.cyclic
          ? pickLocaleText({
              tr: '7 gün (haftalık tekrar, başı sonuna bağlı)',
              en: '7 days (cyclic weekly wrap-around)',
            })
          : pickLocaleText({ tr: '7 gün (tek seferlik)', en: '7 days (non-cyclic)' }),
      },
      { labelTr: pickLocaleText({ tr: 'Haftalık dinlenme', en: 'Weekly rest' }), value: res.totalRestHours, unit: hrUnit },
      { labelTr: pickLocaleText({ tr: 'Haftalık çalışma', en: 'Weekly work' }), value: res.totalWorkHours, unit: hrUnit },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'En kötü 24 saatlik dinlenme', en: 'Worst 24-hour rest window' }),
        expression: pickLocaleText({ tr: 'min(24 saatlik pencere)', en: 'min(24-hour window)' }),
        value: `${res.minRestIn24hWindow} ${hrUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'En uzun kesintisiz çalışma', en: 'Longest continuous work stretch' }),
        expression: pickLocaleText({ tr: 'maks. çalışma aralığı', en: 'max work stretch' }),
        value: `${res.longestWorkStretchHours} ${hrUnit}`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Sonuç', en: 'Result' }),
    resultValue: res.compliant
      ? pickLocaleText({ tr: 'Uygun', en: 'Compliant' })
      : pickLocaleText({
          tr: `${res.violations.length} ihlal`,
          en: `${res.violations.length} violation(s)`,
        }),
    basisTr: pickLocaleText({
      tr: 'STCW Kodu Bölüm A-VIII/1 (dinlenme saatleri); bayrak devleti istisnaları dahil değil',
      en: 'STCW Code Section A-VIII/1 (hours of rest); flag-state exceptions excluded',
    }),
  };
}

export function restDayEvidence(d: DayRestSummary): CalcEvidence {
  const hrUnit = pickLocaleText({ tr: 'saat', en: 'hours' });
  return {
    titleTr: pickLocaleText({
      tr: `Gün ${d.day + 1} — dinlenme periyotları`,
      en: `Day ${d.day + 1} — rest periods`,
    }),
    formulaTr: pickLocaleText({
      tr: `Uygunluk: periyot sayısı ≤ ${REST_RULES.maxRestPeriodsPerDay} ve en uzun periyot ≥ ${REST_RULES.minLongestRestPeriod} saat`,
      en: `Compliance: period count ≤ ${REST_RULES.maxRestPeriodsPerDay} and longest period ≥ ${REST_RULES.minLongestRestPeriod} hours`,
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Gün içi dinlenme', en: 'Daily rest' }), value: d.restHours, unit: hrUnit },
      { labelTr: pickLocaleText({ tr: 'Periyot sayısı', en: 'Period count' }), value: d.periodCount },
      { labelTr: pickLocaleText({ tr: 'En uzun periyot', en: 'Longest period' }), value: d.longestPeriodHours, unit: hrUnit },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Gün durumu', en: 'Day status' }),
    resultValue: d.ok
      ? pickLocaleText({ tr: 'Uygun', en: 'Compliant' })
      : pickLocaleText({ tr: 'İhlal', en: 'Violation' }),
    basisTr: pickLocaleText({ tr: 'STCW Kodu A-VIII/1', en: 'STCW Code A-VIII/1' }),
  };
}

export function restViolationEvidence(v: RestViolation): CalcEvidence {
  return {
    titleTr: v.ruleTr,
    formulaTr: v.detailTr,
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Ölçülen', en: 'Measured' }), value: v.measured },
      { labelTr: pickLocaleText({ tr: 'Sınır', en: 'Limit' }), value: v.limit },
      { labelTr: pickLocaleText({ tr: 'Başlangıç saati', en: 'Start hour' }), value: v.startHour },
    ],
    resultLabelTr: pickLocaleText({ tr: 'İhlal', en: 'Violation' }),
    resultValue: v.detailTr,
    basisTr: pickLocaleText({ tr: 'STCW Kodu A-VIII/1', en: 'STCW Code A-VIII/1' }),
  };
}

/* -------------------------------------------------------------------------- */
/*  Seasonal heatmap                                                          */
/* -------------------------------------------------------------------------- */

export const SEASON_BASIS_TR =
  'Seasonal curve (CAELUS model assumption) × holiday multiplier × weekend multiplier; holiday calendar: TR Law 2429, estimated religious dates, Greece & EU public holidays';

const seasonBasis = (): string =>
  pickLocaleText({
    tr: 'Sezon eğrisi (CAELUS model varsayımı) × tatil çarpanı × hafta sonu çarpanı; tatil takvimi: 2429 sayılı Kanun, Diyanet takvimi (tahmini), Yunanistan ve AB resmî tatilleri',
    en: SEASON_BASIS_TR,
  });

export function dayEvidence(c: DayCell, res: SeasonResult): CalcEvidence {
  const hol = c.holidays.map((h) => h.nameTr).join('; ');
  return {
    titleTr: pickLocaleText({
      tr: `${fmtDayTr(c.dayNumber)} ${WEEKDAY_NAMES_TR[c.weekdayMon0]} — talep hesabı`,
      en: `${fmtDayTr(c.dayNumber)} ${WEEKDAY_NAMES_TR[c.weekdayMon0]} — demand calculation`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Talep skoru = Sezon endeksi × Tatil çarpanı × Hafta sonu çarpanı; Doluluk = Beklenen doluluk × Skor (en çok %100)',
      en: 'Demand score = Seasonal index × Holiday multiplier × Weekend multiplier; Occupancy = Base load × Score (capped at 100%)',
    }),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Beklenen ortalama doluluk', en: 'Expected average load factor' }),
        value: nPct(res.inputs.baseLoadFactorPct),
      },
      { labelTr: pickLocaleText({ tr: 'Sezon endeksi', en: 'Seasonal index' }), value: nDec(c.seasonIndex, 2) },
      { labelTr: pickLocaleText({ tr: 'Tatil çarpanı', en: 'Holiday multiplier' }), value: nDec(c.holidayMultiplier, 2) },
      { labelTr: pickLocaleText({ tr: 'Hafta sonu çarpanı', en: 'Weekend multiplier' }), value: nDec(c.weekendMultiplier, 2) },
      {
        labelTr: pickLocaleText({ tr: 'Tatiller', en: 'Holidays' }),
        value: hol || pickLocaleText({ tr: 'Yok', en: 'None' }),
      },
      { labelTr: pickLocaleText({ tr: 'Ek sefer eşiği', en: 'Extra sailing threshold' }), value: nPct(res.inputs.thresholdPct, 0) },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Talep skoru', en: 'Demand score' }),
        expression: pickLocaleText({ tr: 'Endeks × Tatil × Hafta sonu', en: 'Index × Holiday × Weekend' }),
        value: nDec(c.score, 3),
      },
      {
        labelTr: pickLocaleText({ tr: 'Ham talep', en: 'Unconstrained demand' }),
        expression: pickLocaleText({ tr: 'Beklenen doluluk × Skor', en: 'Base load × Score' }),
        value: nPct(c.demandPct),
      },
      {
        labelTr: pickLocaleText({ tr: 'İkinci ek sefer eşiği', en: 'Second extra sailing threshold' }),
        expression: pickLocaleText({
          tr: `Eşik + ${res.inputs.secondTripStepPct} puan`,
          en: `Threshold + ${res.inputs.secondTripStepPct} pts`,
        }),
        value: nPct(res.inputs.thresholdPct + res.inputs.secondTripStepPct, 0),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Öneri', en: 'Recommendation' }),
    resultValue:
      c.extraTrips === 0
        ? pickLocaleText({ tr: 'Ek sefer gerekmez', en: 'No extra sailing required' })
        : pickLocaleText({
            tr: `+${c.extraTrips} ek sefer (tahmini doluluk ${nPct(c.occupancyPct)})`,
            en: `+${c.extraTrips} extra sailing(s) (est. load ${nPct(c.occupancyPct)})`,
          }),
    basisTr: seasonBasis(),
  };
}

export function monthEvidence(m: MonthSummary): CalcEvidence {
  return {
    titleTr: pickLocaleText({ tr: `${m.labelTr} — ay özeti`, en: `${m.labelTr} — monthly summary` }),
    formulaTr: pickLocaleText({
      tr: 'Ort. doluluk = Σ günlük tahmini doluluk ÷ gün sayısı; Ek sefer = Σ günlük öneri',
      en: 'Avg. occupancy = Σ daily estimated occupancy ÷ days; Extra sailings = Σ daily recommendations',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Gün sayısı', en: 'Days' }), value: m.days },
      {
        labelTr: pickLocaleText({ tr: 'Σ doluluk', en: 'Σ occupancy' }),
        value: nDec(m.sumOccupancyPct, 1),
        unit: pickLocaleText({ tr: 'puan', en: 'pts' }),
      },
      { labelTr: pickLocaleText({ tr: 'Tatil içeren gün', en: 'Holiday days' }), value: m.holidayDays },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Ort. doluluk', en: 'Avg. occupancy' }),
    resultValue: nPct(m.avgOccupancyPct),
    basisTr: seasonBasis(),
  };
}

export function totalExtraEvidence(res: SeasonResult): CalcEvidence {
  return {
    titleTr: pickLocaleText({ tr: 'Toplam önerilen ek sefer', en: 'Total recommended extra sailings' }),
    formulaTr: pickLocaleText({
      tr: 'Σ günlük öneri; +1 → ham talep ≥ eşik, +2 → ham talep ≥ eşik + 15 puan',
      en: 'Σ daily recommendation; +1 → raw demand ≥ threshold, +2 → raw demand ≥ threshold + 15 pts',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Eşik', en: 'Threshold' }), value: nPct(res.inputs.thresholdPct, 0) },
      { labelTr: pickLocaleText({ tr: 'Eşiği aşan gün', en: 'Days above threshold' }), value: res.daysAboveThreshold },
      { labelTr: pickLocaleText({ tr: 'Gün sayısı', en: 'Days' }), value: res.cells.length },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Toplam ek sefer', en: 'Total extra sailings' }),
    resultValue: nInt(res.totalExtraTrips),
    basisTr: seasonBasis(),
  };
}

export const SEASON_MULTIPLIER_SUMMARY_TR: readonly { labelTr: string; value: string }[] = [
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Dinî bayram günü (TR)', en: 'Religious holiday (TR)' });
    },
    get value() {
      return nDec(HOLIDAY_MULTIPLIERS.trReligious, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Bayram arefesi (TR)', en: 'Holiday eve (TR)' });
    },
    get value() {
      return nDec(HOLIDAY_MULTIPLIERS.trArefe, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Resmî tatil (TR / GR)', en: 'Public holiday (TR / GR)' });
    },
    get value() {
      return nDec(HOLIDAY_MULTIPLIERS.trNational, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Paskalya haftası (GR)', en: 'Orthodox Easter week (GR)' });
    },
    get value() {
      return nDec(HOLIDAY_MULTIPLIERS.grEasterWeek, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Kaynak pazar tatili', en: 'Source-market holiday' });
    },
    get value() {
      return nDec(HOLIDAY_MULTIPLIERS.sourceMarket, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Cumartesi', en: 'Saturday' });
    },
    get value() {
      return nDec(WEEKEND_MULTIPLIERS.saturday, 2);
    },
  },
  {
    get labelTr() {
      return pickLocaleText({ tr: 'Pazar', en: 'Sunday' });
    },
    get value() {
      return nDec(WEEKEND_MULTIPLIERS.sunday, 2);
    },
  },
];

export { parseIsoDay };
