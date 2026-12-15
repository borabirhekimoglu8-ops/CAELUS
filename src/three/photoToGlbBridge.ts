import type { GlbVaultEntry } from '../contracts';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';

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
    titleTr: 'TRELLIS.2 (Primary Generation Engine)',
    roleTr: 'High-detail superstructure and catamaran hull topology',
    defaultLocalEndpoint: 'http://127.0.0.1:7860/api/generate_glb',
  },
  {
    id: 'hunyuan3d2',
    titleTr: 'Hunyuan3D-2 (Physically Based Textures)',
    roleTr: 'Textured model synthesis with metallic/matte paint and glass reflections',
    defaultLocalEndpoint: 'http://127.0.0.1:7861/generate',
  },
  {
    id: 'triposr',
    titleTr: 'TripoSR (8 GB GPU Fast Preview)',
    roleTr: 'Sub-minute generation on low-memory local workstations',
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
            throw new Error(`Failed to load gltfpack WASM (${res.status})`);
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
        throw new Error(`Virtual file not found: ${p}`);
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
    throw new Error('gltfpack produced no output.');
  }
  return { packedGlb: packed, log: String(log || '') };
}

/**
 * Ham 3B gemi modelini (CARBON daemon / TRELLIS.2 / Hunyuan3D-2 / TripoSR / yerel GLB çıktısı) önce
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
  const { normalizeShipGlbWaterlineAndLoa, saveImoVesselGlbToVault } = await import('./glbVault');
  const normalized = await normalizeShipGlbWaterlineAndLoa(
    params.rawGlbBytes,
    params.loaMeters,
    params.draftMeters
  );

  // 2. gltfpack (-cc -tw -si 0.35) ağ basitleştirme ve < 3 MB bütçe garantisi
  let packedGlb: Uint8Array = normalized.glbBytes;
  try {
    const packed = await compressGlbWithGltfpack(
      normalized.glbBytes,
      GLTFPACK_STANDARD_FLAGS
    );
    packedGlb = packed.packedGlb;
    if (packedGlb.byteLength >= MAX_GLB_BUDGET_BYTES) {
      const tighter = await compressGlbWithGltfpack(normalized.glbBytes, [
        '-cc',
        '-tw',
        '-si',
        '0.18',
      ]);
      packedGlb = tighter.packedGlb;
    }
  } catch {
    // WASM sıkıştırıcı kısıtlı ortamda başlatılamazsa su hattı normalize edilmiş GLB'yi koru
    packedGlb = normalized.glbBytes;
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

async function tryDaemonGlbForge(params: {
  imo: string;
  loaMeters: number;
  beamMeters?: number;
  draftMeters: number;
  photoUrl?: string;
  daemonOrigin?: string;
}): Promise<{ glbBytes: Uint8Array; engineUsed: string } | null> {
  if (typeof fetch !== 'function') return null;
  const origin = params.daemonOrigin ?? CAELUS_DAEMON_ORIGIN;
  const headers = {
    'Content-Type': 'application/json',
    ...resolveDaemonAuthHeaders(),
  };

  const candidates = [
    {
      endpoint: `${origin}/api/fleet/forge-glb`,
      engine: 'carbon_daemon_forge',
      body: {
        imo: params.imo,
        loa_meters: params.loaMeters,
        beam_meters: params.beamMeters ?? Number((params.loaMeters * 0.22).toFixed(1)),
        draft_meters: params.draftMeters,
        photo_url: params.photoUrl ?? null,
      },
    },
    {
      endpoint: `${origin}/api/v1/plugins/glb-forge/run`,
      engine: 'carbon_wasi_glb_forge',
      body: {
        imo: params.imo,
        loaMeters: params.loaMeters,
        draftMeters: params.draftMeters,
        photoUrl: params.photoUrl ?? null,
      },
    },
  ];

  for (const cand of candidates) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const resp = await fetch(cand.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(cand.body),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('model/gltf-binary') || ct.includes('application/octet-stream')) {
        const ab = await resp.arrayBuffer();
        if (ab.byteLength > 128) {
          return { glbBytes: new Uint8Array(ab), engineUsed: cand.engine };
        }
      } else if (ct.includes('json')) {
        const data = (await resp.json()) as { glb_base64?: string; model_url?: string };
        if (typeof data.glb_base64 === 'string' && data.glb_base64.length > 64) {
          const bin = atob(data.glb_base64);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          return { glbBytes: out, engineUsed: cand.engine };
        }
        if (typeof data.model_url === 'string' && data.model_url.startsWith('/')) {
          const binResp = await fetch(`${origin}${data.model_url}`, {
            headers: resolveDaemonAuthHeaders(),
          });
          if (binResp.ok) {
            const ab = await binResp.arrayBuffer();
            if (ab.byteLength > 128) {
              return { glbBytes: new Uint8Array(ab), engineUsed: cand.engine };
            }
          }
        }
      }
    } catch {
      // Sıradaki daemon uç noktasına geç
    }
  }
  return null;
}

/**
 * Seçilen IMO gemisi için 3 aşamalı 3B köprüsünü çalıştırır:
 *   1) Yerel kasa (`IMO_<no>.glb`) kontrolü (skipVaultLookup=true değilse),
 *   2) Yerel CARBON daemon (`/api/fleet/forge-glb` veya `/api/v1/plugins/glb-forge/run`),
 *   3) İsteğe bağlı manuel yerel GPU servisi (`TRELLIS.2 / Hunyuan3D-2 / TripoSR`),
 *   ve üretilen her ham GLB'yi `processAndStoreShipGlbPipeline` (waterline y=0 + gltfpack) üzerinden geçirir.
 */
