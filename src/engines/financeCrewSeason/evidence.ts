import type { CalcEvidence, EvidenceInput } from '../../platform/types';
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

const weekLabel = (w: WeekRow): string => `Hafta ${w.index + 1} (${fmtIsoTr(w.startIso)})`;

/* -------------------------------------------------------------------------- */
/*  Nakit akışı                                                               */
/* -------------------------------------------------------------------------- */

export const CASH_BASIS_TR =
  'CAELUS gelir/bakım hesabı + günlük sezon endeksi; vadeler ve örnek varsayımlar ekranda düzenlenebilir';

export function weekEvidence(r: CashflowResult, w: WeekRow): CalcEvidence {
  return {
    titleTr: `${weekLabel(w)} — nakit hesabı`,
    formulaTr: 'Net akış = (Tahsilat + Teminat iadesi) − (Yakıt + Liman + Karbon + Personel + Klas/havuz + Teminat blokesi)',
    inputs: [
      { labelTr: 'Tahsilat', value: nEur(w.collectionEur) },
      { labelTr: 'Teminat iadesi', value: nEur(w.guaranteeReleaseEur) },
      { labelTr: 'Yakıt (peşin)', value: nEur(w.fuelEur) },
      { labelTr: 'Liman masrafları', value: nEur(w.portEur) },
      { labelTr: 'Karbon', value: nEur(w.carbonEur) },
      { labelTr: 'Personel', value: nEur(w.payrollEur) },
      { labelTr: 'Klas / havuz', value: nEur(w.classEur) },
      { labelTr: 'Teminat blokesi', value: nEur(w.guaranteeBlockEur) },
      { labelTr: 'İşletme günü', value: nDec(w.operatingDays, 2), unit: 'gün' },
    ],
    steps: [
      { labelTr: 'Giriş', expression: 'Tahsilat + Teminat iadesi', value: nEur(w.inflowEur) },
      { labelTr: 'Çıkış', expression: 'Yakıt + Liman + Karbon + Personel + Klas + Blokaj', value: nEur(w.outflowEur) },
      { labelTr: 'Net', expression: 'Giriş − Çıkış', value: nSignedEur(w.netEur) },
      {
        labelTr: 'Kümülatif nakit',
        expression: w.index === 0 ? 'Açılış nakdi + Net' : 'Önceki hafta + Net',
        value: nSignedEur(w.cumulativeEur),
      },
    ],
    resultLabelTr: 'Kümülatif nakit',
    resultValue: nSignedEur(w.cumulativeEur),
    basisTr: CASH_BASIS_TR,
  };
}

export function minCashEvidence(r: CashflowResult): CalcEvidence {
  const w = r.weeks[r.minCashWeekIndex];
  return {
    titleTr: 'En düşük nakit haftası',
    formulaTr: 'En düşük nakit = min(haftalık kümülatif nakit); kümülatif = önceki + net',
    inputs: [
      { labelTr: 'Açılış nakdi', value: nEur(r.inputs.openingCashEur) },
      { labelTr: 'Hafta sayısı', value: r.weeks.length },
      { labelTr: 'OTA tahsilat vadesi', value: `T+${r.inputs.termsDays.global_ota ?? 30}` },
    ],
    steps: [
      { labelTr: 'En düşük nakitli hafta', expression: 'argmin kümülatif', value: weekLabel(w) },
      { labelTr: 'Tampon', expression: 'Güvenlik tamponu girdisi', value: nEur(r.inputs.bufferEur) },
    ],
    resultLabelTr: 'En düşük nakit',
    resultValue: nSignedEur(r.minCashEur),
    basisTr: CASH_BASIS_TR,
  };
}

