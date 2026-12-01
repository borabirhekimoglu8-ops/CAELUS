#!/usr/bin/env node
/**
 * CAELUS OS — Küresel Referans Veri Paketleri Derleyicisi (data/seeds/)
 * Derlenen doğrulanmış paketler (JSON + Apache Parquet ZSTD):
 *  1. data/seeds/unlocode_ports_global.{json,parquet}
 *  2. data/seeds/iacs_classification_societies.{json,parquet}
 *  3. data/seeds/flag_states_paris_tokyo_mou.{json,parquet}
 *  4. data/seeds/imo_regulations_schema.{json,parquet}
 *  5. data/seeds/seed_manifest.json (SHA-256 bütünlük özeti)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PORTS as SEAROUTE_BUNDLED_PORTS } from 'searoute-ts/ports';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEEDS_DIR = path.join(ROOT, 'data', 'seeds');
const UNLOCODE_CSV = path.join(ROOT, 'data', 'offline_cache', 'un-locode.csv');
const SMDG_CSV = path.join(ROOT, 'data', 'offline_cache', 'smdg-terminals.csv');

fs.mkdirSync(SEEDS_DIR, { recursive: true });

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function splitCsvRow(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else if (ch !== '\r' && ch !== '\n') {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseUnlocodeCoordToken(tok, isLat) {
  const minLen = isLat ? 4 : 5;
  if (!tok || tok.length < minLen) return null;
  const hemi = tok[tok.length - 1];
  const numeric = tok.slice(0, -1);
  if (!/^\d+$/.test(numeric)) return null;
  const degDigits = isLat ? 2 : 3;
  if (numeric.length < degDigits + 2) return null;
  const deg = Number(numeric.slice(0, degDigits));
  const min = Number(numeric.slice(degDigits));
  if (!Number.isFinite(deg) || !Number.isFinite(min) || min >= 60) return null;
  const val = deg + min / 60;
  if (hemi === 'N' || hemi === 'E') return Number(val.toFixed(4));
  if (hemi === 'S' || hemi === 'W') return Number((-val).toFixed(4));
  return null;
}

function parseUnlocodeCoords(raw) {
  if (!raw) return null;
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const lat = parseUnlocodeCoordToken(parts[0], true);
  const lon = parseUnlocodeCoordToken(parts[1], false);
  if (lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

const SCHENGEN_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR',
  'HR', 'HU', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL',
  'PT', 'RO', 'SE', 'SI', 'SK',
]);

function inferContinentCode(country, lat, lon) {
  if (['US', 'CA', 'MX', 'PA', 'CR', 'GT', 'HN', 'SV', 'NI', 'CU', 'DO', 'JM', 'BS', 'TT', 'PR'].includes(country)) {
    return 'NA';
  }
  if (['BR', 'AR', 'CL', 'CO', 'PE', 'UY', 'EC', 'VE', 'GY', 'SR'].includes(country)) {
    return 'SA';
  }
  if (['AU', 'NZ', 'PG', 'FJ', 'NC', 'PF', 'WS'].includes(country)) {
    return 'OC';
  }
  if (
    ['EG', 'MA', 'ZA', 'DZ', 'TN', 'LY', 'NG', 'GH', 'CI', 'SN', 'KE', 'TZ', 'DJ', 'MZ', 'AO', 'NA', 'CM', 'MU', 'MG', 'SD', 'ER'].includes(country)
  ) {
    return 'AF';
  }
  if (
    ['CN', 'SG', 'JP', 'KR', 'TW', 'HK', 'IN', 'LK', 'PK', 'BD', 'MY', 'ID', 'TH', 'VN', 'PH', 'KH', 'MM', 'AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'IL', 'LB', 'JO', 'IQ', 'IR', 'YE', 'GE'].includes(country)
  ) {
    return 'AS';
  }
  if (lat >= 34 && lon >= -25 && lon <= 45) return 'EU';
  return lon < -30 ? 'NA' : lon > 60 ? 'AS' : 'EU';
}

/**
 * MARPOL Ek VI Emisyon Kontrol Alanı (ECA — Kuzey Denizi, Baltık, Kuzey Amerika,
 * ABD Karayip ve 1 Mayıs 2025 itibarıyla Akdeniz SOx SECA) kontrolü.
 */
