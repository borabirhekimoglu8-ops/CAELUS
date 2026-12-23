import { pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, BriefingItem, CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { compareOtaTerms, DEFAULT_CASH_ASSUMPTIONS, type CashflowInputs } from '../../engines/financeCrewSeason/cashflow';
import { buildCashflowInputs } from '../../engines/financeCrewSeason/cashflowInputs';
import { computeSeasonHeatmap } from '../../engines/financeCrewSeason/heatmap';
import { routeScope } from '../../engines/financeCrewSeason/routeScope';
import { peekOrPrefetchHolidayPacks } from '../../services/holidayPacks';
import { localDayNumber } from '../../engines/financeCrewSeason/dateUtil';
import { buildSampleRoster, evaluateMember, summarizeRoster } from '../../engines/financeCrewSeason/stcw';
import { checkRestCompliance, planFromTemplate } from '../../engines/financeCrewSeason/restHours';
import { peakFundingEvidence } from '../../engines/financeCrewSeason/evidence';
import {
  fmtIsoDateLocale,
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocalePct,
  fmtLocaleSignedEur,
  localizeMonthAbbrevString,
} from '../screenLocale';

const INT_FMT = '#,##0';

/** 52-week cash flow: Net and Cumulative columns carry live formulas (row = index + 2). */
export function cashBoardSection(ctx: BaseContext): BoardSection | null {
  const inp = buildCashflowInputs(ctx);
  if (!inp) return null;
  const cmp = compareOtaTerms(inp);
  const r = cmp.t30;
  const weekPrefix = pickLocaleText({ tr: 'H', en: 'W', el: 'Ε', fr: 'S' });
  const rows = r.weeks.map((w, i) => {
    const row = i + 2;
    const cum = i === 0 ? `D${row}+${inp.openingCashEur}` : `E${row - 1}+D${row}`;
    return [
      `${weekPrefix}${w.index + 1} (${w.startIso})`,
      w.inflowEur,
      w.outflowEur,
      { formula: `B${row}-C${row}`, result: w.netEur },
      { formula: cum, result: w.cumulativeEur },
    ];
  });
  return {
    id: 'finance-cash-52w',
    titleTr: pickLocaleText({
      tr: '52 haftalık nakit akışı',
      en: '52-week cash flow',
      el: 'Ταμειακές ροές 52 εβδομάδων',
      fr: 'Flux de trésorerie 52 semaines',
    }),
    summaryTr: pickLocaleText({
      tr: `OTA T+30 ile en düşük nakit ${fmtLocaleSignedEur(r.minCashEur, 'tr')} (hafta ${r.minCashWeekIndex + 1}); tampon ${fmtLocaleEur(inp.bufferEur, 'tr')} altında ${r.crunchWeeks.length} hafta, zirve fonlama ${fmtLocaleEur(r.peakFundingNeedEur, 'tr')}. T+15 ile zirve fonlama ${fmtLocaleEur(cmp.t15.peakFundingNeedEur, 'tr')}.`,
      en: `Under OTA T+30, lowest cash is ${fmtLocaleSignedEur(r.minCashEur, 'en')} (week ${r.minCashWeekIndex + 1}); ${r.crunchWeeks.length} week(s) below ${fmtLocaleEur(inp.bufferEur, 'en')} buffer, peak funding need ${fmtLocaleEur(r.peakFundingNeedEur, 'en')}. Under T+15 peak funding is ${fmtLocaleEur(cmp.t15.peakFundingNeedEur, 'en')}.`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Lowest cash balance' }),
        valueText: fmtLocaleSignedEur(r.minCashEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Zirve fonlama (T+30)', en: 'Peak funding (T+30)' }),
        valueText: fmtLocaleEur(r.peakFundingNeedEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Zirve fonlama (T+15)', en: 'Peak funding (T+15)' }),
        valueText: fmtLocaleEur(cmp.t15.peakFundingNeedEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kapanış nakdi', en: 'Closing cash' }),
        valueText: fmtLocaleSignedEur(r.closingCashEur),
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Hafta', en: 'Week' }),
        pickLocaleText({ tr: 'Giriş (€)', en: 'Inflow (€)' }),
        pickLocaleText({ tr: 'Çıkış (€)', en: 'Outflow (€)' }),
        pickLocaleText({ tr: 'Net (€)', en: 'Net (€)' }),
        pickLocaleText({ tr: 'Kümülatif nakit (€)', en: 'Cumulative cash (€)' }),
      ],
      rows,
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: INT_FMT, 2: INT_FMT, 3: INT_FMT, 4: INT_FMT },
    },
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'CAELUS 52 haftalık nakit modeli (kullanıcı açılış nakdi ve tampon)',
        en: 'CAELUS 52-week cash model (user opening balance & buffer)',
      }),
      ctx.now(),
      70
    ),
  };
}

