#!/usr/bin/env node
/**
 * Deterministic UNECE UN/LOCODE importer for `public/data/ports_index.json`.
 *
 * Reads the official UNECE UN/LOCODE release (default: `2025-1`, released `2026-03-22`,
 * CC BY 4.0 per https://unlocode.unece.org/publications/) either from a local CSV/directory/ZIP
 * (`--input <path>`) or from UNECE's official GitLab REST API (`--fetch-unece`), and ADDS
 * missing seaport entries (`Function` contains `1`) without ever dropping or altering any
 * existing entry in `public/data/ports_index.json`. Entries it added earlier carry `coordSource`
 * and are worked out again on every run.
 *
 * Coordinate resolution priority (zero hand-typed coordinates):
 *   1. Official UNECE UN/LOCODE `Coordinates` column (`DDMM[N/S] DDDMM[E/W]`).
 *   2. Official NGA World Port Index (Pub 150, U.S. Government Public Domain) matched
 *      deterministically by identical ISO-2 country + normalized port name (`--fetch-wpi`).
 *      A UNECE name "X/Y" is X in the port area of Y: only X may place it. One index port
 *      places one entry.
 *   3. Installed `searoute-ts/ports` (MIT) exact 5-character UN/LOCODE lookup.
 *   (2) and (3) must also agree with the row's UN/LOCODE subdivision: Charleston in West Virginia
 *   is not Charleston in South Carolina. Positions that (3) gives to several codes are not used.
 *   Ports without verified coordinates are left out.
 *
 * Usage:
 *   node scripts/update-ports-unlocode.mjs --fetch-unece --fetch-wpi [--dry-run]
 *   node scripts/update-ports-unlocode.mjs --input path/to/unlocode-2025-1.zip --fetch-wpi
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const UNECE_DEFAULT_RELEASE = '2025-1';
export const UNECE_DEFAULT_RELEASE_DATE = '2026-03-22';
export const UNECE_DEFAULT_COMMIT = '64cd56ea91a6164bb96114a36bd2b463ea2e141f';
export const UNECE_PUBLICATIONS_URL = 'https://unlocode.unece.org/publications/';
export const UNECE_GITLAB_API_BASE =
  'https://opensource.unicc.org/api/v4/projects/un%2Funece%2Funcefact%2Fvocab-locode';
export const NGA_WPI_QUERY_URL =
  'https://services.arcgis.com/hRUr1F8lE8Jq2uJo/arcgis/rest/services/World_Port_Index/FeatureServer/0/query';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORTS_INDEX = path.join(ROOT, 'public', 'data', 'ports_index.json');

export function splitCsvRow(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else if (ch !== '\r' && ch !== '\n') {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseUnlocodeCoordToken(tok, isLat) {
  const minLen = isLat ? 4 : 5;
  if (!tok || tok.length < minLen) return null;
  const hemi = tok[tok.length - 1].toUpperCase();
  const numeric = tok.slice(0, -1);
  if (!/^\d+$/.test(numeric)) return null;
  const degDigits = isLat ? 2 : 3;
  if (numeric.length !== degDigits + 2) return null;
  const deg = Number(numeric.slice(0, degDigits));
  const min = Number(numeric.slice(degDigits));
  if (!Number.isFinite(deg) || !Number.isFinite(min) || min >= 60) return null;
  const val = deg + min / 60;
  if (isLat && (hemi === 'N' || hemi === 'S')) {
    return Number((hemi === 'N' ? val : -val).toFixed(4));
  }
  if (!isLat && (hemi === 'E' || hemi === 'W')) {
    return Number((hemi === 'E' ? val : -val).toFixed(4));
  }
  return null;
}

export function isValidCoord(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (lat === 0 && lon === 0) return false;
  return true;
}

export function parseUnlocodeCoords(raw) {
  if (!raw) return null;
  const parts = String(raw).trim().split(/\s+/);
  if (parts.length < 2) return null;
  const lat = parseUnlocodeCoordToken(parts[0], true);
  const lon = parseUnlocodeCoordToken(parts[1], false);
  if (lat === null || lon === null || !isValidCoord(lat, lon)) return null;
  return { lat, lon };
}

const FUNCTION_CODE_RE = /^[0-7B-]{8}$/;

/**
 * Parses UNECE UN/LOCODE CSV text (standard 12-column Recommendation 16 layout, with or without header)
 * into deduplicated canonical seaport records (`Function` includes `1`).
 */
