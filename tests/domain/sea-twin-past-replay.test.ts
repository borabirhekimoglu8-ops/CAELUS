import { describe, expect, it } from 'vitest';
import type { AisHistoryCoverageReply, AisReplayShip } from '../../src/contracts/aisHistory';
import {
  computePastSliderBounds,
  MAX_PAST_HOURS,
  normalizeMapBbox,
  replayShipsToGeoJson,
  snapTimeSliderValue,
} from '../../src/domain/seaTwin/pastReplay';

describe('Prompt 26.3 (23.2): Sea Twin past replay slider bounds & helpers', () => {
  const NOW = Date.parse('2026-12-21T18:00:00.000Z');

  it('locks left slider bound at 0 when no AIS history exists yet', () => {
    const empty: AisHistoryCoverageReply = { sources: [] };
    const bounds = computePastSliderBounds(empty, [1, 6], NOW);
    expect(bounds.hasHistory).toBe(false);
    expect(bounds.recordedDays).toBe(0);
    expect(bounds.firstDay).toBeNull();
    expect(bounds.minOffsetHours).toBe(0);
    expect(bounds.maxOffsetHours).toBe(6);
  });

  it('bounds left end of slider to the first recorded day rather than fixed -7 days when coverage < 7 days', () => {
    // 1 day of recording (started today 2026-12-21; now is 18:00 UTC -> -18 h, NOT -168 h)
    const day1: AisHistoryCoverageReply = {
      sources: [{ source: 'openwaters', firstDay: '2026-12-21', days: 1, points: 420, ships: 80 }],
    };
    const b1 = computePastSliderBounds(day1, [1], NOW);
    expect(b1.hasHistory).toBe(true);
    expect(b1.firstDay).toBe('2026-12-21');
    expect(b1.recordedDays).toBe(1);
    expect(b1.displayedWindowDays).toBe(1);
    expect(b1.minOffsetHours).toBe(-18);
    expect(b1.minOffsetHours).toBeGreaterThan(-MAX_PAST_HOURS);

    // 3 days across multiple sources: earliest firstDay wins (2026-12-19 00:00Z -> 66 h before 2026-12-21 18:00Z)
    const day3: AisHistoryCoverageReply = {
      sources: [
        { source: 'digitraffic', firstDay: '2026-12-20', days: 2, points: 300, ships: 50 },
        { source: 'openwaters', firstDay: '2026-12-19', days: 3, points: 900, ships: 140 },
      ],
    };
    const b3 = computePastSliderBounds(day3, [1, 6, 24], NOW);
    expect(b3.firstDay).toBe('2026-12-19');
    expect(b3.recordedDays).toBe(3);
    expect(b3.minOffsetHours).toBe(-66);
    expect(b3.maxOffsetHours).toBe(24);
  });

  it('caps left slider bound at -7 days (-168 h) once 7+ days of history exist', () => {
    const full: AisHistoryCoverageReply = {
      sources: [{ source: 'openwaters', firstDay: '2026-12-10', days: 10, points: 50000, ships: 1200 }],
    };
    const bounds = computePastSliderBounds(full, [1, 6, 24, 48], NOW);
    expect(bounds.minOffsetHours).toBe(-168);
    expect(bounds.displayedWindowDays).toBe(7);
    expect(bounds.maxOffsetHours).toBe(48);
  });

  it('snaps positive slider moves strictly to measured future horizons and clamps negative moves to recorded range', () => {
    const coverage: AisHistoryCoverageReply = {
      sources: [{ source: 'openwaters', firstDay: '2026-12-21', days: 1, points: 100, ships: 20 }],
    };
    const bounds = computePastSliderBounds(coverage, [1, 24], NOW);
    expect(snapTimeSliderValue(-50, bounds, [1, 24])).toBe(-18);
    expect(snapTimeSliderValue(-5.4, bounds, [1, 24])).toBe(-5);
    expect(snapTimeSliderValue(0, bounds, [1, 24])).toBe(0);
    // Unmeasured +6 h snaps to nearest measured horizon (+1 h)
    expect(snapTimeSliderValue(6, bounds, [1, 24])).toBe(1);
    expect(snapTimeSliderValue(18, bounds, [1, 24])).toBe(24);
    expect(snapTimeSliderValue(4, bounds, [])).toBe(0);
  });

  it('normalizes zoomed-out map bboxes and converts replay ships to GeoJSON points', () => {
    expect(normalizeMapBbox(-210, -95, 200, 95)).toEqual([-180, -90, 180, 90]);
    expect(normalizeMapBbox(179, 5, 181, 15)).toEqual([179, 5, -179, 15]);

    const ships: AisReplayShip[] = [
      {
        mmsi: '271000001',
        lat: 38.25,
        lon: 26.65,
        sogKn: 11.2,
        cogDeg: 182,
        navStatus: 0,
        source: 'openwaters',
        bucketUtc: '2026-12-21T12:00:00.000Z',
        observedUtc: '2026-12-21T12:02:00.000Z',
      },
    ];
    const fc = replayShipsToGeoJson(ships);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].geometry).toEqual({ type: 'Point', coordinates: [26.65, 38.25] });
    expect(fc.features[0].properties?.mmsi).toBe('271000001');
  });
});
