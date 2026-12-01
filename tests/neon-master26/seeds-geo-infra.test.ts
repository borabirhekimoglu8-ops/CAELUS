/**
 * CAELUS OS — Master-26 Doğrulama Testleri (Bölüm 1: Görev 2–15)
 *
 * Küresel referans tohum verileri, GeoJSON boyut ve geometri geçerliliği,
 * marka varlık manifestosu, 4 dil i18n sıfır-eksik-anahtar denetimi,
 * resmi yazışma şablonları, FAL 1–7 formları, köprüüstü/manifesto/BIMCO fixture'ları,
 * Cmd+K komut defteri, PWA + Service Worker, CI yasak bekçisi ve dokümantasyon.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateI18nDictionaries } from '../../src/i18n/check-missing-keys';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';
import {
  CAELUS_COMMAND_REGISTRY,
  getCommandById,
  searchRegisteredCommands,
} from '../../src/automation/commands.registry';
import {
  REQUIRED_BRAND_ASSETS,
  verifyBrandAssets,
} from '../../scripts/build-brand-assets.ts';

const REPO_ROOT = process.cwd();

function readJson<T = Record<string, unknown>>(relPath: string): T {
  const abs = path.join(REPO_ROOT, relPath);
  expect(fs.existsSync(abs), `Dosya bulunamadı: ${relPath}`).toBe(true);
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as T;
}

describe('Görev 2, 6, 11 — Küresel Referans Veri Tohumları (data/seeds/)', () => {
  it('ports_unlocode.json şemasını ve 12.600+ gerçek UN/LOCODE limanını doğrular', () => {
    const data = readJson<{
      schema: string;
      totalCount: number;
      ports: Array<{
        unlocode: string;
        name: string;
        country: string;
        lat: number;
        lon: number;
      }>;
    }>('data/seeds/ports_unlocode.json');

    expect(data.schema).toBe('caelus.seed.ports_unlocode.v1');
    expect(data.ports.length).toBeGreaterThanOrEqual(12000);
    expect(data.totalCount).toBe(data.ports.length);

    // Kritik Ege/Akdeniz ve küresel limanların varlığını doğrula
    const byCode = new Map(data.ports.map((p) => [p.unlocode, p]));
    expect(byCode.has('TRIST')).toBe(true);
    expect(byCode.has('GRPIR')).toBe(true);
    expect(byCode.has('NLRTM')).toBe(true);
    expect(byCode.has('SGSIN')).toBe(true);

    // Örneklem koordinat & kod bütünlüğü
    for (let i = 0; i < data.ports.length; i += 100) {
      const p = data.ports[i];
      expect(p.unlocode).toMatch(/^[A-Z0-9]{5}$/);
      expect(p.lat).toBeGreaterThanOrEqual(-90);
      expect(p.lat).toBeLessThanOrEqual(90);
      expect(p.lon).toBeGreaterThanOrEqual(-180);
      expect(p.lon).toBeLessThanOrEqual(180);
    }
  });

  it('iacs_classes.json 12 tam IACS klas kuruluşunu (TL, DNV, LR, BV, ABS vb.) içerir', () => {
    const data = readJson<{
      schema: string;
      totalCount: number;
      societies: Array<{
        iacsCode: string;
        shortName: string;
        iacsFullMember: boolean;
        specialSurveyCycleYears: number;
      }>;
    }>('data/seeds/iacs_classes.json');

    expect(data.schema).toBe('caelus.seed.iacs_classes.v1');
    expect(data.societies.length).toBe(12);
    expect(data.totalCount).toBe(12);
    const codes = new Set(data.societies.map((s) => s.iacsCode));
    for (const required of ['TL', 'DNV', 'LR', 'BV', 'ABS', 'RINA', 'NK', 'CCS', 'KR', 'IRS', 'PRS', 'CRS']) {
      expect(codes.has(required), `IACS kodu eksik: ${required}`).toBe(true);
    }
    expect(data.societies.every((s) => s.specialSurveyCycleYears === 5)).toBe(true);
  });

  it('flag_states_mou.json 42 Paris/Tokyo MoU bayrak devletini ve Beyaz/Gri/Siyah listelerini içerir', () => {
    const data = readJson<{
      schema: string;
      totalCount: number;
      flagStates: Array<{
        iso2: string;
        parisMouList: 'white' | 'grey' | 'black';
        tokyoMouList: 'white' | 'grey' | 'black';
        mmsiMidPrefixes: number[];
      }>;
    }>('data/seeds/flag_states_mou.json');

    expect(data.schema).toBe('caelus.seed.flag_states_mou.v1');
    expect(data.flagStates.length).toBeGreaterThanOrEqual(40);
    expect(data.totalCount).toBe(data.flagStates.length);
    const lists = new Set(data.flagStates.map((f) => f.parisMouList));
    expect(lists.has('white')).toBe(true);
    expect(lists.has('grey')).toBe(true);
    expect(lists.has('black')).toBe(true);
    expect(data.flagStates.some((f) => f.iso2 === 'TR')).toBe(true);
    expect(data.flagStates.some((f) => f.iso2 === 'GR')).toBe(true);
  });

  it('imo_regulations.json 20 deterministik IMO/AB mevzuat kuralı tanımlar', () => {
    const data = readJson<{
      schema: string;
      totalCount: number;
      regulations: Array<{
        ruleId: string;
        convention: string;
        titleTr: string;
        comparator: string;
        thresholdValue: number;
      }>;
    }>('data/seeds/imo_regulations.json');

    expect(data.schema).toBe('caelus.seed.imo_regulations.v1');
    expect(data.regulations.length).toBe(20);
    expect(data.totalCount).toBe(20);
    for (const r of data.regulations) {
      expect(r.ruleId.length).toBeGreaterThan(3);
      expect(findForbiddenJargon(r.titleTr)).toEqual([]);
    }
  });

  it('fal_forms.json IMO FAL 1–7 formlarını ve 10 ülke ön bildirim kuralını içerir', () => {
    const data = readJson<{
      schema: string;
      forms: Array<{
        formId: string;
        titleTr: string;
        titleEn: string;
        titleEl: string;
        titleFr: string;
        mandatoryFields: Array<{ field: string; type: string; labelTr: string }>;
      }>;
      countryPreArrivalRules: Array<{
        country: string;
        standardNoticeHours: number;
        requiredForms: string[];
      }>;
    }>('data/seeds/fal_forms.json');

    expect(data.schema).toBe('caelus.seed.fal_forms.v1');
    expect(data.forms.map((f) => f.formId)).toEqual([
      'FAL-1',
      'FAL-2',
      'FAL-3',
      'FAL-4',
      'FAL-5',
      'FAL-6',
      'FAL-7',
    ]);
    for (const form of data.forms) {
      expect(form.mandatoryFields.length).toBeGreaterThanOrEqual(4);
      expect(form.titleTr.length).toBeGreaterThan(2);
      expect(form.titleEn.length).toBeGreaterThan(2);
      expect(form.titleEl.length).toBeGreaterThan(2);
      expect(form.titleFr.length).toBeGreaterThan(2);
    }
    expect(data.countryPreArrivalRules.length).toBeGreaterThanOrEqual(10);
    const countries = new Set(data.countryPreArrivalRules.map((c) => c.country));
    expect(countries.has('TR')).toBe(true);
    expect(countries.has('GR')).toBe(true);
    expect(countries.has('US')).toBe(true);
  });

  it('emergency_playbooks.json 5 acil durum oyun kitabını (Çatma, Yangın, SOPEP, Oturma, MEDEVAC) içerir', () => {
    const data = readJson<{
      schema: string;
      playbooks: Array<{
        id: string;
        titleTr: string;
        mrccNotificationDeadlineMinutes: number;
        immediateActionsTr: string[];
        legalPreservationStepsTr: string[];
      }>;
    }>('data/seeds/emergency_playbooks.json');

    expect(data.schema).toBe('caelus.seed.emergency_playbooks.v1');
    expect(data.playbooks.length).toBe(5);
    for (const pb of data.playbooks) {
      expect(pb.mrccNotificationDeadlineMinutes).toBeLessThanOrEqual(15);
      expect(pb.immediateActionsTr.length).toBeGreaterThanOrEqual(4);
      expect(pb.legalPreservationStepsTr.length).toBeGreaterThanOrEqual(3);
      expect(findForbiddenJargon(pb.titleTr)).toEqual([]);
    }
  });
});

describe('Görev 3, 4, 5 — Marka Varlıkları, 4 Dil i18n ve Resmi Yazışma Şablonları', () => {
  it('tüm 18 marka varlığı ve SHA-256 manifestosu eksiksiz mevcuttur', () => {
    const report = verifyBrandAssets(REPO_ROOT);
    expect(report.ok).toBe(true);
    expect(report.missingFiles).toEqual([]);
    expect(report.verifiedCount).toBe(REQUIRED_BRAND_ASSETS.length);
  });

  it('4 dil sözlüğü (TR/EN/EL/FR) %100 anahtar eşitliğine, 0 boş değere ve 0 yasaklı jargona sahiptir', () => {
    const report = validateI18nDictionaries();
    expect(report.ok).toBe(true);
    expect(report.totalKeys).toBeGreaterThanOrEqual(115);
    expect(report.missingKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.extraKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.emptyValuesByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.placeholderMismatches).toEqual([]);
    expect(report.forbiddenJargonHits).toEqual([]);
  });

  it('official_letters.json 6 şablon × 4 dilde tüm zorunlu parametreleri ve 0 yasaklı jargonu sağlar', () => {
    const data = readJson<{
      schema: string;
      supportedLocales: string[];
      templates: Array<{
        id: string;
        categoryTr: string;
        requiredParams: string[];
        locales: Record<'tr' | 'en' | 'el' | 'fr', { subject: string; body: string }>;
      }>;
    }>('data/templates/letters/official_letters.json');

    expect(data.schema).toBe('caelus.templates.official_letters.v1');
    expect(data.supportedLocales).toEqual(['tr', 'en', 'el', 'fr']);
    expect(data.templates.length).toBe(6);

    for (const tpl of data.templates) {
      expect(findForbiddenJargon(tpl.categoryTr)).toEqual([]);
      for (const loc of ['tr', 'en', 'el', 'fr'] as const) {
        const entry = tpl.locales[loc];
        expect(entry.subject.trim().length).toBeGreaterThan(5);
        expect(entry.body.trim().length).toBeGreaterThan(30);
        const combined = `${entry.subject}\n${entry.body}`;
        expect(findForbiddenJargon(combined)).toEqual([]);
        for (const param of tpl.requiredParams) {
          expect(
            combined.includes(`{{${param}}}`),
            `${tpl.id} [${loc}] eksik parametre: {{${param}}}`
          ).toBe(true);
        }
      }
    }
  });
});

describe('Görev 7, 8, 9, 10, 12, 13, 14, 15 — GeoJSON, Fixture, Komut Defteri, PWA, CI & Dokümanlar', () => {
  it('data/geo/ GeoJSON dosyaları geçerli geometrilere sahiptir ve toplam boyut < 2 MB', () => {
    const geoFiles = [
      'data/geo/eca_seca_zones.geojson',
      'data/geo/chokepoints_straits.geojson',
      'data/geo/subsea_cables_pipelines.geojson',
    ];
    let totalBytes = 0;

    for (const rel of geoFiles) {
      const abs = path.join(REPO_ROOT, rel);
      expect(fs.existsSync(abs), `GeoJSON eksik: ${rel}`).toBe(true);
      totalBytes += fs.statSync(abs).size;

      const fc = JSON.parse(fs.readFileSync(abs, 'utf8')) as {
        type: string;
        features: Array<{
          type: string;
          properties: Record<string, unknown>;
          geometry: { type: string; coordinates: unknown };
        }>;
      };
      expect(fc.type).toBe('FeatureCollection');
      expect(fc.features.length).toBeGreaterThanOrEqual(6);

      for (const f of fc.features) {
        expect(f.type).toBe('Feature');
        expect(f.geometry).toBeTruthy();
        if (f.geometry.type === 'Polygon') {
          const rings = f.geometry.coordinates as number[][][];
          expect(rings[0].length).toBeGreaterThanOrEqual(4);
          expect(rings[0][0]).toEqual(rings[0][rings[0].length - 1]);
        } else if (f.geometry.type === 'LineString') {
          const pts = f.geometry.coordinates as number[][];
          expect(pts.length).toBeGreaterThanOrEqual(2);
        }
      }
    }

    expect(totalBytes).toBeLessThan(2 * 1024 * 1024);
  });

  it('tests/fixtures/ köprüüstü NMEA, sezonluk yolcu CSV ve BIMCO sözleşme dosyaları geçerlidir', () => {
    const nmea = fs.readFileSync(
      path.join(REPO_ROOT, 'tests/fixtures/bridge_passage_and_spoofing.nmea'),
      'utf8'
    );
    expect(nmea).toContain('$GPGGA');
    expect(nmea).toContain('$GPRMC');
    expect(nmea).toContain('!AIVDM');
    expect(nmea.toUpperCase()).toContain('SPOOF');

    const csv = fs
      .readFileSync(path.join(REPO_ROOT, 'tests/fixtures/seasonal_pax_vehicle_manifest.csv'), 'utf8')
      .trim()
      .split(/\r?\n/);
    expect(csv.length).toBeGreaterThanOrEqual(11); // başlık + 10+ satır
    expect(csv[0]).toContain('booking_ref');
    expect(csv[0]).toContain('voyage_date');
    expect(csv[0]).toContain('corridor');
    expect(csv[0]).toContain('ticket_eur');

    const bimco = fs.readFileSync(
      path.join(REPO_ROOT, 'tests/fixtures/bimco_agency_charter_sample.txt'),
      'utf8'
    );
    expect(bimco).toContain('BARECON 2017');
    expect(bimco).toContain('FORCE MAJEURE');
  });

  it('commands.registry.ts Zen Modu (Space), ECDIS Gece, Uçak Modu ve Cmd+K komutlarını sıfır tekrarla barındırır', () => {
    expect(CAELUS_COMMAND_REGISTRY.length).toBeGreaterThanOrEqual(20);
    const ids = CAELUS_COMMAND_REGISTRY.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);

    expect(getCommandById('sys-zen-mode')?.shortcut).toBe('Space');
    expect(getCommandById('sys-ecdis-night')?.shortcut).toBe('Alt+L');
    expect(getCommandById('sys-airplane-mode')?.shortcut).toBe('Alt+O');
    expect(searchRegisteredCommands('zen').length).toBeGreaterThanOrEqual(1);
    expect(searchRegisteredCommands('afis').length).toBeGreaterThanOrEqual(1);

    for (const cmd of CAELUS_COMMAND_REGISTRY) {
      expect(findForbiddenJargon(cmd.titleTr)).toEqual([]);
      expect(findForbiddenJargon(cmd.descriptionTr)).toEqual([]);
    }
  });

  it('PWA manifest, Service Worker, ThinkPad başlatıcıları, CI workflow ve jüri şablonları mevcuttur', () => {
    const manifest = readJson<{
      name: string;
      display: string;
      icons: Array<{ sizes: string }>;
    }>('public/manifest.webmanifest');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);

    const requiredFiles = [
      'src/sw.ts',
      'scripts/dev-bootstrap.ps1',
      'scripts/dev-bootstrap.sh',
      '.github/workflows/caelus-ci.yml',
      'docs/templates/nato-diana-quad-chart.html',
      'docs/templates/lloyds-lab-pitch-5min.md',
      'docs/DATA_CONTRACTS.md',
      'README.md',
    ];
    for (const rel of requiredFiles) {
      const abs = path.join(REPO_ROOT, rel);
      expect(fs.existsSync(abs), `Gerekli altyapı dosyası eksik: ${rel}`).toBe(true);
      expect(fs.statSync(abs).size).toBeGreaterThan(200);
    }

    const quadHtml = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/templates/nato-diana-quad-chart.html'),
      'utf8'
    );
    expect(quadHtml).toContain('tabular-nums');
    expect(quadHtml).toContain('NATO DIANA');
  });

  it('Statik CI Yasak Bekçisi: src/ altında sıfır BoxGeometry/CylinderGeometry ve sıfır bulut yapay zekâ çağrısı', () => {
    const srcRoot = path.join(REPO_ROOT, 'src');
    const hits: string[] = [];

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'new BoxGeometry', regex: /\bnew\s+(?:THREE\.)?BoxGeometry\b/ },
      { name: 'new CylinderGeometry', regex: /\bnew\s+(?:THREE\.)?CylinderGeometry\b/ },
      { name: 'api.openai.com', regex: /api\.openai\.com/i },
      { name: 'api.anthropic.com', regex: /api\.anthropic\.com/i },
      { name: 'generativelanguage.googleapis.com', regex: /generativelanguage\.googleapis\.com/i },
    ];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
          for (const pat of forbiddenPatterns) {
            if (pat.regex.test(content)) {
              hits.push(`${rel} -> ${pat.name}`);
            }
          }
        }
      }
    }

    walk(srcRoot);
    expect(hits).toEqual([]);
  });
});
