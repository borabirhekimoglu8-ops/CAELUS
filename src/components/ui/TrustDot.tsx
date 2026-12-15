import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  LIGHTING_CHANGE_EVENT,
  readResolvedLightingThemeFromDom,
  type ResolvedLightingTheme,
} from '../../theme/caelusPalette';
import { TRUST_UI_COPY } from '../../domain/trust/trustCopy';
import {
  evaluateTrustEvidence,
  formatStaleDisclosure,
  type TrustEvidenceChain,
  type TrustLevel,
} from '../../domain/trust/trustModel';

export interface TrustDotProps {
  readonly evidence: TrustEvidenceChain;
  readonly nowMs?: number;
  /** When true, shows stale timestamp inline whenever `!fresh && observedUtc`. Defaults to true. */
  readonly showStaleInline?: boolean;
}

function resolveDotColor(level: TrustLevel, lighting: ResolvedLightingTheme): string {
  const isDay = lighting === 'day';
  if (level === 'green') return isDay ? '#047857' : '#10B981';
  if (level === 'amber') return isDay ? '#B45309' : '#F59E0B';
  return isDay ? '#475569' : '#94A3B8';
}

/**
 * Shared CAELUS Trust Dot component used on every number across Bugün, Ship, Port, and Voyage views.
 * - green = live & verified (>= 2 agreeing sources or 1 official source, fresh within TTL)
 * - amber = aged/stale or single non-official source
 * - grey  = estimate or unknown
 * Uses SVG shape distinction (circle / diamond / hollow square) for colour-blind safety inside
 * a 0px sharp button, and opens the full evidence chain on tap/click.
 */
export const TrustDot: React.FC<TrustDotProps> = ({
  evidence,
  nowMs,
  showStaleInline = true,
}) => {
  const { locale } = useI18n();
  const copy = TRUST_UI_COPY[locale] ?? TRUST_UI_COPY.en;
  const [open, setOpen] = useState(false);
  const [lighting, setLighting] = useState<ResolvedLightingTheme>(readResolvedLightingThemeFromDom);

  useEffect(() => {
    const onLight = () => setLighting(readResolvedLightingThemeFromDom());
    window.addEventListener(LIGHTING_CHANGE_EVENT, onLight);
    return () => window.removeEventListener(LIGHTING_CHANGE_EVENT, onLight);
  }, []);

  const evaluated = evaluateTrustEvidence(evidence, nowMs);
  const staleText =
    showStaleInline && !evaluated.fresh && evidence.observedUtc && !evidence.isUnknown && !evidence.isEstimate
      ? formatStaleDisclosure(locale, evidence.observedUtc, nowMs)
      : null;
  const dotColor = resolveDotColor(evaluated.level, lighting);
  const staleFg = lighting === 'day' ? '#92400E' : '#FCD34D';

  return (
    <span
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '5px',
        verticalAlign: 'middle',
      }}
    >
      <button
        type="button"
        data-testid="trust-dot"
        data-trust-level={evaluated.level}
        aria-expanded={open}
        aria-label={`${copy.dotAria}: ${copy.levelLabel[evaluated.level]}`}
        title={`${copy.levelLabel[evaluated.level]} · ${evidence.sourceLabel}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '20px',
          height: '20px',
          padding: 0,
          borderRadius: '0px',
          border: '1px solid var(--caelus-border-subtle)',
          background: 'transparent',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          {evaluated.level === 'green' ? (
            <circle cx="5" cy="5" r="4" fill={dotColor} />
          ) : evaluated.level === 'amber' ? (
            <polygon points="5,0.8 9.2,5 5,9.2 0.8,5" fill={dotColor} />
          ) : (
            <rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke={dotColor} strokeWidth="1.8" />
          )}
        </svg>
      </button>

      {staleText && (
        <span
          data-testid="stale-data-disclosure"
          className="caelus-telemetry-num"
          style={{
            fontSize: '11px',
            fontWeight: 600,
            color: staleFg,
          }}
        >
          {staleText}
        </span>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={copy.dotAria}
          data-testid="trust-dot-evidence"
          className="caelus-telemetry-num"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 120,
            minWidth: '240px',
            maxWidth: '320px',
            padding: '10px 12px',
            borderRadius: '0px',
            background: 'var(--caelus-surface-solid, #071729)',
            border: '1px solid var(--caelus-border-strong)',
            borderTop: `2px solid ${dotColor}`,
            color: 'var(--caelus-ink-primary)',
            fontSize: '11.5px',
            lineHeight: 1.45,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            textAlign: 'left',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <strong style={{ color: dotColor }}>{copy.levelLabel[evaluated.level]}</strong>
            <button
              type="button"
              aria-label={copy.closeAria}
              onClick={() => setOpen(false)}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--caelus-ink-muted)',
                cursor: 'pointer',
                padding: '2px',
                display: 'inline-flex',
              }}
            >
              <X size={12} />
            </button>
          </div>
          <div style={{ overflowWrap: 'anywhere' }}>
            {`${copy.sourceLabel}: ${evidence.sourceLabel}${evidence.sourceUrl ? ` (${evidence.sourceUrl})` : ''}`}
          </div>
          <div>
            {`${copy.timeLabel}: ${evidence.observedUtc ?? copy.unknownValue}`}
          </div>
          <div>
            {`${copy.methodLabel}: ${evidence.method}`}
          </div>
          <div>
            {`${copy.confidenceLabel}: ${
              typeof evidence.confidencePct === 'number'
                ? `${Math.round(evidence.confidencePct)}%`
                : copy.unknownValue
            }`}
          </div>
        </div>
      )}
    </span>
  );
};
