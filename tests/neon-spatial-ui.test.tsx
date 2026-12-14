import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, setActiveLocale } from '../src/i18n';
import { TopTelemetryBar } from '../src/components/hud/TopTelemetryBar';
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

  it('TopTelemetryBar renders VRAM/FPS <371 MiB pill & freshness badge with zero forbidden jargon', () => {
    const onToggleForensicHud = vi.fn();
    const { container, rerender } = render(
      <I18nProvider initialLocale="tr">
        <TopTelemetryBar
          corridorCode="TRIZM-GRJKH"
          distanceNm={44.2}
          vesselImo="8607933"
          vesselName="EGE EXPRESS"
          daemonHealth={null}
          wsConnected={false}
          redacted={false}
          boardMode={false}
          forensicOpen={false}
          visionHubActive={false}
          themeMode="color"
          onToggleRedaction={vi.fn()}
          onToggleBoardMode={vi.fn()}
          onToggleForensicHud={onToggleForensicHud}
          onOpenVisionHub={vi.fn()}
          onOpenCommandOS={vi.fn()}
        />
      </I18nProvider>
    );

    const vramPill = screen.getByTestId('topbar-vram-fps-pill');
    expect(vramPill.textContent).toContain('371 MiB');
    expect(vramPill.textContent).toContain('FPS');
    fireEvent.click(vramPill);
    expect(onToggleForensicHud).toHaveBeenCalledTimes(1);

    const freshnessBadge = screen.getByTestId('topbar-freshness-badge');
    expect(freshnessBadge.getAttribute('data-freshness')).toBe('4d');
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // Verify stale state with age badge (Item 19)
    rerender(
      <I18nProvider initialLocale="tr">
        <TopTelemetryBar
          corridorCode="TRIZM-GRJKH"
          distanceNm={44.2}
          vesselImo="8607933"
          vesselName="EGE EXPRESS"
          daemonHealth={{
            status: 'OK',
            version: '4.0.0',
            airgap_strict: true,
            verified_records: 12,
            inbox_dir: './inbox',
            timestamp_utc: new Date(Date.now() - 600_000).toISOString(),
          }}
          wsConnected={true}
          redacted={false}
          boardMode={false}
          forensicOpen={false}
          visionHubActive={false}
          themeMode="color"
          onToggleRedaction={vi.fn()}
          onToggleBoardMode={vi.fn()}
          onToggleForensicHud={onToggleForensicHud}
          onOpenVisionHub={vi.fn()}
          onOpenCommandOS={vi.fn()}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('topbar-freshness-badge').getAttribute('data-freshness')).toBe('stale');
    expect(screen.getByTestId('topbar-freshness-badge').textContent).toContain('dk');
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

  it('Cloudflare Pages _headers, TopTelemetryBar high-contrast role pills & HolographicCaelusBackdrop verify cleanly', () => {
    const headersPath = path.resolve(__dirname, '..', 'public', '_headers');
    expect(fs.existsSync(headersPath)).toBe(true);
    const headersText = fs.readFileSync(headersPath, 'utf8');
    expect(headersText).toContain('Cross-Origin-Opener-Policy: same-origin');
    expect(headersText).toContain('Cross-Origin-Embedder-Policy: require-corp');
    expect(headersText).toContain("connect-src 'self' http://127.0.0.1:8787 ws://127.0.0.1:8787 data: blob:;");
    expect(headersText).not.toContain("'unsafe-eval'");
    expect(headersText).not.toContain('[http://');

    const onChangeRole = vi.fn();
    render(
      <I18nProvider initialLocale="tr">
        <HolographicCaelusBackdrop />
        <TopTelemetryBar
          corridorCode={null}
          distanceNm={null}
          vesselImo={null}
          vesselName={null}
          daemonHealth={null}
          wsConnected={false}
          redacted={false}
          boardMode={false}
          forensicOpen={false}
          themeMode="color"
          visionCtx={{
            route: null,
            vessel: null,
            allVessels: [],
            evalBundle: null,
            commercial: null,
            maintenance: null,
            avgTicketFareEur: 38,
            expectedLoadFactorPct: 68,
            fuelPriceEurPerTon: 815,
            windSpeedKnots: 14,
            waveHeightMeters: 1.1,
            visibilityNm: 8.5,
            planLocked: false,
            onTogglePlanLock: vi.fn(),
            scenarioName: 'TEST',
            onChangeScenarioName: vi.fn(),
            decisionNotes: [],
            onAddDecisionNote: vi.fn(),
            activeRole: 'executive',
            onChangeRole,
            onOpenVoiceLog: vi.fn(),
            onShowProvenance: vi.fn(),
            onNotifySuccess: vi.fn(),
            calmNotice: null,
          }}
          onToggleRedaction={vi.fn()}
          onToggleBoardMode={vi.fn()}
          onToggleForensicHud={vi.fn()}
          onOpenCommandOS={vi.fn()}
        />
      </I18nProvider>
    );

    const backdrop = screen.getByTestId('holographic-caelus-backdrop');
    expect(backdrop).toHaveClass('caelus-no-print');

    const bridgeBtn = screen.getByTestId('topbar-role-btn-bridge');
    const complianceBtn = screen.getByTestId('topbar-role-btn-compliance');
    expect(bridgeBtn.textContent).toBe('Operasyon / Kaptan');
    expect(complianceBtn.textContent).toBe('Uyum / Klas');

    fireEvent.click(bridgeBtn);
    expect(onChangeRole).toHaveBeenCalledWith('bridge');
    fireEvent.click(complianceBtn);
    expect(onChangeRole).toHaveBeenCalledWith('compliance');
  });
});
