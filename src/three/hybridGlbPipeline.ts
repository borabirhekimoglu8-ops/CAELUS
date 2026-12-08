/**
 * CAELUS OS — Hybrid 2-Tier 3D GLB Pipeline Orchestrator
 *
 * - Tier 1 (Offline Deterministic Default): Extracts hull/superstructure silhouette and palette
 *   from verified same-origin `IMO_<imo>.webp` (or clean naval raster fallback), builds parametric
 *   Bezier LOD0+LOD2 `.glb` via `src/naval/photoToGlbEngine.ts`, optimizes/compresses with
 *   `@gltf-transform/core` + `meshoptimizer`, seals SHA-256, and caches in OPFS + IndexedDB.
 * - Tier 2 (Optional Non-Blocking AI Upgrade): Polls local AI 3D endpoints (`7860/7861/7862`)
 *   via `/api/glb-pipeline`; when a high-polygon AI `.glb` becomes available, seamlessly upgrades
 *   the vault entry while preserving SHA-256 provenance metadata.
 */

import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import type { VesselHullCategory } from '../contracts';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { createSimClock, sha256HexSync } from '../core/provenance';
import { pickLocaleText } from '../i18n/activeLocale';
import {
  synthesizeVesselGlbFromPhoto,
  type NavalHullClass,
  type RawRgbaImage,
} from '../naval';
import { getGlb, saveGlb } from '../naval/glbVaultStore';
import {
  createConfiguredWebIO,
  loadImoVesselGlbFromVault,
  saveImoVesselGlbToVault,
} from './glbVault';
import {
  checkVaultOrRunPhotoPipeline,
  processAndStoreShipGlbPipeline,
  type Photo3DEngineId,
} from './photoToGlbBridge';

export type GlbProvenanceTier =
  | 'TIER1_OFFLINE_PARAMETRIC'
  | 'TIER2_AI_RECONSTRUCTED'
  | 'LOCAL_UPLOAD'
  | 'VAULT_CACHED';

export interface HybridGlbResolutionResult {
  readonly imo: string;
  readonly glbBytes: Uint8Array;
  readonly sha256: string;
  readonly byteLength: number;
  readonly tier: GlbProvenanceTier;
  readonly lod0Triangles: number | null;
  readonly lod2Triangles: number | null;
  readonly compressedMeshopt: boolean;
}

export function mapHullCategoryToNavalClass(hullType: VesselHullCategory): NavalHullClass {
  switch (hullType) {
    case 'catamaran_hsc':
      return 'HSC_CATAMARAN';
    case 'monohull_ropax':
      return 'RO_PAX';
    case 'container_ulcv':
      return 'CONTAINER';
    case 'product_tanker':
      return 'TANKER';
    case 'lng_carrier':
      return 'LNG_CARRIER';
    case 'bulk_carrier':
      return 'BULK_CARRIER';
    default:
      return 'CARGO';
  }
}

function defaultNavalEnvelopeForClass(hullType: VesselHullCategory): {
  loa: number;
  beam: number;
  draft: number;
} {
  switch (hullType) {
    case 'container_ulcv':
      return { loa: 240, beam: 32.2, draft: 11.5 };
    case 'lng_carrier':
      return { loa: 285, beam: 43.4, draft: 11.4 };
    case 'product_tanker':
      return { loa: 183, beam: 32.2, draft: 10.6 };
    case 'bulk_carrier':
      return { loa: 190, beam: 32.2, draft: 11.0 };
    case 'catamaran_hsc':
      return { loa: 72, beam: 18.2, draft: 2.8 };
    case 'monohull_ropax':
    default:
      return { loa: 145, beam: 23.6, draft: 5.6 };
  }
}

/**
 * Deterministic fallback side-profile RGBA raster when a dynamic vessel has no cached `.webp`
 * photo or when browser ImageBitmap decoding is unavailable (e.g. jsdom unit tests).
 */
