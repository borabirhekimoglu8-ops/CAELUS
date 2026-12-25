import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  indexWpiFeaturesByCountry,
  isPlausibleForCountry,
  fitsGazetteer,
  matchWpiFeature,
  mergeUnlocodePorts,
  parseUnlocodeCoords,
  parseUnlocodeCsv,
  readGazetteer,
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

  it('places a port only by its own name, in its own subdivision', () => {
    const csv = [
      ',US,CHS,Charleston,Charleston,SC,1--45---,AI,9601,,3247N 07955W,',
      ',US,CRW,Charleston,Charleston,WV,1-34----,AI,9601,,,',
      ',US,HTS,Huntington,Huntington,WV,1-34----,AI,9601,,3825N 08226W,',
      ',PH,PPS,Puerto Princesa,Puerto Princesa,PLW,1--4----,AI,9601,,0944N 11844E,',
      ',PH,TAY,Taytay/Puerto Princesa,Taytay/Puerto Princesa,PLW,1-------,RL,0207,,,',
      ',PH,NAS,Nasipit/Masao,Nasipit/Masao,,1-------,RL,0207,,,',
      ',IN,PNY,Pondicherry,Pondicherry,PY,1-------,AI,9601,,1156N 07950E,',
      ',IN,NPT,Nagappattinam,Nagappattinam,TN,1-------,AI,9601,,1046N 07951E,',
      ',IN,KRK,Karaikal,Karaikal,PY,1-------,AI,9601,,,',
    ].join('\n');
    const wpiFeatures = [
      { INDEX_NO: 1, PORT_NAME: 'CHARLESTON', COUNTRY: 'US', LATITUDE: 32.7833, LONGITUDE: -79.9167 },
      { INDEX_NO: 2, PORT_NAME: 'PUERTO PRINCESA', COUNTRY: 'PH', LATITUDE: 9.7333, LONGITUDE: 118.7333 },
      { INDEX_NO: 3, PORT_NAME: 'NASIPIT', COUNTRY: 'PH', LATITUDE: 8.9833, LONGITUDE: 125.3333 },
      { INDEX_NO: 4, PORT_NAME: 'KARAIKAL', COUNTRY: 'IN', LATITUDE: 10.8333, LONGITUDE: 79.8667 },
    ];
    const gazetteer = readGazetteer(csv);
    const { ports, added } = mergeUnlocodePorts({ existingIndex: { ports: [] }, unlocodeRows: parseUnlocodeCsv(csv), wpiFeatures, gazetteer });
    const at = (code: string) => ports.find((p) => p.unlocode === code);

    expect(at('USCHS')).toMatchObject({ lat: 32.7833, coordSource: 'unece' });
    expect(at('USCRW')).toBeUndefined(); // West Virginia, not the harbour in South Carolina
    expect(at('PHTAY')).toBeUndefined(); // Taytay, not Puerto Princesa
    expect(at('PHNAS')).toMatchObject({ lat: 8.9833, lon: 125.3333, coordSource: 'nga_wpi_pub150' }); // by its own name
    expect(at('INKRK')).toMatchObject({ lat: 10.8333 }); // 120 km from the rest of its territory, but the only Karaikal
    expect(added.every((p) => p.coordSource)).toBe(true);

    const row = { country: 'US', subdivision: 'WV', name: 'Charleston', nameWoDiacritics: 'Charleston' };
    expect(fitsGazetteer(row, 32.7833, -79.9167, gazetteer)).toBe(false);
    expect(fitsGazetteer(row, 38.35, -81.63, gazetteer)).toBe(true); // the real one: West Virginia is the nearest known
    expect(fitsGazetteer({ ...row, subdivision: 'SC' }, 32.8, -79.9, gazetteer)).toBe(true);
    expect(fitsGazetteer({ ...row, subdivision: '' }, 32.8, -79.9, gazetteer)).toBe(true);
  });

  it('gives one index port to the rows whose name it bears, and shared geocoder positions to none', () => {
    const csv = [
      ',VE,CUM,Cumana,Cumana,,1-------,AI,9601,,,',
      ',VE,PSU,Puerto Sucre,Puerto Sucre,,1-------,AI,9601,,,',
      ',AU,STA,Stanley,Stanley,,1-------,AI,9601,,,',
      ',AU,PSY,Port Stanley,Port Stanley,,1-------,AI,9601,,,',
      ',JP,THS,Toyohashi,Toyohashi,,1-------,AI,9601,,,',
      ',JP,KNU,Kinuura,Kinuura,,1-------,AI,9601,,,',
      ',PH,LGN,Laguindingan,Laguindingan,,1-------,AI,9601,,,',
      ',PH,MLS,Magellanes/Masao,Magellanes/Masao,,1-------,AI,9601,,,',
    ].join('\n');
    const { ports } = mergeUnlocodePorts({
      existingIndex: { ports: [] },
      unlocodeRows: parseUnlocodeCsv(csv),
      wpiFeatures: [
        { INDEX_NO: 1, PORT_NAME: 'PUERTO SUCRE (CUMANA)', COUNTRY: 'VE', LATITUDE: 10.4667, LONGITUDE: -64.1833 },
        { INDEX_NO: 2, PORT_NAME: 'STANLEY', COUNTRY: 'AU', LATITUDE: -40.7667, LONGITUDE: 145.2833 },
        { INDEX_NO: 3, PORT_NAME: 'MASAO', COUNTRY: 'PH', LATITUDE: 9.0167, LONGITUDE: 125.5 },
      ],
      searoutePorts: {
        JPTHS: { coordinates: [136.906565, 35.180188] },
        JPKNU: { coordinates: [136.906565, 35.180188] },
        PHLGN: { coordinates: [124.45, 8.62] },
        PHMLS: { coordinates: [121.774017, 12.879721] },
      },
      gazetteer: readGazetteer(csv),
    });
    // The index writes both names for one port; "Stanley" is written, "Port Stanley" is not. Toyohashi and
    // Kinuura share the middle of Nagoya, and Masao lies nowhere near the middle of the Philippines.
    expect(ports.map((p) => p.unlocode)).toEqual(['AUSTA', 'PHLGN', 'VECUM', 'VEPSU']);
  });

  it('works out its own earlier entries again and leaves all others alone', () => {
    const older = { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.9167, lon: 4.4833, functionCode: '12345---' };
    const wrong = { unlocode: 'USCRW', name: 'Charleston', country: 'US', lat: 32.7833, lon: -79.9167, functionCode: '1-34----', coordSource: 'nga_wpi_pub150' as const };
    const run = mergeUnlocodePorts({ existingIndex: { ports: [older, wrong] }, unlocodeRows: parseUnlocodeCsv(',US,CRW,Charleston,Charleston,WV,1-34----,AI,9601,,,') });
    expect(run.ports).toEqual([older]);
    expect(run.meta.existingPreserved).toBe(1);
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
      ports: Array<{ unlocode: string; name: string; country: string; lat: number; lon: number; functionCode: string; coordSource?: string }>;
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

    // Ports of the same name elsewhere are gone, and their namesakes are still where they belong.
    for (const namesake of ['USCRW', 'USDVN', 'PHTAY', 'USDTT', 'USRCH', 'AUPTD', 'CNCYH']) {
      expect(byCode.has(namesake), `${namesake} has no position of its own`).toBe(false);
    }
    expect(byCode.get('USCHS')).toMatchObject({ country: 'US' });

    // Two new ports share a point only where the World Port Index writes both names for one port.
    const added = raw.ports.filter((p) => p.coordSource);
    expect(added.length).toBe(raw.meta.addedCount);
    const atPoint = new Map<string, string[]>();
    for (const p of added) atPoint.set(`${p.lat},${p.lon}`, [...(atPoint.get(`${p.lat},${p.lon}`) ?? []), p.unlocode]);
    expect([...atPoint.values()].filter((codes) => codes.length > 1)).toEqual([
      ['CABKN', 'CALIV'],
      ['VECUM', 'VEPSU'],
    ]);

    // Corrupted swapped/typo coordinates were rejected.
    for (const bad of ['CLPPD', 'ISESK', 'VEGUB', 'JPRYA']) {
      expect(byCode.has(bad), `${bad} should be rejected`).toBe(false);
    }

    // Paket P: 7 of the 10 ports omitted by #338 are now verified live from NGA WPI Pub 150 (Public Domain).
    const paketPVerified = [
      ['JPCHB', 'JP', 35.5833, 140.0667],
      ['JPKZU', 'JP', 35.3667, 139.8833],
      ['JPKNU', 'JP', 34.85, 136.95],
      ['INIXZ', 'IN', 11.6833, 92.75],
      ['AUWYN', 'AU', -15.4667, 128.1],
      ['VGRAD', 'VG', 18.4167, -64.6167],
      ['ARSLO', 'AR', -32.75, -60.7333],
    ] as const;
    for (const [code, country, lat, lon] of paketPVerified) {
      const hit = byCode.get(code);
      expect(hit, code).toBeDefined();
      expect(hit!.country, code).toBe(country);
      expect(hit!.coordSource, code).toBe('nga_wpi_pub150');
      expect(hit!.lat, `${code} lat`).toBeCloseTo(lat, 3);
      expect(hit!.lon, `${code} lon`).toBeCloseTo(lon, 3);
    }

    // Remaining 3 (Sodegaura JPSDU, Toyama JPTOY, Toyohashi JPTHS) lack an official permissive unique port coordinate and stay honestly omitted.
    for (const omitted of ['JPSDU', 'JPSDG', 'JPTOY', 'JPTHS']) {
      expect(byCode.has(omitted), `${omitted} stays honestly omitted`).toBe(false);
    }
  });

  it('matches Japanese NGA WPI KO harbor suffixes without regressing exact matches or wrong prefectures, and resolves verified WPI INDEX_NO crosswalk live', () => {
    const csv = [
      ',JP,CHB,Chiba,Chiba,12,1-------,AF,9907,,,',
      ',JP,KZU,Kisarazu,Kisarazu,12,1-------,AF,9907,,,',
      ',JP,KNU,Kinuura,Kinuura,23,1-------,AF,9907,,,',
      ',JP,FKJ,Fukui,Fukui,18,1-------,AF,9907,,,',
      ',JP,SAK,Sakai,Sakai,27,1-------,AF,9907,,,',
      ',JP,OSA,Osaka,Osaka,27,1-------,AF,9907,,3440N 13530E,',
      ',JP,SMN,Sakaiminato,Sakaiminato,31,1-------,AF,9907,,3533N 13314E,',
      ',IN,SKK,Sikkim,Sikkim,AN,1-3-----,RL,1707,,2719N 08837E,',
      ',IN,IXZ,Port Blair,Port Blair,AN,1--4----,AA,0002,,,',
      ',AU,WYD,Wyndham,Wyndham,NSW,--3-----,RL,0201,,3655S 14938E,',
      ',AU,WYN,Wyndham,Wyndham,WA,1--4----,AC,9511,,,',
      ',VG,RAD,"Road Town, Tortola","Road Town, Tortola",,1--45---,AI,9501,,,',
      ',AR,SLO,San Lorenzo,San Lorenzo,L,1-------,AI,9401,,,',
    ].join('\n');

    const wpiFeatures = [
      { INDEX_NO: 61375, PORT_NAME: 'CHIBA KO', COUNTRY: 'JP', LATITUDE: 35.583333, LONGITUDE: 140.066667 },
      { INDEX_NO: 61372, PORT_NAME: 'KISARAZU KO', COUNTRY: 'JP', LATITUDE: 35.366667, LONGITUDE: 139.883333 },
      { INDEX_NO: 61470, PORT_NAME: 'KINUURA KO', COUNTRY: 'JP', LATITUDE: 34.85, LONGITUDE: 136.95 },
      { INDEX_NO: 61805, PORT_NAME: 'FUKUI', COUNTRY: 'JP', LATITUDE: 36.066667, LONGITUDE: 136.2 },
      { INDEX_NO: 61820, PORT_NAME: 'FUKUI KO', COUNTRY: 'JP', LATITUDE: 36.183333, LONGITUDE: 136.1 },
      { INDEX_NO: 61905, PORT_NAME: 'SAKAI KO', COUNTRY: 'JP', LATITUDE: 35.55, LONGITUDE: 133.25 },
      { INDEX_NO: 49720, PORT_NAME: 'PORT BLAIR', COUNTRY: 'IN', LATITUDE: 11.683333, LONGITUDE: 92.75 },
      { INDEX_NO: 54660, PORT_NAME: 'WYNDHAM', COUNTRY: 'AU', LATITUDE: -15.466667, LONGITUDE: 128.1 },
      { INDEX_NO: 11350, PORT_NAME: 'ROAD HARBOR', COUNTRY: 'VG', LATITUDE: 18.416667, LONGITUDE: -64.616667 },
      { INDEX_NO: 13610, PORT_NAME: 'SAN LORENZO', COUNTRY: 'AR', LATITUDE: -32.75, LONGITUDE: -60.733333 },
    ];

    const run = mergeUnlocodePorts({
      existingIndex: { ports: [] },
      unlocodeRows: parseUnlocodeCsv(csv),
      wpiFeatures,
      gazetteer: readGazetteer(csv),
    });

    const at = (code: string) => run.ports.find((p) => p.unlocode === code);
    expect(at('JPCHB')).toMatchObject({ lat: 35.5833, lon: 140.0667, coordSource: 'nga_wpi_pub150' });
    expect(at('JPKZU')).toMatchObject({ lat: 35.3667, lon: 139.8833, coordSource: 'nga_wpi_pub150' });
    expect(at('JPKNU')).toMatchObject({ lat: 34.85, lon: 136.95, coordSource: 'nga_wpi_pub150' });
    // Exact FUKUI match still wins over FUKUI KO (zero regression)
    expect(at('JPFKJ')).toMatchObject({ lat: 36.0667, lon: 136.2, coordSource: 'nga_wpi_pub150' });
    // SAKAI KO in Tottori (sub=31) is still rejected for Osaka Sakai (sub=27)
    expect(at('JPSAK')).toBeUndefined();
    // Audited WPI INDEX_NO crosswalk resolves live from wpiFeatures
    expect(at('INIXZ')).toMatchObject({ lat: 11.6833, lon: 92.75, coordSource: 'nga_wpi_pub150' });
    expect(at('AUWYN')).toMatchObject({ lat: -15.4667, lon: 128.1, coordSource: 'nga_wpi_pub150' });
    expect(at('VGRAD')).toMatchObject({ lat: 18.4167, lon: -64.6167, coordSource: 'nga_wpi_pub150' });
    expect(at('ARSLO')).toMatchObject({ lat: -32.75, lon: -60.7333, coordSource: 'nga_wpi_pub150' });

    // Zero hardcoded coordinates: without live WPI features, none of the crosswalked ports are invented
    const withoutWpi = mergeUnlocodePorts({
      existingIndex: { ports: [] },
      unlocodeRows: parseUnlocodeCsv(csv),
      wpiFeatures: [],
      gazetteer: readGazetteer(csv),
    });
    for (const code of ['JPCHB', 'JPKZU', 'JPKNU', 'INIXZ', 'AUWYN', 'VGRAD', 'ARSLO']) {
      expect(withoutWpi.ports.find((p) => p.unlocode === code), `${code} requires live WPI`).toBeUndefined();
    }
  });
});
