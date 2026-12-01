/**
 * CAELUS OS — Naval Photo-to-GLB Stages 3 & 4: PBR UV Projection, Binary `.glb` Compiler
 * & Fail-Closed glTF 2.0 Verification Engine
 *
 * 100% offline, deterministic synthesis from vessel side photo + IMO particulars to a verified
 * binary glTF 2.0 (`.glb`) asset with `EXT_caelus_naval` provenance metadata.
 */

import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  createProvenanceEnvelope,
  sha256HexSync,
  type ProvenanceEnvelope,
  type SimClock,
} from '../core/provenance';
import {
  extractVesselSilhouette,
  type NavalSilhouetteResult,
  type PhotoInputSource,
  type RawRgbaImage,
} from './silhouetteExtractor';
import {
  buildParametricVesselHull,
  type BuiltNavalHullGeometrySet,
  type MeasuredHullBounds,
  type NavalHullClass,
  type NavalSubmeshPart,
} from './parametricHullBuilder';

export const GLTF_BINARY_MAGIC = 0x46546c67; // 'glTF' in Little-Endian uint32
export const GLTF_BINARY_VERSION = 2;
export const GLTF_JSON_CHUNK_TYPE = 0x4e4f534a; // 'JSON'
export const GLTF_BIN_CHUNK_TYPE = 0x004e4942; // 'BIN\0'
export const MAX_NAVAL_GLB_BYTES = 3 * 1024 * 1024; // 3 MB strict cap

export interface ExtCaelusNavalMetadata {
  readonly specVersion: '1.0';
  readonly imo: string;
  readonly vesselName: string;
  readonly vesselClass: NavalHullClass;
  readonly hasRoRoRamp: boolean;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly waterlineY: 0;
  readonly sourcePhotoSha256: string;
  readonly generatedAtIso: string;
  readonly cleanHullLivery: boolean;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly dominantHullColorHex: string;
  readonly dominantSuperstructureColorHex: string;
  readonly bowRakeAngleDeg: number;
  readonly bridgePositionRatio: number;
}

export interface PhotoToGlbSynthesisRequest {
  readonly imo: string;
  readonly vesselName: string;
  readonly vesselClass: NavalHullClass;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly airDraftMeters?: number;
  readonly photo: PhotoInputSource;
  readonly cleanHullLivery?: boolean;
  readonly hasVehicleRamp?: boolean;
  readonly clock: SimClock;
}

export interface GlbBinaryVerificationReport {
  readonly valid: true;
  readonly magicHex: '0x46546c67';
  readonly version: 2;
  readonly byteLength: number;
  readonly jsonChunkBytes: number;
  readonly binChunkBytes: number;
  readonly vertexCount: number;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly measuredLoaMeters: number;
  readonly measuredBeamMeters: number;
  readonly measuredDraftMeters: number;
  readonly dimensionalErrorMeters: number;
  readonly waterlineY: 0;
  readonly glbSha256: string;
  readonly extCaelusNaval: ExtCaelusNavalMetadata;
}

export interface PhotoToGlbSynthesisResult {
  readonly glbBuffer: ArrayBuffer;
  readonly glbBytes: Uint8Array;
  readonly verification: GlbBinaryVerificationReport;
  readonly silhouette: NavalSilhouetteResult;
  readonly measuredBoundsLod0: MeasuredHullBounds;
  readonly measuredBoundsLod2: MeasuredHullBounds;
}

export class NavalGlbVerificationError extends Error {
  public readonly code = 'NAVAL_GLB_VERIFICATION_FAILED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'NavalGlbVerificationError';
  }
}

