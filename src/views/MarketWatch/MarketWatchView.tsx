import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ExternalLink, Pause, Play, RefreshCw, Search, SkipBack, SkipForward, Square, Volume2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import {
  buildBulletin,
  formatAge,
  loadGazette,
  dateLocaleFor,
  speechLangFor,
  straitDisplayName,
  peekGazette,
  peekStraitWatch,
  loadStraitWatch,
  type BulletinSegment,
  type GazetteItem,
  type GazettePayload,
  type GazetteSection,
  type LoadResult,
  type StraitWatchPayload,
} from '../../services/marketIntel';
import { bulletinHub } from '../../services/bulletinHub';
import { keepIfSame, usePolling } from '../../services/usePolling';
import { ARCHIVE_PHOTOS, marketWatchCopyFor, type MarketWatchCopy } from './marketWatchCopy';
import './marketWatch.css';

const SavedFiltersBarLazy = lazy(() =>
  import('../../components/filters/SavedFiltersBar').then((m) => ({ default: m.SavedFiltersBar }))
);

const REFRESH_MS = 5 * 60 * 1000;
const EMPTY_ITEMS: GazetteItem[] = [];
const EMPTY_SEGMENTS: BulletinSegment[] = [];
const SECTION_ORDER: GazetteSection[] = ['mevzuat', 'piyasa', 'bogaz', 'sosyal', 'sektor'];

interface MarketWatchViewProps {
  onOpenStraits?: () => void;
}

function formatClock(iso: string | null, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(dateLocaleFor(locale), { hour: '2-digit', minute: '2-digit' });
}

const Thumb: React.FC<{ item: GazetteItem; c: MarketWatchCopy; className?: string; typographic?: boolean }> = ({ item, c, className, typographic }) => {
  const [failed, setFailed] = useState(false);
  const own = item.image && !failed ? item.image : null;
  // A story without its own picture gets a typographic card instead of an unrelated stock photo.
  if (!own && typographic) {
    return (
      <div className={`mw-thumb mw-thumb-type ${className ?? ''}`} data-section={item.section}>
        <span className="mw-type-section">{c.sections[item.section]}</span>
        <span className="mw-type-source">{item.source}</span>
      </div>
    );
  }
  return (
    <div className={`mw-thumb ${own ? '' : 'mw-thumb-archive'} ${className ?? ''}`}>
      <img
        src={own ?? ARCHIVE_PHOTOS[item.section]}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
      {own ? null : <span className="mw-thumb-tag">{c.archivePhoto}</span>}
    </div>
  );
};

const Meta: React.FC<{ item: GazetteItem; c: MarketWatchCopy }> = ({ item, c }) => (
  <div className="mw-meta">
    <span className="mw-src">{item.source}</span>
    <span className="mw-dot" />
    <time dateTime={item.published_at}>{formatAge(item.age_minutes, c.age)}</time>
    {item.flags.includes('resmî') ? <span className="mw-badge mw-badge-official">{c.official}</span> : null}
    {item.flags.includes('uyarı') ? <span className="mw-badge mw-badge-alert">{c.flashAlert}</span> : null}
  </div>
);

