// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { buildMaDataRoomZip } from '../../src/ui/exports/MaDataRoomPackager';
import { buildCycloneDx } from '../../src/exports/sbom';
import { sha256Hex } from '../../src/exports/sha256';
import { nodeFontLoader } from '../../src/exports/pdfFontsNode';
import { buildTestContext, TEST_NOW } from '../helpers/caelusTestContext';

describe('Tek Tıkla M&A / Yatırımcı / Hibe Veri Odası (ZIP + SHA-256 + SBOM + Formüllü .xlsx)', () => {
  it('tüm dosyaları, canlı Excel formüllerini, CycloneDX SBOM ve doğru SHA-256 özetlerini paketler', async () => {
    const ctx = buildTestContext();
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package-lock.json'), 'utf8'));
    const cargoPath = path.resolve(process.cwd(), 'Cargo.lock');
    const sbom = buildCycloneDx({
      packageName: pkg.name,
      packageVersion: pkg.version,
      packageLock: lock,
      cargoLockText: fs.existsSync(cargoPath) ? fs.readFileSync(cargoPath, 'utf8') : null,
      now: TEST_NOW,
    });
    const trlEvidence = {
      generatedAtIso: TEST_NOW.toISOString(),
      testFiles: 22,
      testCases: 190,
      lastRun: { passed: 190, failed: 0, total: 190, atIso: TEST_NOW.toISOString() },
      engineFiles: 25,
      sourceLines: 15000,
      componentFiles: 36,
    };

    const built = await buildMaDataRoomZip(ctx, {
      fontLoader: nodeFontLoader,
      sbom,
      trlEvidence,
      now: TEST_NOW,
    });

    const zip = await JSZip.loadAsync(built.zip);
    const manifestEntry = zip.file('00_INDEX_MANIFEST.json');
    expect(manifestEntry).not.toBeNull();
    const manifest = JSON.parse(await manifestEntry!.async('string'));

    expect(manifest.trlClaimed).toBe(4);
    expect(manifest.sbomComponentCount).toBeGreaterThan(50);
    expect(manifest.files.length).toBe(8);

    // Her dosyanın ZIP içi baytlarının SHA-256 özeti manifest ile birebir eşleşir
    for (const f of manifest.files) {
      const entry = zip.file(f.path);
      expect(entry, `ZIP'te eksik dosya: ${f.path}`).not.toBeNull();
      const data = await entry!.async('uint8array');
      expect(data.byteLength).toBe(f.bytes);
      expect(sha256Hex(data)).toBe(f.sha256);
    }

    // Quad Chart PDF = kesinlikle 1 sayfa
    const quadBytes = await zip.file('03_Defence_Grant/CAELUS_NATO_DIANA_Quad_Chart_A4.pdf')!.async('uint8array');
    const quadDoc = await PDFDocument.load(quadBytes);
    expect(quadDoc.getPageCount()).toBe(1);

    // Excel dosyası canlı formüllere ve logoya sahip
    const xlsxBytes = await zip.file('02_Financial_Model/CAELUS_Finans_Modeli.xlsx')!.async('uint8array');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes as any);
    let formulaCount = 0;
    wb.eachSheet((ws) => {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          const v = cell.value as any;
          if (v && typeof v === 'object' && 'formula' in v) formulaCount++;
        });
      });
    });
    expect(formulaCount).toBeGreaterThanOrEqual(20);
    expect(wb.model.media?.length ?? 0).toBeGreaterThanOrEqual(1);

    // SBOM CycloneDX 1.5 geçerli
    const sbomJson = JSON.parse(await zip.file('04_Compliance_Tech/sbom.cdx.json')!.async('string'));
    expect(sbomJson.bomFormat).toBe('CycloneDX');
    expect(sbomJson.specVersion).toBe('1.5');
    expect(sbomJson.components.length).toBeGreaterThan(50);
  }, 60000);
});