export function parseUnlocodeCsv(csvText) {
  const byCode = new Map();
  const lines = String(csvText || '').split(/\r?\n/);

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = splitCsvRow(line);
    if (cols.length < 11) continue;

    const change = (cols[0] || '').trim();
    const country = (cols[1] || '').trim().toUpperCase();
    const location = (cols[2] || '').trim().toUpperCase();
    const name = (cols[3] || '').trim();
    const nameWoDiacritics = (cols[4] || '').trim();
    const subdivision = (cols[5] || '').trim().toUpperCase();
    const col6 = (cols[6] || '').trim();
    const col7 = (cols[7] || '').trim();
    // Official UNECE Recommendation 16 CSV places Function in col[6] and Status in col[7];
    // also tolerate CSVs that swap Status/Function columns.
    const functionCode = FUNCTION_CODE_RE.test(col6) ? col6 : FUNCTION_CODE_RE.test(col7) ? col7 : '';
    const status = (FUNCTION_CODE_RE.test(col6) ? col7 : col6).toUpperCase();
    const coordsRaw = (cols[10] || '').trim();

    // Skip header lines, invalid codes, deleted entries, and cross-reference alias lines.
    if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z0-9]{3}$/.test(location)) continue;
    if (change === 'X' || change === '=' || status === 'XX') continue;
    // Only maritime seaports (UN/LOCODE Rec 16 Function code 1).
    if (!functionCode.includes('1')) continue;

    const unlocode = `${country}${location}`;
    const coords = parseUnlocodeCoords(coordsRaw);
    const displayName = name || nameWoDiacritics || unlocode;
    const isCanonical = change !== '#';

    const candidate = {
      unlocode,
      name: displayName,
      nameWoDiacritics: nameWoDiacritics || displayName,
      country,
      subdivision,
      functionCode,
      status,
      coords,
      isCanonical,
    };

    const prev = byCode.get(unlocode);
    if (!prev) {
      byCode.set(unlocode, candidate);
    } else if (
      (!prev.isCanonical && candidate.isCanonical) ||
      (prev.isCanonical === candidate.isCanonical && !prev.coords && candidate.coords)
    ) {
      byCode.set(unlocode, {
        ...candidate,
        coords: candidate.coords ?? prev.coords,
      });
    } else if (!prev.coords && candidate.coords) {
      byCode.set(unlocode, { ...prev, coords: candidate.coords });
    }
  }

  return Array.from(byCode.values()).sort((a, b) => (a.unlocode < b.unlocode ? -1 : a.unlocode > b.unlocode ? 1 : 0));
}

/** UNECE writes "X/Y" for a place X in the port area of Y; Y says nothing exact about where X lies. */
const ownName = (name) => String(name || '').split('/')[0].trim();
const areaName = (name) => String(name || '').split('/').slice(1).join('/').trim();
const foldName = (name) =>
  String(name || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const nameKey = (country, name) => `${country}:${foldName(ownName(name).replace(/\([^)]*\)/g, ' '))}`;

/**
 * What the whole UNECE list (towns and airports too) says about its places: where each subdivision
 * lies, so that no other source of state borders is needed, and which names stand for several places.
 */
export function readGazetteer(csvText) {
  const places = new Map();
  const codesByName = new Map();
  for (const line of String(csvText || '').split(/\r?\n/)) {
    const cols = splitCsvRow(line);
    if (cols.length < 11 || cols[0] === 'X' || cols[0] === '=') continue;
    const country = (cols[1] || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z0-9]{3}$/i.test(cols[2] || '')) continue;
    const key = nameKey(country, cols[4] || cols[3]);
    codesByName.set(key, (codesByName.get(key) ?? new Set()).add(cols[2].toUpperCase()));
    const subdivision = (cols[5] || '').toUpperCase();
    const coords = parseUnlocodeCoords(cols[10]);
    if (!subdivision || !coords) continue;
    const list = places.get(country);
    if (list) list.push({ subdivision, ...coords });
    else places.set(country, [{ subdivision, ...coords }]);
  }
  return { places, codesByName };
}

