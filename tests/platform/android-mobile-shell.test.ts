/**
 * @vitest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider, type CaelusLocale } from '../../src/i18n';
import {
  ANDROID_BACK_EVENT,
  clearAndroidBackHandlers,
  dispatchAndroidBackPress,
  isAndroidTauriRuntime,
  isAndroidUserAgent,
  isMobileTauriRuntime,
  registerAndroidBackHandler,
  syncMobilePlatformDomAttributes,
} from '../../src/platform/mobilePlatform';
import {
  BridgeNightModeView,
  type BridgeNightTelemetrySnapshot,
} from '../../src/components/bridge/BridgeNightModeView';
import { CaelusNetworkPanel } from '../../src/components/CaelusNetworkPanel';
import { clearHeardShips } from '../../src/network/heardShipsStore';
import {
  buildScheduledCertificateReminders,
  getPeriodicAlertDelayStats,
  PeriodicAlertDelayTracker,
  pollAndEvaluateDesktopAlerts,
  recordPeriodicAlertTick,
  resetPeriodicAlertDelayTracker,
} from '../../src/platform/desktopAlertsBridge';
import type { ShipCertificate } from '../../src/domain/portEntry/certificateTracker';

const REPO_ROOT = path.resolve(__dirname, '../..');

const BANNED_UI_PATTERNS: readonly RegExp[] = [
  /\basistan\b/i,
  /\btaktik\b/i,
  /\begemen\b/i,
  /\byeni\s+nesil\b/i,
  /\bkomuta\s+alanı\b/i,
  /\boperasyon\s+resmi\b/i,
  /\bdevrimsel\b/i,
  /\bsinerji\b/i,
];

const ANDROID_WEBVIEW_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A.240505.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36';
const WINDOWS_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const LINUX_DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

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

const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  'userAgent'
);
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  'platform'
);

function setNavigatorOverride(ua: string, platform = ''): void {
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value: ua,
  });
  Object.defineProperty(window.navigator, 'platform', {
    configurable: true,
    value: platform,
  });
}

function restoreNavigator(): void {
  if (originalUserAgentDescriptor) {
    Object.defineProperty(window.navigator, 'userAgent', originalUserAgentDescriptor);
  }
  if (originalPlatformDescriptor) {
    Object.defineProperty(window.navigator, 'platform', originalPlatformDescriptor);
  }
}

function clearTauriRuntime(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.__TAURI_INTERNALS__;
  delete g.isTauri;
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.isTauri;
}

function installTauriRuntime(): void {
  const internals = {
    invoke: vi.fn(async () => null),
    metadata: { currentWindow: { label: 'main' } },
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
  (globalThis as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
}

function makeCoverageBody() {
  return {
    ok: true,
    db_bound: true,
    active_stations: 0,
    quarantined_stations: 0,
    live_vessels: 0,
    messages_last_hour: 0,
    stations: [],
    free_tier_capacity: {
      d1_daily_write_limit: 100_000,
      worker_daily_request_limit: 100_000,
      estimated_max_raw_messages_per_day_free_plan: 1_800_000,
      aggregation_window_s: 60,
    },
    contributor_programme: {
      min_avg_vessels_per_day: 10,
      min_uptime_7d_pct: 90,
    },
    fetched_at_utc: '2026-12-25T22:00:00.000Z',
  };
}

function makeMyStationsBody() {
  return {
    ok: true,
    signed_in: true,
    company_pro_unlocked: false,
    thresholds: {
      min_avg_vessels_per_day: 10,
      min_uptime_7d_pct: 90,
    },
    stations: [],
    fetched_at_utc: '2026-12-25T22:00:00.000Z',
  };
}

function makeCert(partial: Partial<ShipCertificate> & Pick<ShipCertificate, 'id' | 'kind'>): ShipCertificate {
  return {
    id: partial.id,
    imo: partial.imo ?? '9357597',
    kind: partial.kind,
    customTitle: partial.customTitle ?? null,
    number: partial.number ?? null,
    issuedBy: partial.issuedBy ?? null,
    issuedOn: partial.issuedOn ?? '2025-01-01',
    expiresOn: partial.expiresOn ?? null,
    createdAtUtc: partial.createdAtUtc ?? '2026-01-01T00:00:00Z',
  };
}

beforeEach(() => {
  window.localStorage.clear();
  clearTauriRuntime();
  clearAndroidBackHandlers();
  clearHeardShips();
  resetPeriodicAlertDelayTracker();
  restoreNavigator();
  window.history.replaceState({}, '', '/');
  delete document.documentElement.dataset.caelusNativePlatform;
  delete document.documentElement.dataset.caelusKeyboardOpen;
  document.documentElement.style.removeProperty('--caelus-keyboard-inset');
  document.documentElement.removeAttribute('data-bridge-night');
});

afterEach(() => {
  cleanup();
  clearTauriRuntime();
  clearAndroidBackHandlers();
  clearHeardShips();
  resetPeriodicAlertDelayTracker();
  restoreNavigator();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.caelusNativePlatform;
  delete document.documentElement.dataset.caelusKeyboardOpen;
  document.documentElement.style.removeProperty('--caelus-keyboard-inset');
  document.documentElement.removeAttribute('data-bridge-night');
});

describe('Paket W (C4.2) — Android Tauri runtime detection, safe-area DOM sync & Back LIFO stack', () => {
  it('distinguishes Android Tauri from desktop web, mobile web, desktop Tauri (Windows/Linux), and iOS Tauri', () => {
    expect(isAndroidUserAgent(ANDROID_WEBVIEW_UA)).toBe(true);
    expect(isAndroidUserAgent(WINDOWS_DESKTOP_UA)).toBe(false);
    expect(isAndroidUserAgent(LINUX_DESKTOP_UA)).toBe(false);

    // Desktop & mobile web browsers (not Tauri): ALWAYS false
    expect(isAndroidTauriRuntime({ isTauri: false, userAgent: WINDOWS_DESKTOP_UA, platform: 'Win32' })).toBe(false);
    expect(isAndroidTauriRuntime({ isTauri: false, userAgent: ANDROID_WEBVIEW_UA, platform: 'Linux aarch64' })).toBe(false);
    expect(isMobileTauriRuntime({ isTauri: false, userAgent: ANDROID_WEBVIEW_UA, platform: 'Linux aarch64' })).toBe(false);

    // Desktop Tauri (Windows / Linux / macOS): ALWAYS false
    expect(isAndroidTauriRuntime({ isTauri: true, userAgent: WINDOWS_DESKTOP_UA, platform: 'Win32' })).toBe(false);
    expect(isAndroidTauriRuntime({ isTauri: true, userAgent: LINUX_DESKTOP_UA, platform: 'Linux x86_64' })).toBe(false);
    expect(isMobileTauriRuntime({ isTauri: true, userAgent: WINDOWS_DESKTOP_UA, platform: 'Win32' })).toBe(false);
    expect(isMobileTauriRuntime({ isTauri: true, userAgent: LINUX_DESKTOP_UA, platform: 'Linux x86_64' })).toBe(false);

    // Android Tauri (WebView UA or explicit platform token): TRUE
    expect(
      isAndroidTauriRuntime({ isTauri: true, userAgent: ANDROID_WEBVIEW_UA, platform: 'Linux aarch64' })
    ).toBe(true);
    expect(isAndroidTauriRuntime({ isTauri: true, platform: 'android' })).toBe(true);
    expect(
      isMobileTauriRuntime({ isTauri: true, userAgent: ANDROID_WEBVIEW_UA, platform: 'Linux aarch64' })
    ).toBe(true);

    // iOS Tauri: isAndroidTauriRuntime=false, isMobileTauriRuntime=true
    expect(isAndroidTauriRuntime({ isTauri: true, userAgent: IOS_UA, platform: 'iPhone' })).toBe(false);
    expect(isMobileTauriRuntime({ isTauri: true, userAgent: IOS_UA, platform: 'iPhone' })).toBe(true);
  });

  it('syncs data-caelus-native-platform cleanly and keeps keyboard inset observers no-op on desktop/web', () => {
    // Web browser
    const cleanupWeb = syncMobilePlatformDomAttributes({
      isTauri: false,
      userAgent: WINDOWS_DESKTOP_UA,
      platform: 'Win32',
    });
    expect(document.documentElement.dataset.caelusNativePlatform).toBe('web');
    expect(document.documentElement.style.getPropertyValue('--caelus-keyboard-inset')).toBe('');
    cleanupWeb();

    // Desktop Tauri
    const cleanupDesktop = syncMobilePlatformDomAttributes({
      isTauri: true,
      userAgent: WINDOWS_DESKTOP_UA,
      platform: 'Win32',
    });
    expect(document.documentElement.dataset.caelusNativePlatform).toBe('desktop');
    expect(document.documentElement.style.getPropertyValue('--caelus-keyboard-inset')).toBe('');
    cleanupDesktop();

    // Android Tauri with mocked visualViewport resize
    const vvTarget = new EventTarget();
    let vvHeight = 844;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        get height() {
          return vvHeight;
        },
        offsetTop: 0,
        addEventListener: vvTarget.addEventListener.bind(vvTarget),
        removeEventListener: vvTarget.removeEventListener.bind(vvTarget),
      },
    });

    const cleanupAndroid = syncMobilePlatformDomAttributes({
      isTauri: true,
      userAgent: ANDROID_WEBVIEW_UA,
      platform: 'Linux aarch64',
    });
    expect(document.documentElement.dataset.caelusNativePlatform).toBe('android');
    expect(document.documentElement.style.getPropertyValue('--caelus-keyboard-inset')).toBe('0px');
    expect(document.documentElement.dataset.caelusKeyboardOpen).toBe('false');

    // Soft keyboard opens (300 px height)
    vvHeight = 544;
    vvTarget.dispatchEvent(new Event('resize'));
    expect(document.documentElement.style.getPropertyValue('--caelus-keyboard-inset')).toBe('300px');
    expect(document.documentElement.dataset.caelusKeyboardOpen).toBe('true');

    // Soft keyboard closes
    vvHeight = 844;
    vvTarget.dispatchEvent(new Event('resize'));
    expect(document.documentElement.style.getPropertyValue('--caelus-keyboard-inset')).toBe('0px');
    expect(document.documentElement.dataset.caelusKeyboardOpen).toBe('false');
    cleanupAndroid();

    // Verify index.html uses viewport-fit=cover and caelus.css scopes Android safe-area rules strictly
    const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('viewport-fit=cover');
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'styles', 'caelus.css'), 'utf8');
    expect(css).toContain('html[data-caelus-native-platform="android"]');
    expect(css).toContain('env(safe-area-inset-top');
    expect(css).toContain('var(--caelus-keyboard-inset, 0px)');
    expect(css).toContain('min-height: 48px');
  });

  it('processes registerAndroidBackHandler / dispatchAndroidBackPress in LIFO order with idempotent cleanup', () => {
    const order: string[] = [];
    expect(dispatchAndroidBackPress()).toBe(false);

    const unsubFirst = registerAndroidBackHandler(() => {
      order.push('first');
      return true;
    });
    const unsubSecond = registerAndroidBackHandler(() => {
      order.push('second-pass');
      return false;
    });
    const unsubThird = registerAndroidBackHandler(() => {
      order.push('third');
      return true;
    });

    // Topmost handler (third) consumes first
    expect(dispatchAndroidBackPress()).toBe(true);
    expect(order).toEqual(['third']);

    // Unregistering third falls through second (returns false) to first (returns true)
    unsubThird();
    unsubThird(); // idempotent second call
    expect(dispatchAndroidBackPress()).toBe(true);
    expect(order).toEqual(['third', 'second-pass', 'first']);

    // Custom Android Back event calls handler and cancels event on Android Tauri
    const cleanupAndroid = syncMobilePlatformDomAttributes({
      isTauri: true,
      userAgent: ANDROID_WEBVIEW_UA,
      platform: 'Linux aarch64',
    });
    const backEv = new CustomEvent(ANDROID_BACK_EVENT, { cancelable: true });
    window.dispatchEvent(backEv);
    expect(backEv.defaultPrevented).toBe(true);
    expect(order).toEqual(['third', 'second-pass', 'first', 'second-pass', 'first']);

    unsubFirst();
    unsubSecond();
    expect(dispatchAndroidBackPress()).toBe(false);
    cleanupAndroid();
  });

  it('omits desktop-only alwaysOnTop and openSeparateWindow controls in BridgeNightModeView on Android Tauri while keeping dimmer, fullscreen, nav & close', () => {
    installTauriRuntime();
    setNavigatorOverride(ANDROID_WEBVIEW_UA, 'Linux aarch64');

    const onClose = vi.fn();
    const onAlwaysOnTop = vi.fn();
    const onSeparateWindow = vi.fn();
    const onNavigate = vi.fn();

    render(
      React.createElement(I18nProvider, {
        initialLocale: 'tr',
        children: React.createElement(BridgeNightModeView, {
          open: true,
          onClose,
          telemetry: SAMPLE_TELEMETRY,
          isNativeDesktop: true,
          alwaysOnTop: false,
          onToggleAlwaysOnTop: onAlwaysOnTop,
          onOpenSeparateWindow: onSeparateWindow,
          onNavigateDomain: onNavigate,
        }),
      })
    );

    const overlay = screen.getByTestId('bridge-night-mode-overlay');
    expect(overlay.getAttribute('data-native-desktop')).toBe('false');
    expect(screen.queryByTestId('bridge-night-always-on-top-btn')).toBeNull();
    expect(screen.queryByTestId('bridge-night-open-separate-window-btn')).toBeNull();

    // Red-light dimmer, auto-dim, fullscreen, quick-nav, and close remain accessible
    expect(screen.getByTestId('bridge-night-dim-down-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bridge-night-dim-slider')).toBeInTheDocument();
    expect(screen.getByTestId('bridge-night-dim-up-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bridge-night-autodim-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bridge-night-fullscreen-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bridge-night-quick-nav')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('bridge-night-exit-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAlwaysOnTop).not.toHaveBeenCalled();
    expect(onSeparateWindow).not.toHaveBeenCalled();
  });
});

describe('Paket W (C4.4) — Android UDP-only station UI in CaelusNetworkPanel', () => {
  it('locks to UDP-only, hides USB serial selector, never fetches serial ports, and renders 4-locale notice with zero banned words', async () => {
    const requestedUrls: string[] = [];
    const startPayloads: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        if (url.startsWith('/api/v1/network/coverage')) {
          return new Response(JSON.stringify(makeCoverageBody()), { status: 200 });
        }
        if (url.startsWith('/api/v1/network/my-stations')) {
          return new Response(JSON.stringify(makeMyStationsBody()), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/status') {
          return new Response(
            JSON.stringify({
              ok: true,
              running: false,
              station_id: 'stn_android0011223344556677',
              input_mode: 'serial',
              batches_sent: 0,
              sentences_received: 0,
              last_flush_utc: null,
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/start') {
          startPayloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              ok: true,
              running: true,
              station_id: 'stn_android0011223344556677',
              input_mode: 'udp',
              batches_sent: 0,
              sentences_received: 0,
              last_flush_utc: null,
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/heard') {
          return new Response(
            JSON.stringify({ ok: true, station_id: 'stn_android0011223344556677', sentences: [] }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      })
    );

    const expectedNotices: Record<CaelusLocale, string> = {
      tr: 'Android istasyonu yalnızca uygulama açıkken yerel UDP (127.0.0.1:10110) dinler; USB seri AIS alıcıları Android sürümünde kapsam dışıdır.',
      en: 'Android station listens on local UDP (127.0.0.1:10110) only while the app is open; USB serial AIS receivers are out of scope on Android.',
      el: 'Ο σταθμός Android ακούει μόνο τοπικό UDP (127.0.0.1:10110) όσο η εφαρμογή είναι ανοιχτή· οι σειριακοί δέκτες USB AIS είναι εκτός πεδίου στο Android.',
      fr: "La station Android écoute uniquement en UDP local (127.0.0.1:10110) tant que l'application est ouverte ; les récepteurs AIS série USB sont hors périmètre sur Android.",
    };

    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      cleanup();
      render(
        React.createElement(I18nProvider, {
          initialLocale: locale,
          children: React.createElement(CaelusNetworkPanel, { forceAndroidPlatform: true }),
        })
      );

      await waitFor(() =>
        expect(screen.getByTestId('my-station-id').textContent).toBe('stn_android0011223344556677')
      );

      // UDP mode locked; USB serial completely omitted
      expect(screen.getByTestId('my-station-mode-udp')).toBeInTheDocument();
      expect(screen.getByTestId('my-station-udp-input')).toBeInTheDocument();
      expect(screen.queryByTestId('my-station-mode-serial')).toBeNull();
      expect(screen.queryByTestId('my-station-serial-select')).toBeNull();
      expect(screen.queryByTestId('my-station-refresh-ports-btn')).toBeNull();

      // Honest 4-locale notice rendered with 0px corners & zero banned words
      const notice = screen.getByTestId('android-station-udp-only-notice');
      expect(notice.textContent).toBe(expectedNotices[locale]);
      expect(notice.style.borderRadius).toBe('0px');

      const panelText = screen.getByTestId('my-station-panel').textContent ?? '';
      for (const pat of BANNED_UI_PATTERNS) {
        expect(panelText).not.toMatch(pat);
      }

      if (locale === 'tr') {
        fireEvent.click(screen.getByTestId('my-station-toggle-btn'));
        await waitFor(() => expect(startPayloads.length).toBeGreaterThan(0));
        expect(startPayloads[0]?.mode).toBe('udp');
        expect(startPayloads[0]?.udp_listen_addr).toBe('127.0.0.1:10110');
        expect(startPayloads[0]?.serial_port).toBeUndefined();
      }
    }

    // Must NEVER call `/api/v1/desktop/station/ports` on Android
    expect(requestedUrls.some((u) => u.includes('/api/v1/desktop/station/ports'))).toBe(false);
  });
});

describe('Paket W (C4.3) — Scheduled certificate reminders & honest periodic alert delay tracker', () => {
  it('computes exact 30d/7d/0d UTC schedule items, skips noExpiry (itc/iee/afs), missing dates & past triggers, and never invents certificates', () => {
    expect(buildScheduledCertificateReminders([], '2026-12-25')).toEqual([]);
    expect(buildScheduledCertificateReminders([makeCert({ id: 'c1', kind: 'smc', expiresOn: '2027-02-01' })], 'invalid')).toEqual([]);

    const certs: ShipCertificate[] = [
      // All 3 triggers in future/today: 30d=2027-01-01, 7d=2027-01-24, 0d=2027-01-31
      makeCert({ id: 'cert-smc', kind: 'smc', expiresOn: '2027-01-31' }),
      // Only 7d (2026-12-25) & 0d (2027-01-01) remain; 30d (2026-12-02) is in the past and skipped
      makeCert({ id: 'cert-issc', kind: 'issc', expiresOn: '2027-01-01', customTitle: 'ISSC Custom' }),
      // Already expired in the past -> all trigger dates < today -> skipped
      makeCert({ id: 'cert-past', kind: 'iopp', expiresOn: '2026-12-20' }),
      // noExpiry kinds -> always skipped even if expiresOn is populated
      makeCert({ id: 'cert-itc', kind: 'itc', expiresOn: '2027-01-15' }),
      makeCert({ id: 'cert-iee', kind: 'iee', expiresOn: '2027-01-15' }),
      makeCert({ id: 'cert-afs', kind: 'afs', expiresOn: '2027-01-15' }),
      // Missing expiry date -> skipped
      makeCert({ id: 'cert-missing-date', kind: 'load-line', expiresOn: null }),
    ];

    const reminders = buildScheduledCertificateReminders(certs, '2026-12-25');

    expect(
      reminders.map((r) => ({
        certificateId: r.certificateId,
        bucket: r.bucket,
        daysBeforeExpiry: r.daysBeforeExpiry,
        triggerAtUtc: r.triggerAtUtc,
        severity: r.severity,
      }))
    ).toEqual([
      {
        certificateId: 'cert-issc',
        bucket: '7d',
        daysBeforeExpiry: 7,
        triggerAtUtc: '2026-12-25T09:00:00Z',
        severity: 'critical',
      },
      {
        certificateId: 'cert-issc',
        bucket: '0d',
        daysBeforeExpiry: 0,
        triggerAtUtc: '2027-01-01T09:00:00Z',
        severity: 'critical',
      },
      {
        certificateId: 'cert-smc',
        bucket: '30d',
        daysBeforeExpiry: 30,
        triggerAtUtc: '2027-01-01T09:00:00Z',
        severity: 'high',
      },
      {
        certificateId: 'cert-smc',
        bucket: '7d',
        daysBeforeExpiry: 7,
        triggerAtUtc: '2027-01-24T09:00:00Z',
        severity: 'critical',
      },
      {
        certificateId: 'cert-smc',
        bucket: '0d',
        daysBeforeExpiry: 0,
        triggerAtUtc: '2027-01-31T09:00:00Z',
        severity: 'critical',
      },
    ]);
  });

  it('keeps PeriodicAlertDelayTracker delays strictly null before 2 real ticks and accurately tracks Doze lag', async () => {
    const tracker = new PeriodicAlertDelayTracker(300_000);

    // 0 ticks -> strictly null delays (zero fabricated metrics)
    expect(tracker.getStats()).toEqual({
      samples: 0,
      lastDelayMs: null,
      maxDelayMs: null,
      expectedIntervalMs: 300_000,
      lastPollUtc: null,
    });

    // Tick 1 -> still null delays until a real interval elapses
    const t0 = Date.parse('2026-12-25T20:00:00.000Z');
    expect(tracker.recordTick(300_000, t0)).toEqual({
      samples: 0,
      lastDelayMs: null,
      maxDelayMs: null,
      expectedIntervalMs: 300_000,
      lastPollUtc: '2026-12-25T20:00:00.000Z',
    });

    // Tick 2 -> exact on-time 5 min interval (0 ms lag)
    const t1 = t0 + 300_000;
    expect(tracker.recordTick(300_000, t1)).toEqual({
      samples: 1,
      lastDelayMs: 0,
      maxDelayMs: 0,
      expectedIntervalMs: 300_000,
      lastPollUtc: '2026-12-25T20:05:00.000Z',
    });

    // Tick 3 -> Android Doze delayed wake by 12 minutes (elapsed 17 min = 1_020_000 ms, delay = 720_000 ms)
    const t2 = t1 + 1_020_000;
    expect(tracker.recordTick(300_000, t2)).toEqual({
      samples: 2,
      lastDelayMs: 720_000,
      maxDelayMs: 720_000,
      expectedIntervalMs: 300_000,
      lastPollUtc: '2026-12-25T20:22:00.000Z',
    });

    // Tick 4 -> normal wake with 15 s jitter (elapsed 315_000 ms, delay = 15_000 ms, max stays 720_000 ms)
    const t3 = t2 + 315_000;
    expect(tracker.recordTick(300_000, t3)).toEqual({
      samples: 3,
      lastDelayMs: 15_000,
      maxDelayMs: 720_000,
      expectedIntervalMs: 300_000,
      lastPollUtc: '2026-12-25T20:27:15.000Z',
    });

    // Module-level helper shares exact same honest behavior
    recordPeriodicAlertTick(60_000, t0);
    expect(getPeriodicAlertDelayStats().lastDelayMs).toBeNull();
    recordPeriodicAlertTick(60_000, t0 + 95_000);
    expect(getPeriodicAlertDelayStats()).toMatchObject({
      samples: 1,
      lastDelayMs: 35_000,
      maxDelayMs: 35_000,
      expectedIntervalMs: 60_000,
    });

    // pollAndEvaluateDesktopAlerts forwards expected_interval_ms and now_epoch_ms when provided
    const evalBodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/v1/desktop/alerts/evaluate')) {
        evalBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            ok: true,
            dispatched: [],
            suppressed_simulated: 0,
            suppressed_duplicate: 0,
            certificate_reminders: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ alerts: [] }), { status: 200 });
    });

    const res = await pollAndEvaluateDesktopAlerts({
      fetchImpl: mockFetch as unknown as typeof fetch,
      todayYmd: '2026-12-25',
      expectedIntervalMs: 300_000,
      nowEpochMs: t2,
    });
    expect(res).toEqual({
      ok: true,
      dispatchedCount: 0,
      suppressedSimulated: 0,
      suppressedDuplicate: 0,
      certificateReminderCount: 0,
    });
    expect(evalBodies).toEqual([
      {
        alerts: [],
        today_ymd: '2026-12-25',
        expected_interval_ms: 300_000,
        now_epoch_ms: t2,
      },
    ]);
  });
});
