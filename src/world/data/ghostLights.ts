/**
 * Phase 10 ("Second eye from space") — Sentinel-1 IW GRD CA-CFAR ghost-light contract.
 *
 * Strictly honest, non-accusatory, non-live representation of radar detections with no AIS match
 * at the satellite acquisition time. Every object is labelled ONLY "denizde parlak cisim" (TR) /
 * "bright object at sea" (EN) / accurate EL & FR equivalents. Never invents detections when no
 * satellite pass exists.
 */

export const GHOST_LIGHT_LABEL = {
  tr: 'denizde parlak cisim',
  en: 'bright object at sea',
  el: 'φωτεινό αντικείμενο στη θάλασσα',
  fr: 'objet lumineux en mer',
} as const;

export const COPERNICUS_SENTINEL_CREDIT = 'Contains modified Copernicus Sentinel data 2026';

export type AisPassMatchState = 'unmatched' | 'not_checked';

export interface GhostLightDetection {
  readonly id: string;
  readonly area: string;
  readonly sceneId: string;
  /** Exact satellite image acquisition UTC timestamp (ISO-8601). */
  readonly sceneUtc: string;
  readonly lon: number;
  readonly lat: number;
  /** Number of 20 m decimated pixels grouped into this radar object, or null if unsent. */
  readonly sizePx20m: number | null;
  /** Peak digital number in the VV band, or null if unsent. */
  readonly peakDn: number | null;
  /** Pass-time AIS cross-check state: unmatched against pass-time AIS, or AIS check not run. */
  readonly aisMatchState: AisPassMatchState;
  readonly credit: string;
}

export interface GhostLightScene {
  readonly area: string;
  readonly sceneId: string;
  readonly sceneUtc: string;
  readonly detectionCount: number;
  readonly aisChecked: boolean;
  readonly credit: string;
}

export type GhostLightFeed =
  | {
      readonly status: 'ok';
      readonly scenes: readonly GhostLightScene[];
      readonly detections: readonly GhostLightDetection[];
      readonly attribution: string;
      readonly fetchedAtUtc: string;
    }
  | {
      readonly status: 'no_image';
      readonly reason: string | null;
    }
  | {
      readonly status: 'unavailable';
    };

/**
 * Measured 18 Dec 2026 GitHub Actions batch run (`50408379305`, `docs/research/sentinel1-dark-vessels.md`)
 * surfaced transparently in the owner review table so measured metrics and unverified false-alarm
 * rates are never confused.
 */
export interface Sentinel1BaselineRow {
  readonly areaId: string;
  readonly areaLabel: { readonly tr: string; readonly en: string; readonly el: string; readonly fr: string };
  readonly sceneUtc: string;
  readonly seaAreaKm2: number;
  readonly objectsKept: number;
  readonly per100Km2: number;
  readonly singlePxDropped: number;
  readonly aisRecallPct: number | null;
  readonly aisMatchedDetections: number | null;
  readonly unmatchedDetections: number | null;
  /** Null until a human completes quicklook review (~50 unmatched detections). */
  readonly handCheckedFalseAlarmPct: number | null;
  readonly handCheckedSamples: number;
  readonly handCheckTargetSamples: number;
  readonly statusNote: { readonly tr: string; readonly en: string; readonly el: string; readonly fr: string };
}

export const SENTINEL1_RESEARCH_RUN_ID = '50408379305';
export const SENTINEL1_RESEARCH_RUN_UTC = '2026-12-18T23:13:00Z';

