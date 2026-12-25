/**
 * Phase 10 ("Second eye from space") UI panel — shown ONLY when `sentinel1_ghost_lights` is on.
 *
 * Honesty & safety rules:
 * - Labels every unmatched radar object ONLY "denizde parlak cisim" (TR) / "bright object at sea" (EN)
 *   and accurate non-accusatory equivalents across all 14 languages. Never uses accusatory wording.
 * - Always displays the exact satellite acquisition UTC timestamp and states explicitly that
 *   this is NOT live tracking.
 * - Shows an honest no-image state where no pass exists (never invents detections).
 * - Provides keyboard-accessible list parity and an owner-checkable sample + false-alarm rate table
 *   distinguishing measured numbers from unverified precision (`docs/research/sentinel1-dark-vessels.md`).
 */
import { pickLocaleText } from '../../i18n/activeLocale';
import { GHOST_LIGHT_CORE_COPY } from '../../i18n/extra/k7/ghostLightsCore';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import type { Sentinel1BaselineAreaId } from '../../i18n/extra/k7/types';
import {
  formatUtcStamp,
  SENTINEL1_RESEARCH_BASELINE,
  SENTINEL1_RESEARCH_RUN_ID,
  SENTINEL1_RESEARCH_RUN_UTC,
  type GhostLightDetection,
  type GhostLightFeed,
} from '../data/ghostLights';

export interface GhostLightPanelProps {
  readonly feed: GhostLightFeed | null;
  readonly selected: GhostLightDetection | null;
  readonly onPick: (detection: GhostLightDetection) => void;
  readonly onClearSelected: () => void;
}

const SAMPLE_PREVIEW_LIMIT = 10;

