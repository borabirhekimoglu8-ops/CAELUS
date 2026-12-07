import type { GlbVaultEntry } from '../contracts';
import {
  loadImoVesselGlbFromVault,
  normalizeShipGlbWaterlineAndLoa,
  saveImoVesselGlbToVault,
} from './glbVault';

export const MAX_GLB_BUDGET_BYTES = 3 * 1024 * 1024; // 3 MB üst sınır

export type Photo3DEngineId = 'trellis2' | 'hunyuan3d2' | 'triposr';

export interface Photo3DEngineDescriptor {
  id: Photo3DEngineId;
  titleTr: string;
  roleTr: string;
  defaultLocalEndpoint: string;
}

export const PHOTO_TO_3D_ENGINES: readonly Photo3DEngineDescriptor[] = [
  {
    id: 'trellis2',
    titleTr: 'TRELLIS.2 (Birincil Üretim Motoru)',
    roleTr: 'Yüksek ayrıntılı üstyapı ve katamaran gövde topolojisi',
    defaultLocalEndpoint: 'http://127.0.0.1:7860/api/generate_glb',
  },
  {
    id: 'hunyuan3d2',
    titleTr: 'Hunyuan3D-2 (Fiziksel Tabanlı Doku)',
    roleTr: 'Metalik/mat boya ve cam yansımalı dokulu model üretimi',
    defaultLocalEndpoint: 'http://127.0.0.1:7861/generate',
  },
  {
    id: 'triposr',
    titleTr: 'TripoSR (8 GB Ekran Kartı Hızlı Önizleme)',
    roleTr: 'Düşük bellek bütçeli yerel iş istasyonlarında saniyeler içinde üretim',
    defaultLocalEndpoint: 'http://127.0.0.1:7862/run',
  },
];

export const GLTFPACK_STANDARD_FLAGS = ['-cc', '-tw', '-si', '0.35'] as const;

let gltfpackInitPromise: Promise<void> | null = null;

/**
 * Gerçek gltfpack (-cc -tw -si 0.35) WASM sıkıştırıcısını bellek içi sanal dosya sistemiyle çalıştırır.
 */
export async function compressGlbWithGltfpack(
  inputGlb: Uint8Array,
  extraFlags: readonly string[] = GLTFPACK_STANDARD_FLAGS
): Promise<{ packedGlb: Uint8Array; log: string }> {
  const gltfpackMod: any = await import('gltfpack');
  const isNodeRuntime =
    typeof process !== 'undefined' &&
    Boolean((process as { release?: { name?: string } }).release?.name === 'node');
  if (!isNodeRuntime && typeof gltfpackMod.init === 'function') {
    if (!gltfpackInitPromise) {
      gltfpackInitPromise = (async () => {
        try {
          const wasmMod = await import('gltfpack/library.wasm?url');
          const res = await fetch(wasmMod.default);
          if (!res.ok) {
            throw new Error(`gltfpack WASM yüklenemedi (${res.status})`);
          }
          await Promise.resolve(gltfpackMod.init(await res.arrayBuffer()));
        } catch (err) {
          if (!(err instanceof Error && err.message.includes('init must be called once'))) {
            throw err;
          }
        }
      })();
    }
    await gltfpackInitPromise;
  }
  const vfs = new Map<string, Uint8Array>();
  vfs.set('ship_in.glb', inputGlb);

  const iface = {
    read: (p: string) => {
      const clean = p.replace(/^\/+/, '');
      const hit = vfs.get(clean) || vfs.get(p);
      if (!hit) {
        throw new Error(`Sanal dosya bulunamadı: ${p}`);
      }
      return hit;
    },
    write: (p: string, data: Uint8Array) => {
      const clean = p.replace(/^\/+/, '');
      vfs.set(clean, new Uint8Array(data));
    },
  };

  const args = ['-i', 'ship_in.glb', '-o', 'ship_out.glb', ...extraFlags];
  const log = await gltfpackMod.pack(args, iface);
  const packed = vfs.get('ship_out.glb');
  if (!packed || packed.byteLength === 0) {
    throw new Error('gltfpack çıktı üretmedi.');
  }
  return { packedGlb: packed, log: String(log || '') };
}

/**
 * Ham 3B gemi modelini (TRELLIS.2 / Hunyuan3D-2 / TripoSR çıktısı) önce
 * glTF-Transform (WebIO) ile su hattı y = 0.00 m ve gerçek LOA boyuna hizalar,
 * ardından gltfpack (-cc -tw -si 0.35) ile sıkıştırıp IMO_<no>.glb kasasına yazar.
 */
