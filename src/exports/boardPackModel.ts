import type {
  BaseContext,
  BoardSection,
  BoardTable,
  Provenance,
  SheetCell,
} from '../platform/types';
import { pickLocaleText } from '../i18n/activeLocale';
import { computeConfidence, formatFreshnessTr, KIND_LABEL_TR, modelProvenance } from '../platform/freshness';
import {
  dateTimeLabelTr,
  fmtEurTr,
  fmtIntTr,
  fmtNumTr,
  fmtPctTr,
  isoDateTr,
} from './boardPackFormat';

/* -------------------------------------------------------------------------- */
/*  Model                                                                     */
/* -------------------------------------------------------------------------- */

/** Section carrying a concise calculation basis note for printed/exported outputs. */
export interface PackSection extends BoardSection {
  basisTr?: string;
}

export interface CoverKpi {
  labelTr: string;
  valueText: string;
  /** Written as numeric value in Excel. */
  value?: number;
  excelFormat?: string;
  /** Live cross-sheet reference in Excel. */
  ref?: { sectionId: string; cell: string };
}

export interface BoardPackModel {
  titleTr: string;
  generatedAt: Date;
  dateLabelTr: string;
  /** YYYY-MM-DD */
  fileDate: string;
  vesselTr: string;
  routeTr: string;
  originCode: string | null;
  destinationCode: string | null;
  cover: PackSection;
  coverKpis: CoverKpi[];
  coverFacts: { labelTr: string; valueText: string }[];
  confidenceTr: string;
  /** Excel-only input parameters sheet ("Inputs" / "Girdiler"). */
  inputs: PackSection;
  /** Sales + Maintenance + external screen sections (excluding cover). */
  sections: PackSection[];
  warnings: string[];
}

export const SALES_SECTION_ID = 'satis_6_kanal';
export const MAINTENANCE_SECTION_ID = 'klas_bakim_butcesi';
export const INPUTS_SHEET_NAME = 'Inputs';
export const SALES_TOTAL_NET_CELL = 'I10';
export const MAINTENANCE_TOTAL_CELL = 'B7';

export const NO_VESSEL_TR = 'No vessel selected';
export const NO_ROUTE_TR = 'No route selected';

export const getInputsSheetName = (): string =>
  pickLocaleText({ tr: 'Girdiler', en: 'Inputs' });

const noVesselText = (): string =>
  pickLocaleText({ tr: 'Gemi seçilmedi', en: NO_VESSEL_TR });

const noRouteText = (): string =>
  pickLocaleText({ tr: 'Rota seçilmedi', en: NO_ROUTE_TR });

/* -------------------------------------------------------------------------- */
/*  Inputs                                                                    */
/* -------------------------------------------------------------------------- */

/** Input sheet cell addresses (header on row 1; values in column B). */
export const INPUT_CELLS = {
  get fare() {
    return `${getInputsSheetName()}!$B$2`;
  },
  get load() {
    return `${getInputsSheetName()}!$B$3`;
  },
  get fuel() {
    return `${getInputsSheetName()}!$B$4`;
  },
  get capacity() {
    return `${getInputsSheetName()}!$B$5`;
  },
  get trips() {
    return `${getInputsSheetName()}!$B$6`;
  },
  get days() {
    return `${getInputsSheetName()}!$B$7`;
  },
  get dailyPax() {
    return `${getInputsSheetName()}!$B$8`;
  },
  get annualPax() {
    return `${getInputsSheetName()}!$B$9`;
  },
  get ancillary() {
    return `${getInputsSheetName()}!$B$10`;
  },
};

const r2 = (x: number): number => Number(x.toFixed(2));

interface SalesRowCalc {
  name: string;
  share: number;
  multiplier: number;
  pax: number;
  fare: number;
  gross: number;
  commissionPct: number;
  commission: number;
  net: number;
}

