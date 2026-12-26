import React, { Suspense, lazy } from 'react';
import { useI18n, type CaelusLocale } from '../../i18n';
import type { PassageDrawerId } from '../../theme/caelusPalette';
import { ECDIS_BRIDGE_PALETTES, type BridgeLightingMode } from '../../theme/ecdisPalettes';
import { CaelusBrandMark } from '../CaelusBrandMark';
import { routeMapCopy } from './routeMapCopy';

const ModuleRailButtons = lazy(() =>
  import('../../screens/ModuleRailButtons').then((m) => ({ default: m.ModuleRailButtons }))
);

type DrawerId = NonNullable<PassageDrawerId>;

function lightingLine(locale: CaelusLocale, mode: BridgeLightingMode): string {
  if (locale === 'tr') return `Köprüüstü aydınlatma: ${ECDIS_BRIDGE_PALETTES[mode].labelTr}`;
  if (locale === 'el') {
    return `Φωτισμός γέφυρας: ${mode === 'day' ? 'Ημέρα' : mode === 'dusk' ? 'Λυκόφως' : 'Νυχτερινή όραση'}`;
  }
  if (locale === 'fr') {
    return `Éclairage passerelle : ${mode === 'day' ? 'Jour' : mode === 'dusk' ? 'Crépuscule' : 'Vision nocturne'}`;
  }
  return `Bridge lighting: ${mode === 'day' ? 'Daylight' : mode === 'dusk' ? 'Dusk' : 'Night vision'}`;
}

interface RouteMapToolsProps {
  open: boolean;
  onClose: () => void;
  onBackToHome: () => void;
  activeDrawer: PassageDrawerId;
  onToggleDrawer: (id: DrawerId) => void;
  tacticalLayersOpen: boolean;
  onToggleTacticalLayers: () => void;
  bridgeLighting: BridgeLightingMode;
  onCycleBridgeLighting: () => void;
  windShown: boolean;
  onToggleWind: () => void;
  portDensityShown: boolean;
  onTogglePortDensity: () => void;
  watchlistCount: number;
  watchlistVisible: boolean;
  onToggleWatchlist?: () => void;
  guidedDemoActive: boolean;
  onStartGuidedDemo?: () => void;
  onToggleCommandShell?: () => void;
  bridgeInspectorOpen: boolean;
  onToggleBridgeInspector?: () => void;
}

/** Everything the old icon rail held, as named lines. It stays mounted while closed. */
export const RouteMapTools: React.FC<RouteMapToolsProps> = (p) => {
  const { locale, t, tf } = useI18n();
  const copy = routeMapCopy();
  // A line that opens something else closes the list; a switch leaves it open.
  const leave = (act: () => void) => () => {
    p.onClose();
    act();
  };
  const drawer = (id: DrawerId, label: string) => (
    <button
      type="button"
      data-testid={`rail-btn-${id}`}
      aria-pressed={p.activeDrawer === id}
      onClick={leave(() => p.onToggleDrawer(id))}
    >
      {label}
    </button>
  );

  return (
    <aside className="rm-panel rm-tools no-print" data-testid="left-56px-rail" aria-label={copy.tools} hidden={!p.open}>
      <header>
        <CaelusBrandMark variant="rail" lightingMode={p.bridgeLighting} onClick={p.onBackToHome} />
        <h2>{copy.tools}</h2>
        <button type="button" data-testid="route-map-tools-close" onClick={p.onClose}>{copy.close}</button>
      </header>

      <h3>{copy.voyage}</h3>
      <div className="rm-lines">
        {drawer('route_safety', t('ui.routeSafetySpeedTitle'))}
        {drawer('notebook', t('ui.localKnowledgeNotebook'))}
        {drawer('agents_competitors', t('ui.localPortAgentsComp'))}
        {drawer('commercial_class', t('ui.sixChannelSalesClass'))}
        {drawer('executive_report', t('ui.execFinalFeasibilityTitle'))}
      </div>

      <h3>{copy.view}</h3>
      <div className="rm-lines">
        <button
          type="button"
          data-testid="rail-btn-tactical_layers"
          aria-pressed={p.tacticalLayersOpen}
          onClick={leave(p.onToggleTacticalLayers)}
        >
          {t('ui.tacticalPhysicsLayers')}
        </button>
        <button type="button" data-testid="rail-btn-ecdis-lighting" onClick={p.onCycleBridgeLighting}>
          {lightingLine(locale, p.bridgeLighting)}
        </button>
        <button type="button" data-testid="rail-btn-wind-particles" aria-pressed={p.windShown} onClick={p.onToggleWind}>
          {t('ui.liveWindWaveFlow')}
        </button>
        <button type="button" data-testid="rail-btn-port-density" aria-pressed={p.portDensityShown} onClick={p.onTogglePortDensity}>
          {t('ui.portDensityHeatmap')}
        </button>
        {p.onToggleWatchlist && (
          <button type="button" data-testid="rail-btn-watchlist" aria-pressed={p.watchlistVisible} onClick={leave(p.onToggleWatchlist)}>
            {t('ui.proactiveWatchlistAlerts')}
            {p.watchlistCount > 0 && <span>{p.watchlistCount}</span>}
          </button>
        )}
        {p.onToggleBridgeInspector && (
          <button
            type="button"
            data-testid="toggle-bridge-inspector-btn"
            aria-pressed={p.bridgeInspectorOpen}
            onClick={leave(p.onToggleBridgeInspector)}
          >
            {tf('slot-bridge-inspector-toggle')}
          </button>
        )}
        {p.onToggleCommandShell && (
          <button type="button" data-testid="toggle-command-shell-btn" onClick={leave(p.onToggleCommandShell)}>
            {t('ui.ecdisShellBtn')}
          </button>
        )}
      </div>

      <h3>{copy.records}</h3>
      <div className="rm-lines">
        {drawer('deck_logbook', t('ui.offlineVoiceDeckLogAnd'))}
        {drawer('correspondence', t('drawers.correspondence'))}
        {drawer('autonomous_wave2', t('drawers.autonomous_wave2'))}
        {p.onStartGuidedDemo && (
          <button type="button" data-testid="rail-btn-guided-demo" aria-pressed={p.guidedDemoActive} onClick={leave(p.onStartGuidedDemo)}>
            {t('wave2.demoBannerTitle')}
          </button>
        )}
      </div>

      <h3>{copy.modules}</h3>
      <div className="rm-lines">
        {/* CAELUS-SEAM:module-rail */}
        <Suspense fallback={null}>
          <ModuleRailButtons
            activeDrawer={p.activeDrawer}
            onToggle={(id) => leave(() => p.onToggleDrawer(id as DrawerId))()}
          />
        </Suspense>
      </div>
    </aside>
  );
};