/** Season and holidays of the open route's ports. */
function routeSeasonInputs(ctx: BaseContext) {
  const scope = routeScope(ctx);
  return { ...scope, holidayPacks: peekOrPrefetchHolidayPacks(scope.countries) };
}

/** Names the countries whose holidays are left out of the figures. */
function holidayGapText(missing: readonly string[]): { tr: string; en: string } {
  if (missing.length === 0) return { tr: '', en: '' };
  return {
    tr: ` Tatil takvimi hesaba katılmayan ülkeler: ${missing.join(', ')}.`,
    en: ` Holidays not counted for: ${missing.join(', ')}.`,
  };
}

/** Seasonal extra trips summary: monthly table with live ROUND and SUM formulas. */
export function seasonBoardSection(ctx: BaseContext): BoardSection {
  const res = computeSeasonHeatmap({
    startDayNumber: localDayNumber(ctx.now()),
    baseLoadFactorPct: ctx.params.expectedLoadFactorPct,
    thresholdPct: 85,
    ...routeSeasonInputs(ctx),
  });
  const gap = holidayGapText(res.missingCountries);
  const n = res.months.length;
  const rows: BoardSection['table'] extends infer T ? (T extends { rows: infer R } ? R : never) : never = [
    ...res.months.map((m, i) => {
      const row = i + 2;
      return [
        localizeMonthAbbrevString(m.labelTr),
        m.days,
        m.sumOccupancyPct,
        { formula: `ROUND(C${row}/B${row},1)`, result: m.avgOccupancyPct },
        m.extraTrips,
      ];
    }),
    [
      pickLocaleText({ tr: 'Toplam', en: 'Total' }),
      { formula: `SUM(B2:B${n + 1})`, result: res.months.reduce((a, m) => a + m.days, 0) },
      {
        formula: `SUM(C2:C${n + 1})`,
        result: Math.round(res.months.reduce((a, m) => a + m.sumOccupancyPct, 0) * 10) / 10,
      },
      {
        formula: `ROUND(C${n + 2}/B${n + 2},1)`,
        result:
          Math.round(
            (res.months.reduce((a, m) => a + m.sumOccupancyPct, 0) /
              res.months.reduce((a, m) => a + m.days, 0)) *
              10
          ) / 10,
      },
      { formula: `SUM(E2:E${n + 1})`, result: res.totalExtraTrips },
    ],
  ];
  return {
    id: 'season-extra-trips',
    titleTr: pickLocaleText({
      tr: 'Sezon ve ek sefer özeti',
      en: 'Seasonality & extra sailings summary',
    }),
    summaryTr: pickLocaleText({
      tr: `365 günde eşik %85 üstünde ${res.daysAboveThreshold} gün; toplam ${res.totalExtraTrips} ek sefer önerisi, zirve talep ${fmtLocalePct(res.peak.demandPct, 0, 'tr')} (${fmtIsoDateLocale(res.peak.iso, 'tr')}).${gap.tr}`,
      en: `${res.daysAboveThreshold} days exceed the 85% threshold over 365 days; ${res.totalExtraTrips} extra sailings recommended, peak demand ${fmtLocalePct(res.peak.demandPct, 0, 'en')} (${fmtIsoDateLocale(res.peak.iso, 'en')}).${gap.en}`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Önerilen ek sefer', en: 'Recommended extra sailings' }),
        valueText: fmtLocaleInt(res.totalExtraTrips),
      },
      {
        labelTr: pickLocaleText({ tr: 'Eşiği aşan gün', en: 'Days above threshold' }),
        valueText: fmtLocaleInt(res.daysAboveThreshold),
      },
      {
        labelTr: pickLocaleText({ tr: 'Zirve talep', en: 'Peak demand' }),
        valueText: fmtLocalePct(res.peak.demandPct, 0),
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Ay', en: 'Month' }),
        pickLocaleText({ tr: 'Gün', en: 'Days' }),
        pickLocaleText({ tr: 'Σ doluluk (puan)', en: 'Σ load (pts)' }),
        pickLocaleText({ tr: 'Ort. doluluk (%)', en: 'Avg. load (%)' }),
        pickLocaleText({ tr: 'Ek sefer', en: 'Extra trips' }),
      ],
      rows,
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0', 2: '#,##0.0', 3: '0.0', 4: '0' },
    },
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'CAELUS sezon eğrisi + resmî tatil takvimi',
        en: 'CAELUS seasonal demand curve + public holiday calendar',
      }),
      ctx.now(),
      65
    ),
  };
}

