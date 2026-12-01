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
  'Gemi seçilmedi — varsayılan İDO EGE sınıfı parametreler kullanılıyor.';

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
    paxCapacity: v ? v.paxCapacity : 449,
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

/** Bağlamdan What-If / senaryo baz parametreleri (gemi yoksa varsayılan İDO EGE sınıfı). */
export function whatIfBaseFrom(ctx: BaseContext): WhatIfBase {
  const opt = ctx.evalBundle?.optimization;
  return deriveWhatIfBase({
    distanceNm: ctx.route?.totalDistanceNm ?? 22,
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
