import type {
  BaseContext,
  BoardSection,
  BoardTable,
  Provenance,
  SheetCell,
} from '../platform/types';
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

/** Basılı belgede "hesabı göster" yerine kısa hesap dayanağı notu taşıyan bölüm. */
export interface PackSection extends BoardSection {
  basisTr?: string;
}

export interface CoverKpi {
  labelTr: string;
  valueText: string;
  /** Excel'de sayı olarak yazılır. */
  value?: number;
  excelFormat?: string;
  /** Excel'de başka bölüm sayfasındaki hücreye canlı bağlantı (çapraz sayfa formülü). */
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
  /** Yalnızca Excel: girdi parametreleri sayfası ("Girdiler"). */
  inputs: PackSection;
  /** Satış + Bakım + diğer grupların bölümleri (kapak hariç). */
  sections: PackSection[];
  warnings: string[];
}

export const SALES_SECTION_ID = 'satis_6_kanal';
export const MAINTENANCE_SECTION_ID = 'klas_bakim_butcesi';
export const INPUTS_SHEET_NAME = 'Girdiler';
export const SALES_TOTAL_NET_CELL = 'I10';
export const MAINTENANCE_TOTAL_CELL = 'B7';

export const NO_VESSEL_TR = 'Gemi seçilmedi — varsayılan İDO EGE sınıfı parametreler';
export const NO_ROUTE_TR = 'Rota seçilmedi';

/* -------------------------------------------------------------------------- */
/*  Girdiler                                                                  */
/* -------------------------------------------------------------------------- */

