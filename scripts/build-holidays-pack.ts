/**
 * Public holidays of every country the open `date-holidays` package knows, one small JSON per country
 * under `public/data/holidays/`. Runs with every Vite build and dev start, so the covered years move on
 * by themselves; nothing is fetched from an outside service.
 *
 *   npx tsx scripts/build-holidays-pack.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Holidays from 'date-holidays';
import type { HolidayPack, HolidayPackDay, HolidayPackIndex } from '../src/services/holidayPacks';

const YEARS_AHEAD = 2;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LANGUAGES = ['en', 'tr', 'el', 'fr'] as const;
/** These calendars follow the sighted moon, so the official date can move by a day or two. */
const MOON_SIGHTED =
  /\b(Muharram|Safar|Rabi|Jumada|Rajab|Shaban|Ramadan|Shawwal|Dhu al-Qidah|Dhu al-Hijjah)\b/i;

const packageJson = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../node_modules/date-holidays/package.json'), 'utf8')
) as { version: string; license: string };

type RawHoliday = { date: string; start: Date; end: Date; name: string; type: string; rule: string };

/** Local calendar days of one holiday. A lunar day starts the evening before; that evening is not counted. */
function localDays(h: RawHoliday): { dates: string[]; half: boolean } {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):\d{2}(?: -(\d{2})(\d{2}))?$/.exec(h.date);
  if (!m) throw new Error(`Unexpected date format: ${h.date}`);
  const fromMidnight = (Number(m[2]) + Number(m[3]) / 60) * HOUR;
  const eveningBefore = m[4] ? (Number(m[4]) + Number(m[5]) / 60) * HOUR : 0;
  const lengthMs = h.end.getTime() - h.start.getTime() - eveningBefore;
  // Rounding to whole hours first keeps a 23 or 25 hour clock-change day at one day.
  const count = Math.max(1, Math.ceil((fromMidnight + lengthMs - 2 * HOUR) / DAY));
  const first = Date.parse(`${m[1]}T00:00:00Z`);
  return {
    dates: Array.from({ length: count }, (_, i) => new Date(first + i * DAY).toISOString().slice(0, 10)),
    half: count === 1 && lengthMs < 20 * HOUR,
  };
}

export function buildCountryPack(country: string, years: readonly number[]): HolidayPack {
  const calendar = new Holidays(country);
  const days = new Map<string, HolidayPackDay>();
  for (const year of years) {
    const own = (calendar.getHolidays(year) as unknown as RawHoliday[]).filter((h) => h.type === 'public');
    const translated = LANGUAGES.map(
      (language) =>
        [
          language,
          new Map(
            (calendar.getHolidays(year, language) as unknown as RawHoliday[]).map((h) => [`${h.rule}|${h.date}`, h.name])
          ),
        ] as const
    );
    for (const h of own) {
      const names: HolidayPackDay['names'] = { own: h.name };
      for (const [language, byKey] of translated) {
        const name = byKey.get(`${h.rule}|${h.date}`);
        if (name && name !== h.name) names[language] = name;
      }
      const { dates, half } = localDays(h);
      for (const date of dates) {
        days.set(`${date}|${h.name}`, { date, names, half, estimated: MOON_SIGHTED.test(h.rule) });
      }
    }
  }
  return {
    country,
    years: [...years],
    source: `date-holidays ${packageJson.version}`,
    source_url: 'https://github.com/commenthol/date-holidays',
    license: packageJson.license,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** Countries without a national public holiday in the package are left out, so they read as "unknown". */
export function buildHolidayPacks(years: readonly number[]): HolidayPack[] {
  return Object.keys(new Holidays().getCountries())
    .map((country) => buildCountryPack(country, years))
    .filter((pack) => pack.days.length > 0);
}

export function writeHolidayPacks(root: string, now = new Date()): number {
  const from = now.getUTCFullYear();
  const years = Array.from({ length: YEARS_AHEAD + 1 }, (_, i) => from + i);
  const dir = path.join(root, 'public', 'data', 'holidays');
  const stampFile = path.join(dir, 'index.json');
  const source = `date-holidays ${packageJson.version}`;
  if (fs.existsSync(stampFile)) {
    const last = JSON.parse(fs.readFileSync(stampFile, 'utf8')) as Partial<HolidayPackIndex>;
    if (Array.isArray(last.countries) && last.source === source && String(last.years) === String(years)) return 0;
  }
  const packs = buildHolidayPacks(years);
  fs.mkdirSync(dir, { recursive: true });
  for (const pack of packs) fs.writeFileSync(path.join(dir, `${pack.country}.json`), JSON.stringify(pack));
  const index: HolidayPackIndex = { source, years, countries: packs.map((p) => p.country) };
  // Written last: an interrupted run leaves no index and starts over.
  fs.writeFileSync(stampFile, JSON.stringify(index));
  return packs.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`[holidays] ${writeHolidayPacks(process.cwd())} country calendars written.`);
}