export const MarketWatchView: React.FC<MarketWatchViewProps> = ({ onOpenStraits }) => {
  const { locale } = useI18n();
  const c = marketWatchCopyFor(locale);

  const [gz, setGz] = useState<LoadResult<GazettePayload> | null>(() => peekGazette());
  const [straits, setStraits] = useState<LoadResult<StraitWatchPayload> | null>(() => peekStraitWatch());
  const [busy, setBusy] = useState(true);
  const [section, setSection] = useState<GazetteSection | 'all'>('all');
  const [query, setQuery] = useState('');
  const savedFiltersEnabled = useMemo(() => readBrowserFeatureFlags().saved_filters, []);
  const bulletin = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getState);
  const hubSegments = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getSegments);
  const [rate, setRate] = useState(1);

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

  const flash = useMemo(
    () => [...items].sort((a, b) => a.age_minutes - b.age_minutes).slice(0, 8),
    [items]
  );

  const editionDate = useMemo(() => {
    if (!payload) return '';
    const d = new Date(`${payload.edition.date_iso}T12:00:00`);
    return d.toLocaleDateString(dateLocaleFor(locale), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }, [payload, locale]);

  const segments = useMemo(() => {
    if (!payload) return EMPTY_SEGMENTS;
    const picks = items.filter((i) => i.section !== 'sosyal').slice(0, 8);
    return buildBulletin(
      payload.edition,
      picks,
      {
        chromeLang: speechLangFor(locale),
        intro: c.bulletinIntro,
        sectionTitles: c.sections,
        sourcePrefix: c.bulletinSourcePrefix,
        outro: c.bulletinOutro,
      },
      8,
      editionDate
    );
  }, [payload, items, c, locale, editionDate]);

  // The bulletin lives in a shared hub, so it keeps playing when this page is closed.
  useEffect(() => {
    bulletinHub.load(segments);
  }, [segments]);

  const listenTo = (item: GazetteItem) => {
    if (!payload) return;
    const one = buildBulletin(
      payload.edition,
      [item],
      {
        chromeLang: speechLangFor(locale),
        intro: c.bulletinIntro,
        sectionTitles: c.sections,
        sourcePrefix: c.bulletinSourcePrefix,
        outro: c.bulletinOutro,
      },
      1,
      editionDate
    ).filter((s) => s.itemId === item.id);
    bulletinHub.playQueue(one, 0);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale === 'tr' ? 'tr' : 'en');
    return items.filter((i) => {
      if (section !== 'all' && i.section !== section) return false;
      if (!q) return true;
      return `${i.title} ${i.summary} ${i.source}`.toLocaleLowerCase(locale === 'tr' ? 'tr' : 'en').includes(q);
    });
  }, [items, section, query, locale]);

  const gridItems = useMemo(
    () => (section === 'all' && !query.trim() && lead ? filtered.filter((i) => i.id !== lead.id) : filtered),
    [filtered, section, query, lead]
  );

  const social = useMemo(() => items.filter((i) => i.section === 'sosyal').slice(0, 12), [items]);
  const regulation = useMemo(() => items.filter((i) => i.section === 'mevzuat').slice(0, 8), [items]);

  const speaking = bulletin.status === 'playing';
  const playing = bulletin.status === 'idle' ? segments : hubSegments;
  const currentSeg = playing[bulletin.index];
  const currentItemId = bulletin.status === 'idle' ? null : (currentSeg?.itemId ?? null);

  const strait = straits?.data?.straits ?? [];

  if (!payload) {
    return (
      <section className="mw-root" data-testid="market-watch-view">
        <div className="mw-paper mw-state">
          <div className="mw-masthead-name">{c.brand}</div>
          <p className="mw-state-line">{busy ? c.loading : c.loadFailed}</p>
          {busy ? <div className="mw-eq mw-eq-on" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 55}ms` }} />)}</div> : null}
          {!busy ? (
            <button type="button" className="mw-btn mw-btn-solid" onClick={() => void refresh()}>
              <RefreshCw size={14} />
              <span>{c.retry}</span>
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className="mw-root" data-testid="market-watch-view">
      <div className="mw-paper">
        <header className="mw-masthead">
          <div className="mw-masthead-side">
            <div className="mw-date">{editionDate.split(',')[0]}</div>
            <div className="mw-date-sub">{editionDate.split(',').slice(1).join(',').trim() || editionDate}</div>
            <div className="mw-issue">{`${c.issueLabel} ${payload.edition.issue_no}`}</div>
          </div>
          <div className="mw-masthead-center">
            <h2 className="mw-masthead-name" data-testid="market-watch-masthead">{c.brand}</h2>
            <div className="mw-stage-name">{c.stageName}</div>
          </div>
          <div className="mw-masthead-side mw-masthead-right">
            <span className={`mw-live ${gz?.fromCache ? 'mw-live-cached' : ''}`} data-testid="market-watch-live-badge">
              <i />
              {gz?.fromCache ? c.cachedLive : c.live}
            </span>
            <div className="mw-date-sub">{`${c.editionLabel} · ${formatClock(gz?.asOf ?? payload.fetched_at, locale)}`}</div>
            <button type="button" className="mw-btn" onClick={() => void refresh()} disabled={busy} data-testid="market-watch-refresh">
              <RefreshCw size={13} className={busy ? 'mw-spin' : ''} />
              <span>{c.refresh}</span>
            </button>
          </div>
        </header>

        <div className="mw-strip" data-testid="market-watch-strip">
          {payload.fx ? (
            <div className="mw-strip-group" title={c.fxNote}>
              <span className="mw-strip-label">{c.fxHeading}</span>
              {payload.fx.pairs.map((p) => (
                <span key={p.code} className="mw-quote">
                  <b>{`EUR/${p.code}`}</b>
                  <span>{p.rate.toLocaleString(dateLocaleFor(locale), { maximumFractionDigits: 4 })}</span>
                  {p.change_pct !== null ? (
                    <em className={p.change_pct > 0 ? 'mw-up' : p.change_pct < 0 ? 'mw-down' : ''}>
                      {`${p.change_pct > 0 ? '+' : ''}${p.change_pct.toFixed(2)}%`}
                    </em>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
          {strait.length > 0 ? (
            <div className="mw-strip-group">
              <span className="mw-strip-label">{c.straitsHeading}</span>
              {strait.map((s) => (
                <span key={s.id} className="mw-quote">
                  <b>{locale === 'tr' ? s.name.replace(' Boğazı', '') : straitDisplayName(s, locale)}</b>
                  {s.coverage === 'none' || s.coverage === 'region_only' ? (
                    <span className="mw-muted">{c.straitsNoCoverage}</span>
                  ) : (
                    <span>{`${s.queue_total} ${c.straitsQueue} · ${s.in_transit} ${c.straitsTransit}`}</span>
                  )}
                </span>
              ))}
              {onOpenStraits ? (
                <button type="button" className="mw-link" onClick={onOpenStraits} data-testid="market-watch-open-straits">
                  {c.openStraits}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="mw-ticker" aria-hidden="true">
          <span className="mw-ticker-head">{c.flashHeading}</span>
          <div className="mw-ticker-track">
            <div className="mw-ticker-run">
              {[...flash, ...flash].map((f, i) => (
                <span key={`${f.id}-${i}`} className="mw-ticker-item">
                  <b>{f.source}</b>
                  {f.title}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mw-front">
          {lead ? (
            <article className="mw-lead" data-testid="market-watch-lead">
              <Thumb item={lead} c={c} className="mw-lead-thumb" />
              <div className="mw-lead-body">
                <div className="mw-kicker">{`${c.leadLabel} · ${c.sections[lead.section]}`}</div>
                <h3 className="mw-lead-title">
                  <a href={lead.url} target="_blank" rel="noopener noreferrer">{lead.title}</a>
                </h3>
                {lead.summary ? <p className="mw-lead-sum">{lead.summary}</p> : null}
                <Meta item={lead} c={c} />
                {lead.also_in.length > 0 ? <div className="mw-also">{`${c.alsoIn}: ${lead.also_in.slice(0, 4).join(', ')}`}</div> : null}
              </div>
            </article>
          ) : null}

          <aside className={`mw-bulletin ${speaking ? 'mw-bulletin-on' : ''}`} data-testid="market-watch-bulletin">
            <div className="mw-bulletin-head">
              <Volume2 size={15} />
              <span>{c.bulletinHeading}</span>
            </div>
            <p className="mw-bulletin-sub">{c.bulletinSub}</p>
            <div className={`mw-eq ${speaking ? 'mw-eq-on' : ''}`} aria-hidden="true">
              {Array.from({ length: 32 }, (_, i) => (
                <i key={i} style={{ animationDelay: `${(i * 47) % 600}ms` }} />
              ))}
            </div>
            <div className="mw-now">
              <span className="mw-now-label">{bulletin.status === 'idle' ? c.bulletinIdle : c.bulletinNow}</span>
              <span className="mw-now-text" data-testid="market-watch-now-reading">
                {bulletin.status === 'idle' ? (segments[1]?.text.split('. ')[1] ?? '') : (currentSeg?.text ?? '')}
              </span>
            </div>
            {!bulletin.supported ? <p className="mw-warn">{c.bulletinUnsupported}</p> : null}
            <div className="mw-controls">
              <button type="button" className="mw-ctl" aria-label={c.bulletinPrev} onClick={() => bulletinHub.prev()} disabled={bulletin.status === 'idle'}>
                <SkipBack size={15} />
              </button>
              {bulletin.status === 'playing' ? (
                <button type="button" className="mw-ctl mw-ctl-main" aria-label={c.bulletinPause} onClick={() => bulletinHub.pause()} data-testid="market-watch-pause">
                  <Pause size={18} />
                </button>
              ) : bulletin.status === 'paused' ? (
                <button type="button" className="mw-ctl mw-ctl-main" aria-label={c.bulletinResume} onClick={() => bulletinHub.resume()}>
                  <Play size={18} />
                </button>
              ) : (
                <button type="button" className="mw-ctl mw-ctl-main" aria-label={c.bulletinPlay} onClick={() => bulletinHub.play(0)} disabled={!bulletin.supported || segments.length === 0} data-testid="market-watch-play">
                  <Play size={18} />
                </button>
              )}
              <button type="button" className="mw-ctl" aria-label={c.bulletinNext} onClick={() => bulletinHub.next()} disabled={bulletin.status === 'idle'}>
                <SkipForward size={15} />
              </button>
              <button type="button" className="mw-ctl" aria-label={c.bulletinStop} onClick={() => bulletinHub.stop()} disabled={bulletin.status === 'idle'}>
                <Square size={14} />
              </button>
              <label className="mw-rate">
                <span>{c.bulletinRate}</span>
                <select
                  value={rate}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    setRate(r);
                    bulletinHub.setRate(r);
                  }}
                >
                  <option value={0.9}>{'0.9×'}</option>
                  <option value={1}>{'1×'}</option>
                  <option value={1.15}>{'1.15×'}</option>
                  <option value={1.3}>{'1.3×'}</option>
                </select>
              </label>
            </div>
            {bulletin.voiceName ? <div className="mw-voice">{`${c.bulletinVoice}: ${bulletin.voiceName}`}</div> : null}
            <ol className="mw-queue">
              {segments
                .filter((s) => s.itemId)
                .map((s, i) => {
                  const it = items.find((x) => x.id === s.itemId);
                  if (!it) return null;
                  return (
                    <li key={s.id} className={currentItemId === s.id ? 'mw-queue-cur' : ''}>
                      <button type="button" onClick={() => bulletinHub.playQueue(segments, i + 1)}>
                        <span className="mw-queue-n">{i + 1}</span>
                        <span>{it.title}</span>
                      </button>
                    </li>
                  );
                })}
            </ol>
          </aside>
        </div>

        <nav className="mw-tabs" aria-label={c.stageName} data-testid="market-watch-sections">
          <button type="button" className={section === 'all' ? 'is-on' : ''} onClick={() => setSection('all')}>
            <span>{c.filterAll}</span>
            <em>{items.length}</em>
          </button>
          {SECTION_ORDER.map((s) => (
            <button key={s} type="button" className={section === s ? 'is-on' : ''} onClick={() => setSection(s)} data-testid={`market-watch-tab-${s}`}>
              <span>{c.sections[s]}</span>
              <em>{payload.counts[s]}</em>
            </button>
          ))}
          <label className="mw-search">
            <Search size={14} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.searchPlaceholder} aria-label={c.searchPlaceholder} />
          </label>
        </nav>

        {savedFiltersEnabled && (
          <Suspense fallback={null}>
            <SavedFiltersBarLazy
              screen="market"
              currentQuery={{ section, query }}
              onApply={(q) => {
                if (
                  q.section === 'all' ||
                  (typeof q.section === 'string' && (SECTION_ORDER as string[]).includes(q.section))
                ) {
                  setSection(q.section as GazetteSection | 'all');
                }
                if (typeof q.query === 'string') setQuery(q.query);
              }}
            />
          </Suspense>
        )}

        {section !== 'all' ? <p className="mw-blurb">{c.sectionBlurbs[section]}</p> : null}

        {gridItems.length === 0 ? (
          <div className="mw-empty">
            <strong>{c.empty}</strong>
            <span>{c.emptyHint}</span>
          </div>
        ) : (
          <div className="mw-grid" data-testid="market-watch-grid">
            {gridItems.slice(0, 36).map((it) => (
              <article key={it.id} className={`mw-card ${currentItemId === it.id ? 'mw-card-reading' : ''}`} data-section={it.section}>
                <Thumb item={it} c={c} typographic />
                <div className="mw-card-body">
                  <div className="mw-kicker">{c.sections[it.section]}</div>
                  <h4 className="mw-card-title">
                    <a href={it.url} target="_blank" rel="noopener noreferrer">{it.title}</a>
                  </h4>
                  {it.summary ? <p className="mw-card-sum">{it.summary}</p> : null}
                  <Meta item={it} c={c} />
                  <button type="button" className="mw-listen" onClick={() => listenTo(it)} data-testid={`market-watch-listen-${it.id}`}>
                    <Volume2 size={13} />
                    <span>{c.listenItem}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {section === 'all' && !query.trim() && regulation.length > 0 ? (
          <section className="mw-block" data-testid="market-watch-regulation">
            <h3 className="mw-block-title">{c.regulationHeading}</h3>
            <ul className="mw-rules">
              {regulation.map((r) => (
                <li key={r.id}>
                  <time dateTime={r.published_at}>{new Date(r.published_at).toLocaleDateString(dateLocaleFor(locale), { day: '2-digit', month: 'short' })}</time>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">
                    {r.title}
                    <ExternalLink size={12} />
                  </a>
                  <span className="mw-src">{r.source}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {section === 'all' && !query.trim() && social.length > 0 ? (
          <section className="mw-block" data-testid="market-watch-social">
            <h3 className="mw-block-title">{c.socialHeading}</h3>
            <div className="mw-social">
              {social.map((s) => (
                <a key={s.id} className="mw-post" href={s.url} target="_blank" rel="noopener noreferrer">
                  <span className="mw-post-src">{s.source}</span>
                  <span className="mw-post-text">{s.title}</span>
                  <time dateTime={s.published_at}>{formatAge(s.age_minutes, c.age)}</time>
                </a>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="mw-foot" data-testid="market-watch-sources">
          <h3 className="mw-block-title">{c.sourcesHeading}</h3>
          <ul className="mw-sources">
            {payload.sources.map((s) => (
              <li key={s.id} className={s.ok ? 'is-ok' : 'is-fail'} title={s.error ?? ''}>
                <i />
                <span>{straitDisplayName(s, locale)}</span>
                <em>{s.ok ? `${s.count} · ${s.ms} ms` : c.sourceFail}</em>
              </li>
            ))}
          </ul>
          <p className="mw-rights">{c.rightsNote}</p>
        </footer>
      </div>
    </section>
  );
};