export function peakFundingEvidence(r: CashflowResult): CalcEvidence {
  return {
    titleTr: 'Zirve fonlama ihtiyacı',
    formulaTr: 'Zirve fonlama = max(0, Güvenlik tamponu − En düşük nakit)',
    inputs: [
      { labelTr: 'Güvenlik tamponu', value: nEur(r.inputs.bufferEur) },
      { labelTr: 'En düşük nakit', value: nSignedEur(r.minCashEur) },
    ],
    steps: [
      { labelTr: 'Tampon − en düşük nakit', expression: `${nEur(r.inputs.bufferEur)} − ${nSignedEur(r.minCashEur)}`, value: nSignedEur(r.inputs.bufferEur - r.minCashEur) },
      { labelTr: 'Nakit açığı (tamponsuz)', expression: 'max(0, −en düşük nakit)', value: nEur(r.peakCashDeficitEur) },
    ],
    resultLabelTr: 'Zirve fonlama ihtiyacı',
    resultValue: nEur(r.peakFundingNeedEur),
    basisTr: CASH_BASIS_TR,
  };
}

export function crunchCountEvidence(r: CashflowResult): CalcEvidence {
  return {
    titleTr: 'Nakit sıkışıklığı haftaları',
    formulaTr: 'Sıkışık hafta: kümülatif nakit < güvenlik tamponu',
    inputs: [
      { labelTr: 'Güvenlik tamponu', value: nEur(r.inputs.bufferEur) },
      { labelTr: 'Hafta sayısı', value: r.weeks.length },
    ],
    steps: r.crunchWeeks.slice(0, 6).map((w) => ({
      labelTr: weekLabel(w),
      expression: 'kümülatif < tampon',
      value: nSignedEur(w.cumulativeEur),
    })),
    resultLabelTr: 'Sıkışık hafta sayısı',
    resultValue: nInt(r.crunchWeeks.length),
    basisTr: CASH_BASIS_TR,
  };
}

export function collectionTotalEvidence(r: CashflowResult): CalcEvidence {
  const c = r.conservation;
  return {
    titleTr: 'Toplam tahsilat ve pencere dışına kayan kısım',
    formulaTr: 'Tahakkuk = Pencere içi tahsilat + Pencere dışına kayan (vadeden bağımsız korunum)',
    inputs: [
      { labelTr: 'Toplam tahakkuk', value: nEur(c.accrualTotalEur) },
      { labelTr: 'Gelir bazı', value: r.inputs.revenueBasis === 'net' ? 'Net (komisyon düşülmüş)' : 'Brüt' },
    ],
    steps: [
      { labelTr: 'Pencere içi tahsilat', expression: 'Σ kanal tahsilatı', value: nEur(c.collectedInWindowEur) },
      { labelTr: 'Pencere dışına kayan', expression: 'Σ (tahsilat günü > 364. gün)', value: nEur(c.beyondWindowEur) },
    ],
    resultLabelTr: 'Fark (korunum)',
    resultValue: nEur(c.differenceEur),
    basisTr: CASH_BASIS_TR,
  };
}

export function channelEvidence(row: ChannelCollectionRow, basis: 'net' | 'gross'): CalcEvidence {
  return {
    titleTr: `${row.nameTr} — tahsilat vadesi`,
    formulaTr: 'Tahsilat günü = tahakkuk günü + vade; haftalık tahsilat = Σ o haftaya düşen tahakkuklar',
    inputs: [
      { labelTr: basis === 'net' ? 'Yıllık net gelir' : 'Yıllık brüt gelir', value: nEur(row.annualBasisEur) },
      { labelTr: 'Vade', value: `T+${row.termDays}` },
    ],
    steps: [
      { labelTr: 'Pencere içi tahsilat', expression: 'Σ tahsilat (≤ 364. gün)', value: nEur(row.collectedInWindowEur) },
      { labelTr: 'Pencere dışına kayan', expression: 'Σ tahsilat (> 364. gün)', value: nEur(row.beyondWindowEur) },
    ],
    resultLabelTr: 'Pencere içi tahsilat',
    resultValue: nEur(row.collectedInWindowEur),
    basisTr: 'Kanal payları ve komisyonlar: CAELUS altı kanallı ticari model; vadeler kullanıcı girdisi',
  };
}

export function bridgeEvidence(
  r: CashflowResult,
  labelTr: string,
  amount: number,
  note: string
): CalcEvidence {
  const inputs: EvidenceInput[] = [
    { labelTr: 'Kalem', value: labelTr },
    { labelTr: 'Hafta sayısı', value: r.weeks.length },
  ];
  return {
    titleTr: `Şelale kalemi — ${labelTr}`,
    formulaTr: 'Kapanış nakdi = Açılış nakdi + Σ haftalık net akış',
    inputs,
    steps: [{ labelTr: 'Kalem toplamı', expression: '52 haftalık toplam', value: nSignedEur(amount) }],
    resultLabelTr: labelTr,
    resultValue: nSignedEur(amount),
    basisTr: note,
  };
}

