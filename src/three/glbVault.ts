import { WebIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { describeError, isNotFoundError, reportModelIssue } from './modelLoadDiagnostics';

export interface GlbVaultRecord {
  imo: string;
  loaMeters: number;
  waterlinePivotY: 0;
  byteLength: number;
  sourceEngine: string;
  updatedAtIso: string;
}

export interface NormalizedGlbOutput {
  glbBytes: Uint8Array;
  measuredLengthMeters: number;
  measuredBeamMeters: number;
  measuredHeightMeters: number;
  minYAfterShift: number;
  maxYAfterShift: number;
  waterlinePivotY: 0;
}

const IDB_PREFIX = 'caelus_imo_glb_v28_naval_';

export async function createConfiguredWebIO(): Promise<WebIO> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new WebIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });
}

async function readFromOpfs(imo: string): Promise<Uint8Array | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('caelus_glb_vault_v26', { create: false });
    const fileHandle = await dir.getFileHandle(`IMO_${imo}.glb`, { create: false });
    const file = await fileHandle.getFile();
    const buf = await file.arrayBuffer();
    return buf.byteLength > 0 ? new Uint8Array(buf) : null;
  } catch (err) {
    // A missing vault folder/file is a normal cache miss; anything else is a real storage failure
    if (!isNotFoundError(err)) {
      reportModelIssue({ stage: 'opfs-read', imo, message: 'OPFS vault read failed', error: err });
    }
    return null;
  }
}

async function writeToOpfs(imo: string, bytes: Uint8Array): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
      return false;
    }
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('caelus_glb_vault_v26', { create: true });
    const fileHandle = await dir.getFileHandle(`IMO_${imo}.glb`, { create: true });
    const writable = await (fileHandle as any).createWritable();
    await writable.write(bytes);
    await writable.close();
    return true;
  } catch (err) {
    reportModelIssue({ stage: 'opfs-write', imo, message: 'OPFS vault write failed', error: err });
    return false;
  }
}

/**
 * glTF-Transform (WebIO) ile ikili 3B gemi modelini gerçek tam boya (LOA, metre)
 * ölçekler ve su hattı eksenini tam y = 0.00 m kotuna oturtur.
 */
export async function normalizeShipGlbWaterlineAndLoa(
  rawGlb: Uint8Array,
  targetLoaMeters: number,
  draftMeters = 2.05,
  options: { alignLengthToX?: boolean } = {}
): Promise<NormalizedGlbOutput> {
  const io = await createConfiguredWebIO();
  const doc = await io.readBinary(rawGlb);
  const root = doc.getRoot();

  // Ensure POSITION attributes are Float32 (dequantize without pulling @gltf-transform/functions)
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      if (pos.getComponentType() !== 5126 || pos.getNormalized()) {
        const count = pos.getCount();
        const floatArr = new Float32Array(count * 3);
        const v: [number, number, number] = [0, 0, 0];
        for (let i = 0; i < count; i++) {
          pos.getElement(i, v);
          floatArr[i * 3] = v[0];
          floatArr[i * 3 + 1] = v[1];
          floatArr[i * 3 + 2] = v[2];
        }
        pos.setArray(floatArr).setNormalized(false);
      }
    }
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const count = pos.getCount();
      const v: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < count; i++) {
        pos.getElement(i, v);
        if (v[0] < minX) minX = v[0];
        if (v[1] < minY) minY = v[1];
        if (v[2] < minZ) minZ = v[2];
        if (v[0] > maxX) maxX = v[0];
        if (v[1] > maxY) maxY = v[1];
        if (v[2] > maxZ) maxZ = v[2];
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    const outEmpty = await io.writeBinary(doc);
    return {
      glbBytes: outEmpty,
      measuredLengthMeters: targetLoaMeters,
      measuredBeamMeters: 0,
      measuredHeightMeters: 0,
      minYAfterShift: 0,
      maxYAfterShift: 0,
      waterlinePivotY: 0,
    };
  }

  const spanX = Math.max(1e-5, maxX - minX);
  const spanY = Math.max(1e-5, maxY - minY);
  const spanZ = Math.max(1e-5, maxZ - minZ);

  const horizontalMax = Math.max(spanX, spanZ);
  const scale = targetLoaMeters / horizontalMax;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  // Photo->3D meshes (e.g. TRELLIS) may come out with the hull length along Z. The map and studio
  // expect the length along +X, so rotate 90 deg about Y (x' = z, z' = -x) when asked to.
  const swapXZ = options.alignLengthToX === true && spanZ > spanX;

  // Omurga tabanını -draftMeters'e indirerek y = 0.00 m düzlemini tam su hattı yap
  const clampedDraft = Math.min(draftMeters, spanY * scale * 0.48);

  let postMinY = Infinity;
  let postMaxY = -Infinity;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const count = pos.getCount();
      const v: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < count; i++) {
        pos.getElement(i, v);
        const cx = (v[0] - centerX) * scale;
        const ny = (v[1] - minY) * scale - clampedDraft;
        const cz = (v[2] - centerZ) * scale;
        const nx = swapXZ ? cz : cx;
        const nz = swapXZ ? -cx : cz;
        if (ny < postMinY) postMinY = ny;
        if (ny > postMaxY) postMaxY = ny;
        pos.setElement(i, [nx, ny, nz]);
      }
    }
  }

  if (swapXZ) {
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        for (const semantic of ['NORMAL', 'TANGENT']) {
          const attr = prim.getAttribute(semantic);
          if (!attr) continue;
          const el = new Array(attr.getElementSize()).fill(0) as number[];
          for (let i = 0; i < attr.getCount(); i++) {
            attr.getElement(i, el);
            const x = el[0];
            el[0] = el[2];
            el[2] = -x;
            attr.setElement(i, el);
          }
        }
      }
    }
  }

  for (const node of root.listNodes()) {
    node.setScale([1, 1, 1]);
    node.setTranslation([0, 0, 0]);
  }

  const glbBytes = await io.writeBinary(doc);
  return {
    glbBytes,
    measuredLengthMeters: Number(targetLoaMeters.toFixed(2)),
    measuredBeamMeters: Number((Math.min(spanX, spanZ) * scale).toFixed(2)),
    measuredHeightMeters: Number((spanY * scale).toFixed(2)),
    minYAfterShift: Number(postMinY.toFixed(3)),
    maxYAfterShift: Number(postMaxY.toFixed(3)),
    waterlinePivotY: 0,
  };
}

