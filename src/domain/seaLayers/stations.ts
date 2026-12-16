/**
 * Station (SDR / AIS receiver) layer built from the public coverage endpoint. The map layer always
 * rounds to 0.1° and keeps no station id or label, even for hosts who opted in to an exact
 * position on the coverage page, so nobody can be located from the map.
 */

export interface PublicStationPoint {
  readonly lat: number;
  readonly lon: number;
  readonly kind: 'shore' | 'ship' | 'desktop';
  readonly lastSeenUtc: string | null;
  readonly rangeNm: number | null;
  readonly messagesPerHour: number | null;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function stationsFromCoverage(json: unknown): { stations: PublicStationPoint[]; newestUtc: string | null } | null {
  if (!json || typeof json !== 'object' || !Array.isArray((json as { stations?: unknown }).stations)) return null;
  const stations: PublicStationPoint[] = [];
  let newest: string | null = null;
  for (const s of (json as { stations: Array<Record<string, unknown>> }).stations) {
    if (typeof s.lat !== 'number' || typeof s.lon !== 'number') continue;
    const kind = s.station_kind === 'shore' || s.station_kind === 'ship' || s.station_kind === 'desktop' ? s.station_kind : null;
    if (!kind) continue;
    const seen = typeof s.last_seen_utc === 'string' && Number.isFinite(Date.parse(s.last_seen_utc)) ? s.last_seen_utc : null;
    if (seen && (!newest || seen > newest)) newest = seen;
    stations.push({
      lat: round1(s.lat),
      lon: round1(s.lon),
      kind,
      lastSeenUtc: seen,
      rangeNm: typeof s.range_nm === 'number' ? s.range_nm : null,
      messagesPerHour: typeof s.messages_per_hour === 'number' ? s.messages_per_hour : null,
    });
  }
  return { stations, newestUtc: newest };
}