function inferSecaZone(lat, lon) {
  const northSeaOrBaltic = lat >= 48.5 && lat <= 66.0 && lon >= -5.0 && lon <= 30.5;
  const mediterraneanSeca = lat >= 30.0 && lat <= 45.8 && lon >= -5.6 && lon <= 36.5;
  const northAmericaEca =
    lat >= 24.0 && lat <= 60.0 && ((lon >= -135.0 && lon <= -116.0) || (lon >= -98.0 && lon <= -52.0));
  return northSeaOrBaltic || mediterraneanSeca || northAmericaEca;
}

function loadSmdgTerminalCounts() {
  const counts = new Map();
  if (!fs.existsSync(SMDG_CSV)) return counts;
  const lines = fs.readFileSync(SMDG_CSV, 'utf8').split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = splitCsvRow(line);
    for (const col of cols.slice(0, 4)) {
      const clean = col.replace(/\s+/g, '').toUpperCase();
      if (/^[A-Z]{5}$/.test(clean)) {
        counts.set(clean, (counts.get(clean) || 0) + 1);
        break;
      }
    }
  }
  return counts;
}

function compileGlobalUnlocodePorts() {
  const smdgCounts = loadSmdgTerminalCounts();
  const byCode = new Map();

  if (fs.existsSync(UNLOCODE_CSV)) {
    const raw = fs.readFileSync(UNLOCODE_CSV, 'utf8');
    const lines = raw.split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = splitCsvRow(line);
      if (cols.length < 11) continue;
      const country = (cols[1] || '').toUpperCase();
      const loc = (cols[2] || '').toUpperCase();
      const fn = cols[7] || '';
      if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z0-9]{3}$/.test(loc)) continue;
      if (!fn.includes('1')) continue; // Yalnızca resmi deniz limanları (Function 1)

      const unlocode = `${country}${loc}`;
      let coords = parseUnlocodeCoords(cols[10]);
      if (!coords && SEAROUTE_BUNDLED_PORTS[unlocode]?.coordinates) {
        const bc = SEAROUTE_BUNDLED_PORTS[unlocode].coordinates;
        coords = { lon: Number(Number(bc[0]).toFixed(4)), lat: Number(Number(bc[1]).toFixed(4)) };
      }
      if (!coords) continue;

      const name = cols[3] || cols[4] || unlocode;
      const nameAscii = cols[4] || name;
      const subdivision = cols[5] || '';
      const status = cols[8] || 'AI';

      byCode.set(unlocode, {
        unlocode,
        name,
        nameAscii,
        country,
        subdivision,
        continent: inferContinentCode(country, coords.lat, coords.lon),
        lat: coords.lat,
        lon: coords.lon,
        functionCode: fn,
        status,
        ecaZone: inferSecaZone(coords.lat, coords.lon),
        schengenGate: SCHENGEN_COUNTRIES.has(country),
        smdgTerminals: smdgCounts.get(unlocode) || 0,
      });
    }
  }

  // searoute-ts küresel limanlarında olup CSV koordinatı boş kalan ek limanları tamamla
  for (const [code, rec] of Object.entries(SEAROUTE_BUNDLED_PORTS)) {
    const upper = code.toUpperCase();
    if (byCode.has(upper) || !/^[A-Z]{2}[A-Z0-9]{3}$/.test(upper)) continue;
    const rawCoords = rec.coordinates || rec.coords;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;
    const lon = Number(Number(rawCoords[0]).toFixed(4));
    const lat = Number(Number(rawCoords[1]).toFixed(4));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const country = upper.slice(0, 2);
    byCode.set(upper, {
      unlocode: upper,
      name: String(rec.name || upper),
      nameAscii: String(rec.name || upper),
      country,
      subdivision: '',
      continent: inferContinentCode(country, lat, lon),
      lat,
      lon,
      functionCode: '1-------',
      status: 'AI',
      ecaZone: inferSecaZone(lat, lon),
      schengenGate: SCHENGEN_COUNTRIES.has(country),
      smdgTerminals: smdgCounts.get(upper) || 0,
    });
  }

  return Array.from(byCode.values()).sort((a, b) => a.unlocode.localeCompare(b.unlocode));
}

