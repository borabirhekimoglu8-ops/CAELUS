/**
 * CAELUS OS — Naval Photo-to-GLB Stage 5: Local IndexedDB GLB Vault (`caelus_glb_vault_v1`)
 *
 * Provides `getGlb`, `saveGlb`, `deleteGlb`, `listGlbEntries`, and `exportGlbDownload`
 * backed by `idb-keyval` (`caelus_glb_vault_v1`) with automatic deterministic in-memory
 * fallback when IndexedDB is unavailable in headless/test environments.
 * Also mirrors raw bytes to `caelus_imo_glb_v25_<imo>` so existing 3D Studio loaders
 * immediately discover synthesized digital twins offline.
 */

import { createStore, del as idbDel, get as idbGet, keys as idbKeys, set as idbSet } from 'idb-keyval';
import {
  createProvenanceEnvelope,
  sha256HexSync,
  type ProvenanceEnvelope,
  type SimClock,
} from '../core/provenance';
import {
  verifyNavalGlbBinary,
  type ExtCaelusNavalMetadata,
  type GlbBinaryVerificationReport,
} from './photoToGlbEngine';

export const CAELUS_GLB_VAULT_DB_NAME = 'caelus_glb_vault_v1';
export const CAELUS_GLB_VAULT_STORE_NAME = 'vessel_models';

export interface GlbVaultMetadata {
  readonly imo: string;
  readonly vesselName: string;
  readonly vesselClass: ExtCaelusNavalMetadata['vesselClass'];
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly byteLength: number;
  readonly glbSha256: string;
  readonly sourcePhotoSha256: string;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly savedAtIso: string;
}

export interface GlbVaultEntryRecord {
  readonly metadata: ProvenanceEnvelope<GlbVaultMetadata>;
  readonly glbBytes: Uint8Array;
  readonly verification: GlbBinaryVerificationReport;
}

export interface SaveGlbVaultInput {
  readonly imo: string;
  readonly glbData: ArrayBuffer | Uint8Array;
  readonly clock: SimClock;
}

export interface ExportedGlbDownload {
  readonly imo: string;
  readonly filename: string;
  readonly byteLength: number;
  readonly glbSha256: string;
  readonly blob: Blob;
  readonly browserDownloadTriggered: boolean;
}

interface PersistedGlbPayload {
  metadata: ProvenanceEnvelope<GlbVaultMetadata>;
  glbBytes: Uint8Array;
}

const memoryFallbackVault = new Map<string, PersistedGlbPayload>();

let cachedIdbStore: ReturnType<typeof createStore> | null = null;

function getIdbVaultStore(): ReturnType<typeof createStore> | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!cachedIdbStore) {
    cachedIdbStore = createStore(CAELUS_GLB_VAULT_DB_NAME, CAELUS_GLB_VAULT_STORE_NAME);
  }
  return cachedIdbStore;
}

function normalizeImo(imo: string): string {
  const digits = String(imo || '').replace(/\D/g, '');
  if (!/^\d{7}$/.test(digits)) {
    throw new Error(`INVALID_VAULT_IMO: Expected 7-digit IMO number, got '${imo}'.`);
  }
  return digits;
}

function toArrayBufferCopy(data: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data.slice(0);
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
}

/**
 * Verifies and saves a `.glb` binary into `caelus_glb_vault_v1`.
 */
export async function saveGlb(
  input: SaveGlbVaultInput
): Promise<ProvenanceEnvelope<GlbVaultMetadata>> {
  const imo = normalizeImo(input.imo);
  const buffer = toArrayBufferCopy(input.glbData);
  const verification = verifyNavalGlbBinary(buffer);
  if (verification.extCaelusNaval.imo !== imo) {
    throw new Error(
      `VAULT_IMO_MISMATCH: Input IMO ${imo} !== embedded EXT_caelus_naval IMO ${verification.extCaelusNaval.imo}.`
    );
  }

  const glbBytes = new Uint8Array(buffer);
  const glbSha256 = sha256HexSync(glbBytes);
  const ext = verification.extCaelusNaval;

  const meta: GlbVaultMetadata = {
    imo,
    vesselName: ext.vesselName,
    vesselClass: ext.vesselClass,
    loaMeters: ext.loaMeters,
    beamMeters: ext.beamMeters,
    draftMeters: ext.draftMeters,
    byteLength: glbBytes.byteLength,
    glbSha256,
    sourcePhotoSha256: ext.sourcePhotoSha256,
    lod0Triangles: ext.lod0Triangles,
    lod2Triangles: ext.lod2Triangles,
    savedAtIso: input.clock.nowIso(),
  };

  const envelope = createProvenanceEnvelope({
    value: meta,
    origin: 'USER_VAULT',
    sourceUri: `idb://${CAELUS_GLB_VAULT_DB_NAME}/IMO_${imo}.glb`,
    clock: input.clock,
    ttlSeconds: null,
  });

  const payload: PersistedGlbPayload = {
    metadata: envelope,
    glbBytes,
  };

  memoryFallbackVault.set(imo, payload);

  const store = getIdbVaultStore();
  if (store) {
    try {
      await idbSet(`IMO_${imo}`, payload, store);
      // Mirror raw bytes to default IDB key read by NEON's ShipStudio360 / glbVault
      await idbSet(`caelus_imo_glb_v25_${imo}`, glbBytes);
    } catch {
      // Headless / fake IndexedDB failure falls back to in-memory vault seamlessly
    }
  }

  return envelope;
}

