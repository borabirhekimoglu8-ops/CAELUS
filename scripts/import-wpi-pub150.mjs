#!/usr/bin/env node
/**
 * Imports NGA World Port Index (Pub 150, public domain U.S. government data) from the
 * official NGA ArcGIS FeatureServer and matches ports to CAELUS's UN/LOCODE index
 * (`public/data/ports_index.json`), emitting a compact build-time JSON keyed by UN/LOCODE.
 *
 * Output: `public/data/wpi_pub150_by_unlocode.json`
 *
 * Depth band codes (NGA Pub 150 standard):
 *   A: > 23.2 m (> 76 ft), B: 21.6–23.2 m, C: 20.1–21.3 m, D: 18.6–19.8 m,
 *   E: 17.1–18.3 m, F: 15.5–16.8 m, G: 14.0–15.2 m, H: 12.5–13.7 m,
 *   J: 11.0–12.2 m, K: 9.4–10.7 m, L: 7.9–9.1 m, M: 6.4–7.6 m,
 *   N: 4.9–6.1 m, O: 3.4–4.6 m, P: 1.8–3.0 m, Q: 0–1.5 m.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WPI_QUERY_URL =
  'https://services.arcgis.com/hRUr1F8lE8Jq2uJo/arcgis/rest/services/World_Port_Index/FeatureServer/0/query';
const OUT_PATH = path.join(ROOT, 'public', 'data', 'wpi_pub150_by_unlocode.json');
const PORTS_INDEX_PATH = path.join(ROOT, 'public', 'data', 'ports_index.json');

const DEPTH_BAND_METERS = {
  A: '> 23.2 m',
  B: '21.6–23.2 m',
  C: '20.1–21.3 m',
  D: '18.6–19.8 m',
  E: '17.1–18.3 m',
  F: '15.5–16.8 m',
  G: '14.0–15.2 m',
  H: '12.5–13.7 m',
  J: '11.0–12.2 m',
  K: '9.4–10.7 m',
  L: '7.9–9.1 m',
  M: '6.4–7.6 m',
  N: '4.9–6.1 m',
  O: '3.4–4.6 m',
  P: '1.8–3.0 m',
  Q: '0–1.5 m',
};

const HARBOR_TYPE_LABELS = {
  CB: 'Coastal Breakwater',
  CN: 'Coastal Natural',
  CT: 'Coastal Tide Gate',
  LC: 'Lake or Canal',
  OR: 'Open Roadstead',
  RB: 'River Basin',
  RN: 'River Natural',
  RT: 'River Tide Gate',
  TH: 'Typhoon Harbor',
};

const MAX_VESSEL_LABELS = {
  L: '> 500 ft (> 152 m LOA)',
  M: '<= 500 ft (<= 152 m LOA)',
};

const HARBOR_SIZE_LABELS = {
  L: 'Large',
  M: 'Medium',
  S: 'Small',
  V: 'Very Small',
};

function normName(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(port of|porto di|puerto de|port|harbor|harbour|limani|liman)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function haversineNm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 3440.065 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toBoolFlag(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'Y') return true;
  if (s === 'N') return false;
  return null;
}

function decodeBand(code) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!c || !DEPTH_BAND_METERS[c]) return null;
  return { code: c, rangeM: DEPTH_BAND_METERS[c] };
}

async function fetchAllWpiFeatures() {
  const fields = [
    'INDEX_NO',
    'PORT_NAME',
    'COUNTRY',
    'LATITUDE',
    'LONGITUDE',
    'HARBORSIZE',
    'HARBORTYPE',
    'SHELTER',
    'CHAN_DEPTH',
    'ANCH_DEPTH',
    'CARGODEPTH',
    'OIL_DEPTH',
    'TIDE_RANGE',
    'MAX_VESSEL',
    'PILOT_REQD',
    'PILOTAVAIL',
    'PILOTADVSD',
    'TUGSALVAGE',
    'TUG_ASSIST',
    'DRYDOCK',
    'REPAIRCODE',
  ].join(',');

  const features = [];
  let offset = 0;
  const pageSize = 2000;
  while (true) {
    const url =
      `${WPI_QUERY_URL}?where=1%3D1&outFields=${encodeURIComponent(fields)}` +
      `&returnGeometry=false&resultOffset=${offset}&resultRecordCount=${pageSize}&f=json`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`WPI query failed with HTTP ${resp.status}`);
    const data = await resp.json();
    const batch = Array.isArray(data.features) ? data.features : [];
    for (const f of batch) {
      if (f?.attributes) features.push(f.attributes);
    }
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return features;
}

export function matchWpiRecordsToPorts(wpiRows, portsIndex) {
  const byCountry = new Map();
  for (const p of portsIndex) {
    const iso2 = String(p.country || p.unlocode?.slice(0, 2) || '').toUpperCase();
    if (!iso2 || !p.unlocode) continue;
    const list = byCountry.get(iso2) ?? [];
    list.push({
      unlocode: p.unlocode.toUpperCase(),
      name: p.name || '',
      norm: normName(p.name),
      lat: Number(p.lat),
      lon: Number(p.lon),
    });
    byCountry.set(iso2, list);
  }

  const matched = {};
  let exactNameMatches = 0;
  let proximityMatches = 0;

  for (const row of wpiRows) {
    const iso2 = String(row.COUNTRY || '').trim().toUpperCase();
    const lat = Number(row.LATITUDE);
    const lon = Number(row.LONGITUDE);
    if (!iso2 || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const candidates = byCountry.get(iso2);
    if (!candidates || candidates.length === 0) continue;

    const wpiNorm = normName(row.PORT_NAME);
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;
    let matchKind = 'none';

    for (const c of candidates) {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
      const distNm = haversineNm(lat, lon, c.lat, c.lon);
      if (distNm > 55) continue;

      const exactName = wpiNorm.length >= 3 && c.norm === wpiNorm;
      const partialName =
        wpiNorm.length >= 4 &&
        c.norm.length >= 4 &&
        (c.norm.includes(wpiNorm) || wpiNorm.includes(c.norm));

      if (exactName && distNm <= 50) {
        const score = distNm * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = c;
          matchKind = 'exact';
        }
      } else if (partialName && distNm <= 25) {
        const score = 10 + distNm;
        if (score < bestScore) {
          bestScore = score;
          best = c;
          matchKind = 'partial';
        }
      } else if (distNm <= 8) {
        const score = 35 + distNm * 4;
        if (score < bestScore) {
          bestScore = score;
          best = c;
          matchKind = 'proximity';
        }
      }
    }

    if (!best) continue;
    if (matchKind === 'exact' || matchKind === 'partial') exactNameMatches += 1;
    else proximityMatches += 1;

    const existing = matched[best.unlocode];
    // Keep the closest WPI record if two WPI sub-harbors map to one UN/LOCODE
    if (existing && existing._score <= bestScore) continue;

    const hTypeCode = String(row.HARBORTYPE || '').trim().toUpperCase();
    const hSizeCode = String(row.HARBORSIZE || '').trim().toUpperCase();
    const maxVCode = String(row.MAX_VESSEL || '').trim().toUpperCase();
    const tideNum = Number(row.TIDE_RANGE);

    matched[best.unlocode] = {
      _score: bestScore,
      indexNo: Number(row.INDEX_NO),
      wpiName: String(row.PORT_NAME || '').trim(),
      country: iso2,
      harborSize: HARBOR_SIZE_LABELS[hSizeCode] ?? (hSizeCode || null),
      harborType: HARBOR_TYPE_LABELS[hTypeCode] ?? (hTypeCode || null),
      maxVesselSize: MAX_VESSEL_LABELS[maxVCode] ?? (maxVCode || null),
      channelDepth: decodeBand(row.CHAN_DEPTH),
      anchorageDepth: decodeBand(row.ANCH_DEPTH),
      cargoPierDepth: decodeBand(row.CARGODEPTH),
      oilTerminalDepth: decodeBand(row.OIL_DEPTH),
      tideRangeM: Number.isFinite(tideNum) && tideNum >= 0 ? Number((tideNum * 0.3048).toFixed(1)) : null,
      pilotageCompulsory: toBoolFlag(row.PILOT_REQD),
      pilotageAvailable: toBoolFlag(row.PILOTAVAIL),
      pilotageAdvised: toBoolFlag(row.PILOTADVSD),
      tugAssist: toBoolFlag(row.TUG_ASSIST),
      tugSalvage: toBoolFlag(row.TUGSALVAGE),
    };
  }

  // Strip internal _score before serializing
  const ports = {};
  for (const code of Object.keys(matched).sort()) {
    const { _score: _unused, ...entry } = matched[code];
    ports[code] = entry;
  }

  const matchedCount = Object.keys(ports).length;
  return {
    ports,
    stats: {
      wpiTotalCount: wpiRows.length,
      portsIndexCount: portsIndex.length,
      matchedUnlocodeCount: matchedCount,
      wpiMatchRatePct: Number(((matchedCount / Math.max(1, wpiRows.length)) * 100).toFixed(1)),
      exactOrPartialNameMatches: exactNameMatches,
      proximityMatches,
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rawPorts = JSON.parse(fs.readFileSync(PORTS_INDEX_PATH, 'utf8'));
  const portsIndex = Array.isArray(rawPorts) ? rawPorts : rawPorts.ports || [];
  const wpiRows = await fetchAllWpiFeatures();
  const { ports, stats } = matchWpiRecordsToPorts(wpiRows, portsIndex);

  const output = {
    source: 'WPI (NGA Pub 150)',
    sourceUrl: 'https://msi.nga.mil/Publications/WPI',
    featureServerUrl:
      'https://services.arcgis.com/hRUr1F8lE8Jq2uJo/arcgis/rest/services/World_Port_Index/FeatureServer/0',
    licence: 'Public Domain (U.S. Government — National Geospatial-Intelligence Agency)',
    editionDate: '2019-06-01',
    importedAtUtc: new Date().toISOString(),
    stats,
    ports,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(output), 'utf8');
  console.log('[import-wpi-pub150] Wrote', OUT_PATH, JSON.stringify(stats));
}