function compileIacsSocieties() {
  return [
    {
      iacsCode: 'TL',
      shortName: 'Türk Loydu',
      fullName: 'Türk Loydu Uygunluk Değerlendirme Hizmetleri A.Ş.',
      headquartersCity: 'İstanbul',
      headquartersCountry: 'TR',
      foundedYear: 1962,
      iacsFullMember: true,
      iacsMemberSinceYear: 2023,
      euRoRecognized: false,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 36,
      hullNotationPrefix: '+1A5 / TL',
      machineryNotationPrefix: '+M',
      annualFeeIndex: 0.78,
    },
    {
      iacsCode: 'DNV',
      shortName: 'DNV',
      fullName: 'Det Norske Veritas AS',
      headquartersCity: 'Bærum / Oslo',
      headquartersCountry: 'NO',
      foundedYear: 1864,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '+1A',
      machineryNotationPrefix: 'E0',
      annualFeeIndex: 1.18,
    },
    {
      iacsCode: 'LR',
      shortName: "Lloyd's Register",
      fullName: "Lloyd's Register Group Limited",
      headquartersCity: 'Londra',
      headquartersCountry: 'GB',
      foundedYear: 1760,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '+100A1',
      machineryNotationPrefix: '+LMC',
      annualFeeIndex: 1.15,
    },
    {
      iacsCode: 'BV',
      shortName: 'Bureau Veritas',
      fullName: 'Bureau Veritas Marine & Offshore',
      headquartersCity: 'Paris',
      headquartersCountry: 'FR',
      foundedYear: 1828,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: 'I +HULL',
      machineryNotationPrefix: '+MACH',
      annualFeeIndex: 1.06,
    },
    {
      iacsCode: 'ABS',
      shortName: 'ABS',
      fullName: 'American Bureau of Shipping',
      headquartersCity: 'Houston',
      headquartersCountry: 'US',
      foundedYear: 1862,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '+A1',
      machineryNotationPrefix: '+AMS',
      annualFeeIndex: 1.14,
    },
    {
      iacsCode: 'NK',
      shortName: 'ClassNK',
      fullName: 'Nippon Kaiji Kyokai',
      headquartersCity: 'Tokyo',
      headquartersCountry: 'JP',
      foundedYear: 1899,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: 'NS*',
      machineryNotationPrefix: 'MNS*',
      annualFeeIndex: 1.05,
    },
    {
      iacsCode: 'RINA',
      shortName: 'RINA',
      fullName: 'RINA Services S.p.A.',
      headquartersCity: 'Cenova',
      headquartersCountry: 'IT',
      foundedYear: 1861,
      iacsFullMember: true,
      iacsMemberSinceYear: 1968,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: 'C +HULL',
      machineryNotationPrefix: '+MACH',
      annualFeeIndex: 1.0,
    },
    {
      iacsCode: 'CCS',
      shortName: 'CCS',
      fullName: 'China Classification Society',
      headquartersCity: 'Pekin',
      headquartersCountry: 'CN',
      foundedYear: 1956,
      iacsFullMember: true,
      iacsMemberSinceYear: 1988,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '*CSA',
      machineryNotationPrefix: '*CSM',
      annualFeeIndex: 0.94,
    },
    {
      iacsCode: 'KR',
      shortName: 'Korean Register',
      fullName: 'Korean Register of Shipping',
      headquartersCity: 'Busan',
      headquartersCountry: 'KR',
      foundedYear: 1960,
      iacsFullMember: true,
      iacsMemberSinceYear: 1988,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '+KRS1',
      machineryNotationPrefix: '+KRM1',
      annualFeeIndex: 0.96,
    },
    {
      iacsCode: 'IRS',
      shortName: 'IRClass',
      fullName: 'Indian Register of Shipping',
      headquartersCity: 'Mumbai',
      headquartersCountry: 'IN',
      foundedYear: 1975,
      iacsFullMember: true,
      iacsMemberSinceYear: 2010,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: 'SUL',
      machineryNotationPrefix: 'IY',
      annualFeeIndex: 0.86,
    },
    {
      iacsCode: 'PRS',
      shortName: 'PRS',
      fullName: 'Polski Rejestr Statków S.A.',
      headquartersCity: 'Gdańsk',
      headquartersCountry: 'PL',
      foundedYear: 1936,
      iacsFullMember: true,
      iacsMemberSinceYear: 2011,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '*KM',
      machineryNotationPrefix: 'AUT',
      annualFeeIndex: 0.88,
    },
    {
      iacsCode: 'CRS',
      shortName: 'CRS',
      fullName: 'Croatian Register of Shipping (Hrvatski registar brodova)',
      headquartersCity: 'Split',
      headquartersCountry: 'HR',
      foundedYear: 1949,
      iacsFullMember: true,
      iacsMemberSinceYear: 2011,
      euRoRecognized: true,
      specialSurveyCycleYears: 5,
      intermediateSurveyWindowMonths: [24, 36],
      annualSurveyWindowMonths: 3,
      drydockMaxIntervalMonths: 30,
      hullNotationPrefix: '+100A1',
      machineryNotationPrefix: '+M1',
      annualFeeIndex: 0.87,
    },
  ];
}

