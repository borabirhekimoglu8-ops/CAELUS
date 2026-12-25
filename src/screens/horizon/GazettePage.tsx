/** The CAELUS gazette: the story of the day in the sky, the spoken bulletin on the water, the straits, the news and the rates under it. */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { bulletinHub } from '../../services/bulletinHub';
import { formatAge, type GazetteItem } from '../../services/marketIntel';
import { localizeGazettePublisher, localizeGazetteSource, localizeGazetteStrait } from '../../views/MarketWatch/marketWatchCopy';
import { isSectionChoice, searchStories, SECTION_ORDER, useGazette, type SectionChoice } from '../../views/MarketWatch/useGazette';
import { GAZETTE_COPY } from './gazetteCopy';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { PAGE_COPY } from './pageCopy';
import { useHorizonWords } from './words';

const SavedFilters = lazy(() => import('../../components/filters/SavedFiltersBar').then((m) => ({ default: m.SavedFiltersBar })));
const RATES = [1, 1.15, 1.3, 0.9];
const FIRST = 8;

/** Only an address of the web is opened; a source could send anything. */
const webAddress = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

/** Allows only the same-origin gazette image proxy (`/api/v1/market/img?...`) or explicit http(s) URLs. */
const storyImageUrl = (url: string | null) =>
  url && (/^\/api\/v1\/market\/img\?/i.test(url) || /^https?:\/\//i.test(url)) ? url : undefined;

function StoryPhoto({ src }: { readonly src: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (failed) return null;
  return <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

export function GazettePage({ place, onOpenStraits, onBack }: {
  readonly place: SeaPlace | null;
  readonly onOpenStraits: () => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('gazette', GAZETTE_COPY);
  const tongue = useHorizonWords('page', PAGE_COPY).locale;
  const { c, gz, payload, items, lead, editionDate, straits, busy, refresh, bulletin, segments, currentSeg, currentItemId, rate, chooseRate, playBulletin, listenTo } = useGazette(locale);
  const [section, setSection] = useState<SectionChoice>('all');
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const saved = useMemo(() => readBrowserFeatureFlags().saved_filters, []);
  const found = useMemo(() => searchStories(items, section, query, locale), [items, section, query, locale]);
  const shown = all || query.trim() ? found : found.slice(0, FIRST);

  const number = (n: number, digits = 0) => n.toLocaleString(tongue, { maximumFractionDigits: digits });
  const moment = (iso: string | null, options: Intl.DateTimeFormatOptions) => {
    const at = new Date(iso ?? NaN);
    return Number.isNaN(at.getTime()) ? null : at.toLocaleString(tongue, options);
  };
  const published = (iso: string) => moment(iso, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }) ?? '';
  const about = (item: GazetteItem) =>
    [localizeGazettePublisher(item.source, locale), published(item.published_at), item.flags.includes('resmî') ? c.official : '', item.flags.includes('uyarı') ? c.flashAlert : '']
      .filter(Boolean).join(', ');

  if (!payload) {
    return (
      <HorizonPage
        testId="gazette-page"
        screen="market_watch"
        title={busy ? copy.loading : copy.failed}
        place={place}
        onBack={onBack}
        lead={!busy && (
          <>
            <p>{copy.failedNote}</p>
            <button type="button" className="hp-act" data-testid="gazette-retry" onClick={() => void refresh()}>{c.retry}</button>
          </>
        )}
      >
        {null}
      </HorizonPage>
    );
  }

  const asOf = gz?.asOf ?? payload.fetched_at;
  const leadHref = lead ? webAddress(lead.url) : undefined;
  const queue = segments.filter((s) => s.itemId);
  const idle = bulletin.status === 'idle';
  return (
    <HorizonPage
      testId="gazette-page"
      screen="market_watch"
      title={lead?.title ?? c.empty}
      place={place}
      onBack={onBack}
      lead={
        <>
          {lead && <p>{copy.lead(localizeGazettePublisher(lead.source, locale), formatAge(lead.age_minutes, c.age), number(items.length))}</p>}
          <div className="hp-row">
            {idle ? (
              <button type="button" className="hp-act" data-testid="gazette-play" disabled={!bulletin.supported || queue.length === 0} onClick={playBulletin}>{copy.listen}</button>
            ) : (
              <>
                {bulletin.status === 'playing' ? (
                  <button type="button" className="hp-act" data-testid="gazette-pause" onClick={() => bulletinHub.pause()}>{c.bulletinPause}</button>
                ) : (
                  <button type="button" className="hp-act" data-testid="gazette-resume" onClick={() => bulletinHub.resume()}>{c.bulletinResume}</button>
                )}
                <button type="button" className="hp-word" onClick={() => bulletinHub.prev()}>{c.bulletinPrev}</button>
                <button type="button" className="hp-word" onClick={() => bulletinHub.next()}>{c.bulletinNext}</button>
                <button type="button" className="hp-word" data-testid="gazette-stop" onClick={() => bulletinHub.stop()}>{c.bulletinStop}</button>
              </>
            )}
            <button type="button" className="hp-word" data-testid="gazette-rate" onClick={() => chooseRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}>
              {`${c.bulletinRate} ${number(rate, 2)}×`}
            </button>
            {leadHref && <a className="hp-word" data-testid="gazette-lead" href={leadHref} target="_blank" rel="noopener noreferrer">{copy.read}</a>}
          </div>
          {!bulletin.supported && <small>{c.bulletinUnsupported}</small>}
          {!idle && (
            <small data-testid="gazette-now" aria-live="polite">
              {`${c.bulletinNow}: ${currentSeg?.text ?? ''}`}
              {bulletin.voiceName && ` (${c.bulletinVoice}: ${bulletin.voiceName})`}
            </small>
          )}
          <small data-testid="gazette-as-of" className={gz?.fromCache && !busy ? 'hp-late' : undefined}>
            {gz?.fromCache && !busy
              ? copy.kept(published(asOf))
              : copy.fresh(moment(asOf, { hour: '2-digit', minute: '2-digit', hour12: false }) ?? '', editionDate, String(payload.edition.issue_no))}
          </small>
        </>
      }
    >
      {straits.length > 0 && (
        <PageSection title={copy.straits} note={copy.straitsNote} testId="gazette-straits">
          <PageRows
            rows={straits.map((s) => ({
              name: localizeGazetteStrait(s, locale),
              value: s.coverage === 'none' || s.coverage === 'region_only' ? c.straitsNoCoverage : copy.strait(number(s.queue_total), number(s.in_transit)),
            }))}
          />
          <button type="button" className="hp-word" data-testid="gazette-open-straits" onClick={onOpenStraits}>{c.openStraits}</button>
        </PageSection>
      )}

      <PageSection
        title={copy.news}
        note={copy.newsNote}
        testId="gazette-news"
      >
        <label className="hp-ask">
          <span className="hp-hidden">{c.searchPlaceholder}</span>
          <input type="search" value={query} placeholder={c.searchPlaceholder} data-testid="gazette-search" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="hp-tabs" role="group" aria-label={copy.news}>
          {(['all', ...SECTION_ORDER] as const).map((s) => (
            <button key={s} type="button" data-testid={`gazette-tab-${s}`} aria-pressed={section === s} onClick={() => { setSection(s); setAll(false); }}>
              {`${s === 'all' ? c.filterAll : c.sections[s]} ${number(s === 'all' ? items.length : (payload.counts?.[s] ?? 0))}`}
            </button>
          ))}
        </div>
        {saved && (
          <Suspense fallback={null}>
            <div className="hp-old">
              <SavedFilters
                screen="market"
                currentQuery={{ section, query }}
                onApply={(q) => {
                  if (isSectionChoice(q.section)) setSection(q.section);
                  if (typeof q.query === 'string') setQuery(q.query);
                }}
              />
            </div>
          </Suspense>
        )}
        {section !== 'all' && <p>{c.sectionBlurbs[section]}</p>}
        {shown.length === 0 ? (
          <p data-testid="gazette-empty">{`${c.empty}. ${c.emptyHint}`}</p>
        ) : (
          <ul className="hp-list hp-news" data-testid="gazette-stories">
            {shown.map((item) => {
              const photo = storyImageUrl(item.image);
              return (
                <li key={item.id} aria-current={currentItemId === item.id || undefined} data-urgent={item.flags.includes('uyarı') || undefined}>
                  <div>
                    <a href={webAddress(item.url)} target="_blank" rel="noopener noreferrer">{item.title}</a>
                    {item.summary && <p>{item.summary}</p>}
                    <small>{about(item)}</small>
                    {item.also_in.length > 0 && (
                      <small>{`${c.alsoIn}: ${item.also_in.slice(0, 4).map((src) => localizeGazettePublisher(src, locale)).join(', ')}`}</small>
                    )}
                    <button type="button" className="hp-word" data-testid={`gazette-listen-${item.id}`} disabled={!bulletin.supported} onClick={() => listenTo(item)}>
                      {c.listenItem}<span className="hp-hidden">{`: ${item.title}`}</span>
                    </button>
                  </div>
                  {photo && <StoryPhoto src={photo} />}
                </li>
              );
            })}
          </ul>
        )}
        {shown.length < found.length && (
          <button type="button" className="hp-word" data-testid="gazette-rest" onClick={() => setAll(true)}>{copy.rest(number(found.length - shown.length))}</button>
        )}
      </PageSection>

      {queue.length > 0 && (
        <PageSection title={copy.queue} note={c.bulletinSub} testId="gazette-queue">
          <ol className="hp-list">
            {queue.map((s, i) => (
              <li key={s.id} aria-current={currentItemId === s.itemId || undefined}>
                <button type="button" className="hp-word" disabled={!bulletin.supported} onClick={() => bulletinHub.playQueue(segments, i + 1)}>
                  {`${number(i + 1)}. ${items.find((x) => x.id === s.itemId)?.title ?? ''}`}
                </button>
              </li>
            ))}
          </ol>
        </PageSection>
      )}

      {payload.fx && (() => {
        const fx = payload.fx;
        return (
          <PageSection title={c.fxHeading} note={c.fxNote} testId="gazette-rates">
            <PageRows
              rows={fx.pairs.map((p) => ({
                name: `1 ${fx.base}, ${p.code}`,
                value: number(p.rate, 4),
                note: p.change_pct === null ? null : copy.change(`${p.change_pct > 0 ? '+' : ''}${number(p.change_pct, 2)}%`),
              }))}
            />
          </PageSection>
        );
      })()}

      <PageSection title={c.sourcesHeading} note={c.rightsNote} testId="gazette-sources">
        <PageRows
          rows={payload.sources.map((s) => ({
            name: localizeGazetteSource(s, locale),
            value: s.ok ? copy.stories(number(s.count)) : <span className="hp-late" title={s.error ?? undefined}>{c.sourceFail}</span>,
          }))}
        />
        <button type="button" className="hp-word" data-testid="gazette-refresh" disabled={busy} onClick={() => void refresh()}>{c.refresh}</button>
      </PageSection>
    </HorizonPage>
  );
}
