import { CaelusPdf, type FontLoader, type PdfFonts } from '../../exports/pdfKit';
import { pickLocaleText } from '../../i18n/activeLocale';
import {
  BASIS_LABEL_TR,
  EVENT_EFFECT_LABEL_TR,
  EVENT_KIND_LABEL_TR,
  laytimeAssumptionText,
  laytimeDisclaimerText,
  fmtDaysFromMin,
  fmtUsd,
  formatDuration,
  formatIsoTr,
  type LaytimeResult,
} from './laytime';

export interface LaytimeInvoicePdfOptions {
  fontLoader?: FontLoader;
  fonts?: PdfFonts;
  /** Document timestamp; injected externally for pure determinism. */
  now?: Date;
  /** Optional reference header (e.g. vessel/voyage identifier — user input). */
  referenceTr?: string;
}

/** Laytime/demurrage statement summary PDF (`CaelusPdf`). Throws on invalid result. */
export async function buildLaytimeInvoicePdf(
  result: LaytimeResult,
  opts: LaytimeInvoicePdfOptions = {}
): Promise<Uint8Array> {
  if (!result.valid) {
    throw new Error(
      pickLocaleText({
        tr: 'Geçersiz laytime sonucu: PDF üretilemez.',
        en: 'Invalid laytime result: cannot generate PDF.',
      })
    );
  }
  const titleText = pickLocaleText({
    tr: 'Laytime ve Demurrage Hesabı',
    en: 'Laytime & Demurrage Statement',
  });
  const pdf = await CaelusPdf.create({
    titleTr: titleText,
    subtitleTr: opts.referenceTr,
    footerTr: pickLocaleText({
      tr: 'CAELUS OS · Referans hesap',
      en: 'CAELUS OS · Reference calculation',
    }),
    fonts: opts.fonts,
    fontLoader: opts.fontLoader,
    now: opts.now,
  });
  const i = result.input;
  const disclaimer = laytimeDisclaimerText();
  const assumption = laytimeAssumptionText();
  const daysUnit = pickLocaleText({ tr: 'gün', en: 'days' });

  pdf.title(titleText, opts.referenceTr);
  pdf.paragraph(disclaimer, { bold: true });
  pdf.paragraph(
    pickLocaleText({
      tr: `${assumption}: günlük oran, miktar, yükleme/boşaltma oranı ve tatiller referans girdilerdir.`,
      en: `${assumption}: daily rate, cargo quantity, load/discharge rate, and holidays are reference inputs.`,
    }),
    { muted: true, size: 9 }
  );

  pdf.kpis([
    { labelTr: 'Demurrage', valueText: fmtUsd(result.demurrageAmountUsd) },
    { labelTr: 'Despatch', valueText: fmtUsd(result.despatchAmountUsd) },
    {
      labelTr: pickLocaleText({ tr: 'Net tutar', en: 'Net balance' }),
      valueText: fmtUsd(result.netUsd),
    },
  ]);

  pdf.heading(pickLocaleText({ tr: 'Zaman çizelgesi', en: 'Timeline' }));
  pdf.keyValues([
    {
      labelTr: pickLocaleText({ tr: 'NOR verildi', en: 'NOR tendered' }),
      valueText: formatIsoTr(i.norIso),
    },
    {
      labelTr: pickLocaleText({ tr: 'Bildirim süresi', en: 'Notice turn time' }),
      valueText: pickLocaleText({ tr: `${i.noticeHours} saat`, en: `${i.noticeHours} hours` }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Laytime başlangıcı', en: 'Laytime commencement' }),
      valueText: `${formatIsoTr(result.laytimeStartIso)} (${
        i.startMode === 'commencement'
          ? pickLocaleText({ tr: 'işlem başlangıcı', en: 'commencement of work' })
          : pickLocaleText({ tr: 'NOR + bildirim süresi', en: 'NOR + turn time' })
      })`,
    },
    {
      labelTr: pickLocaleText({ tr: 'İşlem bitişi', en: 'Completion' }),
      valueText: formatIsoTr(i.completionIso),
    },
    {
      labelTr: pickLocaleText({ tr: 'Laytime bitişi', en: 'Laytime expiry' }),
      valueText: result.expiryIso
        ? formatIsoTr(result.expiryIso)
        : pickLocaleText({ tr: 'Laytime bitmedi', en: 'Laytime not exceeded' }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Gün esası', en: 'Day basis' }),
      valueText: `${BASIS_LABEL_TR[i.basis]}${
        i.weatherWorking
          ? pickLocaleText({ tr: ' · WWD (kötü hava sayılmaz)', en: ' · WWD (bad weather excluded)' })
          : ''
      }`,
    },
    {
      labelTr: 'Once on demurrage',
      valueText: i.onceOnDemurrage
        ? pickLocaleText({
            tr: 'Uygulandı (laytime sonrası dışlama yok)',
            en: 'Applied (no exclusions after expiry)',
          })
        : pickLocaleText({ tr: 'Uygulanmadı', en: 'Not applied' }),
    },
  ]);

  pdf.heading(pickLocaleText({ tr: 'Fatura özeti', en: 'Statement Summary' }));
  pdf.table({
    headers: pickLocaleText({
      tr: ['Kalem', 'Süre', 'Oran ($/gün)', 'Tutar'],
      en: ['Line Item', 'Duration', 'Rate ($/day)', 'Amount'],
    }),
    widths: [3, 3.2, 1.8, 2],
    numericColumns: [1, 2, 3],
    rows: result.lines.map((l) => [
      l.labelTr,
      l.durationMin === null
        ? '—'
        : `${formatDuration(l.durationMin)} (${fmtDaysFromMin(l.durationMin)} ${daysUnit})`,
      l.rateUsdPerDay === null ? '—' : fmtUsd(l.rateUsdPerDay),
      l.amountUsd === null ? '—' : fmtUsd(l.amountUsd),
    ]),
  });

  if (result.eventRows.length > 0) {
    pdf.heading(
      pickLocaleText({
        tr: 'Statement of Facts olayları',
        en: 'Statement of Facts Events',
      })
    );
    pdf.table({
      headers: pickLocaleText({
        tr: ['Olay', 'Başlangıç', 'Bitiş', 'Durum'],
        en: ['Event', 'Start', 'End', 'Effect'],
      }),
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
    pdf.heading(pickLocaleText({ tr: 'Talep süresi', en: 'Claim Time-Bar' }));
    pdf.paragraph(result.timeBar.messageTr);
    pdf.paragraph(result.timeBar.assumptionTr, { muted: true, size: 9 });
  }
  if (result.warnings.length > 0) {
    pdf.heading(pickLocaleText({ tr: 'Uyarılar', en: 'Warnings' }));
    for (const w of result.warnings) pdf.paragraph(`• ${w}`, { size: 9 });
  }

  pdf.spacer(6);
  pdf.paragraph(disclaimer, { muted: true, size: 9 });
  return pdf.save();
}