function buildInputsAndSales(ctx: BaseContext, now: Date): { inputs: PackSection; sales: PackSection } {
  const c = ctx.commercial;
  const channels = c?.channels ?? [];
  const baseRef = channels.find((ch) => ch.fareMultiplier > 0);
  const baseFare = baseRef
    ? r2(baseRef.grossTicketEur / baseRef.fareMultiplier)
    : ctx.params.avgTicketFareEur;
  const loadPct = ctx.params.expectedLoadFactorPct;
  const days = c?.operatingDaysPerYear ?? 215;
  const totalPaxEngine = c?.totalAnnualPassengers ?? 0;

  const capacity = ctx.vessel?.paxCapacity ?? 0;
  const trips = ctx.evalBundle?.optimization?.recommendedDailyRoundTrips ?? 2;
  const loadRatio = Math.max(0.1, Math.min(0.98, loadPct / 100));
  const dailyFormula = Math.round(capacity * 2 * trips * loadRatio);
  const formulaMode = dailyFormula * days === totalPaxEngine;
  const dailyPax = formulaMode ? dailyFormula : Math.round(totalPaxEngine / Math.max(1, days));
  const annualPax = formulaMode ? dailyFormula * days : totalPaxEngine;
  const ancillaryPerPax =
    totalPaxEngine > 0 ? Number((c.annualAncillaryDutyFreeEur / totalPaxEngine).toFixed(4)) : 3.4;

  const inputsSheet = getInputsSheetName();

  /* ----- Inputs ----- */
  const inputRows: SheetCell[][] = [
    [
      pickLocaleText({ tr: 'Ortalama bilet fiyatı (baz)', en: 'Average ticket fare (base)' }),
      baseFare,
      '€',
      pickLocaleText({
        tr: 'Baz tek yön bilet; kanal çarpanlarıyla çarpılır.',
        en: 'Base one-way fare multiplied by channel factors.',
      }),
    ],
    [
      pickLocaleText({ tr: 'Beklenen doluluk', en: 'Expected load factor' }),
      loadPct,
      '%',
      pickLocaleText({ tr: 'Yolcu sayısını belirler.', en: 'Determines passenger volume.' }),
    ],
    [
      pickLocaleText({ tr: 'Yakıt fiyatı', en: 'Fuel price' }),
      ctx.params.fuelPriceEurPerTon,
      pickLocaleText({ tr: '€/ton', en: '€/t' }),
      pickLocaleText({
        tr: 'Günlük işletme marjı hesabının girdisi (yönetici özeti).',
        en: 'Input to daily operating margin calculation (executive summary).',
      }),
    ],
    [
      pickLocaleText({ tr: 'Yolcu kapasitesi (tek sefer)', en: 'Passenger capacity (per sailing)' }),
      formulaMode ? capacity : '—',
      pickLocaleText({ tr: 'yolcu', en: 'pax' }),
      ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : noVesselText(),
    ],
    [
      pickLocaleText({ tr: 'Günlük gidiş-dönüş sefer', en: 'Daily round trips' }),
      formulaMode ? trips : '—',
      pickLocaleText({ tr: 'sefer', en: 'trips' }),
      pickLocaleText({ tr: 'Hız-maliyet planından.', en: 'From speed-cost optimization.' }),
    ],
    [
      pickLocaleText({ tr: 'İşletme günü', en: 'Operating days' }),
      days,
      pickLocaleText({ tr: 'gün/yıl', en: 'days/yr' }),
      pickLocaleText({ tr: 'Sezonluk işletme takvimi.', en: 'Seasonal operating calendar.' }),
    ],
    [
      pickLocaleText({ tr: 'Günlük yolcu', en: 'Daily passengers' }),
      formulaMode
        ? { formula: 'ROUND(B5*2*B6*MAX(0.1,MIN(0.98,B3/100)),0)', result: dailyPax }
        : dailyPax,
      pickLocaleText({ tr: 'yolcu/gün', en: 'pax/day' }),
      pickLocaleText({
        tr: 'Kapasite × 2 yön × sefer × doluluk (%10–%98 sınırlı).',
        en: 'Capacity × 2 legs × round trips × load factor (clamped 10%–98%).',
      }),
    ],
    [
      pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers' }),
      formulaMode ? { formula: 'B8*B7', result: annualPax } : annualPax,
      pickLocaleText({ tr: 'yolcu/yıl', en: 'pax/yr' }),
      pickLocaleText({ tr: 'Günlük yolcu × işletme günü.', en: 'Daily passengers × operating days.' }),
    ],
    [
      pickLocaleText({ tr: 'Yolcu başı yan gelir', en: 'Ancillary revenue per pax' }),
      ancillaryPerPax,
      pickLocaleText({ tr: '€/yolcu', en: '€/pax' }),
      pickLocaleText({
        tr: 'Gümrüksüz mağaza, büfe ve fazla bagaj (model sabiti).',
        en: 'Duty-free, cafe, and excess baggage (model constant).',
      }),
    ],
  ];
  const inputsTable: BoardTable = {
    headersTr: pickLocaleText({
      tr: ['Girdi', 'Değer', 'Birim', 'Açıklama'],
      en: ['Input', 'Value', 'Unit', 'Notes'],
    }),
    rows: inputRows,
    numericColumns: [1],
    columnFormats: { 1: '#,##0.00' },
  };
  const inputs: PackSection = {
    id: 'girdiler',
    titleTr: inputsSheet,
    summaryTr: pickLocaleText({
      tr: 'Satış tablosundaki formüller bu sayfadaki hücrelere bağlıdır; değeri değiştirirseniz Excel sonuçları yeniden hesaplar.',
      en: 'Formulas in the sales worksheet link to these cells; editing any value recalculates the workbook automatically.',
    }),
    kpis: [],
    table: inputsTable,
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'Kullanıcı girdileri ve CAELUS hesap girdileri',
        en: 'User inputs and CAELUS calculation parameters',
      }),
      now,
      90
    ),
    basisTr: pickLocaleText({
      tr: 'Girdiler yönetici ekranlarındaki senaryo kaydırıcılarından alınır.',
      en: 'Inputs are sourced from the active scenario controls.',
    }),
  };

  /* ----- 6-channel sales ----- */
  const calc: SalesRowCalc[] = channels.map((ch) => {
    const pax = Math.round((annualPax * ch.sharePct) / 100);
    const fare = r2(baseFare * ch.fareMultiplier);
    const gross = Math.round(pax * fare);
    const commission = Math.round((gross * ch.commissionAndFeePct) / 100);
    return {
      name: ch.channelNameTr,
      share: ch.sharePct,
      multiplier: ch.fareMultiplier,
      pax,
      fare,
      gross,
      commissionPct: ch.commissionAndFeePct,
      commission,
      net: gross - commission,
    };
  });

  const n = calc.length;
  const first = 2;
  const last = n + 1;
  const tot = n + 2;
  const sum = (f: (r: SalesRowCalc) => number): number => calc.reduce((a, r) => a + f(r), 0);
  const totPax = sum((r) => r.pax);
  const totGross = sum((r) => r.gross);
  const totComm = sum((r) => r.commission);
  const totNet = sum((r) => r.net);
  const ancillary = Math.round(annualPax * ancillaryPerPax);
  const grandNet = totNet + ancillary;

  const rows: SheetCell[][] = calc.map((r, i) => {
    const row = i + 2;
    return [
      r.name,
      r.share,
      r.multiplier,
      { formula: `ROUND(${INPUT_CELLS.annualPax}*B${row}/100,0)`, result: r.pax },
      { formula: `ROUND(${INPUT_CELLS.fare}*C${row},2)`, result: r.fare },
      { formula: `ROUND(D${row}*E${row},0)`, result: r.gross },
      r.commissionPct,
      { formula: `ROUND(F${row}*G${row}/100,0)`, result: r.commission },
      { formula: `F${row}-H${row}`, result: r.net },
    ];
  });
  if (n > 0) {
    rows.push([
      pickLocaleText({ tr: 'Toplam', en: 'Total', el: 'Σύνολο', fr: 'Total' }),
      { formula: `SUM(B${first}:B${last})`, result: sum((r) => r.share) },
      '',
      { formula: `SUM(D${first}:D${last})`, result: totPax },
      '',
      { formula: `SUM(F${first}:F${last})`, result: totGross },
      {
        formula: `IF(F${tot}=0,0,H${tot}/F${tot}*100)`,
        result: totGross === 0 ? 0 : (totComm / totGross) * 100,
      },
      { formula: `SUM(H${first}:H${last})`, result: totComm },
      { formula: `SUM(I${first}:I${last})`, result: totNet },
    ]);
    rows.push([
      pickLocaleText({
        tr: 'Yan gelir (gümrüksüz, büfe, bagaj)',
        en: 'Ancillary revenue (duty-free, cafe, baggage)',
      }),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `ROUND(${INPUT_CELLS.annualPax}*${INPUT_CELLS.ancillary},0)`, result: ancillary },
    ]);
    rows.push([
      pickLocaleText({
        tr: 'Toplam net gelir (bilet + yan gelir)',
        en: 'Total net revenue (tickets + ancillary)',
      }),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `I${tot}+I${tot + 1}`, result: grandNet },
    ]);
  }

  const salesTable: BoardTable = {
    headersTr: pickLocaleText({
      tr: [
        'Kanal',
        'Pay (%)',
        'Fiyat çarpanı',
        'Yolcu',
        'Bilet (€)',
        'Brüt gelir (€)',
        'Komisyon (%)',
        'Komisyon (€)',
        'Net gelir (€)',
      ],
      en: [
        'Channel',
        'Share (%)',
        'Fare factor',
        'Passengers',
        'Fare (€)',
        'Gross rev. (€)',
        'Comm. (%)',
        'Comm. (€)',
        'Net rev. (€)',
      ],
    }),
    rows,
    numericColumns: [1, 2, 3, 4, 5, 6, 7, 8],
    columnFormats: {
      1: '0.0',
      2: '0.00',
      3: '#,##0',
      4: '#,##0.00',
      5: '#,##0',
      6: '0.0',
      7: '#,##0',
      8: '#,##0',
    },
  };

  const sales: PackSection = {
    id: SALES_SECTION_ID,
    titleTr: pickLocaleText({ tr: '6 Kanallı Satış', en: '6-Channel Sales' }),
    summaryTr:
      n === 0
        ? pickLocaleText({ tr: 'Satış kanalı verisi bulunamadı.', en: 'No sales channel data available.' })
        : pickLocaleText({
            tr: `Altı kanal üzerinden yıllık ${fmtIntTr(annualPax)} yolcu ve ${fmtEurTr(grandNet)} toplam net gelir öngörülüyor (bilet ${fmtNumTr(baseFare, 2)} €, doluluk ${fmtPctTr(loadPct)}).`,
            en: `Across six channels, annual volume is projected at ${fmtIntTr(annualPax)} passengers and ${fmtEurTr(grandNet)} total net revenue (base fare ${fmtNumTr(baseFare, 2)} €, load factor ${fmtPctTr(loadPct)}).`,
          }),
    kpis: [
      { labelTr: pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers' }), valueText: fmtIntTr(annualPax) },
      { labelTr: pickLocaleText({ tr: 'Brüt bilet geliri', en: 'Gross ticket revenue' }), valueText: fmtEurTr(totGross) },
      { labelTr: pickLocaleText({ tr: 'Kanal komisyonu', en: 'Channel commission' }), valueText: fmtEurTr(totComm) },
      { labelTr: pickLocaleText({ tr: 'Toplam net gelir', en: 'Total net revenue' }), valueText: fmtEurTr(grandNet) },
    ],
    table: salesTable,
    provenance: modelProvenance(
      pickLocaleText({ tr: 'CAELUS 6 kanallı satış modeli', en: 'CAELUS 6-channel sales model' }),
      now,
      86
    ),
    basisTr: pickLocaleText({
      tr: `Kanal yolcusu = yıllık yolcu × pay; brüt = yolcu × bilet; komisyon = brüt × oran; net = brüt − komisyon. Yan gelir = yıllık yolcu × yolcu başı yan gelir. Girdiler "${inputsSheet}" sayfasındadır; toplamlar Excel'de canlı formüldür.`,
      en: `Channel pax = annual pax × share; gross = pax × fare; commission = gross × rate; net = gross − commission. Ancillary = annual pax × ancillary/pax. Inputs reside on the "${inputsSheet}" sheet; totals use live Excel formulas.`,
    }),
  };

  return { inputs, sales };
}

