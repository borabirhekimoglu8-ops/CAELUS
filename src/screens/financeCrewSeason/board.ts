import type { BaseContext, BoardSection, BriefingItem, CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { compareOtaTerms } from '../../engines/financeCrewSeason/cashflow';
import { buildCashflowInputs } from '../../engines/financeCrewSeason/cashflowInputs';
import { computeSeasonHeatmap } from '../../engines/financeCrewSeason/heatmap';
import { fmtIsoTr, localDayNumber } from '../../engines/financeCrewSeason/dateUtil';
import { buildSampleRoster, evaluateMember, summarizeRoster } from '../../engines/financeCrewSeason/stcw';
import { checkRestCompliance, planFromTemplate } from '../../engines/financeCrewSeason/restHours';
import { nEur, nInt, nPct, nSignedEur } from '../../engines/financeCrewSeason/format';
import { peakFundingEvidence } from '../../engines/financeCrewSeason/evidence';

const INT_FMT = '#,##0';

/** 52 haftalık nakit: Net ve Kümülatif sütunları canlı formüldür (satır numarası = indeks + 2). */
export function cashBoardSection(ctx: BaseContext): BoardSection | null {
  const inp = buildCashflowInputs(ctx);
  if (!inp) return null;
  const cmp = compareOtaTerms(inp);
  const r = cmp.t30;
  const rows = r.weeks.map((w, i) => {
    const row = i + 2;
    const cum = i === 0 ? `D${row}+${inp.openingCashEur}` : `E${row - 1}+D${row}`;
    return [
      `H${w.index + 1} (${w.startIso})`,
      w.inflowEur,
      w.outflowEur,
      { formula: `B${row}-C${row}`, result: w.netEur },
      { formula: cum, result: w.cumulativeEur },
    ];
  });
  return {
    id: 'finance-cash-52w',
    titleTr: '52 haftalık nakit akışı',
    summaryTr: `OTA T+30 ile en düşük nakit ${nSignedEur(r.minCashEur)} (hafta ${r.minCashWeekIndex + 1}); tampon ${nEur(inp.bufferEur)} altında ${r.crunchWeeks.length} hafta, zirve fonlama ${nEur(r.peakFundingNeedEur)}. T+15 ile zirve fonlama ${nEur(cmp.t15.peakFundingNeedEur)}.`,
    kpis: [
      { labelTr: 'En düşük nakit', valueText: nSignedEur(r.minCashEur) },
      { labelTr: 'Zirve fonlama (T+30)', valueText: nEur(r.peakFundingNeedEur) },
      { labelTr: 'Zirve fonlama (T+15)', valueText: nEur(cmp.t15.peakFundingNeedEur) },
      { labelTr: 'Kapanış nakdi', valueText: nSignedEur(r.closingCashEur) },
    ],
    table: {
      headersTr: ['Hafta', 'Giriş (€)', 'Çıkış (€)', 'Net (€)', 'Kümülatif nakit (€)'],
      rows,
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: INT_FMT, 2: INT_FMT, 3: INT_FMT, 4: INT_FMT },
    },
    provenance: modelProvenance('CAELUS 52 haftalık nakit modeli (örnek açılış nakdi ve tampon)', ctx.now(), 70),
  };
}

