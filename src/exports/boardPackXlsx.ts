import type ExcelJS from 'exceljs';
import { CAELUS_LOGO_PNG_BASE64 } from '../brand/caelusLogo';
import { pickLocaleText } from '../i18n/activeLocale';
import { formatFreshnessTr } from '../platform/freshness';
import type { BoardTable, SheetCell } from '../platform/types';
import { cellFormula, cellResult, formatCellText, sanitizeSheetName, sheetRef } from './boardPackFormat';
import {
  getInputsSheetName,
  basisNoteTr,
  type BoardPackModel,
  type PackSection,
} from './boardPackModel';

/**
 * Kurul paketi — Excel (.xlsx) çıktısı.
 *
 * Sözleşme:
 *  - Her bölüm kendi sayfasında A1'den başlar: tablo başlıkları A1 satırında, ilk veri satırı 2. satırda
 *    (ajanların yazdığı `rowIndex + 2` formül adresleri bu yüzden kaymaz).
 *  - CAELUS logosu tablonun SAĞINA (boş sütunlara) yerleşir; adresleri kaydırmaz.
 *  - Bölüm özeti, KPI'lar, tazelik rozeti ve hesap dayanağı tablonun ALTINA yazılır.
 *  - `Özet` sayfasında logo + KPI'lar (bölüm sayfalarına çapraz sayfa formülleriyle bağlı).
 *  - `Girdiler` sayfası fiyat/doluluk/yakıt girdilerini ayrı hücrelerde tutar.
 */

const LOGO_W_PX = 210;
const LOGO_H_PX = 48;
const HEADER_FILL = 'FFF0F2F5';
const BRAND = 'FF0C539B';
const MUTED = 'FF5F6B78';

export function colLetter(n: number): string {
  let s = '';
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function toValue(c: SheetCell): ExcelJS.CellValue | undefined {
  if (typeof c === 'string') return c === '' ? undefined : c;
  if (typeof c === 'number') return Number.isFinite(c) ? c : undefined;
  if (c && typeof c === 'object') {
    return { formula: cellFormula(c) as string, result: c.result } as ExcelJS.CellFormulaValue;
  }
  return undefined;
}

function estimateWidth(table: BoardTable, col: number): number {
  const head = (table.headersTr[col] ?? '').length;
  let max = Math.ceil(head * 1.05);
  const fmt = table.columnFormats?.[col];
  for (const row of table.rows) {
    const cell = row[col];
    if (cell === undefined) continue;
    const text = formatCellText(cell, fmt);
    // Sürekli metin sütunlarında uzun metni kırp: sarma ile gösterilir.
    max = Math.max(max, Math.min(text.length, col === 0 ? 40 : 34));
  }
  return Math.max(11, Math.min(44, max + 3));
}

function pageSetup(ws: ExcelJS.Worksheet, wide: boolean, printTitleRow: boolean, lastCol: number, lastRow: number): void {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: wide ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: false,
    margins: { left: 0.5, right: 0.5, top: 0.8, bottom: 0.7, header: 0.3, footer: 0.3 },
    printArea: `A1:${colLetter(lastCol)}${Math.max(1, lastRow)}`,
    ...(printTitleRow ? { printTitlesRow: '1:1' } : {}),
  };
  ws.headerFooter = {
    oddHeader: '&L&B&"Georgia,Bold"CAELUS&R&A',
    oddFooter: pickLocaleText({
      tr: '&LCAELUS OS · Gizli — yalnızca kurul kullanımı&RSayfa &P / &N',
      en: '&LCAELUS OS · Confidential — board use only&RPage &P / &N',
      el: '&LCAELUS OS · Εμπιστευτικό — αποκλειστικά για χρήση ΔΣ&RΣελίδα &P / &N',
      fr: '&LCAELUS OS · Confidentiel — usage réservé au conseil&RPage &P / &N',
    }),
  };
}

