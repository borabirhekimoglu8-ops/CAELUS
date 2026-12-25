import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, setActiveLocale } from '../src/i18n';
import { SettingsPage } from '../src/screens/horizon/SettingsPage';
import { DEFAULT_CAELUS_FLAGS } from '../src/domain/flags/featureFlags';
import { getLatestVramTelemetry, publishVramTelemetry } from '../src/webgl/vramTelemetryBus';
import { HolographicCaelusBackdrop } from '../src/components/HolographicCaelusBackdrop';
import { ForensicAuditHud } from '../src/components/hud/ForensicAuditHud';
import { SpatialAssistantOverlay } from '../src/components/hud/SpatialAssistantOverlay';
import { evaluateNaturalLanguageSpatialQuery } from '../src/assistant/spatialIntentEngine';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { findForbiddenJargon } from '../src/utils/jargonGuard';

describe('CAELUS NEON — Corporate Frosted Paper HUD, VRAM Pill & Section C Spatial Assistant UI', () => {
  afterEach(() => {
    setActiveLocale('en');
  });

  it('SettingsPage reports real measured VRAM/FPS telemetry and toggles ForensicAuditHud with zero forbidden jargon', () => {
    const startSnap = getLatestVramTelemetry();
    const onToggleForensicHud = vi.fn();
    const off = () => ({ on: false, toggle: vi.fn() });

    try {
      publishVramTelemetry({
        ...startSnap,
        estimatedGpuMiB: 124,
        fps: 58,
        drawCalls: 42,
        triangles: 18500,
      });

      const { container } = render(
        <I18nProvider initialLocale="tr">
          <SettingsPage
            place={null}
            light="auto"
            onLight={vi.fn()}
            theme="color"
            onTheme={vi.fn()}
            access={{ colorBlindSafe: false, largeText: false }}
            onAccess={vi.fn()}
            persona="fleet_manager"
            onPersona={vi.fn()}
            bridgeNight={off()}
            offline={off()}
            redaction={off()}
            board={off()}
            meter={{ on: false, toggle: onToggleForensicHud }}
            flags={DEFAULT_CAELUS_FLAGS}
            onOpen={vi.fn()}
            onBack={vi.fn()}
          />
        </I18nProvider>
      );

      const diag = screen.getByTestId('settings-diagnostics-section');
      expect(diag.textContent).toContain('124 MiB');
      expect(diag.textContent).toContain('58');
      fireEvent.click(screen.getByTestId('topbar-forensic-hud-btn'));
      expect(onToggleForensicHud).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId('topbar-daemon-status-btn'));
      expect(screen.getByTestId('provenance-popover')).toBeInTheDocument();
      expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
    } finally {
      publishVramTelemetry(startSnap);
    }
  });

  it('ForensicAuditHud renders white Frosted Paper panel with WDDM VRAM budget and zero jargon', () => {
    const { container } = render(
      <ForensicAuditHud open={true} onClose={vi.fn()} daemonOnline={false} externalRequestCount={0} />
    );

    expect(screen.getByTestId('forensic-audit-hud')).toBeInTheDocument();
    expect(screen.getByTestId('hud-vram-budget-readout').textContent).toContain('/ 371 MiB');
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });

  it('SpatialAssistantOverlay exercises NL 4D scrub, Context Lock, Why? Drawer & Crisis Triage Mode with zero jargon', () => {
    const route = computeMaritimeSeaRoute(VERIFIED_MARITIME_PORTS[0], VERIFIED_MARITIME_PORTS[1]);
    const onSubmitQuery = vi.fn();
    const onToggleContextLock = vi.fn();
    const onToggleCrisisMode = vi.fn();
    const onExportExecutiveBriefing = vi.fn();

    const ctxLock = {
      locked: true,
      corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
      vesselImo: '8607933',
      vesselName: 'TEST SHIP',
      viewport: null,
      activeUtcMs: Date.UTC(2026, 6, 15, 10, 0, 0),
      voyageProgress: 0.4,
    };
    const outcome = evaluateNaturalLanguageSpatialQuery({
      query: '30 dk ileri sar',
      route,
      vessel: null,
      contextLock: ctxLock,
    });

    const { container, rerender } = render(
      <SpatialAssistantOverlay
        route={route}
        vessel={null}
        contextLock={ctxLock}
        onToggleContextLock={onToggleContextLock}
        onSubmitQuery={onSubmitQuery}
        activeEphemeralLayer={null}
        onClearEphemeralLayer={vi.fn()}
        lastOutcome={outcome}
        crisisMode={false}
        onToggleCrisisMode={onToggleCrisisMode}
        onOpenEmergencyCards={vi.fn()}
        onExportExecutiveBriefing={onExportExecutiveBriefing}
        blueprintCadMode={false}
        onToggleBlueprintCad={vi.fn()}
        orbitLock={false}
        onToggleOrbitLock={vi.fn()}
      />
    );

    // NL 4D Scrub submission
    fireEvent.change(screen.getByTestId('spatial-nl-scrub-input'), {
      target: { value: '14:30 UTC' },
    });
    fireEvent.click(screen.getByTestId('spatial-nl-submit-btn'));
    expect(onSubmitQuery).toHaveBeenCalledWith('14:30 UTC');

    // Context lock & Executive briefing export
    fireEvent.click(screen.getByTestId('spatial-context-lock-btn'));
    expect(onToggleContextLock).toHaveBeenCalled();
    // View and Export menus start closed; PNG export lives in the Export menu
    expect(screen.getByTestId('spatial-view-menu').hasAttribute('hidden')).toBe(true);
    expect(screen.getByTestId('spatial-export-menu').hasAttribute('hidden')).toBe(true);
    fireEvent.click(screen.getByTestId('spatial-export-menu-btn'));
    expect(screen.getByTestId('spatial-export-menu').hasAttribute('hidden')).toBe(false);
    fireEvent.click(screen.getByTestId('executive-briefing-export-btn'));
    expect(onExportExecutiveBriefing).toHaveBeenCalled();
    expect(screen.getByTestId('spatial-export-menu').hasAttribute('hidden')).toBe(true);

    // One-click "Why?" / "Show Evidence" explainability drawer (SQL/graph query, UTC, Z3 rule tree)
    fireEvent.click(screen.getByTestId('why-explainability-btn'));
    const drawer = screen.getByTestId('why-explainability-drawer');
    expect(drawer.textContent).toContain('SAT');
    expect(drawer.textContent).toContain('SCRUB_4D');
    expect(screen.getByTestId('why-rule-tree').textContent).toContain('SOLAS');
    expect(screen.getByTestId('why-sql-graph-trace').textContent).toContain('vessel_state_4d');
    expect(screen.getByTestId('why-sql-graph-trace').textContent).toContain('PortAuthority');
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // Crisis Triage Mode zero-clutter overlay (Top 3 actions + Draft VTS/NAVTEX notice)
    rerender(
      <SpatialAssistantOverlay
        route={route}
        vessel={null}
        contextLock={ctxLock}
        onToggleContextLock={onToggleContextLock}
        onSubmitQuery={onSubmitQuery}
        activeEphemeralLayer={null}
        onClearEphemeralLayer={vi.fn()}
        lastOutcome={outcome}
        crisisMode={true}
        onToggleCrisisMode={onToggleCrisisMode}
        onOpenEmergencyCards={vi.fn()}
        onExportExecutiveBriefing={onExportExecutiveBriefing}
        blueprintCadMode={false}
        onToggleBlueprintCad={vi.fn()}
        orbitLock={false}
        onToggleOrbitLock={vi.fn()}
      />
    );
    expect(screen.getByTestId('crisis-triage-panel')).toBeInTheDocument();
    expect(screen.getByTestId('crisis-show-cpa-btn')).toBeInTheDocument();
    expect(screen.getByTestId('crisis-open-sopep-btn')).toBeInTheDocument();
    expect(screen.getByTestId('crisis-export-briefing-btn')).toBeInTheDocument();
    expect(screen.getByTestId('crisis-draft-notice').textContent).toContain('VTS / COASTAL SAFETY');
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });

  it('Cloudflare Pages _headers, SettingsPage high-contrast role selector & HolographicCaelusBackdrop verify cleanly', () => {
    const headersPath = path.resolve(__dirname, '..', 'public', '_headers');
    expect(fs.existsSync(headersPath)).toBe(true);
    const headersText = fs.readFileSync(headersPath, 'utf8');
    expect(headersText).toContain('Cross-Origin-Opener-Policy: same-origin');
    expect(headersText).toContain('Cross-Origin-Embedder-Policy: require-corp');
    expect(headersText).toContain("connect-src 'self' http://127.0.0.1:8787 ws://127.0.0.1:8787 data: blob:;");
    expect(headersText).not.toContain("'unsafe-eval'");
    expect(headersText).not.toContain('[http://');

    const onPersona = vi.fn();
    const off = () => ({ on: false, toggle: vi.fn() });
    render(
      <I18nProvider initialLocale="tr">
        <HolographicCaelusBackdrop />
        <SettingsPage
          place={null}
          light="auto"
          onLight={vi.fn()}
          theme="color"
          onTheme={vi.fn()}
          access={{ colorBlindSafe: false, largeText: false }}
          onAccess={vi.fn()}
          persona="fleet_manager"
          onPersona={onPersona}
          bridgeNight={off()}
          offline={off()}
          redaction={off()}
          board={off()}
          meter={off()}
          flags={DEFAULT_CAELUS_FLAGS}
          onOpen={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );

    const backdrop = screen.getByTestId('holographic-caelus-backdrop');
    expect(backdrop).toHaveClass('caelus-no-print');

    fireEvent.click(screen.getByTestId('settings-persona-captain'));
    fireEvent.click(screen.getByTestId('settings-persona-finance'));
    expect(onPersona).toHaveBeenCalledWith('captain');
    expect(onPersona).toHaveBeenCalledWith('finance');
  });
});