const I = INPUTS_SHEET_NAME;
/** Girdiler sayfası hücre adresleri (başlık 1. satırda; B sütunu değer). */
export const INPUT_CELLS = {
  fare: `${I}!$B$2`,
  load: `${I}!$B$3`,
  fuel: `${I}!$B$4`,
  capacity: `${I}!$B$5`,
  trips: `${I}!$B$6`,
  days: `${I}!$B$7`,
  dailyPax: `${I}!$B$8`,
  annualPax: `${I}!$B$9`,
  ancillary: `${I}!$B$10`,
} as const;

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

  const capacity = ctx.vessel?.paxCapacity ?? 449;
  const trips = ctx.evalBundle?.optimization?.recommendedDailyRoundTrips ?? 2;
  const loadRatio = Math.max(0.1, Math.min(0.98, loadPct / 100));
  const dailyFormula = Math.round(capacity * 2 * trips * loadRatio);
  const formulaMode = dailyFormula * days === totalPaxEngine;
  const dailyPax = formulaMode ? dailyFormula : Math.round(totalPaxEngine / Math.max(1, days));
  const annualPax = formulaMode ? dailyFormula * days : totalPaxEngine;
  const ancillaryPerPax =
    totalPaxEngine > 0 ? Number((c.annualAncillaryDutyFreeEur / totalPaxEngine).toFixed(4)) : 3.4;

  /* ----- Girdiler ----- */
  const inputRows: SheetCell[][] = [
    ['Ortalama bilet fiyatı (baz)', baseFare, '€', 'Baz tek yön bilet; kanal çarpanlarıyla çarpılır.'],
    ['Beklenen doluluk', loadPct, '%', 'Yolcu sayısını belirler.'],
    ['Yakıt fiyatı', ctx.params.fuelPriceEurPerTon, '€/ton', 'Günlük işletme marjı hesabının girdisi (yönetici özeti).'],
    [
      'Yolcu kapasitesi (tek sefer)',
      formulaMode ? capacity : '—',
      'yolcu',
      ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : NO_VESSEL_TR,
    ],
    ['Günlük gidiş-dönüş sefer', formulaMode ? trips : '—', 'sefer', 'Hız-maliyet planından.'],
    ['İşletme günü', days, 'gün/yıl', 'Sezonluk işletme takvimi.'],
    [
      'Günlük yolcu',
      formulaMode
        ? { formula: 'ROUND(B5*2*B6*MAX(0.1,MIN(0.98,B3/100)),0)', result: dailyPax }
        : dailyPax,
      'yolcu/gün',
      'Kapasite × 2 yön × sefer × doluluk (%10–%98 sınırlı).',
    ],
    [
      'Yıllık yolcu',
      formulaMode ? { formula: 'B8*B7', result: annualPax } : annualPax,
      'yolcu/yıl',
      'Günlük yolcu × işletme günü.',
    ],
    ['Yolcu başı yan gelir', ancillaryPerPax, '€/yolcu', 'Gümrüksüz mağaza, büfe ve fazla bagaj (model sabiti).'],
  ];
  const inputsTable: BoardTable = {
    headersTr: ['Girdi', 'Değer', 'Birim', 'Açıklama'],
    rows: inputRows,
    numericColumns: [1],
    columnFormats: { 1: '#,##0.00' },
  };
  const inputs: PackSection = {
    id: 'girdiler',
    titleTr: 'Girdiler',
    summaryTr:
      'Satış tablosundaki formüller bu sayfadaki hücrelere bağlıdır; değeri değiştirirseniz Excel sonuçları yeniden hesaplar.',
    kpis: [],
    table: inputsTable,
    provenance: modelProvenance('Kullanıcı girdileri ve CAELUS hesap girdileri', now, 90),
    basisTr: 'Girdiler yönetici ekranlarındaki senaryo kaydırıcılarından alınır.',
  };

  /* ----- 6 kanallı satış ----- */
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
      'Toplam',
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
      'Yan gelir (gümrüksüz, büfe, bagaj)',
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
      'Toplam net gelir (bilet + yan gelir)',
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
    headersTr: [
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
    titleTr: '6 Kanallı Satış',
    summaryTr:
      n === 0
        ? 'Satış kanalı verisi bulunamadı.'
        : `Altı kanal üzerinden yıllık ${fmtIntTr(annualPax)} yolcu ve ${fmtEurTr(grandNet)} toplam net gelir öngörülüyor (bilet ${fmtNumTr(baseFare, 2)} €, doluluk ${fmtPctTr(loadPct)}).`,
    kpis: [
      { labelTr: 'Yıllık yolcu', valueText: fmtIntTr(annualPax) },
      { labelTr: 'Brüt bilet geliri', valueText: fmtEurTr(totGross) },
      { labelTr: 'Kanal komisyonu', valueText: fmtEurTr(totComm) },
      { labelTr: 'Toplam net gelir', valueText: fmtEurTr(grandNet) },
    ],
    table: salesTable,
    provenance: modelProvenance('CAELUS 6 kanallı satış modeli', now, 86),
    basisTr:
      'Kanal yolcusu = yıllık yolcu × pay; brüt = yolcu × bilet; komisyon = brüt × oran; net = brüt − komisyon. Yan gelir = yıllık yolcu × yolcu başı yan gelir. Girdiler "Girdiler" sayfasındadır; toplamlar Excel\'de canlı formüldür.',
  };

  return { inputs, sales };
}

/* -------------------------------------------------------------------------- */
/*  Klas bakım bütçesi                                                        */
/* -------------------------------------------------------------------------- */

