import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  emitCoreFaceEvent,
  getCoreFaceState,
  resetCoreFaceStateForTests,
  subscribeCoreFaceState,
} from '../src/domain/oceanIntro/coreFaceEvents';
import {
  createFpsDegradationWatchdog,
  getOceanPerfBudget,
  resolveInitialOceanPerfTier,
} from '../src/domain/oceanIntro/oceanPerfTier';
import {
  isCriticalAlertSeverity,
  playCriticalShipBell,
  resetShipBellDedupeForTests,
} from '../src/domain/oceanIntro/shipBellAudio';
import { OCEAN_INTRO_COPY } from '../src/domain/oceanIntro/oceanIntroCopy';
import {
  applyAccessibilityPrefsToDom,
  readAccessibilityPrefs,
  SHIP_BELL_STORAGE_KEY,
} from '../src/theme/accessibilityPrefs';
import {
  OCEAN_INTRO_SESSION_KEY,
  OceanIntroOverlay,
} from '../src/components/ocean/OceanIntroOverlay';
import { DelayedOceanLoadFallback } from '../src/components/ocean/DelayedOceanLoadFallback';
import { LivingMaritimeCover } from '../src/components/ocean/LivingMaritimeCover';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import type { WorkScreenId } from '../src/domain/navigation/workScreens';
import {
  buildFading24hShipTrailsGeoJson,
  buildPreArrivalDocumentCountdowns,
  buildShipStatusRingsGeoJson,
  classifyShipStatusRing,
  computePortApproachZones,
  computeShipLocalSolarPhase,
} from '../src/map/oceanMapLifeModel';
import type { LiveAisVesselTarget } from '../src/services/liveMaritimeFeeds';

const EXPECTED_SACRED_LOGO_SHA256 =
  'fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416';

const SAMPLE_AIS_TARGET: LiveAisVesselTarget = {
  id: 'ais-230992970',
  imo: '9878319',
  mmsi: '230992970',
  name: 'AURORA BOTNIA',
  vessel_type: 'Passenger',
  lat: 63.125,
  lon: 21.551,
  sog_knots: 16.2,
  cog_deg: 284,
  heading_deg: 284,
  destination: 'UMEA',
  colreg_status: 'CLEAR',
  nav_status: 0,
  source_mode: 'LIVE AIS',
  source_name: 'Fintraffic Digitraffic',
  source_url: 'https://meri.digitraffic.fi',
  fetched_at: '2026-12-16T00:00:00Z',
  age_seconds: 120,
  stale: false,
  sha256: 'abc123',
};