export const SENTINEL1_RESEARCH_BASELINE: readonly Sentinel1BaselineRow[] = [
  {
    areaId: 'dover_strait',
    areaLabel: {
      tr: 'Dover Boğazı',
      en: 'Dover Strait',
      el: 'Στενό του Ντόβερ',
      fr: 'Pas de Calais',
    },
    sceneUtc: '2026-12-18T17:40:00Z',
    seaAreaKm2: 1262,
    objectsKept: 113,
    per100Km2: 9.0,
    singlePxDropped: 576,
    aisRecallPct: null,
    aisMatchedDetections: null,
    unmatchedDetections: null,
    handCheckedFalseAlarmPct: null,
    handCheckedSamples: 0,
    handCheckTargetSamples: 50,
    statusNote: {
      tr: 'Açık deniz tespitleri belirgin biçimde daha temizdir; AIS eşlemesi ve sayısal yanlış alarm oranı henüz ölçülmedi (deniz ikizi alanı dışında).',
      en: 'Offshore detections are substantially cleaner; AIS match and numeric false-alarm rate are not yet measured (outside sea-twin AIS cache).',
      el: 'Οι υπεράκτιες ανιχνεύσεις είναι αισθητά καθαρότερες· η αντιστοίχιση AIS και το ποσοστό ψευδών συναγερμών δεν έχουν μετρηθεί ακόμη.',
      fr: 'Les détections au large sont nettement plus propres ; appariement AIS et taux numérique de fausses alarmes non mesurés (hors zone de cache AIS).',
    },
  },
  {
    areaId: 'marmara_istanbul',
    areaLabel: {
      tr: 'İstanbul, Marmara girişi',
      en: 'Istanbul, Marmara entrance',
      el: 'Κωνσταντινούπολη, είσοδος Μαρμαρά',
      fr: 'Istanbul, entrée de Marmara',
    },
    sceneUtc: '2026-12-18T15:58:00Z',
    seaAreaKm2: 896,
    objectsKept: 381,
    per100Km2: 42.5,
    singlePxDropped: 167,
    aisRecallPct: 73.3,
    aisMatchedDetections: 66,
    unmatchedDetections: 315,
    handCheckedFalseAlarmPct: null,
    handCheckedSamples: 0,
    handCheckTargetSamples: 50,
    statusNote: {
      tr: '66/90 kullanılabilir AIS gemisi yakalandı (%73,3). Görsel inceleme (artefakt 17274729804): 10m kara maskesi Adalar, Pendik ve Tuzla iskelelerini kaçırdığı için kıyıda sık yanlış alarm ve dikey SAR azimut belirsizliği çizgisi görüldü; açık deniz daha temizdir. Kesinlik henüz sayısal olarak ölçülmedi.',
      en: '66/90 usable AIS ships recalled (73.3%). Visual check (artifact 17274729804): the 10m land mask misses Adalar, Pendik and Tuzla piers, producing frequent coastal false alarms plus a vertical SAR azimuth ambiguity streak; offshore detections are cleaner. Numeric precision is not yet measured.',
      el: 'Ανάκληση 66/90 πλοίων AIS (73,3%). Οπτικός έλεγχος (17274729804): η μάσκα ξηράς 10m χάνει μικρά νησιά και προβλήτες (Adalar, Pendik, Tuzla), προκαλώντας παράκτιους ψευδείς συναγερμούς και κάθετη γραμμή ασάφειας αζιμουθίου SAR· υπεράκτια είναι καθαρότερα. Η ακρίβεια δεν έχει μετρηθεί αριθμητικά.',
      fr: '66/90 navires AIS utilisables détectés (73,3 %). Contrôle visuel (artefact 17274729804) : le masque terrestre 10m manque les îles et quais (Adalar, Pendik, Tuzla), générant des fausses alarmes côtières et une traînée verticale d’ambiguïté d’azimut SAR ; le large est plus propre. Précision numérique non mesurée.',
    },
  },
  {
    areaId: 'singapore_strait',
    areaLabel: {
      tr: 'Singapur Boğazı',
      en: 'Singapore Strait',
      el: 'Στενό της Σιγκαπούρης',
      fr: 'Détroit de Singapour',
    },
    sceneUtc: '2026-12-08T11:24:00Z',
    seaAreaKm2: 1125,
    objectsKept: 1217,
    per100Km2: 108.2,
    singlePxDropped: 410,
    aisRecallPct: null,
    aisMatchedDetections: null,
    unmatchedDetections: null,
    handCheckedFalseAlarmPct: null,
    handCheckedSamples: 0,
    handCheckTargetSamples: 50,
    statusNote: {
      tr: 'En yeni görüntü 10 günlüktü (2 günlük AIS önbelleğinden eski). Görsel inceleme (artefakt 17274729804): 10m kara maskesi Jurong ve Tuas sanayi iskelelerini kaçırdığı için kıyıda sık yanlış alarm görülüyor; AIS eşlemesi ve sayısal yanlış alarm oranı henüz ölçülmedi.',
      en: 'Newest scene was 10 days old (older than the 2-day AIS cache). Visual check (artifact 17274729804): the 10m land mask misses Jurong and Tuas industrial piers, causing frequent coastal false alarms; AIS match and numeric false-alarm rate are not yet measured.',
      el: 'Η νεότερη σκηνή ήταν 10 ημερών. Οπτικός έλεγχος (17274729804): η μάσκα ξηράς 10m χάνει τις προβλήτες Jurong και Tuas προκαλώντας παράκτιους ψευδείς συναγερμούς· το ποσοστό δεν έχει μετρηθεί αριθμητικά.',
      fr: 'Scène vieille de 10 jours. Contrôle visuel (artefact 17274729804) : le masque terrestre 10m manque les quais industriels de Jurong et Tuas, générant des fausses alarmes côtières ; appariement AIS et taux numérique non mesurés.',
    },
  },
];

