import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  indexWpiFeaturesByCountry,
  isPlausibleForCountry,
  matchWpiFeature,
  mergeUnlocodePorts,
  parseUnlocodeCoords,
  parseUnlocodeCsv,
} from '../../scripts/update-ports-unlocode.mjs';
import { parsePorts, searchPorts } from '../../src/world/data/ports';

describe('UNECE UN/LOCODE deterministic port importer', () => {
  it('parses official UNECE Rec 16 coordinates and rejects invalid or null-island values', () => {
    expect(parseUnlocodeCoords('2529N 05308E')).toEqual({ lat: 25.4833, lon: 53.1333 });
    expect(parseUnlocodeCoords('0404S 03940E')).toEqual({ lat: -4.0667, lon: 39.6667 });
    expect(parseUnlocodeCoords('3608N 00526W')).toEqual({ lat: 36.1333, lon: -5.4333 });
    expect(parseUnlocodeCoords('0000N 00000E')).toBeNull();
    expect(parseUnlocodeCoords('9500N 01000E')).toBeNull();
    expect(parseUnlocodeCoords('1265N 01000E')).toBeNull();
    expect(parseUnlocodeCoords('')).toBeNull();
  });

  it('parses official UNECE CSV (col[6]=Function, col[7]=Status), filters to seaports, skips deletions/aliases, and prefers canonical rows', () => {
    const csv = [
      ',IN,,.INDIA,,,,,,,,',
      ',KE,MBA,Mombasa,Mombasa,,1--45---,AI,9601,,,',
      ',CN,SHA,Shanghai Hongqiao International Apt,Shanghai Hongqiao International Apt,SH,---4----,AS,1601,,,',
      '#,IN,NSA,Jawaharlal Nehru (Nhava Sheva),Jawaharlal Nehru (Nhava Sheva),MH,1-------,AA,0002,,,',
      ',IN,NSA,Nhava Sheva (Jawaharlal Nehru),Nhava Sheva (Jawaharlal Nehru),MH,1-------,AA,0002,,,',
      '=,AE,DXB,Dubai = Dubayy,Dubai = Dubayy,,1-------,AI,9601,,,',
      'X,XX,DEL,Deleted Port,Deleted Port,,1-------,XX,9601,,,',
      '¦,AE,AMF,Musaffah,Musaffah,AZ,1-3-----,RL,2301,,2423N 05429E,Updated',
    ].join('\n');

    const rows = parseUnlocodeCsv(csv);
    expect(rows.map((r) => r.unlocode)).toEqual(['AEAMF', 'INNSA', 'KEMBA']);
    expect(rows.find((r) => r.unlocode === 'INNSA')?.name).toBe('Nhava Sheva (Jawaharlal Nehru)');
    expect(rows.find((r) => r.unlocode === 'AEAMF')?.coords).toEqual({ lat: 24.3833, lon: 54.4833 });
    expect(rows.find((r) => r.unlocode === 'KEMBA')?.coords).toBeNull();
  });

  it('matches NGA WPI Pub 150 strictly within the same ISO-2 country and rejects ambiguous matches', () => {
    const wpi = indexWpiFeaturesByCountry([
      { INDEX_NO: 47100, PORT_NAME: 'MOMBASA', COUNTRY: 'KE', LATITUDE: -4.066667, LONGITUDE: 39.666667 },
      { INDEX_NO: 48276, PORT_NAME: 'MINA JABAL ALI', COUNTRY: 'AE', LATITUDE: 25.016667, LONGITUDE: 55.05 },
      { INDEX_NO: 48845, PORT_NAME: 'JAWAHARLAL NEHRU PORT (NHAVA SHIVA)', COUNTRY: 'IN', LATITUDE: 18.95, LONGITUDE: 72.95 },
      { INDEX_NO: 45140, PORT_NAME: 'BUR SAID (PORT SAID)', COUNTRY: 'EG', LATITUDE: 31.266667, LONGITUDE: 32.3 },
      { INDEX_NO: 38010, PORT_NAME: 'LAGOS', COUNTRY: 'PT', LATITUDE: 37.1, LONGITUDE: -8.616667 },
      { INDEX_NO: 46130, PORT_NAME: 'LAGOS', COUNTRY: 'NG', LATITUDE: 6.4, LONGITUDE: 3.4 },
      { INDEX_NO: 99901, PORT_NAME: 'ALPHA', COUNTRY: 'ZZ', LATITUDE: 10, LONGITUDE: 10 },
      { INDEX_NO: 99902, PORT_NAME: 'ALPHA', COUNTRY: 'ZZ', LATITUDE: 15, LONGITUDE: 15 },
    ]);

    expect(matchWpiFeature({ country: 'KE', name: 'Mombasa', nameWoDiacritics: 'Mombasa' }, wpi)).toEqual({
      lat: -4.0667,
      lon: 39.6667,
      indexNo: 47100,
    });
    expect(matchWpiFeature({ country: 'AE', name: 'Jebel Ali', nameWoDiacritics: 'Jebel Ali' }, wpi)).toEqual({
      lat: 25.0167,
      lon: 55.05,
      indexNo: 48276,
    });
    expect(
      matchWpiFeature(
        { country: 'IN', name: 'Nhava Sheva (Jawaharlal Nehru)', nameWoDiacritics: 'Nhava Sheva (Jawaharlal Nehru)' },
        wpi
      )
    ).toEqual({ lat: 18.95, lon: 72.95, indexNo: 48845 });
    expect(matchWpiFeature({ country: 'EG', name: 'Port Said', nameWoDiacritics: 'Port Said' }, wpi)).toEqual({
      lat: 31.2667,
      lon: 32.3,
      indexNo: 45140,
    });
    // Same name in NG vs PT resolves strictly by ISO-2 country.
    expect(matchWpiFeature({ country: 'NG', name: 'Lagos', nameWoDiacritics: 'Lagos' }, wpi)?.indexNo).toBe(46130);
    // Ambiguous same-country features > 5 NM apart are refused.
    expect(matchWpiFeature({ country: 'ZZ', name: 'Alpha', nameWoDiacritics: 'Alpha' }, wpi)).toBeNull();
  });

  it('rejects swapped lat/lon and extreme typo coordinates while accepting valid remote islands', () => {
    const peers = new Map([
      ['CL', [{ lat: -27.06, lon: -70.82 }, { lat: -33.04, lon: -71.62 }]],
      ['JP', [{ lat: 35.65, lon: 139.77 }, { lat: 34.65, lon: 135.43 }]],
      ['IN', [{ lat: 13.08, lon: 80.28 }, { lat: 18.95, lon: 72.95 }]],
    ]);
    // Swapped lat/lon (Punta Padrones, CL).
    expect(isPlausibleForCountry('CL', -70.8419, -27.0523, peers)).toBe(false);
    // Extreme longitude typo (Ryuo, JP placed in Italy).
    expect(isPlausibleForCountry('JP', 35.6667, 16.6167, peers)).toBe(false);
    // Valid Andaman island port (Port Blair, IN).
    expect(isPlausibleForCountry('IN', 11.6833, 92.75, peers)).toBe(true);
  });

  it('preserves 100% of existing entries unchanged, adds missing ports deterministically, and skips ports with no verified coordinates', () => {
    const existingIndex = {
      ports: [
        { unlocode: 'AEQWE', name: 'Jebel Ali Free Zone', country: 'AE', lat: 25, lon: 55.05, functionCode: '1-3-----' },
        { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.9167, lon: 4.4833, functionCode: '12345---' },
      ],
    };
    const csv = [
      ',AE,QWE,Modified Name Should Be Ignored,Modified,,1-------,RL,2501,,2505N 05505E,',
      ',AE,JEA,Jebel Ali,Jebel Ali,,1-------,QQ,8103,,,',
      ',KE,MBA,Mombasa,Mombasa,,1--45---,AI,9601,,,',
      ',ZZ,UNK,Unknown Coords Port,Unknown Coords Port,,1-------,AI,9601,,,',
    ].join('\n');

    const unlocodeRows = parseUnlocodeCsv(csv);
    const wpiFeatures = [
      { INDEX_NO: 48276, PORT_NAME: 'MINA JABAL ALI', COUNTRY: 'AE', LATITUDE: 25.016667, LONGITUDE: 55.05 },
    ];
    const searoutePorts = {
      KEMBA: { name: 'Mombasa', country: 'Kenya', coordinates: [39.668207, -4.043477] },
    };

    const run1 = mergeUnlocodePorts({ existingIndex, unlocodeRows, wpiFeatures, searoutePorts });
    const run2 = mergeUnlocodePorts({ existingIndex, unlocodeRows, wpiFeatures, searoutePorts });

    // Deterministic output across repeated runs.
    expect(run1).toEqual(run2);
    // Existing entries preserved untouched (AEQWE was NOT altered by the UNECE row).
    expect(run1.meta.existingPreserved).toBe(2);
    expect(run1.ports.find((p) => p.unlocode === 'AEQWE')).toEqual(existingIndex.ports[0]);
    expect(run1.ports.find((p) => p.unlocode === 'NLRTM')).toEqual(existingIndex.ports[1]);
    // Missing ports added from WPI (AEJEA) and searoute-ts fallback (KEMBA); ZZUNK skipped.
    expect(run1.meta.addedCount).toBe(2);
    expect(run1.meta.addedByCoordSource).toEqual({ unece: 0, nga_wpi_pub150: 1, searoute_ts: 1 });
    expect(run1.meta.skippedNoCoords).toBe(1);
    expect(run1.ports.find((p) => p.unlocode === 'AEJEA')).toMatchObject({ name: 'Jebel Ali', lat: 25.0167, lon: 55.05 });
    expect(run1.ports.find((p) => p.unlocode === 'KEMBA')).toMatchObject({ name: 'Mombasa', lat: -4.0435, lon: 39.6682 });
    expect(run1.ports.find((p) => p.unlocode === 'ZZUNK')).toBeUndefined();
  });

  it('shipped public/data/ports_index.json records UNECE 2025-1 metadata, preserves all 11,938 original entries, and includes all 7 missing major ports', () => {
    const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/data/ports_index.json'), 'utf8')) as {
      meta: {
        source: string;
        release: string;
        releaseDate: string;
        existingPreserved: number;
        addedCount: number;
      };
      ports: Array<{ unlocode: string; name: string; country: string; lat: number; lon: number; functionCode: string }>;
    };

    expect(raw.meta.source).toBe('UNECE UN/LOCODE');
    expect(raw.meta.release).toBe('2025-1');
    expect(raw.meta.releaseDate).toBe('2026-03-22');
    expect(raw.meta.existingPreserved).toBe(11938);
    expect(raw.ports.length).toBe(11938 + raw.meta.addedCount);
    expect(raw.meta.addedCount).toBeGreaterThanOrEqual(7);

    // Every port passes the app's runtime parser.
    const parsed = parsePorts(raw);
    expect(parsed.length).toBe(raw.ports.length);

    // All 7 explicitly requested major ports are present with valid coordinates and seaport function code.
    const required = [
      ['KEMBA', 'KE'],
      ['AEJEA', 'AE'],
      ['NGLOS', 'NG'],
      ['PHMNL', 'PH'],
      ['INMUN', 'IN'],
      ['INNSA', 'IN'],
      ['EGPSD', 'EG'],
    ] as const;

    const byCode = new Map(raw.ports.map((p) => [p.unlocode, p]));
    for (const [code, country] of required) {
      const hit = byCode.get(code);
      expect(hit, code).toBeDefined();
      expect(hit!.country, code).toBe(country);
      expect(hit!.functionCode, code).toContain('1');
      expect(Number.isFinite(hit!.lat) && hit!.lat !== 0, `${code} lat`).toBe(true);
      expect(Number.isFinite(hit!.lon) && hit!.lon !== 0, `${code} lon`).toBe(true);
      expect(searchPorts(parsed, code)[0]?.unlocode, `search ${code}`).toBe(code);
    }

    // Corrupted swapped/typo coordinates were rejected.
    for (const bad of ['CLPPD', 'ISESK', 'VEGUB', 'JPRYA']) {
      expect(byCode.has(bad), `${bad} should be rejected`).toBe(false);
    }
  });
});
