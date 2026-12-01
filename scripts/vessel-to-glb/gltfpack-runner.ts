import { MAX_GLB_BYTES_LIMIT } from '../../src/contracts/glb';

export const GLTFPACK_STANDARD_FLAGS = ['-cc', '-tw', '-si', '0.35'] as const;

export interface GltfpackCompressionResult {
  compressedBytes: Uint8Array;
  flagsUsed: typeof GLTFPACK_STANDARD_FLAGS;
  withinThreeMbBudget: boolean;
  log: string;
}

async function invokeGltfpackWasm(
  inputBytes: Uint8Array,
  extraFlags: readonly string[]
): Promise<{ packedGlb: Uint8Array; log: string }> {
  const gltfpackMod: any = await import('gltfpack');
  const vfs = new Map<string, Uint8Array>();
  vfs.set('in.glb', inputBytes);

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

  const args = ['-i', 'in.glb', '-o', 'out.glb', ...extraFlags];
  const log = await gltfpackMod.pack(args, iface);
  const out = vfs.get('out.glb');
  if (!out || out.byteLength === 0) {
    throw new Error('gltfpack sıkıştırma çıktısı üretilemedi.');
  }
  return { packedGlb: out, log: String(log || '') };
}

/**
 * Meshoptimizer `gltfpack -cc -tw -si 0.35` sıkıştırma koşucusu ve `< 3 MB` bütçe kapısı.
 */
export async function runGltfpackCompression(
  calibratedGlbBytes: Uint8Array
): Promise<GltfpackCompressionResult> {
  let res = await invokeGltfpackWasm(calibratedGlbBytes, GLTFPACK_STANDARD_FLAGS);

  if (res.packedGlb.byteLength > MAX_GLB_BYTES_LIMIT) {
    res = await invokeGltfpackWasm(calibratedGlbBytes, ['-cc', '-tw', '-si', '0.18']);
  }

  if (res.packedGlb.byteLength > MAX_GLB_BYTES_LIMIT) {
    throw new Error(
      `Sıkıştırılmış .GLB boyutu (${res.packedGlb.byteLength} bayt) 3 MB tavanını aşıyor.`
    );
  }

  return {
    compressedBytes: res.packedGlb,
    flagsUsed: GLTFPACK_STANDARD_FLAGS,
    withinThreeMbBudget: true,
    log: res.log,
  };
}