function setMetaRow(
  ws: ExcelJS.Worksheet,
  row: number,
  label: string,
  text: string,
  lastCol: number,
  mergedChars: number
): void {
  const a = ws.getCell(row, 1);
  a.value = label;
  a.font = { bold: true, color: { argb: MUTED }, size: 10 };
  a.alignment = { vertical: 'top', wrapText: true };
  const b = ws.getCell(row, 2);
  b.value = text;
  b.alignment = { vertical: 'top', wrapText: true };
  b.font = { size: 10 };
  if (lastCol > 2) ws.mergeCells(row, 2, row, lastCol);
  const lines = Math.max(1, Math.ceil(text.length / Math.max(20, mergedChars)));
  ws.getRow(row).height = Math.max(15, lines * 14);
}

function addSectionSheet(
  wb: ExcelJS.Workbook,
  name: string,
  section: PackSection,
  logoId: number,
  now: Date
): void {
  const ws = wb.addWorksheet(name, { properties: { defaultRowHeight: 16 } });
  const table = section.table;
  const nCols = Math.max(1, table?.headersTr.length ?? 1);
  let row = 1;
  let widths: number[] = [];

  if (table && table.headersTr.length > 0) {
    const numeric = new Set(table.numericColumns ?? []);
    // Başlık satırı: A1
    table.headersTr.forEach((h, i) => {
      const c = ws.getCell(1, i + 1);
      c.value = h;
      c.font = { bold: true, size: 10, color: { argb: 'FF11202E' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
      c.alignment = { vertical: 'middle', horizontal: numeric.has(i) ? 'right' : 'left', wrapText: true };
      c.border = { bottom: { style: 'thin', color: { argb: 'FFB8C0C9' } } };
    });
    ws.getRow(1).height = 30;
    // Veri satırları: 2..
    table.rows.forEach((r, ri) => {
      const excelRow = ri + 2;
      for (let ci = 0; ci < table.headersTr.length; ci++) {
        const cell = r[ci];
        if (cell === undefined) continue;
        const v = toValue(cell);
        const c = ws.getCell(excelRow, ci + 1);
        if (v !== undefined) c.value = v;
        const isNum = numeric.has(ci) || typeof cellResult(cell) === 'number';
        const fmt = table.columnFormats?.[ci];
        if (isNum && fmt) c.numFmt = fmt;
        c.alignment = {
          vertical: 'top',
          horizontal: isNum ? 'right' : 'left',
          wrapText: !isNum,
        };
        c.font = { size: 10 };
      }
      // Bold total-like rows
      if (typeof r[0] === 'string' && /^(toplam|total|σύνολο)/i.test(r[0])) {
        for (let ci = 1; ci <= table.headersTr.length; ci++) {
          const c = ws.getCell(excelRow, ci);
          c.font = { bold: true, size: 10 };
          c.border = { top: { style: 'thin', color: { argb: 'FFB8C0C9' } } };
        }
      }
    });
    widths = table.headersTr.map((_, i) => estimateWidth(table, i));
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1, topLeftCell: 'B2' }];
    row = table.rows.length + 3; // tablo bitişinden sonra bir boş satır
  } else {
    ws.getColumn(1).width = 24;
    ws.getColumn(2).width = 72;
    widths = [24, 72];
  }

  const lastCol = Math.max(2, nCols);
  const mergedChars = Math.floor(widths.slice(1, lastCol).reduce((a, b) => a + b, 0) * 1.05) || 60;

  setMetaRow(ws, row++, pickLocaleText({ tr: 'Bölüm', en: 'Section' }), section.titleTr, lastCol, mergedChars);
  if (section.summaryTr) {
    setMetaRow(ws, row++, pickLocaleText({ tr: 'Özet', en: 'Summary' }), section.summaryTr, lastCol, mergedChars);
  }
  for (const k of section.kpis) setMetaRow(ws, row++, k.labelTr, k.valueText, lastCol, mergedChars);
  const srcLabel = pickLocaleText({ tr: 'Kaynak', en: 'Source', el: 'Πηγή', fr: 'Source' });
  setMetaRow(
    ws,
    row++,
    pickLocaleText({ tr: 'Tazelik ve güven', en: 'Freshness & confidence' }),
    `${formatFreshnessTr(section.provenance, now)} · ${srcLabel}: ${section.provenance.sourceTr}`,
    lastCol,
    mergedChars
  );
  setMetaRow(
    ws,
    row++,
    pickLocaleText({ tr: 'Hesap dayanağı', en: 'Calculation basis' }),
    basisNoteTr(section),
    lastCol,
    mergedChars
  );

  // Logo: tablonun sağında (adresleri kaydırmaz).
  const logoCol = Math.max(nCols + 1, 3);
  ws.addImage(logoId, {
    tl: { col: logoCol, row: 0 },
    ext: { width: LOGO_W_PX, height: LOGO_H_PX },
    editAs: 'oneCell',
  });
  pageSetup(ws, nCols > 4, Boolean(table), logoCol + 4, row);
}

