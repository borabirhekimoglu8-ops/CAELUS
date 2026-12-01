/**
 * CAELUS OS — Naval Photo-to-GLB Stage 1: Offline Vessel Silhouette & Waterline Extractor
 *
 * 100% offline, deterministic computer-vision pipeline operating on Canvas 2D / OffscreenCanvas
 * or raw RGBA pixel buffers. Separates vessel silhouette from sky and sea backgrounds, extracts
 * waterline elevation, 32-station superstructure profile, stem bow rake angle, bridge position,
 * dominant marine paint colors, and optional livery lettering suppression (`cleanHullLivery`).
 */

import { sha256HexSync } from '../core/provenance';

export interface RawRgbaImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}

export type PhotoInputSource =
  | RawRgbaImage
  | ImageData
  | Uint8Array
  | ArrayBuffer
  | Blob;

export interface SilhouetteExtractionOptions {
  /** Suppresses high-contrast mid-hull operator lettering/logos into clean corporate hull paint */
  readonly cleanHullLivery?: boolean;
  /** Number of longitudinal superstructure stations (default: 32) */
  readonly profileSamples?: number;
  /** Explicit bow orientation override; if omitted, inferred deterministically from stem rake */
  readonly bowOrientation?: 'RIGHT' | 'LEFT' | 'AUTO';
}

export interface NavalSilhouetteResult {
  readonly width: number;
  readonly height: number;
  /** Normalized vertical waterline coordinate in [0..1] from top of image */
  readonly waterlineY: number;
  /** Pixel row of the detected waterline */
  readonly waterlinePx: number;
  /** Ratio of main hull freeboard band to total vessel height above waterline */
  readonly hullHeightRatio: number;
  /** 32-point normalized elevation curve [0..1] ordered strictly from STERN (0) to BOW (31) */
  readonly superstructureProfile: readonly number[];
  /** Detected bow stem rake angle in degrees from vertical (typical range 18°..62°) */
  readonly bowRakeAngleDeg: number;
  /** Normalized longitudinal bridge position in [0..1] from STERN (0) to BOW (1) */
  readonly bridgePositionRatio: number;
  /** Dominant hull side color (#RRGGBB) */
  readonly dominantHullColorHex: string;
  /** Dominant superstructure color (#RRGGBB) */
  readonly dominantSuperstructureColorHex: string;
  /** Cropped, background-cleaned, bow-right normalized RGBA side texture */
  readonly cleanedSideCrop: RawRgbaImage;
  readonly cleanHullLiveryApplied: boolean;
  readonly foregroundCoverageRatio: number;
  readonly sourcePhotoSha256: string;
  readonly segmentationProviderId: string;
}

/**
 * Pluggable local segmentation contract so a local `caelus_daemon` ONNX Runtime
 * semantic segmenter can be attached without changing downstream hull/GLB code.
 */
export interface INavalSegmentationProvider {
  readonly providerId: string;
  /** Returns a binary mask of length `width * height` (`1` = vessel foreground, `0` = sky/sea) */
  segmentVesselMask(image: RawRgbaImage): Promise<Uint8Array>;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

function colorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + (dr * dr + dg * dg + db * db) * 0.25;
}

function medianOfSorted(arr: number[]): number {
  if (arr.length === 0) return 0;
  arr.sort((a, b) => a - b);
  const mid = arr.length >> 1;
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) * 0.5;
}

/**
 * Default deterministic Canvas/RGBA sky-and-sea background separator.
 * Models sky chromatic gradient from upper border rows and sea chromatic distribution
 * from lower border rows, followed by horizontal morphological hole closing.
 */
export class CanvasHeuristicSegmentationProvider implements INavalSegmentationProvider {
  public readonly providerId = 'caelus-canvas2d-sky-sea-v1';

