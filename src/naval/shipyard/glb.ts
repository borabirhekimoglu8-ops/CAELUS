/** The finished ship as a GLB file: photo skin, estimated windows, railings and masts all inside it. Written on the device. */
import { encodeRgbaPngStored } from '../inapp3d/glbWriter';
import { writeMultiPartGlb, type GlbMaterialSpec, type GlbPartSpec } from '../twin/multiPartGlbWriter';
import type { ShipModel } from './index';
import { SOURCE, SURFACE, VERTEX_STRIDE } from './mesh';
import { sisterTagOf } from './views';

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}
type EncodedImage = { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' };
/** Turns pixels into a picture file; `solid` ones have no holes and may be a JPEG. */
export type EncodeImage = (image: Pixels, solid: boolean) => Promise<EncodedImage>;

/** The browser's own encoder, or an uncompressed PNG where there is none. */
const encodeInBrowser: EncodeImage = async ({ width, height, rgba }, solid) => {
  const mimeType = solid ? 'image/jpeg' : 'image/png';
  if (typeof document !== 'undefined' && typeof ImageData !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, mimeType, 0.92));
      if (blob) return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType };
    }
  }
  return { bytes: encodeRgbaPngStored({ width, height, rgba }), mimeType: 'image/png' };
};

/** The alpha channel of the skin marks glass; in the file it is either gone or the outline of the ship. */
function skin(ship: ShipModel, source: Uint8ClampedArray, cutOut: boolean): Pixels {
  const rgba = new Uint8ClampedArray(source);
  for (let i = 0; i < ship.mask.length; i++) rgba[i * 4 + 3] = !cutOut || ship.mask[i] ? 255 : 0;
  return { width: ship.texture.width, height: ship.texture.height, rgba };
}

/** A small tile, painted white, with rectangles of one colour on it. */
function tile(size: number, ground: readonly number[], colour: readonly number[], boxes: readonly (readonly number[])[]): Pixels {
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rgba.set(boxes.some(([l, t, w, h]) => x >= l && x < l + w && y >= t && y < t + h) ? colour : ground, (y * size + x) * 4);
    }
  }
  return { width: size, height: size, rgba };
}

const WHITE = [255, 255, 255, 255];
const WINDOW_TILE = tile(128, WHITE, [32, 39, 44, 255], [[32, 34, 64, 50]]);
const RAILING_TILE = tile(64, [255, 255, 255, 0], WHITE, [[0, 0, 64, 3], [0, 22, 64, 3], [0, 43, 64, 3], [30, 0, 4, 64]]);

interface BasePart {
  readonly name: string;
  readonly image?: number;
  readonly cutOut?: number;
  readonly holds: (s: number) => boolean;
}

function baseParts(farFromPhoto: boolean): readonly BasePart[] {
  return [
    { name: 'Photo, near side', image: 0, holds: (s: number) => s < 0.25 },
    { name: farFromPhoto ? 'Photo, far side' : 'Photo, mirrored on the far side', image: 1, holds: (s: number) => s < SURFACE.paint - 0.1 },
    { name: 'Windows, estimated', image: 2, holds: (s: number) => Math.round(s) === SURFACE.glazed },
    { name: 'Railings, estimated', image: 3, cutOut: 0.4, holds: (s: number) => Math.round(s) === SURFACE.railing },
    { name: 'Masts, photo', image: 4, cutOut: 0.5, holds: (s: number) => Math.round(s) === SURFACE.card },
    { name: 'Paint', holds: () => true },
  ];
}

function sisterTagForTriangle(ship: ShipModel, v: Float32Array, at: number, surface: number): string {
  const origins = ship.surfaceOrigins ?? [];
  const byRegion = (r: string) => origins.find((o) => o.region === r && o.source === 'sister')?.sisterTag;
  const nx = v[at + 3];
  if (surface > 0.25 && surface < SURFACE.paint - 0.1) return byRegion('farSide') ?? byRegion('nearSide') ?? sisterTagOf(ship.sisterShips?.[0] ?? 'sister');
  if (surface >= SURFACE.paint - 0.1 && Math.round(surface) !== SURFACE.card) {
    if (nx > 0.4) return byRegion('bow') ?? byRegion('nearSide') ?? sisterTagOf(ship.sisterShips?.[0] ?? 'sister');
    if (nx < -0.4) return byRegion('stern') ?? byRegion('nearSide') ?? sisterTagOf(ship.sisterShips?.[0] ?? 'sister');
  }
  return byRegion('nearSide') ?? sisterTagOf(ship.sisterShips?.[0] ?? 'sister');
}

