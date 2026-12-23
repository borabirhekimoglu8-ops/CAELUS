/** `GET /api/v1/holidays/source`: the last daily check of the holiday calendar, or null when there is none. */
import { jsonResponse, type PagesContext } from '../../_shared';
import { HOLIDAY_CHECK_URL, isHolidayCalendarCheck } from '../../../../src/domain/holidayCalendarCheck';
import { withReleaseMirror } from '../_release_mirror';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  let check: unknown = null;
  try {
    const res = await withReleaseMirror(context.env, fetch)(HOLIDAY_CHECK_URL, {
      signal: AbortSignal.timeout(3_000),
      cf: { cacheTtlByStatus: { '200-299': 3600, '404': 60, '500-599': 0 }, cacheEverything: true },
    } as RequestInit);
    if (res.ok) check = await res.json();
  } catch {
    // Unreachable: the screen says the calendar could not be checked.
  }
  return jsonResponse({ ok: true, check: isHolidayCalendarCheck(check) ? check : null });
}
