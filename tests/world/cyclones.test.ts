import { describe, expect, it } from 'vitest';
import { parseCyclones } from '../../src/world/data/cyclones';
import { stormFeatures } from '../../src/world/layers/cyclones';

const storm = {
  eventId: 1,
  name: 'A',
  isCurrent: true,
  alertLevel: 'Red',
  maxWindKmh: null,
  position: [130, 15],
  geometry: { track: [[129, 14], [130, 15]], cone: [[[130, 15], [131, 16], [132, 15], [130, 15]]], windBuffers: [] },
};
const reply = (cyclones: unknown[]) => ({ status: 'ok', stale: false, observed_utc: '2026-12-22T00:00:00Z', data: { cyclones } });

describe('cyclones', () => {
  it('is unknown, not calm, when no pack was read', () => {
    for (const body of [null, { ok: false, error: 'FEATURE_OFF' }, { status: 'bilinmiyor', data: null }]) expect(parseCyclones(body)).toEqual({ status: 'unknown' });
    expect(parseCyclones(reply([]))).toMatchObject({ status: 'ok', storms: [] });
  });

  it('keeps only current storms', () => {
    const parsed = parseCyclones(reply([storm, { ...storm, eventId: 2, isCurrent: false }]));
    expect(parsed.status === 'ok' && parsed.storms.map((s) => s.eventId)).toEqual([1]);
  });

  it('draws the eye, the track and the cone that the source gave', () => {
    const features = stormFeatures([storm as never]).features;
    expect(features.map((f) => f.geometry.type)).toEqual(['Point', 'LineString', 'LineString']);
    expect(stormFeatures([{ ...storm, position: null, geometry: null } as never]).features).toEqual([]);
  });
});