export function comparisonEvidence(c: OtaComparison): CalcEvidence {
  return {
    titleTr: 'OTA vadesi karşılaştırması: T+15 ↔ T+30',
    formulaTr: 'Fark = T+30 zirve fonlama − T+15 zirve fonlama (diğer tüm girdiler aynı)',
    inputs: [
      { labelTr: 'T+15 en düşük nakit', value: nSignedEur(c.t15.minCashEur) },
      { labelTr: 'T+30 en düşük nakit', value: nSignedEur(c.t30.minCashEur) },
      { labelTr: 'T+15 zirve fonlama', value: nEur(c.t15.peakFundingNeedEur) },
      { labelTr: 'T+30 zirve fonlama', value: nEur(c.t30.peakFundingNeedEur) },
    ],
    steps: [
      { labelTr: 'En düşük nakit farkı', expression: 'T+30 − T+15', value: nSignedEur(c.deltaMinCashEur) },
    ],
    resultLabelTr: 'Zirve fonlama farkı',
    resultValue: nSignedEur(c.deltaPeakFundingEur),
    basisTr: CASH_BASIS_TR,
  };
}

/* -------------------------------------------------------------------------- */
/*  Mürettebat                                                                */
/* -------------------------------------------------------------------------- */

export const CREW_BASIS_TR =
  'STCW (değişikliklerle) II/2, III/2, A-VIII/1; MLC 2006 Standart A1.2; örnek kadro — gerçek kayıtlarla değiştirin';

export function memberEvidence(e: MemberEvaluation, todayIso: string): CalcEvidence {
  const n = e.nearest;
  return {
    titleTr: `${e.roleNameTr} (${e.member.code}) — belge ve hizmet özeti`,
    formulaTr: 'Kalan gün = Bitiş tarihi − Bugün; ≤30 / ≤60 / ≤90 gün eşikleri',
    inputs: [
      { labelTr: 'Bugün', value: fmtIsoTr(todayIso) },
      { labelTr: 'Belge sayısı', value: e.docs.length },
      { labelTr: 'En yakın bitiş', value: n ? `${n.nameTr}: ${fmtIsoTr(n.effectiveExpiryIso)}` : '—' },
      { labelTr: 'Toplam deniz günü', value: e.member.totalSeaDays, unit: 'gün' },
      { labelTr: 'Görevde deniz günü', value: e.member.rankSeaDays, unit: 'gün' },
    ],
    steps: [
      { labelTr: 'En yakın belge kalan gün', expression: 'Bitiş − Bugün', value: n ? `${nInt(n.daysLeft)} gün` : '—' },
      {
        labelTr: 'Bir üst yeterlik',
        expression: e.seaTime.ruleTr,
        value: e.seaTime.nextCertTr ?? 'tanımlı değil',
      },
      {
        labelTr: 'Gereken toplam hizmet',
        expression: `1 ay = ${DAYS_PER_SERVICE_MONTH} gün`,
        value: e.seaTime.requiredTotalDays === null ? '—' : `${nInt(e.seaTime.requiredTotalDays)} gün`,
      },
    ],
    resultLabelTr: 'Durum',
    resultValue: n ? n.status.labelTr : '—',
    basisTr: `${CREW_BASIS_TR}. Hizmet dayanağı: ${e.seaTime.basisTr}`,
  };
}

export function rosterSummaryEvidence(s: RosterSummary): CalcEvidence {
  return {
    titleTr: 'Sertifika özeti',
    formulaTr: 'Sayım = bandına göre belge adedi (süresi dolan, ≤30, ≤60, ≤90 gün)',
    inputs: [
      { labelTr: 'Görev sayısı', value: s.roles },
      { labelTr: 'Belge sayısı', value: s.docs },
      { labelTr: 'Süresi dolan', value: s.expired },
      { labelTr: '30 gün içinde', value: s.d30 },
      { labelTr: '60 gün içinde', value: s.d60 },
      { labelTr: '90 gün içinde', value: s.d90 },
    ],
    resultLabelTr: 'Geçerli (90 günden uzun)',
    resultValue: nInt(s.valid),
    basisTr: CREW_BASIS_TR,
  };
}