/** Session copy of every GLB sealed this session, so a model is reused even when OPFS/IndexedDB are unavailable. */
const sessionSealedGlbs = new Map<string, Uint8Array>();
const SESSION_SEALED_MAX = 24;

async function readImoVaultCaches(cleanImo: string): Promise<Uint8Array | null> {
  const sessionBytes = sessionSealedGlbs.get(cleanImo);
  if (sessionBytes && sessionBytes.byteLength > 0) return sessionBytes;
  try {
    const { fleetVaultStore } = await import('../data/fleetVaultStore');
    const memVaultBytes = fleetVaultStore.getCachedGlbBytes(cleanImo);
    if (memVaultBytes && memVaultBytes.byteLength > 28) {
      return memVaultBytes;
    }
  } catch (err) {
    // Vault store optional in isolated tests
    reportModelIssue({
      stage: 'memory-vault',
      severity: 'info',
      imo: cleanImo,
      message: 'in-memory fleet vault unavailable',
      error: err,
    });
  }

  const opfsBytes = await readFromOpfs(cleanImo);
  if (opfsBytes) return opfsBytes;

  try {
    const idbBytes = await idbGet<Uint8Array>(`${IDB_PREFIX}${cleanImo}`);
    if (idbBytes && idbBytes.byteLength > 0) {
      return idbBytes;
    }
  } catch (err) {
    reportModelIssue({ stage: 'idb-read', imo: cleanImo, message: 'IndexedDB vault read failed', error: err });
  }

  try {
    const statusResp = await fetch(`/api/glb-vault-status/${cleanImo}`);
    const ct = (statusResp.headers?.get?.('content-type') || '').toLowerCase();
    if (!statusResp.ok && statusResp.status !== 404) {
      reportModelIssue({
        stage: 'backend-vault',
        imo: cleanImo,
        message: `vault status endpoint returned HTTP ${statusResp.status}`,
      });
    }
    if (statusResp.ok && !ct.includes('text/html') && (!ct || ct.includes('json'))) {
      const info = await statusResp.json();
      if (info?.exists && info?.url) {
        const binResp = await fetch(info.url);
        const binCt = (binResp.headers?.get?.('content-type') || '').toLowerCase();
        if (binResp.status === 200 && !binCt.includes('text/html')) {
          const ab = await binResp.arrayBuffer();
          if (ab.byteLength > 0) {
            const arr = new Uint8Array(ab);
            await saveImoVesselGlbToVault(cleanImo, arr);
            return arr;
          }
          reportModelIssue({ stage: 'backend-vault', imo: cleanImo, message: `vault GLB at ${info.url} is empty` });
        } else {
          reportModelIssue({
            stage: 'backend-vault',
            imo: cleanImo,
            message: binCt.includes('text/html')
              ? `vault GLB at ${info.url} returned an HTML page instead of a model`
              : `vault GLB at ${info.url} returned HTTP ${binResp.status}`,
          });
        }
      }
    }
  } catch (err) {
    // Çevrimdışı modda yerel kasa kullanılır
    reportModelIssue({
      stage: 'backend-vault',
      severity: 'info',
      imo: cleanImo,
      message: `backend vault unreachable (${describeError(err) || 'network error'})`,
    });
  }

  return null;
}

/** Where a vessel GLB came from: its own sealed per-IMO model, the shared hull-class model, or local synthesis. */
export type VesselGlbSource = 'imo_vault' | 'hull_class' | 'synthesized';

export async function loadImoVesselGlbFromVault(
  imo: string,
  fallbackVessel?: import('../data/imoVesselsRegistry').VerifiedImoVessel | null
): Promise<Uint8Array | null> {
  const res = await loadImoVesselGlbWithSource(imo, fallbackVessel);
  return res?.bytes ?? null;
}

