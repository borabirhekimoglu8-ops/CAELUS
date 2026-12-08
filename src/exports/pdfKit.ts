import type { PDFDocument, PDFFont, PDFImage, PDFPage } from 'pdf-lib';
import { CAELUS_LOGO_ASPECT, caelusLogoPngBytes } from '../brand/caelusLogo';
import { pickLocaleText } from '../i18n/activeLocale';
import regularUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url';
import boldUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url';

/**
 * CAELUS PDF çatısı — Türkçe/Yunanca/Fransızca karakterleri tam destekleyen gömülü yazı tipi,
 * her sayfada CAELUS logosu, sayfa numarası ve tablo/KPI yardımcıları.
 * Tarayıcıda ve Node'da (test/betik) çalışır.
 */

export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

export type FontLoader = () => Promise<PdfFonts>;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      pickLocaleText({
        tr: `Yazı tipi yüklenemedi: ${url}`,
        en: `Failed to load font: ${url}`,
      })
    );
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Tarayıcı varsayılanı. Testlerde `nodeFontLoader` (src/exports/pdfFontsNode.ts) kullanılır. */
export const browserFontLoader: FontLoader = async () => ({
  regular: await fetchBytes(regularUrl),
  bold: await fetchBytes(boldUrl),
});

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 42;
const HEADER_H = 54;
const FOOTER_H = 34;

const INK_RGB = [0.07, 0.1, 0.16] as const;
const MUTED_RGB = [0.38, 0.42, 0.47] as const;
const LINE_RGB = [0.82, 0.84, 0.87] as const;
const BRAND_RGB = [0.047, 0.325, 0.608] as const;
const BRASS_RGB = [0.58, 0.47, 0.27] as const;

type ColorFactory = (r: number, g: number, b: number) => any;
let rgbFn: ColorFactory = (r, g, b) => ({ type: 'RGB', red: r, green: g, blue: b });
const INK = () => rgbFn(...INK_RGB);
const MUTED = () => rgbFn(...MUTED_RGB);
const LINE = () => rgbFn(...LINE_RGB);
const BRAND = () => rgbFn(...BRAND_RGB);
const BRASS = () => rgbFn(...BRASS_RGB);

export interface PdfTable {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  /** Sütun genişlik oranları (toplamı 1 olacak şekilde normalize edilir). */
  widths?: readonly number[];
  numericColumns?: readonly number[];
  fontSize?: number;
}

export interface CaelusPdfOptions {
  titleTr: string;
  subtitleTr?: string;
  footerTr?: string;
  fonts?: PdfFonts;
  fontLoader?: FontLoader;
  now?: Date;
}

export class CaelusPdf {
  private doc: PDFDocument;
  private regular: PDFFont;
  private bold: PDFFont;
  private logo: PDFImage;
  private page!: PDFPage;
  private y = 0;
  private readonly opts: CaelusPdfOptions;
  private readonly now: Date;
  private pageNumbers: PDFPage[] = [];

