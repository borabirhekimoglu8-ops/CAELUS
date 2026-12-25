/**
 * K8 — Civilian GNSS Navigation Safety Panel on the World Stage (`src/world/ui/GnssSafetyNote.tsx`).
 *
 * Mounted ONLY when `gnss_safety_warning` is explicitly enabled (`false` by default).
 *
 * Visual & accessibility invariants (`docs/roadmap/k8-gnss-civilian-design.md` §6):
 * - `#b8452f` danger accent appears ONLY when `status === 'verified_warning'` AND `!stale`,
 *   applied strictly as a `3px` inline-start border and solid `#b8452f` badge fill with `#ffffff`
 *   ink (`5.81:1 >= 4.5:1` WCAG AA) — never as body text on dark sea backgrounds (`3.21:1`),
 *   and switches to monochrome red-on-black (`#ff6a4d` on `#120301`) in `bridge` red-light mode.
 * - `border-radius: 0px`, `font-size >= 14px`, `min-height >= 44px` keyboard-accessible cell list,
 *   UTC observation window, feed/licence attribution, and SHA-256 provenance on every warning.
 */
import {
  formatGnssUtc,
  formatGnssWindowUtc,
  getGnssSafetyCopy,
  type GnssSafetyCell,
} from '../../domain/gnss';
import type { GnssSafetyFeedState } from '../data/gnssSafety';
import type { Light } from '../light';

export interface GnssSafetyNoteProps {
  readonly feed: GnssSafetyFeedState | null;
  readonly light: Light;
  readonly locale?: string;
  readonly onPickCell: (cell: GnssSafetyCell) => void;
}

