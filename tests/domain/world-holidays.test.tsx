import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WithCaelus, buildTestContext } from '../helpers/caelusTestContext';
import { buildCountryPack, buildHolidayPacks } from '../../scripts/build-holidays-pack';
import { buildHolidayMap } from '../../src/engines/financeCrewSeason/holidays';
import { computeSeasonHeatmap } from '../../src/engines/financeCrewSeason/heatmap';
import { seasonProfileForLatitudes } from '../../src/engines/financeCrewSeason/seasonCurve';
import { toDayNumber } from '../../src/engines/financeCrewSeason/dateUtil';
import {
  isHolidayPack,
  loadHolidayPack,
  peekHolidayPack,
  resetHolidayPacksForTests,
} from '../../src/services/holidayPacks';
import { SeasonalityHeatmap365 } from '../../src/ui/commercial/SeasonalityHeatmap365';

const YEARS = [2026, 2027];
const pack = (code: string) => {
  const built = buildCountryPack(code, YEARS);
  if (!isHolidayPack(built)) throw new Error(`invalid pack for ${code}`);
  return built;
};
const dates = (code: string) => pack(code).days.map((d) => d.date);
const day = (y: number, m: number, d: number) => toDayNumber(y, m, d);
const index = JSON.stringify({ source: 'date-holidays 4.0.1', years: YEARS, countries: ['BR', 'GR', 'SG', 'TR'] });
const serve = () =>
  vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/index.json')) return new Response(index);
    const code = /holidays\/([A-Z]{2})\.json$/.exec(String(input))?.[1];
    return code ? new Response(JSON.stringify(buildCountryPack(code, YEARS))) : new Response('', { status: 404 });
  });

afterEach(() => {
  resetHolidayPacksForTests();
  vi.unstubAllGlobals();
});

describe('holiday pack built from date-holidays', () => {
  it('covers countries on every continent, not a chosen few', () => {
    const packs = buildHolidayPacks(YEARS);
    expect(packs.length).toBeGreaterThan(180);
    for (const code of ['SG', 'BR', 'US', 'EG', 'AU', 'CN', 'TR', 'ZA', 'NL']) {
      expect(packs.map((p) => p.country)).toContain(code);
    }
  });

  it('keeps the local date and spreads a feast over all of its days', () => {
    expect(dates('SG')).toContain('2027-08-09');
    expect(dates('EG').filter((d) => d >= '2027-03-08' && d <= '2027-03-13')).toEqual([
      '2027-03-09',
      '2027-03-10',
      '2027-03-11',
    ]);
  });

  it('marks moon-sighting dates as estimated and names its source and licence', () => {
    const eg = pack('EG');
    expect(eg.days.find((d) => d.date === '2027-03-09')?.estimated).toBe(true);
    expect(eg.days.find((d) => d.date === '2027-05-01')?.estimated).toBe(false);
    expect(eg.source).toMatch(/^date-holidays \d/);
    expect(eg.license).toContain('CC-BY-SA');
  });
});

describe('holidays of the chosen countries', () => {
  it('counts only the countries that were asked for', () => {
    const br = buildHolidayMap(day(2027, 1, 1), 365, ['BR'], [pack('BR')]);
    expect(br.map.get(day(2027, 9, 7))?.map((h) => h.scope)).toEqual(['BR']);
    expect(br.map.get(day(2027, 10, 29))).toBeUndefined();
    expect(br.missing).toEqual([]);
  });

  it('says which countries have no calendar instead of treating them as holiday-free', () => {
    expect(buildHolidayMap(day(2027, 1, 1), 365, ['BR'], []).missing).toEqual(['BR']);
  });

  it('reports a year the pack does not cover', () => {
    expect(buildHolidayMap(day(2029, 1, 1), 365, ['BR'], [pack('BR')]).missing).toEqual(['BR']);
  });

  it('assumes no country when none is given', () => {
    const none = buildHolidayMap(day(2027, 1, 1), 365, [], []);
    expect(none.map.size).toBe(0);
    expect(none.missing).toEqual([]);
  });
});

