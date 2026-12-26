/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { assessLiveTraffic, TRAFFIC_MAX_AGE_MS } from '../src/map/ColregsCpaLayer';
import { shipsAtAnchor } from '../src/map/AnchorageHeatLayer';
import { computeSynchronizedConvoyFormation } from '../src/map/ConvoyTacticalLayer';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  TacticalPhysicsOverlaysDrawer,
} from '../src/components/TacticalPhysicsOverlaysDrawer';
import type { MapReadings } from '../src/map/MaritimeMapScene';
import type { VerifiedImoVessel } from '../src/data/imoVesselsRegistry';
import type { LiveAisVesselTarget } from '../src/services/liveMaritimeFeeds';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { setActiveLocale } from '../src/i18n/activeLocale';

const NOW = Date.parse('2026-12-26T01:00:00Z');

function ais(over: Partial<LiveAisVesselTarget> & { mmsi: string }): LiveAisVesselTarget {
  return {
    id: over.mmsi,
    imo: '',
    name: `MMSI ${over.mmsi}`,
    vessel_type: 'CARGO',
    lat: 39,
    lon: 25,
    sog_knots: 12,
    sog_known: true,
    cog_deg: 90,
    heading_deg: 90,
    heading_source: 'true_heading',
    destination: '',
    colreg_status: '',
    nav_status: 0,
    source_mode: 'LIVE AIS',
    source_name: 'test',
    source_url: 'https://example.invalid/',
    fetched_at: new Date(NOW).toISOString(),
    reported_at_utc: new Date(NOW).toISOString(),
    freshness: 'live',
    stale: false,
    estimated: false,
    sha256: '',
    ...over,
  };
}

const ship = {
  imo: '9074729',
  mmsi: '',
  name: 'TEST SHIP',
  loaMeters: 180,
  beamMeters: 28,
  draftMeters: 9,
  serviceSpeedKnots: 15,
  fuelBurnKgPerHourAtService: 0,
} as unknown as VerifiedImoVessel;

const own = ais({ mmsi: '271000001', imo: '9074729' });
// 3 NM ahead on a reciprocal course.
const headOn = ais({ mmsi: '271000002', name: 'HEAD ON', lon: 25 + 3 / (60 * Math.cos((39 * Math.PI) / 180)), cog_deg: 270, heading_deg: 270 });

describe('close passes come from live AIS reports only', () => {
  it('works nothing out without a chosen ship or without its own fresh position', () => {
    expect(assessLiveTraffic(null, [own, headOn], NOW)).toEqual({ status: 'no_vessel' });
    expect(assessLiveTraffic(ship, [headOn], NOW)).toEqual({ status: 'own_position_unknown', liveShipCount: 1 });
    expect(assessLiveTraffic(ship, [], NOW)).toEqual({ status: 'own_position_unknown', liveShipCount: 0 });
    const old = { ...own, reported_at_utc: new Date(NOW - TRAFFIC_MAX_AGE_MS - 1000).toISOString() };
    expect(assessLiveTraffic(ship, [old, headOn], NOW).status).toBe('own_position_unknown');
  });

  it('measures the ships that are really there, and only those', () => {
    const watch = assessLiveTraffic(ship, [own, headOn], NOW);
    if (watch.status !== 'assessed') throw new Error(watch.status);
    expect(watch.assessments.map((a) => a.target.mmsi)).toEqual(['271000002']);
    expect(watch.assessments[0].situation).toBe('head_on');
    expect(watch.assessments[0].riskLevel).toBe('critical');
    expect(watch.assessments[0].target.loaMeters).toBeNull();
    const alone = assessLiveTraffic(ship, [own], NOW);
    expect(alone.status === 'assessed' && alone.assessments).toEqual([]);
  });

  it('leaves out ships without a known speed or course, old reports, estimates and far ships', () => {
    const left = [
      { ...headOn, sog_known: false },
      { ...headOn, heading_source: 'unknown' as const, cog_deg: 0, heading_deg: 0 },
      { ...headOn, cog_deg: 0, heading_deg: 270 },
      { ...headOn, estimated: true },
      { ...headOn, reported_at_utc: new Date(NOW - TRAFFIC_MAX_AGE_MS - 1000).toISOString() },
      { ...headOn, lat: 41 },
    ];
    for (const v of left) {
      const watch = assessLiveTraffic(ship, [own, v], NOW);
      expect(watch.status === 'assessed' && watch.assessments).toEqual([]);
    }
  });

  it('carries reports of different ages to the same moment', () => {
    const minutesAgo = { ...headOn, reported_at_utc: new Date(NOW - 5 * 60_000).toISOString() };
    const watch = assessLiveTraffic(ship, [own, minutesAgo], NOW);
    if (watch.status !== 'assessed') throw new Error(watch.status);
    // 5 minutes at 12 kn is 1 NM closer than the reported 3 NM.
    expect(watch.assessments[0].rangeNm).toBeCloseTo(2, 1);
  });

  it('lists only ships that report themselves at anchor', () => {
    expect(shipsAtAnchor([own, ais({ mmsi: '1', nav_status: 1 }), ais({ mmsi: '2', nav_status: 1, stale: true })]).map((s) => s.mmsi)).toEqual(['1']);
  });
});

describe('the layers drawer says unknown instead of a figure', () => {
  const route = computeMaritimeSeaRoute(getPortByUnlocode('GRPIR')!, getPortByUnlocode('TRIST')!);
  const text = (vessel: VerifiedImoVessel | null, readings: MapReadings | null, wind: number | null) => {
    setActiveLocale('en');
    render(
      React.createElement(TacticalPhysicsOverlaysDrawer, {
        route,
        vessel,
        voyageProgress: 0.22,
        windSpeedKnots: wind,
        windDirectionDeg: wind === null ? null : 0,
        readings,
        flags: DEFAULT_WAVE2_MAP_LAYERS,
        onToggleFlag: () => {},
      })
    );
    return screen.getByTestId('tactical-physics-drawer').textContent ?? '';
  };
  afterEach(() => {
    cleanup();
    setActiveLocale('tr');
  });

  it('shows no close pass, fuel, clearance or turning figure when no ship is chosen', () => {
    const shown = text(null, null, null);
    expect(shown).toContain('No ship is chosen');
    expect(shown).not.toMatch(/kg|live AIS|clearance \d|diameter \d|AEGEAN CARRIER|MARMARA TANKER|GLOBAL EXPRESS/);
  });

  it('needs a measured wave: wind alone gives no speed loss', () => {
    expect(text(ship, null, 18)).toContain('No wind or wave reading');
  });

  it('gives an estimate from measured wind and waves, and no fuel figure without a fuel rate', () => {
    const readings: MapReadings = {
      traffic: assessLiveTraffic(ship, [own, headOn], NOW),
      shipsAtAnchor: 2,
      windSpeedKnots: 18,
      windFromDeg: 0,
      waveHeightMeters: 1.4,
      waveFromDeg: 10,
    };
    const shown = text(ship, readings, null);
    expect(shown).toContain('Estimated with 1.4 m waves');
    expect(shown).toContain('Extra fuel unknown');
    expect(shown).toContain('closest HEAD ON');
    expect(shown).toContain('2 ships in view');
  });

  it('names no real ship number for the empty places of a formation plan', () => {
    const plan = computeSynchronizedConvoyFormation({ route, voyageProgress: 0.4, leadVessel: null });
    expect(plan.members.map((m) => m.imo)).toEqual(['', '', '', '']);
    expect(plan.members.every((m) => m.loaMeters === null)).toBe(true);
  });
});
