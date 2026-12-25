/**
 * Device-local storage of a ship's own operating and fuel consumption figures for Wait Killer.
 *
 * Pure of clock & randomness (`savedAtUtc` is passed by the caller).
 * Never supplies a class average, cube-law guess or fallback: any figure the crew/owner has not
 * entered remains `null` so the engine and screen report `"bilinmiyor"` (`"unknown"`).
 */
import type { ConsumptionPoint, FuelFigures, Sourced } from './speedOptions';

const STORAGE_KEY = 'caelus_wait_killer_ship_figures_v1';

export interface StoredWaitKillerShipFigures {
  readonly minSafeSpeedKn: number | null;
  readonly maxSpeedKn: number | null;
  readonly maxWaveHeightM: number | null;
  readonly maxWindKn: number | null;
  readonly curve: readonly ConsumptionPoint[];
  readonly anchorTonnesPerDay: number | null;
  readonly pricePerTonne: number | null;
  readonly currency: string;
  readonly fuelOnBoardTonnes: number | null;
  readonly fuelReserveTonnes: number | null;
  readonly sourceLabel: string;
  readonly savedAtUtc: string;
}

const pos = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

const nonNeg = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

function readMap(storage?: Pick<Storage, 'getItem'>): Record<string, StoredWaitKillerShipFigures> {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!s) return {};
  try {
    const raw: unknown = JSON.parse(s.getItem(STORAGE_KEY) ?? '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, StoredWaitKillerShipFigures>) : {};
  } catch {
    return {};
  }
}

export function loadWaitKillerShipFigures(
  shipKey: string,
  storage?: Pick<Storage, 'getItem'>,
): StoredWaitKillerShipFigures | null {
  const cleanKey = shipKey.trim();
  if (!cleanKey) return null;
  const entry = readMap(storage)[cleanKey];
  if (!entry || typeof entry !== 'object') return null;
  const curve = Array.isArray(entry.curve)
    ? entry.curve.filter((p) => pos(p?.speedKn) !== null && pos(p?.tonnesPerDay) !== null)
    : [];
  if (typeof entry.savedAtUtc !== 'string' || !Number.isFinite(Date.parse(entry.savedAtUtc))) return null;
  return {
    minSafeSpeedKn: pos(entry.minSafeSpeedKn),
    maxSpeedKn: pos(entry.maxSpeedKn),
    maxWaveHeightM: pos(entry.maxWaveHeightM),
    maxWindKn: pos(entry.maxWindKn),
    curve,
    anchorTonnesPerDay: pos(entry.anchorTonnesPerDay),
    pricePerTonne: pos(entry.pricePerTonne),
    currency: typeof entry.currency === 'string' && /^[A-Z]{3}$/.test(entry.currency) ? entry.currency : 'USD',
    fuelOnBoardTonnes: nonNeg(entry.fuelOnBoardTonnes),
    fuelReserveTonnes: nonNeg(entry.fuelReserveTonnes),
    sourceLabel: typeof entry.sourceLabel === 'string' && entry.sourceLabel.trim() ? entry.sourceLabel.trim() : 'ship_figures',
    savedAtUtc: entry.savedAtUtc,
  };
}

export function saveWaitKillerShipFigures(
  shipKey: string,
  figures: StoredWaitKillerShipFigures,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): void {
  const cleanKey = shipKey.trim();
  if (!cleanKey) return;
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!s) return;
  const all = readMap(s);
  s.setItem(STORAGE_KEY, JSON.stringify({ ...all, [cleanKey]: figures }));
}

export function toSourcedShipFigures(stored: StoredWaitKillerShipFigures | null): {
  minSafeSpeedKn: Sourced<number> | null;
  maxSpeedKn: Sourced<number> | null;
  maxWaveHeightM: Sourced<number> | null;
  maxWindKn: Sourced<number> | null;
  fuel: FuelFigures;
  fuelOnBoardTonnes: Sourced<number> | null;
  fuelReserveTonnes: Sourced<number> | null;
} {
  if (!stored) {
    return {
      minSafeSpeedKn: null,
      maxSpeedKn: null,
      maxWaveHeightM: null,
      maxWindKn: null,
      fuel: { curve: null, anchorTonnesPerDay: null, priceCentsPerTonne: null },
      fuelOnBoardTonnes: null,
      fuelReserveTonnes: null,
    };
  }
  const wrap = <T>(v: T | null): Sourced<T> | null =>
    v === null ? null : { value: v, source: stored.sourceLabel, atUtc: stored.savedAtUtc };
  return {
    minSafeSpeedKn: wrap(stored.minSafeSpeedKn),
    maxSpeedKn: wrap(stored.maxSpeedKn),
    maxWaveHeightM: wrap(stored.maxWaveHeightM),
    maxWindKn: wrap(stored.maxWindKn),
    fuel: {
      curve: stored.curve.length >= 2 ? wrap([...stored.curve]) : null,
      anchorTonnesPerDay: wrap(stored.anchorTonnesPerDay),
      priceCentsPerTonne:
        stored.pricePerTonne !== null
          ? { value: Math.round(stored.pricePerTonne * 100), currency: stored.currency, source: stored.sourceLabel, atUtc: stored.savedAtUtc }
          : null,
    },
    fuelOnBoardTonnes: wrap(stored.fuelOnBoardTonnes),
    fuelReserveTonnes: wrap(stored.fuelReserveTonnes),
  };
}