export async function checkVaultOrRunPhotoPipeline(params: {
  imo: string;
  photoUrl: string;
  loaMeters: number;
  beamMeters?: number;
  draftMeters: number;
  preferredEngine?: Photo3DEngineId;
  skipVaultLookup?: boolean;
  allowManualLocalGpuProbe?: boolean;
  forceDaemonProbe?: boolean;
  daemonOrigin?: string;
}): Promise<{
  status: 'from_vault' | 'generated_and_stored' | 'awaiting_local_3d_service';
  glbBytes: Uint8Array | null;
  engineUsed: string | null;
}> {
  if (!params.skipVaultLookup) {
    const { loadImoVesselGlbFromVault } = await import('./glbVault');
    const existing = await loadImoVesselGlbFromVault(params.imo);
    if (existing) {
      return { status: 'from_vault', glbBytes: existing, engineUsed: 'local_vault' };
    }
  }

  // 1) CARBON Daemon 3B Forge
  if (params.forceDaemonProbe || carbonDaemonStore.getState().connected) {
    const daemonOut = await tryDaemonGlbForge({
      imo: params.imo,
      loaMeters: params.loaMeters,
      beamMeters: params.beamMeters,
      draftMeters: params.draftMeters,
      photoUrl: params.photoUrl,
      daemonOrigin: params.daemonOrigin,
    });
    if (daemonOut) {
      const processed = await processAndStoreShipGlbPipeline({
        imo: params.imo,
        rawGlbBytes: daemonOut.glbBytes,
        loaMeters: params.loaMeters,
        draftMeters: params.draftMeters,
      });
      return {
        status: 'generated_and_stored',
        glbBytes: processed.finalGlbBytes,
        engineUsed: daemonOut.engineUsed,
      };
    }
  }

  // 2) Opsiyonel Manuel Yerel GPU Servisi (TRELLIS.2 / Hunyuan3D-2 / TripoSR)
  if (params.allowManualLocalGpuProbe) {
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
              sourceEngine: eng.id,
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
  }

  return {
    status: 'awaiting_local_3d_service',
    glbBytes: null,
    engineUsed: null,
  };
}
