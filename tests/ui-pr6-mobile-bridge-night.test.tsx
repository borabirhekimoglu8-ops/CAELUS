/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, readStoredUserLocale, USER_LOCALE_STORAGE_KEY } from '../src/i18n';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import type { WorkScreenId } from '../src/domain/navigation/workScreens';
import { SwipeableSituationCard } from '../src/components/mobile/SwipeableSituationCard';
import {
  BridgeNightModeView,
  type BridgeNightTelemetrySnapshot,
} from '../src/components/bridge/BridgeNightModeView';
import {
  BRIDGE_NIGHT_AIRGAP_INVARIANT,
  BRIDGE_NIGHT_STORAGE_KEY,
  readBridgeNightPrefs,
  resolveBridgeRedPhosphor,
} from '../src/theme/bridgeNightMode';
import {
  formatClockForTimeZone,
  formatUserCurrencyFromEur,
  formatUserDepth,
  formatUserDistance,
  formatUserSpeed,
  formatUserTemp,
  formatUserTimestamp,
  LIVE_ECB_FX_STORAGE_KEY,
  readUserRegionalPrefs,
  REGIONAL_PREFS_STORAGE_KEY,
  resolveShipPortIanaAsync,
  writeUserRegionalPrefs,
} from '../src/domain/preferences/userRegionalPrefs';
import { MOBILE_BRIDGE_COPY_BY_LOCALE } from '../src/domain/mobile/mobileBridgeCopy';
import { MENU_PARITY_MAP } from '../src/domain/navigation/menuModel';

const TURKISH_ONLY_CHAR_RE = /[ğĞşŞıİ]/;
const BANNED_PHRASES = [
  'komuta alanı',
  'egemen komuta',
  'egemen platform',
  'yeni nesil',
  'operasyon resmi',
  'taktik',
  'asistan',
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
  windLabel: '18.0 kn',
  waveLabel: '1.4 m',
  visibilityLabel: '10.0 nm',
  ukcMarginLabel: '4.2 m',
  nextPortLabel: 'Piraeus (GRPIR)',
  clockLabel: '22:15:00',
  clockZoneLabel: 'UTC',
  weatherObservedLabel: '2026-12-16 22:00 UTC',
  weatherSourceLabel: 'Open-Meteo Marine',
  activeAlertCount: 1,
  topAlertHeadline: 'Heavy swell forecast off Cape Sounion',
};

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-bridge-night');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-bridge-night');
});

describe('Task 11 PR 6 — Copy Integrity & Function Parity', () => {
  it('has zero banned phrases across all 4 locales and zero Turkish characters in English copy', () => {
    for (const [loc, copy] of Object.entries(MOBILE_BRIDGE_COPY_BY_LOCALE)) {
      const serialized = JSON.stringify(copy).toLocaleLowerCase('tr-TR');
      for (const banned of BANNED_PHRASES) {
        expect(serialized, `Banned phrase "${banned}" in ${loc}`).not.toContain(banned);
      }
      if (loc === 'en') {
        expect(TURKISH_ONLY_CHAR_RE.test(JSON.stringify(copy))).toBe(false);
      }
    }
  });

  it('registers mobile tabs, bridge night mode, and regional prefs in MENU_PARITY_MAP within <= 2 clicks', () => {
    const ids = new Set(MENU_PARITY_MAP.map((r) => r.id));
    expect(ids.has('mobile-bottom-tabs')).toBe(true);
    expect(ids.has('bridge-night-mode')).toBe(true);
    expect(ids.has('regional-user-prefs')).toBe(true);
    for (const rec of MENU_PARITY_MAP) {
      expect(rec.maxClicks).toBeLessThanOrEqual(2);
      expect(rec.quickJumpAvailable).toBe(true);
    }
  });
});

