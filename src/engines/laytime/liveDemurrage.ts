/**
 * Prompt 23.4: live demurrage counter for a vessel whose operations are still running.
 * It reuses the laytime engine with "completion = now", so the running figure follows
 * exactly the same charter-party rules as the final calculation. Nothing is estimated
 * beyond the user's own SOF entries and the clock.
 */
import { computeLaytime, type LaytimeInput, type LaytimeResult } from './laytime';

/** Local wall-clock minute as 'YYYY-MM-DDTHH:mm', the format the SOF fields use. */
export function toLocalMinuteIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export interface LiveDemurrage {
  result: LaytimeResult;
  /** Completion used for this reading (the current minute). */
  asOfIso: string;
  /** True once allowed laytime has run out and demurrage is accruing. */
  onDemurrage: boolean;
  /** Amount added per hour while on demurrage, at the charter-party rate. */
  usdPerHour: number;
  /** Laytime minutes still left before demurrage starts; 0 once on demurrage. */
  laytimeLeftMin: number;
}

export function liveDemurrage(input: LaytimeInput, now: Date): LiveDemurrage {
  const asOfIso = toLocalMinuteIso(now);
  const result = computeLaytime({ ...input, completionIso: asOfIso });
  const onDemurrage = result.valid && result.demurrageMin > 0;
  return {
    result,
    asOfIso,
    onDemurrage,
    usdPerHour: result.demurrageRateUsdPerDay / 24,
    laytimeLeftMin: result.valid ? Math.max(0, result.allowedMin - result.laytimeUsedMin) : 0,
  };
}
