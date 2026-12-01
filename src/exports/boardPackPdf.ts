import { CaelusPdf, type FontLoader, type PdfTable } from './pdfKit';
import { formatFreshnessTr } from '../platform/freshness';
import type { BoardTable } from '../platform/types';
import { formatCellText } from './boardPackFormat';
import { basisNoteTr, type BoardPackModel, type PackSection } from './boardPackModel';

/**
 * Kurul paketi — PDF çıktısı (`CaelusPdf` sarmalayıcısı).
 * pdfKit.ts'e dokunmadan: tablo sütun oranları ve yazı boyutu burada hesaplanır.
 */

function toPdfTable(t: BoardTable): PdfTable {
  const n = t.headersTr.length;
  const widths = t.headersTr.map((h, ci) => {
    let longest = h.length * 0.8;
    for (const r of t.rows) {
      const cell = r[ci];
      if (cell === undefined) continue;
      longest = Math.max(longest, Math.min(formatCellText(cell, t.columnFormats?.[ci]).length, 28));
    }
    return Math.max(6, longest);
  });
  // İlk sütun (ad) biraz daha geniş olsun.
  widths[0] = Math.max(widths[0], 18);
  return {
    headers: t.headersTr,
    rows: t.rows.map((r) =>
      t.headersTr.map((_, ci) => (r[ci] === undefined ? '' : formatCellText(r[ci], t.columnFormats?.[ci])))
    ),
    widths,
    numericColumns: t.numericColumns,
    fontSize: n >= 8 ? 7 : n >= 5 ? 8 : 8.5,
  };
}

function writeSection(pdf: CaelusPdf, s: PackSection, now: Date, opts?: { newPage?: boolean }): void {
  if (opts?.newPage) pdf.newPage();
  pdf.heading(s.titleTr);
  if (s.summaryTr) pdf.paragraph(s.summaryTr);
  if (s.kpis.length > 0) pdf.kpis(s.kpis, Math.min(4, Math.max(2, s.kpis.length)));
  if (s.table && s.table.headersTr.length > 0) pdf.table(toPdfTable(s.table));
  pdf.paragraph(`Veri tazeliği: ${formatFreshnessTr(s.provenance, now)} · Kaynak: ${s.provenance.sourceTr}`, {
    size: 8.5,
    muted: true,
  });
  pdf.paragraph(`Hesap dayanağı: ${basisNoteTr(s)}`, { size: 8.5, muted: true });
}

export async function renderBoardPackPdf(
  model: BoardPackModel,
  opts: { fontLoader?: FontLoader } = {}
): Promise<Uint8Array> {
  const now = model.generatedAt;
  const pdf = await CaelusPdf.create({
    titleTr: model.titleTr,
    subtitleTr: model.routeTr,
    fontLoader: opts.fontLoader,
    now,
  });

  // Kapak
  pdf.title('Kurul Sunumu Paketi', `${model.vesselTr} · ${model.dateLabelTr}`);
  pdf.heading(model.cover.titleTr);
  pdf.paragraph(model.cover.summaryTr);
  pdf.kpis(model.cover.kpis, 2);
  pdf.keyValues(model.coverFacts);
  if (model.cover.table) pdf.table(toPdfTable(model.cover.table));
  pdf.paragraph(`Hesap dayanağı: ${model.cover.basisTr ?? ''}`, { size: 8.5, muted: true });
  if (model.warnings.length > 0) {
    pdf.paragraph(`Uyarı: ${model.warnings.join(' ')}`, { size: 8.5, muted: true });
  }

  // Bölümler
  model.sections.forEach((s, i) => writeSection(pdf, s, now, { newPage: i === 0 }));
  return pdf.save();
}
