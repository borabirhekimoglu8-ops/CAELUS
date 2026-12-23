/**
 * Active tropical cyclones (tek dünya Phase 2.6), from the GDACS pack of `/sea-layers/cyclones`.
 * "None active" is said only when a pack was read; otherwise the state is `unknown`.
 */
import type { CyclonePackEntry, Lonlat } from '../../domain/seaLayers/cyclones';

export type Cyclones =
  | {
      readonly status: 'ok';
      readonly storms: readonly CyclonePackEntry[];
      /** When the source says this was observed. */
      readonly observedUtc: string | null;
      readonly stale: boolean;
    }
  | { readonly status: 'unknown' };

export const isPlace = (p: unknown): p is Lonlat => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

export function parseCyclones(body: unknown): Cyclones {
  const env = body as { status?: unknown; stale?: unknown; observed_utc?: unknown; data?: { cyclones?: unknown } } | null;
  const list = env?.data?.cyclones;
  if (env?.status !== 'ok' || !Array.isArray(list)) return { status: 'unknown' };
  return {
    status: 'ok',
    storms: (list as CyclonePackEntry[]).filter((c) => c?.isCurrent === true && typeof c.name === 'string'),
    observedUtc: typeof env.observed_utc === 'string' ? env.observed_utc : null,
    stale: env.stale === true,
  };
}

export async function fetchCyclones(signal?: AbortSignal): Promise<Cyclones> {
  try {
    const r = await fetch('/api/v1/sea-layers/cyclones?view=world', { headers: { Accept: 'application/json' }, signal });
    return r.ok ? parseCyclones(await r.json()) : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}
