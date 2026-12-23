import { fromDayNumber, MONTH_NAMES_TR, isoOfDay, weekdayMon0 } from './dateUtil';
import { round1 } from './format';
import {
  buildHolidayMap,
  combinedHolidayMultiplier,
  WEEKEND_MULTIPLIERS,
  type HolidayEntry,
} from './holidays';
import { seasonIndexAt, type SeasonProfile } from './seasonCurve';
import type { HolidayPack } from '../../services/holidayPacks';

/** 365 günlük sezon ve ek sefer ısı haritası — saf motor. */

export const HEATMAP_DAYS = 365;
export const HEATMAP_WEEK_COLUMNS = 53;
/** İkinci ek sefer için eşiğin üstüne eklenen puan. */
export const DEFAULT_SECOND_TRIP_STEP_PCT = 15;
export const DEFAULT_THRESHOLD_PCT = 85;

export interface SeasonInputs {
  startDayNumber: number;
  days?: number;
  /** Beklenen ortalama doluluk (%): sezon endeksi 1 olan sıradan bir gündeki doluluk. */
  baseLoadFactorPct: number;
  thresholdPct: number;
  secondTripStepPct?: number;
  /** Countries whose holidays count; none are assumed. */
  countries?: readonly string[];
  holidayPacks?: readonly HolidayPack[];
  seasonProfile?: SeasonProfile;
}

export interface DayCell {
  index: number;
  dayNumber: number;
  iso: string;
  /** 0 = Pazartesi */
  weekdayMon0: number;
  /** Izgara konumu: sütun = hafta, satır = hafta içi gün. */
  col: number;
  row: number;
  seasonIndex: number;
  holidayMultiplier: number;
  weekendMultiplier: number;
  score: number;
  /** Kapasiteyi aşabilen ham talep (%). */
  demandPct: number;
  /** Tahmini doluluk (%), 100 ile sınırlı. */
  occupancyPct: number;
  extraTrips: 0 | 1 | 2;
  holidays: HolidayEntry[];
}

export interface MonthSummary {
  key: string;
  labelTr: string;
  days: number;
  sumOccupancyPct: number;
  avgOccupancyPct: number;
  extraTrips: number;
  holidayDays: number;
}

export interface SeasonResult {
  inputs: Required<SeasonInputs>;
  cells: DayCell[];
  months: MonthSummary[];
  totalExtraTrips: number;
  daysAboveThreshold: number;
  peak: DayCell;
  gridColumns: number;
  /** Countries whose holiday calendar could not be counted. */
  missingCountries: string[];
}

export function weekendMultiplierOf(weekday: number): number {
  return weekday === 5 ? WEEKEND_MULTIPLIERS.saturday : weekday === 6 ? WEEKEND_MULTIPLIERS.sunday : 1;
}

export function extraTripsFor(
  demandPct: number,
  thresholdPct: number,
  step = DEFAULT_SECOND_TRIP_STEP_PCT
): 0 | 1 | 2 {
  if (demandPct >= thresholdPct + step) return 2;
  if (demandPct >= thresholdPct) return 1;
  return 0;
}

export function computeSeasonHeatmap(input: SeasonInputs): SeasonResult {
  const days = input.days ?? HEATMAP_DAYS;
  const step = input.secondTripStepPct ?? DEFAULT_SECOND_TRIP_STEP_PCT;
  const countries = input.countries ?? [];
  const holidayPacks = input.holidayPacks ?? [];
  const seasonProfile = input.seasonProfile ?? 'flat';
  const { map: holidays, missing: missingCountries } = buildHolidayMap(
    input.startDayNumber,
    days,
    countries,
    holidayPacks
  );
  const offset = weekdayMon0(input.startDayNumber);
  const cells: DayCell[] = [];
  for (let i = 0; i < days; i += 1) {
    const dn = input.startDayNumber + i;
    const wd = weekdayMon0(dn);
    const hol = holidays.get(dn) ?? [];
    const seasonIndex = seasonIndexAt(dn, seasonProfile);
    const holidayMultiplier = combinedHolidayMultiplier(hol);
    const weekendMultiplier = weekendMultiplierOf(wd);
    const score = seasonIndex * holidayMultiplier * weekendMultiplier;
    const demandPct = round1(input.baseLoadFactorPct * score);
    cells.push({
      index: i,
      dayNumber: dn,
      iso: isoOfDay(dn),
      weekdayMon0: wd,
      col: Math.floor((offset + i) / 7),
      row: (offset + i) % 7,
      seasonIndex,
      holidayMultiplier,
      weekendMultiplier,
      score,
      demandPct,
      occupancyPct: Math.min(100, demandPct),
      extraTrips: extraTripsFor(demandPct, input.thresholdPct, step),
      holidays: hol,
    });
  }

  const byMonth = new Map<string, MonthSummary>();
  for (const c of cells) {
    const { y, m } = fromDayNumber(c.dayNumber);
    const key = `${y}-${String(m).padStart(2, '0')}`;
    let s = byMonth.get(key);
    if (!s) {
      s = {
        key,
        labelTr: `${MONTH_NAMES_TR[m - 1]} ${y}`,
        days: 0,
        sumOccupancyPct: 0,
        avgOccupancyPct: 0,
        extraTrips: 0,
        holidayDays: 0,
      };
      byMonth.set(key, s);
    }
    s.days += 1;
    s.sumOccupancyPct = round1(s.sumOccupancyPct + c.occupancyPct);
    s.extraTrips += c.extraTrips;
    if (c.holidays.length > 0) s.holidayDays += 1;
  }
  const months = [...byMonth.values()];
  for (const s of months) s.avgOccupancyPct = round1(s.sumOccupancyPct / s.days);

  let peak = cells[0];
  for (const c of cells) if (c.demandPct > peak.demandPct) peak = c;

  return {
    inputs: {
      startDayNumber: input.startDayNumber,
      days,
      baseLoadFactorPct: input.baseLoadFactorPct,
      thresholdPct: input.thresholdPct,
      secondTripStepPct: step,
      countries,
      holidayPacks,
      seasonProfile,
    },
    cells,
    months,
    totalExtraTrips: cells.reduce((a, c) => a + c.extraTrips, 0),
    daysAboveThreshold: cells.filter((c) => c.extraTrips > 0).length,
    peak,
    gridColumns: cells[cells.length - 1].col + 1,
    missingCountries,
  };
}