function buildFallbackVesselSideRaster(hullType: VesselHullCategory): RawRgbaImage {
  const width = 160;
  const height = 80;
  const rgba = new Uint8Array(width * height * 4);
  const isCat = hullType === 'catamaran_hsc';
  const hullRgb: [number, number, number] =
    hullType === 'container_ulcv'
      ? [22, 52, 92]
      : hullType === 'product_tanker'
        ? [132, 34, 34]
        : [30, 58, 138];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Sky top half, sea bottom strip
      if (y >= 62) {
        rgba[idx] = 28;
        rgba[idx + 1] = 74;
        rgba[idx + 2] = 114;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = 214;
        rgba[idx + 1] = 228;
        rgba[idx + 2] = 242;
        rgba[idx + 3] = 255;
      }

      // Hull band (y 46..61, x 14..148 with raked bow on right)
      const bowEdge = 136 + Math.round(((62 - y) / 16) * 12);
      if (y >= 46 && y <= 61 && x >= 14 && x <= Math.min(150, bowEdge)) {
        rgba[idx] = hullRgb[0];
        rgba[idx + 1] = hullRgb[1];
        rgba[idx + 2] = hullRgb[2];
        rgba[idx + 3] = 255;
      }

      // Superstructure band
      const superTop = isCat ? 28 : 22;
      const superLeft = hullType === 'product_tanker' ? 18 : 26;
      const superRight = hullType === 'product_tanker' ? 58 : 132;
      if (y >= superTop && y < 46 && x >= superLeft && x <= superRight) {
        rgba[idx] = 244;
        rgba[idx + 1] = 247;
        rgba[idx + 2] = 250;
        rgba[idx + 3] = 255;
      }
    }
  }
  return { width, height, rgba };
}

/**
 * Fetches same-origin `IMO_<imo>.webp` and decodes it to RGBA in browser Canvas/OffscreenCanvas
 * (zero external network fetches).
 */
async function loadLocalVesselPhotoRgba(
  photoUrl: string | null | undefined,
  hullType: VesselHullCategory
): Promise<RawRgbaImage> {
  if (!photoUrl || !photoUrl.startsWith('/')) {
    return buildFallbackVesselSideRaster(hullType);
  }
  try {
    const resp = await fetch(photoUrl, { cache: 'force-cache' });
    if (!resp.ok) {
      return buildFallbackVesselSideRaster(hullType);
    }
    const blob = await resp.blob();
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
      const bitmap = await createImageBitmap(blob);
      const targetW = Math.min(320, Math.max(64, bitmap.width));
      const targetH = Math.max(40, Math.round((bitmap.height / Math.max(1, bitmap.width)) * targetW));
      const canvas = new OffscreenCanvas(targetW, targetH);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        bitmap.close?.();
        return {
          width: targetW,
          height: targetH,
          rgba: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
        };
      }
      bitmap.close?.();
    } else if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('image_decode_failed'));
          el.src = objUrl;
        });
        const targetW = Math.min(320, Math.max(64, img.naturalWidth || 160));
        const targetH = Math.max(
          40,
          Math.round(((img.naturalHeight || 80) / Math.max(1, img.naturalWidth || 160)) * targetW)
        );
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          return {
            width: targetW,
            height: targetH,
            rgba: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
          };
        }
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
  } catch {
    // Deterministic naval raster fallback
  }
  return buildFallbackVesselSideRaster(hullType);
}

/**
 * Compresses binary `.glb` via `@gltf-transform/core` + `meshoptimizer` (`EXT_meshopt_compression`)
 * while preserving exact bounds, waterline y=0, and fail-safe fallback if WASM encoder is unavailable.
 */
async function compressWithGltfTransformMeshopt(
  rawGlb: Uint8Array
): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  try {
    const io = await createConfiguredWebIO();
    const doc = await io.readBinary(rawGlb);
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
    const compressedBytes = await io.writeBinary(doc);
    if (compressedBytes.byteLength > 28 && compressedBytes.byteLength < rawGlb.byteLength * 1.15) {
      return { bytes: compressedBytes, compressed: true };
    }
  } catch {
    // Retain uncompressed verified glTF 2.0 binary if meshopt WASM is unavailable in test env
  }
  return { bytes: rawGlb, compressed: false };
}

/**
 * Tier 1 Offline Deterministic Synthesis:
 * Verified IMO photo + real principal dimensions -> `src/naval/photoToGlbEngine.ts` ->
 * `@gltf-transform/core` + `meshoptimizer` compression -> SHA-256 seal in OPFS & IndexedDB.
 */