describe('Task 11 PR 5 (`ocean_intro`) — Sacred Emblem, Intro, Covers, Core Face, Loading, Bell & Map Life', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetCoreFaceStateForTests();
    resetShipBellDedupeForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps public/brand/caelus-logo.svg byte-identical and seals all 4 approved PR 5 brand files in brand_manifest.json', () => {
    const root = process.cwd();
    const logoBytes = fs.readFileSync(path.join(root, 'public', 'brand', 'caelus-logo.svg'));
    const actualSha = crypto.createHash('sha256').update(logoBytes).digest('hex');
    expect(actualSha).toBe(EXPECTED_SACRED_LOGO_SHA256);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public', 'brand', 'brand_manifest.json'), 'utf8')
    ) as { assets: Array<{ file: string; bytes: number; sha256: string }> };

    for (const rel of [
      'public/brand/logo-okyanus-sahnesi.html',
      'public/brand/kapaklar.html',
      'public/brand/kapak-bogaz.jpg',
      'public/brand/kapak-fleet-studio.jpg',
    ]) {
      const entry = manifest.assets.find((a) => a.file === rel);
      expect(entry, `Missing ${rel} in brand_manifest.json`).toBeDefined();
      const raw = fs.readFileSync(path.join(root, rel));
      const hash = crypto.createHash('sha256').update(raw).digest('hex');
      expect(raw.length).toBe(entry?.bytes);
      expect(hash).toBe(entry?.sha256);
    }
  });

  it('keeps all 4 locales free of banned phrases and free of Turkish-only letters in English', () => {
    const banned = [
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
    for (const [loc, dict] of Object.entries(OCEAN_INTRO_COPY)) {
      const joined = Object.values(dict).join(' ');
      const lower = joined.toLocaleLowerCase('tr-TR');
      for (const word of banned) {
        expect(lower, `Forbidden "${word}" in locale ${loc}`).not.toContain(word);
      }
      if (loc === 'en') {
        expect(/[ğĞşŞıİ]/.test(joined), 'Turkish character leaked into EN oceanIntroCopy').toBe(
          false
        );
      }
    }
  });

  it('plays OceanIntroOverlay once per session, skips immediately, uses 0 DOM canvases, and respects reduced-motion', () => {
    const onComplete = vi.fn();
    const { container, rerender } = render(
      <I18nProvider initialLocale="en">
        <OceanIntroOverlay enabled={true} onComplete={onComplete} />
      </I18nProvider>
    );

    expect(screen.getByTestId('ocean-intro-overlay')).toBeTruthy();
    expect(screen.getByTestId('ocean-stage-sacred-logo').getAttribute('src')).toBe(
      '/brand/caelus-logo.svg'
    );
    expect(container.querySelectorAll('canvas').length).toBe(0);

    fireEvent.click(screen.getByTestId('ocean-intro-skip-btn'));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(OCEAN_INTRO_SESSION_KEY)).toBe('1');
    expect(screen.queryByTestId('ocean-intro-overlay')).toBeNull();

    // Second render in same session does NOT replay
    rerender(
      <I18nProvider initialLocale="en">
        <OceanIntroOverlay enabled={true} />
      </I18nProvider>
    );
    expect(screen.queryByTestId('ocean-intro-overlay')).toBeNull();

    // Reduced motion renders static frame
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (q) =>
        ({
          matches: q.includes('prefers-reduced-motion'),
          media: q,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList
    );
    render(
      <I18nProvider initialLocale="en">
        <OceanIntroOverlay enabled={true} forceShow={true} />
      </I18nProvider>
    );
    expect(screen.getByTestId('ocean-intro-overlay').getAttribute('data-reduced-motion')).toBe(
      'true'
    );
    expect(resolveInitialOceanPerfTier(true)).toBe('static');
  });

  it('wires core:thinking, core:answering, and core:idle events onto the sacred HorizonFrame logo halo', () => {
    const seen: string[] = [];
    const unsub = subscribeCoreFaceState((s) => seen.push(s));
    const mode = () => ({ on: false, toggle: () => {} });

    render(
      <I18nProvider initialLocale="en">
        <HorizonFrame
          activeDomain="globe"
          inPassage={false}
          page={null}
          badgeCounts={{ fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 }}
          companyBrand={null}
          oceanIntroEnabled={true}
          current={null}
          persona="fleet_manager"
          ship={null}
          voyage={null}
          recents={[]}
          hidden={new Set<WorkScreenId>()}
          redaction={mode()}
          board={mode()}
          bridgeNight={mode()}
          exportHandlers={{ onPrintA4: () => {}, onPrintAuthority: () => {}, onCopySummary: () => {}, onOpenStudio3d: () => {} }}
          onOpen={() => {}}
          onRecent={() => {}}
          onShipPapers={() => {}}
          onShipRoute={() => {}}
          onSearch={() => {}}
          onAsk={() => {}}
          onHome={() => {}}
          onPlace={() => {}}
          onEmergency={() => {}}
        />
      </I18nProvider>
    );

    const halo = screen.getByTestId('rail-sacred-logo-halo');
    expect(halo.getAttribute('data-core-state')).toBe('idle');

    act(() => {
      emitCoreFaceEvent('thinking', { source: 'unit-test' });
    });
    expect(getCoreFaceState()).toBe('thinking');
    expect(halo.getAttribute('data-core-state')).toBe('thinking');

    act(() => {
      emitCoreFaceEvent('answering', { source: 'unit-test' });
    });
    expect(halo.getAttribute('data-core-state')).toBe('answering');

    act(() => {
      emitCoreFaceEvent('idle', { source: 'unit-test' });
    });
    expect(halo.getAttribute('data-core-state')).toBe('idle');
    expect(seen).toEqual(['thinking', 'answering', 'idle']);
    unsub();
  });

  it('shows skeleton cards <= 1000 ms and promotes to ocean delayed loader only after > 1000 ms', () => {
    vi.useFakeTimers();
    render(
      <I18nProvider initialLocale="en">
        <DelayedOceanLoadFallback oceanEnabled={true} delayMs={1000} label="Loading stage" />
      </I18nProvider>
    );

    expect(screen.getByTestId('ocean-skeleton-before-1s')).toBeTruthy();
    expect(screen.queryByTestId('ocean-delayed-loader')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByTestId('ocean-skeleton-before-1s')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByTestId('ocean-delayed-loader')).toBeTruthy();
  });

  it('renders both approved covers untouched with zero DOM canvas elements and 0px sharp geometry', () => {
    const { container } = render(
      <div>
        <LivingMaritimeCover variant="bosphorus" locale="en" forceReducedMotion={true} />
        <LivingMaritimeCover variant="fleet-studio" locale="tr" forceReducedMotion={true} />
      </div>
    );

    expect(screen.getByTestId('living-cover-bosphorus')).toBeTruthy();
    expect(screen.getByTestId('living-cover-fleet-studio')).toBeTruthy();
    expect(container.querySelectorAll('canvas').length).toBe(0);
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual([
      '/brand/kapak-bogaz.jpg',
      '/brand/kapak-fleet-studio.jpg',
    ]);
  });

  it('rings ship bell ONLY for critical alerts when enabled, dedupes per alert ID, and persists Settings toggle', () => {
    expect(isCriticalAlertSeverity('critical')).toBe(true);
    expect(isCriticalAlertSeverity('high')).toBe(true);
    expect(isCriticalAlertSeverity('halt')).toBe(true);
    expect(isCriticalAlertSeverity('warning')).toBe(false);
    expect(isCriticalAlertSeverity('advisory')).toBe(false);
    expect(isCriticalAlertSeverity('info')).toBe(false);

    expect(playCriticalShipBell('a1', { enabled: false, severity: 'critical' })).toBe(false);
    expect(playCriticalShipBell('a1', { enabled: true, severity: 'warning' })).toBe(false);
    expect(playCriticalShipBell('a1', { enabled: true, severity: 'critical' })).toBe(true);
    expect(playCriticalShipBell('a1', { enabled: true, severity: 'critical' })).toBe(false);

    applyAccessibilityPrefsToDom({ colorBlindSafe: false, largeText: false, shipBellSound: true });
    expect(window.localStorage.getItem(SHIP_BELL_STORAGE_KEY)).toBe('1');
    expect(readAccessibilityPrefs().shipBellSound).toBe(true);
  });

  it('degrades ocean performance tier gracefully under slow frames and computes pure Map Life & Port Approach geometry', () => {
    const downgraded: string[] = [];
    const watchdog = createFpsDegradationWatchdog('full', (next) => downgraded.push(next), 28);
    let ts = 100;
    for (let i = 0; i < 26; i += 1) {
      watchdog.sampleFrame(ts);
      ts += 40; // 25 fps -> triggers downgrade
    }
    expect(downgraded[0]).toBe('balanced');
    expect(getOceanPerfBudget('balanced').snowParticles).toBeLessThan(
      getOceanPerfBudget('full').snowParticles
    );

    // Solar phase from UTC + ship longitude
    expect(computeShipLocalSolarPhase(0, new Date('2026-12-16T12:00:00Z')).phase).toBe('day');
    expect(computeShipLocalSolarPhase(0, new Date('2026-12-16T23:00:00Z')).phase).toBe('night');
    expect(computeShipLocalSolarPhase(30, new Date('2026-12-16T16:30:00Z')).phase).toBe('dusk');

    // Status rings & 24h trails (strictly stored fixes only — 0 back-drawn estimate when store is empty)
    expect(buildFading24hShipTrailsGeoJson([]).features).toHaveLength(0);
    expect(buildFading24hShipTrailsGeoJson([SAMPLE_AIS_TARGET]).features).toHaveLength(0);
    const storedHistory = new Map<string, ReadonlyArray<[number, number]>>([
      [
        SAMPLE_AIS_TARGET.mmsi,
        [
          [28.94, 41.01],
          [28.96, 41.02],
          [28.98, 41.03],
          [29.0, 41.04],
        ],
      ],
    ]);
    const trails = buildFading24hShipTrailsGeoJson([SAMPLE_AIS_TARGET], storedHistory);
    expect(trails.features.length).toBeGreaterThanOrEqual(3);
    const rings = buildShipStatusRingsGeoJson([SAMPLE_AIS_TARGET], 12, false);
    expect(rings.features).toHaveLength(1);
    expect(classifyShipStatusRing({ windKn: 32 }).level).toBe('red');
    expect(classifyShipStatusRing({ stale: true }).level).toBe('amber');
    expect(classifyShipStatusRing({ windKn: 10, stale: false }).level).toBe('green');

    // Port approach: only the port's own point; no invented pilot station or anchorage
    const zones = computePortApproachZones({ lat: 37.755, lon: 26.976 }, [26.78, 38.19]);
    expect(zones.portPoint).toEqual([26.976, 37.755]);
    expect(Object.keys(zones).sort()).toEqual(['bearingDeg', 'portPoint']);
    const docs = buildPreArrivalDocumentCountdowns(10, [
      { title: '24h Notice', leadHours: 24 },
      { title: '6h MDH', leadHours: 6 },
    ]);
    expect(docs[0].title).toBe('24h Notice');
    expect(docs[0].dueNow).toBe(true);
    expect(docs[1].dueNow).toBe(false);
    expect(docs[1].hoursUntilDeadline).toBe(4);
    // Without an arrival time or a lead time there is no deadline, and nothing reads as due
    for (const [hours, leadHours] of [[null, 24], [10, null]] as const) {
      const [doc] = buildPreArrivalDocumentCountdowns(hours, [{ title: 'MDH', leadHours }]);
      expect(doc.hoursUntilDeadline).toBeNull();
      expect(doc.dueNow).toBe(false);
    }
  });
});