function validCoord(lon: unknown, lat: unknown): { lon: number; lat: number } | null {
  if (typeof lon !== 'number' || typeof lat !== 'number') return null;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lon, lat };
}

function validUtc(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function positiveIntOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

interface RawFeature {
  readonly geometry?: { readonly type?: unknown; readonly coordinates?: unknown };
  readonly properties?: Record<string, unknown>;
}

interface RawAreaCollection {
  readonly area?: unknown;
  readonly scene?: unknown;
  readonly scene_id?: unknown;
  readonly scene_utc?: unknown;
  readonly credit?: unknown;
  readonly ais_checked?: unknown;
  readonly properties?: Record<string, unknown>;
  readonly features?: unknown;
  readonly detections?: unknown;
}

function parseArea(raw: RawAreaCollection, areaIndex: number): {
  scene: GhostLightScene;
  detections: GhostLightDetection[];
} | null {
  const props = raw.properties ?? {};
  const sceneUtc = validUtc(raw.scene_utc ?? props.scene_utc);
  const sceneIdRaw = raw.scene ?? raw.scene_id ?? props.scene;
  const sceneId = typeof sceneIdRaw === 'string' && sceneIdRaw.trim() ? sceneIdRaw.trim() : null;
  if (!sceneUtc || !sceneId) return null;

  const areaRaw = raw.area ?? props.area;
  const area = typeof areaRaw === 'string' && areaRaw.trim() ? areaRaw.trim() : `pass-${areaIndex + 1}`;
  const creditRaw = raw.credit ?? props.credit;
  const credit = typeof creditRaw === 'string' && creditRaw.trim() ? creditRaw.trim() : COPERNICUS_SENTINEL_CREDIT;

  const detections: GhostLightDetection[] = [];
  let sawAisCheck = raw.ais_checked === true || props.ais_checked === true;

  if (Array.isArray(raw.features)) {
    raw.features.forEach((entry, idx) => {
      const f = entry as RawFeature | null;
      if (!f || f.geometry?.type !== 'Point' || !Array.isArray(f.geometry.coordinates)) return;
      const [lon, lat] = f.geometry.coordinates as [unknown, unknown];
      const coord = validCoord(lon, lat);
      if (!coord) return;
      const fp = f.properties ?? {};
      // Exclude detections already matched to an AIS ship at the satellite pass time.
      if (fp.ais_matched === true) {
        sawAisCheck = true;
        return;
      }
      const aisMatchState: AisPassMatchState = fp.ais_matched === false ? 'unmatched' : 'not_checked';
      if (fp.ais_matched === false) sawAisCheck = true;
      detections.push({
        id: `${sceneId}:${idx}`,
        area,
        sceneId,
        sceneUtc,
        lon: coord.lon,
        lat: coord.lat,
        sizePx20m: positiveIntOrNull(fp.size_px_20m),
        peakDn: positiveIntOrNull(fp.peak_dn),
        aisMatchState,
        credit,
      });
    });
  } else if (Array.isArray(raw.detections)) {
    raw.detections.forEach((entry, idx) => {
      const d = entry as Record<string, unknown> | null;
      if (!d) return;
      const coord = validCoord(d.lon, d.lat);
      if (!coord) return;
      if (d.ais_matched === true) {
        sawAisCheck = true;
        return;
      }
      const aisMatchState: AisPassMatchState = d.ais_matched === false ? 'unmatched' : 'not_checked';
      if (d.ais_matched === false) sawAisCheck = true;
      detections.push({
        id: `${sceneId}:${idx}`,
        area,
        sceneId,
        sceneUtc,
        lon: coord.lon,
        lat: coord.lat,
        sizePx20m: positiveIntOrNull(d.size_px_20m),
        peakDn: positiveIntOrNull(d.peak_dn),
        aisMatchState,
        credit,
      });
    });
  }

  return {
    scene: {
      area,
      sceneId,
      sceneUtc,
      detectionCount: detections.length,
      aisChecked: sawAisCheck,
      credit,
    },
    detections,
  };
}

/**
 * Parses either a `/api/v1/sea-layers/sentinel1-ghost-lights` envelope or a raw
 * `s1_cfar.py` GeoJSON `FeatureCollection`. Never invents detections.
 */
export function parseGhostLightPack(body: unknown, nowUtc = new Date().toISOString()): GhostLightFeed {
  if (!body || typeof body !== 'object') return { status: 'no_image', reason: null };
  const record = body as Record<string, unknown>;

  if (record.status === 'no_image' || record.status === 'bilinmiyor') {
    return {
      status: 'no_image',
      reason: typeof record.reason === 'string' && record.reason.trim() ? record.reason.trim() : null,
    };
  }

  let rawAreas: RawAreaCollection[] = [];
  let attribution = COPERNICUS_SENTINEL_CREDIT;

  if (record.type === 'FeatureCollection') {
    rawAreas = [record as RawAreaCollection];
    const credit = (record.properties as Record<string, unknown> | undefined)?.credit;
    if (typeof credit === 'string' && credit.trim()) attribution = credit.trim();
  } else if (record.status === 'ok' && record.data && typeof record.data === 'object') {
    if (typeof record.attribution === 'string' && record.attribution.trim()) {
      attribution = record.attribution.trim();
    }
    const data = record.data as Record<string, unknown>;
    if (Array.isArray(data.areas)) {
      rawAreas = data.areas.filter((a): a is RawAreaCollection => Boolean(a) && typeof a === 'object');
    } else if (Array.isArray(data.scenes)) {
      rawAreas = data.scenes.filter((a): a is RawAreaCollection => Boolean(a) && typeof a === 'object');
    } else if (data.type === 'FeatureCollection') {
      rawAreas = [data as RawAreaCollection];
    }
  } else {
    return { status: 'no_image', reason: null };
  }

  const scenes: GhostLightScene[] = [];
  const detections: GhostLightDetection[] = [];
  rawAreas.forEach((raw, idx) => {
    const parsed = parseArea(raw, idx);
    if (!parsed) return;
    scenes.push(parsed.scene);
    detections.push(...parsed.detections);
  });

  if (scenes.length === 0) {
    return { status: 'no_image', reason: null };
  }

  return {
    status: 'ok',
    scenes,
    detections,
    attribution,
    fetchedAtUtc: typeof record.fetched_at_utc === 'string' ? record.fetched_at_utc : nowUtc,
  };
}

/** Formats an ISO timestamp strictly in UTC (`YYYY-MM-DD HH:MM UTC`) so pass time is unmistakable. */
export function formatUtcStamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export async function fetchGhostLights(signal?: AbortSignal): Promise<GhostLightFeed> {
  try {
    const r = await fetch('/api/v1/sea-layers/sentinel1-ghost-lights?view=world', {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (r.status === 404) return { status: 'no_image', reason: null };
    if (!r.ok) return { status: 'unavailable' };
    return parseGhostLightPack(await r.json());
  } catch {
    return { status: 'unavailable' };
  }
}
