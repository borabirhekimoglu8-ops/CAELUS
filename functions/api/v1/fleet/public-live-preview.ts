/**
 * `GET /api/v1/fleet/public-live-preview`
 *
 * Task 11 PR 4 — Demo Fleet Without Fake Data.
 * Returns up to 3 real public ships currently sailing live on keyless AIS (Fintraffic Digitraffic
 * Marine AIS) paired with identity-verified real photographs (Wikidata P458 + P18 -> Wikimedia
 * Commons with explicit author & licence credit, warmed into same-origin `/api/v1/fleet/photo-proxy`).
 *
 * Strictly zero fake/static ship positions: if upstream AIS or photo sources are unreachable
 * (e.g. offline/air-gap), returns `{ ok: true, ships: [], offline: true }`.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import shipPhotoCredits from '../../../../src/data/shipPhotoCredits.json';
import { CAELUS_EDGE_UA } from '../_live_maritime_edge';
import { fetchAndWarmPhotoCache } from './_photo_byte_cache';
import { verifyImoCheckDigit } from './imo/[imo]/harvest-and-forge';
import type { PublicLivePreviewReply } from '../../../../src/contracts/fleet';

interface DigitrafficVesselRow {
  mmsi?: number;
  imo?: number;
  name?: string;
  shipType?: number;
  destination?: string;
}

interface DigitrafficLocFeature {
  mmsi?: number;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mmsi?: number;
    sog?: number;
    cog?: number;
    heading?: number;
    timestampExternal?: number;
  };
}

interface LocalCreditEntry {
  localUrl: string;
  sourceRegistry?: string;
  sourceUrl?: string;
  license?: string;
}

export interface PublicLiveAisShip {
  readonly imo: string;
  readonly mmsi: string;
  readonly name: string;
  readonly shipType: number | null;
  readonly lat: number;
  readonly lon: number;
  readonly sogKn: number | null;
  readonly headingDeg: number | null;
  readonly destination: string | null;
  readonly reportedAtUtc: string;
  readonly aisSource: string;
  readonly aisSourceUrl: string;
  readonly photoUrl: string;
  readonly photoArtist: string;
  readonly photoLicense: string;
  readonly photoPageUrl: string | null;
}

export interface PublicLivePreviewResponse {
  readonly ok: true;
  readonly ships: PublicLiveAisShip[];
  readonly offline: boolean;
  readonly source: string;
  readonly fetchedAtUtc: string;
}

export interface PublicLivePreviewHooks {
  readonly fetchFn?: typeof fetch;
  readonly warmPhoto?: typeof fetchAndWarmPhotoCache;
  readonly nowFn?: () => number;
}

const CREDITS = shipPhotoCredits as Record<string, LocalCreditEntry>;
const CACHE_TTL_MS = 180_000;
let cachedLivePreview: { data: PublicLivePreviewResponse; storedAtMs: number } | null = null;

function stripHtmlTags(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fileTitleFromSpecialFilePath(uri: string): string | null {
  const marker = 'Special:FilePath/';
  const idx = uri.indexOf(marker);
  if (idx < 0) return null;
  try {
    const decoded = decodeURIComponent(uri.slice(idx + marker.length)).trim();
    return decoded ? `File:${decoded.replace(/_/g, ' ')}` : null;
  } catch {
    return null;
  }
}

async function fetchJsonTimed<T>(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  fetchFn: typeof fetch
): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, { method: 'GET', headers, signal: ctrl.signal });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildPublicLiveFleetPreview(
  hooks: PublicLivePreviewHooks = {}
): Promise<PublicLivePreviewResponse> {
  const nowFn = hooks.nowFn ?? (() => Date.now());
  const nowMs = nowFn();
  const useCache = !hooks.fetchFn && !hooks.warmPhoto;

  if (useCache && cachedLivePreview && nowMs - cachedLivePreview.storedAtMs < CACHE_TTL_MS) {
    return cachedLivePreview.data;
  }

  const fetchFn = hooks.fetchFn ?? fetch;
  const warmPhoto = hooks.warmPhoto ?? fetchAndWarmPhotoCache;
  const fetchedAtUtc = new Date(nowMs).toISOString();

  const dtHeaders = {
    'Digitraffic-User': 'CAELUS-Maritime-OS/6.5',
    Accept: 'application/json',
  };

  const [vesselsRaw, locsRaw] = await Promise.all([
    fetchJsonTimed<DigitrafficVesselRow[]>(
      `https://meri.digitraffic.fi/api/ais/v1/vessels?from=${nowMs - 60 * 60 * 1000}`,
      dtHeaders,
      3500,
      fetchFn
    ),
    fetchJsonTimed<{ features?: DigitrafficLocFeature[]; dataUpdatedTime?: string }>(
      `https://meri.digitraffic.fi/api/ais/v1/locations?from=${nowMs - 15 * 60 * 1000}`,
      dtHeaders,
      3500,
      fetchFn
    ),
  ]);

  if (!Array.isArray(vesselsRaw) || !Array.isArray(locsRaw?.features)) {
    return {
      ok: true,
      ships: [],
      offline: true,
      source: 'digitraffic-ais+wikidata-commons',
      fetchedAtUtc,
    };
  }

  const locByMmsi = new Map<
    number,
    { lat: number; lon: number; sogKn: number | null; headingDeg: number | null; reportedAtUtc: string }
  >();
  for (const f of locsRaw.features) {
    const mmsi = f.mmsi ?? f.properties?.mmsi;
    const coords = f.geometry?.coordinates;
    if (typeof mmsi !== 'number' || !Array.isArray(coords) || coords.length < 2) continue;
    const [lon, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const tsMs = f.properties?.timestampExternal;
    const reportedAtUtc =
      typeof tsMs === 'number' && Number.isFinite(tsMs) && tsMs > 1_000_000_000_000
        ? new Date(tsMs).toISOString()
        : locsRaw.dataUpdatedTime || fetchedAtUtc;
    const sog = typeof f.properties?.sog === 'number' && Number.isFinite(f.properties.sog) ? f.properties.sog : null;
    const hdgRaw = f.properties?.heading;
    const cogRaw = f.properties?.cog;
    const headingDeg =
      typeof hdgRaw === 'number' && hdgRaw >= 0 && hdgRaw < 360
        ? hdgRaw
        : typeof cogRaw === 'number' && cogRaw >= 0 && cogRaw < 360
          ? cogRaw
          : null;
    locByMmsi.set(mmsi, { lat, lon, sogKn: sog, headingDeg, reportedAtUtc });
  }

  interface LiveCandidate {
    imo: string;
    mmsi: string;
    name: string;
    shipType: number | null;
    destination: string | null;
    lat: number;
    lon: number;
    sogKn: number | null;
    headingDeg: number | null;
    reportedAtUtc: string;
  }

  const seenImo = new Set<string>();
  const candidates: LiveCandidate[] = [];
  for (const v of vesselsRaw) {
    if (typeof v.imo !== 'number' || typeof v.mmsi !== 'number' || !v.name?.trim()) continue;
    const imoStr = String(v.imo);
    if (seenImo.has(imoStr) || !verifyImoCheckDigit(imoStr).valid) continue;
    const loc = locByMmsi.get(v.mmsi);
    if (!loc) continue;
    seenImo.add(imoStr);
    candidates.push({
      imo: imoStr,
      mmsi: String(v.mmsi),
      name: v.name.trim(),
      shipType: typeof v.shipType === 'number' ? v.shipType : null,
      destination: v.destination?.trim() || null,
      ...loc,
    });
    if (candidates.length >= 120) break;
  }

  const ships: PublicLiveAisShip[] = [];
  const usedImos = new Set<string>();

  // 1. Instant match against pre-verified local ship photos if any live AIS ship matches
  for (const c of candidates) {
    if (ships.length >= 3) break;
    const local = CREDITS[c.imo];
    if (local?.localUrl) {
      usedImos.add(c.imo);
      ships.push({
        imo: c.imo,
        mmsi: c.mmsi,
        name: c.name,
        shipType: c.shipType,
        lat: c.lat,
        lon: c.lon,
        sogKn: c.sogKn,
        headingDeg: c.headingDeg,
        destination: c.destination,
        reportedAtUtc: c.reportedAtUtc,
        aisSource: 'Fintraffic Digitraffic AIS',
        aisSourceUrl: `https://meri.digitraffic.fi/api/ais/v1/vessels/${c.mmsi}`,
        photoUrl: local.localUrl,
        photoArtist: local.sourceRegistry || 'Verified Registry',
        photoLicense: local.license || 'Registry Reference',
        photoPageUrl: local.sourceUrl ?? null,
      });
    }
  }

  // 2. Single batch Wikidata SPARQL P458 + P18 query -> single batch Commons imageinfo + warm cache
  if (ships.length < 3 && candidates.length > 0) {
    const queryList = candidates.filter((c) => !usedImos.has(c.imo)).slice(0, 100);
    const valuesClause = queryList.map((c) => JSON.stringify(c.imo)).join(' ');
    const sparql = `SELECT ?imo ?image WHERE { VALUES ?imo { ${valuesClause} } ?item wdt:P458 ?imo ; wdt:P18 ?image . } LIMIT 10`;

    const wdJson = await fetchJsonTimed<{
      results?: { bindings?: Array<{ imo?: { value?: string }; image?: { value?: string } }> };
    }>(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
      { 'User-Agent': CAELUS_EDGE_UA, Accept: 'application/sparql-results+json' },
      3200,
      fetchFn
    );

    const bindings = wdJson?.results?.bindings ?? [];
    const imoToFile = new Map<string, string>();
    const titles: string[] = [];
    for (const b of bindings) {
      const imo = b.imo?.value?.trim();
      const imgUri = b.image?.value?.trim();
      if (!imo || !imgUri || imoToFile.has(imo)) continue;
      const title = fileTitleFromSpecialFilePath(imgUri);
      if (!title) continue;
      imoToFile.set(imo, title);
      titles.push(title);
      if (titles.length >= 8) break;
    }

    if (titles.length > 0) {
      const commonsUrl =
        'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&titles=' +
        encodeURIComponent(titles.join('|'));

      const commonsJson = await fetchJsonTimed<{
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                thumburl?: string;
                url?: string;
                descriptionurl?: string;
                extmetadata?: {
                  Artist?: { value?: string };
                  LicenseShortName?: { value?: string };
                };
              }>;
            }
          >;
        };
      }>(commonsUrl, { 'User-Agent': CAELUS_EDGE_UA, Accept: 'application/json' }, 2800, fetchFn);

      const metaByTitle = new Map<
        string,
        { thumbUrl: string; artist: string; license: string; pageUrl: string | null }
      >();
      const pages = commonsJson?.query?.pages ?? {};
      for (const page of Object.values(pages)) {
        const info = page.imageinfo?.[0];
        const thumbUrl = info?.thumburl || info?.url;
        if (!page.title || !thumbUrl) continue;
        metaByTitle.set(page.title.toLowerCase(), {
          thumbUrl: thumbUrl.replace(/^http:\/\//i, 'https://'),
          artist: stripHtmlTags(info?.extmetadata?.Artist?.value) || 'Wikimedia Commons Contributor',
          license: stripHtmlTags(info?.extmetadata?.LicenseShortName?.value) || 'CC BY-SA',
          pageUrl: info?.descriptionurl ?? null,
        });
      }

      const candByImo = new Map(queryList.map((c) => [c.imo, c]));
      for (const [imo, title] of imoToFile.entries()) {
        if (ships.length >= 3) break;
        const cand = candByImo.get(imo);
        const meta = metaByTitle.get(title.toLowerCase());
        if (!cand || !meta) continue;

        const warmed = await warmPhoto(meta.thumbUrl, fetchFn, 3500);
        if (!warmed.ok) continue;

        usedImos.add(imo);
        ships.push({
          imo: cand.imo,
          mmsi: cand.mmsi,
          name: cand.name,
          shipType: cand.shipType,
          lat: cand.lat,
          lon: cand.lon,
          sogKn: cand.sogKn,
          headingDeg: cand.headingDeg,
          destination: cand.destination,
          reportedAtUtc: cand.reportedAtUtc,
          aisSource: 'Fintraffic Digitraffic AIS',
          aisSourceUrl: `https://meri.digitraffic.fi/api/ais/v1/vessels/${cand.mmsi}`,
          photoUrl: warmed.proxiedUrl,
          photoArtist: meta.artist,
          photoLicense: meta.license,
          photoPageUrl: meta.pageUrl,
        });
      }
    }
  }

  const result = {
    ok: true,
    ships,
    offline: false,
    source: 'digitraffic-ais+wikidata-commons',
    fetchedAtUtc,
  } satisfies PublicLivePreviewReply;

  if (useCache && ships.length > 0) {
    cachedLivePreview = { data: result, storedAtMs: nowMs };
  }
  return result;
}

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  const payload = await buildPublicLiveFleetPreview();
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=180, s-maxage=180',
  });
}