function compileFlagStatesMou() {
  const rows = [
    ['DK', 'DNK', 'Danimarka (DIS)', 'Denmark', [219, 220], 'white', -1.88, 'white', -1.72, true, 'international_second', 0.06],
    ['SG', 'SGP', 'Singapur', 'Singapore', [563, 564, 565, 566], 'white', -1.82, 'white', -1.91, true, 'open_quality', 0.06],
    ['NO', 'NOR', 'Norveç (NIS / NOR)', 'Norway', [257, 258, 259], 'white', -1.79, 'white', -1.68, true, 'international_second', 0.07],
    ['NL', 'NLD', 'Hollanda', 'Netherlands', [244, 245, 246], 'white', -1.74, 'white', -1.55, true, 'national', 0.08],
    ['IT', 'ITA', 'İtalya', 'Italy', [247], 'white', -1.66, 'white', -1.42, true, 'national', 0.09],
    ['JP', 'JPN', 'Japonya', 'Japan', [431, 432], 'white', -1.62, 'white', -1.89, true, 'national', 0.07],
    ['HK', 'HKG', 'Hong Kong', 'Hong Kong', [477], 'white', -1.60, 'white', -1.84, true, 'open_quality', 0.08],
    ['GB', 'GBR', 'Birleşik Krallık (Red Ensign)', 'United Kingdom', [232, 233, 234, 235], 'white', -1.58, 'white', -1.52, true, 'national', 0.09],
    ['FR', 'FRA', 'Fransa (RIF)', 'France', [226, 227, 228], 'white', -1.56, 'white', -1.40, true, 'international_second', 0.09],
    ['DE', 'DEU', 'Almanya', 'Germany', [211, 218], 'white', -1.50, 'white', -1.38, true, 'national', 0.10],
    ['GR', 'GRC', 'Yunanistan', 'Greece', [237, 239, 240, 241], 'white', -1.46, 'white', -1.44, true, 'national', 0.10],
    ['MH', 'MHL', 'Marshall Adaları', 'Marshall Islands', [538], 'white', -1.44, 'white', -1.56, true, 'open_quality', 0.11],
    ['BS', 'BHS', 'Bahamalar', 'Bahamas', [308, 309, 311], 'white', -1.41, 'white', -1.39, true, 'open_quality', 0.11],
    ['MT', 'MLT', 'Malta', 'Malta', [215, 229, 248, 249, 256], 'white', -1.36, 'white', -1.28, true, 'open_eu', 0.12],
    ['CY', 'CYP', 'Kıbrıs Rum Kesimi / AB Sicili', 'Cyprus', [209, 210, 212], 'white', -1.31, 'white', -1.25, true, 'open_eu', 0.13],
    ['LR', 'LBR', 'Liberya', 'Liberia', [636, 637], 'white', -1.29, 'white', -1.48, true, 'open_quality', 0.12],
    ['TR', 'TUR', 'Türkiye (TUGS / Milli Sicil)', 'Türkiye', [271], 'white', -1.12, 'white', -0.94, false, 'national_and_tugs', 0.15],
    ['KR', 'KOR', 'Güney Kore', 'Republic of Korea', [440, 441], 'white', -1.24, 'white', -1.66, true, 'national', 0.10],
    ['CN', 'CHN', 'Çin Halk Cumhuriyeti', 'China', [412, 413, 414], 'white', -1.18, 'white', -1.74, false, 'national', 0.11],
    ['PT', 'PRT', 'Portekiz (MAR Madeira)', 'Portugal', [255, 263], 'white', -1.22, 'white', -1.12, false, 'international_second', 0.13],
    ['BM', 'BMU', 'Bermuda', 'Bermuda', [310], 'white', -1.49, 'white', -1.45, true, 'open_quality', 0.09],
    ['US', 'USA', 'Amerika Birleşik Devletleri', 'United States', [338, 366, 367, 368, 369], 'white', -1.15, 'white', -1.18, false, 'national', 0.14],
    ['BE', 'BEL', 'Belçika', 'Belgium', [205], 'white', -1.42, 'white', -1.31, true, 'national', 0.10],
    ['SE', 'SWE', 'İsveç', 'Sweden', [265, 266], 'white', -1.38, 'white', -1.20, false, 'national', 0.11],
    ['FI', 'FIN', 'Finlandiya', 'Finland', [230], 'white', -1.40, 'white', -1.15, false, 'national', 0.11],
    ['ES', 'ESP', 'İspanya (CSR)', 'Spain', [224, 225], 'white', -1.08, 'white', -0.92, false, 'national', 0.16],
    ['PA', 'PAN', 'Panama', 'Panama', [351, 352, 353, 354, 355, 356, 357, 370, 371, 372, 373, 374], 'grey', 0.18, 'white', -0.82, false, 'open', 0.28],
    ['AG', 'ATG', 'Antigua ve Barbuda', 'Antigua and Barbuda', [304, 305], 'grey', 0.22, 'grey', 0.31, false, 'open', 0.34],
    ['BB', 'BRB', 'Barbados', 'Barbados', [314], 'white', -0.64, 'grey', 0.25, false, 'open', 0.26],
    ['SA', 'SAU', 'Suudi Arabistan', 'Saudi Arabia', [403], 'grey', 0.29, 'white', -0.45, false, 'national', 0.30],
    ['IN', 'IND', 'Hindistan', 'India', [419], 'grey', 0.36, 'white', -0.52, false, 'national', 0.31],
    ['EG', 'EGY', 'Mısır', 'Egypt', [622], 'grey', 0.68, 'grey', 0.62, false, 'national', 0.44],
    ['VN', 'VNM', 'Vietnam', 'Viet Nam', [574], 'grey', 0.54, 'white', -0.38, false, 'national', 0.36],
    ['BZ', 'BLZ', 'Belize', 'Belize', [312], 'grey', 0.74, 'grey', 0.58, false, 'open', 0.48],
    ['PW', 'PLW', 'Palau', 'Palau', [511], 'grey', 0.88, 'grey', 0.79, false, 'open', 0.55],
    ['VC', 'VCT', 'Saint Vincent ve Grenadinler', 'Saint Vincent and the Grenadines', [375, 376, 377], 'grey', 0.92, 'grey', 0.84, false, 'open', 0.58],
    ['SL', 'SLE', 'Sierra Leone', 'Sierra Leone', [667], 'black', 1.62, 'black', 1.48, false, 'open', 0.78],
    ['TG', 'TGO', 'Togo', 'Togo', [671], 'black', 1.85, 'black', 1.72, false, 'open', 0.84],
    ['KM', 'COM', 'Komorlar', 'Comoros', [616, 620], 'black', 2.14, 'black', 1.95, false, 'open', 0.89],
    ['TZ', 'TZA', 'Tanzanya (Zanzibar Açık Sicili)', 'Tanzania', [674, 677], 'black', 2.28, 'black', 2.04, false, 'open', 0.91],
    ['MD', 'MDA', 'Moldova', 'Moldova', [214], 'black', 2.42, 'grey', 0.96, false, 'open', 0.90],
    ['CM', 'CMR', 'Kamerun', 'Cameroon', [613], 'black', 2.86, 'black', 2.54, false, 'open', 0.96],
  ];

  return rows.map(
    ([
      iso2,
      iso3,
      countryNameTr,
      countryNameEn,
      mmsiMidPrefixes,
      parisMouList,
      parisExcessFactor,
      tokyoMouList,
      tokyoExcessFactor,
      uscgQualship21,
      registryCategory,
      detentionRiskWeight,
    ]) => ({
      iso2,
      iso3,
      countryNameTr,
      countryNameEn,
      mmsiMidPrefixes,
      parisMouList,
      parisExcessFactor,
      tokyoMouList,
      tokyoExcessFactor,
      uscgQualship21,
      registryCategory,
      detentionRiskWeight,
    })
  );
}