/** Crew certificates & watch schedule (Local Crew Vault — USER_VAULT). */
export function crewBoardSection(ctx: BaseContext): BoardSection {
  const today = localDayNumber(ctx.now());
  const evals = buildSampleRoster(ctx.now()).map((m) => evaluateMember(m, today));
  const s = summarizeRoster(evals);
  const rest = checkRestCompliance(planFromTemplate('on4off8'), { cyclic: true });
  const bands: [string, number][] = [
    [pickLocaleText({ tr: 'Süresi dolan', en: 'Expired' }), s.expired],
    [pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days' }), s.d30],
    [pickLocaleText({ tr: '60 gün içinde', en: 'Within 60 days' }), s.d60],
    [pickLocaleText({ tr: '90 gün içinde', en: 'Within 90 days' }), s.d90],
    [pickLocaleText({ tr: 'Geçerli (90 günden uzun)', en: 'Valid (>90 days)' }), s.valid],
  ];
  const total = bands.reduce((a, [, v]) => a + v, 0);
  const rows = [
    ...bands.map(([label, v], i) => [
      label,
      v,
      { formula: `IF($B$7=0,0,B${i + 2}/$B$7)`, result: total > 0 ? v / total : 0 },
    ]),
    [
      pickLocaleText({ tr: 'Toplam belge', en: 'Total certificates' }),
      { formula: 'SUM(B2:B6)', result: total },
      { formula: 'SUM(C2:C6)', result: total > 0 ? 1 : 0 },
    ],
  ];
  return {
    id: 'crew-certificates',
    titleTr: pickLocaleText({
      tr: 'Mürettebat STCW sertifika ve nöbet durumu',
      en: 'Crew STCW certificates & watch compliance',
    }),
    summaryTr:
      total > 0
        ? pickLocaleText({
            tr: `Kasada kayıtlı ${total} belgeden ${s.expired} süresi dolmuş, ${s.d30} tanesi 30 gün içinde bitiyor; 4/8 nöbet şablonu STCW dinlenme denetiminde ${rest.compliant ? 'uygun' : 'ihlalli'}.`,
            en: `Of ${total} vaulted crew records, ${s.expired} expired and ${s.d30} expire within 30 days; 4/8 watch schedule is STCW rest-hour ${rest.compliant ? 'compliant' : 'non-compliant'}.`,
          })
        : pickLocaleText({
            tr: `Kasada henüz kayıtlı mürettebat belgesi bulunmuyor (0 belge); 4/8 nöbet şablonu STCW dinlenme denetiminde ${rest.compliant ? 'uygun' : 'ihlalli'}.`,
            en: `No crew certificates recorded in vault yet (0 records); 4/8 watch schedule is STCW rest-hour ${rest.compliant ? 'compliant' : 'non-compliant'}.`,
          }),
    kpis: [
      { labelTr: pickLocaleText({ tr: 'Süresi dolan', en: 'Expired' }), valueText: fmtLocaleInt(s.expired) },
      { labelTr: pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days' }), valueText: fmtLocaleInt(s.d30) },
      {
        labelTr: pickLocaleText({ tr: 'Haftalık dinlenme', en: 'Weekly rest' }),
        valueText: pickLocaleText({
          tr: `${rest.totalRestHours} sa (alt sınır 77)`,
          en: `${rest.totalRestHours} h (min 77)`,
        }),
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Durum', en: 'Status' }),
        pickLocaleText({ tr: 'Belge adedi', en: 'Count' }),
        pickLocaleText({ tr: 'Pay', en: 'Share' }),
      ],
      rows,
      numericColumns: [1, 2],
      columnFormats: { 1: '0', 2: '0.0%' },
    },
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları',
        en: 'Local Crew Vault (USER_VAULT) + STCW / MLC rules',
      }),
      ctx.now(),
      60
    ),
  };
}

