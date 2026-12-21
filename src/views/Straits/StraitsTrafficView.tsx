import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import { useI18n } from '../../i18n';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { WorldMonitorTab } from '../../components/WorldMonitorTab';
import {
  formatAgeSeconds,
  loadStraitWatch,
  dateLocaleFor,
  localizeStraitText,
  straitDisplayName,
  straitTreatyLabel,
  peekStraitWatch,
  type LoadResult,
  type StraitVesselRole,
  type StraitWatchPayload,
  type StraitWatchSummary,
  type StraitWatchVessel,
} from '../../services/marketIntel';
import { keepIfSame, usePolling } from '../../services/usePolling';
import { recordStraitTrend, type TrendPoint } from '../../services/straitTrend';
import { STRAIT_RISK_THRESHOLDS } from '../../theme/caelusPalette';
import { StraitsMap } from './StraitsMap';
import { GlobalChokepointsSection } from './GlobalChokepointsSection';
import { ROLE_COLORS, straitsCopyFor, type StraitsCopy } from './straitsCopy';
import { LivingMaritimeCover } from '../../components/ocean/LivingMaritimeCover';
import './straits.css';

const SavedFiltersBarLazy = lazy(() =>
  import('../../components/filters/SavedFiltersBar').then((m) => ({ default: m.SavedFiltersBar }))
);

const REFRESH_MS = 30_000;
const ROLE_ORDER: Record<StraitVesselRole, number> = {
  transit_forward: 0,
  transit_backward: 1,
  anchored_queue: 2,
  moored_or_other: 3,
};

type RoleFilter = 'all' | 'transit' | 'queue';

