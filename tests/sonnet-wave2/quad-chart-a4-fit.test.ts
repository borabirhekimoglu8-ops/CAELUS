// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import {
  A4_LANDSCAPE_H,
  A4_LANDSCAPE_W,
  buildLloydsPitchPdf,
  buildNatoQuadChartPdf,
} from '../../src/ui/exports/NatoQuadChartPdf';
import { nodeFontLoader } from '../../src/exports/pdfFontsNode';
import { buildTestContext, TEST_NOW } from '../helpers/caelusTestContext';

async function extractPdfText(bytes: Uint8Array): Promise<string[]> {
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

describe('NATO DIANA Quad Chart (Tek A4 PDF) ve Lloyd\'s 5-Dk Pitch', () => {
  const ctx = buildTestContext();
  const sampleEv = {
    generatedAtIso: TEST_NOW.toISOString(),
    testFiles: 22,
    testCases: 185,
    lastRun: { passed: 185, failed: 0, total: 185, atIso: TEST_NOW.toISOString() },
    engineFiles: 24,
    sourceLines: 14200,
    componentFiles: 35,
  };

  it('NATO DIANA Quad Chart KESİNLİKLE 1 sayfa A4 yatay, logolu ve 4 kadran tam metinli üretilir', async () => {
    const bytes = await buildNatoQuadChartPdf(ctx, {
      fontLoader: nodeFontLoader,
      trlEvidence: sampleEv,
      now: TEST_NOW,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);

    const page = doc.getPage(0);
    const { width, height } = page.getSize();
    expect(width).toBeCloseTo(A4_LANDSCAPE_W, 1);
    expect(height).toBeCloseTo(A4_LANDSCAPE_H, 1);

    // CAELUS logosu XObject olarak gömülü
    const xobj = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    expect(xobj?.keys().length ?? 0).toBeGreaterThanOrEqual(1);

    const [text] = await extractPdfText(bytes);
    expect(text).toContain('NATO DIANA QUAD CHART');
    expect(text).toContain('TRL 4');
    expect(text).toContain('1. OPERATIONAL PROBLEM');
    expect(text).toContain('2. TECHNICAL SOLUTION');
    expect(text).toContain('3. COMMERCIAL IMPACT');
    expect(text).toContain('4. 12-MONTH ROADMAP');
    expect(text).toContain('Page 1 / 1');
  }, 60000);

  it('Lloyd\'s 5-Dk Pitch tam 5 slayt A4 yatay, her sayfada CAELUS logolu üretilir', async () => {
    const bytes = await buildLloydsPitchPdf(ctx, {
      fontLoader: nodeFontLoader,
      trlEvidence: sampleEv,
      now: TEST_NOW,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(5);

    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      expect(width).toBeCloseTo(A4_LANDSCAPE_W, 1);
      expect(height).toBeCloseTo(A4_LANDSCAPE_H, 1);
      const xobj = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
      expect(xobj?.keys().length ?? 0).toBeGreaterThanOrEqual(1);
    }

    const pages = await extractPdfText(bytes);
    expect(pages.join('\n')).toContain('CAELUS OS');
    expect(pages.join('\n')).toContain('TRL 4');
  }, 60000);
});