export function wave1BoardSections(ctx: BaseContext): BoardSection[] {
  const out: BoardSection[] = [];
  const cash = cashBoardSection(ctx);
  if (cash) out.push(cash);
  out.push(seasonBoardSection(ctx), crewBoardSection(ctx));
  return out;
}

/** Nakit girdileri hâlâ örnek varsayımlar mı (açılış nakdi, aylık maaş ve tampon kullanıcıdan gelmedi)? */
export function usesSampleCashAssumptions(
  inp: Pick<CashflowInputs, 'openingCashEur' | 'monthlyPayrollEur' | 'bufferEur'>
): boolean {
  return (
    inp.openingCashEur === DEFAULT_CASH_ASSUMPTIONS.openingCashEur &&
    inp.monthlyPayrollEur === DEFAULT_CASH_ASSUMPTIONS.monthlyPayrollEur &&
    inp.bufferEur === DEFAULT_CASH_ASSUMPTIONS.bufferEur
  );
}

export function wave1BriefingItems(ctx: BaseContext): BriefingItem[] {
  const items: BriefingItem[] = [];
  const inp = buildCashflowInputs(ctx);
  // Açılış nakdi, maaş ve teminat henüz kullanıcıdan alınmıyor; hepsi örnek varsayım. Sabah özetinde
  // örnek rakamlarla nakit uyarısı göstermiyoruz. Nakit ekranı varsayımları ayrıca etiketliyor.
  if (inp && !usesSampleCashAssumptions(inp)) {
    const r = compareOtaTerms(inp).t30;
    if (r.crunchWeeks.length > 0) {
      items.push({
        id: 'finance-cash-crunch',
        severity: r.peakCashDeficitEur > 0 ? 'critical' : 'attention',
        titleTr: pickLocaleText({
          tr: `Nakit ${r.crunchWeeks.length} hafta güvenlik tamponunun altında`,
          en: `Cash balance falls below safety buffer for ${r.crunchWeeks.length} week(s)`,
        }),
        detailTr: pickLocaleText({
          tr: `En düşük nakit ${fmtLocaleSignedEur(r.minCashEur, 'tr')} (hafta ${r.minCashWeekIndex + 1}); zirve fonlama ihtiyacı ${fmtLocaleEur(r.peakFundingNeedEur, 'tr')}.`,
          en: `Lowest cash ${fmtLocaleSignedEur(r.minCashEur, 'en')} (week ${r.minCashWeekIndex + 1}); peak funding need ${fmtLocaleEur(r.peakFundingNeedEur, 'en')}.`,
        }),
        target: { moduleId: 'finance_cash', screenId: 'cashflow' },
        roles: ['executive'],
        provenance: modelProvenance(
          pickLocaleText({ tr: 'CAELUS 52 haftalık nakit modeli', en: 'CAELUS 52-week cash model' }),
          ctx.now(),
          70
        ),
        evidence: peakFundingEvidence(r),
      });
    }
  }
  const today = localDayNumber(ctx.now());
  const season = computeSeasonHeatmap({
    startDayNumber: today,
    days: 30,
    baseLoadFactorPct: ctx.params.expectedLoadFactorPct,
    thresholdPct: 85,
    ...routeSeasonInputs(ctx),
  });
  if (season.totalExtraTrips > 0) {
    const gap = holidayGapText(season.missingCountries);
    const ev: CalcEvidence = {
      titleTr: pickLocaleText({
        tr: 'Önümüzdeki 30 gün — ek sefer önerisi',
        en: 'Next 30 days — extra sailing recommendation',
      }),
      formulaTr: pickLocaleText({
        tr: 'Talep = Beklenen doluluk × Sezon endeksi × Tatil çarpanı × Hafta sonu çarpanı; talep ≥ %85 → +1 sefer',
        en: 'Demand = Expected load × Season index × Holiday factor × Weekend factor; demand ≥ 85% → +1 sailing',
      }),
      inputs: [
        {
          labelTr: pickLocaleText({ tr: 'Beklenen ortalama doluluk', en: 'Expected average load' }),
          value: fmtLocalePct(ctx.params.expectedLoadFactorPct, 0),
        },
        {
          labelTr: pickLocaleText({ tr: 'Eşiği aşan gün', en: 'Days above threshold' }),
          value: season.daysAboveThreshold,
        },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Önerilen ek sefer', en: 'Recommended extra sailings' }),
      resultValue: fmtLocaleInt(season.totalExtraTrips),
      basisTr: pickLocaleText({
        tr: 'CAELUS sezon eğrisi (model varsayımı) ve resmî tatil takvimi',
        en: 'CAELUS seasonal curve (model assumption) and public holiday calendar',
      }),
    };
    items.push({
      id: 'season-extra-trips-30d',
      severity: 'info',
      titleTr: pickLocaleText({
        tr: `Önümüzdeki 30 günde ${season.totalExtraTrips} ek sefer önerisi`,
        en: `${season.totalExtraTrips} extra sailing(s) recommended over the next 30 days`,
      }),
      detailTr: pickLocaleText({
        tr: `${season.daysAboveThreshold} günde talep %85 eşiğini aşıyor; zirve ${fmtLocalePct(season.peak.demandPct, 0, 'tr')} (${fmtIsoDateLocale(season.peak.iso, 'tr')}).${gap.tr}`,
        en: `Demand exceeds 85% on ${season.daysAboveThreshold} day(s); peak ${fmtLocalePct(season.peak.demandPct, 0, 'en')} (${fmtIsoDateLocale(season.peak.iso, 'en')}).${gap.en}`,
      }),
      target: { moduleId: 'season_calendar', screenId: 'heatmap' },
      roles: ['executive', 'operations_captain'],
      provenance: modelProvenance(
        pickLocaleText({
          tr: 'CAELUS sezon eğrisi + resmî tatil takvimi',
          en: 'CAELUS seasonal curve + public holiday calendar',
        }),
        ctx.now(),
        65
      ),
      evidence: ev,
    });
  }
  const roster = buildSampleRoster(ctx.now()).map((m) => evaluateMember(m, today));
  const rs = summarizeRoster(roster);
  if (rs.expired + rs.d30 > 0) {
    items.push({
      id: 'crew-cert-30d',
      severity: rs.expired > 0 ? 'critical' : 'attention',
      titleTr: pickLocaleText({
        tr: `Mürettebat kasasında ${rs.expired + rs.d30} belge süresi doldu ya da 30 gün içinde bitiyor`,
        en: `${rs.expired + rs.d30} crew certificate(s) expired or expiring within 30 days`,
      }),
      detailTr: pickLocaleText({
        tr: 'Yerel Mürettebat Kasasına (USER_VAULT) girilen STCW / MLC belge bitiş tarihlerinden hesaplandı.',
        en: 'Computed from STCW / MLC certificate expiry dates stored in the Local Crew Vault (USER_VAULT).',
      }),
      target: { moduleId: 'crew_stcw', screenId: 'matrix' },
      roles: ['compliance_class', 'operations_captain'],
      provenance: modelProvenance(
        pickLocaleText({
          tr: 'Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları',
          en: 'Local Crew Vault (USER_VAULT) + STCW / MLC rules',
        }),
        ctx.now(),
        55
      ),
      evidence: {
        titleTr: pickLocaleText({
          tr: 'Mürettebat STCW sertifika özeti',
          en: 'Crew STCW certificate summary',
        }),
        formulaTr: pickLocaleText({
          tr: 'Kalan gün = Bitiş tarihi − Bugün; ≤30 gün → kırmızı bant',
          en: 'Days remaining = Expiry date − Today; ≤30 days → critical band',
        }),
        inputs: [
          { labelTr: pickLocaleText({ tr: 'Süresi dolan', en: 'Expired' }), value: rs.expired },
          { labelTr: pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days' }), value: rs.d30 },
          { labelTr: pickLocaleText({ tr: 'Toplam belge', en: 'Total certificates' }), value: rs.docs },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Dikkat gerektiren belge', en: 'Certificates requiring attention' }),
        resultValue: fmtLocaleInt(rs.expired + rs.d30),
        basisTr: pickLocaleText({
          tr: 'STCW II/2, III/2, A-VIII/1; MLC 2006 Standart A1.2 — USER_VAULT',
          en: 'STCW II/2, III/2, A-VIII/1; MLC 2006 Standard A1.2 — USER_VAULT',
        }),
      },
    });
  }
  return items.slice(0, 3);
}
