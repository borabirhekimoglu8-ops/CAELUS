import type { CalcEvidence, EvidenceInput } from '../../platform/types';
import {
  BASIS_LABEL_TR,
  LAYTIME_ASSUMPTION_TR,
  fmtDaysFromMin,
  fmtUsd,
  formatDuration,
  formatIsoTr,
  type InvoiceLineId,
  type LaytimeResult,
} from './laytime';

const BASIS_NOTE =
  'Voyage charter laytime kuralları (BIMCO GENCON çerçevesi); referans hesap, charter-party hükümlerine göre doğrulanmalı.';

const days = (min: number): string => `${fmtDaysFromMin(min)} gün`;

function commonInputs(r: LaytimeResult): EvidenceInput[] {
  const i = r.input;
  const out: EvidenceInput[] = [
    { labelTr: 'NOR verildi', value: formatIsoTr(i.norIso) },
    {
      labelTr: 'Laytime başlangıcı',
      value:
        i.startMode === 'commencement'
          ? `${formatIsoTr(r.laytimeStartIso)} (işlem başlangıcı)`
          : `${formatIsoTr(r.laytimeStartIso)} (NOR + ${i.noticeHours} sa)`,
    },
    { labelTr: 'İşlem bitişi', value: formatIsoTr(i.completionIso) },
    {
      labelTr: 'Gün esası',
      value: `${BASIS_LABEL_TR[i.basis]}${i.weatherWorking ? ' · WWD' : ''}`,
    },
  ];
  return out;
}

export function laytimeLineEvidence(r: LaytimeResult, id: InvoiceLineId): CalcEvidence {
  const i = r.input;
  switch (id) {
    case 'allowed': {
      const a = i.allowance;
      return {
        titleTr: 'İzin verilen laytime',
        formulaTr:
          a.mode === 'rate'
            ? 'İzin verilen süre = Miktar ÷ Günlük yükleme/boşaltma oranı'
            : 'İzin verilen süre = Sabit saat ÷ 24',
        inputs:
          a.mode === 'rate'
            ? [
                { labelTr: 'Miktar', value: a.quantityMt, unit: 'MT' },
                { labelTr: 'Günlük oran', value: a.ratePerDayMt, unit: 'MT/gün' },
              ]
            : [{ labelTr: 'Sabit süre', value: a.hours, unit: 'saat' }],
        steps: [{ labelTr: 'Dakika', expression: 'süre × 1440', value: `${r.allowedMin.toLocaleString('tr-TR')} dk` }],
        resultLabelTr: 'İzin verilen laytime',
        resultValue: `${formatDuration(r.allowedMin)} (${days(r.allowedMin)})`,
        basisTr: `${LAYTIME_ASSUMPTION_TR}. ${BASIS_NOTE}`,
      };
    }
    case 'used':
      return {
        titleTr: 'Kullanılan laytime',
        formulaTr: 'Kullanılan = Laytime içinde sayılan süre (düşülenler çıkarıldıktan sonra, izin verilenle sınırlı)',
        inputs: commonInputs(r),
        steps: [
          { labelTr: 'Ham süre', expression: 'bitiş − başlangıç', value: formatDuration(r.grossMin) },
          { labelTr: 'Düşülen süre', expression: 'Pazar/tatil + hava + olay', value: formatDuration(r.excludedMin) },
          { labelTr: 'Sayılan toplam', expression: 'kullanılan + demurrage', value: formatDuration(r.countedMin) },
        ],
        resultLabelTr: 'Kullanılan laytime',
        resultValue: `${formatDuration(r.laytimeUsedMin)} (${days(r.laytimeUsedMin)})`,
        basisTr: BASIS_NOTE,
      };
    case 'excluded':
      return {
        titleTr: 'Düşülen süre',
        formulaTr: 'Düşülen = Pazar/tatil (SHEX) + kötü hava (WWD) + sayılmayan olaylar',
        inputs: [
          { labelTr: 'Pazar', value: formatDuration(r.excludedByReason.sunday) },
          { labelTr: 'Tatil', value: formatDuration(r.excludedByReason.holiday) },
          { labelTr: 'Kötü hava', value: formatDuration(r.excludedByReason.weather) },
          { labelTr: 'Sayılmayan olay', value: formatDuration(r.excludedByReason.event) },
          {
            labelTr: '“Once on demurrage” ile yok sayılan',
            value: formatDuration(r.ignoredExclusionMin),
          },
        ],
        resultLabelTr: 'Düşülen süre',
        resultValue: `${formatDuration(r.excludedMin)} (${days(r.excludedMin)})`,
        basisTr: i.onceOnDemurrage
          ? 'Once on demurrage, always on demurrage: laytime bittikten sonra hiçbir dışlama düşülmedi.'
          : 'Dışlamalar demurrage döneminde de uygulandı.',
      };
    case 'demurrage':
      return {
        titleTr: 'Demurrage',
        formulaTr: 'Demurrage = Demurrage süresi (dk) ÷ 1440 × Günlük oran',
        inputs: [
          { labelTr: 'Demurrage süresi', value: `${r.demurrageMin.toLocaleString('tr-TR')} dk` },
          { labelTr: 'Günlük oran', value: fmtUsd(r.demurrageRateUsdPerDay), unit: '/gün' },
          {
            labelTr: 'Laytime bitişi',
            value: r.expiryIso ? formatIsoTr(r.expiryIso) : 'Laytime bitmedi',
          },
        ],
        steps: [
          { labelTr: 'Pro-rata gün', expression: 'dk ÷ 1440', value: days(r.demurrageMin) },
          {
            labelTr: 'Tutar',
            expression: `${fmtDaysFromMin(r.demurrageMin)} × ${fmtUsd(r.demurrageRateUsdPerDay)}`,
            value: fmtUsd(r.demurrageAmountUsd),
          },
        ],
        resultLabelTr: 'Demurrage tutarı',
        resultValue: fmtUsd(r.demurrageAmountUsd),
        basisTr: `${LAYTIME_ASSUMPTION_TR} (günlük oran). Gün kesri saat/dakika hassasiyetiyle (pro-rata).`,
      };
    case 'despatch':
      return {
        titleTr: 'Despatch',
        formulaTr: 'Despatch = Kazanılan süre (dk) ÷ 1440 × Despatch oranı',
        inputs: [
          { labelTr: 'Kazanılan süre', value: `${r.savedMin.toLocaleString('tr-TR')} dk` },
          {
            labelTr: 'Despatch oranı',
            value: fmtUsd(r.despatchRateUsdPerDay),
            unit: i.despatchMode === 'half' ? '/gün (demurrage oranının yarısı)' : '/gün',
          },
        ],
        steps: [
          { labelTr: 'Pro-rata gün', expression: 'dk ÷ 1440', value: days(r.savedMin) },
          {
            labelTr: 'Tutar',
            expression: `${fmtDaysFromMin(r.savedMin)} × ${fmtUsd(r.despatchRateUsdPerDay)}`,
            value: fmtUsd(r.despatchAmountUsd),
          },
        ],
        resultLabelTr: 'Despatch tutarı',
        resultValue: fmtUsd(r.despatchAmountUsd),
        basisTr: `${LAYTIME_ASSUMPTION_TR} (despatch oranı). Despatch, laytime'dan kazanılan süre üzerinden armatör tarafından ödenir.`,
      };
    case 'net':
    default:
      return {
        titleTr: 'Net tutar',
        formulaTr: 'Net = Demurrage − Despatch (+ çarterer armatöre öder, − armatör çartereri öder)',
        inputs: [
          { labelTr: 'Demurrage', value: fmtUsd(r.demurrageAmountUsd) },
          { labelTr: 'Despatch', value: fmtUsd(r.despatchAmountUsd) },
        ],
        resultLabelTr: 'Net tutar',
        resultValue: fmtUsd(r.netUsd),
        basisTr: BASIS_NOTE,
      };
  }
}

