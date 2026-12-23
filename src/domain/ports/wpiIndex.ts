/**
 * Client & edge helper for NGA World Port Index (Pub 150, public domain US government data)
 * matched to UN/LOCODEs (`public/data/wpi_pub150_by_unlocode.json`).
 *
 * Where WPI and another source disagree, `compareWpiField` returns both values honestly
 * instead of silently preferring one.
 */

export interface WpiDepthBand {
  code: string;
  rangeM: string;
}

export interface WpiPortRecord {
  indexNo: number;
  wpiName: string;
  country: string;
  harborSize: string | null;
  harborType: string | null;
  maxVesselSize: string | null;
  channelDepth: WpiDepthBand | null;
  anchorageDepth: WpiDepthBand | null;
  cargoPierDepth: WpiDepthBand | null;
  oilTerminalDepth: WpiDepthBand | null;
  tideRangeM: number | null;
  pilotageCompulsory: boolean | null;
  pilotageAvailable: boolean | null;
  pilotageAdvised: boolean | null;
  tugAssist: boolean | null;
  tugSalvage: boolean | null;
}

export interface WpiDataset {
  source: string;
  sourceUrl: string;
  licence: string;
  editionDate: string;
  stats: {
    wpiTotalCount: number;
    portsIndexCount: number;
    matchedUnlocodeCount: number;
    wpiMatchRatePct: number;
  };
  ports: Record<string, WpiPortRecord>;
}

export interface DualSourceComparison {
  disagrees: boolean;
  wpiLabel: string;
  wpiValue: string | null;
  otherSource: string | null;
  otherValue: string | null;
}

let cachedDatasetPromise: Promise<WpiDataset | null> | null = null;

export function formatWpiAttribution(editionDate: string): string {
  return `WPI (NGA), ${editionDate}`;
}

export async function loadWpiDataset(): Promise<WpiDataset | null> {
  if (cachedDatasetPromise) return cachedDatasetPromise;
  cachedDatasetPromise = (async () => {
    try {
      const resp = await fetch('/data/wpi_pub150_by_unlocode.json');
      if (!resp.ok) return null;
      return (await resp.json()) as WpiDataset;
    } catch {
      return null;
    }
  })();
  return cachedDatasetPromise;
}

/**
 * Pub 150 writes 0 both for "no tide" and for "not given": Bordeaux and Montoir, with tides of
 * several metres, carry 0 as well. A 0 therefore says nothing and is treated as unknown.
 */
function withKnownTide(record: WpiPortRecord): WpiPortRecord {
  return record.tideRangeM ? record : { ...record, tideRangeM: null };
}

export async function lookupWpiPort(
  unlocode: string
): Promise<{ record: WpiPortRecord; editionDate: string; attribution: string; sourceUrl: string } | null> {
  const code = (unlocode || '').trim().toUpperCase();
  if (!code) return null;
  const ds = await loadWpiDataset();
  if (!ds || !ds.ports[code]) return null;
  return {
    record: withKnownTide(ds.ports[code]),
    editionDate: ds.editionDate,
    attribution: formatWpiAttribution(ds.editionDate),
    sourceUrl: ds.sourceUrl,
  };
}

/**
 * Compares a WPI value against an alternative source (e.g., harbour master / local tariff).
 * If both exist and differ, flags `disagrees: true` so the UI displays both side-by-side.
 */
export function compareWpiField(
  wpiValue: string | null,
  editionDate: string,
  otherSource: string | null,
  otherValue: string | null
): DualSourceComparison {
  const norm = (v: string | null) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const a = norm(wpiValue);
  const b = norm(otherValue);
  const disagrees = Boolean(a && b && a !== b);
  return {
    disagrees,
    wpiLabel: formatWpiAttribution(editionDate),
    wpiValue: wpiValue?.trim() || null,
    otherSource: otherSource?.trim() || null,
    otherValue: otherValue?.trim() || null,
  };
}