function buildMaintenance(ctx: BaseContext, now: Date): PackSection {
  const m = ctx.maintenance;
  const items: { labelTr: string; value: number; basisTr: string }[] = [
    { labelTr: 'Klas sörvey ücretleri', value: m.annualClassSurveyEur, basisTr: 'Taban × boy ölçeği × klas katsayısı × senaryo' },
    { labelTr: 'Havuzlama ve karina boyası', value: m.annualDryDockHullCoatingsEur, basisTr: 'Taban × boy ölçeği × senaryo' },
    { labelTr: 'Ana makine revizyon karşılığı', value: m.annualMainEngineOverhaulReserveEur, basisTr: 'Çalışma saati × saatlik karşılık × güç ölçeği × senaryo' },
    { labelTr: 'Su jeti tahrik bakımı', value: m.annualWaterjetPropulsionEur, basisTr: 'Taban × güç ölçeği × senaryo' },
    { labelTr: 'SOLAS emniyet belgeleri', value: m.annualSolasSafetyCertEur, basisTr: 'Taban × boy ölçeği × senaryo' },
  ];
  const total = items.reduce((a, it) => a + it.value, 0);
  const rows: SheetCell[][] = items.map((it, i) => [
    it.labelTr,
    it.value,
    { formula: `IF(B$7=0,0,B${i + 2}/B$7)`, result: total === 0 ? 0 : it.value / total },
    it.basisTr,
  ]);
  rows.push([
    'Toplam yıllık bakım bütçesi',
    { formula: 'SUM(B2:B6)', result: total },
    { formula: 'SUM(C2:C6)', result: items.reduce((a, it) => a + (total === 0 ? 0 : it.value / total), 0) },
    `${m.society.nameTr} · ${m.scenarioLabelTr}`,
  ]);

  const revenue = ctx.commercial?.annualTotalNetRevenueEur ?? 0;
  const ratioText = revenue > 0 ? fmtPctTr((total / revenue) * 100) : '—';
  return {
    id: MAINTENANCE_SECTION_ID,
    titleTr: 'Klas Bakım Bütçesi',
    summaryTr: `${m.society.nameTr} klasında, ${m.scenarioLabelTr} senaryosuyla yıllık bakım bütçesi ${fmtEurTr(total)}.`,
    kpis: [
      { labelTr: 'Yıllık bakım bütçesi', valueText: fmtEurTr(total) },
      { labelTr: 'Klas kuruluşu', valueText: m.society.nameTr },
      { labelTr: 'Net gelire oranı', valueText: ratioText },
    ],
    table: {
      headersTr: ['Kalem', 'Tutar (€)', 'Pay (%)', 'Dayanak'],
      rows,
      numericColumns: [1, 2],
      columnFormats: { 1: '#,##0', 2: '0.0%' },
    },
    provenance: modelProvenance('CAELUS klas bakım maliyet modeli', now, 84),
    basisTr: `Kalemler boy ve güç ölçeğine, klas kuruluşu katsayısına (${fmtNumTr(m.society.feeFactor, 2)}) ve senaryo çarpanına göre hesaplanır; toplam ve paylar Excel'de canlı formüldür.`,
  };
}

/* -------------------------------------------------------------------------- */
/*  Dayanıklı dış bölüm normalleştirme                                        */
/* -------------------------------------------------------------------------- */

function normalizeExternal(s: BoardSection, now: Date, warnings: string[], idx: number): PackSection | null {
  if (!s || typeof s !== 'object') {
    warnings.push(`Bölüm ${idx + 1} geçersiz olduğu için atlandı.`);
    return null;
  }
  const provenance: Provenance =
    s.provenance && typeof s.provenance.asOfIso === 'string'
      ? s.provenance
      : modelProvenance('Kaynak belirtilmemiş', now, 50);
  return {
    ...s,
    id: s.id || `bolum_${idx + 1}`,
    titleTr: s.titleTr || `Bölüm ${idx + 1}`,
    summaryTr: s.summaryTr ?? '',
    kpis: Array.isArray(s.kpis) ? s.kpis : [],
    table:
      s.table && Array.isArray(s.table.headersTr) && Array.isArray(s.table.rows) ? s.table : undefined,
    provenance,
  };
}

/** Dış bölüm için kısa hesap dayanağı notu. */
export function basisNoteTr(s: PackSection): string {
  if (s.basisTr) return s.basisTr;
  return `Kaynak: ${s.provenance.sourceTr}. Ayrıntılı hesap, ilgili ekranda "Hesabı göster" bağlantısıyla açılır; Excel'de hesaplanan sütunlar canlı formüldür.`;
}

export function provenanceLineTr(s: BoardSection, now: Date): string {
  return `${formatFreshnessTr(s.provenance, now)} · Kaynak: ${s.provenance.sourceTr}`;
}