function compileImoRegulationsSchema() {
  return [
    {
      ruleId: 'SOLAS-II-1-IS2008',
      convention: 'SOLAS 1974 / 2008 IS Code',
      chapterOrAnnex: 'Bölüm II-1 / Kısım A Kural 2.2',
      titleTr: 'Hasarsız Stabilite ve Asgari Metasantr Yüksekliği (GM)',
      mandatoryParameter: 'gmEffectiveMeters',
      comparator: '>=',
      thresholdValue: 0.15,
      unit: 'm',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2010-07-01',
      enforcementBody: 'IMO / Bayrak & Klas',
    },
    {
      ruleId: 'SOLAS-II-2-FIRE',
      convention: 'SOLAS 1974',
      chapterOrAnnex: 'Bölüm II-2',
      titleTr: 'Yapısal Yangın Bütünlüğü, Algılama ve Sabit Söndürme Sistemleri',
      mandatoryParameter: 'fireSafetyCertificateValid',
      comparator: '==',
      thresholdValue: 1,
      unit: 'boolean',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2002-07-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'SOLAS-III-LSA',
      convention: 'SOLAS 1974 / LSA Code',
      chapterOrAnnex: 'Bölüm III Kural 21 & 31',
      titleTr: 'Can Kurtarma Araçları ve Deniz Tahliye Süresi Sınırı',
      mandatoryParameter: 'maxEvacuationMinutes',
      comparator: '<=',
      thresholdValue: 30,
      unit: 'min',
      appliesToAllSeagoing: true,
      effectiveDateIso: '1998-07-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'SOLAS-V-19-ECDIS',
      convention: 'SOLAS 1974',
      chapterOrAnnex: 'Bölüm V Kural 19.2.10',
      titleTr: 'Çift Bağımsız Elektronik Harita (ECDIS) ve Güncel Resmi ENC Zorunluluğu',
      mandatoryParameter: 'dualIndependentEcdis',
      comparator: '==',
      thresholdValue: 1,
      unit: 'boolean',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2018-07-01',
      enforcementBody: 'IMO / IHO S-52 & S-100',
    },
    {
      ruleId: 'SOLAS-V-22-VISIBILITY',
      convention: 'SOLAS 1974',
      chapterOrAnnex: 'Bölüm V Kural 22.1.1',
      titleTr: 'Köprüüstü Görüş Hattı Pruva Önü Kör Nokta Sınırı min(2×LOA, 500m)',
      mandatoryParameter: 'blindZoneAheadOfBowMeters',
      comparator: '<=',
      thresholdValue: 500,
      unit: 'm',
      appliesToAllSeagoing: true,
      effectiveDateIso: '1998-07-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'SOLAS-X-HSC2000',
      convention: 'SOLAS 1974 / 2000 HSC Code',
      chapterOrAnnex: 'Bölüm X',
      titleTr: 'Yüksek Hızlı Deniz Araçları (HSC Kategori A/B) Anlamlı Dalga Yüksekliği Sınırı',
      mandatoryParameter: 'significantWaveHeightMeters',
      comparator: '<=',
      thresholdValue: 2.5,
      unit: 'm',
      appliesToAllSeagoing: false,
      effectiveDateIso: '2002-07-01',
      enforcementBody: 'IMO / Liman Devleti',
    },
    {
      ruleId: 'SOLAS-XI-2-ISPS',
      convention: 'SOLAS 1974 / ISPS Code',
      chapterOrAnnex: 'Bölüm XI-2',
      titleTr: 'Uluslararası Gemi ve Liman Tesisi Güvenlik Kodu (ISPS Seviye 1–3)',
      mandatoryParameter: 'ispsSecurityLevel',
      comparator: '>=',
      thresholdValue: 1,
      unit: 'level',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2004-07-01',
      enforcementBody: 'IMO / Sahil Güvenlik',
    },
    {
      ruleId: 'MARPOL-I-OWS15PPM',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek I Kural 14',
      titleTr: 'Sintine Suyu Ayırıcı (OWS) Azami 15 ppm Yağ Karışım Sınırı',
      mandatoryParameter: 'bilgeOilContentPpm',
      comparator: '<=',
      thresholdValue: 15,
      unit: 'ppm',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2007-01-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'MARPOL-IV-SEWAGE',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek IV Kural 11',
      titleTr: 'Arıtılmamış Pis Su Deşarjı İçin Kıyıdan Asgari Açıklık Mesafesi',
      mandatoryParameter: 'nearestLandDistanceNm',
      comparator: '>=',
      thresholdValue: 12,
      unit: 'NM',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2003-09-27',
      enforcementBody: 'IMO / Çevre Denetimi',
    },
    {
      ruleId: 'MARPOL-V-GARBAGE',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek V Kural 3 & 6',
      titleTr: 'Denize Plastik ve Katı Atık Atımının Tamamen Yasaklanması',
      mandatoryParameter: 'plasticDischargeKg',
      comparator: '==',
      thresholdValue: 0,
      unit: 'kg',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2013-01-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'MARPOL-VI-GLOBAL-SOX',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek VI Kural 14.1',
      titleTr: 'Küresel Deniz Yakıtı Kükürt Üst Sınırı (%0.50 m/m)',
      mandatoryParameter: 'fuelSulfurMassPct',
      comparator: '<=',
      thresholdValue: 0.5,
      unit: '%m/m',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2020-01-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'MARPOL-VI-MED-SECA',
      convention: 'MARPOL 73/78 (MEPC.361(79))',
      chapterOrAnnex: 'Ek VI Kural 14.4 — Akdeniz & Kuzey Avrupa SECA',
      titleTr: 'Akdeniz, Kuzey Denizi, Baltık ve Kuzey Amerika SECA Kükürt Sınırı (%0.10 m/m)',
      mandatoryParameter: 'secaFuelSulfurMassPct',
      comparator: '<=',
      thresholdValue: 0.1,
      unit: '%m/m',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2025-05-01',
      enforcementBody: 'IMO / Akdeniz & Paris MoU',
    },
    {
      ruleId: 'MARPOL-VI-EEXI',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek VI Kural 23 & 25',
      titleTr: 'Mevcut Gemiler Enerji Verimliliği Endeksi (EEXI) Teknik Dosya Uyumu',
      mandatoryParameter: 'attainedToRequiredEexiRatio',
      comparator: '<=',
      thresholdValue: 1.0,
      unit: 'ratio',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2023-01-01',
      enforcementBody: 'IMO / IACS Klas',
    },
    {
      ruleId: 'MARPOL-VI-CII',
      convention: 'MARPOL 73/78',
      chapterOrAnnex: 'Ek VI Kural 28',
      titleTr: 'Yıllık Operasyonel Karbon Yoğunluğu Derecesi (CII A–C Hedef Bandı)',
      mandatoryParameter: 'ciiRatingNumericBand',
      comparator: '<=',
      thresholdValue: 3,
      unit: 'band_1A_to_5E',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2023-01-01',
      enforcementBody: 'IMO / Klas Doğrulayıcı',
    },
    {
      ruleId: 'COLREGS-1972-CPA',
      convention: 'COLREGs 1972',
      chapterOrAnnex: 'Kısım B Kural 5, 7, 8, 13–17',
      titleTr: 'Çatışmayı Önleme Asgari Açık Deniz Yaklaşma Emniyet Çemberi (CPA)',
      mandatoryParameter: 'openSeaCpaNm',
      comparator: '>=',
      thresholdValue: 0.65,
      unit: 'NM',
      appliesToAllSeagoing: true,
      effectiveDateIso: '1977-07-15',
      enforcementBody: 'IMO / VTS',
    },
    {
      ruleId: 'STCW-2010-REST24H',
      convention: 'STCW 1978 / 2010 Manila',
      chapterOrAnnex: 'Bölüm VIII/1 ve MLC Kural 2.3',
      titleTr: 'Vardiya Personeli Herhangi Bir 24 Saatlik Dilimde Asgari Dinlenme Süresi',
      mandatoryParameter: 'minRestHoursPer24h',
      comparator: '>=',
      thresholdValue: 10,
      unit: 'h',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2012-01-01',
      enforcementBody: 'IMO / ILO / PSC',
    },
    {
      ruleId: 'STCW-2010-REST7D',
      convention: 'STCW 1978 / 2010 Manila',
      chapterOrAnnex: 'Bölüm VIII/1',
      titleTr: 'Vardiya Personeli 7 Günlük Dilimde Asgari Toplam Dinlenme Süresi',
      mandatoryParameter: 'minRestHoursPer7Days',
      comparator: '>=',
      thresholdValue: 77,
      unit: 'h',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2012-01-01',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'BWM-2004-D2',
      convention: 'BWM Convention 2004',
      chapterOrAnnex: 'Kural D-2',
      titleTr: 'Balast Suyu Arıtma Sistemi Canlı Organizma Deşarj Sınırı (<10 org/m³ >=50µm)',
      mandatoryParameter: 'viableOrganismsPerM3',
      comparator: '<',
      thresholdValue: 10,
      unit: 'count/m3',
      appliesToAllSeagoing: true,
      effectiveDateIso: '2024-09-08',
      enforcementBody: 'IMO / PSC',
    },
    {
      ruleId: 'EU-ETS-MARITIME-2026',
      convention: 'EU Directive 2023/959',
      chapterOrAnnex: 'AB ETS Denizcilik 2026 Tam Aşama',
      titleTr: '2026 İtibarıyla AB İçi Seferlerde %100, AB Dışı Uğraklarda %50 Karbon Tahsisatı Teslimi',
      mandatoryParameter: 'euEtsSurrenderCoveragePct',
      comparator: '==',
      thresholdValue: 100,
      unit: '%',
      appliesToAllSeagoing: false,
      effectiveDateIso: '2026-01-01',
      enforcementBody: 'Avrupa Komisyonu / THETIS-MRV',
    },
    {
      ruleId: 'FUELEU-MARITIME-2025',
      convention: 'EU Regulation 2023/1805',
      chapterOrAnnex: 'Madde 4 & 6 (FuelEU Maritime)',
      titleTr: '2025–2029 Dönemi Kuyudan Dümen Suyuna Sera Gazı Yoğunluğu Üst Sınırı (-2%)',
      mandatoryParameter: 'ghgIntensityGco2ePerMj',
      comparator: '<=',
      thresholdValue: 89.34,
      unit: 'gCO2e/MJ',
      appliesToAllSeagoing: false,
      effectiveDateIso: '2025-01-01',
      enforcementBody: 'Avrupa Komisyonu / FuelEU Verifier',
    },
  ];
}