export function restResultEvidence(res: RestComplianceResult, templateLabel: string): CalcEvidence {
  return {
    titleTr: `Nöbet rotasyonu denetimi — ${templateLabel}`,
    formulaTr: `Kurallar: her 24 saatte ≥${REST_RULES.minRestIn24h} sa, her 7 günde ≥${REST_RULES.minRestIn7d} sa, ≤${REST_RULES.maxRestPeriodsPerDay} periyot (biri ≥${REST_RULES.minLongestRestPeriod} sa), dinlenmeler arası ≤${REST_RULES.maxIntervalBetweenRests} sa`,
    inputs: [
      { labelTr: 'Plan', value: res.cyclic ? '7 gün (haftalık tekrar, başı sonuna bağlı)' : '7 gün (tek seferlik)' },
      { labelTr: 'Haftalık dinlenme', value: res.totalRestHours, unit: 'saat' },
      { labelTr: 'Haftalık çalışma', value: res.totalWorkHours, unit: 'saat' },
    ],
    steps: [
      { labelTr: 'En kötü 24 saatlik dinlenme', expression: 'min(24 saatlik pencere)', value: `${res.minRestIn24hWindow} saat` },
      { labelTr: 'En uzun kesintisiz çalışma', expression: 'maks. çalışma aralığı', value: `${res.longestWorkStretchHours} saat` },
    ],
    resultLabelTr: 'Sonuç',
    resultValue: res.compliant ? 'Uygun' : `${res.violations.length} ihlal`,
    basisTr: 'STCW Kodu Bölüm A-VIII/1 (dinlenme saatleri); bayrak devleti istisnaları dahil değil',
  };
}

export function restDayEvidence(d: DayRestSummary): CalcEvidence {
  return {
    titleTr: `Gün ${d.day + 1} — dinlenme periyotları`,
    formulaTr: `Uygunluk: periyot sayısı ≤ ${REST_RULES.maxRestPeriodsPerDay} ve en uzun periyot ≥ ${REST_RULES.minLongestRestPeriod} saat`,
    inputs: [
      { labelTr: 'Gün içi dinlenme', value: d.restHours, unit: 'saat' },
      { labelTr: 'Periyot sayısı', value: d.periodCount },
      { labelTr: 'En uzun periyot', value: d.longestPeriodHours, unit: 'saat' },
    ],
    resultLabelTr: 'Gün durumu',
    resultValue: d.ok ? 'Uygun' : 'İhlal',
    basisTr: 'STCW Kodu A-VIII/1',
  };
}

export function restViolationEvidence(v: RestViolation): CalcEvidence {
  return {
    titleTr: v.ruleTr,
    formulaTr: v.detailTr,
    inputs: [
      { labelTr: 'Ölçülen', value: v.measured },
      { labelTr: 'Sınır', value: v.limit },
      { labelTr: 'Başlangıç saati', value: v.startHour },
    ],
    resultLabelTr: 'İhlal',
    resultValue: v.detailTr,
    basisTr: 'STCW Kodu A-VIII/1',
  };
}

/* -------------------------------------------------------------------------- */
/*  Sezon ısı haritası                                                        */
/* -------------------------------------------------------------------------- */

export const SEASON_BASIS_TR =
  'Sezon eğrisi (CAELUS model varsayımı) × tatil çarpanı × hafta sonu çarpanı; tatil takvimi: 2429 sayılı Kanun, Diyanet takvimi (tahmini), Yunanistan ve AB resmî tatilleri';