/* -------------------------------------------------------------------------- */
/*  Paket modeli                                                              */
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
  const vesselTr = vessel ? `${vessel.name} (IMO ${vessel.imo})` : NO_VESSEL_TR;
  const o = ctx.originPort;
  const d = ctx.destinationPort;
  const distance = ctx.route?.totalDistanceNm;
  const routeTr =
    o && d
      ? `${o.name} (${o.unlocode}) → ${d.name} (${d.unlocode})${
          typeof distance === 'number' && Number.isFinite(distance) ? ` · ${fmtNumTr(distance, 1)} deniz mili` : ''
        }`
      : NO_ROUTE_TR;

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
      labelTr: 'Günlük net marj',
      valueText: opt ? fmtEurTr(opt.dailyNetOperatingMarginEur) : '—',
      value: opt?.dailyNetOperatingMarginEur,
      excelFormat: '#,##0 "€"',
    },
    {
      labelTr: 'Başa-baş doluluk',
      valueText: opt ? fmtPctTr(opt.breakevenLoadFactorPct) : '—',
      value: opt ? opt.breakevenLoadFactorPct / 100 : undefined,
      excelFormat: '0.0%',
    },
    {
      labelTr: 'Yıllık net gelir',
      valueText: fmtEurTr(annualNet),
      value: annualNet,
      excelFormat: '#,##0 "€"',
      ref: { sectionId: SALES_SECTION_ID, cell: SALES_TOTAL_NET_CELL },
    },
    {
      labelTr: 'Yıllık bakım bütçesi',
      valueText: fmtEurTr(annualMaint),
      value: annualMaint,
      excelFormat: '#,##0 "€"',
      ref: { sectionId: MAINTENANCE_SECTION_ID, cell: MAINTENANCE_TOTAL_CELL },
    },
  ];

  /* Veri güveni özeti */
  const all = sections;
  const confs = all.map((s) => computeConfidence(s.provenance, now));
  const avg = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0;
  const minIdx = confs.length ? confs.indexOf(Math.min(...confs)) : -1;
  const counts = (['live', 'cache', 'model'] as const)
    .map((k) => `${KIND_LABEL_TR[k]} ${all.filter((s) => s.provenance.kind === k).length}`)
    .join(' · ');
  const confidenceTr =
    all.length === 0
      ? 'Değerlendirilecek bölüm yok.'
      : `Ortalama ${avg}/100 güven · en düşük ${confs[minIdx]}/100 (${all[minIdx].titleTr}) · ${counts}`;

  const coverFacts = [
    { labelTr: 'Gemi', valueText: vesselTr },
    { labelTr: 'Rota', valueText: routeTr },
    { labelTr: 'Klas kuruluşu', valueText: ctx.maintenance.society.nameTr },
    { labelTr: 'Hazırlanma zamanı', valueText: dateTimeLabelTr(now) },
    { labelTr: 'Veri güveni', valueText: confidenceTr },
  ];

  const cover: PackSection = {
    id: 'yonetici_ozeti',
    titleTr: 'Yönetici Özeti',
    summaryTr: `${vessel ? vessel.name : 'Gemi seçilmedi'} · ${routeTr}. Paket ${all.length} bölüm içerir; ortalama veri güveni ${avg}/100.`,
    kpis: coverKpis.map((k) => ({ labelTr: k.labelTr, valueText: k.valueText })),
    table: {
      headersTr: ['Bölüm', 'Tazelik ve güven'],
      rows: all.map((s) => [s.titleTr, formatFreshnessTr(s.provenance, now)]),
    },
    provenance: modelProvenance('CAELUS yönetici özet hesabı', now, 90),
    basisTr:
      'Günlük net marj ve başa-baş doluluk hız-maliyet planından; yıllık gelir ve bakım bütçesi aşağıdaki bölümlerin toplamlarından gelir.',
  };

  return {
    titleTr: 'CAELUS · Kurul Sunumu Paketi',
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

/** `CAELUS_Kurul_Paketi_<KALKIŞ>-<VARIŞ>_<YYYY-MM-DD>.<uzantı>` */
export function boardPackFileName(
  ctx: Pick<BaseContext, 'originPort' | 'destinationPort'>,
  now: Date,
  ext: 'pdf' | 'html' | 'xlsx'
): string {
  const o = ctx.originPort?.unlocode;
  const d = ctx.destinationPort?.unlocode;
  const route = o && d ? `${o}-${d}` : 'ROTASIZ';
  return `CAELUS_Kurul_Paketi_${route}_${isoDateTr(now)}.${ext}`;
}
