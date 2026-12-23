import { describe, expect, it } from 'vitest';
import { photoModelOf } from '../../src/naval/realShip/ownModel';
import { isMeasurable, rankPhotos, type PhotoReading } from '../../src/naval/realShip/photoChoice';
import { yawOf } from '../../src/naval/realShip/ownModelLayer';
import { aisTypeText, shipLook } from '../../src/naval/realShip/shipLook';

function glb(extras: unknown): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, extras }));
  const out = new Uint8Array(20 + json.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  return out;
}

describe('how a ship may be drawn', () => {
  const known = { headingDeg: 10, lengthM: 334, beamM: 42 };

  it('never draws a shape when the size or the heading is unknown', () => {
    expect(shipLook(known, true)).toBe('model');
    expect(shipLook(known, false)).toBe('outline');
    for (const gap of [{ headingDeg: null }, { lengthM: null }, { beamM: null }]) {
      for (const own of [true, false]) expect(shipLook({ ...known, ...gap }, own)).toBe('mark');
    }
  });

  it('names a type only when the AIS code states one', () => {
    // 71–74 are cargo with dangerous goods classes, not container ships.
    expect(aisTypeText(71)?.en).toBe('Cargo');
    expect(aisTypeText(52)?.en).toBe('Tug');
    for (const code of [null, 0, 90, 99]) expect(aisTypeText(code)).toBeNull();
  });
});

describe('the ship’s own model', () => {
  const imo = '9299783';

  it('accepts only a model built from a photo of this very ship', () => {
    const depth = { engine: 'caelus-depth-twin-v1', imo, photoCredit: 'photo: A, CC0' };
    expect(photoModelOf(glb({ caelus: depth }), imo)?.credit).toBe('photo: A, CC0');
    expect(photoModelOf(glb({ caelus: { ...depth, imo: '9074729' } }), imo)).toBeNull();
    expect(photoModelOf(glb({ caelus: { ...depth, engine: 'caelus-digital-twin-v1' } }), imo)).toBeNull();
    expect(photoModelOf(glb({}), imo)).toBeNull();
    expect(photoModelOf(new Uint8Array(8), imo)).toBeNull();
  });

  it('turns the bow, which is +X, to the heading', () => {
    // Rotating +X by yaw about +Y gives (cos, 0, −sin); north is −Z and east +X.
    const bow = (h: number) => [Math.cos(yawOf(h)), Math.sin(yawOf(h))].map((v) => Math.round(v));
    expect(bow(0)).toEqual([0, 1]);
    expect(bow(90)).toEqual([1, 0]);
    expect(bow(180)).toEqual([0, -1]);
  });
});

describe('which photo may become a model', () => {
  // Readings taken from real open-licence photos of ships in the live feed.
  const read = (yawDeg: number, span: number, slenderness: number): PhotoReading => ({ yawDeg, span, slenderness, outlineLost: false });
  const sideOn = read(0, 0.96, 4.33);

  it('refuses a ship seen from ahead, far away, or lost in its surroundings', () => {
    expect(isMeasurable(sideOn)).toBe(true);
    expect(isMeasurable(read(72, 0.21, 1))).toBe(false);
    expect(isMeasurable(read(56, 0.5, 1.87))).toBe(false);
    // A ferry terminal taken for a ship.
    expect(isMeasurable(read(0, 0.86, 10.07))).toBe(false);
    expect(isMeasurable({ ...sideOn, outlineLost: true })).toBe(false);
  });

  it('puts the photo that shows the ship largest first and drops the rest', () => {
    const ranked = rankPhotos([
      { photo: 'ahead', reading: read(72, 0.9, 1) },
      { photo: 'small', reading: read(0, 0.55, 5.75) },
      { photo: 'unread', reading: null },
      { photo: 'large', reading: sideOn },
    ]);
    expect(ranked).toEqual(['large', 'small']);
  });
});
