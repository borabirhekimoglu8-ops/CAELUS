/**
 * The waiting ships and the weather window measured by the sea twin, for a port inside one of its
 * areas. A port outside them has no measurement, which the sheet says.
 */
import { SEA_TWIN_AREAS, isInBox, type SeaTwinArea } from '../../domain/seaTwin/areas';
import { queueRows, type QueueRow } from '../../domain/seaTwin/queueView';
import { windowRows, type WindowRow } from '../../domain/seaTwin/portWindowView';
import type { QueueSummary } from '../../domain/seaTwin/queue';
import type { WindowsSummary } from '../../domain/seaTwin/windows';

export function seaAreaOf(port: { lat: number; lon: number }): SeaTwinArea | null {
  return SEA_TWIN_AREAS.find((a) => isInBox(port.lat, port.lon, a.predictBox)) ?? null;
}

async function summary<T>(url: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    const body = (await res.json()) as T & { ok?: boolean; areas?: unknown };
    return res.ok && body.ok && Array.isArray(body.areas) ? body : null;
  } catch {
    return null;
  }
}

export async function fetchPortSea(area: SeaTwinArea['id'], signal: AbortSignal): Promise<{ queue: QueueRow | null; window: WindowRow | null }> {
  const [queue, windows] = await Promise.all([
    summary<QueueSummary>('/api/v1/sea-twin/queue', signal),
    summary<WindowsSummary>('/api/v1/sea-twin/windows', signal),
  ]);
  return {
    queue: queue && (queueRows(queue).find((r) => r.area === area) ?? null),
    window: windows && (windowRows(windows).find((r) => r.area === area) ?? null),
  };
}
