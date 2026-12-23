/**
 * Daily check: is there a newer `date-holidays` version than the one the app is built with?
 * It only reports. A new version reaches the app through a pull request and its checks.
 *
 *   npx tsx scripts/check-holiday-calendar.ts --out <file>
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isHolidayCalendarCheck, type HolidayCalendarCheck } from '../src/domain/holidayCalendarCheck';

export async function checkHolidayCalendar(
  used: string,
  fetchFn: typeof fetch = fetch,
  now = new Date()
): Promise<HolidayCalendarCheck> {
  const res = await fetchFn('https://registry.npmjs.org/date-holidays', { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { 'dist-tags'?: { latest?: string }; time?: Record<string, string> };
  const check = {
    schema: 1,
    latest: body['dist-tags']?.latest,
    used,
    used_released: body.time?.[used]?.slice(0, 10),
    checked_utc: now.toISOString(),
  };
  if (!isHolidayCalendarCheck(check)) throw new Error('Unexpected registry answer');
  return check;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[process.argv.indexOf('--out') + 1];
  if (!process.argv.includes('--out') || !out) throw new Error('--out is required');
  const packageFile = path.resolve(import.meta.dirname, '../node_modules/date-holidays/package.json');
  const { version } = JSON.parse(fs.readFileSync(packageFile, 'utf8')) as { version: string };
  const check = await checkHolidayCalendar(version);
  fs.writeFileSync(out, JSON.stringify(check, null, 1));
  console.log(`\nHoliday calendar: using ${check.used} (${check.used_released}), latest ${check.latest}.`);
  if (check.latest !== check.used) console.log(`::warning::date-holidays ${check.latest} is available.`);
}
