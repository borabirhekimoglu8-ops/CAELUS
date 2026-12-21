import React from 'react';
import { MoonStar } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  NIGHT_LIGHTS_ATTRIBUTION_URL,
  NIGHT_LIGHTS_COPY,
} from '../../domain/map/nightCityLights';

export interface NightLightsAttributionBadgeProps {
  readonly eligible: boolean;
  readonly active: boolean;
  readonly onToggle: () => void;
}

/**
 * Shared map badge displaying NASA GIBS VIIRS Black Marble attribution and night-lights toggle.
 * Only renders when night lighting mode and `night_city_lights` flag are active.
 */
export const NightLightsAttributionBadge: React.FC<NightLightsAttributionBadgeProps> = ({
  eligible,
  active,
  onToggle,
}) => {
  const { locale } = useI18n();
  const copy = NIGHT_LIGHTS_COPY[locale] ?? NIGHT_LIGHTS_COPY.en;

  if (!eligible) return null;

  return (
    <div
      data-testid="night-city-lights-attribution"
      data-layer-active={active ? 'true' : 'false'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        padding: '5px 10px',
        background: 'var(--caelus-header-bg, rgba(4, 11, 20, 0.92))',
        border: '1px solid var(--caelus-border-strong, #23466E)',
        borderLeft: active
          ? '2px solid var(--caelus-gold, #C4A66F)'
          : '2px solid var(--caelus-border-subtle, #16304D)',
        borderRadius: '0px',
        fontSize: '11px',
        color: 'var(--caelus-ink-secondary, #D6E1EE)',
        flexWrap: 'wrap',
      }}
    >
      <button
        type="button"
        data-testid="night-city-lights-toggle"
        aria-pressed={active}
        aria-label={copy.toggleAria}
        onClick={onToggle}
        className={active ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          padding: '2px 7px',
          fontSize: '11px',
          fontWeight: 700,
          borderRadius: '0px',
        }}
      >
        <MoonStar size={12} />
        <span>{copy.layerTitle}</span>
        <span>{active ? copy.toggleOnLabel : copy.toggleOffLabel}</span>
      </button>

      {active && (
        <a
          href={NIGHT_LIGHTS_ATTRIBUTION_URL}
          target="_blank"
          rel="noopener noreferrer"
          title={copy.attributionFull}
          data-testid="night-city-lights-credit-link"
          style={{
            color: 'var(--caelus-gold-text, #F5E7C6)',
            textDecoration: 'underline',
            fontSize: '11px',
          }}
        >
          {`${copy.attributionShort} (${copy.licenceLabel})`}
        </a>
      )}
    </div>
  );
};
