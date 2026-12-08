import '../../styles/ui.css';
import './commercial.css';
import { pickLocaleText, type ActiveLocaleCode } from '../../i18n/activeLocale';
import type { BaseContext, Provenance } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  deriveWhatIfBase,
  type WhatIfBase,
  type WhatIfInput,
} from '../../engines/commercial/whatif';

/** Reliability score for model / reference-assumption outputs. */
export const REL_MODEL = 72;
export const REL_REFERENCE = 55;

export function getDefaultVesselNote(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Gemi seçilmedi — IMO sicilinden veya Filo Stüdyosundan gemi seçin.',
      en: 'No vessel selected — select a vessel from the IMO registry or Fleet Studio.',
      el: 'Δεν επιλέχθηκε πλοίο — επιλέξτε πλοίο από το μητρώο IMO ή το Στούντιο Στόλου.',
      fr: 'Aucun navire sélectionné — choisissez un navire dans le registre IMO ou le Studio Flotte.',
    },
    locale
  );
}

export const DEFAULT_VESSEL_NOTE_TR =
  'No vessel selected — select a vessel from the IMO registry or Fleet Studio.';

export interface CommercialBase {
  vesselKnown: boolean;
  vesselLabelTr: string;
  paxCapacity: number;
  carCapacity: number;
  fareEur: number;
  loadPct: number;
  roundTripsPerDay: number;
  operatingDays: number;
  /** Annual one-way sailings = daily round trips * 2 * operating days. */
  sailingsPerYear: number;
}

/** Shared commercial base values derived from context (zero fabricated vessel data). */
export function commercialBaseFrom(ctx: BaseContext, locale?: ActiveLocaleCode): CommercialBase {
  const v = ctx.vessel;
  const trips = ctx.evalBundle?.optimization?.recommendedDailyRoundTrips ?? 2;
  const days = ctx.commercial.operatingDaysPerYear;
  return {
    vesselKnown: Boolean(v),
    vesselLabelTr: v ? v.name : getDefaultVesselNote(locale),
    paxCapacity: v ? v.paxCapacity : 0,
    carCapacity: v ? (v.carCapacity ?? 0) : 0,
    fareEur: ctx.params.avgTicketFareEur,
    loadPct: ctx.params.expectedLoadFactorPct,
    roundTripsPerDay: trips,
    operatingDays: days,
    sailingsPerYear: trips * 2 * days,
  };
}

export function calcProv(
  ctx: BaseContext,
  sourceTr: string,
  reliability = REL_MODEL
): Provenance {
  return modelProvenance(sourceTr, ctx.now(), reliability);
}

/** Strips leading numeric prefix ("1. ") from channel names. */
export const stripChannelNo = (name: string): string => name.replace(/^\d+\.\s*/, '');

/** What-If baseline parameters from context (0 capacity / 0 cost when no vessel is selected). */
export function whatIfBaseFrom(ctx: BaseContext): WhatIfBase {
  const opt = ctx.evalBundle?.optimization;
  if (!ctx.vessel) {
    const base = deriveWhatIfBase({
      distanceNm: ctx.route?.totalDistanceNm ?? 0,
      originCountry: ctx.originPort?.country,
      destinationCountry: ctx.destinationPort?.country,
      vessel: {
        paxCapacity: 0,
        serviceSpeedKnots: Math.max(8, ctx.params.speedKnots || 18),
        maxSpeedKnots: Math.max(12, (ctx.params.speedKnots || 18) * 1.15),
        fuelBurnKgPerHourAtService: 0,
        grossTonnage: 0,
      },
      turnaroundMin: opt?.turnaroundMinutes,
      scheduledRoundTrips: opt?.recommendedDailyRoundTrips ?? 0,
      fareEur: ctx.params.avgTicketFareEur,
      maxWaveLimitMeters: ctx.evalBundle?.safety?.maxWaveLimitMeters,
    });
    return {
      ...base,
      fixedDailyCostEur: 0,
      portDuesPerRoundTripEur: 0,
    };
  }
  return deriveWhatIfBase({
    distanceNm: ctx.route?.totalDistanceNm ?? 0,
    originCountry: ctx.originPort?.country,
    destinationCountry: ctx.destinationPort?.country,
    vessel: ctx.vessel,
    turnaroundMin: opt?.turnaroundMinutes,
    scheduledRoundTrips: opt?.recommendedDailyRoundTrips,
    fareEur: ctx.params.avgTicketFareEur,
    maxWaveLimitMeters: ctx.evalBundle?.safety?.maxWaveLimitMeters,
  });
}

export function whatIfInputFrom(ctx: BaseContext): WhatIfInput {
  return {
    fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
    loadFactorPct: ctx.params.expectedLoadFactorPct,
    speedKnots: ctx.params.speedKnots,
    windKnots: ctx.params.windKnots,
  };
}

/** Reference-table provenance with fixed as-of date. */
export function referenceProv(
  sourceTr: string,
  asOfIso: string,
  reliability = REL_REFERENCE
): Provenance {
  return { kind: 'model', sourceTr, asOfIso, reliability };
}
