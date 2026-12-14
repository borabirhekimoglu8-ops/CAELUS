// @vitest-environment node
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import ExcelJS from 'exceljs';
// @ts-ignore — fast-formula-parser tip bildirimi içermez
import FormulaParser from 'fast-formula-parser';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';
import { buildBoardPack, boardPackFileName, type BoardPackResult } from '../src/exports/boardPack';
import { nodeFontLoader } from '../src/exports/pdfFontsNode';
import { modelProvenance } from '../src/platform/freshness';
import { setActiveLocale } from '../src/i18n/activeLocale';
import type { BoardSection } from '../src/platform/types';

/* -------------------------------------------------------------------------- */
/*  Yardımcılar                                                               */
/* -------------------------------------------------------------------------- */

async function loadWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

interface FormulaCheck {
  sheet: string;
  address: string;
  formula: string;
  cached: number | string;
  recomputed: number | string;
}

/** Her formülü fast-formula-parser ile (çapraz sayfa başvuruları dahil) yeniden hesaplar. */
function recomputeAllFormulas(wb: ExcelJS.Workbook): { checks: FormulaCheck[]; errors: string[] } {
  const memo = new Map<string, number | string | null>();
  const errors: string[] = [];
  const key = (sheet: string, row: number, col: number): string => `${sheet}!${row}:${col}`;

  const flat = (args: unknown[]): number[] =>
    args
      .map((a) => (a && typeof a === 'object' && 'value' in (a as object) ? (a as { value: unknown }).value : a))
      .flat(Infinity)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  // Ayrıştırıcı yeniden girişli değil: iç içe hücre çözümlemesi için her formüle yeni örnek.
  const makeParser = (): any => new FormulaParser({
    functions: {
      MIN: (...a: unknown[]) => Math.min(...flat(a)),
      MAX: (...a: unknown[]) => Math.max(...flat(a)),
    },
    onCell: (ref: { sheet: string; row: number; col: number }) => valueOf(ref.sheet, ref.row, ref.col),
    onRange: (ref: { sheet: string; from: { row: number; col: number }; to: { row: number; col: number } }) => {
      const out: (number | string | null)[][] = [];
      for (let r = ref.from.row; r <= ref.to.row; r++) {
        const line: (number | string | null)[] = [];
        for (let c = ref.from.col; c <= ref.to.col; c++) line.push(valueOf(ref.sheet, r, c));
        out.push(line);
      }
      return out;
    },
  });

  function valueOf(sheet: string, row: number, col: number): number | string | null {
    const k = key(sheet, row, col);
    if (memo.has(k)) return memo.get(k) ?? null;
    const ws = wb.getWorksheet(sheet);
    if (!ws) throw new Error(`Sayfa yok: ${sheet}`);
    const v = ws.getCell(row, col).value as any;
    let out: number | string | null;
    if (v && typeof v === 'object' && 'formula' in v) {
      let res: unknown;
      try {
        res = makeParser().parse(v.formula, { sheet, row, col });
      } catch (err) {
        throw new Error(
          `Formül çözülemedi ${sheet}!R${row}C${col} «${v.formula}»: ${String((err as Error)?.message ?? err)}`,
          { cause: err }
        );
      }
      out = typeof res === 'number' || typeof res === 'string' ? res : null;
      if (out === null) errors.push(`${sheet}!R${row}C${col}: ${String(res)}`);
    } else if (v === undefined || v === null || v === '') {
      out = null;
    } else if (v instanceof Date) {
      out = Math.round(v.getTime() / 86400000 + 25569);
    } else if (typeof v === 'number' || typeof v === 'string') {
      out = v;
    } else {
      out = null;
    }
    memo.set(k, out);
    return out;
  }

  const checks: FormulaCheck[] = [];
  wb.eachSheet((ws) => {
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        const v = cell.value as any;
        if (v && typeof v === 'object' && 'formula' in v) {
          const recomputed = valueOf(ws.name, Number(cell.row), Number(cell.col));
          checks.push({
            sheet: ws.name,
            address: cell.address,
            formula: v.formula,
            // exceljs XML serileştiricisi 0 sonucunu (falsy) yazmaz; tanımsız → 0 kabul edilir.
            cached: typeof v.result === 'string' ? v.result : v.result === undefined ? 0 : Number(v.result),
            recomputed: typeof recomputed === 'string' ? recomputed : Number(recomputed),
          });
        }
      });
    });
  });
  return { checks, errors };
}