/**
 * Same lookup as {@link loadImoVesselGlbFromVault}, but also says where the bytes came from, so the
 * map can upgrade a shared hull-class model to a photo-matched per-IMO model in the background.
 */
export async function loadImoVesselGlbWithSource(
  imo: string,
  fallbackVessel?: import('../data/imoVesselsRegistry').VerifiedImoVessel | null
): Promise<{ bytes: Uint8Array; source: VesselGlbSource } | null> {
  const cleanImo = String(imo ?? '').replace(/\D/g, '');
  const hasValidImo = cleanImo.length === 7;
  // Ships without a 7-digit IMO (most live AIS targets, unassigned envelopes) have no
  // per-IMO vault entry, but must still get a class GLB / synthesized hull when the caller
  // hands us a vessel envelope. Previously they returned null and nothing was drawn.
  if (!hasValidImo && !fallbackVessel) return null;

  if (hasValidImo) {
    const cached = await readImoVaultCaches(cleanImo);
    if (cached) return { bytes: cached, source: 'imo_vault' };
  }

  // Pre-baked Offline Meshopt + KTX2 Class GLB Lookup (deterministic, zero dummy cubes)
  let resolvedVessel = fallbackVessel ?? null;
  if (!resolvedVessel && fallbackVessel !== null && hasValidImo) {
    try {
      const { getResolvedVesselByImo } = await import('../data/imoVesselsRegistry');
      resolvedVessel = getResolvedVesselByImo(cleanImo);
    } catch (err) {
      reportModelIssue({ stage: 'registry-lookup', imo: cleanImo, message: 'IMO registry lookup failed', error: err });
      resolvedVessel = null;
    }
  }
  if (resolvedVessel) {
    try {
      const { vesselClassIdFromHullCategory, vesselClassKeyFromId } = await import(
        '../contracts/ipcArrowContract'
      );
      const classKey = vesselClassKeyFromId(
        vesselClassIdFromHullCategory(resolvedVessel.hullType)
      );
      const classResp = await fetch(`/assets/models/${classKey}.glb`, { cache: 'force-cache' });
      const contentType = (classResp.headers?.get?.('content-type') || '').toLowerCase();
      if (classResp.ok && !contentType.includes('text/html')) {
        const ab = await classResp.arrayBuffer();
        if (ab.byteLength > 0) {
          return { bytes: new Uint8Array(ab), source: 'hull_class' };
        }
        reportModelIssue({ stage: 'class-glb', imo: cleanImo, message: `class model ${classKey}.glb is empty` });
      } else {
        reportModelIssue({
          stage: 'class-glb',
          imo: cleanImo,
          message: contentType.includes('text/html')
            ? `class model /assets/models/${classKey}.glb is missing (server returned an HTML page)`
            : `class model /assets/models/${classKey}.glb returned HTTP ${classResp.status}`,
        });
      }
    } catch (err) {
      reportModelIssue({
        stage: 'class-glb',
        imo: cleanImo,
        message: `class model fetch failed (${describeError(err) || 'network error'})`,
      });
      // Fall through to deterministic synthesis when offline static server isn't mounted (e.g. jsdom unit tests)
    }

    // The naval photo->GLB engine seals by IMO and rejects anything that is not 7 digits, so a
    // no-IMO AIS target stops here; the map then draws its lofted class silhouette instead.
    if (!hasValidImo) return null;

    try {
      const { synthesizeAndSealTier1Glb } = await import('./hybridGlbPipeline');
      const res = await synthesizeAndSealTier1Glb(resolvedVessel);
      return res.glbBytes && res.glbBytes.byteLength > 0
        ? { bytes: res.glbBytes, source: 'synthesized' }
        : null;
    } catch (err) {
      reportModelIssue({ stage: 'synthesis', imo: cleanImo, message: 'hull synthesis failed', error: err });
      return null;
    }
  }

  return null;
}

export async function saveImoVesselGlbToVault(imo: string, glbBytes: Uint8Array): Promise<void> {
  {
    const sealedImo = String(imo ?? '').replace(/\D/g, '');
    if (sealedImo.length === 7 && glbBytes && glbBytes.byteLength > 0) {
      sessionSealedGlbs.delete(sealedImo);
      sessionSealedGlbs.set(sealedImo, glbBytes);
      while (sessionSealedGlbs.size > SESSION_SEALED_MAX) {
        const oldest = sessionSealedGlbs.keys().next().value;
        if (oldest === undefined) break;
        sessionSealedGlbs.delete(oldest);
      }
    }
  }
  const cleanImo = imo.replace(/\D/g, '');
  if (cleanImo.length !== 7) return;
  await writeToOpfs(cleanImo, glbBytes);
  try {
    await idbSet(`${IDB_PREFIX}${cleanImo}`, glbBytes);
  } catch (err) {
    // Kapasite aşımında dosya kasası devrededir
    reportModelIssue({ stage: 'idb-write', imo: cleanImo, message: 'IndexedDB vault write failed', error: err });
  }
}
