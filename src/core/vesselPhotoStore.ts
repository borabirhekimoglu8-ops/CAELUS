/**
 * Manually uploaded vessel photos, kept per IMO in the browser's IndexedDB so the user uploads a ship's
 * picture once and it stays attached to that IMO for every later forge.
 */
import { del, get, set } from 'idb-keyval';

const key = (imo: string) => `caelus:vessel-photo:${imo}`;
const otherKey = (imo: string) => `caelus:vessel-photo-other-side:${imo}`;

export interface StoredVesselPhoto {
  imo: string;
  blob: Blob;
  name: string;
  mime: string;
  savedAtUtc: string;
}

export async function saveVesselPhoto(imo: string, file: Blob, name = `imo_${imo}.jpg`): Promise<void> {
  const rec: StoredVesselPhoto = {
    imo,
    blob: file,
    name,
    mime: file.type || 'image/jpeg',
    savedAtUtc: new Date().toISOString(),
  };
  await set(key(imo), rec);
}

export async function loadVesselPhoto(imo: string): Promise<StoredVesselPhoto | null> {
  try {
    return ((await get(key(imo))) as StoredVesselPhoto | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function removeVesselPhoto(imo: string): Promise<void> {
  await del(key(imo));
}

/** Optional photo of the ship's other side (textures the far side of the 3D model). */
export async function saveVesselOtherSidePhoto(imo: string, file: Blob, name = `imo_${imo}_other.jpg`): Promise<void> {
  const rec: StoredVesselPhoto = {
    imo,
    blob: file,
    name,
    mime: file.type || 'image/jpeg',
    savedAtUtc: new Date().toISOString(),
  };
  await set(otherKey(imo), rec);
}

export async function loadVesselOtherSidePhoto(imo: string): Promise<StoredVesselPhoto | null> {
  try {
    return ((await get(otherKey(imo))) as StoredVesselPhoto | undefined) ?? null;
  } catch {
    return null;
  }
}
