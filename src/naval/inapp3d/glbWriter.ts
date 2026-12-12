/**
 * Minimal glTF 2.0 binary (.glb) writer for one textured mesh: positions, normals, UVs, uint32 indices
 * and an embedded JPEG/PNG base-colour texture. No dependencies; runs in the browser and in node.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';

export interface TexturedMeshGlbInput {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  image: { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' };
  name: string;
  extras?: Record<string, unknown>;
}

const align4 = (n: number) => (n + 3) & ~3;

export function writeTexturedMeshGlb(input: TexturedMeshGlbInput): Uint8Array<ArrayBuffer> {
  const { positions, normals, uvs, indices, image } = input;
  const vertexCount = positions.length / 3;
  const parts: Uint8Array[] = [
    new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength),
    new Uint8Array(normals.buffer, normals.byteOffset, normals.byteLength),
    new Uint8Array(uvs.buffer, uvs.byteOffset, uvs.byteLength),
    new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
    image.bytes,
  ];
  const offsets: number[] = [];
  let binLength = 0;
  for (const p of parts) {
    offsets.push(binLength);
    binLength = align4(binLength + p.byteLength);
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      const v = positions[i + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }

  const gltf = {
    asset: { version: '2.0', generator: 'CAELUS in-app photo-to-3D engine' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: input.name }],
    meshes: [
      {
        name: input.name,
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0, mode: 4 },
        ],
      },
    ],
    materials: [
      {
        name: 'vessel-photo',
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          baseColorFactor: [1, 1, 1, 1],
          metallicFactor: 0.05,
          roughnessFactor: 0.68,
        },
        // The photo already carries daylight: a little self-illumination keeps it reading like the photo
        // under dim scene lighting (night map, studio harbour) instead of turning grey.
        emissiveTexture: { index: 0 },
        emissiveFactor: [0.26, 0.26, 0.26],
        doubleSided: true,
      },
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: 4, mimeType: image.mimeType }],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: positions.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: normals.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: uvs.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[3], byteLength: indices.byteLength, target: 34963 },
      { buffer: 0, byteOffset: offsets[4], byteLength: image.bytes.byteLength },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: vertexCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: vertexCount, type: 'VEC2' },
      { bufferView: 3, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
    extras: input.extras ?? {},
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLen = align4(jsonBytes.byteLength);
  const total = 12 + 8 + jsonLen + 8 + binLength;
  const out = new Uint8Array(new ArrayBuffer(total));
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonLen);
  const binStart = 20 + jsonLen;
  dv.setUint32(binStart, binLength, true);
  dv.setUint32(binStart + 4, 0x004e4942, true);
  parts.forEach((p, i) => out.set(p, binStart + 8 + offsets[i]));
  return out;
}

// ---------------------------------------------------------------- PNG (stored deflate) for node/tests

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Uncompressed (stored-deflate) RGB PNG, top row first. Used where no canvas encoder exists. */
export function encodeRgbPngStored(image: RawRgbaImage): Uint8Array<ArrayBuffer> {
  return encodePngStored(image, 3);
}

/** Uncompressed (stored-deflate) RGBA PNG, top row first: keeps the alpha channel (e.g. a ship cutout). */
export function encodeRgbaPngStored(image: RawRgbaImage): Uint8Array<ArrayBuffer> {
  return encodePngStored(image, 4);
}

function encodePngStored(image: RawRgbaImage, channels: 3 | 4): Uint8Array<ArrayBuffer> {
  const { width, height, rgba } = image;
  const rowLen = width * channels + 1;
  const raw = new Uint8Array(rowLen * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowLen] = 0;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = y * rowLen + 1 + x * channels;
      for (let c = 0; c < channels; c++) raw[d + c] = rgba[s + c];
    }
  }
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const zlib = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let p = 2;
  for (let b = 0; b < blocks; b++) {
    const start = b * 65535;
    const len = Math.min(65535, raw.length - start);
    zlib[p++] = b === blocks - 1 ? 1 : 0;
    zlib[p++] = len & 0xff;
    zlib[p++] = len >>> 8;
    zlib[p++] = ~len & 0xff;
    zlib[p++] = (~len >>> 8) & 0xff;
    zlib.set(raw.subarray(start, start + len), p);
    p += len;
  }
  let a = 1, bsum = 0;
  for (let i = 0; i < raw.length; i++) {
    a = (a + raw[i]) % 65521;
    bsum = (bsum + a) % 65521;
  }
  const adler = ((bsum << 16) | a) >>> 0;
  zlib[p++] = adler >>> 24;
  zlib[p++] = (adler >>> 16) & 0xff;
  zlib[p++] = (adler >>> 8) & 0xff;
  zlib[p++] = adler & 0xff;

  const chunks: Array<[string, Uint8Array]> = [];
  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, width);
  idv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  chunks.push(['IHDR', ihdr], ['IDAT', zlib.subarray(0, p)], ['IEND', new Uint8Array(0)]);
  const size = 8 + chunks.reduce((s, [, d]) => s + 12 + d.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(size));
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dv = new DataView(out.buffer);
  let o = 8;
  for (const [type, data] of chunks) {
    dv.setUint32(o, data.byteLength);
    for (let i = 0; i < 4; i++) out[o + 4 + i] = type.charCodeAt(i);
    out.set(data, o + 8);
    dv.setUint32(o + 8 + data.byteLength, crc32(out, o + 4, o + 8 + data.byteLength));
    o += 12 + data.byteLength;
  }
  return out;
}