function formatClock(iso: string | null, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(dateLocaleFor(locale), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function num(v: number | null, digits = 1): string {
  return v === null ? '—' : v.toFixed(digits);
}

const TrendChart: React.FC<{ points: TrendPoint[]; c: StraitsCopy }> = ({ points, c }) => {
  if (points.length < 2) return <p className="st-muted st-hint">{c.trendBuilding}</p>;
  const w = 320;
  const h = 64;
  const pad = 4;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const maxQ = Math.max(1, ...points.map((p) => p.queue));
  const maxT = Math.max(1, ...points.map((p) => p.transit));
  const x = (t: number) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (w - 2 * pad);
  const y = (v: number, max: number) => h - pad - (v / max) * (h - 2 * pad);
  const path = (key: 'queue' | 'transit', max: number) =>
    points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p[key], max).toFixed(1)}`).join(' ');
  return (
    <figure className="st-trend" data-testid="straits-trend">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={c.trendTitle} preserveAspectRatio="none">
        <path d={path('queue', maxQ)} fill="none" stroke="#f87171" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        <path d={path('transit', maxT)} fill="none" stroke="#60a5fa" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption>
        <span style={{ color: '#f87171' }}>{`${c.trendQueue} · ${points[points.length - 1].queue} (max ${maxQ})`}</span>
        <span style={{ color: '#60a5fa' }}>{`${c.trendTransit} · ${points[points.length - 1].transit} (max ${maxT})`}</span>
        <span className="st-muted">{c.trendCaption(points.length, Math.max(1, Math.round((t1 - t0) / 60000)))}</span>
      </figcaption>
    </figure>
  );
};

export interface StraitsTrafficViewProps {
  oceanIntroEnabled?: boolean;
}

export const StraitsTrafficView: React.FC<StraitsTrafficViewProps> = ({
  oceanIntroEnabled = true,
}) => {
  const { locale } = useI18n();
  const c = straitsCopyFor(locale);
  const loc = useCallback((text: string) => localizeStraitText(text, locale), [locale]);

  const [res, setRes] = useState<LoadResult<StraitWatchPayload> | null>(() => peekStraitWatch());
  const [busy, setBusy] = useState(true);
  const [straitId, setStraitId] = useState('istanbul');
  const [selected, setSelected] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');
  const savedFiltersEnabled = useMemo(() => readBrowserFeatureFlags().saved_filters, []);
  const [viewRequest, setViewRequest] = useState<{ kind: 'all' | 'anchorage' | 'strait'; n: number } | null>(null);
  const [trend, setTrend] = useState<Record<string, TrendPoint[]>>({});

  const refresh = useCallback(async () => {
    setBusy(true);
    const next = await loadStraitWatch();
    setRes((prev) => keepIfSame(prev, next));
    setBusy(false);
  }, []);

  usePolling(refresh, REFRESH_MS);

  const payload = res?.data ?? null;

  useEffect(() => {
    if (payload) setTrend(recordStraitTrend(payload));
  }, [payload]);
  const strait: StraitWatchSummary | null = payload?.straits.find((s) => s.id === straitId) ?? payload?.straits[0] ?? null;

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return (payload?.vessels ?? [])
      .filter((v) => (strait ? v.strait_id === strait.id : true))
      .filter((v) => {
        if (roleFilter === 'transit') return v.role === 'transit_forward' || v.role === 'transit_backward';
        if (roleFilter === 'queue') return v.role === 'anchored_queue';
        return true;
      })
      .filter((v) => !q || `${v.name} ${v.mmsi} ${v.destination} ${v.category}`.toLocaleLowerCase('tr').includes(q))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.sog_knots - a.sog_knots || a.name.localeCompare(b.name));
  }, [payload, strait, roleFilter, query]);

  const roleLabel = (v: StraitWatchVessel): string => {
    if (!strait) return c.roles[v.role];
    if (v.role === 'transit_forward') return loc(strait.forward_label);
    if (v.role === 'transit_backward') return loc(strait.backward_label);
    return c.roles[v.role];
  };

  const operator = (
    <details className="st-operator" data-testid="straits-operator-details">
      <summary>
        <ChevronDown size={14} />
        <span>{c.operatorTitle}</span>
        <em>{c.operatorHint}</em>
      </summary>
      <div className="st-operator-body">
        <WorldMonitorTab />
      </div>
    </details>
  );

  if (!payload || !strait) {
    return (
      <section className="st-root" data-testid="straits-view">
        <div className="st-state">
          <h2 className="st-title">{c.title}</h2>
          <p>{busy ? c.loading : c.loadFailed}</p>
          {!busy ? (
            <button type="button" className="st-btn" onClick={() => void refresh()}>
              <RefreshCw size={14} />
              <span>{c.retry}</span>
            </button>
          ) : null}
        </div>
        <GlobalChokepointsSection locale={locale} />
        {operator}
      </section>
    );
  }

  const fwd = strait.transit_forward;
  const bwd = strait.transit_backward;
  const split = fwd + bwd > 0 ? (fwd / (fwd + bwd)) * 100 : 50;
  const w = strait.weather;
  const ageUnits = { sec: c.units.sec, min: c.units.min, none: c.units.none };

  return (
    <section className="st-root" data-testid="straits-view">
      {oceanIntroEnabled && (
        <LivingMaritimeCover
          variant="bosphorus"
          locale={locale}
          heightPx={172}
          liveBadgeText={`${strait.in_transit} ${c.inTransit} · ${strait.queue_total} ${c.atAnchor}`}
        />
      )}
      <header className="st-head">
        <div>
          <h2 className="st-title">{c.title}</h2>
          <p className="st-sub">{c.subtitle}</p>
        </div>
        <div className="st-head-right">
          <span className={`st-live ${res?.fromCache ? 'st-live-cached' : ''}`} data-testid="straits-live-badge">
            <i />
            {res?.fromCache ? c.cachedLive : c.live}
          </span>
          <span className="st-muted">{`${c.updated} ${formatClock(res?.asOf ?? payload.fetched_at, locale)}`}</span>
          <button type="button" className="st-btn" onClick={() => void refresh()} disabled={busy} data-testid="straits-refresh">
            <RefreshCw size={13} className={busy ? 'st-spin' : ''} />
            <span>{c.refresh}</span>
          </button>
        </div>
      </header>

      <div className="st-chips" role="tablist">
        {payload.straits.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={s.id === strait.id}
            className={`st-chip ${s.id === strait.id ? 'is-on' : ''}`}
            data-risk={s.risk_level}
            onClick={() => {
              setStraitId(s.id);
              setSelected(null);
            }}
            data-testid={`straits-chip-${s.id}`}
          >
            <i className={`st-risk st-risk-${s.risk_level}`} aria-hidden="true" />
            <span className="st-chip-name">{straitDisplayName(s, locale)}</span>
            <span className="st-chip-risk-tag" data-risk={s.risk_level} data-testid={`straits-chip-risk-${s.id}`}>
              {c.riskLabels[s.risk_level]}
            </span>
            <span className="st-chip-stats">
              {s.coverage === 'strait' ? `${s.in_transit} ${c.inTransit.toLowerCase()} · ${s.queue_total} ${c.atAnchor.split(' ')[0].toLowerCase()}` : c.coverageNote}
            </span>
          </button>
        ))}
      </div>

      {strait.coverage !== 'strait' ? (
        <div className="st-banner" data-testid="straits-coverage-banner">
          {strait.coverage === 'region_only' ? c.coverageRegion : c.coverageNone}
        </div>
      ) : null}

      <div className="st-main">
        <div className="st-map-wrap" data-risk={strait.risk_level} data-testid="straits-map-frame">
          <StraitsMap payload={payload} strait={strait} selectedMmsi={selected} viewRequest={viewRequest} labelOf={loc} onSelectVessel={setSelected} c={c} />
          <div className="st-map-risk-badge" data-risk={strait.risk_level} data-testid="straits-map-risk-badge">
            <i className={`st-risk st-risk-${strait.risk_level}`} aria-hidden="true" />
            <span>{`${c.risk}: ${c.riskLabels[strait.risk_level]}`}</span>
          </div>
          <div className="st-viewbar" role="group" aria-label={c.mapViewLabel}>
            {(['strait', 'all', 'anchorage'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                data-testid={`straits-view-${kind}`}
                onClick={() => setViewRequest((r) => ({ kind, n: (r?.n ?? 0) + 1 }))}
              >
                {kind === 'all' ? c.viewAll : kind === 'anchorage' ? c.viewAnchorage : c.viewStrait}
              </button>
            ))}
          </div>
          <ul className="st-legend" aria-label={c.mapLegend}>
            <li><i style={{ background: ROLE_COLORS.transit_forward }} />{loc(strait.forward_label)}</li>
            <li><i style={{ background: ROLE_COLORS.transit_backward }} />{loc(strait.backward_label)}</li>
            <li><i style={{ background: ROLE_COLORS.anchored_queue }} />{c.roles.anchored_queue}</li>
            <li><i style={{ background: ROLE_COLORS.moored_or_other }} />{c.roles.moored_or_other}</li>
          </ul>
          <div className="st-credit">{c.osmCredit}</div>
        </div>

        <aside className="st-panel">
          <div className="st-kpis">
            <div className="st-kpi" data-testid="straits-kpi-transit">
              <span className="st-kpi-label">{c.inTransit}</span>
              <b>{strait.in_transit}</b>
              <div className="st-split" aria-hidden="true">
                <i style={{ width: `${split}%`, background: ROLE_COLORS.transit_forward }} />
                <i style={{ width: `${100 - split}%`, background: ROLE_COLORS.transit_backward }} />
              </div>
              <span className="st-kpi-foot">{`${fwd} ${loc(strait.forward_label)} · ${bwd} ${loc(strait.backward_label)}`}</span>
            </div>
            <div className="st-kpi" data-testid="straits-kpi-queue">
              <span className="st-kpi-label">{c.atAnchor}</span>
              <b className={strait.queue_total >= 40 ? 'st-warn' : ''}>{strait.queue_total}</b>
              <span className="st-kpi-foot">
                {strait.anchorages.map((a) => `${a.waiting} · ${loc(a.label.split(' (')[0])}`).join('  |  ')}
              </span>
            </div>
          </div>

          <div
            className={`st-status st-status-${strait.risk_level}`}
            data-risk={strait.risk_level}
            data-risk-docs={STRAIT_RISK_THRESHOLDS.docsRef}
            data-testid="straits-risk"
          >
            <span className="st-kpi-label">{c.risk}</span>
            <strong>{c.riskLabels[strait.risk_level]}</strong>
            <span>{strait.risk_reasons.length > 0 ? strait.risk_reasons.map(loc).join(' · ') : c.riskClear}</span>
          </div>

          <section>
            <h3 className="st-h3">{c.trendTitle}</h3>
            <TrendChart points={trend[strait.id] ?? []} c={c} />
          </section>

          <details className="st-fold" open>
            <summary><h3 className="st-h3">{c.weather}</h3></summary>
            <dl className="st-dl">
              <div><dt>{c.wind}</dt><dd>{`${num(w.wind_kn)} ${c.units.kn}${w.wind_dir_deg !== null ? ` · ${Math.round(w.wind_dir_deg)}°` : ''}`}</dd></div>
              <div><dt>{c.waves}</dt><dd>{`${num(w.wave_height_m, 2)} ${c.units.m}`}</dd></div>
              <div><dt>{c.visibility}</dt><dd>{w.visibility_m === null ? '—' : `${(w.visibility_m / 1000).toFixed(1)} km`}</dd></div>
              <div><dt>{c.current}</dt><dd>{`${num(w.current_kn, 2)} ${c.units.kn}`}</dd></div>
              <div><dt>{c.seaTemp}</dt><dd>{`${num(w.sea_temp_c)} °C`}</dd></div>
            </dl>
          </details>

          <details className="st-fold" open>
            <summary><h3 className="st-h3">{c.declaredBound}</h3></summary>
            <p className="st-muted st-hint">{c.declaredHint}</p>
            {strait.declared_bound.length === 0 ? (
              <p className="st-muted">{c.noneDeclared}</p>
            ) : (
              <ul className="st-bound">
                {strait.declared_bound.slice(0, 7).map((d) => (
                  <li key={d.mmsi}>
                    <button type="button" onClick={() => setSelected(d.mmsi)} disabled={!payload.vessels.some((v) => v.mmsi === d.mmsi)}>
                      <span className="st-bound-name">{d.name}</span>
                      <span className="st-muted">{`${d.distance_nm} ${c.units.nm} ${c.distance} · ${d.sog_knots} ${c.units.kn}`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {strait.declared_bound_total > 7 ? <p className="st-muted">{`+${strait.declared_bound_total - 7}`}</p> : null}
          </details>

          <details className="st-fold">
            <summary><h3 className="st-h3">{c.rules}</h3></summary>
            <dl className="st-dl">
              <div><dt>{c.pilotage}</dt><dd>{strait.pilotage_mandatory ? c.pilotageYes : c.pilotageNo}</dd></div>
              <div><dt>{c.width}</dt><dd>{`${strait.min_width_nm} ${c.units.nm}`}</dd></div>
              <div><dt>{c.depth}</dt><dd>{`${strait.min_depth_m} ${c.units.m}`}</dd></div>
              <div><dt>{c.avgSpeed}</dt><dd>{strait.avg_transit_sog_knots === null ? '—' : `${strait.avg_transit_sog_knots} ${c.units.kn}`}</dd></div>
              <div><dt>{c.largest}</dt><dd>{strait.largest_loa_m === null ? '—' : `${strait.largest_loa_m} ${c.units.m}`}</dd></div>
              <div><dt>{c.deepest}</dt><dd>{strait.deepest_draught_m === null ? '—' : `${strait.deepest_draught_m} ${c.units.m}`}</dd></div>
              <div><dt>{c.treaty}</dt><dd>{straitTreatyLabel(strait, locale)}</dd></div>
              <div><dt>{c.dataAge}</dt><dd>{formatAgeSeconds(strait.newest_report_age_s, ageUnits)}</dd></div>
            </dl>
          </details>
        </aside>
      </div>

      <section className="st-table-wrap" data-testid="straits-vessel-table">
        <div className="st-table-head">
          <h3 className="st-h3">{`${c.tableTitle} · ${rows.length}`}</h3>
          <div className="st-filters">
            {(['all', 'transit', 'queue'] as RoleFilter[]).map((f) => (
              <button key={f} type="button" className={roleFilter === f ? 'is-on' : ''} onClick={() => setRoleFilter(f)}>
                {f === 'all' ? c.filterAll : f === 'transit' ? c.filterTransit : c.filterQueue}
              </button>
            ))}
            <label className="st-search">
              <Search size={13} />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.searchPlaceholder} aria-label={c.searchPlaceholder} />
            </label>
          </div>
        </div>
        {savedFiltersEnabled && (
          <Suspense fallback={null}>
            <SavedFiltersBarLazy
              screen="straits"
              currentQuery={{ straitId, roleFilter, query }}
              onApply={(q) => {
                if (typeof q.straitId === 'string' && q.straitId) setStraitId(q.straitId);
                if (q.roleFilter === 'all' || q.roleFilter === 'transit' || q.roleFilter === 'queue') {
                  setRoleFilter(q.roleFilter);
                }
                if (typeof q.query === 'string') setQuery(q.query);
              }}
            />
          </Suspense>
        )}
        {rows.length === 0 ? (
          <p className="st-muted st-empty">{c.noVessels}</p>
        ) : (
          <div className="st-scroll">
            <table className="st-table">
              <thead>
                <tr>
                  <th>{c.colName}</th><th>{c.colType}</th><th>{c.colState}</th><th>{c.colSpeed}</th><th>{c.colCourse}</th>
                  <th>{c.colSize}</th><th>{c.colDest}</th><th>{c.colEta}</th><th>{c.colAge}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 120).map((v) => {
                  const isStale = Boolean(v.stale) || v.age_s > 900;
                  return (
                    <tr
                      key={v.mmsi}
                      className={selected === v.mmsi ? 'is-sel' : ''}
                      data-stale={isStale ? 'true' : 'false'}
                      style={isStale ? { opacity: 0.65 } : undefined}
                      onClick={() => setSelected(selected === v.mmsi ? null : v.mmsi)}
                    >
                      <td><i className="st-dot" style={{ background: ROLE_COLORS[v.role] }} />{v.name}</td>
                      <td>{v.category}</td>
                      <td>{roleLabel(v)}</td>
                      <td className="st-num">{`${v.sog_knots} ${c.units.kn}`}</td>
                      <td className="st-num">{`${Math.round(v.cog_deg)}°`}</td>
                      <td className="st-num">{`${v.length_m ?? '—'} / ${v.draught_m ?? '—'}`}</td>
                      <td>{v.destination || '—'}</td>
                      <td>{v.eta || '—'}</td>
                      <td className="st-num" title={v.source_url ?? v.source ?? undefined}>
                        {`${formatAgeSeconds(v.age_s, ageUnits)}${v.source ? ` · ${v.source}` : ''}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="st-muted st-note">{payload.coverage_note}</p>
      </section>

      <GlobalChokepointsSection locale={locale} />
      {operator}
    </section>
  );
};

