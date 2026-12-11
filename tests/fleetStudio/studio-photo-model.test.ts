import { describe, expect, it } from 'vitest';
import { computeStudioCameraPresetPosition } from '../../src/views/FleetStudio/FleetStudio3DRoom';
import { shouldBecomeMainPhoto } from '../../src/views/FleetStudio/FleetRegistry';
import type { ApiShipPhoto } from '../../src/data/companyApi';

const photo = (id: string, view: ApiShipPhoto['view'], primary = false): ApiShipPhoto => ({
  id,
  view,
  caption: null,
  content_type: 'image/jpeg',
  bytes: 1,
  sha256: id,
  is_primary: primary ? 1 : 0,
  created_at: '2026-12-11T00:00:00Z',
});

describe('the uploaded photo is the one the ship is modelled from', () => {
  it('opens the studio on the side the photo was taken from', () => {
    const star = computeStudioCameraPresetPosition('iso', 86.6, 3.6);
    const port = computeStudioCameraPresetPosition('iso', 86.6, 3.6, -1);
    expect(star.pos[2]).toBeGreaterThan(0);
    expect(port.pos[2]).toBeCloseTo(-star.pos[2], 6);
    expect(port.pos[0]).toBe(star.pos[0]);
    expect(port.target).toEqual(star.target);
    // the explicit side buttons do not move with the photo
    expect(computeStudioCameraPresetPosition('port', 86.6, 3.6, 1).pos[2]).toBeLessThan(0);
  });

  it('makes a new side photo the main photo unless it shows the other side', () => {
    // first photo of a ship, or a newer photo of the same side: it becomes the main photo
    expect(shouldBecomeMainPhoto([photo('a', 'starboard')], 'a')).toBe(true);
    expect(shouldBecomeMainPhoto([photo('a', 'starboard', true), photo('b', 'starboard')], 'b')).toBe(true);
    // the main photo is a bow or aerial shot: a side photo models the ship better
    expect(shouldBecomeMainPhoto([photo('a', 'aerial', true), photo('b', 'port')], 'b')).toBe(true);
    // the other side stays the model's other side; bow and bridge shots never become main
    expect(shouldBecomeMainPhoto([photo('a', 'starboard', true), photo('b', 'port')], 'b')).toBe(false);
    expect(shouldBecomeMainPhoto([photo('a', 'starboard', true), photo('b', 'bow')], 'b')).toBe(false);
    expect(shouldBecomeMainPhoto([photo('a', 'starboard', true)], 'a')).toBe(false);
    expect(shouldBecomeMainPhoto([photo('a', 'starboard', true)], 'missing')).toBe(false);
  });
});
