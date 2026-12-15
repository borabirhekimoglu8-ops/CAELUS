import type { StraitWatchPayload } from './marketIntel';

/**
 * Measured strait counts kept on this device. The AIS source has no history, so each real reading is
 * stored as it arrives; the chart only ever shows readings this browser actually received.
 */
const KEY = 'caelus_straits_trend_v1';
const MAX_POINTS = 144;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface TrendPoint {
  t: number;
  transit: number;
  queue: number;
}

type Store = Record<string, TrendPoint[]>;

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Store) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Store one reading per covered strait; ignores a payload that is already recorded. */
export function recordStraitTrend(payload: StraitWatchPayload | null): Store {
  if (!payload) return read();
  const t = Date.parse(payload.fetched_at);
  if (!Number.isFinite(t)) return read();
  const store = read();
  let changed = false;
  for (const s of payload.straits) {
    if (s.coverage !== 'strait') continue;
    const list = (store[s.id] ?? []).filter((p) => t - p.t <= MAX_AGE_MS);
    if (list.length > 0 && list[list.length - 1].t >= t) {
      store[s.id] = list;
      continue;
    }
    list.push({ t, transit: s.in_transit, queue: s.queue_total });
    store[s.id] = list.slice(-MAX_POINTS);
    changed = true;
  }
  if (changed) {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch {
      // storage full or blocked: the chart simply keeps what it has
    }
  }
  return store;
}
