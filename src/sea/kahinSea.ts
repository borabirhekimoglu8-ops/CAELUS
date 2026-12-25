/**
 * Kâhin on the horizon sea (`K3` — "Planımı ne bozar?").
 *
 * Pure UI and plan-input helpers for connecting an open route or arrival port to the compiled Rattle
 * program (`src/rattle/kahin.ts`, `public/rattle/kahin.elf`) and the 14-language sentences in
 * `src/views/PortEntry/kahin/words.ts`.
 *
 * Domain rules and range checks live ONLY in the Rattle program (`askKahin`).
 */
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { KahinAnswer } from '../rattle/kahin';
import { KAHIN_TEXT, metres, type Field, type Lang } from '../views/PortEntry/kahin/words';
import type { SeaPlace } from './useSeaHere';

const HOUR_MS = 3_600_000;

export interface KahinArrivalPort extends SeaPlace {
  readonly unlocode?: string | null;
  readonly maxDepthMeters?: number | null;
}

export interface KahinArrivalContext {
  /** Arrival port where Kâhin speaks; null when no route or destination port is selected. */
  readonly arrivalPlace: KahinArrivalPort | null;
  /** Human-readable route label (`Origin → Destination`) when an active route exists. */
  readonly routeLabel: string | null;
  /** Arrival instant (UTC ms), unrounded (rounding belongs to `src/rattle/kahin.ts`); null when unknown. */
  readonly etaMs: number | null;
  /** True when `etaMs` is estimated from route distance / speed rather than a precomputed timestamp. */
  readonly etaIsEstimate: boolean;
}

export interface KahinPreset {
  readonly label: string;
  /** Raw form string (`YYYY-MM-DDTHH:mm` in UTC for time fields, decimal string for scalar fields). */
  readonly rawValue: string;
  /** Short echo shown above Kâhin's reply after picking this preset. */
  readonly echoLabel: string;
}

export interface KahinPresetLabels {
  readonly beforeHours: (hours: number) => string;
  readonly onArrival: string;
  readonly afterHours: (hours: number) => string;
}

export interface CompactMarginFigure {
  readonly text: string;
  readonly state: 'ok' | 'broken' | 'unknown';
}

const KAHIN_PATTERNS: readonly RegExp[] = [
  /\bk[aâ]hin\b/iu,
  /plan[ıi]m?[ıi]?\s+ne\s+bozar/iu,
  /plan[ıi]m?[ıi]?\s+bozar/iu,
  /ne\s+kadar\s+gecikebilirim/iu,
  /gecikirsem\s+plan/iu,
  /\bwhat\s+(?:would\s+|will\s+|can\s+|could\s+)?break(?:s)?\s+(?:my|the)\s+plan\b/iu,
  /\bhow\s+late\s+can\s+(?:i|we|the\s+ship)\s+be\b/iu,
  /τι\s+(?:θα\s+)?χαλ[άα](?:ει|σει)\s+το\s+σχ[έε]δι[όο]/iu,
  /qu['’ ]?est[- ]ce\s+qui\s+(?:casse(?:rait)?|brise(?:rait)?)\s+(?:mon|le)\s+plan/iu,
];

/**
 * Recognises "Planımı ne bozar?" / "What would break my plan?" / "Kâhin" questions without
 * intercepting ordinary weather, strait, agent, or port-document queries.
 */
export function isKahinQuestion(query: string, extraTriggers: readonly string[] = []): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLocaleLowerCase('tr');
  const lowerEn = trimmed.toLowerCase();
  for (const trigger of extraTriggers) {
    const clean = trigger.trim();
    if (!clean) continue;
    if (lower === clean.toLocaleLowerCase('tr') || lowerEn === clean.toLowerCase()) {
      return true;
    }
  }
  return KAHIN_PATTERNS.some((re) => re.test(trimmed));
}

/** Formats a UTC timestamp (`ms`) into `<input type="datetime-local">` format (`YYYY-MM-DDTHH:mm`). */
export function toUtcDateTimeLocal(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toISOString().slice(0, 16);
}

/**
 * Parses syntax only (`datetime-local` as UTC for `opens`/`closes`, finite decimal otherwise).
 * No numeric bounds are checked here: values are passed straight to `askKahin` (`src/rattle/kahin.ts`).
 */