describe('Task 11 PR 6 — Unified Horizon Places (`Filo / Sefer / Çekirdek / Şirket`)', () => {
  const mode = () => ({ on: false, toggle: vi.fn() });
  const baseFrame = {
    activeDomain: 'globe' as const,
    inPassage: false,
    page: null,
    companyBrand: null,
    current: null,
    persona: 'fleet_manager' as const,
    ship: null,
    voyage: null,
    recents: [],
    hidden: new Set<WorkScreenId>(),
    redaction: mode(),
    board: mode(),
    bridgeNight: mode(),
    exportHandlers: { onPrintA4: vi.fn(), onPrintAuthority: vi.fn(), onCopySummary: vi.fn(), onOpenStudio3d: vi.fn() },
    onRecent: vi.fn(),
    onShipPapers: vi.fn(),
    onShipRoute: vi.fn(),
    onSearch: vi.fn(),
    onAsk: vi.fn(),
    onHome: vi.fn(),
    onEmergency: vi.fn(),
  };

  it('renders 4 Turkish places with real-data badges and supports 2-tap sub-domain navigation', () => {
    const onPlace = vi.fn();
    const onOpen = vi.fn();
    render(
      <I18nProvider initialLocale="tr">
        <HorizonFrame
          {...baseFrame}
          badgeCounts={{ fleetCount: 4, activeVoyageCount: 2, openIngestCount: 1, warningCount: 3 }}
          onPlace={onPlace}
          onOpen={onOpen}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('nav-heading-filo').textContent).toContain('Filo');
    expect(screen.getByTestId('nav-heading-sefer').textContent).toContain('Sefer');
    expect(screen.getByTestId('nav-heading-cekirdek').textContent).toContain('Çekirdek');
    expect(screen.getByTestId('nav-heading-sirket').textContent).toContain('Şirket');

    expect(screen.getByTestId('nav-badge-filo').textContent).toBe('4');
    expect(screen.getByTestId('nav-badge-sefer').textContent).toBe('3');
    expect(screen.getByTestId('nav-badge-sirket').textContent).toBe('⚠3');

    // Tap 1 on Sefer triggers the Sefer place
    fireEvent.click(screen.getByTestId('nav-heading-sefer'));
    expect(onPlace).toHaveBeenCalledWith('sefer');

    // 2-tap navigation via Menu reaches Manifests & Commercial cleanly
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-manifests_commercial'));
    expect(onOpen).toHaveBeenCalledWith('manifests_commercial');

    // Tapping Çekirdek goes directly to CAELUS Çekirdek
    fireEvent.click(screen.getByTestId('nav-heading-cekirdek'));
    expect(onPlace).toHaveBeenCalledWith('cekirdek');
  });

  it('omits zero-count badges (zero invented numbers) and keeps English places leak-free', () => {
    render(
      <I18nProvider initialLocale="en">
        <HorizonFrame
          {...baseFrame}
          badgeCounts={{ fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 }}
          onPlace={vi.fn()}
          onOpen={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.queryByTestId('nav-badge-filo')).toBeNull();
    expect(screen.queryByTestId('nav-badge-sefer')).toBeNull();
    expect(screen.queryByTestId('nav-badge-sirket')).toBeNull();

    const barText = screen.getByTestId('frame-places').textContent ?? '';
    expect(TURKISH_ONLY_CHAR_RE.test(barText)).toBe(false);
    expect(barText).toContain('Fleet');
    expect(barText).toContain('Voyage');
    expect(barText).toContain('Core');
    expect(barText).toContain('Company');
  });
});

describe('Task 11 PR 6 — Swipeable Situation Card', () => {
  it('triggers primary action on right swipe and acknowledge toggle on left swipe, respecting prefers-reduced-motion', () => {
    const onPrimary = vi.fn();
    const onAck = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <SwipeableSituationCard
          cardId="cert-1"
          acknowledged={false}
          onSwipePrimary={onPrimary}
          onSwipeToggleAck={onAck}
        >
          <div data-testid="card-body">Certificate expiring</div>
        </SwipeableSituationCard>
      </I18nProvider>
    );

    const shell = screen.getByTestId('bugun-swipe-shell-cert-1');
    // Touch swipe right >= 64px
    fireEvent.touchStart(shell, { touches: [{ clientX: 40, clientY: 100 }] });
    fireEvent.touchMove(shell, { touches: [{ clientX: 120, clientY: 102 }] });
    expect(shell.getAttribute('data-swipe-state')).toBe('right');
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 120, clientY: 102 }] });
    expect(onPrimary).toHaveBeenCalledTimes(1);
    expect(onAck).not.toHaveBeenCalled();

    // Touch swipe left <= -64px
    fireEvent.touchStart(shell, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchMove(shell, { touches: [{ clientX: 110, clientY: 101 }] });
    expect(shell.getAttribute('data-swipe-state')).toBe('left');
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 110, clientY: 101 }] });
    expect(onAck).toHaveBeenCalledTimes(1);

    // prefers-reduced-motion keeps card transform static while dragging
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({
      matches: q === '(prefers-reduced-motion: reduce)',
      media: q,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      fireEvent.touchStart(shell, { touches: [{ clientX: 40, clientY: 100 }] });
      fireEvent.touchMove(shell, { touches: [{ clientX: 110, clientY: 100 }] });
      expect(screen.getByTestId('bugun-swipe-track-cert-1').style.transform).toBe('');
      fireEvent.touchCancel(shell, { changedTouches: [{ clientX: 110, clientY: 100 }] });
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});