export function GhostLightPanel({
  feed,
  selected,
  onPick,
  onClearSelected,
}: GhostLightPanelProps) {
  const copy = useK7DomainCopy('ghostLights', GHOST_LIGHT_CORE_COPY);
  const objectLabel = copy.objectLabel;
  const heading = copy.heading;
  const notLiveNote = copy.notLiveNote;
  const notMeasured = copy.notMeasured;

  const detections = feed?.status === 'ok' ? feed.detections : [];
  const scenes = feed?.status === 'ok' ? feed.scenes : [];

  return (
    <section
      data-testid="world-stage-ghost-lights"
      aria-label={heading}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        borderTop: '1px solid var(--sea-line)',
        paddingTop: 8,
      }}
    >
      <strong style={{ fontSize: 14, color: 'var(--sea-text)' }}>{heading}</strong>
      <p data-testid="world-stage-ghost-not-live" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
        {notLiveNote}
      </p>
      <p data-testid="world-stage-ghost-coastal-note" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
        {copy.coastalMaskNote}
      </p>

      {feed === null && (
        <p data-testid="world-stage-ghost-status" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
          {copy.checkingPass}
        </p>
      )}

      {feed?.status === 'no_image' && (
        <p data-testid="world-stage-ghost-no-image" style={{ margin: 0 }}>
          {copy.noImage}
          {feed.reason ? ` (${feed.reason})` : ''}
        </p>
      )}

      {feed?.status === 'unavailable' && (
        <p data-testid="world-stage-ghost-no-image" style={{ margin: 0 }}>
          {copy.unavailable}
        </p>
      )}

      {feed?.status === 'ok' && (
        <>
          <div data-testid="world-stage-ghost-scenes" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {scenes.map((scene) => (
              <div key={`${scene.area}:${scene.sceneId}`} data-testid="world-stage-ghost-scene">
                <span>
                  {scene.area}: {scene.detectionCount} × {objectLabel} ·{' '}
                </span>
                <strong data-testid="world-stage-ghost-utc">{formatUtcStamp(scene.sceneUtc)}</strong>
                <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                  {scene.sceneId} · {scene.aisChecked ? copy.aisUnmatched : copy.aisNotRun}
                </span>
              </div>
            ))}
            <span style={{ color: 'var(--sea-quiet)' }}>{feed.attribution}</span>
          </div>

          {selected && (
            <div
              data-testid="world-stage-ghost-selected"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                border: '1px solid var(--sea-line)',
                borderRadius: 0,
                padding: 8,
                background: 'var(--sea-raised)',
              }}
            >
              <strong>{objectLabel}</strong>
              <span>
                {copy.acquisitionTimeLabel}: {formatUtcStamp(selected.sceneUtc)}
              </span>
              <span>
                {selected.lat.toFixed(4)}°, {selected.lon.toFixed(4)}°
                {selected.sizePx20m !== null ? ` · ${selected.sizePx20m} px (20 m)` : ''}
                {selected.peakDn !== null ? ` · DN ${selected.peakDn}` : ''}
              </span>
              <span style={{ color: 'var(--sea-quiet)' }}>
                {selected.sceneId} · {selected.credit}
              </span>
              <button
                type="button"
                data-testid="world-stage-ghost-selected-close"
                onClick={onClearSelected}
                style={{
                  alignSelf: 'flex-start',
                  background: 'transparent',
                  color: 'var(--sea-text)',
                  border: '1px solid var(--sea-live)',
                  borderRadius: 0,
                  padding: '6px 10px',
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                {copy.clearSelection}
              </button>
            </div>
          )}

          {detections.length > 0 && (
            <details data-testid="world-stage-ghost-list">
              <summary style={{ cursor: 'pointer', color: 'var(--sea-live)' }}>
                {copy.showListLabel(detections.length, objectLabel)}
              </summary>
              <ol
                style={{
                  margin: '4px 0 0',
                  padding: 0,
                  listStyle: 'none',
                  maxHeight: '30vh',
                  overflowY: 'auto',
                }}
              >
                {detections.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      data-testid="world-stage-ghost-item"
                      onClick={() => onPick(d)}
                      style={{
                        width: '100%',
                        background: 'transparent',
                        color: 'var(--sea-text)',
                        border: 0,
                        borderBottom: '1px solid var(--sea-line)',
                        borderRadius: 0,
                        padding: '6px 0',
                        fontSize: 14,
                        cursor: 'pointer',
                        textAlign: 'start',
                      }}
                    >
                      <span>
                        {objectLabel} · {d.lat.toFixed(3)}°, {d.lon.toFixed(3)}°
                      </span>
                      <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                        {formatUtcStamp(d.sceneUtc)}
                        {d.sizePx20m !== null ? ` · ${d.sizePx20m} px` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}

      <details data-testid="world-stage-ghost-review">
        <summary style={{ cursor: 'pointer', color: 'var(--sea-live)' }}>
          {copy.reviewSummary}
        </summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <p style={{ margin: 0, color: 'var(--sea-quiet)' }}>
            {copy.researchRunNote(SENTINEL1_RESEARCH_RUN_ID, formatUtcStamp(SENTINEL1_RESEARCH_RUN_UTC))}
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="ws-ghost-table" data-testid="world-stage-ghost-false-alarm-table">
              <thead>
                <tr>
                  {copy.tableCols.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SENTINEL1_RESEARCH_BASELINE.map((row) => (
                  <tr key={row.areaId}>
                    <td>
                      {copy.baselineAreas[row.areaId as Sentinel1BaselineAreaId] ?? pickLocaleText(row.areaLabel)}
                    </td>
                    <td>{formatUtcStamp(row.sceneUtc)}</td>
                    <td>
                      {row.objectsKept} ({row.per100Km2}/100 km²)
                    </td>
                    <td>{row.aisRecallPct !== null ? `${row.aisRecallPct.toFixed(1)}%` : notMeasured}</td>
                    <td>
                      {row.handCheckedFalseAlarmPct !== null
                        ? `${row.handCheckedFalseAlarmPct.toFixed(1)}%`
                        : `${notMeasured} (${row.handCheckedSamples}/${row.handCheckTargetSamples})`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detections.length > 0 && (
            <div data-testid="world-stage-ghost-sample-preview">
              <span style={{ display: 'block', color: 'var(--sea-quiet)', marginBottom: 4 }}>
                {copy.samplePreviewTitle(Math.min(SAMPLE_PREVIEW_LIMIT, detections.length))}
              </span>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {detections.slice(0, SAMPLE_PREVIEW_LIMIT).map((d) => (
                  <li key={`sample-${d.id}`} style={{ paddingBlock: 2 }}>
                    {objectLabel} · {d.lat.toFixed(4)}°, {d.lon.toFixed(4)}° · {formatUtcStamp(d.sceneUtc)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
