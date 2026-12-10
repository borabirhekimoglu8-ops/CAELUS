/**
 * ETA arithmetic and the AIS-reported ETA field.
 */

/**
 * Decodes the AIS message 5 ETA as Digitraffic serves it: one integer, bits 19-16 month, 15-11 day,
 * 10-6 hour, 5-0 minute (UTC). Month 0, day 0, hour 24 or minute 60 mean "not available". AIS has no
 * year: the nearest date not more than 30 days in the past is taken.
 */
export function decodeAisEta(raw: number | null | undefined, now: Date): string | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  const month = (raw >> 16) & 0xf;
  const day = (raw >> 11) & 0x1f;
  const hour = (raw >> 6) & 0x1f;
  const minute = raw & 0x3f;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const y = now.getUTCFullYear();
  for (const year of [y - 1, y, y + 1]) {
    const d = new Date(Date.UTC(year, month - 1, day, hour, minute));
    if (d.getUTCMonth() !== month - 1) continue; // 31 Feb etc.
    if (d.getTime() >= now.getTime() - 30 * 86_400_000 && d.getTime() <= now.getTime() + 335 * 86_400_000) {
      return d.toISOString();
    }
  }
  return null;
}

export type EtaReason = 'ok' | 'no_position' | 'no_speed' | 'stopped' | 'no_route';

export interface EtaEstimate {
  reason: EtaReason;
  etaUtc: string | null;
  hours: number | null;
}

/** Below this speed a ship is treated as stopped (anchored, drifting, alongside). */
export const MIN_UNDERWAY_KN = 0.5;

export function estimateEta(p: { distanceNm: number | null; speedKn: number | null; fromUtc: string }): EtaEstimate {
  if (p.distanceNm == null) return { reason: 'no_route', etaUtc: null, hours: null };
  if (p.speedKn == null) return { reason: 'no_speed', etaUtc: null, hours: null };
  if (p.speedKn < MIN_UNDERWAY_KN) return { reason: 'stopped', etaUtc: null, hours: null };
  const hours = p.distanceNm / p.speedKn;
  const t0 = Date.parse(p.fromUtc);
  return {
    reason: 'ok',
    etaUtc: new Date(t0 + hours * 3_600_000).toISOString(),
    hours: Number(hours.toFixed(2)),
  };
}