  public async segmentVesselMask(image: RawRgbaImage): Promise<Uint8Array> {
    const { width, height, rgba } = image;
    const mask = new Uint8Array(width * height);
    if (width < 4 || height < 4) {
      mask.fill(1);
      return mask;
    }

    const skyBandRows = Math.max(1, Math.min(8, Math.floor(height * 0.08)));
    const seaBandRows = Math.max(1, Math.min(8, Math.floor(height * 0.1)));

    let skyR = 0;
    let skyG = 0;
    let skyB = 0;
    let skyCount = 0;
    for (let y = 0; y < skyBandRows; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (rgba[idx + 3] < 20) continue;
        skyR += rgba[idx];
        skyG += rgba[idx + 1];
        skyB += rgba[idx + 2];
        skyCount++;
      }
    }
    if (skyCount > 0) {
      skyR /= skyCount;
      skyG /= skyCount;
      skyB /= skyCount;
    } else {
      skyR = 185;
      skyG = 212;
      skyB = 238;
    }

    let seaR = 0;
    let seaG = 0;
    let seaB = 0;
    let seaCount = 0;
    for (let y = height - seaBandRows; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (rgba[idx + 3] < 20) continue;
        seaR += rgba[idx];
        seaG += rgba[idx + 1];
        seaB += rgba[idx + 2];
        seaCount++;
      }
    }
    if (seaCount > 0) {
      seaR /= seaCount;
      seaG /= seaCount;
      seaB /= seaCount;
    } else {
      seaR = 26;
      seaG = 82;
      seaB = 128;
    }

    // Adaptive variance thresholds for sky & sea bands
    let skyVar = 0;
    for (let y = 0; y < skyBandRows; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        skyVar += colorDistSq(rgba[idx], rgba[idx + 1], rgba[idx + 2], skyR, skyG, skyB);
      }
    }
    skyVar = skyCount > 0 ? skyVar / skyCount : 400;
    const skyThresh = Math.max(520, Math.min(3600, skyVar * 3.4 + 480));

    let seaVar = 0;
    for (let y = height - seaBandRows; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        seaVar += colorDistSq(rgba[idx], rgba[idx + 1], rgba[idx + 2], seaR, seaG, seaB);
      }
    }
    seaVar = seaCount > 0 ? seaVar / seaCount : 450;
    const seaThresh = Math.max(520, Math.min(3800, seaVar * 3.4 + 500));

    for (let y = 0; y < height; y++) {
      const vNorm = y / Math.max(1, height - 1);
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const idx = p * 4;
        const a = rgba[idx + 3];
        if (a < 32) {
          mask[p] = 0;
          continue;
        }
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];

        const dSky = colorDistSq(r, g, b, skyR, skyG, skyB);
        const dSea = colorDistSq(r, g, b, seaR, seaG, seaB);

        const isSkyRegion = vNorm < 0.78 && dSky <= skyThresh;
        const isSeaRegion = vNorm > 0.42 && dSea <= seaThresh;

        mask[p] = isSkyRegion || isSeaRegion ? 0 : 1;
      }
    }

    // Morphological horizontal closing (radius 2) to bridge dark windows / hull markings
    const closed = new Uint8Array(mask.length);
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        if (mask[rowOff + x] === 1) {
          closed[rowOff + x] = 1;
          continue;
        }
        let leftHit = false;
        let rightHit = false;
        for (let dx = 1; dx <= 3; dx++) {
          if (x - dx >= 0 && mask[rowOff + x - dx] === 1) leftHit = true;
          if (x + dx < width && mask[rowOff + x + dx] === 1) rightHit = true;
        }
        closed[rowOff + x] = leftHit && rightHit ? 1 : 0;
      }
    }

    // Fallback safety: if an all-uniform image left mask nearly empty, mark central vessel band
    let fgCount = 0;
    for (let i = 0; i < closed.length; i++) fgCount += closed[i];
    if (fgCount < Math.max(8, Math.floor(width * height * 0.02))) {
      const y0 = Math.floor(height * 0.32);
      const y1 = Math.floor(height * 0.76);
      const x0 = Math.floor(width * 0.08);
      const x1 = Math.floor(width * 0.92);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          closed[y * width + x] = 1;
        }
      }
    }

    return closed;
  }
}