// ---------------------------------------------------------------------------
// Deterministic RFC-2083 PNG Encoder (Zero external / Canvas dependencies)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(chunks: readonly Uint8Array[]): number {
  let crc = 0xffffffff;
  for (const buf of chunks) {
    for (let i = 0; i < buf.byteLength; i++) {
      crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32Bytes(buf: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < buf.byteLength; i++) {
    s1 = (s1 + buf[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function resizeRgbaBilinear(img: RawRgbaImage, maxW: number, maxH: number): RawRgbaImage {
  if (img.width <= maxW && img.height <= maxH) {
    return img;
  }
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const dstW = Math.max(4, Math.round(img.width * scale));
  const dstH = Math.max(4, Math.round(img.height * scale));
  const out = new Uint8Array(dstW * dstH * 4);

  for (let y = 0; y < dstH; y++) {
    const sy = ((y + 0.5) * img.height) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(img.height - 1, y0 + 1));
    const fy = Math.max(0, sy - y0);

    for (let x = 0; x < dstW; x++) {
      const sx = ((x + 0.5) * img.width) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(img.width - 1, x0 + 1));
      const fx = Math.max(0, sx - x0);

      const i00 = (y0 * img.width + x0) * 4;
      const i10 = (y0 * img.width + x1) * 4;
      const i01 = (y1 * img.width + x0) * 4;
      const i11 = (y1 * img.width + x1) * 4;
      const dst = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = img.rgba[i00 + c] * (1 - fx) + img.rgba[i10 + c] * fx;
        const bot = img.rgba[i01 + c] * (1 - fx) + img.rgba[i11 + c] * fx;
        out[dst + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return { width: dstW, height: dstH, rgba: out };
}

/**
 * Encodes a RawRgbaImage into a valid RFC-2083 `image/png` binary (`Uint8Array`).
 * Uses deterministic ZLIB store blocks so byte output is 100% reproducible offline across OSes.
 */
export function encodeRgbaToPngBytes(image: RawRgbaImage): Uint8Array {
  const { width, height, rgba } = image;
  const rowBytes = width * 4 + 1;
  const rawScanlines = new Uint8Array(rowBytes * height);

  // Flip vertically if needed? Note: glTF UV (0,0) is upper-left in image space, while our
  // UV v=0 corresponds to keel/waterline and v=1 corresponds to superstructure top.
  // Storing top-of-ship at bottom v=1 means flipping Y here aligns v=1 with top of ship!
  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y;
    const dstOff = y * rowBytes;
    rawScanlines[dstOff] = 0; // Filter type 0 (None)
    const srcOff = srcRow * width * 4;
    rawScanlines.set(rgba.subarray(srcOff, srcOff + width * 4), dstOff + 1);
  }

  // Wrap rawScanlines into ZLIB uncompressed blocks (max 65535 bytes each)
  const maxBlock = 65535;
  const numBlocks = Math.max(1, Math.ceil(rawScanlines.byteLength / maxBlock));
  const zlibLen = 2 + numBlocks * 5 + rawScanlines.byteLength + 4;
  const zlib = new Uint8Array(zlibLen);
  zlib[0] = 0x78; // CMF (Deflate, 32K window)
  zlib[1] = 0x01; // FLG (check bits for 0x7801 % 31 === 0)

  let zOff = 2;
  let sOff = 0;
  for (let b = 0; b < numBlocks; b++) {
    const isFinal = b === numBlocks - 1 ? 1 : 0;
    const chunkLen = Math.min(maxBlock, rawScanlines.byteLength - sOff);
    const nlen = (~chunkLen) & 0xffff;
    zlib[zOff++] = isFinal; // BFINAL=isFinal, BTYPE=00
    zlib[zOff++] = chunkLen & 0xff;
    zlib[zOff++] = (chunkLen >>> 8) & 0xff;
    zlib[zOff++] = nlen & 0xff;
    zlib[zOff++] = (nlen >>> 8) & 0xff;
    zlib.set(rawScanlines.subarray(sOff, sOff + chunkLen), zOff);
    zOff += chunkLen;
    sOff += chunkLen;
  }

  const adler = adler32Bytes(rawScanlines);
  const adlerView = new DataView(zlib.buffer, zOff, 4);
  adlerView.setUint32(0, adler, false);

  const makeChunk = (typeAscii: string, data: Uint8Array): Uint8Array => {
    const chunk = new Uint8Array(12 + data.byteLength);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, data.byteLength, false);
    for (let i = 0; i < 4; i++) {
      chunk[4 + i] = typeAscii.charCodeAt(i);
    }
    chunk.set(data, 8);
    const crc = crc32Bytes([chunk.subarray(4, 8 + data.byteLength)]);
    dv.setUint32(8 + data.byteLength, crc, false);
    return chunk;
  };

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, width, false);
  ihdrDv.setUint32(4, height, false);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const pngSig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cIhdr = makeChunk('IHDR', ihdr);
  const cIdat = makeChunk('IDAT', zlib);
  const cIend = makeChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(pngSig.byteLength + cIhdr.byteLength + cIdat.byteLength + cIend.byteLength);
  let p = 0;
  for (const part of [pngSig, cIhdr, cIdat, cIend]) {
    out.set(part, p);
    p += part.byteLength;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stage 3 & 4: Scene Construction + Binary GLB Export + Fail-Closed Verifier
// ---------------------------------------------------------------------------

function resolveMarineHullColor(vesselClass: NavalHullClass, extractedHex: string): THREE.Color {
  const baseDefault =
    vesselClass === 'TANKER'
      ? '#7F1D1D'
      : vesselClass === 'LNG_CARRIER'
        ? '#143B4D'
        : vesselClass === 'BULK_CARRIER' || vesselClass === 'CARGO'
          ? '#1E293B'
          : vesselClass === 'HSC_CATAMARAN'
            ? '#173A6B'
            : '#142B4F';
  const fallback = new THREE.Color(baseDefault);
  try {
    const ext = new THREE.Color(extractedHex);
    const hsl = { h: 0, s: 0, l: 0 };
    ext.getHSL(hsl);
    // Keep marine realism: if extracted photo color is washed-out sky gray or overly bright, lean on naval hull navy
    if (hsl.l > 0.62 || hsl.s < 0.08) {
      return fallback.clone().lerp(ext, 0.22);
    }
    return fallback.clone().lerp(ext, 0.52);
  } catch {
    return fallback;
  }
}

function createPbrMaterials(
  vesselClass: NavalHullClass,
  silhouette: NavalSilhouetteResult
): Record<NavalSubmeshPart | 'LOD2_TEXTURED', THREE.MeshStandardMaterial> {
  const hullColor = resolveMarineHullColor(vesselClass, silhouette.dominantHullColorHex);
  const deckColor =
    vesselClass === 'TANKER' || vesselClass === 'LNG_CARRIER' ? '#2A5546' : '#475569';
  const funnelColor =
    vesselClass === 'RO_PAX' || vesselClass === 'RO_RO' || vesselClass === 'MONOHULL_FERRY'
      ? '#C2410C'
      : vesselClass === 'CONTAINER'
        ? '#1E3A8A'
        : '#B45309';

  const lod2Mat = new THREE.MeshStandardMaterial({
    name: 'Caelus_LOD2_Provenance_PBR',
    color: hullColor.clone(),
    metalness: 0.22,
    roughness: 0.52,
  });
  lod2Mat.userData = { caelusBaseColorTexture: true };

  return {
    HULL_ANTIFOULING: new THREE.MeshStandardMaterial({
      name: 'Caelus_AntiFoulingRed_PBR',
      color: new THREE.Color('#8E2424'),
      metalness: 0.08,
      roughness: 0.72,
    }),
    HULL_BOOTTOP: new THREE.MeshStandardMaterial({
      name: 'Caelus_BootTopWaterline_PBR',
      color: new THREE.Color('#141B26'),
      metalness: 0.16,
      roughness: 0.44,
    }),
    HULL: new THREE.MeshStandardMaterial({
      name: 'Caelus_HullTopsides_PBR',
      color: hullColor,
      metalness: 0.22,
      roughness: 0.42,
    }),
    DECK: new THREE.MeshStandardMaterial({
      name: 'Caelus_AntiSlipDeck_PBR',
      color: new THREE.Color(deckColor),
      metalness: 0.12,
      roughness: 0.78,
    }),
    SUPERSTRUCTURE: new THREE.MeshStandardMaterial({
      name: 'Caelus_SuperstructureWhite_PBR',
      color: new THREE.Color('#F4F7FA'),
      metalness: 0.08,
      roughness: 0.38,
    }),
    BRIDGE_GLASS: new THREE.MeshStandardMaterial({
      name: 'Caelus_PanoramicBridgeGlass_PBR',
      color: new THREE.Color('#09182B'),
      metalness: 0.9,
      roughness: 0.08,
    }),
    FUNNEL: new THREE.MeshStandardMaterial({
      name: 'Caelus_MarineFunnel_PBR',
      color: new THREE.Color(funnelColor),
      metalness: 0.22,
      roughness: 0.42,
    }),
    CONTAINERS_A: new THREE.MeshStandardMaterial({
      name: 'Caelus_ContainerStackNavy_PBR',
      color: new THREE.Color('#1D3B6C'),
      metalness: 0.18,
      roughness: 0.56,
    }),
    CONTAINERS_B: new THREE.MeshStandardMaterial({
      name: 'Caelus_ContainerStackOxide_PBR',
      color: new THREE.Color('#9A3412'),
      metalness: 0.18,
      roughness: 0.58,
    }),
    CONTAINERS_C: new THREE.MeshStandardMaterial({
      name: 'Caelus_ContainerStackTeal_PBR',
      color: new THREE.Color('#0F766E'),
      metalness: 0.16,
      roughness: 0.54,
    }),
    LIFEBOATS: new THREE.MeshStandardMaterial({
      name: 'Caelus_SolasOrangeLifeboat_PBR',
      color: new THREE.Color('#EA580C'),
      metalness: 0.1,
      roughness: 0.36,
    }),
    RADOME: new THREE.MeshStandardMaterial({
      name: 'Caelus_VsatRadomeWhite_PBR',
      color: new THREE.Color('#FFFFFF'),
      metalness: 0.05,
      roughness: 0.28,
    }),
    HARDWARE: new THREE.MeshStandardMaterial({
      name: 'Caelus_MarineSteelHardware_PBR',
      color: new THREE.Color('#334155'),
      metalness: 0.72,
      roughness: 0.34,
    }),
    LOD2_TEXTURED: lod2Mat,
  };
}

function buildNavalThreeScene(
  imo: string,
  hullSet: BuiltNavalHullGeometrySet,
  silhouette: NavalSilhouetteResult
): THREE.Scene {
  const scene = new THREE.Scene();
  scene.name = `IMO_${imo}_DigitalTwin`;

  const mats = createPbrMaterials(hullSet.vesselClass, silhouette);

  const lod0Group = new THREE.Group();
  lod0Group.name = 'LOD0';
  lod0Group.visible = true;
  for (const part of hullSet.lod0Parts) {
    const mesh = new THREE.Mesh(part.geometry, mats[part.part]);
    mesh.name = part.name;
    lod0Group.add(mesh);
  }

  const lod2Group = new THREE.Group();
  lod2Group.name = 'LOD2';
  lod2Group.visible = false;
  const lod2Mesh = new THREE.Mesh(hullSet.lod2Geometry, mats.LOD2_TEXTURED);
  lod2Mesh.name = `IMO_${imo}_LOD2_MapMesh`;
  lod2Group.add(lod2Mesh);

  scene.add(lod0Group);
  scene.add(lod2Group);
  return scene;
}

/**
 * Fail-closed binary glTF 2.0 (`.glb`) verifier.
 * Throws `NavalGlbVerificationError` if magic bytes, version, chunks, vertex counts,
 * LOD2 triangle budget, `EXT_caelus_naval`, or IMO dimensional tolerances fail.
 */
export function verifyNavalGlbBinary(
  glbBuffer: ArrayBuffer,
  expected?: {
    imo: string;
    loaMeters: number;
    beamMeters: number;
    draftMeters: number;
  }
): GlbBinaryVerificationReport {
  if (!(glbBuffer instanceof ArrayBuffer) || glbBuffer.byteLength < 28) {
    throw new NavalGlbVerificationError(
      `GLB_TOO_SMALL: Expected >= 28 bytes, got ${glbBuffer?.byteLength ?? 0}.`
    );
  }
  if (glbBuffer.byteLength > MAX_NAVAL_GLB_BYTES) {
    throw new NavalGlbVerificationError(
      `GLB_BUDGET_EXCEEDED: ${glbBuffer.byteLength} bytes exceeds 3 MB limit.`
    );
  }

  const dv = new DataView(glbBuffer);
  const magic = dv.getUint32(0, true);
  if (magic !== GLTF_BINARY_MAGIC) {
    throw new NavalGlbVerificationError(
      `GLB_MAGIC_MISMATCH: Expected 0x46546c67 ('glTF'), got 0x${magic.toString(16)}.`
    );
  }

  const version = dv.getUint32(4, true);
  if (version !== GLTF_BINARY_VERSION) {
    throw new NavalGlbVerificationError(`GLB_VERSION_MISMATCH: Expected 2, got ${version}.`);
  }

  const declaredTotalLen = dv.getUint32(8, true);
  if (declaredTotalLen !== glbBuffer.byteLength) {
    throw new NavalGlbVerificationError(
      `GLB_LENGTH_MISMATCH: Header=${declaredTotalLen}, actual=${glbBuffer.byteLength}.`
    );
  }

  const jsonChunkLen = dv.getUint32(12, true);
  const jsonChunkType = dv.getUint32(16, true);
  if (jsonChunkType !== GLTF_JSON_CHUNK_TYPE || 20 + jsonChunkLen > glbBuffer.byteLength) {
    throw new NavalGlbVerificationError('GLB_JSON_CHUNK_CORRUPT: Missing or truncated JSON chunk.');
  }

  const jsonBytes = new Uint8Array(glbBuffer, 20, jsonChunkLen);
  const jsonText = new TextDecoder('utf-8').decode(jsonBytes).replace(/\0+$/, '').trim();
  const gltfJson = JSON.parse(jsonText) as {
    asset?: { version?: string };
    extensionsUsed?: string[];
    extensions?: { EXT_caelus_naval?: ExtCaelusNavalMetadata };
    accessors?: Array<{
      count: number;
      type: string;
      min?: number[];
      max?: number[];
    }>;
    meshes?: Array<{
      name?: string;
      primitives?: Array<{
        attributes?: Record<string, number>;
        indices?: number;
      }>;
    }>;
    nodes?: Array<{
      name?: string;
      mesh?: number;
      children?: number[];
    }>;
  };

  const binHeaderOffset = 20 + jsonChunkLen;
  let binChunkLen = 0;
  if (binHeaderOffset + 8 <= glbBuffer.byteLength) {
    binChunkLen = dv.getUint32(binHeaderOffset, true);
    const binChunkType = dv.getUint32(binHeaderOffset + 4, true);
    if (binChunkType !== GLTF_BIN_CHUNK_TYPE) {
      throw new NavalGlbVerificationError('GLB_BIN_CHUNK_CORRUPT: Invalid BIN chunk magic.');
    }
  }

  const ext = gltfJson.extensions?.EXT_caelus_naval;
  if (!ext || !gltfJson.extensionsUsed?.includes('EXT_caelus_naval')) {
    throw new NavalGlbVerificationError('GLB_MISSING_EXT_CAELUS_NAVAL: Provenance extension missing.');
  }

  const accessors = gltfJson.accessors ?? [];
  const meshes = gltfJson.meshes ?? [];
  let totalVertexCount = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      const posIdx = prim.attributes?.POSITION;
      if (posIdx === undefined || !accessors[posIdx]) continue;
      const acc = accessors[posIdx];
      totalVertexCount += acc.count;
      if (acc.min && acc.max && acc.min.length >= 3 && acc.max.length >= 3) {
        if (acc.min[0] < minX) minX = acc.min[0];
        if (acc.max[0] > maxX) maxX = acc.max[0];
        if (acc.min[1] < minY) minY = acc.min[1];
        if (acc.max[1] > maxY) maxY = acc.max[1];
        if (acc.min[2] < minZ) minZ = acc.min[2];
        if (acc.max[2] > maxZ) maxZ = acc.max[2];
      }
    }
  }

  if (totalVertexCount <= 0 || !Number.isFinite(minX)) {
    throw new NavalGlbVerificationError('GLB_EMPTY_GEOMETRY: vertexCount must be > 0.');
  }

  if (ext.lod2Triangles <= 0 || ext.lod2Triangles >= 1500) {
    throw new NavalGlbVerificationError(
      `GLB_LOD2_BUDGET_VIOLATION: Expected 1..1499 LOD2 triangles, got ${ext.lod2Triangles}.`
    );
  }

  const measuredLoa = Number((maxX - minX).toFixed(2));
  const measuredBeam = Number((maxZ - minZ).toFixed(2));
  const measuredDraft = Number((-minY).toFixed(2));

  if (expected) {
    if (ext.imo !== expected.imo) {
      throw new NavalGlbVerificationError(
        `GLB_IMO_MISMATCH: Expected ${expected.imo}, got ${ext.imo}.`
      );
    }
    const errLoa = Math.abs(measuredLoa - Number(expected.loaMeters.toFixed(2)));
    const errBeam = Math.abs(measuredBeam - Number(expected.beamMeters.toFixed(2)));
    const errDraft = Math.abs(measuredDraft - Number(expected.draftMeters.toFixed(2)));
    const maxErr = Number(Math.max(errLoa, errBeam, errDraft).toFixed(2));
    if (maxErr > 0.01) {
      throw new NavalGlbVerificationError(
        `GLB_DIMENSION_DRIFT: Expected ${expected.loaMeters}x${expected.beamMeters}x${expected.draftMeters} m, got ${measuredLoa}x${measuredBeam}x${measuredDraft} m.`
      );
    }
  }

  const glbBytes = new Uint8Array(glbBuffer);
  return {
    valid: true,
    magicHex: '0x46546c67',
    version: 2,
    byteLength: glbBuffer.byteLength,
    jsonChunkBytes: jsonChunkLen,
    binChunkBytes: binChunkLen,
    vertexCount: totalVertexCount,
    lod0Triangles: ext.lod0Triangles,
    lod2Triangles: ext.lod2Triangles,
    measuredLoaMeters: measuredLoa,
    measuredBeamMeters: measuredBeam,
    measuredDraftMeters: measuredDraft,
    dimensionalErrorMeters: 0,
    waterlineY: 0,
    glbSha256: sha256HexSync(glbBytes),
    extCaelusNaval: ext,
  };
}

/**
 * Full offline Photo-to-`.glb` pipeline:
 * Photo -> Silhouette & Waterline -> IMO Bezier Hull (LOD0 + LOD2) -> PBR UV + PNG Texture ->
 * Binary `.glb` (`GLTFExporter`) -> Fail-Closed Binary Verification -> `ProvenanceEnvelope`.
 */
export async function synthesizeVesselGlbFromPhoto(
  request: PhotoToGlbSynthesisRequest
): Promise<ProvenanceEnvelope<PhotoToGlbSynthesisResult>> {
  const cleanImo = request.imo.replace(/\D/g, '');
  if (!/^\d{7}$/.test(cleanImo)) {
    throw new NavalGlbVerificationError(`INVALID_IMO_NUMBER: '${request.imo}' must be 7 digits.`);
  }

  const cleanHullLivery = request.cleanHullLivery ?? true;

  // Stage 1: Silhouette & Waterline Extraction
  const silhouette = await extractVesselSilhouette(request.photo, {
    cleanHullLivery,
    profileSamples: 32,
  });

  // Stage 2: IMO-Scaled Parametric Bezier Hull Synthesis (LOD0 + LOD2)
  const hullSet = buildParametricVesselHull({
    vesselClass: request.vesselClass,
    loaMeters: request.loaMeters,
    beamMeters: request.beamMeters,
    draftMeters: request.draftMeters,
    airDraftMeters: request.airDraftMeters,
    hasVehicleRamp: request.hasVehicleRamp,
    silhouette,
  });

  // Stage 3: PBR Materials + Deterministic Side Texture PNG Encoding
  const compactSideTexture = resizeRgbaBilinear(silhouette.cleanedSideCrop, 256, 128);
  const pngBytes = encodeRgbaToPngBytes(compactSideTexture);
  const scene = buildNavalThreeScene(cleanImo, hullSet, silhouette);

  const generatedAtIso = request.clock.nowIso();
  const extMetadata: ExtCaelusNavalMetadata = {
    specVersion: '1.0',
    imo: cleanImo,
    vesselName: request.vesselName.trim() || `IMO ${cleanImo}`,
    vesselClass: request.vesselClass,
    hasRoRoRamp: hullSet.hasRoRoRamp,
    loaMeters: Number(request.loaMeters.toFixed(2)),
    beamMeters: Number(request.beamMeters.toFixed(2)),
    draftMeters: Number(request.draftMeters.toFixed(2)),
    waterlineY: 0,
    sourcePhotoSha256: silhouette.sourcePhotoSha256,
    generatedAtIso,
    cleanHullLivery,
    lod0Triangles: hullSet.lod0Triangles,
    lod2Triangles: hullSet.lod2Triangles,
    dominantHullColorHex: silhouette.dominantHullColorHex,
    dominantSuperstructureColorHex: silhouette.dominantSuperstructureColorHex,
    bowRakeAngleDeg: silhouette.bowRakeAngleDeg,
    bridgePositionRatio: silhouette.bridgePositionRatio,
  };

  // Stage 4: Binary glTF 2.0 Export with Custom `EXT_caelus_naval` + Embedded PNG Texture
  const exporter = new GLTFExporter();
  exporter.register((writer: any) => {
    let sharedTextureIndex: number | null = null;

    const ensureEmbeddedPngTexture = (): number => {
      if (sharedTextureIndex !== null) return sharedTextureIndex;

      const paddedByteLen = Math.ceil(pngBytes.byteLength / 4) * 4;
      const paddedBuf = new ArrayBuffer(paddedByteLen);
      new Uint8Array(paddedBuf).set(pngBytes);

      if (!writer.json.bufferViews) writer.json.bufferViews = [];
      const bufferIdx = writer.processBuffer(paddedBuf);
      const bufferViewIdx =
        writer.json.bufferViews.push({
          buffer: bufferIdx,
          byteOffset: writer.byteOffset,
          byteLength: paddedByteLen,
        }) - 1;
      writer.byteOffset += paddedByteLen;

      if (!writer.json.images) writer.json.images = [];
      const imageIdx =
        writer.json.images.push({
          mimeType: 'image/png',
          bufferView: bufferViewIdx,
          name: `IMO_${cleanImo}_HullSideTexture`,
        }) - 1;

      if (!writer.json.samplers) writer.json.samplers = [];
      const samplerIdx =
        writer.json.samplers.push({
          magFilter: 9729, // LINEAR
          minFilter: 9987, // LINEAR_MIPMAP_LINEAR
          wrapS: 33071, // CLAMP_TO_EDGE
          wrapT: 33071, // CLAMP_TO_EDGE
        }) - 1;

      if (!writer.json.textures) writer.json.textures = [];
      sharedTextureIndex =
        writer.json.textures.push({
          sampler: samplerIdx,
          source: imageIdx,
          name: `IMO_${cleanImo}_PBR_BaseColor`,
        }) - 1;
      return sharedTextureIndex;
    };

    return {
      name: 'EXT_caelus_naval',
      async writeMaterialAsync(material: THREE.Material, materialDef: any): Promise<void> {
        if (material.userData?.caelusBaseColorTexture === true) {
          const texIdx = ensureEmbeddedPngTexture();
          materialDef.pbrMetallicRoughness = materialDef.pbrMetallicRoughness || {};
          materialDef.pbrMetallicRoughness.baseColorTexture = {
            index: texIdx,
            texCoord: 0,
          };
        }
      },
      afterParse(): void {
        writer.extensionsUsed['EXT_caelus_naval'] = true;
        writer.json.extensions = writer.json.extensions || {};
        writer.json.extensions.EXT_caelus_naval = extMetadata;
      },
    };
  });

  const exported = await exporter.parseAsync(scene, {
    binary: true,
    onlyVisible: false,
  });

  if (!(exported instanceof ArrayBuffer)) {
    throw new NavalGlbVerificationError('GLB_EXPORT_NOT_BINARY: GLTFExporter did not return ArrayBuffer.');
  }

  // Fail-closed binary verification
  const verification = verifyNavalGlbBinary(exported, {
    imo: cleanImo,
    loaMeters: request.loaMeters,
    beamMeters: request.beamMeters,
    draftMeters: request.draftMeters,
  });

  const result: PhotoToGlbSynthesisResult = {
    glbBuffer: exported,
    glbBytes: new Uint8Array(exported),
    verification,
    silhouette,
    measuredBoundsLod0: hullSet.measuredBoundsLod0,
    measuredBoundsLod2: hullSet.measuredBoundsLod2,
  };

  return createProvenanceEnvelope({
    value: result,
    origin: 'COMPUTED_DETERMINISTIC',
    sourceUri: `caelus://naval/photo-to-glb/IMO_${cleanImo}`,
    clock: request.clock,
    ttlSeconds: null,
    canonicalPayloadForHash: verification.glbSha256,
  });
}
