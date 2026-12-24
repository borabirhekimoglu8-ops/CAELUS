/** The paper's data and its spoken bulletin, shared by the old market screen and its page on the horizon design. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  buildBulletin,
  dateLocaleFor,
  loadGazette,
  loadStraitWatch,
  peekGazette,
  peekStraitWatch,
  speechLangFor,
  type BulletinSegment,
  type GazetteItem,
  type GazettePayload,
  type GazetteSection,
  type LoadResult,
  type StraitWatchPayload,
} from '../../services/marketIntel';
import { bulletinHub } from '../../services/bulletinHub';
import { keepIfSame, usePolling } from '../../services/usePolling';
import { localizeGazettePublisher, marketWatchCopyFor } from './marketWatchCopy';

const REFRESH_MS = 5 * 60 * 1000;
const EMPTY_ITEMS: GazetteItem[] = [];
const EMPTY_SEGMENTS: BulletinSegment[] = [];
export const SECTION_ORDER: readonly GazetteSection[] = ['mevzuat', 'piyasa', 'bogaz', 'sosyal', 'sektor'];
export type SectionChoice = GazetteSection | 'all';

export const isSectionChoice = (value: unknown): value is SectionChoice =>
  value === 'all' || (SECTION_ORDER as readonly unknown[]).includes(value);

/** The stories of one section that hold the words looked for. */
export function searchStories(items: readonly GazetteItem[], section: SectionChoice, query: string, locale: string): GazetteItem[] {
  const tongue = dateLocaleFor(locale);
  const q = query.trim().toLocaleLowerCase(tongue);
  return items.filter((i) => {
    if (section !== 'all' && i.section !== section) return false;
    return !q || `${i.title} ${i.summary} ${i.source}`.toLocaleLowerCase(tongue).includes(q);
  });
}

export function useGazette(locale: string) {
  const c = marketWatchCopyFor(locale);
  const [gz, setGz] = useState<LoadResult<GazettePayload> | null>(() => peekGazette());
  const [straits, setStraits] = useState<LoadResult<StraitWatchPayload> | null>(() => peekStraitWatch());
  const [busy, setBusy] = useState(true);
  const [rate, setRate] = useState(1);
  const bulletin = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getState);
  const hubSegments = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getSegments);

  const refresh = useCallback(async () => {
    setBusy(true);
    const [g, s] = await Promise.all([loadGazette(), loadStraitWatch()]);
    setGz((prev) => keepIfSame(prev, g));
    setStraits((prev) => keepIfSame(prev, s));
    setBusy(false);
  }, []);
  usePolling(refresh, REFRESH_MS);

  const payload = gz?.data ?? null;
  const items = payload?.items ?? EMPTY_ITEMS;
  const lead = useMemo(() => {
    const top = items.slice(0, 8);
    return top.find((i) => i.image) ?? top[0] ?? null;
  }, [items]);

  const editionDate = useMemo(() => {
    if (!payload) return '';
    const d = new Date(`${payload.edition.date_iso}T12:00:00`);
    return d.toLocaleDateString(dateLocaleFor(locale), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }, [payload, locale]);

  const labels = useMemo(
    () => ({
      chromeLang: speechLangFor(locale),
      intro: c.bulletinIntro,
      sectionTitles: c.sections,
      sourcePrefix: c.bulletinSourcePrefix,
      outro: c.bulletinOutro,
    }),
    [c, locale]
  );
  const segments = useMemo(() => {
    if (!payload) return EMPTY_SEGMENTS;
    const picks: GazetteItem[] = [];
    for (const item of items) {
      if (item.section === 'sosyal') continue;
      picks.push({ ...item, source: localizeGazettePublisher(item.source, locale) });
      if (picks.length === 8) break;
    }
    return buildBulletin(payload.edition, picks, labels, 8, editionDate);
  }, [payload, items, labels, editionDate, locale]);

  // The bulletin lives in a shared hub, so it keeps playing when this page is closed.
  useEffect(() => {
    bulletinHub.load(segments);
  }, [segments]);

  const playBulletin = useCallback(() => {
    if (segments.length > 0) bulletinHub.playQueue(segments, 0);
  }, [segments]);

  const listenTo = (item: GazetteItem) => {
    if (!payload) return;
    const localized = { ...item, source: localizeGazettePublisher(item.source, locale) };
    const one = buildBulletin(payload.edition, [localized], labels, 1, editionDate).filter((s) => s.itemId === item.id);
    bulletinHub.playQueue(one, 0);
  };
  const chooseRate = (r: number) => {
    setRate(r);
    bulletinHub.setRate(r);
  };

  const currentSeg = (bulletin.status === 'idle' ? segments : hubSegments)[bulletin.index];
  return {
    c, gz, payload, items, lead, editionDate, straits: straits?.data?.straits ?? [], busy, refresh,
    bulletin, segments, currentSeg, currentItemId: bulletin.status === 'idle' ? null : (currentSeg?.itemId ?? null),
    rate, chooseRate, playBulletin, listenTo,
  };
}