function validRef(section: PackSection | undefined, cell: string): boolean {
  if (!section?.table) return false;
  const m = /^([A-Z]+)(\d+)$/.exec(cell);
  if (!m) return false;
  const col = m[1].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const r = section.table.rows[Number(m[2]) - 2];
  const v = r?.[col];
  return v !== undefined && v !== '';
}

function addSummarySheet(
  wb: ExcelJS.Workbook,
  model: BoardPackModel,
  names: Map<PackSection, string>,
  logoId: number,
  summarySheetName: string,
  inputsSheetName: string
): void {
  const ws = wb.addWorksheet(summarySheetName, { properties: { defaultRowHeight: 16 } });
  ws.getColumn(1).width = 34;
  ws.getColumn(2).width = 30;
  ws.getColumn(3).width = 62;
  // Logo: A1 (reserve three rows height)
  ws.addImage(logoId, { tl: { col: 0, row: 0 }, ext: { width: LOGO_W_PX, height: LOGO_H_PX }, editAs: 'oneCell' });
  ws.getRow(1).height = 20;
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 20;

  let r = 5;
  const title = ws.getCell(r, 1);
  title.value = pickLocaleText({
    tr: 'Kurul Sunumu Paketi — Yönetici Özeti',
    en: 'Executive Board Pack — Summary',
  });
  title.font = { bold: true, size: 16, color: { argb: BRAND } };
  r++;
  ws.mergeCells(r, 1, r, 3);
  const sum = ws.getCell(r, 1);
  sum.value = model.cover.summaryTr;
  sum.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(r).height = 32;
  r += 2;

  const head = (row: number, labels: string[]): void => {
    labels.forEach((l, i) => {
      const c = ws.getCell(row, i + 1);
      c.value = l;
      c.font = { bold: true, size: 10 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
      c.border = { bottom: { style: 'thin', color: { argb: 'FFB8C0C9' } } };
    });
  };

  head(r++, pickLocaleText({ tr: ['Gösterge', 'Değer', 'Not'], en: ['Metric', 'Value', 'Note'] }));
  const byId = new Map(model.sections.map((s) => [s.id, s]));
  for (const k of model.coverKpis) {
    ws.getCell(r, 1).value = k.labelTr;
    const c = ws.getCell(r, 2);
    c.alignment = { horizontal: 'right' };
    c.font = { bold: true };
    const target = k.ref ? byId.get(k.ref.sectionId) : undefined;
    const targetName = target ? names.get(target) : undefined;
    if (k.value !== undefined && Number.isFinite(k.value)) {
      if (k.ref && target && targetName && validRef(target, k.ref.cell)) {
        c.value = { formula: `${sheetRef(targetName)}${k.ref.cell}`, result: k.value };
        ws.getCell(r, 3).value = pickLocaleText({
          tr: `Canlı bağlantı: ${targetName} sayfası, ${k.ref.cell}`,
          en: `Live link: sheet ${targetName}, cell ${k.ref.cell}`,
        });
      } else {
        c.value = k.value;
        ws.getCell(r, 3).value = pickLocaleText({
          tr: 'Hız-maliyet planından',
          en: 'From speed-cost optimization',
        });
      }
      if (k.excelFormat) c.numFmt = k.excelFormat;
    } else {
      c.value = k.valueText;
      ws.getCell(r, 3).value = pickLocaleText({
        tr: 'Rota seçildiğinde hesaplanır',
        en: 'Calculated when a route is selected',
      });
    }
    ws.getCell(r, 3).font = { size: 9, color: { argb: MUTED } };
    r++;
  }
  r++;

  head(r++, pickLocaleText({ tr: ['Bilgi', 'Değer', ''], en: ['Item', 'Value', ''] }));
  for (const f of model.coverFacts) {
    ws.getCell(r, 1).value = f.labelTr;
    ws.mergeCells(r, 2, r, 3);
    const c = ws.getCell(r, 2);
    c.value = f.valueText;
    c.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(r).height = Math.max(16, Math.ceil(f.valueText.length / 85) * 15);
    r++;
  }
  r++;

  head(
    r++,
    pickLocaleText({
      tr: ['Bölüm', 'Sayfa', 'Tazelik ve güven'],
      en: ['Section', 'Sheet', 'Freshness & confidence'],
    })
  );
  const now = model.generatedAt;
  for (const s of model.sections) {
    ws.getCell(r, 1).value = s.titleTr;
    ws.getCell(r, 2).value = names.get(s) ?? '';
    ws.getCell(r, 3).value = formatFreshnessTr(s.provenance, now);
    r++;
  }
  r++;
  const note = ws.getCell(r, 1);
  note.value = pickLocaleText({
    tr: `Hazırlanma: ${model.dateLabelTr} · Girdiler "${inputsSheetName}" sayfasındadır; hesaplanan sütunlar canlı formüldür.`,
    en: `Prepared: ${model.dateLabelTr} · Inputs are on sheet "${inputsSheetName}"; computed columns use live formulas.`,
  });
  note.font = { size: 9, color: { argb: MUTED } };

  ws.views = [{ state: 'frozen', ySplit: 4 }];
  pageSetup(ws, false, false, 7, r);
}

export async function renderBoardPackXlsx(model: BoardPackModel): Promise<Uint8Array> {
  const excelMod: any = await import('exceljs');
  const ExcelCtor = excelMod.default ?? excelMod;
  const wb: ExcelJS.Workbook = new ExcelCtor.Workbook();
  wb.creator = 'CAELUS OS';
  wb.lastModifiedBy = 'CAELUS OS';
  wb.created = model.generatedAt;
  wb.modified = model.generatedAt;
  wb.title = model.titleTr;
  wb.company = 'CAELUS OS';

  const logoId = wb.addImage({ base64: CAELUS_LOGO_PNG_BASE64, extension: 'png' });

  const summarySheetName = pickLocaleText({ tr: 'Özet', en: 'Summary' });
  const inputsSheetName = getInputsSheetName();
  const taken = new Set<string>([summarySheetName.toLowerCase(), inputsSheetName.toLowerCase()]);
  const names = new Map<PackSection, string>();
  model.sections.forEach((s, i) =>
    names.set(
      s,
      sanitizeSheetName(
        s.titleTr,
        taken,
        pickLocaleText({ tr: `Bölüm ${i + 1}`, en: `Section ${i + 1}` })
      )
    )
  );

  addSummarySheet(wb, model, names, logoId, summarySheetName, inputsSheetName);
  addSectionSheet(wb, inputsSheetName, model.inputs, logoId, model.generatedAt);
  for (const s of model.sections) addSectionSheet(wb, names.get(s) as string, s, logoId, model.generatedAt);

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