export function laytimeTimeBarEvidence(r: LaytimeResult): CalcEvidence | undefined {
  const t = r.timeBar;
  if (!t) return undefined;
  return {
    titleTr: 'Talep süresi (zaman aşımı)',
    formulaTr: 'Son gün = İşlem bitişi + Talep süresi (gün); kalan = Son gün − Değerlendirme anı',
    inputs: [
      { labelTr: 'İşlem bitişi', value: formatIsoTr(r.input.completionIso) },
      { labelTr: 'Talep süresi', value: t.deadlineDays, unit: 'gün' },
      { labelTr: 'Uyarı eşiği', value: t.warnDays, unit: 'gün' },
      { labelTr: 'Değerlendirme anı', value: formatIsoTr(t.evaluationIso) },
    ],
    steps: [{ labelTr: 'Son gün', expression: 'bitiş + gün', value: formatIsoTr(t.deadlineIso) }],
    resultLabelTr: 'Durum',
    resultValue: t.messageTr,
    basisTr: t.assumptionTr,
  };
}

export function laytimeEventEvidence(r: LaytimeResult, eventId: string): CalcEvidence | undefined {
  const row = r.eventRows.find((e) => e.id === eventId);
  if (!row) return undefined;
  return {
    titleTr: row.labelTr,
    formulaTr: 'Düşülen = olayın laytime penceresindeki süresi, yalnızca charter-party istisnasıysa',
    inputs: [
      { labelTr: 'Başlangıç', value: formatIsoTr(row.startIso) },
      { labelTr: 'Bitiş', value: formatIsoTr(row.endIso) },
      { labelTr: 'Penceredeki süre', value: formatDuration(row.overlapMin) },
    ],
    resultLabelTr: 'Düşülen süre',
    resultValue: formatDuration(row.excludedMin),
    basisTr: r.input.onceOnDemurrage
      ? 'Laytime bittikten sonraki olaylar “once on demurrage” gereği düşülmez.'
      : BASIS_NOTE,
  };
}