describe('Task 11 PR 6 — Reusable Bridge Night Mode Component', () => {
  it('enforces IACS UR E26/E27 air-gap invariant, activates red theme, auto-dims on idle, wakes on touch, and exposes Task 12 / Prompt 24 hooks', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const onAlwaysOnTop = vi.fn();
    const onNavigate = vi.fn();

    expect(BRIDGE_NIGHT_AIRGAP_INVARIANT).toEqual({
      connectsToEcdis: false,
      connectsToShipNmeaNetwork: false,
      connectsToOtNetwork: false,
      standard: 'IACS UR E26/E27',
    });

    render(
      <I18nProvider initialLocale="tr">
        <BridgeNightModeView
          open={true}
          onClose={onClose}
          telemetry={SAMPLE_TELEMETRY}
          onNavigateDomain={onNavigate}
          isNativeDesktop={true}
          alwaysOnTop={false}
          onToggleAlwaysOnTop={onAlwaysOnTop}
          captainVoiceSlot={<button type="button" data-testid="mock-captain-voice">Voice Ready</button>}
          idleTimeoutMs={500}
        />
      </I18nProvider>
    );

    const overlay = screen.getByTestId('bridge-night-mode-overlay');
    expect(document.documentElement.getAttribute('data-bridge-night')).toBe('true');
    expect(overlay.getAttribute('data-ecdis-connected')).toBe('false');
    expect(overlay.getAttribute('data-ot-connected')).toBe('false');
    expect(overlay.getAttribute('data-native-desktop')).toBe('true');
    expect(overlay.getAttribute('data-auto-dimmed')).toBe('false');
    expect(screen.getByTestId('bridge-night-airgap-notice').textContent).toContain('IACS UR E26/E27');

    // Auto-dim activates after idle timeout and wakes immediately on pointerdown
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(overlay.getAttribute('data-auto-dimmed')).toBe('true');

    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    expect(overlay.getAttribute('data-auto-dimmed')).toBe('false');

    // Brightness persistence & WCAG-safe red phosphor steps
    fireEvent.click(screen.getByTestId('bridge-night-dim-down-btn'));
    expect(readBridgeNightPrefs().brightnessPct).toBe(70);
    expect(window.localStorage.getItem(BRIDGE_NIGHT_STORAGE_KEY)).toContain('70');
    expect(resolveBridgeRedPhosphor(35, true).primaryText).toBe('#EF4444');

    // Task 12 always-on-top hook & Prompt 24 voice slot
    fireEvent.click(screen.getByTestId('bridge-night-always-on-top-btn'));
    expect(onAlwaysOnTop).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('bridge-night-voice-slot')).toBeTruthy();
    expect(screen.getByTestId('mock-captain-voice')).toBeTruthy();

    // Quick nav closes overlay and navigates
    fireEvent.click(screen.getByTestId('bridge-night-nav-cekirdek'));
    expect(onNavigate).toHaveBeenCalledWith('assistant');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Task 11 PR 6 — User Regional Preferences (`language`, `units`, `timeZone`, `currency`)', () => {
  it('persists units, timezone, and currency cleanly and formats nautical vs metric vs imperial', () => {
    const saved = writeUserRegionalPrefs({
      unitPreset: 'metric',
      timeZoneMode: 'ship_port',
      currency: 'USD',
    });
    expect(saved).toMatchObject({
      unitPreset: 'metric',
      distance: 'km',
      speed: 'kmh',
      depth: 'm',
      temp: 'C',
      timeZoneMode: 'ship_port',
      currency: 'USD',
    });
    expect(readUserRegionalPrefs()).toEqual(saved);
    expect(window.localStorage.getItem(REGIONAL_PREFS_STORAGE_KEY)).toContain('"metric"');

    expect(formatUserDistance(100, { distance: 'nm' })).toBe('100.0 nm');
    expect(formatUserDistance(100, { distance: 'km' })).toBe('185.2 km');
    expect(formatUserSpeed(10, { speed: 'kn' })).toBe('10.0 kn');
    expect(formatUserSpeed(10, { speed: 'kmh' })).toBe('18.5 km/h');
    expect(formatUserDepth(10, { depth: 'ft' })).toBe('32.8 ft');
    expect(formatUserTemp(20, { temp: 'F' })).toBe('68.0 °F');
  });

  it('never invents static FX rates when live ECB snapshot is missing, and converts accurately when real ECB snapshot exists', () => {
    // Missing ECB FX snapshot -> stays honestly in original EUR
    const noFx = formatUserCurrencyFromEur(1000, 'USD', 'en', null, 0);
    expect(noFx.converted).toBe(false);
    expect(noFx.currencyUsed).toBe('EUR');
    expect(noFx.formatted).toContain('€');

    // Verified live ECB snapshot -> converts cleanly to USD
    const withFx = formatUserCurrencyFromEur(
      1000,
      'USD',
      'en',
      {
        base: 'EUR',
        date: '2026-12-15',
        rates: { EUR: 1, USD: 1.085, TRY: 38.2, GBP: 0.85 },
        sourceUrl: '/api/v1/market/gazette',
      },
      0
    );
    expect(withFx.converted).toBe(true);
    expect(withFx.currencyUsed).toBe('USD');
    expect(withFx.rateDate).toBe('2026-12-15');
    expect(withFx.formatted).toContain('$1,085');
    expect(window.localStorage.getItem(LIVE_ECB_FX_STORAGE_KEY)).toBeNull();
  });

  it('resolves ship/port offline IANA time zone (Piraeus & Istanbul) and formats UTC vs ship_port timestamps', async () => {
    const piraeusIana = await resolveShipPortIanaAsync(37.9475, 23.6372);
    const istanbulIana = await resolveShipPortIanaAsync(41.0082, 28.9784);
    expect(piraeusIana).toBe('Europe/Athens');
    expect(istanbulIana).toBe('Europe/Istanbul');

    const utcStr = formatUserTimestamp('2026-12-16T12:00:00Z', 'en', 'utc');
    expect(utcStr).toContain('12:00');
    expect(utcStr).toContain('UTC');

    const istStr = formatUserTimestamp('2026-12-16T12:00:00Z', 'en', 'ship_port', {
      lat: 41.0082,
      lon: 28.9784,
    });
    expect(istStr).toContain('15:00');
    expect(istStr).toContain('UTC+3');

    const clk = formatClockForTimeZone(new Date('2026-12-16T12:00:00Z'), 'en', 'ship_port', {
      lat: 41.0082,
      lon: 28.9784,
    });
    expect(clk.timeText).toBe('15:00:00');
    expect(clk.zoneLabel).toContain('Europe/Istanbul');
  });

  it('persists stored user locale safely via USER_LOCALE_STORAGE_KEY', () => {
    expect(readStoredUserLocale()).toBeNull();
    window.localStorage.setItem(USER_LOCALE_STORAGE_KEY, 'fr');
    expect(readStoredUserLocale()).toBe('fr');
  });
});