let activeSegmentationProvider: INavalSegmentationProvider =
  new CanvasHeuristicSegmentationProvider();

export function registerNavalSegmentationProvider(provider: INavalSegmentationProvider): void {
  activeSegmentationProvider = provider;
}

export function getNavalSegmentationProvider(): INavalSegmentationProvider {
  return activeSegmentationProvider;
}

/**
 * Pure-TS PNG / browser Canvas rasterizer so `PhotoInputSource` decodes deterministically
 * offline in both browser OffscreenCanvas and headless Node/Vitest environments.
 */
async function decodePngBytesOffline(bytes: Uint8Array): Promise<RawRgbaImage> {
  // Check PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength < 33 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    throw new Error('UNSUPPORTED_IMAGE_BINARY: Expected valid PNG bytes or RawRgbaImage.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatChunks: Uint8Array[] = [];

  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const dataStart = offset + 8;
    if (dataStart + length > bytes.byteLength) break;

    if (type === 'IHDR') {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(bytes.subarray(dataStart, dataStart + length));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataStart + length + 4; // +4 CRC
  }

  if (width <= 0 || height <= 0 || bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(
      `UNSUPPORTED_PNG_FORMAT: width=${width} height=${height} bitDepth=${bitDepth} colorType=${colorType}`
    );
  }

  let totalIdat = 0;
  for (const c of idatChunks) totalIdat += c.byteLength;
  const compressed = new Uint8Array(totalIdat);
  let pos = 0;
  for (const c of idatChunks) {
    compressed.set(c, pos);
    pos += c.byteLength;
  }

  const decompressed = await inflateZlibBytes(compressed);
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);

  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
  };

  const recon = new Uint8Array(height * stride);
  let srcOff = 0;
  for (let y = 0; y < height; y++) {
    const filterType = decompressed[srcOff++];
    const rowStart = y * stride;
    for (let i = 0; i < stride; i++) {
      const raw = decompressed[srcOff++];
      const a = i >= channels ? recon[rowStart + i - channels] : 0;
      const b = y > 0 ? recon[rowStart - stride + i] : 0;
      const c = y > 0 && i >= channels ? recon[rowStart - stride + i - channels] : 0;
      let val = raw;
      if (filterType === 1) val = (raw + a) & 0xff;
      else if (filterType === 2) val = (raw + b) & 0xff;
      else if (filterType === 3) val = (raw + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) val = (raw + paeth(a, b, c)) & 0xff;
      recon[rowStart + i] = val;
    }

    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      const src = rowStart + x * channels;
      rgba[dst] = recon[src];
      rgba[dst + 1] = recon[src + 1];
      rgba[dst + 2] = recon[src + 2];
      rgba[dst + 3] = channels === 4 ? recon[src + 3] : 255;
    }
  }

  return { width, height, rgba };
}

async function inflateZlibBytes(zlibData: Uint8Array): Promise<Uint8Array> {
  // Fast path 1: Synchronous uncompressed ZLIB store blocks (CMF=0x78, BTYPE=00) — 0ms, zero stream backpressure
  if (zlibData.byteLength >= 6 && (zlibData[0] & 0x0f) === 8) {
    const outChunks: Uint8Array[] = [];
    let p = 2;
    let total = 0;
    let allStoreBlocks = true;
    while (p < zlibData.byteLength - 4) {
      const hdr = zlibData[p++];
      const bfinal = hdr & 1;
      const btype = (hdr >> 1) & 3;
      if (btype !== 0) {
        allStoreBlocks = false;
        break;
      }
      const len = zlibData[p] | (zlibData[p + 1] << 8);
      p += 4; // len + nlen
      const slice = zlibData.subarray(p, p + len);
      outChunks.push(slice);
      total += slice.byteLength;
      p += len;
      if (bfinal === 1) {
        const res = new Uint8Array(total);
        let off = 0;
        for (const s of outChunks) {
          res.set(s, off);
          off += s.byteLength;
        }
        return res;
      }
    }
    if (allStoreBlocks && total > 0) {
      const res = new Uint8Array(total);
      let off = 0;
      for (const s of outChunks) {
        res.set(s, off);
        off += s.byteLength;
      }
      return res;
    }
  }

  // Fast path 2: Concurrent Web Standard DecompressionStream('deflate') (concurrent write+read prevents >16KB stream deadlock)
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    const writePromise = (async () => {
      await writer.write(new Uint8Array(zlibData));
      await writer.close();
    })();

    const readPromise = (async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
    })();

    await Promise.all([writePromise, readPromise]);

    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  throw new Error('ZLIB_DECOMPRESS_UNAVAILABLE: DecompressionStream is required for compressed PNG.');
}