  private constructor(
    doc: PDFDocument,
    regular: PDFFont,
    bold: PDFFont,
    logo: PDFImage,
    opts: CaelusPdfOptions
  ) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.logo = logo;
    this.opts = opts;
    this.now = opts.now ?? new Date();
  }

  static async create(opts: CaelusPdfOptions): Promise<CaelusPdf> {
    const [{ PDFDocument, rgb }, fontkitMod] = await Promise.all([
      import('pdf-lib'),
      import('@pdf-lib/fontkit'),
    ]);
    rgbFn = rgb;
    const fontkit: any = (fontkitMod as any).default ?? fontkitMod;
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const fonts = opts.fonts ?? (await (opts.fontLoader ?? browserFontLoader)());
    // subset: true → yalnızca kullanılan glifler gömülür.
    const regular = await doc.embedFont(fonts.regular, { subset: true });
    const bold = await doc.embedFont(fonts.bold, { subset: true });
    const logo = await doc.embedPng(caelusLogoPngBytes());
    doc.setTitle(opts.titleTr);
    doc.setAuthor('CAELUS OS');
    doc.setProducer('CAELUS OS');
    doc.setCreator('CAELUS OS');
    doc.setCreationDate(opts.now ?? new Date());
    const pdf = new CaelusPdf(doc, regular, bold, logo, opts);
    pdf.newPage();
    return pdf;
  }

  /* ------------------------------------------------------------------ */
  newPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pageNumbers.push(this.page);
    const logoH = 26;
    const logoW = logoH * CAELUS_LOGO_ASPECT;
    this.page.drawImage(this.logo, {
      x: MARGIN,
      y: PAGE_H - MARGIN - logoH + 6,
      width: logoW,
      height: logoH,
    });
    const title = this.opts.titleTr;
    const tw = this.regular.widthOfTextAtSize(title, 8.5);
    this.page.drawText(title, {
      x: PAGE_W - MARGIN - tw,
      y: PAGE_H - MARGIN - 6,
      size: 8.5,
      font: this.regular,
      color: MUTED(),
    });
    this.page.drawLine({
      start: { x: MARGIN, y: PAGE_H - MARGIN - logoH + 1 },
      end: { x: PAGE_W - MARGIN, y: PAGE_H - MARGIN - logoH + 1 },
      thickness: 0.6,
      color: LINE(),
    });
    this.y = PAGE_H - MARGIN - HEADER_H;
  }

  private ensure(height: number): void {
    if (this.y - height < MARGIN + FOOTER_H) this.newPage();
  }

  get pageCount(): number {
    return this.doc.getPageCount();
  }

  /* ------------------------------------------------------------------ */
  wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        out.push('');
        continue;
      }
      let line = '';
      for (const w of words) {
        const trial = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
          line = trial;
        } else {
          if (line) out.push(line);
          // çok uzun tek sözcük: karakter bazlı böl
          if (font.widthOfTextAtSize(w, size) > maxWidth) {
            let chunk = '';
            for (const ch of w) {
              if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) {
                out.push(chunk);
                chunk = ch;
              } else chunk += ch;
            }
            line = chunk;
          } else line = w;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }

  title(text: string, subtitle?: string): void {
    const maxW = PAGE_W - 2 * MARGIN;
    const titleLines = this.wrap(text, this.bold, 20, maxW);
    this.ensure(titleLines.length * 24 + (subtitle ? 26 : 12));
    for (const l of titleLines) {
      this.page.drawText(l, { x: MARGIN, y: this.y - 18, size: 20, font: this.bold, color: INK() });
      this.y -= 24;
    }
    this.y -= 4;
    if (subtitle) {
      for (const l of this.wrap(subtitle, this.regular, 10, maxW)) {
        this.ensure(16);
        this.page.drawText(l, { x: MARGIN, y: this.y - 10, size: 10, font: this.regular, color: MUTED() });
        this.y -= 14;
      }
    }
    this.y -= 8;
  }

  heading(text: string): void {
    const maxW = PAGE_W - 2 * MARGIN;
    const lines = this.wrap(text, this.bold, 13, maxW);
    this.ensure(lines.length * 16 + 18);
    this.y -= 8;
    for (const l of lines) {
      this.page.drawText(l, { x: MARGIN, y: this.y - 12, size: 13, font: this.bold, color: BRAND() });
      this.y -= 16;
    }
    this.y -= 4;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y + 2 },
      end: { x: PAGE_W - MARGIN, y: this.y + 2 },
      thickness: 0.5,
      color: LINE(),
    });
    this.y -= 6;
  }

  paragraph(text: string, opts?: { size?: number; muted?: boolean; bold?: boolean }): void {
    const size = opts?.size ?? 10;
    const font = opts?.bold ? this.bold : this.regular;
    const lines = this.wrap(text, font, size, PAGE_W - 2 * MARGIN);
    for (const l of lines) {
      this.ensure(size + 5);
      this.page.drawText(l, {
        x: MARGIN,
        y: this.y - size,
        size,
        font,
        color: opts?.muted ? MUTED() : INK(),
      });
      this.y -= size + 4;
    }
    this.y -= 4;
  }

  kpis(items: readonly { labelTr: string; valueText: string }[], perRow = 3): void {
    const gap = 8;
    const w = (PAGE_W - 2 * MARGIN - gap * (perRow - 1)) / perRow;
    for (let i = 0; i < items.length; i += perRow) {
      this.ensure(46);
      const chunk = items.slice(i, i + perRow);
      chunk.forEach((k, idx) => {
        const x = MARGIN + idx * (w + gap);
        this.page.drawRectangle({
          x,
          y: this.y - 40,
          width: w,
          height: 40,
          borderColor: LINE(),
          borderWidth: 0.7,
        });
        this.page.drawText(k.labelTr, {
          x: x + 8,
          y: this.y - 14,
          size: 8,
          font: this.regular,
          color: MUTED(),
          maxWidth: w - 16,
        });
        let vs = 13;
        while (vs > 8 && this.bold.widthOfTextAtSize(k.valueText, vs) > w - 16) vs -= 1;
        this.page.drawText(k.valueText, {
          x: x + 8,
          y: this.y - 32,
          size: vs,
          font: this.bold,
          color: INK(),
        });
      });
      this.y -= 48;
    }
    this.y -= 2;
  }

  keyValues(items: readonly { labelTr: string; valueText: string }[]): void {
    const labelW = 170;
    const valMaxW = PAGE_W - 2 * MARGIN - labelW;
    for (const it of items) {
      const labelLines = this.wrap(it.labelTr, this.regular, 9.5, labelW - 8);
      const valLines = this.wrap(it.valueText, this.regular, 9.5, valMaxW);
      const rowLines = Math.max(1, labelLines.length, valLines.length);
      this.ensure(rowLines * 13 + 4);
      labelLines.forEach((l, i) => {
        this.page.drawText(l, {
          x: MARGIN,
          y: this.y - 10 - i * 13,
          size: 9.5,
          font: this.regular,
          color: MUTED(),
        });
      });
      valLines.forEach((l, i) => {
        this.page.drawText(l, {
          x: MARGIN + labelW,
          y: this.y - 10 - i * 13,
          size: 9.5,
          font: this.regular,
          color: INK(),
        });
      });
      this.y -= rowLines * 13 + 3;
    }
    this.y -= 4;
  }

  table(t: PdfTable): void {
    if (!t.headers || t.headers.length === 0) return;
    const size = t.fontSize ?? 8.5;
    const total = PAGE_W - 2 * MARGIN;
    const raw = t.widths ?? t.headers.map(() => 1);
    const sum = raw.reduce((a, b) => a + b, 0) || 1;
    const widths = raw.map((r) => (r / sum) * total);
    const numeric = new Set(t.numericColumns ?? []);
    const pad = 4;
    const drawRow = (cells: readonly string[], isHeader: boolean) => {
      if (cells.length === 0) return;
      const font = isHeader ? this.bold : this.regular;
      const wrapped = cells.map((c, i) => this.wrap(c, font, size, Math.max(16, (widths[i] ?? 40) - 2 * pad)));
      const rows = Math.max(1, ...wrapped.map((w) => w.length));
      const h = rows * (size + 3) + 6;
      this.ensure(h);
      if (isHeader) {
        this.page.drawRectangle({
          x: MARGIN,
          y: this.y - h,
          width: total,
          height: h,
          color: rgbFn(0.94, 0.95, 0.97),
        });
      }
      let x = MARGIN;
      wrapped.forEach((lines, i) => {
        lines.forEach((l, li) => {
          const lw = font.widthOfTextAtSize(l, size);
          const colW = widths[i] ?? 40;
          const tx = numeric.has(i) ? x + colW - pad - lw : x + pad;
          this.page.drawText(l, {
            x: tx,
            y: this.y - size - 3 - li * (size + 3),
            size,
            font,
            color: INK(),
          });
        });
        x += widths[i] ?? 40;
      });
      this.page.drawLine({
        start: { x: MARGIN, y: this.y - h },
        end: { x: MARGIN + total, y: this.y - h },
        thickness: 0.4,
        color: LINE(),
      });
      this.y -= h;
    };
    drawRow(t.headers, true);
    for (const r of t.rows) {
      // başlık satırını sayfa geçişlerinde tekrar et
      const before = this.pageCount;
      drawRow(r, false);
      if (this.pageCount !== before) {
        // satır yeni sayfaya sarktı; üstüne başlık ekleme (basit ve tutarlı kalsın)
      }
    }
    this.y -= 10;
  }

  spacer(h = 10): void {
    this.y -= h;
  }

  /* ------------------------------------------------------------------ */
  async save(): Promise<Uint8Array> {
    const total = this.pageNumbers.length;
    const footer =
      this.opts.footerTr ??
      pickLocaleText({
        tr: 'CAELUS OS · Gizli — yalnızca kurul kullanımı',
        en: 'CAELUS OS · Confidential — board use only',
        el: 'CAELUS OS · Εμπιστευτικό — αποκλειστικά για χρήση ΔΣ',
        fr: 'CAELUS OS · Confidentiel — usage réservé au conseil',
      });
    const stamp = this.now.toISOString().slice(0, 16).replace('T', ' ');
    this.pageNumbers.forEach((p, i) => {
      p.drawLine({
        start: { x: MARGIN, y: MARGIN + 14 },
        end: { x: PAGE_W - MARGIN, y: MARGIN + 14 },
        thickness: 0.5,
        color: LINE(),
      });
      p.drawText(`${footer} · ${stamp}`, {
        x: MARGIN,
        y: MARGIN,
        size: 7.5,
        font: this.regular,
        color: BRASS(),
      });
      const label = pickLocaleText({
        tr: `Sayfa ${i + 1} / ${total}`,
        en: `Page ${i + 1} / ${total}`,
        el: `Σελίδα ${i + 1} / ${total}`,
        fr: `Page ${i + 1} / ${total}`,
      });
      const lw = this.regular.widthOfTextAtSize(label, 7.5);
      p.drawText(label, {
        x: PAGE_W - MARGIN - lw,
        y: MARGIN,
        size: 7.5,
        font: this.regular,
        color: MUTED(),
      });
    });
    return this.doc.save();
  }
}
