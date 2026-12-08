import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateImoRuleCheck,
  FLAG_STATES_MOU_SEED,
  getFlagStateByIsoOrMmsi,
  getIacsSocietyByCode,
  IACS_SOCIETIES_SEED,
  IMO_REGULATIONS_SCHEMA_SEED,
  REFERENCE_SEED_MANIFEST,
} from '../src/data/referenceSeeds';
import {
  CAELUS_ECDIS_LOGO_PATHS,
  CAELUS_LETTERHEAD_SVG,
} from '../src/brand/caelusLogo';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG imzası (8 bayt) + IHDR uzunluk/tür (8 bayt) -> ofset 16: genişlik (UInt32BE), 20: yükseklik (UInt32BE)
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('KÜRESEL REFERANS VERİ PAKETLERİ (data/seeds/) & CAELUS MARKA OTOMASYONU (public/brand/)', () => {
  const root = process.cwd();
  const seedsDir = path.join(root, 'data', 'seeds');
  const brandDir = path.join(root, 'public', 'brand');

  it('1. Küresel UN/LOCODE liman paketi (>12.000 liman) JSON ve geçerli Apache Parquet (PAR1) olarak derlenmiştir', () => {
    const jsonPath = path.join(seedsDir, 'unlocode_ports_global.json');
    const parquetPath = path.join(seedsDir, 'unlocode_ports_global.parquet');
    expect(fs.existsSync(jsonPath)).toBe(true);
    expect(fs.existsSync(parquetPath)).toBe(true);

    // Git 5 MB kuralı altında kaldığını doğrula
    expect(fs.statSync(jsonPath).size).toBeLessThan(5 * 1024 * 1024);
    expect(fs.statSync(parquetPath).size).toBeLessThan(5 * 1024 * 1024);

    // Parquet ikili sihirli baytlarını (PAR1 başlangıç ve PAR1 bitiş) doğrula
    const pqBuf = fs.readFileSync(parquetPath);
    expect(pqBuf.subarray(0, 4).toString('ascii')).toBe('PAR1');
    expect(pqBuf.subarray(pqBuf.length - 4).toString('ascii')).toBe('PAR1');

    const ports = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(ports.length).toBeGreaterThan(12000);

    const rotterdam = ports.find((p: any) => p.unlocode === 'NLRTM');
    const singapore = ports.find((p: any) => p.unlocode === 'SGSIN');
    const istanbul = ports.find((p: any) => p.unlocode === 'TRIST');
    expect(rotterdam).toBeDefined();
    expect(singapore).toBeDefined();
    expect(istanbul).toBeDefined();
    expect(rotterdam.ecaZone).toBe(true);
    expect(rotterdam.schengenGate).toBe(true);
    expect(istanbul.ecaZone).toBe(true); // Akdeniz / Marmara SECA
  });

  it('2. 12 IACS Klas Kuruluşu, 42 Bayrak Devleti (Paris/Tokyo MoU) ve 20 IMO Mevzuat Şeması JSON + Parquet doğrulamalıdır', () => {
    for (const key of [
      'iacs_classification_societies',
      'flag_states_paris_tokyo_mou',
      'imo_regulations_schema',
    ]) {
      const pq = fs.readFileSync(path.join(seedsDir, `${key}.parquet`));
      expect(pq.subarray(0, 4).toString('ascii')).toBe('PAR1');
      expect(pq.subarray(pq.length - 4).toString('ascii')).toBe('PAR1');
    }

    expect(IACS_SOCIETIES_SEED).toHaveLength(12);
    expect(getIacsSocietyByCode('TL')?.shortName).toBe('Türk Loydu');
    expect(getIacsSocietyByCode('DNV')?.euRoRecognized).toBe(true);

    expect(FLAG_STATES_MOU_SEED.length).toBeGreaterThanOrEqual(40);
    expect(getFlagStateByIsoOrMmsi('TR')?.parisMouList).toBe('white');
    expect(getFlagStateByIsoOrMmsi(271044210)?.iso2).toBe('TR');
    expect(getFlagStateByIsoOrMmsi('SG')?.tokyoMouList).toBe('white');
    expect(getFlagStateByIsoOrMmsi('CM')?.parisMouList).toBe('black');

    expect(IMO_REGULATIONS_SCHEMA_SEED.length).toBeGreaterThanOrEqual(20);
    expect(evaluateImoRuleCheck('SOLAS-II-1-IS2008', 0.42).passed).toBe(true);
    expect(evaluateImoRuleCheck('SOLAS-II-1-IS2008', 0.08).passed).toBe(false);
    expect(evaluateImoRuleCheck('MARPOL-VI-MED-SECA', 0.1).passed).toBe(true);
    expect(evaluateImoRuleCheck('MARPOL-VI-MED-SECA', 0.45).passed).toBe(false);
    expect(REFERENCE_SEED_MANIFEST.datasets).toHaveLength(4);
  });

  it('3. CAELUS marka otomasyonu favicon.ico, 192/512px PWA ikonları, ECDIS gündüz/gece varyantları ve rapor anteti üretir', () => {
    // Çok-çözünürlüklü ICO başlığı: 00 00 (reserved), 01 00 (type=ICO), 03 00 (3 boyut: 16, 32, 48)
    const icoBuf = fs.readFileSync(path.join(brandDir, 'favicon.ico'));
    expect(icoBuf.readUInt16LE(0)).toBe(0);
    expect(icoBuf.readUInt16LE(2)).toBe(1);
    expect(icoBuf.readUInt16LE(4)).toBe(3);

    // PNG çözünürlük doğrulamaları
    expect(readPngDimensions(path.join(brandDir, 'favicon-16x16.png'))).toEqual({ width: 16, height: 16 });
    expect(readPngDimensions(path.join(brandDir, 'favicon-32x32.png'))).toEqual({ width: 32, height: 32 });
    expect(readPngDimensions(path.join(brandDir, 'apple-touch-icon.png'))).toEqual({ width: 180, height: 180 });
    expect(readPngDimensions(path.join(brandDir, 'caelus-pwa-192.png'))).toEqual({ width: 192, height: 192 });
    expect(readPngDimensions(path.join(brandDir, 'caelus-pwa-512.png'))).toEqual({ width: 512, height: 512 });
    expect(readPngDimensions(path.join(brandDir, 'caelus-pwa-maskable-512.png'))).toEqual({ width: 512, height: 512 });

    // ECDIS Gündüz / Alacakaranlık / Kırmızı-Amber Köprüüstü Gece Görüşü SVG varyantları
    const nightSvg = fs.readFileSync(path.join(brandDir, 'caelus-logo-night.svg'), 'utf8');
    expect(nightSvg).toContain('#050202');
    expect(nightSvg).toContain('#8F2916');
    expect(nightSvg).not.toContain('#0C539B'); // Gece görüşünde mavi ışık sıfır!
    expect(CAELUS_ECDIS_LOGO_PATHS.night).toBe('/brand/caelus-logo-night.svg');

    // PDF / HTML Rapor Anteti SVG ve PNG
    const letterheadSvg = fs.readFileSync(path.join(brandDir, 'caelus-report-letterhead.svg'), 'utf8');
    expect(letterheadSvg).toContain('CAELUS');
    expect(CAELUS_LETTERHEAD_SVG).toContain('CORPORATE MARITIME LETTERHEAD');
    expect(readPngDimensions(path.join(brandDir, 'caelus-report-letterhead.png'))).toEqual({
      width: 1680,
      height: 232,
    });

    // PWA Webmanifest doğrulaması
    const webmanifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public', 'manifest.webmanifest'), 'utf8')
    );
    expect(webmanifest.short_name).toBe('CAELUS');
    expect(webmanifest.lang).toBe('en');
    expect(webmanifest.icons.some((i: any) => i.sizes === '192x192')).toBe(true);
    expect(webmanifest.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
  });
});