export async function synthesizeAndSealTier1Glb(
  vessel: VerifiedImoVessel
): Promise<HybridGlbResolutionResult> {
  const env = defaultNavalEnvelopeForClass(vessel.hullType);
  const loaMeters = Number.isFinite(vessel.loaMeters) && vessel.loaMeters > 5 ? vessel.loaMeters : env.loa;
  const beamMeters = Number.isFinite(vessel.beamMeters) && vessel.beamMeters > 3 ? vessel.beamMeters : env.beam;
  const draftMeters =
    Number.isFinite(vessel.draftMeters) && vessel.draftMeters > 0.5 ? vessel.draftMeters : env.draft;
  const airDraftMeters =
    Number.isFinite(vessel.airDraftMeters) && vessel.airDraftMeters > 4
      ? vessel.airDraftMeters
      : undefined;

  const photoRgba = await loadLocalVesselPhotoRgba(vessel.photoUrl, vessel.hullType);
  const clock = createSimClock(new Date().toISOString());

  const synthesisEnv = await synthesizeVesselGlbFromPhoto({
    imo: vessel.imo,
    vesselName: vessel.name,
    vesselClass: mapHullCategoryToNavalClass(vessel.hullType),
    loaMeters,
    beamMeters,
    draftMeters,
    airDraftMeters,
    hasVehicleRamp: vessel.carCapacity > 0,
    photo: photoRgba,
    cleanHullLivery: true,
    clock,
  });

  const synth = synthesisEnv.value;

  // Save verified un-compressed EXT_caelus_naval record in naval vault store
  await saveGlb({
    imo: vessel.imo,
    glbData: synth.glbBytes,
    clock,
  });

  // Compress with @gltf-transform/core + meshoptimizer for compact Three.js + MapLibre streaming
  const { bytes: finalBytes, compressed } = await compressWithGltfTransformMeshopt(synth.glbBytes);
  await saveImoVesselGlbToVault(vessel.imo, finalBytes);

  return {
    imo: vessel.imo,
    glbBytes: finalBytes,
    sha256: sha256HexSync(finalBytes),
    byteLength: finalBytes.byteLength,
    tier: 'TIER1_OFFLINE_PARAMETRIC',
    lod0Triangles: synth.verification.lod0Triangles,
    lod2Triangles: synth.verification.lod2Triangles,
    compressedMeshopt: compressed,
  };
}

function glbContainsMeshoptExtension(bytes: Uint8Array): boolean {
  try {
    const slice = bytes.subarray(0, Math.min(bytes.byteLength, 8192));
    const ascii = new TextDecoder('latin1').decode(slice);
    return ascii.includes('EXT_meshopt_compression');
  } catch {
    return false;
  }
}

/**
 * Resolves a vessel's `.glb` from local offline Meshopt+KTX2 fleet library or vault,
 * or automatically synthesizes and seals Tier 1 offline `.glb` if not yet cached.
 */
export async function resolveOrSynthesizeVesselGlb(
  vessel: VerifiedImoVessel
): Promise<HybridGlbResolutionResult> {
  const existingBytes = await loadImoVesselGlbFromVault(vessel.imo, vessel);
  if (existingBytes && existingBytes.byteLength > 28) {
    let lod0: number | null = null;
    let lod2: number | null = null;
    try {
      const navalEntry = await getGlb(vessel.imo);
      if (navalEntry) {
        lod0 = navalEntry.verification.lod0Triangles;
        lod2 = navalEntry.verification.lod2Triangles;
      }
    } catch {
      // compressed or pre-baked offline fleet asset
    }
    return {
      imo: vessel.imo,
      glbBytes: existingBytes,
      sha256: sha256HexSync(existingBytes),
      byteLength: existingBytes.byteLength,
      tier: 'VAULT_CACHED',
      lod0Triangles: lod0,
      lod2Triangles: lod2,
      compressedMeshopt: glbContainsMeshoptExtension(existingBytes),
    };
  }

  return synthesizeAndSealTier1Glb(vessel);
}

/**
 * Tier 2 (Optional AI Upgrade): Non-blockingly invokes `/api/glb-pipeline` to poll local
 * TRELLIS.2 / Hunyuan3D-2 / TripoSR endpoints (`7860/7861/7862`). If an external high-polygon
 * `.glb` is produced, normalizes LOA & y=0 waterline and upgrades the vault entry seamlessly;
 * otherwise preserves/ensures Tier 1 offline parametric `.glb` without blocking UI.
 */
