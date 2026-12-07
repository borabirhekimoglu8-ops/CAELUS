// @vitest-environment node
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import {
  buildPortCallDossier,
  COMBINED_FILE_NAME,
  MANIFEST_FILE_NAME,
} from '../src/ui/exports/PortCallDossierBuilder';
import { nodeFontLoader } from '../src/exports/pdfFontsNode';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';
import { defaultPdaParams, runPda } from '../src/screens/operations/scenarios';
import { REFERENCE_TARIFF_LABEL_TR } from '../src/engines/operations/portCharges';

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    parts.push(tc.items.map((item: any) => item.str).join(' '));
  }
  await doc.destroy?.();
  return parts.join('\n');
}

describe('Liman Ziyareti Dosyası (Port Call Dossier)', () => {
  it('FAL 1–7, logo her sayfada, Türkçe karakterler ve ZIP dosya paketi tam üretilir', async () => {
    const ctx = buildTestContext();
    const pda = runPda(ctx, defaultPdaParams(ctx));
    const res = await buildPortCallDossier(
      {
        now: TEST_NOW,
        vessel: ctx.vessel!,
        direction: 'arrival',
        departurePort: {
          name: ctx.route.origin.name,
          unlocode: ctx.route.origin.unlocode,
          country: ctx.route.origin.country,
        },
        arrivalPort: {
          name: ctx.route.destination.name,
          unlocode: ctx.route.destination.unlocode,
          country: ctx.route.destination.country,
        },
        etaLocal: '2026-12-01T10:30',
        voyageNo: 'TR-GR-2026-101',
        passengerCount: '280',
        crewCount: '14',
        agent: { name: 'Örnek Liman Acentesi' },
        expectedLoadFactorPct: ctx.params.expectedLoadFactorPct,
        pda: {
          lines: pda.proforma.lines.map((l) => ({
            labelTr: l.labelTr,
            amountEur: l.amountEur,
            formulaTr: l.formulaTr,
          })),
          totalEur: pda.proforma.totalEur,
        },
        pdaTariffLabelTr: REFERENCE_TARIFF_LABEL_TR,
      },
      { fontLoader: nodeFontLoader }
    );

    // 1) Birleşik PDF: her sayfada logo XObject
    const pdfDoc = await PDFDocument.load(res.combinedPdf);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(5);
    for (const page of pdfDoc.getPages()) {
      const xobj = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
      expect(xobj?.keys().length ?? 0).toBeGreaterThanOrEqual(1);
    }

    // 2) Metin içeriği: FAL 1..FAL 7 ve Türkçe karakterler
    const text = await extractPdfText(res.combinedPdf);
    for (let n = 1; n <= 7; n++) {
      expect(text).toContain(`FAL ${n}`);
    }
    expect(text).toContain('İDO EGE');
    expect(text).toContain('Acente');

    // 3) ZIP paketi: beklenen tüm dosyalar
    const zip = await JSZip.loadAsync(res.zip);
    const names = Object.keys(zip.files);
    expect(names.some((n) => n.endsWith(COMBINED_FILE_NAME))).toBe(true);
    expect(names.some((n) => n.endsWith(MANIFEST_FILE_NAME))).toBe(true);
    for (let n = 1; n <= 7; n++) {
      expect(names.some((nm) => nm.includes(`FAL${n}`))).toBe(true);
    }
    expect(names.length).toBeGreaterThanOrEqual(10);
  }, 60000);
});
