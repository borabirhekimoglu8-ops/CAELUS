import { CaelusPdf, type FontLoader, type PdfFonts } from '../../exports/pdfKit';
import {
  BASIS_LABEL_TR,
  EVENT_EFFECT_LABEL_TR,
  EVENT_KIND_LABEL_TR,
  LAYTIME_ASSUMPTION_TR,
  LAYTIME_DISCLAIMER_TR,
  fmtDaysFromMin,
  fmtUsd,
  formatDuration,
  formatIsoTr,
  type LaytimeResult,
} from './laytime';

export interface LaytimeInvoicePdfOptions {
  fontLoader?: FontLoader;
  fonts?: PdfFonts;
  /** Belge zamanı; saf fonksiyon için dışarıdan verilir. */
  now?: Date;
  /** İsteğe bağlı başlık satırı (ör. gemi/sefer adı — kullanıcı girdisi). */
  referenceTr?: string;
}

/** Laytime/demurrage fatura özeti PDF'i (CaelusPdf). Geçersiz sonuç için hata fırlatır. */
export async function buildLaytimeInvoicePdf(
  result: LaytimeResult,
  opts: LaytimeInvoicePdfOptions = {}
): Promise<Uint8Array> {
  if (!result.valid) throw new Error('Geçersiz laytime sonucu: PDF üretilemez.');
  const pdf = await CaelusPdf.create({
    titleTr: 'Laytime ve Demurrage Hesabı',
    subtitleTr: opts.referenceTr,
    footerTr: 'CAELUS OS · Referans hesap',
    fonts: opts.fonts,
    fontLoader: opts.fontLoader,
    now: opts.now,
  });
  const i = result.input;

  pdf.title('Laytime ve Demurrage Hesabı', opts.referenceTr);
  pdf.paragraph(LAYTIME_DISCLAIMER_TR, { bold: true });
  pdf.paragraph(`${LAYTIME_ASSUMPTION_TR}: günlük oran, miktar, yükleme/boşaltma oranı ve tatiller örnek girdidir.`, {
    muted: true,
    size: 9,
  });

  pdf.kpis([
    { labelTr: 'Demurrage', valueText: fmtUsd(result.demurrageAmountUsd) },
    { labelTr: 'Despatch', valueText: fmtUsd(result.despatchAmountUsd) },
    { labelTr: 'Net tutar', valueText: fmtUsd(result.netUsd) },
  ]);

  pdf.heading('Zaman çizelgesi');
  pdf.keyValues([
    { labelTr: 'NOR verildi', valueText: formatIsoTr(i.norIso) },
    { labelTr: 'Bildirim süresi', valueText: `${i.noticeHours} saat` },
    {
      labelTr: 'Laytime başlangıcı',
      valueText: `${formatIsoTr(result.laytimeStartIso)} (${i.startMode === 'commencement' ? 'işlem başlangıcı' : 'NOR + bildirim süresi'})`,
    },
    { labelTr: 'İşlem bitişi', valueText: formatIsoTr(i.completionIso) },
    { labelTr: 'Laytime bitişi', valueText: result.expiryIso ? formatIsoTr(result.expiryIso) : 'Laytime bitmedi' },
    { labelTr: 'Gün esası', valueText: `${BASIS_LABEL_TR[i.basis]}${i.weatherWorking ? ' · WWD (kötü hava sayılmaz)' : ''}` },
    {
      labelTr: 'Once on demurrage',
      valueText: i.onceOnDemurrage ? 'Uygulandı (laytime sonrası dışlama yok)' : 'Uygulanmadı',
    },
  ]);

  pdf.heading('Fatura özeti');
  pdf.table({
    headers: ['Kalem', 'Süre', 'Oran ($/gün)', 'Tutar'],
    widths: [3, 3.2, 1.8, 2],
    numericColumns: [1, 2, 3],
    rows: result.lines.map((l) => [
      l.labelTr,
      l.durationMin === null ? '—' : `${formatDuration(l.durationMin)} (${fmtDaysFromMin(l.durationMin)} gün)`,
      l.rateUsdPerDay === null ? '—' : fmtUsd(l.rateUsdPerDay),
      l.amountUsd === null ? '—' : fmtUsd(l.amountUsd),
    ]),
  });

  if (result.eventRows.length > 0) {
    pdf.heading('Statement of Facts olayları');
    pdf.table({
      headers: ['Olay', 'Başlangıç', 'Bitiş', 'Durum'],
      widths: [3.4, 2.2, 2.2, 1.6],
      rows: result.eventRows.map((e) => [
        `${e.labelTr} (${EVENT_KIND_LABEL_TR[e.kind]})`,
        formatIsoTr(e.startIso),
        formatIsoTr(e.endIso),
        EVENT_EFFECT_LABEL_TR[e.effect],
      ]),
    });
  }

  if (result.timeBar) {
    pdf.heading('Talep süresi');
    pdf.paragraph(result.timeBar.messageTr);
    pdf.paragraph(result.timeBar.assumptionTr, { muted: true, size: 9 });
  }
  if (result.warnings.length > 0) {
    pdf.heading('Uyarılar');
    for (const w of result.warnings) pdf.paragraph(`• ${w}`, { size: 9 });
  }

  pdf.spacer(6);
  pdf.paragraph(LAYTIME_DISCLAIMER_TR, { muted: true, size: 9 });
  return pdf.save();
}
