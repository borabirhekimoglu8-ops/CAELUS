/**
 * Minimal glTF 2.0 binary writer for multi-part models: one node + mesh per part, per-vertex colours,
 * a small set of PBR materials and optional node translation (pivots for animated parts such as the
 * radar scanner). Colours are measured from the photo and stored per vertex; parts with UVs can also
 * wear a texture (the livery photo).
 */

export interface GlbMaterialSpec {
  name: string;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive?: [number, number, number];
  doubleSided?: boolean;
  /** Index into `images`: base colour texture (multiplied with the vertex colour). */
  texture?: number;
  /** Texture pixels with less alpha than this are holes. */
  alphaCutoff?: number;
}

export interface GlbPartSpec {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB, 3 floats per vertex. */
  colors: Float32Array;
  indices: Uint32Array;
  /** Texture coordinates, 2 floats per vertex (only for textured materials). */
  uvs?: Float32Array;
  material: number;
  translation?: [number, number, number];
  extras?: Record<string, unknown>;
}

const pad4 = (n: number) => (n + 3) & ~3;

export function writeMultiPartGlb(input: {
  name: string;
  parts: GlbPartSpec[];
  materials: GlbMaterialSpec[];
  images?: { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png'; repeat?: boolean }[];
  extras?: Record<string, unknown>;
}): Uint8Array<ArrayBuffer> {
  const parts = input.parts.filter((p) => p.indices.length > 0 && p.positions.length > 0);
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const addView = (bytes: Uint8Array, target?: number) => {
    const start = offset;
    chunks.push(bytes);
    const padded = pad4(bytes.byteLength);
    if (padded > bytes.byteLength) chunks.push(new Uint8Array(padded - bytes.byteLength));
    offset += padded;
    bufferViews.push({ buffer: 0, byteOffset: start, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    return bufferViews.length - 1;
  };
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [{ name: input.name, children: [] as number[] }];
  for (const p of parts) {
    const count = p.positions.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.positions.length; i += 3) {
      for (let c = 0; c < 3; c++) {
        const v = p.positions[i + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
    const vPos = addView(new Uint8Array(p.positions.buffer, p.positions.byteOffset, p.positions.byteLength), 34962);
    accessors.push({ bufferView: vPos, componentType: 5126, count, type: 'VEC3', min, max });
    const aPos = accessors.length - 1;
    const vNrm = addView(new Uint8Array(p.normals.buffer, p.normals.byteOffset, p.normals.byteLength), 34962);
    accessors.push({ bufferView: vNrm, componentType: 5126, count, type: 'VEC3' });
    const aNrm = accessors.length - 1;
    const vCol = addView(new Uint8Array(p.colors.buffer, p.colors.byteOffset, p.colors.byteLength), 34962);
    accessors.push({ bufferView: vCol, componentType: 5126, count, type: 'VEC3' });
    const aCol = accessors.length - 1;
    const vIdx = addView(new Uint8Array(p.indices.buffer, p.indices.byteOffset, p.indices.byteLength), 34963);
    accessors.push({ bufferView: vIdx, componentType: 5125, count: p.indices.length, type: 'SCALAR' });
    const aIdx = accessors.length - 1;
    const attributes: Record<string, number> = { POSITION: aPos, NORMAL: aNrm, COLOR_0: aCol };
    if (p.uvs && p.uvs.length === count * 2) {
      const vUv = addView(new Uint8Array(p.uvs.buffer, p.uvs.byteOffset, p.uvs.byteLength), 34962);
      accessors.push({ bufferView: vUv, componentType: 5126, count, type: 'VEC2' });
      attributes.TEXCOORD_0 = accessors.length - 1;
    }
    meshes.push({
      name: p.name,
      primitives: [{ attributes, indices: aIdx, material: p.material, mode: 4 }],
    });
    const node: Record<string, unknown> = { name: p.name, mesh: meshes.length - 1 };
    if (p.translation) node.translation = p.translation;
    if (p.extras) node.extras = p.extras;
    nodes.push(node);
    (nodes[0].children as number[]).push(nodes.length - 1);
  }
  const images = (input.images ?? []).map((img) => ({ bufferView: addView(img.bytes), mimeType: img.mimeType }));
  const gltf = {
    asset: { version: '2.0', generator: 'CAELUS digital twin engine' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    meshes,
    materials: input.materials.map((m) => ({
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: m.baseColor,
        metallicFactor: m.metallic,
        roughnessFactor: m.roughness,
        ...(m.texture !== undefined && m.texture < images.length ? { baseColorTexture: { index: m.texture } } : {}),
      },
      ...(m.emissive ? { emissiveFactor: m.emissive } : {}),
      doubleSided: m.doubleSided ?? false,
      ...(m.alphaCutoff !== undefined ? { alphaMode: 'MASK', alphaCutoff: m.alphaCutoff } : {}),
    })),
    ...(images.length
      ? {
          images,
          textures: images.map((_, i) => ({ source: i, sampler: input.images?.[i].repeat ? 1 : 0 })),
          samplers: [
            { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 },
            ...(input.images?.some((i) => i.repeat) ? [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] : []),
          ],
        }
      : {}),
    buffers: [{ byteLength: offset }],
    bufferViews,
    accessors,
    extras: input.extras ?? {},
  };
  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLen = pad4(json.byteLength);
  const total = 12 + 8 + jsonLen + 8 + offset;
  const out = new Uint8Array(new ArrayBuffer(total));
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  for (let i = json.byteLength; i < jsonLen; i++) out[20 + i] = 0x20;
  let o = 20 + jsonLen;
  dv.setUint32(o, offset, true);
  dv.setUint32(o + 4, 0x004e4942, true);
  o += 8;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}