export function GnssSafetyNote({ feed, light, locale, onPickCell }: GnssSafetyNoteProps) {
  const copy = getGnssSafetyCopy(locale);
  const activeVerifiedCells =
    feed && !feed.stale ? feed.verifiedCells.filter((c) => !c.stale) : [];
  const hasActiveVerifiedWarning = activeVerifiedCells.length > 0;
  const isBridge = light === 'bridge';

  const sourceLine =
    feed && feed.sources.length > 0
      ? feed.sources.map((s) => `${s.label} (${s.licence})`).join(' · ')
      : null;

  return (
    <section
      data-testid="world-stage-gnss-safety"
      data-status={feed?.status ?? 'loading'}
      data-stale={feed?.stale ? 'true' : 'false'}
      aria-label={copy.sectionTitle}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        borderTop: '1px solid var(--sea-line)',
        paddingTop: 8,
        paddingInlineStart: hasActiveVerifiedWarning ? 10 : 0,
        borderInlineStart: hasActiveVerifiedWarning
          ? `3px solid ${isBridge ? '#ff6a4d' : '#b8452f'}`
          : '0',
        boxSizing: 'border-box',
        maxWidth: '100%',
      }}
    >
      <strong style={{ fontSize: 14, color: 'var(--sea-text)' }}>{copy.sectionTitle}</strong>

      {feed === null && (
        <p data-testid="world-stage-gnss-loading" style={{ margin: 0, fontSize: 14, color: 'var(--sea-quiet)' }}>
          {copy.loadingStatus}
        </p>
      )}

      {feed !== null && feed.stale && (
        <p
          data-testid="world-stage-gnss-offline-cache"
          style={{
            margin: 0,
            fontSize: 14,
            color: 'var(--sea-quiet)',
            overflowWrap: 'anywhere',
          }}
        >
          {copy.offlineCacheBadge(formatGnssUtc(feed.windowEndUtc ?? feed.fetchedAtUtc))}
        </p>
      )}

      {feed !== null && hasActiveVerifiedWarning && (
        <div
          data-testid="world-stage-gnss-verified-banner"
          role="region"
          aria-label={copy.warningHeadline}
          style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: '100%' }}
        >
          <span
            data-testid="world-stage-gnss-danger-badge"
            style={
              isBridge
                ? {
                    alignSelf: 'flex-start',
                    backgroundColor: '#120301',
                    color: '#ff6a4d',
                    border: '1px solid #ff6a4d',
                    borderRadius: 0,
                    padding: '2px 8px',
                    fontSize: 14,
                    fontWeight: 600,
                    maxWidth: '100%',
                    boxSizing: 'border-box',
                    overflowWrap: 'anywhere',
                  }
                : {
                    alignSelf: 'flex-start',
                    backgroundColor: '#b8452f',
                    color: '#ffffff',
                    borderRadius: 0,
                    padding: '2px 8px',
                    fontSize: 14,
                    fontWeight: 600,
                    textShadow: 'none',
                    maxWidth: '100%',
                    boxSizing: 'border-box',
                    overflowWrap: 'anywhere',
                  }
            }
          >
            {copy.warningBadge}
          </span>

          <p
            data-testid="world-stage-gnss-headline"
            style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--sea-text)', overflowWrap: 'anywhere' }}
          >
            {copy.warningHeadline}
          </p>

          <p style={{ margin: 0, fontSize: 14, color: 'var(--sea-text)', overflowWrap: 'anywhere' }}>
            {copy.warningDetail}
          </p>

          <ul
            data-testid="world-stage-gnss-cell-list"
            style={{
              margin: 0,
              padding: 0,
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              maxWidth: '100%',
            }}
          >
            {activeVerifiedCells.map((cell) => {
              const signalText = cell.signals.map((code) => copy.signalLabels[code]).join(' · ');
              const cellSourceText = cell.sources.map((s) => s.label).join(', ');
              return (
                <li key={cell.cellId} style={{ maxWidth: '100%' }}>
                  <button
                    type="button"
                    data-testid={`world-stage-gnss-cell-${cell.cellId}`}
                    onClick={() => onPickCell(cell)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 2,
                      width: '100%',
                      maxWidth: '100%',
                      minHeight: 44,
                      boxSizing: 'border-box',
                      padding: '6px 8px',
                      backgroundColor: 'var(--sea-raised)',
                      color: 'var(--sea-text)',
                      border: `1px solid ${isBridge ? '#ff6a4d' : '#b8452f'}`,
                      borderRadius: 0,
                      font: 'inherit',
                      fontSize: 14,
                      textAlign: 'left',
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>
                      {cell.cellId} ({cell.centerLat.toFixed(2)}°, {cell.centerLon.toFixed(2)}°) —{' '}
                      {copy.cellSummary(cell.anomalousShips, cell.pairedShips)}
                    </span>
                    <span style={{ color: 'var(--sea-quiet)', fontSize: 14 }}>
                      {signalText}
                    </span>
                    <span style={{ color: 'var(--sea-quiet)', fontSize: 14 }}>
                      {copy.windowLabel}: {formatGnssWindowUtc(cell.windowStartUtc, cell.windowEndUtc)} ·{' '}
                      {copy.sourcesLabel}: {cellSourceText || 'AIS'} · SHA-256:{cell.sha256.slice(0, 12)}
                    </span>
                    {cell.navWarningCitations.length > 0 && (
                      <span style={{ color: 'var(--sea-quiet)', fontSize: 14 }}>
                        {copy.navNoticeLabel}:{' '}
                        {cell.navWarningCitations.map((c) => `${c.navarea} ${c.number}`).join(', ')}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {feed !== null && !hasActiveVerifiedWarning && (
        <p
          data-testid="world-stage-gnss-honest-state"
          style={{ margin: 0, fontSize: 14, color: 'var(--sea-text)', overflowWrap: 'anywhere' }}
        >
          {feed.status === 'unknown'
            ? copy.unknownStatus
            : feed.status === 'candidate'
              ? copy.candidateStatus
              : copy.normalStatus}
        </p>
      )}

      {feed !== null && (feed.windowEndUtc || sourceLine) && (
        <span
          data-testid="world-stage-gnss-provenance"
          style={{ fontSize: 14, color: 'var(--sea-quiet)', overflowWrap: 'anywhere' }}
        >
          {formatGnssWindowUtc(feed.windowStartUtc, feed.windowEndUtc)}
          {sourceLine ? ` · ${sourceLine}` : ''}
          {feed.sha256 ? ` · SHA-256:${feed.sha256.slice(0, 12)}` : ''}
        </span>
      )}
    </section>
  );
}