/** A place of the row's own subdivision this near is enough, also where another one is nearer (borders). */
const SAME_SUBDIVISION_KM = 60;
/** The same for a name no other place of the country bears: small subdivisions have few places on the list. */
const ONLY_ONE_OF_THE_NAME_KM = 150;

/**
 * Whether a position found by name can be the row's: it must lie in the row's subdivision. Where the
 * row or the list names no subdivision, nothing speaks against it.
 */
export function fitsGazetteer(row, lat, lon, gazetteer) {
  if (!gazetteer) return true;
  const namesakes = (gazetteer.codesByName.get(nameKey(row.country, row.nameWoDiacritics || row.name))?.size ?? 1) > 1;
  let own = Infinity;
  let other = Infinity;
  for (const p of (row.subdivision && gazetteer.places.get(row.country)) || []) {
    const km = haversineKm(lat, lon, p.lat, p.lon);
    if (p.subdivision === row.subdivision) own = Math.min(own, km);
    else other = Math.min(other, km);
  }
  if (own === Infinity) return true;
  return own <= (namesakes ? SAME_SUBDIVISION_KM : ONLY_ONE_OF_THE_NAME_KM) || own <= other;
}

function cleanPortToken(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/\bjabal\b/g, 'jebel')
    .replace(/\bshiva\b/g, 'sheva')
    .replace(/\bdubayy\b/g, 'dubai')
    .replace(/\bkhawr\b/g, 'khor')
    .replace(/\b(port of|porto di|puerto de|mina|harbor|harbour|oil terminal|terminal|limani|liman)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function portNameCandidates(raw) {
  const out = new Set();
  const text = String(raw || '').trim();
  if (!text) return out;

  const add = (value) => {
    const c = cleanPortToken(value);
    if (c.length >= 3) out.add(c);
    const withoutPortWord = c.replace(/\bport\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (withoutPortWord.length >= 3) out.add(withoutPortWord);
  };

  add(text);
  // Split parenthetical alternate names, e.g. "BUR SAID (PORT SAID)" or "Nhava Sheva (Jawaharlal Nehru)".
  const outsideParens = text.replace(/\([^)]*\)/g, ' ');
  add(outsideParens);
  for (const m of text.matchAll(/\(([^)]+)\)/g)) {
    add(m[1]);
  }
  // The World Port Index separates two names of one port with a slash, e.g. "JABAL AZ ZANNAH/RUWAYS".
  if (text.includes('/')) {
    for (const part of text.split('/')) add(part);
  }
  return out;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function haversineNm(lat1, lon1, lat2, lon2) {
  return haversineKm(lat1, lon1, lat2, lon2) / 1.852;
}

/** Sovereign states with overseas territories > 5,000 km from mainland ports. */
const OVERSEAS_TERRITORY_COUNTRIES = new Set(['FR', 'GB', 'NL', 'NO', 'US', 'AU', 'NZ', 'DK', 'PT', 'ES', 'RU']);

/**
 * Geographic sanity check against known same-country ports: rejects obvious lat/lon swaps
 * and extreme coordinate typos (e.g. a Japanese port placed in Europe) while preserving
 * valid distant islands and overseas territories.
 */
export function isPlausibleForCountry(country, lat, lon, peersByCountry) {
  const peers = peersByCountry?.get(country);
  if (!peers || peers.length < 2) return true;
  let minKm = Infinity;
  let minSwapKm = Infinity;
  for (const q of peers) {
    const d = haversineKm(lat, lon, q.lat, q.lon);
    if (d < minKm) minKm = d;
    if (Math.abs(lon) <= 90) {
      const ds = haversineKm(lon, lat, q.lat, q.lon);
      if (ds < minSwapKm) minSwapKm = ds;
    }
  }
  if (minKm > 1000 && minSwapKm < 250) return false;
  if (minKm > 5000 && !OVERSEAS_TERRITORY_COUNTRIES.has(country)) return false;
  return true;
}

/**
 * Audited UN/LOCODE -> NGA World Port Index (Pub 150, U.S. Gov Public Domain) `INDEX_NO`
 * crosswalk for real seaports whose official NGA WPI feature cannot be matched automatically
 * solely due to documented upstream UNECE CSV errata or naming conventions.
 * ZERO coordinates are hardcoded here: coordinates are resolved live from the matching
 * same-country NGA WPI feature by `INDEX_NO` and verified with `isPlausibleForCountry`.
 */
export const VERIFIED_WPI_INDEX_BY_UNLOCODE = Object.freeze({
  // UNECE `AR.csv` codes San Lorenzo with landlocked subdivision `L` (La Pampa) instead of `S` (Santa Fe).
  ARSLO: 13610,
  // Kimberley `WA` coast is sparser than nearby `NT` across the WA/NT border while namesake `AUWYD` (NSW) is 3,250 km away.
  AUWYN: 54660,
  // UNECE `IN.csv` has a single coordinated `AN` row (`INSKK` Sikkim, Himalayas) that misplaces the `AN` gazetteer by 1,791 km.
  INIXZ: 49720,
  // UNECE lists the BVI capital as "Road Town, Tortola"; NGA WPI's sole `VG` harbor is "ROAD HARBOR" (#11350).
  VGRAD: 11350,
});

export function indexWpiFeaturesByCountry(wpiFeatures) {
  const byCountry = new Map();
  for (const f of wpiFeatures || []) {
    const country = String(f?.country ?? f?.COUNTRY ?? '').trim().toUpperCase();
    const name = String(f?.portName ?? f?.PORT_NAME ?? '').trim();
    const lat = Number(f?.lat ?? f?.LATITUDE);
    const lon = Number(f?.lon ?? f?.LONGITUDE);
    if (!/^[A-Z]{2}$/.test(country) || !name || !isValidCoord(lat, lon)) continue;
    // Japanese NGA WPI port names commonly append `KO` (港 = port/harbor, e.g. CHIBA KO, KISARAZU KO, KINUURA KO).
    const jpKoCandidates =
      country === 'JP' && /\s+ko$/i.test(name)
        ? portNameCandidates(name.replace(/\s+ko$/i, '').trim())
        : new Set();
    const entry = {
      indexNo: Number(f?.indexNo ?? f?.INDEX_NO ?? 0) || null,
      portName: name,
      country,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      candidates: portNameCandidates(name),
      jpKoCandidates,
    };
    const bucket = byCountry.get(country);
    if (bucket) bucket.push(entry);
    else byCountry.set(country, [entry]);
  }
  return byCountry;
}

/**
 * Deterministically matches a UNECE row to an NGA World Port Index (Pub 150) feature
 * within the exact same ISO-2 country. Rejects ambiguous multi-location matches (> 5 NM apart).
 */
export function matchWpiFeature(row, wpiByCountry) {
  const bucket = wpiByCountry?.get(row.country);
  if (!bucket || bucket.length === 0) return null;

  const rowNames = new Set([
    ...portNameCandidates(ownName(row.name)),
    ...portNameCandidates(ownName(row.nameWoDiacritics)),
  ]);
  if (rowNames.size === 0) return null;

  const collectMatches = (key) => {
    const hits = [];
    for (const feat of bucket) {
      const candSet = feat[key];
      if (!candSet || candSet.size === 0) continue;
      for (const tok of rowNames) {
        if (candSet.has(tok)) {
          hits.push(feat);
          break;
        }
      }
    }
    return hits;
  };

  let exactMatches = collectMatches('candidates');
  if (exactMatches.length === 0 && row.country === 'JP') {
    exactMatches = collectMatches('jpKoCandidates');
  }
  if (exactMatches.length === 0) return null;
  // Allow multiple WPI features only if they describe the exact same port basin (<= 5 NM apart).
  const first = exactMatches[0];
  const allSameBasin = exactMatches.every((m) => haversineNm(first.lat, first.lon, m.lat, m.lon) <= 5);
  if (!allSameBasin) return null;
  return { lat: first.lat, lon: first.lon, indexNo: first.indexNo };
}

function matchVerifiedWpiByIndex(row, wpiByCountry) {
  const indexNo = VERIFIED_WPI_INDEX_BY_UNLOCODE[row.unlocode];
  if (!indexNo) return null;
  const bucket = wpiByCountry?.get(row.country);
  if (!bucket || bucket.length === 0) return null;
  const feat = bucket.find((f) => f.indexNo === indexNo);
  if (!feat) return null;
  return { lat: feat.lat, lon: feat.lon, indexNo: feat.indexNo };
}

/** The names the index itself writes for a port: "PUERTO SUCRE (CUMANA)" is both of them. */
const writtenNames = (portName, country) => {
  const variants = [portName, portName.replace(/\([^)]*\)/g, ' '), ...portName.split(/[()/]/)];
  if (country === 'JP' && /\s+ko$/i.test(portName)) {
    variants.push(portName.replace(/\s+ko$/i, '').trim());
  }
  return new Set(variants.map(foldName).filter(Boolean));
};