describe('season curve by latitude', () => {
  const at = (profile: 'north' | 'south' | 'flat', m: number) =>
    computeSeasonHeatmap({
      startDayNumber: day(2027, m, 15),
      days: 1,
      baseLoadFactorPct: 60,
      thresholdPct: 85,
      seasonProfile: profile,
    }).cells[0].seasonIndex;

  it('puts the summer peak in January south of the tropics', () => {
    expect(at('south', 1)).toBeGreaterThan(1);
    expect(at('south', 7)).toBeLessThan(1);
    expect(at('north', 7)).toBeGreaterThan(1);
  });

  it('has no season without a route, in the tropics or across hemispheres', () => {
    expect(seasonProfileForLatitudes([])).toBe('flat');
    expect(seasonProfileForLatitudes([1.3, 5])).toBe('flat');
    expect(seasonProfileForLatitudes([51.9, -33.9])).toBe('flat');
    expect(seasonProfileForLatitudes([51.9, 40])).toBe('north');
    expect(seasonProfileForLatitudes([-33.9])).toBe('south');
    expect(at('flat', 7)).toBe(1);
  });
});

describe('holiday pack loading', () => {
  it('rejects a malformed file and does not remember the failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"country":"BR"}')));
    await expect(loadHolidayPack('BR')).resolves.toBeNull();
    expect(peekHolidayPack('BR')).toBeNull();
    vi.stubGlobal('fetch', serve());
    await expect(loadHolidayPack('BR')).resolves.toMatchObject({ country: 'BR' });
    expect(peekHolidayPack('BR')?.country).toBe('BR');
  });
});

describe('season map screen', () => {
  it('starts with the countries of the route and takes any other country', async () => {
    vi.stubGlobal('fetch', serve());
    render(
      <WithCaelus ctx={buildTestContext()}>
        <SeasonalityHeatmap365 />
      </WithCaelus>
    );
    expect(screen.getByTestId('heat-countries').textContent).toMatch(/Greece/);
    await screen.findByRole('option', { name: 'Singapore' });
    fireEvent.change(screen.getByLabelText('Add a country'), { target: { value: 'SG' } });
    await waitFor(() => expect(screen.getByTestId('heat-countries').textContent).toMatch(/Singapore/));
    fireEvent.click(screen.getByText('Year 2027'));
    fireEvent.change(screen.getByLabelText('Select day'), { target: { value: '2027-08-09' } });
    await waitFor(() => expect(screen.getByTestId('heat-day').textContent).toMatch(/National Day \(Singapore\)/));
  });

  it('says when a newer calendar exists', async () => {
    const check = {
      schema: 1,
      latest: '4.1.0',
      used: '4.0.1',
      used_released: '2026-12-05',
      checked_utc: '2026-12-01T00:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input) === '/api/v1/holidays/source' ? new Response(JSON.stringify({ ok: true, check })) : serve()(input)
      )
    );
    render(
      <WithCaelus ctx={buildTestContext()}>
        <SeasonalityHeatmap365 />
      </WithCaelus>
    );
    await waitFor(() => expect(screen.getByTestId('heat-calendar').textContent).toMatch(/newer version exists \(4\.1\.0\)/));
  });

  it('says so when a calendar cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/index.json') ? new Response(index) : new Response('', { status: 503 })
      )
    );
    render(
      <WithCaelus ctx={buildTestContext()}>
        <SeasonalityHeatmap365 />
      </WithCaelus>
    );
    await screen.findByRole('option', { name: 'Singapore' });
    fireEvent.change(screen.getByLabelText('Add a country'), { target: { value: 'SG' } });
    await waitFor(() => expect(screen.getByTestId('heat-missing').textContent).toMatch(/Singapore/));
  });
});
