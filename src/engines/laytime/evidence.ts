import type { CalcEvidence, EvidenceInput } from '../../platform/types';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import {
  BASIS_LABEL_TR,
  laytimeAssumptionText,
  fmtDaysFromMin,
  fmtUsd,
  formatDuration,
  formatIsoTr,
  type InvoiceLineId,
  type LaytimeResult,
} from './laytime';

const basisNote = (): string =>
  pickLocaleText({
    tr: 'Voyage charter laytime kuralları (BIMCO GENCON çerçevesi); referans hesap, charter-party hükümlerine göre doğrulanmalı.',
    en: 'Voyage charter laytime rules (BIMCO GENCON framework); reference calculation subject to charter-party verification.',
  });

const days = (min: number): string =>
  `${fmtDaysFromMin(min)} ${pickLocaleText({ tr: 'gün', en: 'days' })}`;

const minsText = (min: number): string =>
  `${min.toLocaleString(getActiveIntlLocale())} ${pickLocaleText({ tr: 'dk', en: 'min' })}`;

function commonInputs(r: LaytimeResult): EvidenceInput[] {
  const i = r.input;
  const out: EvidenceInput[] = [
    { labelTr: pickLocaleText({ tr: 'NOR verildi', en: 'NOR tendered' }), value: formatIsoTr(i.norIso) },
    {
      labelTr: pickLocaleText({ tr: 'Laytime başlangıcı', en: 'Laytime commencement' }),
      value:
        i.startMode === 'commencement'
          ? pickLocaleText({
              tr: `${formatIsoTr(r.laytimeStartIso)} (işlem başlangıcı)`,
              en: `${formatIsoTr(r.laytimeStartIso)} (commencement of work)`,
            })
          : pickLocaleText({
              tr: `${formatIsoTr(r.laytimeStartIso)} (NOR + ${i.noticeHours} sa)`,
              en: `${formatIsoTr(r.laytimeStartIso)} (NOR + ${i.noticeHours} h)`,
            }),
    },
    { labelTr: pickLocaleText({ tr: 'İşlem bitişi', en: 'Completion' }), value: formatIsoTr(i.completionIso) },
    {
      labelTr: pickLocaleText({ tr: 'Gün esası', en: 'Day basis' }),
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
        titleTr: pickLocaleText({ tr: 'İzin verilen laytime', en: 'Allowed laytime' }),
        formulaTr:
          a.mode === 'rate'
            ? pickLocaleText({
                tr: 'İzin verilen süre = Miktar ÷ Günlük yükleme/boşaltma oranı',
                en: 'Allowed time = Cargo quantity ÷ Daily loading/discharging rate',
              })
            : pickLocaleText({
                tr: 'İzin verilen süre = Sabit saat ÷ 24',
                en: 'Allowed time = Fixed hours ÷ 24',
              }),
        inputs:
          a.mode === 'rate'
            ? [
                { labelTr: pickLocaleText({ tr: 'Miktar', en: 'Quantity' }), value: a.quantityMt, unit: 'MT' },
                {
                  labelTr: pickLocaleText({ tr: 'Günlük oran', en: 'Daily rate' }),
                  value: a.ratePerDayMt,
                  unit: pickLocaleText({ tr: 'MT/gün', en: 'MT/day' }),
                },
              ]
            : [
                {
                  labelTr: pickLocaleText({ tr: 'Sabit süre', en: 'Fixed duration' }),
                  value: a.hours,
                  unit: pickLocaleText({ tr: 'saat', en: 'hours' }),
                },
              ],
        steps: [
          {
            labelTr: pickLocaleText({ tr: 'Dakika', en: 'Minutes' }),
            expression: pickLocaleText({ tr: 'süre × 1440', en: 'days × 1440' }),
            value: minsText(r.allowedMin),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'İzin verilen laytime', en: 'Allowed laytime' }),
        resultValue: `${formatDuration(r.allowedMin)} (${days(r.allowedMin)})`,
        basisTr: `${laytimeAssumptionText()}. ${basisNote()}`,
      };
    }
    case 'used':
      return {
        titleTr: pickLocaleText({ tr: 'Kullanılan laytime', en: 'Laytime used' }),
        formulaTr: pickLocaleText({
          tr: 'Kullanılan = Laytime içinde sayılan süre (düşülenler çıkarıldıktan sonra, izin verilenle sınırlı)',
          en: 'Used = Time counted within laytime (after exclusions, capped at allowed laytime)',
        }),
        inputs: commonInputs(r),
        steps: [
          {
            labelTr: pickLocaleText({ tr: 'Ham süre', en: 'Gross span' }),
            expression: pickLocaleText({ tr: 'bitiş − başlangıç', en: 'completion − commencement' }),
            value: formatDuration(r.grossMin),
          },
          {
            labelTr: pickLocaleText({ tr: 'Düşülen süre', en: 'Excluded time' }),
            expression: pickLocaleText({ tr: 'Pazar/tatil + hava + olay', en: 'Sundays/holidays + weather + events' }),
            value: formatDuration(r.excludedMin),
          },
          {
            labelTr: pickLocaleText({ tr: 'Sayılan toplam', en: 'Total counted' }),
            expression: pickLocaleText({ tr: 'kullanılan + demurrage', en: 'used + demurrage' }),
            value: formatDuration(r.countedMin),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Kullanılan laytime', en: 'Laytime used' }),
        resultValue: `${formatDuration(r.laytimeUsedMin)} (${days(r.laytimeUsedMin)})`,
        basisTr: basisNote(),
      };
    case 'excluded':
      return {
        titleTr: pickLocaleText({ tr: 'Düşülen süre', en: 'Excluded time' }),
        formulaTr: pickLocaleText({
          tr: 'Düşülen = Pazar/tatil (SHEX) + kötü hava (WWD) + sayılmayan olaylar',
          en: 'Excluded = Sundays/holidays (SHEX) + bad weather (WWD) + excepted events',
        }),
        inputs: [
          { labelTr: pickLocaleText({ tr: 'Pazar', en: 'Sundays' }), value: formatDuration(r.excludedByReason.sunday) },
          { labelTr: pickLocaleText({ tr: 'Tatil', en: 'Holidays' }), value: formatDuration(r.excludedByReason.holiday) },
          { labelTr: pickLocaleText({ tr: 'Kötü hava', en: 'Bad weather' }), value: formatDuration(r.excludedByReason.weather) },
          { labelTr: pickLocaleText({ tr: 'Sayılmayan olay', en: 'Excluded events' }), value: formatDuration(r.excludedByReason.event) },
          {
            labelTr: pickLocaleText({
              tr: '“Once on demurrage” ile yok sayılan',
              en: 'Disregarded under "Once on demurrage"',
            }),
            value: formatDuration(r.ignoredExclusionMin),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Düşülen süre', en: 'Excluded time' }),
        resultValue: `${formatDuration(r.excludedMin)} (${days(r.excludedMin)})`,
        basisTr: i.onceOnDemurrage
          ? pickLocaleText({
              tr: 'Once on demurrage, always on demurrage: laytime bittikten sonra hiçbir dışlama düşülmedi.',
              en: 'Once on demurrage, always on demurrage: no exclusions deducted after laytime expired.',
            })
          : pickLocaleText({
              tr: 'Dışlamalar demurrage döneminde de uygulandı.',
              en: 'Exclusions continued to apply during the demurrage period.',
            }),
      };
    case 'demurrage':
      return {
        titleTr: 'Demurrage',
        formulaTr: pickLocaleText({
          tr: 'Demurrage = Demurrage süresi (dk) ÷ 1440 × Günlük oran',
          en: 'Demurrage = Demurrage time (min) ÷ 1440 × Daily rate',
        }),
        inputs: [
          { labelTr: pickLocaleText({ tr: 'Demurrage süresi', en: 'Demurrage duration' }), value: minsText(r.demurrageMin) },
          {
            labelTr: pickLocaleText({ tr: 'Günlük oran', en: 'Daily rate' }),
            value: fmtUsd(r.demurrageRateUsdPerDay),
            unit: pickLocaleText({ tr: '/gün', en: '/day' }),
          },
          {
            labelTr: pickLocaleText({ tr: 'Laytime bitişi', en: 'Laytime expiry' }),
            value: r.expiryIso
              ? formatIsoTr(r.expiryIso)
              : pickLocaleText({ tr: 'Laytime bitmedi', en: 'Laytime not exceeded' }),
          },
        ],
        steps: [
          {
            labelTr: pickLocaleText({ tr: 'Pro-rata gün', en: 'Pro-rata days' }),
            expression: pickLocaleText({ tr: 'dk ÷ 1440', en: 'min ÷ 1440' }),
            value: days(r.demurrageMin),
          },
          {
            labelTr: pickLocaleText({ tr: 'Tutar', en: 'Amount' }),
            expression: `${fmtDaysFromMin(r.demurrageMin)} × ${fmtUsd(r.demurrageRateUsdPerDay)}`,
            value: fmtUsd(r.demurrageAmountUsd),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Demurrage tutarı', en: 'Demurrage amount' }),
        resultValue: fmtUsd(r.demurrageAmountUsd),
        basisTr: pickLocaleText({
          tr: `${laytimeAssumptionText()} (günlük oran). Gün kesri saat/dakika hassasiyetiyle (pro-rata).`,
          en: `${laytimeAssumptionText()} (daily rate). Pro-rata calculation to minute precision.`,
        }),
      };
    case 'despatch':
      return {
        titleTr: 'Despatch',
        formulaTr: pickLocaleText({
          tr: 'Despatch = Kazanılan süre (dk) ÷ 1440 × Despatch oranı',
          en: 'Despatch = Time saved (min) ÷ 1440 × Despatch rate',
        }),
        inputs: [
          { labelTr: pickLocaleText({ tr: 'Kazanılan süre', en: 'Time saved' }), value: minsText(r.savedMin) },
          {
            labelTr: pickLocaleText({ tr: 'Despatch oranı', en: 'Despatch rate' }),
            value: fmtUsd(r.despatchRateUsdPerDay),
            unit:
              i.despatchMode === 'half'
                ? pickLocaleText({
                    tr: '/gün (demurrage oranının yarısı)',
                    en: '/day (half demurrage rate)',
                  })
                : pickLocaleText({ tr: '/gün', en: '/day' }),
          },
        ],
        steps: [
          {
            labelTr: pickLocaleText({ tr: 'Pro-rata gün', en: 'Pro-rata days' }),
            expression: pickLocaleText({ tr: 'dk ÷ 1440', en: 'min ÷ 1440' }),
            value: days(r.savedMin),
          },
          {
            labelTr: pickLocaleText({ tr: 'Tutar', en: 'Amount' }),
            expression: `${fmtDaysFromMin(r.savedMin)} × ${fmtUsd(r.despatchRateUsdPerDay)}`,
            value: fmtUsd(r.despatchAmountUsd),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Despatch tutarı', en: 'Despatch amount' }),
        resultValue: fmtUsd(r.despatchAmountUsd),
        basisTr: pickLocaleText({
          tr: `${laytimeAssumptionText()} (despatch oranı). Despatch, laytime'dan kazanılan süre üzerinden armatör tarafından ödenir.`,
          en: `${laytimeAssumptionText()} (despatch rate). Despatch is payable by owners for laytime saved.`,
        }),
      };
    case 'net':
    default:
      return {
        titleTr: pickLocaleText({ tr: 'Net tutar', en: 'Net balance' }),
        formulaTr: pickLocaleText({
          tr: 'Net = Demurrage − Despatch (+ çarterer armatöre öder, − armatör çartereri öder)',
          en: 'Net = Demurrage − Despatch (+ payable by charterer to owner, − payable by owner to charterer)',
        }),
        inputs: [
          { labelTr: 'Demurrage', value: fmtUsd(r.demurrageAmountUsd) },
          { labelTr: 'Despatch', value: fmtUsd(r.despatchAmountUsd) },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Net tutar', en: 'Net balance' }),
        resultValue: fmtUsd(r.netUsd),
        basisTr: basisNote(),
      };
  }
}

export function laytimeTimeBarEvidence(r: LaytimeResult): CalcEvidence | undefined {
  const t = r.timeBar;
  if (!t) return undefined;
  const daysUnit = pickLocaleText({ tr: 'gün', en: 'days' });
  return {
    titleTr: pickLocaleText({ tr: 'Talep süresi (zaman aşımı)', en: 'Claim time-bar' }),
    formulaTr: pickLocaleText({
      tr: 'Son gün = İşlem bitişi + Talep süresi (gün); kalan = Son gün − Değerlendirme anı',
      en: 'Deadline = Completion + Time-bar limit (days); remaining = Deadline − Evaluation time',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'İşlem bitişi', en: 'Completion' }), value: formatIsoTr(r.input.completionIso) },
      { labelTr: pickLocaleText({ tr: 'Talep süresi', en: 'Time-bar limit' }), value: t.deadlineDays, unit: daysUnit },
      { labelTr: pickLocaleText({ tr: 'Uyarı eşiği', en: 'Warning threshold' }), value: t.warnDays, unit: daysUnit },
      { labelTr: pickLocaleText({ tr: 'Değerlendirme anı', en: 'Evaluation timestamp' }), value: formatIsoTr(t.evaluationIso) },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Son gün', en: 'Deadline' }),
        expression: pickLocaleText({ tr: 'bitiş + gün', en: 'completion + days' }),
        value: formatIsoTr(t.deadlineIso),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Durum', en: 'Status' }),
    resultValue: t.messageTr,
    basisTr: t.assumptionTr,
  };
}

export function laytimeEventEvidence(r: LaytimeResult, eventId: string): CalcEvidence | undefined {
  const row = r.eventRows.find((e) => e.id === eventId);
  if (!row) return undefined;
  return {
    titleTr: row.labelTr,
    formulaTr: pickLocaleText({
      tr: 'Düşülen = olayın laytime penceresindeki süresi, yalnızca charter-party istisnasıysa',
      en: 'Excluded = overlap with laytime window when excepted under charter-party terms',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Başlangıç', en: 'Start' }), value: formatIsoTr(row.startIso) },
      { labelTr: pickLocaleText({ tr: 'Bitiş', en: 'End' }), value: formatIsoTr(row.endIso) },
      { labelTr: pickLocaleText({ tr: 'Penceredeki süre', en: 'Window overlap' }), value: formatDuration(row.overlapMin) },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Düşülen süre', en: 'Excluded time' }),
    resultValue: formatDuration(row.excludedMin),
    basisTr: r.input.onceOnDemurrage
      ? pickLocaleText({
          tr: 'Laytime bittikten sonraki olaylar “once on demurrage” gereği düşülmez.',
          en: 'Events occurring after laytime expiry are not deducted under "once on demurrage".',
        })
      : basisNote(),
  };
}
