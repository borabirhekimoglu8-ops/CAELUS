/** Clearly synthetic input for the Wait Killer tests. No screen can load it. */
import { SEA_TWIN_AREAS, type SeaTwinAreaId } from '../../src/domain/seaTwin/areas';
import type { QueueAreaSummary, QueueForecastBucket } from '../../src/domain/seaTwin/queue';
import type { QueueInput } from '../../src/domain/waitKiller/gate';
import type { WaitKillerInput } from '../../src/domain/waitKiller/advice';
import type { SafetyFacts } from '../../src/domain/waitKiller/safety';

export const NOW = '2026-01-10T00:00:00.000Z';
export const NOW_MS = Date.parse(NOW);
export const H = 3_600_000;
export const iso = (hours: number) => new Date(NOW_MS + hours * H).toISOString();
const src = <T,>(value: T) => ({ value, source: 'test', atUtc: NOW });

export function area(id: SeaTwinAreaId, better: boolean, n = 24): QueueAreaSummary {
  const bucket = (horizonH: 1 | 6 | 24, method: 'persistence' | 'daily_cycle', p50Ships: number): QueueForecastBucket => ({
    horizonH, method, n, p50Ships, p90Ships: p50Ships * 2, latestPredicted: 40, latestTargetUtc: iso(horizonH),
  });
  return {
    area: id,
    latestCount: 40,
    latestAtUtc: NOW,
    last48h: [[NOW, 40]],
    forecasts: ([1, 6, 24] as const).flatMap((h) => [bucket(h, 'persistence', 6), bucket(h, 'daily_cycle', better ? 3 : 8)]),
    measured: [],
    waits: { n7d: 30, p50H: 8, p90H: 12, forecastH: 8, forecastErrorN: 20, forecastErrorP50H: 1, forecastErrorP90H: 3 },
  };
}

export const queue = (better: SeaTwinAreaId[], n = 24): QueueInput => ({
  minSamplesToShow: 24,
  areas: SEA_TWIN_AREAS.map((a) => area(a.id, better.includes(a.id), n)),
});

/** 120 nm at 12 kn is 10 h; the terminal starts at +16 h, so with 1 h margin 8 kn is enough. */
export function input(over: Partial<WaitKillerInput> = {}): WaitKillerInput {
  const hours = Array.from({ length: 31 }, (_, i) => ({ timeUtc: iso(i - 1), waveHeightM: 1, windKn: 12 }));
  return {
    nowUtc: NOW,
    area: 'gibraltar',
    queue: queue(['gibraltar', 'singapore_malacca']),
    ship: {
      imo: null,
      name: 'TEST SHIP',
      minSafeSpeedKn: src(6),
      maxSpeedKn: src(15),
      maxWaveHeightM: src(3),
      maxWindKn: src(30),
      fuel: {
        curve: src([{ speedKn: 8, tonnesPerDay: 10 }, { speedKn: 12, tonnesPerDay: 26 }]),
        anchorTonnesPerDay: src(2),
        priceCentsPerTonne: { ...src(50_000), currency: 'USD' },
      },
      fuelOnBoardTonnes: src(100),
      fuelReserveTonnes: src(20),
    },
    distanceNm: src(120),
    speedKn: src(12),
    start: { kind: 'terminal', at: src(iso(16)) },
    arrivalMarginMin: 60,
    cancelling: { kind: 'none' },
    sea: { route: hours, arrival: hours, source: 'test' },
    charter: {
      kind: 'voyage',
      text: null,
      confirmation: { present: true, clauseNumber: '14', needsRequestFromOtherSide: false, confirmedBy: 'Person A', confirmedAtUtc: NOW },
    },
    ...over,
  };
}

export const safeFacts: SafetyFacts = {
  speed: 800, min_speed: 600, max_speed: 1500, distance: 12_000, now: 1_000_000, sail: 54_000, arrival: 1_054_000,
  latest_arrival: 1_054_000, route_wave: 100, route_wind: 1200, arrival_wave: 100, arrival_wind: 1200, max_wave: 300, max_wind: 3000,
};
