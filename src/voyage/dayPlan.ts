/**
 * Gün planı: ana ekranın sabah sorusu "bugün ne var, neye dikkat etmeliyim?".
 * Yalnız tarayıcıdaki seferlerden ve o an ekranda olan hava değerinden kurulur.
 * Eşikler CAELUS'un varsayılan uyarı eşikleridir, resmi bir sefer yasağı değildir.
 */
import type { Voyage } from './voyageStore';

export const DAY_PLAN_THRESHOLDS = {
  windKnots: 25,
  waveMeters: 2.5,
  minVisibilityNm: 1,
} as const;

export type WeatherFlag = 'wind' | 'wave' | 'visibility';

export interface DayPlanWeather {
  windKnots?: number;
  waveMeters?: number;
  visibilityNm?: number;
}

function finite(x: number | undefined): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** Eşiği aşan değerler; değer yoksa o değer için uyarı üretilmez (tahmin yok). */
export function weatherFlags(w: DayPlanWeather | null | undefined): WeatherFlag[] {
  if (!w) return [];
  const out: WeatherFlag[] = [];
  if (finite(w.windKnots) && w.windKnots >= DAY_PLAN_THRESHOLDS.windKnots) out.push('wind');
  if (finite(w.waveMeters) && w.waveMeters >= DAY_PLAN_THRESHOLDS.waveMeters) out.push('wave');
  if (finite(w.visibilityNm) && w.visibilityNm < DAY_PLAN_THRESHOLDS.minVisibilityNm) out.push('visibility');
  return out;
}

/** Bugünün işleri: raporlanmamış seferler, önce izlenenler, sonra en son güncellenen. */
export function openVoyagesForToday(list: Voyage[], limit = 5): Voyage[] {
  const rank = (v: Voyage) => (v.status === 'monitor' ? 0 : 1);
  return list
    .filter((v) => v.status !== 'report')
    .slice()
    .sort((a, b) => rank(a) - rank(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, limit);
}

function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Bir seferin bugün (kullanıcının saatine göre) yazılmış son kararı, varsa. */
export function lastDecisionToday(v: Voyage, now: Date): string | null {
  for (let i = v.events.length - 1; i >= 0; i -= 1) {
    const e = v.events[i];
    if (e.kind === 'decision' && e.text && sameLocalDay(new Date(e.at), now)) return e.text;
  }
  return null;
}