async function rasterizePhotoInput(source: PhotoInputSource): Promise<{
  image: RawRgbaImage;
  sourceSha256: string;
}> {
  // 1. RawRgbaImage
  if (
    typeof source === 'object' &&
    source !== null &&
    'rgba' in source &&
    'width' in source &&
    'height' in source
  ) {
    const raw = source as RawRgbaImage;
    if (raw.width <= 0 || raw.height <= 0 || raw.rgba.length < raw.width * raw.height * 4) {
      throw new Error('INVALID_RAW_RGBA_IMAGE: Dimensions do not match RGBA byte length.');
    }
    const bytes = new Uint8Array(raw.rgba.buffer, raw.rgba.byteOffset, raw.width * raw.height * 4);
    return {
      image: { width: raw.width, height: raw.height, rgba: bytes },
      sourceSha256: sha256HexSync(bytes),
    };
  }

  // 2. Browser ImageData
  if (
    typeof source === 'object' &&
    source !== null &&
    'data' in source &&
    'width' in source &&
    'height' in source &&
    (source as ImageData).data instanceof Uint8ClampedArray
  ) {
    const imgData = source as ImageData;
    const bytes = new Uint8Array(
      imgData.data.buffer,
      imgData.data.byteOffset,
      imgData.width * imgData.height * 4
    );
    return {
      image: { width: imgData.width, height: imgData.height, rgba: bytes },
      sourceSha256: sha256HexSync(bytes),
    };
  }

  // 3. Binary Blob / ArrayBuffer / Uint8Array
  let rawBytes: Uint8Array;
  if (source instanceof Uint8Array) {
    rawBytes = source;
  } else if (source instanceof ArrayBuffer) {
    rawBytes = new Uint8Array(source);
  } else if (typeof Blob !== 'undefined' && source instanceof Blob) {
    rawBytes = new Uint8Array(await source.arrayBuffer());
  } else {
    throw new Error('UNSUPPORTED_PHOTO_SOURCE: Provide RawRgbaImage, ImageData, Blob, or PNG bytes.');
  }

  const sourceSha256 = sha256HexSync(rawBytes);

  // Try browser OffscreenCanvas + createImageBitmap if available (handles JPEG/WebP/PNG offline)
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
    try {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(rawBytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return {
          image: {
            width: bitmap.width,
            height: bitmap.height,
            rgba: new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength),
          },
          sourceSha256,
        };
      }
    } catch {
      // Fall through to deterministic pure-TS PNG decoder
    }
  }

  const decoded = await decodePngBytesOffline(rawBytes);
  return { image: decoded, sourceSha256 };
}

function flipHorizontalRgba(img: RawRgbaImage): RawRgbaImage {
  const out = new Uint8Array(img.width * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const src = (y * img.width + (img.width - 1 - x)) * 4;
      const dst = (y * img.width + x) * 4;
      out[dst] = img.rgba[src];
      out[dst + 1] = img.rgba[src + 1];
      out[dst + 2] = img.rgba[src + 2];
      out[dst + 3] = img.rgba[src + 3];
    }
  }
  return { width: img.width, height: img.height, rgba: out };
}

function flipHorizontalMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = mask[y * width + (width - 1 - x)];
    }
  }
  return out;
}

/**
 * Suppresses high-contrast hull livery lettering/logos (e.g. former operator branding)
 * inside the mid-hull paint zone by replacing local chromatic/luminance outliers with
 * horizontal row median corporate paint colors.
 */