/**
 * One index port places one entry. When several rows ask for the same one, it goes to those whose
 * name the index writes for it; when that does not settle it, to none of them.
 */
function claimWpiFeatures(rows, wpiByCountry, accepts, acceptsVerified) {
  const claims = new Map();
  for (const row of rows) {
    const verified = matchVerifiedWpiByIndex(row, wpiByCountry);
    const wpi = verified && acceptsVerified(row, verified) ? verified : matchWpiFeature(row, wpiByCountry);
    if (!wpi) continue;
    if (!verified && !accepts(row, wpi)) continue;
    const key = `${wpi.lat},${wpi.lon}`;
    const written =
      Boolean(verified) ||
      wpiByCountry
        .get(row.country)
        .some(
          (f) =>
            f.lat === wpi.lat &&
            f.lon === wpi.lon &&
            writtenNames(f.portName, f.country).has(foldName(ownName(row.nameWoDiacritics || row.name)))
        );
    const claim = { row, wpi, written };
    const had = claims.get(key);
    if (had) had.push(claim);
    else claims.set(key, [claim]);
  }
  const placed = new Map();
  for (const claim of claims.values()) {
    for (const c of claim.length === 1 ? claim : claim.filter((x) => x.written)) placed.set(c.row.unlocode, c.wpi);
  }
  return placed;
}

