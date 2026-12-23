import { describe, expect, it, vi } from 'vitest';
import { checkHolidayCalendar } from '../../scripts/check-holiday-calendar';
import { holidayCalendarState } from '../../src/domain/holidayCalendarCheck';
import { onRequestGet } from '../../functions/api/v1/holidays/source';
import type { PagesContext } from '../../functions/api/_shared';

const NOW = new Date('2026-12-22T05:00:00Z');
const registry = (latest: string): typeof fetch =>
  (async () =>
    new Response(
      JSON.stringify({
        'dist-tags': { latest },
        time: { '4.0.1': '2026-12-05T19:02:10.586Z', '4.1.0': '2026-12-20T08:00:00.000Z' },
      })
    )) as typeof fetch;

describe('daily check of the holiday calendar', () => {
  it('says current while the used version is the latest one', async () => {
    const check = await checkHolidayCalendar('4.0.1', registry('4.0.1'), NOW);
    expect(holidayCalendarState('date-holidays 4.0.1', check, NOW.getTime())).toEqual({
      state: 'current',
      released: '2026-12-05',
      latest: '4.0.1',
      checkedUtc: NOW.toISOString(),
    });
  });

  it('reports a newer version', async () => {
    const check = await checkHolidayCalendar('4.0.1', registry('4.1.0'), NOW);
    expect(holidayCalendarState('date-holidays 4.0.1', check, NOW.getTime())).toMatchObject({
      state: 'newer_available',
      released: '2026-12-05',
      latest: '4.1.0',
    });
  });

  it('never says current without a recent check', async () => {
    const check = await checkHolidayCalendar('4.0.1', registry('4.0.1'), NOW);
    expect(holidayCalendarState('date-holidays 4.0.1', check, NOW.getTime() + 4 * 86_400_000).state).toBe('unknown');
    expect(holidayCalendarState('date-holidays 4.0.1', null, NOW.getTime()).state).toBe('unknown');
  });

  it('fails instead of publishing when the registry does not answer', async () => {
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(checkHolidayCalendar('4.0.1', down, NOW)).rejects.toThrow('HTTP 503');
  });

  it('is served by the edge, with null when nothing was published', async () => {
    const check = await checkHolidayCalendar('4.0.1', registry('4.0.1'), NOW);
    const call = async (answer: Response) => {
      vi.stubGlobal('fetch', vi.fn(async () => answer));
      const res = await onRequestGet({ request: new Request('https://x.test/api/v1/holidays/source'), env: {} } as PagesContext);
      vi.unstubAllGlobals();
      return res.json();
    };
    expect(await call(new Response(JSON.stringify(check)))).toEqual({ ok: true, check });
    expect(await call(new Response('', { status: 404 }))).toEqual({ ok: true, check: null });
  });
});
