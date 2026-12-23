/** Is the holiday calendar the app was built with still the newest one? Read once a day by a scheduled job. */
export const HOLIDAY_CHECK_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/holiday-calendar.json';
/** An older check says nothing about today. */
const MAX_AGE_MS = 3 * 86_400_000;

export interface HolidayCalendarCheck {
  schema: 1;
  latest: string;
  used: string;
  /** Day the used version was published (YYYY-MM-DD). */
  used_released: string;
  checked_utc: string;
}

export interface HolidayCalendarState {
  state: 'current' | 'newer_available' | 'unknown';
  released: string | null;
  latest: string | null;
  checkedUtc: string | null;
}

export function isHolidayCalendarCheck(value: unknown): value is HolidayCalendarCheck {
  const v = value as HolidayCalendarCheck | null;
  return (
    v?.schema === 1 &&
    [v.latest, v.used].every((x) => /^\d+\.\d+\.\d+/.test(String(x))) &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(v.used_released)) &&
    Number.isFinite(Date.parse(String(v.checked_utc)))
  );
}

/** `packSource` is the `source` of a holiday pack, such as "date-holidays 4.0.1". */
export function holidayCalendarState(
  packSource: string,
  check: HolidayCalendarCheck | null,
  nowMs: number
): HolidayCalendarState {
  const version = packSource.split(' ')[1];
  if (!check || nowMs - Date.parse(check.checked_utc) > MAX_AGE_MS) {
    return { state: 'unknown', released: null, latest: null, checkedUtc: null };
  }
  return {
    state: version === check.latest ? 'current' : 'newer_available',
    // Right after a release the job may still describe the previous version.
    released: version === check.used ? check.used_released : null,
    latest: check.latest,
    checkedUtc: check.checked_utc,
  };
}