/** Farther than this from the port it belongs to, or from its namesake in the index, a position is a mix-up. */
const PORT_AREA_KM = 100;

/**
 * searoute-ts took its positions from a geocoder. One that several codes share is the middle of a
 * town or a country the geocoder fell back to, not the port's own.
 */
function ownSearoutePositions(searoutePorts) {
  const codesAt = new Map();
  for (const [code, port] of Object.entries(searoutePorts ?? {})) {
    const at = String(port.coordinates || port.coords);
    codesAt.set(at, [...(codesAt.get(at) ?? []), code]);
  }
  return new Set([...codesAt.values()].filter((codes) => codes.length === 1).flat());
}

/**
 * Pure merge: preserves every existing entry in `existingIndex.ports` identically (zero dropped,
 * zero altered) and adds missing UNECE seaport entries that have verified coordinates. Entries with a
 * `coordSource` were added by an earlier run; they are worked out anew.
 */
export function mergeUnlocodePorts({
  existingIndex,
  unlocodeRows,
  wpiFeatures = [],
  searoutePorts = null,
  gazetteer = null,
  onlyCodes = null,
  meta = {},
}) {
  const existingPorts = Array.isArray(existingIndex?.ports) ? existingIndex.ports : [];
  const preserved = existingPorts.filter((p) => !p.coordSource);
  const existingCodes = new Set(preserved.map((p) => p.unlocode));
  const wpiByCountry = indexWpiFeaturesByCountry(wpiFeatures);
  const peersByCountry = new Map();
  for (const p of preserved) {
    const arr = peersByCountry.get(p.country);
    if (arr) arr.push({ lat: p.lat, lon: p.lon });
    else peersByCountry.set(p.country, [{ lat: p.lat, lon: p.lon }]);
  }

  const added = [];
  const addedByCoordSource = { unece: 0, nga_wpi_pub150: 0, searoute_ts: 0 };
  let skippedNoCoords = 0;
  let skippedImplausibleCoords = 0;
  let skippedOtherPlace = 0;

  const missing = unlocodeRows.filter((row) => !existingCodes.has(row.unlocode) && (!onlyCodes || onlyCodes.has(row.unlocode)));
  const plausible = (row, at) => isPlausibleForCountry(row.country, at.lat, at.lon, peersByCountry);
  const wpiPlaced = claimWpiFeatures(
    missing.filter((row) => !(row.coords && isValidCoord(row.coords.lat, row.coords.lon) && plausible(row, row.coords))),
    wpiByCountry,
    (row, at) => {
      if (!plausible(row, at)) return false;
      return fitsGazetteer(row, at.lat, at.lon, gazetteer);
    },
    (row, at) => plausible(row, at)
  );
  const ownInSearoute = ownSearoutePositions(searoutePorts);
  /** The port area a row names, or the index port of its name, when either says where to look. */
  const nearWhatIsKnown = (row, at) => {
    const area = matchWpiFeature({ country: row.country, name: areaName(row.name), nameWoDiacritics: areaName(row.nameWoDiacritics) }, wpiByCountry);
    const namesake = matchWpiFeature(row, wpiByCountry);
    return [area, namesake].every((k) => !k || haversineKm(at.lat, at.lon, k.lat, k.lon) <= PORT_AREA_KM);
  };

  for (const row of missing) {
    if (existingCodes.has(row.unlocode)) continue;

    let coords = null;
    let coordSource = null;

    if (
      row.coords &&
      isValidCoord(row.coords.lat, row.coords.lon) &&
      isPlausibleForCountry(row.country, row.coords.lat, row.coords.lon, peersByCountry)
    ) {
      coords = row.coords;
      coordSource = 'unece';
    } else {
      const wpi = wpiPlaced.get(row.unlocode);
      if (wpi) {
        coords = { lat: wpi.lat, lon: wpi.lon };
        coordSource = 'nga_wpi_pub150';
      } else if (searoutePorts && ownInSearoute.has(row.unlocode)) {
        const raw = searoutePorts[row.unlocode].coordinates || searoutePorts[row.unlocode].coords;
        if (Array.isArray(raw) && raw.length >= 2) {
          const lon = Number(Number(raw[0]).toFixed(4));
          const lat = Number(Number(raw[1]).toFixed(4));
          if (isValidCoord(lat, lon)) {
            if (!fitsGazetteer(row, lat, lon, gazetteer) || !nearWhatIsKnown(row, { lat, lon })) {
              skippedOtherPlace += 1;
            } else if (isPlausibleForCountry(row.country, lat, lon, peersByCountry)) {
              coords = { lat, lon };
              coordSource = 'searoute_ts';
            } else {
              skippedImplausibleCoords += 1;
            }
          }
        }
      } else if (row.coords && isValidCoord(row.coords.lat, row.coords.lon)) {
        skippedImplausibleCoords += 1;
      }
    }

    if (!coords || !coordSource) {
      skippedNoCoords += 1;
      continue;
    }

    existingCodes.add(row.unlocode);
    addedByCoordSource[coordSource] += 1;
    added.push({
      unlocode: row.unlocode,
      name: row.name,
      country: row.country,
      lat: coords.lat,
      lon: coords.lon,
      functionCode: row.functionCode,
      coordSource,
    });
  }

  // Stable ASCII sort by unlocode preserves the exact relative order of existing entries.
  const mergedPorts = [...preserved, ...added].sort((a, b) =>
    a.unlocode < b.unlocode ? -1 : a.unlocode > b.unlocode ? 1 : 0
  );

  return {
    meta: {
      source: 'UNECE UN/LOCODE',
      sourceUrl: UNECE_PUBLICATIONS_URL,
      release: meta.release ?? UNECE_DEFAULT_RELEASE,
      releaseDate: meta.releaseDate ?? UNECE_DEFAULT_RELEASE_DATE,
      releaseCommit: meta.releaseCommit ?? UNECE_DEFAULT_COMMIT,
      licence: 'CC BY 4.0 (UN/CEFACT standards)',
      coordinateFallbacks: [
        {
          name: 'NGA World Port Index (Pub 150)',
          url: NGA_WPI_QUERY_URL.replace(/\/query$/, ''),
          licence: 'Public Domain (U.S. Government)',
        },
        {
          name: 'searoute-ts/ports',
          version: meta.searouteVersion ?? '2.3.1',
          licence: 'MIT',
        },
      ],
      existingPreserved: preserved.length,
      addedCount: added.length,
      addedByCoordSource,
      skippedNoCoords,
      skippedImplausibleCoords,
      skippedOtherPlace,
    },
    ports: mergedPorts,
    added,
  };
}

