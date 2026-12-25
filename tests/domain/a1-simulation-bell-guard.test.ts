import { beforeEach, describe, expect, it } from 'vitest';
import {
  playCriticalShipBell,
  resetShipBellDedupeForTests,
  shouldSoundShipBellForWatchlist,
} from '../../src/domain/oceanIntro/shipBellAudio';
import { resolveRouteWeatherReading } from '../../src/world/route/routeWeather';
import { scanProactiveWatchlistAlerts } from '../../src/automation/WatchlistAlertEngine';

describe('Paket M (A1) — Simulation & Shock Scenario Ship-Bell Guard', () => {
  beforeEach(() => {
    resetShipBellDedupeForTests();
  });

  it('suppresses the critical ship bell for all shock scenarios, synthetic drills, guided demos, and assumed weather', () => {
    for (const scenario of ['meltem_surge', 'bunker_spike', 'border_queue', 'crisis_drill']) {
      expect(
        shouldSoundShipBellForWatchlist({
          enabled: true,
          severity: 'critical',
          shockScenario: scenario,
          isSimulated: false,
          weatherOrigin: 'live',
          guidedDemoActive: false,
          alertKind: 'storm_squall',
        })
      ).toBe(false);
    }

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'critical',
        shockScenario: 'nominal',
        isSimulated: true,
        weatherOrigin: 'live',
        alertKind: 'storm_squall',
      })
    ).toBe(false);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'critical',
        shockScenario: 'none',
        isSimulated: false,
        weatherOrigin: 'live',
        guidedDemoActive: true,
        alertKind: 'storm_squall',
      })
    ).toBe(false);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'critical',
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: 'assumed',
        alertKind: 'storm_squall',
      })
    ).toBe(false);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'critical',
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: 'unknown',
        alertKind: 'storm_squall',
      })
    ).toBe(false);
  });

  it('allows the ship bell for genuine live critical alerts when no simulation is active and still respects toggle/severity', () => {
    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'critical',
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: 'live',
        guidedDemoActive: false,
        alertKind: 'storm_squall',
      })
    ).toBe(true);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'high',
        shockScenario: 'none',
        isSimulated: false,
        weatherOrigin: 'unknown',
        guidedDemoActive: false,
        alertKind: 'sanctions_change',
      })
    ).toBe(true);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: false,
        severity: 'critical',
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: 'live',
        alertKind: 'storm_squall',
      })
    ).toBe(false);

    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: 'warning',
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: 'live',
        alertKind: 'storm_squall',
      })
    ).toBe(false);
  });

  it('refuses simulated calls in playCriticalShipBell without poisoning the alert dedupe cache for later live alerts', () => {
    expect(
      playCriticalShipBell('w2-storm-TRCES-GRJKH', {
        enabled: true,
        severity: 'critical',
        isSimulated: true,
      })
    ).toBe(false);

    // A genuine live alert with the same ID must still ring once
    expect(
      playCriticalShipBell('w2-storm-TRCES-GRJKH', {
        enabled: true,
        severity: 'critical',
        isSimulated: false,
      })
    ).toBe(true);

    // Subsequent duplicate of the same live alert stays deduped
    expect(
      playCriticalShipBell('w2-storm-TRCES-GRJKH', {
        enabled: true,
        severity: 'critical',
        isSimulated: false,
      })
    ).toBe(false);
  });

  it('end-to-end weather -> watchlist -> bell guard: silences meltem_surge and windOverrideKnots while ringing on real live storms', () => {
    // 1. Simulated meltem_surge shock scenario produces assumed weather + critical storm alert -> bell MUST stay silent
    const meltemWeather = resolveRouteWeatherReading({
      live: { windKn: 9, windFromDeg: 180, waveM: 0.4, source: 'Open-Meteo Marine' },
      windOverrideKnots: null,
      shockScenario: 'meltem_surge',
      locale: 'en',
    });
    expect(meltemWeather.kind).toBe('assumed');
    const meltemAlerts = scanProactiveWatchlistAlerts({
      activeCorridorCode: 'TRCES-GRJKH',
      windSpeedKnots: meltemWeather.windSpeedKnots ?? undefined,
      waveHeightMeters: meltemWeather.watchlistWaveMeters ?? undefined,
    });
    const meltemCritical = meltemAlerts.find((a) => a.severity === 'critical');
    expect(meltemCritical).toBeDefined();
    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: meltemCritical!.severity,
        shockScenario: 'meltem_surge',
        isSimulated: true,
        weatherOrigin: meltemWeather.kind,
        alertKind: meltemCritical!.kind,
      })
    ).toBe(false);

    // 2. Manual user wind override under nominal scenario -> assumed weather -> bell MUST stay silent
    const overrideWeather = resolveRouteWeatherReading({
      live: { windKn: 8, windFromDeg: 140, waveM: 0.5, source: 'Open-Meteo Marine' },
      windOverrideKnots: 35,
      shockScenario: 'nominal',
      locale: 'en',
    });
    expect(overrideWeather.kind).toBe('assumed');
    const overrideAlerts = scanProactiveWatchlistAlerts({
      activeCorridorCode: 'TRCES-GRJKH',
      windSpeedKnots: overrideWeather.windSpeedKnots ?? undefined,
      waveHeightMeters: 2.4,
    });
    const overrideCritical = overrideAlerts.find((a) => a.severity === 'critical');
    expect(overrideCritical).toBeDefined();
    expect(
      shouldSoundShipBellForWatchlist({
        enabled: true,
        severity: overrideCritical!.severity,
        shockScenario: 'nominal',
        isSimulated: false,
        weatherOrigin: overrideWeather.kind,
        alertKind: overrideCritical!.kind,
      })
    ).toBe(false);

    // 3. Genuine live gale with no simulation active -> weather.kind === 'live' -> bell MUST sound
    const liveStormWeather = resolveRouteWeatherReading({
      live: { windKn: 32, windFromDeg: 35, waveM: 3.1, source: 'Open-Meteo Marine' },
      windOverrideKnots: null,
      shockScenario: 'nominal',
      locale: 'en',
    });
    expect(liveStormWeather.kind).toBe('live');
    const liveAlerts = scanProactiveWatchlistAlerts({
      activeCorridorCode: 'TRCES-GRJKH',
      windSpeedKnots: liveStormWeather.windSpeedKnots ?? undefined,
      waveHeightMeters: liveStormWeather.watchlistWaveMeters ?? undefined,
    });
    const liveCritical = liveAlerts.find((a) => a.severity === 'critical');
    expect(liveCritical).toBeDefined();
    const shouldRing = shouldSoundShipBellForWatchlist({
      enabled: true,
      severity: liveCritical!.severity,
      shockScenario: 'nominal',
      isSimulated: false,
      weatherOrigin: liveStormWeather.kind,
      alertKind: liveCritical!.kind,
    });
    expect(shouldRing).toBe(true);
    expect(
      playCriticalShipBell(liveCritical!.id, {
        enabled: true,
        severity: liveCritical!.severity,
        isSimulated: false,
      })
    ).toBe(true);
  });
});