export function dayEvidence(c: DayCell, res: SeasonResult): CalcEvidence {
  const hol = c.holidays.map((h) => h.nameTr).join('; ');
  return {
    titleTr: `${fmtDayTr(c.dayNumber)} ${WEEKDAY_NAMES_TR[c.weekdayMon0]} — talep hesabı`,
    formulaTr:
      'Talep skoru = Sezon endeksi × Tatil çarpanı × Hafta sonu çarpanı; Doluluk = Beklenen doluluk × Skor (en çok %100)',
    inputs: [
      { labelTr: 'Beklenen ortalama doluluk', value: nPct(res.inputs.baseLoadFactorPct) },
      { labelTr: 'Sezon endeksi', value: nDec(c.seasonIndex, 2) },
      { labelTr: 'Tatil çarpanı', value: nDec(c.holidayMultiplier, 2) },
      { labelTr: 'Hafta sonu çarpanı', value: nDec(c.weekendMultiplier, 2) },
      { labelTr: 'Tatiller', value: hol || 'Yok' },
      { labelTr: 'Ek sefer eşiği', value: nPct(res.inputs.thresholdPct, 0) },
    ],
    steps: [
      { labelTr: 'Talep skoru', expression: 'Endeks × Tatil × Hafta sonu', value: nDec(c.score, 3) },
      { labelTr: 'Ham talep', expression: 'Beklenen doluluk × Skor', value: nPct(c.demandPct) },
      {
        labelTr: 'İkinci ek sefer eşiği',
        expression: `Eşik + ${res.inputs.secondTripStepPct} puan`,
        value: nPct(res.inputs.thresholdPct + res.inputs.secondTripStepPct, 0),
      },
    ],
    resultLabelTr: 'Öneri',
    resultValue: c.extraTrips === 0 ? 'Ek sefer gerekmez' : `+${c.extraTrips} ek sefer (tahmini doluluk ${nPct(c.occupancyPct)})`,
    basisTr: SEASON_BASIS_TR,
  };
}

export function monthEvidence(m: MonthSummary): CalcEvidence {
  return {
    titleTr: `${m.labelTr} — ay özeti`,
    formulaTr: 'Ort. doluluk = Σ günlük tahmini doluluk ÷ gün sayısı; Ek sefer = Σ günlük öneri',
    inputs: [
      { labelTr: 'Gün sayısı', value: m.days },
      { labelTr: 'Σ doluluk', value: nDec(m.sumOccupancyPct, 1), unit: 'puan' },
      { labelTr: 'Tatil içeren gün', value: m.holidayDays },
    ],
    resultLabelTr: 'Ort. doluluk',
    resultValue: nPct(m.avgOccupancyPct),
    basisTr: SEASON_BASIS_TR,
  };
}

export function totalExtraEvidence(res: SeasonResult): CalcEvidence {
  return {
    titleTr: 'Toplam önerilen ek sefer',
    formulaTr: 'Σ günlük öneri; +1 → ham talep ≥ eşik, +2 → ham talep ≥ eşik + 15 puan',
    inputs: [
      { labelTr: 'Eşik', value: nPct(res.inputs.thresholdPct, 0) },
      { labelTr: 'Eşiği aşan gün', value: res.daysAboveThreshold },
      { labelTr: 'Gün sayısı', value: res.cells.length },
    ],
    resultLabelTr: 'Toplam ek sefer',
    resultValue: nInt(res.totalExtraTrips),
    basisTr: SEASON_BASIS_TR,
  };
}

export const SEASON_MULTIPLIER_SUMMARY_TR: readonly { labelTr: string; value: string }[] = [
  { labelTr: 'Dinî bayram günü (TR)', value: nDec(HOLIDAY_MULTIPLIERS.trReligious, 2) },
  { labelTr: 'Bayram arefesi (TR)', value: nDec(HOLIDAY_MULTIPLIERS.trArefe, 2) },
  { labelTr: 'Resmî tatil (TR / GR)', value: nDec(HOLIDAY_MULTIPLIERS.trNational, 2) },
  { labelTr: 'Paskalya haftası (GR)', value: nDec(HOLIDAY_MULTIPLIERS.grEasterWeek, 2) },
  { labelTr: 'Kaynak pazar tatili', value: nDec(HOLIDAY_MULTIPLIERS.sourceMarket, 2) },
  { labelTr: 'Cumartesi', value: nDec(WEEKEND_MULTIPLIERS.saturday, 2) },
  { labelTr: 'Pazar', value: nDec(WEEKEND_MULTIPLIERS.sunday, 2) },
];

export { parseIsoDay };
