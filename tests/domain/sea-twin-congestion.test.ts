import { describe, expect, it } from 'vitest';
import {
  CONGESTION_MIN_SAMPLES_TO_SHOW,
  buildCongestionSummary,
  congestionPorts,
  emptyCongestionState,
  etaHours,
  runCongestion,
  type CongestionPort,
} from '../../src/domain/seaTwin/congestion';
import type { TwinOrigin } from '../../src/domain/seaTwin/project';

const H = 3_600_000;
const T0 = Date.parse('2026-12-21T00:41:00Z');

// A seaport inside the Gibraltar predict box [35.6, -6.2, 36.4, -4.9].
const PORTS: CongestionPort[] = congestionPorts([
  { unlocode: 'GIGIB', name: 'Gibraltar', lat: 36.13, lon: -5.35, functionCode: '1-3-----' },
  { unlocode: 'ESXXX', name: 'Inland', lat: 36.1, lon: -5.4, functionCode: '--3-----' },
  { unlocode: 'NLRTM', name: 'Rotterdam', lat: 51.92, lon: 4.1, functionCode: '12345---' },
  { unlocode: 'FRPAR', name: 'Paris', lat: 48.85, lon: 2.35, functionCode: '1-------' },
]);

const ship = (mmsi: string, tMs: number, over: Partial<TwinOrigin> = {}): TwinOrigin => ({
  mmsi,
  lat: 36.0,
  lon: -6.5,
  sogKn: 12,
  cogDeg: 90,
  navStatus: 0,
  destination: 'GIGIB',
  tMs,
  ...over,
});

describe('Sea twin port congestion (Task 13, Track A3)', () => {
  it('keeps only seaports inside a predict box or just outside it', () => {
    expect(PORTS.map((p) => p.unlocode).sort()).toEqual(['GIGIB', 'NLRTM']);
    // Rotterdam's UN/LOCODE point (4.50° E) lies 0.1° east of the box edge.
    expect(congestionPorts([{ unlocode: 'NLRTM', lat: 51.9167, lon: 4.5, functionCode: '12345---' }])).toHaveLength(1);
    expect(congestionPorts([{ unlocode: 'XXFAR', lat: 51.9167, lon: 5.0, functionCode: '1-------' }])).toHaveLength(0);
    expect(PORTS.find((p) => p.unlocode === 'GIGIB')?.area).toBe('gibraltar');
  });

  it('forecasts a ship under way that names the port and is due within 24 h', () => {
    const p = PORTS.find((x) => x.unlocode === 'GIGIB')!;
    expect(etaHours(ship('1', T0), p, {})).toBeGreaterThan(0.5);
    expect(etaHours(ship('1', T0, { sogKn: 0.1 }), p, {})).toBeNull();
    const state = emptyCongestionState();
    const res = runCongestion(
      state,
      [ship('1', T0), ship('2', T0, { destination: 'NL RTM' }), ship('3', T0, { destination: 'SOMEWHERE' }), ship('4', T0, { lat: 20, lon: -30 })],
      T0,
      PORTS,
      {}
    );
    expect(res.forecasts).toBe(1);
    const s = buildCongestionSummary(state, T0, PORTS);
    expect(s.ports.find((x) => x.unlocode === 'GIGIB')?.forecastNext24h).toBe(1);
    // Ship 2 names Rotterdam but is outside the Rotterdam observe box: not forecast there.
    expect(s.ports.find((x) => x.unlocode === 'NLRTM')).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain('"1"');
  });

  it('counts an arrival when a ship seen under way stops in the area, once', () => {
    const state = emptyCongestionState();
    runCongestion(state, [ship('A', T0)], T0, PORTS, {});
    let r = runCongestion(state, [ship('A', T0 + H, { lat: 36.1, lon: -5.4, sogKn: 0, navStatus: 1 })], T0 + H, PORTS, {});
    expect(r.arrivals).toBe(1);
    r = runCongestion(state, [ship('A', T0 + 2 * H, { lat: 36.1, lon: -5.4, sogKn: 0, navStatus: 1 })], T0 + 2 * H, PORTS, {});
    expect(r.arrivals).toBe(0);
    // A ship first seen already stopped has no known arrival.
    r = runCongestion(state, [ship('B', T0 + 2 * H, { lat: 36.1, lon: -5.4, sogKn: 0, navStatus: 1 })], T0 + 2 * H, PORTS, {});
    expect(r.arrivals).toBe(0);
    expect(buildCongestionSummary(state, T0 + 2 * H, PORTS).ports[0].arrivalsLast24h).toBe(1);
  });

  it('scores each forecast 24 h later against the arrivals in its window, next to the baseline', () => {
    const state = emptyCongestionState();
    // Hour 0: one ship due. Hour 1: it arrives. Then quiet until hour 24.
    runCongestion(state, [ship('A', T0)], T0, PORTS, {});
    runCongestion(state, [ship('A', T0 + H, { lat: 36.1, lon: -5.4, sogKn: 0, navStatus: 1 })], T0 + H, PORTS, {});
    for (let i = 2; i <= 24; i++) runCongestion(state, [], T0 + i * H, PORTS, {});
    const g = buildCongestionSummary(state, T0 + 24 * H, PORTS).ports.find((x) => x.unlocode === 'GIGIB')!;
    // The hour-0 forecast (1) met one arrival: error 0; its baseline (0 arrivals before) missed by 1.
    expect(g.n).toBe(1);
    expect(g.p50Ships).toBe(0);
    expect(g.baselineP50Ships).toBe(1);
    expect(g.measured).toBe(CONGESTION_MIN_SAMPLES_TO_SHOW <= 1);
    expect(state.daily['GIGIB|24|model']).toBeDefined();
  });
});