async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(tc.items.map((item: any) => item.str).join(' '));
  }
  await doc.destroy?.();
  return pages;
}

/* -------------------------------------------------------------------------- */

describe('Kurul sunumu paketi', () => {
  const ctx = buildTestContext();
  let pack: BoardPackResult;
  let wb: ExcelJS.Workbook;

  beforeAll(async () => {
    setActiveLocale('en');
    pack = await buildBoardPack(ctx, { fontLoader: nodeFontLoader });
    wb = await loadWorkbook(pack.xlsx);
  }, 60000);

  afterEach(() => {
    setActiveLocale('en');
  });

  it('paket üretilir: kapak + Satış + Bakım bölümleri ve rozet listesi', () => {
    expect(pack.pdf.byteLength).toBeGreaterThan(5000);
    expect(pack.xlsx.byteLength).toBeGreaterThan(5000);
    expect(pack.html.length).toBeGreaterThan(2000);
    expect(pack.sectionCount).toBeGreaterThanOrEqual(3);
    const titles = pack.sections.map((s) => s.titleTr);
    expect(titles).toEqual(expect.arrayContaining(['Executive Summary', '6-Channel Sales', 'Class Maintenance Budget']));
    for (const s of pack.sections) expect(s.badgeTr).toMatch(/^(Live|Cache|Model) · .+ · \d+\/100 Confidence$/);
  });

  it('(i) PDF: her sayfada logo görüntüsü, metinde CAELUS ve başlıklar (EN varsayılan + TR karakter doğrulaması)', async () => {
    const doc = await PDFDocument.load(pack.pdf);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    for (const page of doc.getPages()) {
      const xobj = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
      expect(xobj?.keys().length ?? 0).toBeGreaterThanOrEqual(1);
    }
    const pages = await pdfText(pack.pdf);
    const text = pages.join('\n');
    expect(text).toContain('CAELUS');
    expect(text).toContain('Executive Summary');
    expect(text).toContain('Class Maintenance Budget');
    expect(text).toContain('6-Channel Sales');
    expect(text).toContain('Confidence');
    expect(text).toContain('Calculation basis');
    expect(text).toContain('İDO');
    expect(pages.length).toBe(doc.getPageCount());

    // Türkçe modda glif/başlık/HTML/Excel doğrulaması
    try {
      setActiveLocale('tr');
      const trPack = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: [] });
      const trText = (await pdfText(trPack.pdf)).join('\n');
      expect(trText).toContain('Yönetici Özeti');
      expect(trText).toContain('Klas Bakım Bütçesi');
      expect(trText).toContain('6 Kanallı Satış');
      expect(trText).toContain('Güven');
      expect(trText).toContain('Hesap dayanağı');
      expect(trPack.html).toContain('<html lang="tr">');
      const trWb = await loadWorkbook(trPack.xlsx);
      const trNames = trWb.worksheets.map((w) => w.name);
      expect(trNames[0]).toBe('Özet');
      expect(trNames).toContain('Girdiler');
    } finally {
      setActiveLocale('en');
    }
  }, 60000);

  it('(ii) xlsx: logo medyası her sayfada, ≥15 formül, tümü fast-formula-parser ile ±0.01 eşleşir', () => {
    expect(wb.model.media?.length ?? 0).toBeGreaterThanOrEqual(1);
    const names = wb.worksheets.map((w) => w.name);
    expect(names[0]).toBe('Summary');
    expect(names).toContain('Inputs');
    expect(names).toContain('6-Channel Sales');
    expect(names).toContain('Class Maintenance Budget');
    for (const ws of wb.worksheets) {
      expect(ws.name.length).toBeLessThanOrEqual(31);
      expect(ws.name).not.toMatch(/[\\/?*[\]:]/);
      const images = ws.getImages();
      expect(images.length, `${ws.name} sayfasında logo yok`).toBeGreaterThanOrEqual(1);
    }

    const { checks, errors } = recomputeAllFormulas(wb);
    expect(errors).toEqual([]);
    expect(checks.length).toBeGreaterThanOrEqual(15);
    for (const c of checks) {
      if (typeof c.cached === 'string' || typeof c.recomputed === 'string') {
        expect(String(c.recomputed), `${c.sheet}!${c.address} =${c.formula}`).toBe(String(c.cached));
      } else {
        expect(Number.isFinite(c.recomputed), `${c.sheet}!${c.address} hesaplanamadı`).toBe(true);
        expect(Math.abs(c.recomputed - c.cached), `${c.sheet}!${c.address} =${c.formula}`).toBeLessThanOrEqual(0.01);
      }
    }
    // Çapraz sayfa başvuruları gerçekten var ve çözümlenmiş.
    const cross = checks.filter((c) => /Inputs!|'[^']+'!/.test(c.formula));
    expect(cross.length).toBeGreaterThanOrEqual(10);
    expect(cross.some((c) => c.sheet === 'Summary')).toBe(true);
  }, 30000);

  it('xlsx düzeni: tablo başlıkları A1 satırında, logo sağda, başlık kalın + dondurulmuş', () => {
    for (const name of ['6-Channel Sales', 'Class Maintenance Budget', 'Inputs']) {
      const ws = wb.getWorksheet(name)!;
      expect(ws.getCell('A1').font?.bold).toBe(true);
      expect(ws.views?.[0]?.state).toBe('frozen');
      const img = ws.getImages()[0];
      const nCols = ws.getRow(1).actualCellCount;
      expect(img.range.tl.col, `${name} logo sütunu`).toBeGreaterThanOrEqual(nCols);
      expect(ws.headerFooter?.oddHeader).toContain('CAELUS');
    }
    const sales = wb.getWorksheet('6-Channel Sales')!;
    expect(sales.getCell('A1').value).toBe('Channel');
    expect(String((sales.getCell('F2').value as any).formula)).toBe('ROUND(D2*E2,0)');
    expect(String((sales.getCell('E2').value as any).formula)).toContain('Inputs!$B$2');
    expect(sales.getCell('F2').numFmt).toBe('#,##0');
    expect(wb.getWorksheet('Summary')!.getImages().length).toBeGreaterThanOrEqual(1);
  });

  it('Excel değerleri motor çıktısıyla birebir aynı', () => {
    const sales = wb.getWorksheet('6-Channel Sales')!;
    ctx.commercial.channels.forEach((ch, i) => {
      const r = i + 2;
      expect((sales.getCell(`D${r}`).value as any).result).toBe(ch.annualPassengers);
      expect((sales.getCell(`E${r}`).value as any).result).toBeCloseTo(ch.grossTicketEur, 2);
      expect((sales.getCell(`F${r}`).value as any).result).toBe(ch.annualGrossRevenueEur);
      expect((sales.getCell(`H${r}`).value as any).result).toBe(ch.annualCommissionCostEur);
      expect((sales.getCell(`I${r}`).value as any).result).toBe(ch.annualNetRevenueEur);
    });
    expect((sales.getCell('I10').value as any).result).toBe(ctx.commercial.annualTotalNetRevenueEur);
    const maint = wb.getWorksheet('Class Maintenance Budget')!;
    expect((maint.getCell('B7').value as any).result).toBe(ctx.maintenance.totalAnnualMaintenanceEur);
  });

  it('(iii) HTML: gömülü SVG logo, tabular-nums, lang="en", rozet metinleri, başlık yapısı', () => {
    const html = pack.html;
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<svg');
    expect(html).toContain('tabular-nums');
    expect(html).toContain('@media print');
    expect(html).toContain('Executive Summary');
    expect(html).toContain('Class Maintenance Budget');
    expect((html.match(/<h1[ >]/g) ?? []).length).toBe(1);
    expect((html.match(/<h2[ >]/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(html).toMatch(/Model · [^<]+ · \d+\/100 Confidence/);
    expect(html).toContain('Vessel');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/box-shadow|gradient\(/);
  });

  it('gemi seçilmediğinde "No vessel selected" etiketi yazılır', async () => {
    const noVessel = buildTestContext({ vessel: null });
    const p = await buildBoardPack(noVessel, { fontLoader: nodeFontLoader, sections: [] });
    expect(p.html).toContain('No vessel selected');
    const text = (await pdfText(p.pdf)).join(' ');
    expect(text).toContain('No vessel selected');
  }, 60000);

  it('(iv) enjekte edilen formüllü bölüm: xlsx formülü korunur, adresler kaymaz', async () => {
    const fake: BoardSection = {
      id: 'sahte',
      titleTr: 'Sahte: Test/Bölüm?[1]',
      summaryTr: 'Deneme bölümü.',
      kpis: [{ labelTr: 'Toplam', valueText: '60' }],
      table: {
        headersTr: ['Kalem', 'Adet', 'Birim', 'Tutar'],
        rows: [
          ['A', 2, 10, { formula: 'B2*C2', result: 20 }],
          ['B', 3, 10, { formula: 'B3*C3', result: 30 }],
          ['Toplam', { formula: 'SUM(B2:B3)', result: 5 }, '', { formula: 'SUM(D2:D3)', result: 50 }],
        ],
        numericColumns: [1, 2, 3],
        columnFormats: { 3: '#,##0.00' },
      },
      provenance: modelProvenance('Sahte kaynak', TEST_NOW, 70),
    };
    const p = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: [fake] });
    const w = await loadWorkbook(p.xlsx);
    const ws = w.worksheets.find((s) => s.name.startsWith('Sahte'))!;
    expect(ws).toBeTruthy();
    expect(ws.name).not.toMatch(/[\\/?*[\]:]/);
    expect(ws.getCell('A1').value).toBe('Kalem');
    expect((ws.getCell('D2').value as any).formula).toBe('B2*C2');
    expect((ws.getCell('D4').value as any).formula).toBe('SUM(D2:D3)');
    expect(ws.getCell('D4').numFmt).toBe('#,##0.00');
    const { checks, errors } = recomputeAllFormulas(w);
    expect(errors).toEqual([]);
    const mine = checks.filter((c) => c.sheet === ws.name);
    expect(mine.length).toBe(4);
    for (const c of mine) expect(Math.abs(Number(c.recomputed) - Number(c.cached))).toBeLessThanOrEqual(0.01);
    expect(p.sectionCount).toBe(4);
    expect(p.html).toContain('Sahte: Test/Bölüm?[1]');
  }, 60000);

  it('(v) ek bölüm sayısı 0 olsa da paket üretilir; bozuk dış bölüm paketi bozmaz', async () => {
    const p = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: [] });
    expect(p.sectionCount).toBe(3);
    expect(p.pdf.byteLength).toBeGreaterThan(5000);
    expect((await loadWorkbook(p.xlsx)).worksheets.length).toBe(4); // Özet, Girdiler, Satış, Bakım … + 0
    const broken = [null, { id: '', titleTr: '', summaryTr: undefined, kpis: undefined, provenance: undefined }] as unknown as BoardSection[];
    const p2 = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: broken });
    expect(p2.sectionCount).toBe(4);
    expect(p2.warnings.length).toBeGreaterThan(0);
  }, 60000);

  it('varsayılan yol: kayıt defterinden bölümler toplanır (hata verirse paket yine üretilir)', async () => {
    const p = await buildBoardPack(ctx, { fontLoader: nodeFontLoader });
    expect(p.sectionCount).toBeGreaterThanOrEqual(3);
  }, 60000);

  it('dosya adı biçimi', () => {
    expect(boardPackFileName(ctx, TEST_NOW, 'pdf')).toBe('CAELUS_Board_Pack_TRSEF-GRSMI_2026-12-01.pdf');
    expect(boardPackFileName({ originPort: null, destinationPort: null }, TEST_NOW, 'xlsx')).toBe(
      'CAELUS_Board_Pack_NO-ROUTE_2026-12-01.xlsx'
    );
    try {
      setActiveLocale('tr');
      expect(boardPackFileName(ctx, TEST_NOW, 'pdf')).toBe('CAELUS_Kurul_Paketi_TRSEF-GRSMI_2026-12-01.pdf');
      expect(boardPackFileName({ originPort: null, destinationPort: null }, TEST_NOW, 'xlsx')).toBe(
        'CAELUS_Kurul_Paketi_ROTASIZ_2026-12-01.xlsx'
      );
    } finally {
      setActiveLocale('en');
    }
  });

  it('aynı girdi → aynı paket (deterministik HTML)', async () => {
    const a = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: [] });
    const b = await buildBoardPack(ctx, { fontLoader: nodeFontLoader, sections: [] });
    expect(a.html).toBe(b.html);
  }, 60000);
});