async function fetchWithRetry(url, init = {}, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      return res;
    } catch (err) {
      lastErr = err;
      if (i + 1 < attempts) {
        await new Promise((r) => setTimeout(r, 500 * 2 ** i));
      }
    }
  }
  throw lastErr;
}

async function fetchJson(url) {
  const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } });
  return res.json();
}

async function fetchText(url) {
  const res = await fetchWithRetry(url);
  return res.text();
}

export async function fetchUneceReleaseCsv(release = UNECE_DEFAULT_RELEASE) {
  const paths = [];
  let page = 1;
  for (;;) {
    const url = `${UNECE_GITLAB_API_BASE}/repository/tree?ref=${encodeURIComponent(release)}&path=locodes&per_page=100&page=${page}`;
    const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } });
    const entries = await res.json();
    if (!Array.isArray(entries) || entries.length === 0) break;
    for (const e of entries) {
      if (e?.type === 'blob' && typeof e.path === 'string' && e.path.endsWith('.csv')) {
        paths.push(e.path);
      }
    }
    const nextPage = Number(res.headers.get('x-next-page') || 0);
    if (!nextPage) break;
    page = nextPage;
  }
  paths.sort();

  const chunks = new Array(paths.length);
  const CONCURRENCY = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < paths.length) {
      const idx = cursor;
      cursor += 1;
      const filePath = paths[idx];
      const rawUrl = `${UNECE_GITLAB_API_BASE}/repository/files/${encodeURIComponent(filePath)}/raw?ref=${encodeURIComponent(release)}`;
      chunks[idx] = await fetchText(rawUrl);
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, paths.length) }, () => worker()));
  return chunks.join('\n');
}

