/** What the world's ship cells say beyond the ships themselves, one line for each state present. */
import type { WorldCell } from '../../contracts/worldData';
import { pickLocaleText } from '../../i18n/activeLocale';

export function cellLines(cells: readonly WorldCell[]): string[] {
  const count = (status: WorldCell['status']) => cells.filter((c) => c.status === status).length;
  const lines: string[] = [];
  const none = count('no_reports');
  const skipped = count('not_asked');
  const failed = count('error');
  const cut = cells.filter((c) => c.truncated).length;
  if (none) lines.push(pickLocaleText({ tr: `${none} bölgeden bildirim yok: trafik ya da alıcı olmayabilir.`, en: `No reports from ${none} areas: there may be no traffic or no receiver.` }));
  if (skipped) lines.push(pickLocaleText({ tr: `${skipped} bölge sınır nedeniyle sorulmadı.`, en: `${skipped} areas were not asked because of the limit.` }));
  if (failed) lines.push(pickLocaleText({ tr: `${failed} bölgede kaynak yanıt vermedi.`, en: `The source failed for ${failed} areas.` }));
  if (cut) lines.push(pickLocaleText({ tr: `${cut} bölgede listenin bir kısmı geldi.`, en: `Only part of the list arrived for ${cut} areas.` }));
  return lines;
}