function suppressHullLiveryText(
  crop: RawRgbaImage,
  cropMask: Uint8Array,
  hullTopRow: number,
  hullBottomRow: number,
  dominantHullRgb: [number, number, number]
): RawRgbaImage {
  const { width, height } = crop;
  const out = new Uint8Array(crop.rgba);
  const yStart = Math.max(0, Math.min(height - 1, hullTopRow));
  const yEnd = Math.max(yStart, Math.min(height - 1, hullBottomRow));

  for (let y = yStart; y <= yEnd; y++) {
    const rVals: number[] = [];
    const gVals: number[] = [];
    const bVals: number[] = [];
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (cropMask[p] === 0) continue;
      const idx = p * 4;
      const dDom = colorDistSq(
        out[idx],
        out[idx + 1],
        out[idx + 2],
        dominantHullRgb[0],
        dominantHullRgb[1],
        dominantHullRgb[2]
      );
      if (dDom < 9500) {
        rVals.push(out[idx]);
        gVals.push(out[idx + 1]);
        bVals.push(out[idx + 2]);
      }
    }

    const rowR = rVals.length >= 4 ? medianOfSorted(rVals) : dominantHullRgb[0];
    const rowG = gVals.length >= 4 ? medianOfSorted(gVals) : dominantHullRgb[1];
    const rowB = bVals.length >= 4 ? medianOfSorted(bVals) : dominantHullRgb[2];

    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (cropMask[p] === 0) continue;
      const idx = p * 4;
      const dist = colorDistSq(out[idx], out[idx + 1], out[idx + 2], rowR, rowG, rowB);
      // High-contrast lettering or logo stroke inside hull paint strip -> smooth to clean livery
      if (dist > 2200) {
        out[idx] = Math.round(rowR);
        out[idx + 1] = Math.round(rowG);
        out[idx + 2] = Math.round(rowB);
      }
    }
  }

  return { width, height, rgba: out };
}

/**
 * Extracts deterministic vessel silhouette, waterline, 32-point superstructure curve,
 * bow rake angle, bridge ratio, dominant colors, and cleaned side texture crop.
 */
