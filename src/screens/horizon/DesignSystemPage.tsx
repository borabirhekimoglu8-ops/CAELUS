/**
 * K5.32 · Design System: live theme tokens, self-hosted IBM Plex Sans specimens,
 * 0 px geometry rules, touch target standards, and colour-blind-safe status indicators.
 */
import { useState } from 'react';
import type { WorkScreenId } from '../../domain/navigation/workScreens';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { DESIGN_SYSTEM_COPY } from './designSystemCopy';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';

const COLOR_TOKENS: readonly string[] = [
  '--caelus-canvas',
  '--caelus-surface-solid',
  '--caelus-surface-muted',
  '--caelus-border-strong',
  '--caelus-ink-primary',
  '--caelus-ink-secondary',
  '--caelus-ink-muted',
  '--caelus-accent-cyan',
  '--caelus-gold',
  '--caelus-status-cleared-fg',
  '--caelus-status-advisory-fg',
  '--caelus-status-halt-fg',
];

function readComputedTokens(): Array<{ name: string; value: string }> {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return [];
  const cs = getComputedStyle(document.documentElement);
  return COLOR_TOKENS.map((name) => ({ name, value: cs.getPropertyValue(name).trim() })).filter((t) => t.value);
}

function readComputedFontSans(): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 'IBM Plex Sans';
  return getComputedStyle(document.documentElement).getPropertyValue('--caelus-font-sans').trim() || 'IBM Plex Sans';
}

export function DesignSystemPage({ place, onOpen, onBack }: {
  readonly place: SeaPlace | null;
  readonly onOpen: (screen: WorkScreenId) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = DESIGN_SYSTEM_COPY[locale] ?? DESIGN_SYSTEM_COPY.en;
  const [tokens] = useState(readComputedTokens);
  const [fontStack] = useState(readComputedFontSans);
  const [demoSwitch, setDemoSwitch] = useState(true);

  return (
    <HorizonPage
      testId="design-system-page"
      screen="design_system"
      title={copy.title}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          <button
            type="button"
            className="hp-act"
            data-testid="design-system-open-settings"
            onClick={() => onOpen('settings')}
          >
            {copy.openSettings}
          </button>
        </>
      }
    >
      <PageSection title={copy.colorsHeading} note={copy.colorsNote} testId="design-system-colors-section">
        <ul
          data-testid="design-system-colors"
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '12px',
          }}
        >
          {tokens.map((t) => (
            <li key={t.name} style={{ border: '1px solid var(--hp-line)' }}>
              <div style={{ height: '48px', background: `var(${t.name})` }} />
              <div style={{ padding: '10px 12px' }}>
                <div style={{ fontSize: '15px', fontWeight: 500 }}>{t.name.replace('--caelus-', '')}</div>
                <small className="hp-code">{t.value}</small>
              </div>
            </li>
          ))}
        </ul>
      </PageSection>

      <PageSection title={copy.typeHeading} note={copy.typeNote} testId="design-system-type-section">
        <PageRows rows={[{ name: copy.fontFamilyLabel, value: <span className="hp-code">{fontStack}</span> }]} />
        <div style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
          <div>
            <small>{copy.fontWeightLight}</small>
            <div style={{ fontFamily: 'var(--caelus-font-sans)', fontSize: '30px', fontWeight: 300, lineHeight: 1.15 }}>
              {copy.sample}
            </div>
          </div>
          <div>
            <small>{copy.fontWeightRegular}</small>
            <div style={{ fontFamily: 'var(--caelus-font-sans)', fontSize: '17px', fontWeight: 400 }}>
              {copy.sample}
            </div>
          </div>
          <div>
            <small>{copy.fontWeightMedium}</small>
            <div style={{ fontFamily: 'var(--caelus-font-sans)', fontSize: '17px', fontWeight: 500 }}>
              {copy.sample}
            </div>
          </div>
          <div>
            <small>{copy.fontCondensed}</small>
            <div style={{ fontFamily: 'var(--caelus-font-condensed)', fontSize: '26px', fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>
              {copy.sample}
            </div>
          </div>
          <div>
            <small>{copy.fontMono}</small>
            <div className="caelus-telemetry-num" style={{ fontFamily: 'var(--caelus-font-mono)', fontSize: '15px' }}>
              {copy.sample}
            </div>
          </div>
        </div>
      </PageSection>

      <PageSection title={copy.controlsHeading} note={copy.controlsNote} testId="design-system-controls-section">
        <div className="hp-row" style={{ marginBottom: '12px' }}>
          <button type="button" className="hp-act" data-testid="design-system-sample-primary">
            {copy.primaryBtn}
          </button>
          <button type="button" className="hp-word" data-testid="design-system-sample-secondary">
            {copy.secondaryBtn}
          </button>
        </div>
        <label className="hp-switch">
          <span>
            {copy.switchLabel}
            <small>{copy.switchNote}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            data-testid="design-system-sample-switch"
            checked={demoSwitch}
            onChange={() => setDemoSwitch((v) => !v)}
          />
        </label>
      </PageSection>

      <PageSection title={copy.geometryHeading} testId="design-system-geometry-section">
        <PageRows rows={copy.geometryRows.map(([name, value]) => ({ name, value }))} />
      </PageSection>

      <PageSection title={copy.statusHeading} note={copy.statusNote} testId="design-system-status-section">
        <div className="hp-row">
          {[
            ['--caelus-status-cleared-fg', '--caelus-status-cleared-bg', copy.cleared],
            ['--caelus-status-advisory-fg', '--caelus-status-advisory-bg', copy.advisory],
            ['--caelus-status-halt-fg', '--caelus-status-halt-bg', copy.halt],
          ].map(([fg, bg, label]) => (
            <span
              key={label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '36px',
                padding: '0 14px',
                fontSize: '15px',
                fontWeight: 600,
                color: `var(${fg})`,
                background: `var(${bg})`,
                border: `1px solid var(${fg})`,
              }}
            >
              {label}
            </span>
          ))}
        </div>
      </PageSection>
    </HorizonPage>
  );
}
