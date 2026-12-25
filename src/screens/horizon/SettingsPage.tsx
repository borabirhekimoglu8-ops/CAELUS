/** Settings: how the app looks, speaks and counts, what it shares, and the figures support asks for. Every change takes effect at once. */
import { useEffect, useState } from 'react';
import { useFrameCopy } from '../../components/frame/frameCopy';
import { TOPBAR_V6_COPY } from '../../components/hud/topbarCopy';
import { useStation } from '../../components/hud/useStation';
import { ProvenancePopover } from '../../components/ui/ProvenancePopover';
import type { CaelusFeatureFlagMap } from '../../domain/flags/featureFlags';
import { MENU_COPY_BY_LOCALE, type MenuPersonaId } from '../../domain/navigation/menuModel';
import type { WorkScreenId } from '../../domain/navigation/workScreens';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';
import { ALL_LOCALES, LOCALE_METADATA, useI18n, type UiLocale } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import type { AppThemeMode } from '../../styles/themeMode';
import type { AccessibilityPrefs } from '../../theme/accessibilityPrefs';
import { getLightingThemeLabel, type LightingThemePreference } from '../../theme/caelusPalette';
import { getLatestVramTelemetry, subscribeVramTelemetry } from '../../webgl/vramTelemetryBus';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { SETTINGS_COPY } from './settingsCopy';
import { useHorizonWords } from './words';

export interface Switch {
  readonly on: boolean;
  readonly toggle: () => void;
}

function Toggle({ name: [name, what], testId, on, toggle }: Switch & { readonly name: readonly [string, string]; readonly testId: string }) {
  return (
    <label className="hp-switch">
      <span>{name}<small>{what}</small></span>
      <input type="checkbox" role="switch" data-testid={testId} checked={on} onChange={toggle} />
    </label>
  );
}

function Choice<T extends string>({ name, options, value, label, testId, onChange }: {
  readonly name: string;
  readonly options: readonly T[];
  readonly value: T;
  readonly label: (option: T) => string;
  readonly testId: string;
  readonly onChange: (option: T) => void;
}) {
  return (
    <div className="hp-tabs" role="group" aria-label={name}>
      {options.map((o) => (
        <button key={o} type="button" data-testid={`${testId}-${o}`} aria-pressed={o === value} onClick={() => onChange(o)}>{label(o)}</button>
      ))}
    </div>
  );
}