export async function extractVesselSilhouette(
  source: PhotoInputSource,
  options: SilhouetteExtractionOptions = {}
): Promise<NavalSilhouetteResult> {
  const profileSamples = Math.max(16, Math.min(64, options.profileSamples ?? 32));
  const cleanHullLivery = options.cleanHullLivery ?? true;
  const bowMode = options.bowOrientation ?? 'AUTO';

  const { image: rawImage, sourceSha256 } = await rasterizePhotoInput(source);
  const provider = getNavalSegmentationProvider();
  let mask = await provider.segmentVesselMask(rawImage);
  let workingImage = rawImage;

  const { width, height } = workingImage;

  // Compute bounding box of vessel foreground
  let minX = width - 1;
  let maxX = 0;
  let minY = height - 1;
  let maxY = 0;
  let fgCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 1) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        fgCount++;
      }
    }
  }

  if (fgCount === 0 || maxX <= minX || maxY <= minY) {
    throw new Error('SILHOUETTE_EXTRACTION_FAILED: Vessel foreground could not be separated.');
  }

  // Detect waterlinePx: scan bottom region of vessel mask for vessel->sea boundary (`mask === 1` -> `mask === 0`)
  let bestWaterlineRow = maxY;
  let bestScore = -1;
  const searchStart = Math.max(minY + Math.floor((maxY - minY) * 0.65), minY + 1);
  for (let y = searchStart; y <= maxY; y++) {
    let rowFg = 0;
    let seaTransitionCols = 0;
    let vertGrad = 0;
    for (let x = minX; x <= maxX; x++) {
      const fgHere = mask[y * width + x] === 1;
      const bgBelow = y + 1 >= height || mask[(y + 1) * width + x] === 0;
      if (fgHere) rowFg++;
      if (fgHere && bgBelow) seaTransitionCols++;
      if (y + 1 < height) {
        const i0 = (y * width + x) * 4;
        const i1 = ((y + 1) * width + x) * 4;
        vertGrad +=
          Math.abs(workingImage.rgba[i0] - workingImage.rgba[i1]) +
          Math.abs(workingImage.rgba[i0 + 1] - workingImage.rgba[i1 + 1]) +
          Math.abs(workingImage.rgba[i0 + 2] - workingImage.rgba[i1 + 2]);
      }
    }
    const spanCols = Math.max(1, maxX - minX + 1);
    const widthCoverage = rowFg / spanCols;
    const transitionRatio = seaTransitionCols / spanCols;
    // True waterline has vessel foreground above and sea background immediately below
    const score = (transitionRatio * 6.0 + widthCoverage * 0.4) * (1 + vertGrad / (spanCols * 765));
    if (widthCoverage > 0.3 && score > bestScore) {
      bestScore = score;
      bestWaterlineRow = y;
    }
  }

  const waterlinePx = Math.max(minY + 2, Math.min(maxY, bestWaterlineRow));
  const waterlineY = Number((waterlinePx / Math.max(1, height - 1)).toFixed(4));

  // Measure left vs right stem rake to orient STERN (left, x=0) -> BOW (right, x=width-1)
  const measureEdgeRake = (side: 'LEFT' | 'RIGHT'): number => {
    const yBottom = waterlinePx;
    const yTop = Math.max(minY, waterlinePx - Math.max(3, Math.floor((waterlinePx - minY) * 0.52)));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let y = yTop; y <= yBottom; y++) {
      if (side === 'RIGHT') {
        for (let x = maxX; x >= minX; x--) {
          if (mask[y * width + x] === 1) {
            xs.push(x);
            ys.push(y);
            break;
          }
        }
      } else {
        for (let x = minX; x <= maxX; x++) {
          if (mask[y * width + x] === 1) {
            xs.push(x);
            ys.push(y);
            break;
          }
        }
      }
    }
    if (xs.length < 3) return 28;
    // Linear slope dx/dy from deck (yTop) down to waterline (yBottom)
    const xDeck = xs[0];
    const xWater = xs[xs.length - 1];
    const dy = Math.max(1, ys[ys.length - 1] - ys[0]);
    const overhangPx = side === 'RIGHT' ? xDeck - xWater : xWater - xDeck;
    const rad = Math.atan2(Math.max(0, overhangPx), dy);
    return (rad * 180) / Math.PI;
  };

  const rightRakeDeg = measureEdgeRake('RIGHT');
  const leftRakeDeg = measureEdgeRake('LEFT');

  const shouldFlip =
    bowMode === 'LEFT' || (bowMode === 'AUTO' && leftRakeDeg > rightRakeDeg + 6);

  if (shouldFlip) {
    workingImage = flipHorizontalRgba(workingImage);
    mask = flipHorizontalMask(mask, width, height);
    const prevMinX = minX;
    minX = width - 1 - maxX;
    maxX = width - 1 - prevMinX;
  }

  const rawBowRake = shouldFlip ? leftRakeDeg : rightRakeDeg;
  const bowRakeAngleDeg = Number(Math.max(14, Math.min(68, rawBowRake > 4 ? rawBowRake : 31)).toFixed(2));

  const totalShipHeightPx = Math.max(1, waterlinePx - minY);
  const shipWidthPx = Math.max(1, maxX - minX + 1);

  // Extract 32-station superstructure profile ordered STERN (0) -> BOW (profileSamples - 1)
  const superstructureProfile: number[] = [];
  for (let i = 0; i < profileSamples; i++) {
    const colStart = minX + Math.floor((i * shipWidthPx) / profileSamples);
    const colEnd = Math.min(
      maxX,
      minX + Math.max(colStart - minX, Math.floor(((i + 1) * shipWidthPx) / profileSamples) - 1)
    );
    let topRow = waterlinePx;
    for (let x = colStart; x <= colEnd; x++) {
      for (let y = minY; y <= waterlinePx; y++) {
        if (mask[y * width + x] === 1) {
          if (y < topRow) topRow = y;
          break;
        }
      }
    }
    const elevNorm = Math.max(0.05, Math.min(1, (waterlinePx - topRow) / totalShipHeightPx));
    superstructureProfile.push(Number(elevNorm.toFixed(4)));
  }

  // Estimate hullHeightRatio from chromatic transition between lower hull band and upper superstructure
  const hullR: number[] = [];
  const hullG: number[] = [];
  const hullB: number[] = [];
  const superR: number[] = [];
  const superG: number[] = [];
  const superB: number[] = [];

  const lowerBandStart = Math.max(minY, Math.floor(waterlinePx - totalShipHeightPx * 0.36));
  const upperBandStart = minY;
  const upperBandEnd = Math.max(minY + 1, Math.floor(waterlinePx - totalShipHeightPx * 0.48));

  for (let y = lowerBandStart; y <= waterlinePx; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * width + x] === 1) {
        const idx = (y * width + x) * 4;
        hullR.push(workingImage.rgba[idx]);
        hullG.push(workingImage.rgba[idx + 1]);
        hullB.push(workingImage.rgba[idx + 2]);
      }
    }
  }

  for (let y = upperBandStart; y <= upperBandEnd; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * width + x] === 1) {
        const idx = (y * width + x) * 4;
        superR.push(workingImage.rgba[idx]);
        superG.push(workingImage.rgba[idx + 1]);
        superB.push(workingImage.rgba[idx + 2]);
      }
    }
  }

  const domHullRgb: [number, number, number] = [
    hullR.length > 0 ? medianOfSorted(hullR) : 28,
    hullG.length > 0 ? medianOfSorted(hullG) : 62,
    hullB.length > 0 ? medianOfSorted(hullB) : 112,
  ];
  const domSuperRgb: [number, number, number] = [
    superR.length > 0 ? medianOfSorted(superR) : 238,
    superG.length > 0 ? medianOfSorted(superG) : 242,
    superB.length > 0 ? medianOfSorted(superB) : 247,
  ];

  // Scan rows from waterline upward to find main deck color transition (`hullHeightRatio`)
  let detectedDeckRow = Math.floor(waterlinePx - totalShipHeightPx * 0.42);
  let bestColorJump = -1;
  for (
    let y = Math.max(minY + 1, Math.floor(waterlinePx - totalShipHeightPx * 0.68));
    y <= Math.max(minY + 1, Math.floor(waterlinePx - totalShipHeightPx * 0.22));
    y++
  ) {
    let jumpSum = 0;
    let count = 0;
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * width + x] === 1 && mask[Math.max(0, y - 1) * width + x] === 1) {
        const idxBelow = (y * width + x) * 4;
        const idxAbove = ((y - 1) * width + x) * 4;
        const dHull = colorDistSq(
          workingImage.rgba[idxBelow],
          workingImage.rgba[idxBelow + 1],
          workingImage.rgba[idxBelow + 2],
          domHullRgb[0],
          domHullRgb[1],
          domHullRgb[2]
        );
        const dSuper = colorDistSq(
          workingImage.rgba[idxAbove],
          workingImage.rgba[idxAbove + 1],
          workingImage.rgba[idxAbove + 2],
          domSuperRgb[0],
          domSuperRgb[1],
          domSuperRgb[2]
        );
        jumpSum += Math.max(0, 8000 - (dHull + dSuper));
        count++;
      }
    }
    if (count > 0 && jumpSum / count > bestColorJump) {
      bestColorJump = jumpSum / count;
      detectedDeckRow = y;
    }
  }

  const hullHeightRatio = Number(
    Math.max(0.24, Math.min(0.68, (waterlinePx - detectedDeckRow) / totalShipHeightPx)).toFixed(4)
  );

  // Detect bridgePositionRatio in forward-midship zone [0.45 .. 0.88] using profile elevation + dark window band
  let bestBridgeStation = Math.floor(profileSamples * 0.72);
  let bestBridgeScore = -1;
  const sMin = Math.floor(profileSamples * 0.42);
  const sMax = Math.min(profileSamples - 2, Math.floor(profileSamples * 0.88));
  for (let i = sMin; i <= sMax; i++) {
    const elev = superstructureProfile[i];
    const forwardStep = Math.max(0, elev - superstructureProfile[Math.min(profileSamples - 1, i + 2)]);
    const xCenter = minX + Math.floor(((i + 0.5) * shipWidthPx) / profileSamples);
    const yWindowCheck = Math.max(
      minY,
      Math.floor(waterlinePx - elev * totalShipHeightPx + totalShipHeightPx * 0.1)
    );
    const wIdx = (yWindowCheck * width + xCenter) * 4;
    const luma =
      workingImage.rgba[wIdx] * 0.299 +
      workingImage.rgba[wIdx + 1] * 0.587 +
      workingImage.rgba[wIdx + 2] * 0.114;
    const windowDarknessBonus = (255 - luma) / 255;
    const score = elev * 0.65 + forwardStep * 0.9 + windowDarknessBonus * 0.35;
    if (score > bestBridgeScore) {
      bestBridgeScore = score;
      bestBridgeStation = i;
    }
  }
  const bridgePositionRatio = Number(((bestBridgeStation + 0.5) / profileSamples).toFixed(4));

  // Build cropped side texture [minX..maxX, minY..waterlinePx]
  const cropW = Math.max(4, maxX - minX + 1);
  const cropH = Math.max(4, waterlinePx - minY + 1);
  const cropRgba = new Uint8Array(cropW * cropH * 4);
  const cropMask = new Uint8Array(cropW * cropH);

  for (let cy = 0; cy < cropH; cy++) {
    const sy = minY + cy;
    const isLowerHull = cy >= Math.floor(cropH * (1 - hullHeightRatio));
    const fallbackRgb = isLowerHull ? domHullRgb : domSuperRgb;
    for (let cx = 0; cx < cropW; cx++) {
      const sx = minX + cx;
      const sp = sy * width + sx;
      const cp = cy * cropW + cx;
      const dst = cp * 4;
      if (mask[sp] === 1) {
        const src = sp * 4;
        cropRgba[dst] = workingImage.rgba[src];
        cropRgba[dst + 1] = workingImage.rgba[src + 1];
        cropRgba[dst + 2] = workingImage.rgba[src + 2];
        cropRgba[dst + 3] = 255;
        cropMask[cp] = 1;
      } else {
        // Fill exterior UV padding with clean marine paint so UV seams never bleed sky/sea pixels
        cropRgba[dst] = Math.round(fallbackRgb[0]);
        cropRgba[dst + 1] = Math.round(fallbackRgb[1]);
        cropRgba[dst + 2] = Math.round(fallbackRgb[2]);
        cropRgba[dst + 3] = 255;
        cropMask[cp] = 0;
      }
    }
  }

  let cleanedSideCrop: RawRgbaImage = { width: cropW, height: cropH, rgba: cropRgba };
  if (cleanHullLivery) {
    const hullTopInCrop = Math.floor(cropH * (1 - hullHeightRatio * 0.92));
    const hullBotInCrop = Math.max(hullTopInCrop, cropH - 2);
    cleanedSideCrop = suppressHullLiveryText(
      cleanedSideCrop,
      cropMask,
      hullTopInCrop,
      hullBotInCrop,
      domHullRgb
    );
  }

  return {
    width,
    height,
    waterlineY,
    waterlinePx,
    hullHeightRatio,
    superstructureProfile,
    bowRakeAngleDeg,
    bridgePositionRatio,
    dominantHullColorHex: rgbToHex(domHullRgb[0], domHullRgb[1], domHullRgb[2]),
    dominantSuperstructureColorHex: rgbToHex(domSuperRgb[0], domSuperRgb[1], domSuperRgb[2]),
    cleanedSideCrop,
    cleanHullLiveryApplied: cleanHullLivery,
    foregroundCoverageRatio: Number((fgCount / (width * height)).toFixed(4)),
    sourcePhotoSha256: sourceSha256,
    segmentationProviderId: provider.providerId,
  };
}