/** Ek sefer özeti: aylık tablo; Ort. doluluk = ROUND(Σ/gün, 1), son satır SUM. */
export function seasonBoardSection(ctx: BaseContext): BoardSection {
  const res = computeSeasonHeatmap({
    startDayNumber: localDayNumber(ctx.now()),
    baseLoadFactorPct: ctx.params.expectedLoadFactorPct,
    thresholdPct: 85,
  });
  const n = res.months.length;
  const rows: BoardSection['table'] extends infer T ? (T extends { rows: infer R } ? R : never) : never = [
    ...res.months.map((m, i) => {
      const row = i + 2;
      return [
        m.labelTr,
        m.days,
        m.sumOccupancyPct,
        { formula: `ROUND(C${row}/B${row},1)`, result: m.avgOccupancyPct },
        m.extraTrips,
      ];
    }),
    [
      'Toplam',
      { formula: `SUM(B2:B${n + 1})`, result: res.months.reduce((a, m) => a + m.days, 0) },
      { formula: `SUM(C2:C${n + 1})`, result: Math.round(res.months.reduce((a, m) => a + m.sumOccupancyPct, 0) * 10) / 10 },
      { formula: `ROUND(C${n + 2}/B${n + 2},1)`, result: Math.round((res.months.reduce((a, m) => a + m.sumOccupancyPct, 0) / res.months.reduce((a, m) => a + m.days, 0)) * 10) / 10 },
      { formula: `SUM(E2:E${n + 1})`, result: res.totalExtraTrips },
    ],
  ];
  return {
    id: 'season-extra-trips',
    titleTr: 'Sezon ve ek sefer özeti',
    summaryTr: `365 günde eşik %85 üstünde ${res.daysAboveThreshold} gün; toplam ${res.totalExtraTrips} ek sefer önerisi, zirve talep ${nPct(res.peak.demandPct, 0)} (${fmtIsoTr(res.peak.iso)}).`,
    kpis: [
      { labelTr: 'Önerilen ek sefer', valueText: nInt(res.totalExtraTrips) },
      { labelTr: 'Eşiği aşan gün', valueText: nInt(res.daysAboveThreshold) },
      { labelTr: 'Zirve talep', valueText: nPct(res.peak.demandPct, 0) },
    ],
    table: {
      headersTr: ['Ay', 'Gün', 'Σ doluluk (puan)', 'Ort. doluluk (%)', 'Ek sefer'],
      rows,
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0', 2: '#,##0.0', 3: '0.0', 4: '0' },
    },
    provenance: modelProvenance('CAELUS sezon eğrisi + resmî tatil takvimi', ctx.now(), 65),
  };
}

/** Sertifika / nöbet: bant adetleri + SUM ve pay formülleri (Yerel Mürettebat Kasası — USER_VAULT). */
export function crewBoardSection(ctx: BaseContext): BoardSection {
  const today = localDayNumber(ctx.now());
  const evals = buildSampleRoster(ctx.now()).map((m) => evaluateMember(m, today));
  const s = summarizeRoster(evals);
  const rest = checkRestCompliance(planFromTemplate('on4off8'), { cyclic: true });
  const bands: [string, number][] = [
    ['Süresi dolan', s.expired],
    ['30 gün içinde', s.d30],
    ['60 gün içinde', s.d60],
    ['90 gün içinde', s.d90],
    ['Geçerli (90 günden uzun)', s.valid],
  ];
  const total = bands.reduce((a, [, v]) => a + v, 0);
  const rows = [
    ...bands.map(([label, v], i) => [
      label,
      v,
      { formula: `IF($B$7=0,0,B${i + 2}/$B$7)`, result: total > 0 ? v / total : 0 },
    ]),
    ['Toplam belge', { formula: 'SUM(B2:B6)', result: total }, { formula: 'SUM(C2:C6)', result: total > 0 ? 1 : 0 }],
  ];
  return {
    id: 'crew-certificates',
    titleTr: 'Mürettebat STCW sertifika ve nöbet durumu',
    summaryTr:
      total > 0
        ? `Kasada kayıtlı ${total} belgeden ${s.expired} süresi dolmuş, ${s.d30} tanesi 30 gün içinde bitiyor; 4/8 nöbet şablonu STCW dinlenme denetiminde ${rest.compliant ? 'uygun' : 'ihlalli'}.`
        : `Kasada henüz kayıtlı mürettebat belgesi bulunmuyor (0 belge); 4/8 nöbet şablonu STCW dinlenme denetiminde ${rest.compliant ? 'uygun' : 'ihlalli'}.`,
    kpis: [
      { labelTr: 'Süresi dolan', valueText: nInt(s.expired) },
      { labelTr: '30 gün içinde', valueText: nInt(s.d30) },
      { labelTr: 'Haftalık dinlenme', valueText: `${rest.totalRestHours} sa (alt sınır 77)` },
    ],
    table: {
      headersTr: ['Durum', 'Belge adedi', 'Pay'],
      rows,
      numericColumns: [1, 2],
      columnFormats: { 1: '0', 2: '0.0%' },
    },
    provenance: modelProvenance('Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları', ctx.now(), 60),
  };
}