export function SettingsPage({ place, light, onLight, theme, onTheme, access, onAccess, persona, onPersona, bridgeNight, offline, redaction, board, meter, flags, onOpen, onBack }: {
  readonly place: SeaPlace | null;
  readonly light: LightingThemePreference;
  readonly onLight: (light: LightingThemePreference) => void;
  readonly theme: AppThemeMode;
  readonly onTheme: (theme: AppThemeMode) => void;
  readonly access: AccessibilityPrefs;
  readonly onAccess: (next: AccessibilityPrefs) => void;
  readonly persona: MenuPersonaId;
  readonly onPersona: (persona: MenuPersonaId) => void;
  readonly bridgeNight: Switch;
  readonly offline: Switch;
  readonly redaction: Switch;
  readonly board: Switch;
  readonly meter: Switch;
  readonly flags: CaelusFeatureFlagMap;
  readonly onOpen: (screen: WorkScreenId) => void;
  readonly onBack: () => void;
}) {
  const { locale, uiLocale, setLocale } = useI18n();
  const copy = useHorizonWords('settings', SETTINGS_COPY);
  const choices = TOPBAR_V6_COPY[locale] ?? TOPBAR_V6_COPY.en;
  const frame = useFrameCopy();
  const personas = (MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en).personaLabels;
  const { prefs, updatePrefs } = useUserRegionalPrefs();
  const station = useStation();
  const [drawing, setDrawing] = useState(getLatestVramTelemetry);
  const [evidence, setEvidence] = useState(false);
  useEffect(() => subscribeVramTelemetry(setDrawing), []);

  const bell = () => {
    const shipBellSound = !access.shipBellSound;
    onAccess({ ...access, shipBellSound });
    if (shipBellSound) void import('../../domain/oceanIntro/shipBellAudio').then((m) => m.playCriticalShipBell('settings-preview', { forcePreview: true }));
  };
  // Before a scene has been drawn the bus still holds its starting figures; those measure nothing.
  const measured = drawing.drawCalls > 0 || drawing.triangles > 0;
  const whole = (n: number) => Math.round(n).toLocaleString(locale);

  return (
    <HorizonPage testId="settings-page" screen="settings" title={copy.titles[bridgeNight.on ? 'red' : light]} place={place} onBack={onBack} lead={<p>{copy.lead}</p>}>
      <PageSection title={copy.look} testId="settings-look">
        <Choice name={copy.light} testId="lighting-mode" options={['auto', 'day', 'dusk', 'night'] as const} value={light} label={(o) => (o === 'auto' ? copy.withSun : getLightingThemeLabel(o, uiLocale))} onChange={onLight} />
        <Choice name={copy.colours} testId="theme-mode" options={['color', 'mono-light', 'mono-dark'] as const} value={theme} label={(o) => copy.themes[o]} onChange={onTheme} />
        <Toggle name={frame.bridgeNight} testId="settings-bridge-night-btn" {...bridgeNight} />
        <Toggle name={copy.largeText} testId="settings-large-text-toggle" on={access.largeText} toggle={() => onAccess({ ...access, largeText: !access.largeText })} />
        <Toggle name={copy.colourBlind} testId="settings-colorblind-toggle" on={access.colorBlindSafe} toggle={() => onAccess({ ...access, colorBlindSafe: !access.colorBlindSafe })} />
        <Toggle name={copy.bell} testId="settings-ship-bell-toggle" on={Boolean(access.shipBellSound)} toggle={bell} />
        <button type="button" className="hp-word" data-testid="settings-field-mode" onClick={() => onOpen('field_mode')}>{copy.field}</button>
      </PageSection>

      <PageSection title={copy.language} testId="settings-regional-prefs">
        <div className="hp-form">
          <PageField name={choices.languageLabel}>
            <select data-testid="settings-language-select" value={uiLocale} onChange={(e) => setLocale(e.target.value as UiLocale)}>
              {ALL_LOCALES.map((code) => <option key={code} value={code}>{LOCALE_METADATA[code].nativeLabel}</option>)}
            </select>
          </PageField>
          <PageField name={choices.unitsLabel}>
            <select data-testid="settings-units-select" value={prefs.unitPreset} onChange={(e) => updatePrefs({ unitPreset: e.target.value as typeof prefs.unitPreset })}>
              {(['nautical', 'metric', 'imperial_depth'] as const).map((o) => <option key={o} value={o}>{choices.unitPresets[o]}</option>)}
            </select>
          </PageField>
          <PageField name={choices.timeZoneLabel}>
            <select data-testid="settings-timezone-select" value={prefs.timeZoneMode} onChange={(e) => updatePrefs({ timeZoneMode: e.target.value as typeof prefs.timeZoneMode })}>
              {(['utc', 'local', 'ship_port'] as const).map((o) => <option key={o} value={o}>{choices.timeZoneModes[o]}</option>)}
            </select>
          </PageField>
          <PageField name={choices.currencyLabel}>
            <select data-testid="settings-currency-select" value={prefs.currency} onChange={(e) => updatePrefs({ currency: e.target.value as typeof prefs.currency })}>
              {(['EUR', 'USD', 'GBP', 'TRY'] as const).map((o) => <option key={o} value={o}>{choices.currencyOptions[o]}</option>)}
            </select>
          </PageField>
        </div>
      </PageSection>

      <PageSection title={copy.role[0]} note={copy.role[1]} testId="settings-persona-selector">
        <Choice name={copy.role[0]} testId="settings-persona" options={['fleet_manager', 'captain', 'finance', 'agent'] as const} value={persona} label={(o) => personas[o]} onChange={onPersona} />
        <button type="button" className="hp-word" data-testid="settings-gauges" onClick={() => onOpen('gauges')}>{copy.roleGauges}</button>
      </PageSection>

      <PageSection title={copy.sharing} testId="settings-sharing">
        <Toggle name={copy.offline} testId="offline-mode-toggle" {...offline} />
        <Toggle name={frame.redaction} testId="topbar-redaction-btn" {...redaction} />
        <Toggle name={frame.board} testId="topbar-board-mode-btn" {...board} />
      </PageSection>

      <PageSection title={copy.technical[0]} note={copy.technical[1]} testId="settings-diagnostics-section">
        <PageRows
          rows={[
            { name: copy.station[0], value: station.online ? copy.answers : copy.silent, note: copy.station[1] },
            { name: copy.age, value: station.online && station.age !== '4D' ? station.age : copy.unknown },
            { name: copy.network, value: !station.online ? copy.unknown : station.airgapStrict ? copy.closed : copy.open },
            { name: copy.memory[0], value: measured ? `${whole(drawing.estimatedGpuMiB)} MiB` : copy.unknown, note: copy.memory[1] },
            { name: copy.frames, value: measured ? whole(drawing.fps) : copy.unknown },
          ]}
        />
        <Toggle name={copy.meter} testId="topbar-forensic-hud-btn" {...meter} />
        <div className="hp-row">
          <button type="button" className="hp-word" data-testid="topbar-daemon-status-btn" aria-expanded={evidence} onClick={() => setEvidence((v) => !v)}>{copy.evidence}</button>
          <button type="button" className="hp-word" data-testid="settings-verification" onClick={() => onOpen('verification')}>{copy.checks}</button>
        </div>
        {evidence && <div className="hp-old"><ProvenancePopover provenance={station.provenance} lineageSteps={station.lineage} onClose={() => setEvidence(false)} /></div>}
        <details>
          <summary className="hp-word">{copy.features}</summary>
          <p data-testid="diagnostics-flags-summary">{Object.entries(flags).filter(([, on]) => on).map(([name]) => name).join(', ')}</p>
        </details>
      </PageSection>
    </HorizonPage>
  );
}