export async function fetchAllNgaWpiFeatures() {
  const features = [];
  const pageSize = 1000;
  let offset = 0;
  for (;;) {
    const params = new URLSearchParams({
      where: '1=1',
      outFields: 'INDEX_NO,PORT_NAME,COUNTRY,LATITUDE,LONGITUDE',
      returnGeometry: 'false',
      resultOffset: String(offset),
      resultRecordCount: String(pageSize),
      f: 'json',
    });
    const data = await fetchJson(`${NGA_WPI_QUERY_URL}?${params.toString()}`);
    if (data.error) throw new Error(`NGA WPI error: ${data.error.message || JSON.stringify(data.error)}`);
    const batch = Array.isArray(data.features) ? data.features : [];
    for (const f of batch) {
      if (f?.attributes) features.push(f.attributes);
    }
    if (batch.length < pageSize && !data.exceededTransferLimit) break;
    offset += batch.length;
    if (batch.length === 0) break;
  }
  return features;
}

async function readLocalInputCsv(inputPath) {
  const resolved = path.resolve(inputPath);
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const files = fs
      .readdirSync(resolved)
      .filter((f) => f.toLowerCase().endsWith('.csv'))
      .sort();
    return files.map((f) => fs.readFileSync(path.join(resolved, f), 'utf8')).join('\n');
  }
  if (resolved.toLowerCase().endsWith('.zip')) {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(resolved));
    const names = Object.keys(zip.files)
      .filter((n) => !zip.files[n].dir && n.toLowerCase().endsWith('.csv'))
      .sort();
    const parts = [];
    for (const name of names) {
      parts.push(await zip.files[name].async('string'));
    }
    return parts.join('\n');
  }
  return fs.readFileSync(resolved, 'utf8');
}