export function wave1BoardSections(ctx: BaseContext): BoardSection[] {
  const out: BoardSection[] = [];
  const cash = cashBoardSection(ctx);
  if (cash) out.push(cash);
  out.push(seasonBoardSection(ctx), crewBoardSection(ctx));
  return out;
}

export function wave1BriefingItems(ctx: BaseContext): BriefingItem[] {
  const items: BriefingItem[] = [];
  const inp = buildCashflowInputs(ctx);
  if (inp) {
    const r = compareOtaTerms(inp).t30;
    if (r.crunchWeeks.length > 0) {
      items.push({
        id: 'finance-cash-crunch',
        severity: r.peakCashDeficitEur > 0 ? 'critical' : 'attention',
        titleTr: `Nakit ${r.crunchWeeks.length} hafta güvenlik tamponunun altında`,
        detailTr: `En düşük nakit ${nSignedEur(r.minCashEur)} (hafta ${r.minCashWeekIndex + 1}); zirve fonlama ihtiyacı ${nEur(r.peakFundingNeedEur)}.`,
        target: { moduleId: 'finance_cash', screenId: 'cashflow' },
        roles: ['executive'],
        provenance: modelProvenance('CAELUS 52 haftalık nakit modeli', ctx.now(), 70),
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
  });
  if (season.totalExtraTrips > 0) {
    const ev: CalcEvidence = {
      titleTr: 'Önümüzdeki 30 gün — ek sefer önerisi',
      formulaTr: 'Talep = Beklenen doluluk × Sezon endeksi × Tatil çarpanı × Hafta sonu çarpanı; talep ≥ %85 → +1 sefer',
      inputs: [
        { labelTr: 'Beklenen ortalama doluluk', value: nPct(ctx.params.expectedLoadFactorPct, 0) },
        { labelTr: 'Eşiği aşan gün', value: season.daysAboveThreshold },
      ],
      resultLabelTr: 'Önerilen ek sefer',
      resultValue: nInt(season.totalExtraTrips),
      basisTr: 'CAELUS sezon eğrisi (model varsayımı) ve resmî tatil takvimi',
    };
    items.push({
      id: 'season-extra-trips-30d',
      severity: 'info',
      titleTr: `Önümüzdeki 30 günde ${season.totalExtraTrips} ek sefer önerisi`,
      detailTr: `${season.daysAboveThreshold} günde talep %85 eşiğini aşıyor; zirve ${nPct(season.peak.demandPct, 0)} (${fmtIsoTr(season.peak.iso)}).`,
      target: { moduleId: 'season_calendar', screenId: 'heatmap' },
      roles: ['executive', 'operations_captain'],
      provenance: modelProvenance('CAELUS sezon eğrisi + resmî tatil takvimi', ctx.now(), 65),
      evidence: ev,
    });
  }
  const roster = buildSampleRoster(ctx.now()).map((m) => evaluateMember(m, today));
  const rs = summarizeRoster(roster);
  if (rs.expired + rs.d30 > 0) {
    items.push({
      id: 'crew-cert-30d',
      severity: rs.expired > 0 ? 'critical' : 'attention',
      titleTr: `Mürettebat kasasında ${rs.expired + rs.d30} belge süresi doldu ya da 30 gün içinde bitiyor`,
      detailTr: 'Yerel Mürettebat Kasasına (USER_VAULT) girilen STCW / MLC belge bitiş tarihlerinden hesaplandı.',
      target: { moduleId: 'crew_stcw', screenId: 'matrix' },
      roles: ['compliance_class', 'operations_captain'],
      provenance: modelProvenance('Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları', ctx.now(), 55),
      evidence: {
        titleTr: 'Mürettebat STCW sertifika özeti',
        formulaTr: 'Kalan gün = Bitiş tarihi − Bugün; ≤30 gün → kırmızı bant',
        inputs: [
          { labelTr: 'Süresi dolan', value: rs.expired },
          { labelTr: '30 gün içinde', value: rs.d30 },
          { labelTr: 'Toplam belge', value: rs.docs },
        ],
        resultLabelTr: 'Dikkat gerektiren belge',
        resultValue: nInt(rs.expired + rs.d30),
        basisTr: 'STCW II/2, III/2, A-VIII/1; MLC 2006 Standart A1.2 — USER_VAULT',
      },
    });
  }
  return items.slice(0, 3);
}