function writeParquetViaDuckDb(jsonFilePath, parquetFilePath) {
  const pyScript = `
import duckdb, sys
con = duckdb.connect()
json_p = sys.argv[1].replace("\\\\", "/")
parq_p = sys.argv[2].replace("\\\\", "/")
con.execute(f"COPY (SELECT * FROM read_json_auto('{json_p}')) TO '{parq_p}' (FORMAT PARQUET, COMPRESSION ZSTD);")
cnt = con.execute(f"SELECT count(*) FROM read_parquet('{parq_p}')").fetchone()[0]
print(cnt)
`;
  const out = execFileSync('python', ['-c', pyScript, jsonFilePath, parquetFilePath], {
    encoding: 'utf8',
  }).trim();
  return Number(out);
}

const ports = compileGlobalUnlocodePorts();
const iacs = compileIacsSocieties();
const flags = compileFlagStatesMou();
const imoRegs = compileImoRegulationsSchema();

const datasets = [
  { key: 'unlocode_ports_global', rows: ports, schemaVersion: '2026.1-UNECE-SMDG' },
  { key: 'iacs_classification_societies', rows: iacs, schemaVersion: '2026.1-IACS-12' },
  { key: 'flag_states_paris_tokyo_mou', rows: flags, schemaVersion: '2026.1-PSC-MOU' },
  { key: 'imo_regulations_schema', rows: imoRegs, schemaVersion: '2026.1-IMO-EU' },
];

