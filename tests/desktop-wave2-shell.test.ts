/**
 * @vitest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  BridgeNightModeView,
  type BridgeNightTelemetrySnapshot,
} from '../src/components/bridge/BridgeNightModeView';
import {
  BRIDGE_WINDOW_HASH,
  closeNativeBridgeWindow,
  getNativeBridgeWindowState,
  isBridgeWindowHash,
  openNativeBridgeWindow,
  pushNativeBridgeTelemetry,
} from '../src/platform/nativeWindow';
import {
  filterLiveDesktopAlerts,
  isSimulatedDesktopAlert,
  mirrorCertificatesToDesktop,
  pollAndEvaluateDesktopAlerts,
} from '../src/platform/desktopAlertsBridge';
import { addShipCertificate } from '../src/data/browserCertificateStore';

const REPO_ROOT = path.resolve(__dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop', 'src-tauri');

const BANNED_AI_WORDS = [
  'asistan',
  'taktik',
  'egemen',
  'yeni nesil',
  'komuta alanı',
  'operasyon resmi',
  'devrimsel',
  'sinerji',
];

const SAMPLE_TELEMETRY: BridgeNightTelemetrySnapshot = {
  vesselName: 'MV AEGEAN STAR',
  vesselImo: '9357597',
  corridorLabel: 'TRIST → GRPIR',
  distanceLabel: '355.0 nm',
  speedLabel: '14.2 kn',
  courseDeg: 214,
  windLabel: '16.0 kn',
  waveLabel: '1.2 m',
  visibilityLabel: '10.0 nm',
  ukcMarginLabel: '4.5 m',
  nextPortLabel: 'Piraeus (GRPIR)',
  clockLabel: '23:10:00',
  clockZoneLabel: 'UTC',
  weatherObservedLabel: '2026-12-25 23:00 UTC',
  weatherSourceLabel: 'Open-Meteo Marine',
  activeAlertCount: 0,
  topAlertHeadline: null,
};

function clearTauriRuntime(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.__TAURI_INTERNALS__;
  delete g.isTauri;
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.isTauri;
}

function installTauriMock(
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
  label = 'main'
): void {
  const internals = {
    invoke,
    metadata: { currentWindow: { label } },
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
  (globalThis as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
}

beforeEach(() => {
  window.localStorage.clear();
  clearTauriRuntime();
  window.history.replaceState({}, '', '/');
  document.documentElement.removeAttribute('data-bridge-night');
});

afterEach(() => {
  cleanup();
  clearTauriRuntime();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
  document.documentElement.removeAttribute('data-bridge-night');
});

describe('Paket U (C2.2) — bridge.json minimal capabilities & tauri.conf.json wiring', () => {
  it('enforces minimal window/event-only permissions in capabilities/bridge.json with ZERO http or fs/shell permissions', () => {
    const capPath = path.join(DESKTOP_DIR, 'capabilities', 'bridge.json');
    expect(fs.existsSync(capPath)).toBe(true);
    const cap = JSON.parse(fs.readFileSync(capPath, 'utf8')) as {
      identifier: string;
      windows: string[];
      permissions: Array<string | { identifier?: string }>;
    };
    expect(cap.identifier).toBe('bridge-capability');
    expect(cap.windows).toEqual(['bridge']);

    const permIds = cap.permissions.map((p) => (typeof p === 'string' ? p : p.identifier ?? ''));
    expect(permIds).toEqual([
      'core:default',
      'core:window:allow-set-always-on-top',
      'core:window:allow-set-fullscreen',
      'core:window:allow-is-fullscreen',
      'core:window:allow-close',
      'core:window:allow-set-focus',
      'core:window:allow-outer-position',
      'core:window:allow-outer-size',
      'core:window:allow-set-position',
      'core:window:allow-set-size',
      'core:event:allow-listen',
      'core:event:allow-emit',
    ]);
    for (const id of permIds) {
      expect(id).not.toMatch(/^http:/);
      expect(id).not.toMatch(/^fs:/);
      expect(id).not.toMatch(/^shell:/);
    }

    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(DESKTOP_DIR, 'tauri.conf.json'), 'utf8')
    ) as {
      app: { security: { capabilities: string[] } };
      plugins?: { updater?: { pubkey?: string } };
    };
    expect(tauriConf.app.security.capabilities).toEqual(['main-capability', 'bridge-capability']);
    // Zero fabricated minisign pubkey in tauri.conf.json prior to C3.2 owner stop point
    expect(tauriConf.plugins?.updater?.pubkey).toBeUndefined();
  });
});

describe('Paket U (C2.2) — nativeWindow bridge-window helpers & 60 s staleness indicator', () => {
  it('detects #/bridge-window hashes accurately and returns safe browser fallbacks without throwing', async () => {
    expect(isBridgeWindowHash(BRIDGE_WINDOW_HASH)).toBe(true);
    expect(isBridgeWindowHash('#/bridge-window?display=2')).toBe(true);
    expect(isBridgeWindowHash('#/bridge-window/')).toBe(true);
    expect(isBridgeWindowHash('#/home')).toBe(false);
    expect(isBridgeWindowHash('')).toBe(false);

    // Outside Tauri desktop: zero errors, safe defaults
    expect(await openNativeBridgeWindow(SAMPLE_TELEMETRY)).toBe(false);
    expect(await closeNativeBridgeWindow()).toBe(false);
    expect(await pushNativeBridgeTelemetry(SAMPLE_TELEMETRY)).toBe(false);
    expect(await getNativeBridgeWindowState()).toBeNull();
  });

  it('invokes desktop bridge-window commands and reads local bridge-window state in Tauri mode', async () => {
    const invoke = vi.fn(async () => true);
    installTauriMock(invoke, 'main');

    expect(await openNativeBridgeWindow(SAMPLE_TELEMETRY)).toBe(true);
    expect(invoke).toHaveBeenCalledWith('desktop_open_bridge_window', {
      telemetry: SAMPLE_TELEMETRY,
    });

    expect(await pushNativeBridgeTelemetry(SAMPLE_TELEMETRY)).toBe(true);
    expect(invoke).toHaveBeenCalledWith('desktop_push_bridge_telemetry', {
      telemetry: SAMPLE_TELEMETRY,
    });

    expect(await closeNativeBridgeWindow()).toBe(true);
    expect(invoke).toHaveBeenCalledWith('desktop_close_bridge_window');

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          open: true,
          latest_telemetry: SAMPLE_TELEMETRY,
          received_at_utc: '2026-12-25T23:10:00Z',
          received_at_epoch_ms: 1_798_240_200_000,
          stale_after_secs: 60,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const st = await getNativeBridgeWindowState(fetchMock as unknown as typeof fetch);
    expect(st).toEqual({
      open: true,
      latestTelemetry: SAMPLE_TELEMETRY,
      receivedAtUtc: '2026-12-25T23:10:00Z',
      receivedAtEpochMs: 1_798_240_200_000,
      staleAfterSecs: 60,
    });
  });

  it('renders 60 s staleness banner only when elapsed > 60_000 ms and gates separate-window button cleanly', () => {
    const onOpenSeparate = vi.fn();
    const baseMs = 1_798_240_200_000;

    // Fresh telemetry (45s old): NO stale banner; separate window button visible in main desktop
    const { rerender } = render(
      React.createElement(I18nProvider, {
        initialLocale: 'tr',
        children: React.createElement(BridgeNightModeView, {
          open: true,
          onClose: vi.fn(),
          telemetry: SAMPLE_TELEMETRY,
          isNativeDesktop: true,
          onOpenSeparateWindow: onOpenSeparate,
          telemetryReceivedAtMs: baseMs,
          nowMsOverride: baseMs + 45_000,
        }),
      })
    );

    expect(screen.queryByTestId('bridge-telemetry-stale')).toBeNull();
    const sepBtn = screen.getByTestId('bridge-night-open-separate-window-btn');
    expect(sepBtn.textContent).toContain('Ayrı pencerede aç');
    fireEvent.click(sepBtn);
    expect(onOpenSeparate).toHaveBeenCalledTimes(1);

    // Stale telemetry (75s old) inside standalone window: shows crisp red banner with exact seconds and hides separate-window button
    rerender(
      React.createElement(I18nProvider, {
        initialLocale: 'tr',
        children: React.createElement(BridgeNightModeView, {
          open: true,
          onClose: vi.fn(),
          telemetry: SAMPLE_TELEMETRY,
          isNativeDesktop: true,
          isStandaloneWindow: true,
          onOpenSeparateWindow: onOpenSeparate,
          telemetryReceivedAtMs: baseMs,
          nowMsOverride: baseMs + 75_000,
        }),
      })
    );

    const staleBanner = screen.getByTestId('bridge-telemetry-stale');
    expect(staleBanner.getAttribute('data-stale-secs')).toBe('75');
    expect(staleBanner.textContent).toContain('75');
    expect(screen.queryByTestId('bridge-night-open-separate-window-btn')).toBeNull();

    // Browser mode: separate-window button MUST NOT render
    cleanup();
    render(
      React.createElement(I18nProvider, {
        initialLocale: 'en',
        children: React.createElement(BridgeNightModeView, {
          open: true,
          onClose: vi.fn(),
          telemetry: SAMPLE_TELEMETRY,
          isNativeDesktop: false,
          onOpenSeparateWindow: onOpenSeparate,
          telemetryReceivedAtMs: baseMs,
          nowMsOverride: baseMs + 90_000,
        }),
      })
    );
    expect(screen.queryByTestId('bridge-night-open-separate-window-btn')).toBeNull();
    expect(screen.getByTestId('bridge-telemetry-stale').textContent).toContain('90s');
  });
});

describe('Paket U (C2.4) — browserCertificateStore mirror fail-safety & desktopAlertsBridge A1 guard', () => {
  it('never throws or calls fetch in web browsers when saving a ship certificate, and mirrors fail-safely inside Tauri', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      throw new Error('network down');
    });

    // Browser mode: zero desktop mirror fetch calls
    const certWeb = addShipCertificate('9357597', {
      kind: 'smc',
      expiresOn: '2027-01-10',
    });
    expect(certWeb.imo).toBe('9357597');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Tauri mode: best-effort POST /api/v1/desktop/certificates/mirror; rejecting fetch NEVER throws
    installTauriMock(vi.fn(async () => null), 'main');
    const certDesktop = addShipCertificate('9357597', {
      kind: 'issc',
      expiresOn: '2026-12-30',
    });
    expect(certDesktop.kind).toBe('issc');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/desktop/certificates/mirror',
      expect.objectContaining({ method: 'POST' })
    );

    expect(await mirrorCertificatesToDesktop([certDesktop])).toBe(false);
  });

  it('enforces the A1 simulation guard on client alerts and still evaluates offline certificate reminders when live API is offline', async () => {
    expect(
      isSimulatedDesktopAlert({
        id: '1',
        title: 'Meltem',
        severity: 'critical',
        shockScenario: 'meltem_surge',
      })
    ).toBe(true);
    expect(
      isSimulatedDesktopAlert({
        id: '2',
        title: 'Sim',
        severity: 'high',
        simulated: true,
      })
    ).toBe(true);
    expect(
      isSimulatedDesktopAlert({
        id: '3',
        title: 'Scenario',
        severity: 'critical',
        source: 'scenario_runner',
      })
    ).toBe(true);

    const filtered = filterLiveDesktopAlerts([
      { id: 'sim-1', title: 'Meltem', severity: 'critical', shockScenario: 'meltem_surge' },
      { id: 'sim-2', title: 'Demo', severity: 'high', source: 'demo_generator' },
      { id: 'low-1', title: 'Info', severity: 'low', source: 'live_weather' },
      { id: 'live-1', title: 'Gale warning', severity: 'high', source: 'live_weather' },
    ]);
    expect(filtered.map((a) => a.id)).toEqual(['live-1']);

    // Simulate offline live alert fetch + online local Rust evaluator
    const evalPayloads: unknown[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/v1/desktop/alerts/evaluate')) {
        evalPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(
          JSON.stringify({
            ok: true,
            dispatched: [{ id: 'cert:c1:2026-12-28:le_7d', kind: 'certificate_reminder' }],
            suppressed_simulated: 0,
            suppressed_duplicate: 0,
            certificate_reminders: [{ certificate_id: 'c1', days_left: 3 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error('offline');
    });

    const summary = await pollAndEvaluateDesktopAlerts({
      fetchImpl: mockFetch as unknown as typeof fetch,
      todayYmd: '2026-12-25',
    });
    expect(summary).toEqual({
      ok: true,
      dispatchedCount: 1,
      suppressedSimulated: 0,
      suppressedDuplicate: 0,
      certificateReminderCount: 1,
    });
    expect(evalPayloads).toEqual([{ alerts: [], today_ymd: '2026-12-25' }]);
  });
});

describe('Paket U (C1.4) — Turkish stay-on guide quality & zero banned words', () => {
  it('docs/desktop-station-stay-on.md exists, covers all four stay-on topics, and contains zero banned words', () => {
    const docPath = path.join(REPO_ROOT, 'docs', 'desktop-station-stay-on.md');
    expect(fs.existsSync(docPath)).toBe(true);
    const text = fs.readFileSync(docPath, 'utf8');
    const lower = text.toLocaleLowerCase('tr-TR');

    expect(text).toContain("CAELUS'u Göster");
    expect(text).toContain('Köprü Gece Penceresi');
    expect(text).toContain('İstasyon Durumu');
    expect(text).toContain('Çıkış');
    expect(lower).toContain('varsayılan olarak kapalı');
    expect(lower).toContain('30 saniye');
    expect(lower).toContain('tek örnek');

    for (const word of BANNED_AI_WORDS) {
      expect(lower, `Banned word "${word}" found in docs/desktop-station-stay-on.md`).not.toContain(
        word
      );
    }
  });
});
