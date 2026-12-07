import '../../styles/ui.css';
import './commercial.css';
import type { BaseContext, Provenance } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  deriveWhatIfBase,
  type WhatIfBase,
  type WhatIfInput,
} from '../../engines/commercial/whatif';

/** Referans/varsayım içeren hesaplar için kaynak güvenilirliği. */
export const REL_MODEL = 72;
export const REL_REFERENCE = 55;

export const DEFAULT_VESSEL_NOTE_TR =
  'Gemi seçilmedi — IMO sicilinden veya Filo Stüdyosundan gemi seçin.';

export interface CommercialBase {
  vesselKnown: boolean;
  vesselLabelTr: string;
  paxCapacity: number;
  carCapacity: number;
  fareEur: number;
  loadPct: number;
  roundTripsPerDay: number;
  operatingDays: number;
  /** Yıllık tek yön sefer sayısı = günlük gidiş-dönüş × 2 × işletme günü */
  sailingsPerYear: number;
}

/** Bağlamdan ticari ekranların ortak temel değerleri (gemi uydurulmaz). */
export function commercialBaseFrom(ctx: BaseContext): CommercialBase {
  const v = ctx.vessel;
  const trips = ctx.evalBundle?.optimization?.recommendedDailyRoundTrips ?? 2;
  const days = ctx.commercial.operatingDaysPerYear;
  return {
    vesselKnown: Boolean(v),
    vesselLabelTr: v ? v.name : DEFAULT_VESSEL_NOTE_TR,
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

/** Kanal adındaki sıra numarasını ("1. ") atar. */
export const stripChannelNo = (name: string): string => name.replace(/^\d+\.\s*/, '');

/** Bağlamdan What-If / senaryo baz parametreleri (gemi yoksa 0 kapasite / 0 maliyet döner). */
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

/** Sabit tarihli referans tablo için `model` türünde kayıt (gerçek tablo tarihiyle). */
export function referenceProv(sourceTr: string, asOfIso: string, reliability = REL_REFERENCE): Provenance {
  return { kind: 'model', sourceTr, asOfIso, reliability };
}
