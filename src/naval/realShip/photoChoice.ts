/**
 * Which of a ship's photos can be measured. A photo taken from ahead or from far away has almost no
 * side to read; a model built from it would be an invented shape under the ship's own name.
 */
import type { AgentShipPhoto } from '../../data/vesselPhotoAgentClient';

export interface PhotoReading {
  /** Camera angle off the beam, degrees; 0 is side-on. */
  readonly yawDeg: number;
  /** Share of the photo's width the ship fills. */
  readonly span: number;
  /** Outline length over height above the water. */
  readonly slenderness: number;
  readonly outlineLost: boolean;
}

/** Past this the side is too foreshortened to unfold. */
const MAX_YAW_DEG = 30;
const MIN_SPAN = 0.5;
/** Tall ferries seen side-on are about 3, low coasters about 8. Flatter outlines are quays or half a ship. */
const SLENDERNESS = [2.6, 9] as const;

export function isMeasurable(r: PhotoReading): boolean {
  return Math.abs(r.yawDeg) <= MAX_YAW_DEG && r.span >= MIN_SPAN && r.slenderness >= SLENDERNESS[0] && r.slenderness <= SLENDERNESS[1] && !r.outlineLost;
}

/** The measurable photos, the one that shows the ship largest first. */
export function rankPhotos<T>(read: ReadonlyArray<{ readonly photo: T; readonly reading: PhotoReading | null }>): T[] {
  return read
    .flatMap(({ photo, reading }) => (reading && isMeasurable(reading) ? [{ photo, span: reading.span }] : []))
    .sort((a, b) => b.span - a.span)
    .map((r) => r.photo);
}

export async function readPhoto(photo: Blob, lengthM: number, beamM: number, type: string | null): Promise<PhotoReading | null> {
  const [{ decodePhotoToRgba }, { segmentVesselInBrowser }, { prepareProfile, isCatamaranType }, { estimatePhotoView }, { hullOutlineCheck }] = await Promise.all([
    import('../inapp3d/photoTo3dEngine'),
    import('../inapp3d/u2netSegmenter'),
    import('../inapp3d/profileReconstruction'),
    import('../inapp3d/photoView'),
    import('../twin/twinMeasure'),
  ]);
  const image = await decodePhotoToRgba(photo);
  if (!image) return null;
  try {
    const mask = await segmentVesselInBrowser(image);
    const profile = prepareProfile(image, mask, 'auto', 'right', lengthM, { catamaran: isCatamaranType(type) });
    const view = estimatePhotoView({ prof: profile, L: lengthM, B: beamM, vesselType: type });
    const width = profile.xMax - profile.xMin + 1;
    return {
      yawDeg: Math.round((view.yawRad * 180) / Math.PI),
      span: width / profile.plane.width,
      slenderness: width / profile.heightPx,
      outlineLost: hullOutlineCheck(profile) !== null,
    };
  } catch {
    // No ship could be cut out of this photo.
    return null;
  }
}

export async function measurablePhotos(photos: readonly AgentShipPhoto[], lengthM: number, beamM: number, type: string | null): Promise<AgentShipPhoto[]> {
  const read = [];
  for (const photo of photos) read.push({ photo, reading: await readPhoto(photo.blob, lengthM, beamM, type) });
  return rankPhotos(read);
}