function parseCliArgs(argv) {
  const arg = (flag, fallback = null) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  const onlyRaw = arg('--only');
  return {
    input: arg('--input'),
    fetchUnece: argv.includes('--fetch-unece'),
    fetchWpi: argv.includes('--fetch-wpi'),
    wpiJson: arg('--wpi-json'),
    useSearoute: !argv.includes('--no-searoute'),
    release: arg('--release', UNECE_DEFAULT_RELEASE),
    releaseDate: arg('--release-date', UNECE_DEFAULT_RELEASE_DATE),
    out: path.resolve(arg('--out', DEFAULT_PORTS_INDEX)),
    onlyCodes: onlyRaw
      ? new Set(
          onlyRaw
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean)
        )
      : null,
    dryRun: argv.includes('--dry-run'),
  };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.input && !opts.fetchUnece) {
    console.error('Usage: node scripts/update-ports-unlocode.mjs (--input <csv|dir|zip> | --fetch-unece) [--fetch-wpi] [--dry-run]');
    process.exit(2);
  }

  const existingIndex = JSON.parse(fs.readFileSync(opts.out, 'utf8'));
  const csv = opts.input ? await readLocalInputCsv(opts.input) : await fetchUneceReleaseCsv(opts.release);
  const unlocodeRows = parseUnlocodeCsv(csv);

  let wpiFeatures = [];
  if (opts.wpiJson) {
    wpiFeatures = JSON.parse(fs.readFileSync(path.resolve(opts.wpiJson), 'utf8'));
  } else if (opts.fetchWpi) {
    wpiFeatures = await fetchAllNgaWpiFeatures();
  }

  let searoutePorts = null;
  let searouteVersion = 'disabled';
  if (opts.useSearoute) {
    const mod = await import('searoute-ts/ports');
    searoutePorts = mod.PORTS;
    const pkgPath = path.join(ROOT, 'node_modules', 'searoute-ts', 'package.json');
    if (fs.existsSync(pkgPath)) {
      searouteVersion = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || 'unknown';
    }
  }

  const result = mergeUnlocodePorts({
    existingIndex,
    unlocodeRows,
    wpiFeatures,
    searoutePorts,
    gazetteer: readGazetteer(csv),
    onlyCodes: opts.onlyCodes,
    meta: {
      release: opts.release,
      releaseDate: opts.releaseDate,
      searouteVersion,
    },
  });

  console.log(
    JSON.stringify(
      {
        release: result.meta.release,
        releaseDate: result.meta.releaseDate,
        uneceSeaportRows: unlocodeRows.length,
        wpiFeaturesLoaded: wpiFeatures.length,
        existingPreserved: result.meta.existingPreserved,
        addedCount: result.meta.addedCount,
        totalPorts: result.ports.length,
        addedByCoordSource: result.meta.addedByCoordSource,
        skippedNoCoords: result.meta.skippedNoCoords,
        skippedImplausibleCoords: result.meta.skippedImplausibleCoords,
        skippedOtherPlace: result.meta.skippedOtherPlace,
        sampleAdded: result.added.slice(0, 10).map((p) => `${p.unlocode} (${p.name})`),
      },
      null,
      2
    )
  );

  if (!opts.dryRun) {
    const payload = JSON.stringify({ meta: result.meta, ports: result.ports });
    fs.writeFileSync(opts.out, payload, 'utf8');
    console.log(`Wrote ${opts.out} (${(Buffer.byteLength(payload, 'utf8') / 1024).toFixed(1)} KiB).`);
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