export async function processAndStoreShipGlbPipeline(params: {
  imo: string;
  rawGlbBytes: Uint8Array;
  loaMeters: number;
  draftMeters: number;
  sourceEngine?: GlbVaultEntry['sourceEngine'];
}): Promise<{
  finalGlbBytes: Uint8Array;
  measuredLengthMeters: number;
  waterlinePivotY: 0;
  compressionRatio: number;
  vaultEntry: GlbVaultEntry;
}> {
  // 1. Su hattı y = 0 ve gerçek LOA ölçekleme
  const normalized = await normalizeShipGlbWaterlineAndLoa(
    params.rawGlbBytes,
    params.loaMeters,
    params.draftMeters
  );

  // 2. gltfpack (-cc -tw -si 0.35) ağ basitleştirme ve < 3 MB bütçe garantisi
  let { packedGlb } = await compressGlbWithGltfpack(
    normalized.glbBytes,
    GLTFPACK_STANDARD_FLAGS
  );
  if (packedGlb.byteLength >= MAX_GLB_BUDGET_BYTES) {
    const tighter = await compressGlbWithGltfpack(normalized.glbBytes, [
      '-cc',
      '-tw',
      '-si',
      '0.18',
    ]);
    packedGlb = tighter.packedGlb;
  }

  // 3. Yerel OPFS + IndexedDB IMO_<no>.glb kasasına kaydetme
  await saveImoVesselGlbToVault(params.imo, packedGlb);

  const ratio = Number(
    (packedGlb.byteLength / Math.max(1, normalized.glbBytes.byteLength)).toFixed(3)
  );

  const vaultEntry: GlbVaultEntry = {
    imo: params.imo,
    loaMeters: normalized.measuredLengthMeters,
    draftMeters: params.draftMeters,
    waterlinePivotY: 0,
    byteLength: packedGlb.byteLength,
    withinThreeMbBudget: packedGlb.byteLength < MAX_GLB_BUDGET_BYTES,
    compressionFlags: GLTFPACK_STANDARD_FLAGS,
    sourceEngine: params.sourceEngine ?? 'trellis2',
    updatedAtIso: new Date().toISOString(),
  };

  return {
    finalGlbBytes: packedGlb,
    measuredLengthMeters: normalized.measuredLengthMeters,
    waterlinePivotY: 0,
    compressionRatio: ratio,
    vaultEntry,
  };
}

/**
 * Seçilen IMO gemisi için önce IMO_<no>.glb kasasını kontrol eder; yoksa sırasıyla
 * yerel TRELLIS.2 -> Hunyuan3D-2 -> TripoSR uç noktalarını dener ve tam boru hattından geçirir.
 */
export async function checkVaultOrRunPhotoPipeline(params: {
  imo: string;
  photoUrl: string;
  loaMeters: number;
  draftMeters: number;
  preferredEngine?: Photo3DEngineId;
}): Promise<{
  status: 'from_vault' | 'generated_and_stored' | 'awaiting_local_3d_service';
  glbBytes: Uint8Array | null;
  engineUsed: string | null;
}> {
  const existing = await loadImoVesselGlbFromVault(params.imo);
  if (existing) {
    return { status: 'from_vault', glbBytes: existing, engineUsed: 'local_vault' };
  }

  const ordered = [...PHOTO_TO_3D_ENGINES].sort((a, b) =>
    a.id === params.preferredEngine ? -1 : b.id === params.preferredEngine ? 1 : 0
  );

  for (const eng of ordered) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2000);
      const resp = await fetch(eng.defaultLocalEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imo: params.imo, image_url: params.photoUrl }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const ab = await resp.arrayBuffer();
        if (ab.byteLength > 128) {
          const processed = await processAndStoreShipGlbPipeline({
            imo: params.imo,
            rawGlbBytes: new Uint8Array(ab),
            loaMeters: params.loaMeters,
            draftMeters: params.draftMeters,
          });
          return {
            status: 'generated_and_stored',
            glbBytes: processed.finalGlbBytes,
            engineUsed: eng.id,
          };
        }
      }
    } catch {
      // Sıradaki yerel 3B üretim motoruna geç
    }
  }

  return {
    status: 'awaiting_local_3d_service',
    glbBytes: null,
    engineUsed: null,
  };
}