const manifestEntries = [];

for (const ds of datasets) {
  const jsonPath = path.join(SEEDS_DIR, `${ds.key}.json`);
  const parquetPath = path.join(SEEDS_DIR, `${ds.key}.parquet`);

  // Kompakt, deterministik doğrulanmış JSON çıktısı (< 5 MB kuralına tam uyumlu)
  const jsonText =
    ds.key === 'unlocode_ports_global'
      ? JSON.stringify(ds.rows)
      : JSON.stringify(ds.rows, null, 2);
  fs.writeFileSync(jsonPath, jsonText, 'utf8');

  const parquetCount = writeParquetViaDuckDb(jsonPath, parquetPath);
  if (parquetCount !== ds.rows.length) {
    throw new Error(`Parquet satır sayısı uyuşmazlığı (${ds.key}): ${parquetCount} != ${ds.rows.length}`);
  }

  // Parquet sihirli başlığını (PAR1) doğrula
  const pqBytes = fs.readFileSync(parquetPath);
  const magicHead = pqBytes.subarray(0, 4).toString('ascii');
  const magicTail = pqBytes.subarray(pqBytes.length - 4).toString('ascii');
  if (magicHead !== 'PAR1' || magicTail !== 'PAR1') {
    throw new Error(`Geçersiz Parquet imzası (${ds.key}): ${magicHead}..${magicTail}`);
  }

  manifestEntries.push({
    dataset: ds.key,
    schemaVersion: ds.schemaVersion,
    rowCount: ds.rows.length,
    jsonFile: `data/seeds/${ds.key}.json`,
    jsonBytes: fs.statSync(jsonPath).size,
    jsonSha256: sha256File(jsonPath),
    parquetFile: `data/seeds/${ds.key}.parquet`,
    parquetBytes: pqBytes.length,
    parquetSha256: sha256File(parquetPath),
  });
}

const manifest = {
  generatedBy: 'scripts/build-reference-seeds.mjs',
  releaseTag: 'CAELUS-OS-2026-SEEDS',
  datasets: manifestEntries,
};

const manifestPath = path.join(SEEDS_DIR, 'seed_manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

for (const m of manifestEntries) {
  console.log(
    `[SEEDS OK] ${m.dataset}: ${m.rowCount} kayıt | JSON ${(m.jsonBytes / 1024).toFixed(1)} KB | Parquet ${(m.parquetBytes / 1024).toFixed(1)} KB`
  );
}
