/**
 * The ship's own 3D model: read from the model vault, or built here from the ship's own
 * identity-verified photos. A model that was not made from a photo of this ship is not used.
 */
import type { AgentShipPhoto } from '../../data/vesselPhotoAgentClient';
import { measurablePhotos } from './photoChoice';

export interface OwnModel {
  readonly imo: string;
  readonly bytes: Uint8Array;
  /** Who took the photo and its licence; `null` for a photo uploaded in Fleet Studio. */
  readonly credit: string | null;
}

/**
 * Engines whose every surface comes from a photo of the ship (src/naval/depth and inapp3d). The
 * measured twin (src/naval/twin) is left out: it adds rails and masts by rule.
 */
const PHOTO_ENGINES = new Set(['caelus-depth-twin-v1', 'caelus-inapp-u2net-profile-v1']);

/** Reads who made a GLB from its own header. `null` when it is not a photo model of this ship. */
export function photoModelOf(bytes: Uint8Array, imo: string): OwnModel | null {
  if (bytes.byteLength < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) return null;
  const length = view.getUint32(12, true);
  if (20 + length > bytes.byteLength) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
    const made = json?.extras?.caelus ?? json?.asset?.extras?.caelus;
    if (!made || !PHOTO_ENGINES.has(made.engine) || String(made.imo) !== imo) return null;
    return { imo, bytes, credit: typeof made.photoCredit === 'string' ? made.photoCredit : null };
  } catch {
    return null;
  }
}

export async function readOwnModel(imo: string): Promise<OwnModel | null> {
  try {
    const { loadImoVesselGlbWithSource } = await import('../../three/glbVault');
    // `null`: the vault only, never the class model it would otherwise fall back to.
    const stored = await loadImoVesselGlbWithSource(imo, null);
    return stored?.source === 'imo_vault' ? photoModelOf(stored.bytes, imo) : null;
  } catch {
    return null;
  }
}

export interface BuildRequest {
  readonly imo: string;
  readonly name: string;
  readonly lengthM: number;
  readonly beamM: number;
  readonly draughtM: number | null;
  readonly type: string | null;
}

export type BuildStage = 'photos' | 'segmenting' | 'depth' | 'building';
export type NoPhoto = 'NO_PHOTO' | 'NO_SIDE_VIEW';

/** Each photo costs a download and about two seconds of reading. */
const MAX_PHOTOS = 5;
/** Only the part above the water is ever shown, so this never reaches the screen. */
const UNSEEN_DRAUGHT_M = 2;

/** The photo of this ship that can best be measured, or why there is none. */
export async function chooseOwnPhoto(request: BuildRequest, onStage: (stage: BuildStage) => void): Promise<AgentShipPhoto | NoPhoto> {
  onStage('photos');
  const { fetchAgentShipPhotos } = await import('../../data/vesselPhotoAgentClient');
  const photos = await fetchAgentShipPhotos({ imo: request.imo, vesselName: request.name, vesselType: request.type, limit: MAX_PHOTOS });
  if (photos.length === 0) return 'NO_PHOTO';
  onStage('segmenting');
  const [best] = await measurablePhotos(photos, request.lengthM, request.beamM, request.type);
  return best ?? 'NO_SIDE_VIEW';
}

/**
 * Builds the model, without storing it. `bowSide` comes from a person: on real photos the outline
 * and the vision model both took the stern for the bow, and a ship drawn backwards is a false one.
 */
export async function buildOwnModel(request: BuildRequest, photo: AgentShipPhoto, bowSide: 'left' | 'right', onStage: (stage: BuildStage) => void): Promise<OwnModel | null> {
  const { buildDepthTwinGlbFromPhoto } = await import('../depth/depthTwinEngine');
  const built = await buildDepthTwinGlbFromPhoto({
    photo: photo.blob,
    photoCredit: photo.credit,
    dims: { loaMeters: request.lengthM, beamMeters: request.beamM, draftMeters: request.draughtM ?? UNSEEN_DRAUGHT_M },
    vesselName: request.name,
    imo: request.imo,
    vesselType: request.type,
    bowSide,
    onProgress: onStage,
  });
  return built.ok ? photoModelOf(built.glbBytes, request.imo) : null;
}

/** Stores a model the person has seen and accepted. */
export async function keepOwnModel(model: OwnModel): Promise<void> {
  const { saveImoVesselGlbToVault } = await import('../../three/glbVault');
  await saveImoVesselGlbToVault(model.imo, model.bytes);
}