function collect(ship: ShipModel): { parts: GlbPartSpec[]; specs: BasePart[] } {
  const base = baseParts(Boolean(ship.farFromPhoto));
  const specs: BasePart[] = [...base];
  const buckets = specs.map(() => ({ seen: new Map<number, number>(), from: [] as { v: Float32Array; at: number }[], indices: [] as number[] }));
  const sisterIndex = new Map<string, number>();

  const bucketFor = (baseIdx: number, sisterTag: string | null): number => {
    if (!sisterTag) return baseIdx;
    const key = `${baseIdx}:${sisterTag}`;
    const existing = sisterIndex.get(key);
    if (existing !== undefined) return existing;
    const b = base[baseIdx];
    const idx = specs.push({ ...b, name: `${b.name} (${sisterTag})` }) - 1;
    buckets.push({ seen: new Map<number, number>(), from: [], indices: [] });
    sisterIndex.set(key, idx);
    return idx;
  };

  [
    { v: ship.vertices, order: ship.indices, key: 0 },
    { v: ship.cardVertices, order: ship.cardIndices, key: ship.vertices.length },
  ].forEach(({ v, order, key }) => {
    for (let i = 0; i < order.length; i += 3) {
      const rep = order[i + 2] * VERTEX_STRIDE;
      const surface = v[rep + 11];
      const isSister =
        Math.round(v[order[i] * VERTEX_STRIDE + 12]) === SOURCE.sister ||
        Math.round(v[order[i + 1] * VERTEX_STRIDE + 12]) === SOURCE.sister ||
        Math.round(v[rep + 12]) === SOURCE.sister;
      const baseIdx = base.findIndex((p) => p.holds(surface));
      const tag = isSister ? sisterTagForTriangle(ship, v, rep, surface) : null;
      const part = buckets[bucketFor(baseIdx, tag)];
      for (let j = 0; j < 3; j++) {
        const at = order[i + j] * VERTEX_STRIDE;
        let n = part.seen.get(key + at);
        if (n === undefined) {
          n = part.from.push({ v, at }) - 1;
          part.seen.set(key + at, n);
        }
        part.indices.push(n);
      }
    }
  });

  const parts = buckets.map(({ from, indices }, material) => {
    const n = from.length;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    const colors = new Float32Array(n * 3);
    from.forEach(({ v, at }, i) => {
      const long = Math.hypot(v[at + 3], v[at + 4], v[at + 5]);
      for (let j = 0; j < 3; j++) {
        positions[i * 3 + j] = v[at + j];
        // A point with no direction of its own faces up, since a file may hold unit normals only.
        normals[i * 3 + j] = long > 1e-6 ? v[at + 3 + j] / long : j === 1 ? 1 : 0;
        colors[i * 3 + j] = Math.min(1, Math.max(0, v[at + 8 + j]));
      }
      uvs[i * 2] = v[at + 6];
      uvs[i * 2 + 1] = v[at + 7];
    });
    return { name: specs[material].name, positions, normals, uvs, colors, indices: new Uint32Array(indices), material };
  });

  return { parts, specs };
}

export async function shipToGlb(ship: ShipModel, name: string, encode: EncodeImage = encodeInBrowser): Promise<Uint8Array<ArrayBuffer>> {
  const images = await Promise.all([
    encode(skin(ship, ship.texture.near, false), true),
    encode(skin(ship, ship.texture.far, false), true),
    encode(WINDOW_TILE, true),
    encode(RAILING_TILE, false),
    encode(skin(ship, ship.texture.near, true), false),
  ]);
  const { parts, specs } = collect(ship);
  const materials: GlbMaterialSpec[] = specs.map((p) => ({
    name: p.name,
    baseColor: [1, 1, 1, 1],
    metallic: 0,
    roughness: 0.45,
    ...(p.image !== undefined ? { texture: p.image } : {}),
    ...(p.cutOut !== undefined ? { alphaCutoff: p.cutOut, doubleSided: true } : {}),
  }));
  return writeMultiPartGlb({
    name,
    parts,
    materials,
    images: images.map((image, i) => ({ ...image, repeat: i === 2 || i === 3 })),
    extras: {
      builtBy: 'CAELUS Shipyard',
      lengthM: ship.lengthM,
      beamM: ship.beamM,
      draftM: ship.draftM,
      proof: ship.proof.verdict,
      ...(ship.sisterShips?.length ? { sisterShips: ship.sisterShips.map(sisterTagOf) } : {}),
    },
  });
}
