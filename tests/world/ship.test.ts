import { describe, expect, it } from 'vitest';
import { parseStageShips } from '../../src/world/data/ships';
import { hullZoom } from '../../src/world/layers/hull';

const reply = (extra: object) => ({ ok: true, fetched_at: '2026-12-22T10:00:00Z', vessels: [{ mmsi: '271000001', lat: 40, lon: 29, ...extra }] });
const first = (extra: object) => {
  const out = parseStageShips(reply(extra));
  if (out.status !== 'ok') throw new Error('unparsed');
  return out.ships[0]!;
};

describe('the ship stop', () => {
  it('does not take a filler destination or a short IMO as data', () => {
    for (const destination of ['SEABORNE TRANSIT', 'AEGEAN / MARMARA', '']) expect(first({ destination }).destination).toBeNull();
    expect(first({ destination: 'PIRAEUS', imo: '9074729' })).toMatchObject({ destination: 'PIRAEUS', imo: '9074729', draughtM: null });
    // A placeholder typed aboard fails the check digit.
    for (const imo of ['', '1111111']) expect(first({ imo }).imo).toBeNull();
  });

  it('comes closer to a short ship than to a long one', () => {
    expect(hullZoom({ lat: 40, lengthM: 60 }, 900)).toBeGreaterThan(hullZoom({ lat: 40, lengthM: 400 }, 900));
    expect(hullZoom({ lat: 40, lengthM: 3 }, 900)).toBe(18.5);
  });
});