/**
 * Retrieves and verifies a `.glb` digital twin from `caelus_glb_vault_v1`.
 */
export async function getGlb(imoInput: string): Promise<GlbVaultEntryRecord | null> {
  const imo = normalizeImo(imoInput);
  let persisted: PersistedGlbPayload | undefined = memoryFallbackVault.get(imo);

  if (!persisted) {
    const store = getIdbVaultStore();
    if (store) {
      try {
        persisted = await idbGet<PersistedGlbPayload>(`IMO_${imo}`, store);
        if (persisted) {
          memoryFallbackVault.set(imo, persisted);
        }
      } catch {
        persisted = undefined;
      }
    }
  }

  if (!persisted) {
    return null;
  }

  const rawBuf = toArrayBufferCopy(persisted.glbBytes);
  const verification = verifyNavalGlbBinary(rawBuf);

  return {
    metadata: persisted.metadata,
    glbBytes: new Uint8Array(rawBuf),
    verification,
  };
}

/**
 * Deletes an IMO `.glb` model from `caelus_glb_vault_v1`.
 */
export async function deleteGlb(imoInput: string): Promise<boolean> {
  const imo = normalizeImo(imoInput);
  const existedInMem = memoryFallbackVault.delete(imo);
  let deletedInIdb = false;

  const store = getIdbVaultStore();
  if (store) {
    try {
      const existing = await idbGet(`IMO_${imo}`, store);
      if (existing !== undefined) {
        await idbDel(`IMO_${imo}`, store);
        deletedInIdb = true;
      }
      await idbDel(`caelus_imo_glb_v25_${imo}`);
    } catch {
      // Ignore headless IDB errors
    }
  }

  return existedInMem || deletedInIdb;
}

/**
 * Lists all verified `.glb` metadata envelopes currently stored in `caelus_glb_vault_v1`.
 */
export async function listGlbEntries(): Promise<Array<ProvenanceEnvelope<GlbVaultMetadata>>> {
  const byImo = new Map<string, ProvenanceEnvelope<GlbVaultMetadata>>();
  for (const [imo, rec] of memoryFallbackVault.entries()) {
    byImo.set(imo, rec.metadata);
  }

  const store = getIdbVaultStore();
  if (store) {
    try {
      const allKeys = await idbKeys(store);
      for (const k of allKeys) {
        const keyStr = String(k);
        if (!keyStr.startsWith('IMO_')) continue;
        const imo = keyStr.slice(4);
        if (!byImo.has(imo)) {
          const item = await idbGet<PersistedGlbPayload>(keyStr, store);
          if (item?.metadata) {
            byImo.set(imo, item.metadata);
          }
        }
      }
    } catch {
      // Ignore headless IDB errors
    }
  }

  return Array.from(byImo.values()).sort((a, b) =>
    a.value.imo.localeCompare(b.value.imo)
  );
}

/**
 * Clears all entries in `caelus_glb_vault_v1` (used for deterministic vault resets & tests).
 */
export async function clearGlbVault(): Promise<void> {
  const imos = Array.from(memoryFallbackVault.keys());
  memoryFallbackVault.clear();

  const store = getIdbVaultStore();
  if (store) {
    try {
      const allKeys = await idbKeys(store);
      for (const k of allKeys) {
        await idbDel(k, store);
      }
      for (const imo of imos) {
        await idbDel(`caelus_imo_glb_v25_${imo}`);
      }
    } catch {
      // Ignore headless IDB errors
    }
  }
}

/**
 * Exports a stored `.glb` as a downloadable `model/gltf-binary` `Blob` (`IMO_<no>.glb`).
 * Triggers an `<a download>` click when running in an interactive browser DOM.
 */
export async function exportGlbDownload(
  imoInput: string,
  customFilename?: string
): Promise<ExportedGlbDownload> {
  const record = await getGlb(imoInput);
  if (!record) {
    throw new Error(`GLB_NOT_FOUND_IN_VAULT: IMO ${imoInput} is not present in ${CAELUS_GLB_VAULT_DB_NAME}.`);
  }

  const safeFilename =
    customFilename && customFilename.trim().endsWith('.glb')
      ? customFilename.trim()
      : `IMO_${record.metadata.value.imo}.glb`;

  const bytesCopy = new Uint8Array(record.glbBytes.byteLength);
  bytesCopy.set(record.glbBytes);
  const blob = new Blob([bytesCopy], { type: 'model/gltf-binary' });

  let browserDownloadTriggered = false;
  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof navigator !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent || '')
  ) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = safeFilename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      browserDownloadTriggered = true;
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  }

  return {
    imo: record.metadata.value.imo,
    filename: safeFilename,
    byteLength: record.glbBytes.byteLength,
    glbSha256: record.metadata.value.glbSha256,
    blob,
    browserDownloadTriggered,
  };
}