export function parseKahinFieldInput(field: Field, raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (field === 'opens' || field === 'closes') {
    const iso = /Z$|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : ms;
  }
  const normalized = trimmed.replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/**
 * Builds the plan's arrival port and arrival time input for `askKahin`:
 * - Uses an already-computed route arrival time (`computedEtaMs`) or user-entered `explicitEtaMs` directly,
 *   without computing a second ETA or rounding minutes (`kahin.ts` performs the unsafe-side rounding).
 * - Otherwise uses `distanceNm / speedKn` when both real distance and real ship/override speed are present.
 * - When either distance or speed is missing (and no arrival time was provided), `etaMs` stays `null` ("bilinmiyor").
 */
export function deriveKahinArrival(input: {
  readonly route: ComputedSeaRoute | null;
  readonly arrivalPort?: KahinArrivalPort | null;
  readonly computedEtaMs?: number | null;
  readonly speedOverrideKnots?: number | null;
  readonly vesselSpeedKnots?: number | null;
  readonly explicitEtaMs?: number | null;
  readonly nowMs: number;
}): KahinArrivalContext {
  const {
    route,
    arrivalPort = null,
    computedEtaMs = null,
    speedOverrideKnots = null,
    vesselSpeedKnots = null,
    explicitEtaMs = null,
    nowMs,
  } = input;

  const knownEta =
    explicitEtaMs !== null && Number.isFinite(explicitEtaMs)
      ? explicitEtaMs
      : computedEtaMs !== null && Number.isFinite(computedEtaMs)
        ? computedEtaMs
        : null;

  if (route && Number.isFinite(route.destination.lat) && Number.isFinite(route.destination.lon)) {
    const dest = route.destination;
    let etaMs = knownEta;
    let etaIsEstimate = false;

    if (etaMs === null) {
      const distanceNm =
        Number.isFinite(route.totalDistanceNm) && route.totalDistanceNm > 0 ? route.totalDistanceNm : null;
      const speedKn =
        speedOverrideKnots !== null && Number.isFinite(speedOverrideKnots) && speedOverrideKnots > 0
          ? speedOverrideKnots
          : vesselSpeedKnots !== null && Number.isFinite(vesselSpeedKnots) && vesselSpeedKnots > 0
            ? vesselSpeedKnots
            : null;
      if (distanceNm !== null && speedKn !== null && Number.isFinite(nowMs)) {
        etaMs = nowMs + (distanceNm / speedKn) * HOUR_MS;
        etaIsEstimate = true;
      }
    }

    return {
      arrivalPlace: {
        lat: dest.lat,
        lon: dest.lon,
        name: dest.name,
        unlocode: dest.unlocode,
        maxDepthMeters: dest.maxDepthMeters !== null && Number.isFinite(dest.maxDepthMeters) && dest.maxDepthMeters > 0 ? dest.maxDepthMeters : null,
      },
      routeLabel: `${route.origin.name} → ${dest.name}`,
      etaMs,
      etaIsEstimate,
    };
  }

  if (arrivalPort && Number.isFinite(arrivalPort.lat) && Number.isFinite(arrivalPort.lon)) {
    return {
      arrivalPlace: {
        lat: arrivalPort.lat,
        lon: arrivalPort.lon,
        name: arrivalPort.name,
        unlocode: arrivalPort.unlocode ?? null,
        maxDepthMeters:
          arrivalPort.maxDepthMeters != null && Number.isFinite(arrivalPort.maxDepthMeters) && arrivalPort.maxDepthMeters > 0
            ? arrivalPort.maxDepthMeters
            : null,
      },
      routeLabel: null,
      etaMs: knownEta,
      etaIsEstimate: false,
    };
  }

  return {
    arrivalPlace: null,
    routeLabel: null,
    etaMs: knownEta,
    etaIsEstimate: false,
  };
}

/** Builds quick-pick chips for the active Kâhin question without hardcoding any domain rule. */
export function presetsForKahinField(
  field: Field,
  options: {
    readonly etaMs: number | null;
    readonly locale: string;
    readonly hoursUnit: string;
    readonly labels: KahinPresetLabels;
    readonly vesselDraftM?: number | null;
    readonly vesselName?: string | null;
    readonly portMaxDepthM?: number | null;
    readonly portCode?: string | null;
  },
): readonly KahinPreset[] {
  const { etaMs, locale, hoursUnit, labels, vesselDraftM = null, vesselName = null, portMaxDepthM = null, portCode = null } = options;
  const fmt = (n: number, maxDigits = 1) =>
    n.toLocaleString(locale, { minimumFractionDigits: Number.isInteger(n) ? 0 : 1, maximumFractionDigits: maxDigits });
  const fmtMetre = (n: number) => `${n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m`;

  if (field === 'opens') {
    if (etaMs === null) return [];
    return [
      { label: labels.beforeHours(2), rawValue: toUtcDateTimeLocal(etaMs - 2 * HOUR_MS), echoLabel: labels.beforeHours(2) },
      { label: labels.onArrival, rawValue: toUtcDateTimeLocal(etaMs), echoLabel: labels.onArrival },
      { label: labels.afterHours(3), rawValue: toUtcDateTimeLocal(etaMs + 3 * HOUR_MS), echoLabel: labels.afterHours(3) },
    ];
  }
  if (field === 'closes') {
    if (etaMs === null) return [];
    return [4, 8, 12].map((h) => ({
      label: labels.afterHours(h),
      rawValue: toUtcDateTimeLocal(etaMs + h * HOUR_MS),
      echoLabel: labels.afterHours(h),
    }));
  }
  if (field === 'stay') {
    return [8, 12, 24].map((h) => {
      const label = `${fmt(h, 0)} ${hoursUnit}`;
      return { label, rawValue: String(h), echoLabel: label };
    });
  }
  if (field === 'draft') {
    const base = [8, 10.5, 13];
    const out: KahinPreset[] = [];
    if (vesselDraftM !== null && Number.isFinite(vesselDraftM) && vesselDraftM > 0) {
      const rounded = Number(vesselDraftM.toFixed(2));
      const mText = fmtMetre(rounded);
      out.push({
        label: vesselName ? `${vesselName} · ${mText}` : mText,
        rawValue: String(rounded),
        echoLabel: mText,
      });
    }
    for (const v of base) {
      if (out.some((p) => Math.abs(Number(p.rawValue) - v) < 0.05)) continue;
      const label = fmtMetre(v);
      out.push({ label, rawValue: String(v), echoLabel: label });
    }
    return out.slice(0, 3);
  }
  if (field === 'margin') {
    return [1, 1.5, 2].map((v) => {
      const label = fmtMetre(v);
      return { label, rawValue: String(v), echoLabel: label };
    });
  }
  if (field === 'depth') {
    const base = [12, 14, 16];
    const out: KahinPreset[] = [];
    if (portMaxDepthM !== null && Number.isFinite(portMaxDepthM) && portMaxDepthM > 0) {
      const rounded = Number(portMaxDepthM.toFixed(1));
      const mText = fmtMetre(rounded);
      out.push({
        label: portCode ? `${portCode} · ${mText}` : mText,
        rawValue: String(rounded),
        echoLabel: mText,
      });
    }
    for (const v of base) {
      if (out.some((p) => Math.abs(Number(p.rawValue) - v) < 0.05)) continue;
      const label = fmtMetre(v);
      out.push({ label, rawValue: String(v), echoLabel: label });
    }
    return out.slice(0, 3);
  }
  return [1.5, 2, 2.5].map((v) => {
    const label = fmtMetre(v);
    return { label, rawValue: String(v), echoLabel: label };
  });
}

/**
 * Yalnız çizim, kural değil (drawing only, not a rule):
 * Total wave height drawn on `HorizonSea` when showing the sea that breaks the plan, using the exact
 * `arrivalWaveM` given to `askKahin` plus Rattle's `waveRiseCm` output. Returns `null` when
 * `arrivalWaveM` is unknown or `waveRiseCm` is `null` or `0` (in which case the sea is not raised and
 * the toggle button is hidden).
 */
export function planBreakingWaveM(arrivalWaveM: number | null, answer: KahinAnswer | null): number | null {
  if (arrivalWaveM === null || !Number.isFinite(arrivalWaveM) || arrivalWaveM <= 0) return null;
  if (!answer || answer.waveRiseCm === null || !Number.isFinite(answer.waveRiseCm) || answer.waveRiseCm <= 0) {
    return null;
  }
  return Number((arrivalWaveM + answer.waveRiseCm / 100).toFixed(2));
}

/**
 * Yalnız çizim, kural değil (drawing only, not a rule):
 * Scales drawn wave period by `sqrt(toWaveM / fromWaveM)` so wave steepness in `HorizonSea` stays
 * visually consistent (`TASARIM-NOTU.md`). Never printed on screen as a measurement or forecast,
 * and never fed back to `askKahin`.
 */
export function scalePeriodForWave(
  periodS: number | null,
  fromWaveM: number | null,
  toWaveM: number | null,
): number | null {
  if (periodS === null || !Number.isFinite(periodS) || periodS <= 0) return null;
  if (fromWaveM === null || !Number.isFinite(fromWaveM) || fromWaveM <= 0) return periodS;
  if (toWaveM === null || !Number.isFinite(toWaveM) || toWaveM <= 0) return periodS;
  return Number((periodS * Math.sqrt(toWaveM / Math.max(0.2, fromWaveM))).toFixed(2));
}

/** Formats Rattle's delay output (in minutes) for the figures on the water (`12,0 sa`, `45 dk`, `bilinmiyor`). */
export function formatCompactDelay(
  minutes: number | null,
  lang: Lang,
): CompactMarginFigure {
  const { copy, locale } = KAHIN_TEXT[lang];
  if (minutes === null || !Number.isFinite(minutes)) return { text: copy.unknown, state: 'unknown' };
  if (minutes <= 0) return { text: copy.already, state: 'broken' };
  if (minutes >= 60) {
    const hours = (minutes / 60).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return { text: `${hours} ${copy.hours}`, state: 'ok' };
  }
  return { text: `${Math.round(minutes).toLocaleString(locale)} ${copy.minutes}`, state: 'ok' };
}

/** Formats Rattle's water/wave output (in centimetres) for the figures on the water (`2,51 m`, `1,95 m`, `bilinmiyor`). */
export function formatCompactMetres(cm: number | null, lang: Lang): CompactMarginFigure {
  const { copy } = KAHIN_TEXT[lang];
  if (cm === null || !Number.isFinite(cm)) return { text: copy.unknown, state: 'unknown' };
  if (cm <= 0) return { text: copy.already, state: 'broken' };
  return { text: metres(cm, lang), state: 'ok' };
}