export async function runHybridGlbBuildOrAiUpgrade(
  vessel: VerifiedImoVessel,
  opts?: { preferredEngine?: Photo3DEngineId; allowManualLocalGpuProbe?: boolean }
): Promise<{ result: HybridGlbResolutionResult; aiUpgraded: boolean; message: string }> {
  // 1) Önce `photoToGlbBridge` üzerinden CARBON daemon (/api/fleet/forge-glb, /api/v1/plugins/glb-forge/run)
  //    ve isteğe bağlı yerel GPU servisi (TRELLIS.2 / Hunyuan3D-2 / TripoSR) dene
  try {
    const bridged = await checkVaultOrRunPhotoPipeline({
      imo: vessel.imo,
      photoUrl: vessel.photoUrl || '',
      loaMeters: vessel.loaMeters,
      beamMeters: vessel.beamMeters,
      draftMeters: vessel.draftMeters,
      preferredEngine: opts?.preferredEngine ?? 'trellis2',
      skipVaultLookup: true,
      allowManualLocalGpuProbe: opts?.allowManualLocalGpuProbe ?? false,
    });
    if (bridged.status === 'generated_and_stored' && bridged.glbBytes) {
      return {
        result: {
          imo: vessel.imo,
          glbBytes: bridged.glbBytes,
          sha256: sha256HexSync(bridged.glbBytes),
          byteLength: bridged.glbBytes.byteLength,
          tier: 'TIER2_AI_RECONSTRUCTED',
          lod0Triangles: null,
          lod2Triangles: null,
          compressedMeshopt: glbContainsMeshoptExtension(bridged.glbBytes),
        },
        aiUpgraded: true,
        message: pickLocaleText({
          tr: `IMO ${vessel.imo} 3B modeli (${bridged.engineUsed}) su hattı y=0 hizalanarak kasaya işlendi.`,
          en: `IMO ${vessel.imo} 3D model (${bridged.engineUsed}) aligned to waterline y=0 and sealed in vault.`,
        }),
      };
    }
  } catch {
    // Sessizce edge/yerel boru hattına geç
  }

  // 2) Cloudflare Edge /api/glb-pipeline uç noktası kontrolü
  try {
    const resp = await fetch('/api/glb-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imo: vessel.imo,
        loaMeters: vessel.loaMeters,
        beamMeters: vessel.beamMeters,
        draftMeters: vessel.draftMeters,
        photoUrl: vessel.photoUrl,
        engine: opts?.preferredEngine ?? 'trellis2',
      }),
    });
    const respCt = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (resp.ok && !respCt.includes('text/html')) {
      const statusResp = await fetch(`/api/glb-vault-status/${vessel.imo}`);
      const statusCt = (statusResp.headers?.get?.('content-type') || '').toLowerCase();
      if (statusResp.ok && !statusCt.includes('text/html') && (!statusCt || statusCt.includes('json'))) {
        const info = await statusResp.json();
        if (info?.exists && info?.url) {
          const binResp = await fetch(info.url);
          const binCt = (binResp.headers?.get?.('content-type') || '').toLowerCase();
          if (binResp.status === 200 && !binCt.includes('text/html')) {
            const raw = new Uint8Array(await binResp.arrayBuffer());
            if (raw.byteLength > 28) {
              const processed = await processAndStoreShipGlbPipeline({
                imo: vessel.imo,
                rawGlbBytes: raw,
                loaMeters: vessel.loaMeters,
                draftMeters: vessel.draftMeters,
                sourceEngine: opts?.preferredEngine ?? 'trellis2',
              });
              return {
                result: {
                  imo: vessel.imo,
                  glbBytes: processed.finalGlbBytes,
                  sha256: sha256HexSync(processed.finalGlbBytes),
                  byteLength: processed.finalGlbBytes.byteLength,
                  tier: 'TIER2_AI_RECONSTRUCTED',
                  lod0Triangles: null,
                  lod2Triangles: null,
                  compressedMeshopt: glbContainsMeshoptExtension(processed.finalGlbBytes),
                },
                aiUpgraded: true,
                message: pickLocaleText({
                  tr: `IMO ${vessel.imo} AI 3D modeli doğrulandı ve kasaya işlendi.`,
                  en: `IMO ${vessel.imo} AI 3D model verified and sealed in vault.`,
                }),
              };
            }
          }
        }
      }
    }
  } catch {
    // External AI 3D endpoints offline — fall through cleanly to Tier 1 deterministic offline GLB
  }

  const tier1 = await synthesizeAndSealTier1Glb(vessel);
  return {
    result: tier1,
    aiUpgraded: false,
    message: pickLocaleText({
      tr: `IMO ${vessel.imo} çevrimdışı parametrik 3B modeli (${(tier1.byteLength / 1024).toFixed(1)} KB, SHA-256: ${tier1.sha256.slice(0, 10)}) üretildi ve kasaya mühürlendi.`,
      en: `IMO ${vessel.imo} offline parametric 3D model (${(tier1.byteLength / 1024).toFixed(1)} KB, SHA-256: ${tier1.sha256.slice(0, 10)}) built and sealed in vault.`,
    }),
  };
}