/* -------------------------------------------------------------------------- */
/*  Class maintenance budget                                                  */
/* -------------------------------------------------------------------------- */

function buildMaintenance(ctx: BaseContext, now: Date): PackSection {
  const m = ctx.maintenance;
  const items: { labelTr: string; value: number; basisTr: string }[] = [
    {
      labelTr: pickLocaleText({ tr: 'Klas sörvey ücretleri', en: 'Class survey fees' }),
      value: m.annualClassSurveyEur,
      basisTr: pickLocaleText({
        tr: 'Taban × boy ölçeği × klas katsayısı × senaryo',
        en: 'Base × size scale × class factor × scenario',
      }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Havuzlama ve karina boyası', en: 'Dry-dock & hull coatings' }),
      value: m.annualDryDockHullCoatingsEur,
      basisTr: pickLocaleText({
        tr: 'Taban × boy ölçeği × senaryo',
        en: 'Base × size scale × scenario',
      }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Ana makine revizyon karşılığı', en: 'Main engine overhaul reserve' }),
      value: m.annualMainEngineOverhaulReserveEur,
      basisTr: pickLocaleText({
        tr: 'Çalışma saati × saatlik karşılık × güç ölçeği × senaryo',
        en: 'Operating hours × hourly reserve × power scale × scenario',
      }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Su jeti tahrik bakımı', en: 'Waterjet propulsion maintenance' }),
      value: m.annualWaterjetPropulsionEur,
      basisTr: pickLocaleText({
        tr: 'Taban × güç ölçeği × senaryo',
        en: 'Base × power scale × scenario',
      }),
    },
    {
      labelTr: pickLocaleText({ tr: 'SOLAS emniyet belgeleri', en: 'SOLAS safety certification' }),
      value: m.annualSolasSafetyCertEur,
      basisTr: pickLocaleText({
        tr: 'Taban × boy ölçeği × senaryo',
        en: 'Base × size scale × scenario',
      }),
    },
  ];
  const total = items.reduce((a, it) => a + it.value, 0);
  const rows: SheetCell[][] = items.map((it, i) => [
    it.labelTr,
    it.value,
    { formula: `IF(B$7=0,0,B${i + 2}/B$7)`, result: total === 0 ? 0 : it.value / total },
    it.basisTr,
  ]);
  rows.push([
    pickLocaleText({ tr: 'Toplam yıllık bakım bütçesi', en: 'Total annual maintenance budget' }),
    { formula: 'SUM(B2:B6)', result: total },
    { formula: 'SUM(C2:C6)', result: items.reduce((a, it) => a + (total === 0 ? 0 : it.value / total), 0) },
    `${m.society.nameTr} · ${m.scenarioLabelTr}`,
  ]);

  const revenue = ctx.commercial?.annualTotalNetRevenueEur ?? 0;
  const ratioText = revenue > 0 ? fmtPctTr((total / revenue) * 100) : '—';
  return {
    id: MAINTENANCE_SECTION_ID,
    titleTr: pickLocaleText({ tr: 'Klas Bakım Bütçesi', en: 'Class Maintenance Budget' }),
    summaryTr: pickLocaleText({
      tr: `${m.society.nameTr} klasında, ${m.scenarioLabelTr} senaryosuyla yıllık bakım bütçesi ${fmtEurTr(total)}.`,
      en: `Under ${m.society.nameTr} class rules (${m.scenarioLabelTr} scenario), annual maintenance budget is ${fmtEurTr(total)}.`,
    }),
    kpis: [
      { labelTr: pickLocaleText({ tr: 'Yıllık bakım bütçesi', en: 'Annual maintenance budget' }), valueText: fmtEurTr(total) },
      { labelTr: pickLocaleText({ tr: 'Klas kuruluşu', en: 'Classification society' }), valueText: m.society.nameTr },
      { labelTr: pickLocaleText({ tr: 'Net gelire oranı', en: 'Share of net revenue' }), valueText: ratioText },
    ],
    table: {
      headersTr: pickLocaleText({
        tr: ['Kalem', 'Tutar (€)', 'Pay (%)', 'Dayanak'],
        en: ['Line Item', 'Amount (€)', 'Share (%)', 'Basis'],
      }),
      rows,
      numericColumns: [1, 2],
      columnFormats: { 1: '#,##0', 2: '0.0%' },
    },
    provenance: modelProvenance(
      pickLocaleText({ tr: 'CAELUS klas bakım maliyet modeli', en: 'CAELUS class maintenance cost model' }),
      now,
      84
    ),
    basisTr: pickLocaleText({
      tr: `Kalemler boy ve güç ölçeğine, klas kuruluşu katsayısına (${fmtNumTr(m.society.feeFactor, 2)}) ve senaryo çarpanına göre hesaplanır; toplam ve paylar Excel'de canlı formüldür.`,
      en: `Items scale by vessel size and power, class society factor (${fmtNumTr(m.society.feeFactor, 2)}), and scenario multiplier; totals and shares use live Excel formulas.`,
    }),
  };
}

/* -------------------------------------------------------------------------- */
/*  Resilient external section normalization                                  */
/* -------------------------------------------------------------------------- */

function normalizeExternal(s: BoardSection, now: Date, warnings: string[], idx: number): PackSection | null {
  if (!s || typeof s !== 'object') {
    warnings.push(
      pickLocaleText({
        tr: `Bölüm ${idx + 1} geçersiz olduğu için atlandı.`,
        en: `Section ${idx + 1} was skipped because it was invalid.`,
      })
    );
    return null;
  }
  const provenance: Provenance =
    s.provenance && typeof s.provenance.asOfIso === 'string'
      ? s.provenance
      : modelProvenance(
          pickLocaleText({ tr: 'Kaynak belirtilmemiş', en: 'Unspecified source' }),
          now,
          50
        );
  return {
    ...s,
    id: s.id || `section_${idx + 1}`,
    titleTr: s.titleTr || pickLocaleText({ tr: `Bölüm ${idx + 1}`, en: `Section ${idx + 1}` }),
    summaryTr: s.summaryTr ?? '',
    kpis: Array.isArray(s.kpis) ? s.kpis : [],
    table:
      s.table && Array.isArray(s.table.headersTr) && Array.isArray(s.table.rows) ? s.table : undefined,
    provenance,
  };
}

/** Short calculation basis note for an external section. */
export function basisNoteTr(s: PackSection): string {
  if (s.basisTr) return s.basisTr;
  return pickLocaleText({
    tr: `Kaynak: ${s.provenance.sourceTr}. Ayrıntılı hesap, ilgili ekranda "Hesabı göster" bağlantısıyla açılır; Excel'de hesaplanan sütunlar canlı formüldür.`,
    en: `Source: ${s.provenance.sourceTr}. Detailed calculation evidence is available on screen; computed Excel columns use live formulas.`,
  });
}

export function provenanceLineTr(s: BoardSection, now: Date): string {
  const src = pickLocaleText({ tr: 'Kaynak', en: 'Source', el: 'Πηγή', fr: 'Source' });
  return `${formatFreshnessTr(s.provenance, now)} · ${src}: ${s.provenance.sourceTr}`;
}

/* -------------------------------------------------------------------------- */
/*  Board pack model                                                          */
/* -------------------------------------------------------------------------- */

export function buildBoardPackModel(
  ctx: BaseContext,
  now: Date,
  externalSections: readonly BoardSection[]
): BoardPackModel {
  const warnings: string[] = [];
  const { inputs, sales } = buildInputsAndSales(ctx, now);
  const maintenance = buildMaintenance(ctx, now);
  const externals = externalSections
    .map((s, i) => normalizeExternal(s, now, warnings, i))
    .filter((s): s is PackSection => s !== null);
  const sections: PackSection[] = [sales, maintenance, ...externals];

  const vessel = ctx.vessel;
  const vesselTr = vessel ? `${vessel.name} (IMO ${vessel.imo})` : noVesselText();
  const o = ctx.originPort;
  const d = ctx.destinationPort;
  const distance = ctx.route?.totalDistanceNm;
  const nmUnit = pickLocaleText({ tr: 'deniz mili', en: 'NM' });
  const routeTr =
    o && d
      ? `${o.name} (${o.unlocode}) → ${d.name} (${d.unlocode})${
          typeof distance === 'number' && Number.isFinite(distance) ? ` · ${fmtNumTr(distance, 1)} ${nmUnit}` : ''
        }`
      : noRouteText();

  const opt = ctx.evalBundle?.optimization;
  const salesRows = sales.table?.rows ?? [];
  const grandNetCell = salesRows[salesRows.length - 1]?.[8];
  const annualNet =
    grandNetCell !== undefined && typeof grandNetCell === 'object' ? Number(grandNetCell.result) : 0;
  const maintCell = maintenance.table?.rows[5]?.[1];
  const annualMaint =
    maintCell !== undefined && typeof maintCell === 'object' ? Number(maintCell.result) : 0;

  const coverKpis: CoverKpi[] = [
    {
      labelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }),
      valueText: opt ? fmtEurTr(opt.dailyNetOperatingMarginEur) : '—',
      value: opt?.dailyNetOperatingMarginEur,
      excelFormat: '#,##0 "€"',
    },
    {
      labelTr: pickLocaleText({ tr: 'Başa-baş doluluk', en: 'Break-even load factor' }),
      valueText: opt ? fmtPctTr(opt.breakevenLoadFactorPct) : '—',
      value: opt ? opt.breakevenLoadFactorPct / 100 : undefined,
      excelFormat: '0.0%',
    },
    {
      labelTr: pickLocaleText({ tr: 'Yıllık net gelir', en: 'Annual net revenue' }),
      valueText: fmtEurTr(annualNet),
      value: annualNet,
      excelFormat: '#,##0 "€"',
      ref: { sectionId: SALES_SECTION_ID, cell: SALES_TOTAL_NET_CELL },
    },
    {
      labelTr: pickLocaleText({ tr: 'Yıllık bakım bütçesi', en: 'Annual maintenance budget' }),
      valueText: fmtEurTr(annualMaint),
      value: annualMaint,
      excelFormat: '#,##0 "€"',
      ref: { sectionId: MAINTENANCE_SECTION_ID, cell: MAINTENANCE_TOTAL_CELL },
    },
  ];

  /* Data confidence summary */
  const all = sections;
  const confs = all.map((s) => computeConfidence(s.provenance, now));
  const avg = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0;
  const minIdx = confs.length ? confs.indexOf(Math.min(...confs)) : -1;
  const counts = (['live', 'cache', 'model'] as const)
    .map((k) => `${KIND_LABEL_TR[k]} ${all.filter((s) => s.provenance.kind === k).length}`)
    .join(' · ');
  const confidenceTr =
    all.length === 0
      ? pickLocaleText({ tr: 'Değerlendirilecek bölüm yok.', en: 'No sections to evaluate.' })
      : pickLocaleText({
          tr: `Ortalama ${avg}/100 güven · en düşük ${confs[minIdx]}/100 (${all[minIdx].titleTr}) · ${counts}`,
          en: `Average ${avg}/100 confidence · lowest ${confs[minIdx]}/100 (${all[minIdx].titleTr}) · ${counts}`,
        });

  const coverFacts = [
    { labelTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel' }), valueText: vesselTr },
    { labelTr: pickLocaleText({ tr: 'Rota', en: 'Route' }), valueText: routeTr },
    { labelTr: pickLocaleText({ tr: 'Klas kuruluşu', en: 'Classification society' }), valueText: ctx.maintenance.society.nameTr },
    { labelTr: pickLocaleText({ tr: 'Hazırlanma zamanı', en: 'Prepared at' }), valueText: dateTimeLabelTr(now) },
    { labelTr: pickLocaleText({ tr: 'Veri güveni', en: 'Data confidence' }), valueText: confidenceTr },
  ];

  const cover: PackSection = {
    id: 'yonetici_ozeti',
    titleTr: pickLocaleText({
      tr: 'Yönetici Özeti',
      en: 'Executive Summary',
      el: 'Επιτελική Σύνοψη',
      fr: 'Synthèse Exécutive',
    }),
    summaryTr: pickLocaleText({
      tr: `${vessel ? vessel.name : noVesselText()} · ${routeTr}. Paket ${all.length} bölüm içerir; ortalama veri güveni ${avg}/100.`,
      en: `${vessel ? vessel.name : noVesselText()} · ${routeTr}. Pack includes ${all.length} sections; average data confidence ${avg}/100.`,
    }),
    kpis: coverKpis.map((k) => ({ labelTr: k.labelTr, valueText: k.valueText })),
    table: {
      headersTr: pickLocaleText({
        tr: ['Bölüm', 'Tazelik ve güven'],
        en: ['Section', 'Freshness & confidence'],
      }),
      rows: all.map((s) => [s.titleTr, formatFreshnessTr(s.provenance, now)]),
    },
    provenance: modelProvenance(
      pickLocaleText({ tr: 'CAELUS yönetici özet hesabı', en: 'CAELUS executive summary model' }),
      now,
      90
    ),
    basisTr: pickLocaleText({
      tr: 'Günlük net marj ve başa-baş doluluk hız-maliyet planından; yıllık gelir ve bakım bütçesi aşağıdaki bölümlerin toplamlarından gelir.',
      en: 'Daily net margin and break-even load factor come from speed-cost optimization; annual revenue and maintenance link to the sections below.',
    }),
  };

  return {
    titleTr: pickLocaleText({
      tr: 'CAELUS · Kurul Sunumu Paketi',
      en: 'CAELUS · Executive Board Pack',
    }),
    generatedAt: now,
    dateLabelTr: dateTimeLabelTr(now),
    fileDate: isoDateTr(now),
    vesselTr,
    routeTr,
    originCode: o?.unlocode ?? null,
    destinationCode: d?.unlocode ?? null,
    cover,
    coverKpis,
    coverFacts,
    confidenceTr,
    inputs,
    sections,
    warnings,
  };
}

/** `CAELUS_Board_Pack_<ORIGIN>-<DEST>_<YYYY-MM-DD>.<ext>` (localized for TR). */
export function boardPackFileName(
  ctx: Pick<BaseContext, 'originPort' | 'destinationPort'>,
  now: Date,
  ext: 'pdf' | 'html' | 'xlsx'
): string {
  const o = ctx.originPort?.unlocode;
  const d = ctx.destinationPort?.unlocode;
  const noRoute = pickLocaleText({ tr: 'ROTASIZ', en: 'NO-ROUTE' });
  const prefix = pickLocaleText({ tr: 'CAELUS_Kurul_Paketi', en: 'CAELUS_Board_Pack' });
  const route = o && d ? `${o}-${d}` : noRoute;
  return `${prefix}_${route}_${isoDateTr(now)}.${ext}`;
}
