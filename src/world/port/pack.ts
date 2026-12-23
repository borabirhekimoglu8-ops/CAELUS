/**
 * A measured port: ground, buildings, containers, cranes and trees taken from one airborne laser
 * survey and the air photo of the same flights. `port.json` says where, when and by whom it was
 * measured; `port.pack` is gzip over one run of 16-bit numbers that `sections` cuts into lists.
 */

export type Range = readonly [start: number, length: number];

export interface PortManifest {
  readonly version: 1;
  readonly unlocode: string;
  /** First and last day of the survey flights. */
  readonly measured: readonly [string, string];
  readonly source: string;
  readonly licence: string;
  /** Local metres (x east, z south on the survey's own grid) meet the map here. */
  readonly origin: { readonly lat: number; readonly lon: number; readonly x: number; readonly z: number };
  /** True east and south of a local offset: a·dx + b·dz + c. The survey grid is turned against north. */
  readonly east: readonly [number, number, number];
  readonly south: readonly [number, number, number];
  readonly size: readonly [number, number];
  readonly sections: Readonly<Record<SectionName, Range>>;
  /** [i, j, solids, solids still drawn from afar] of each 256 m square. */
  readonly solids: ReadonlyArray<readonly [number, number, number, number]>;
  /** [i, j, points, indices] of each 256 m square. */
  readonly ground: ReadonlyArray<readonly [number, number, number, number]>;
  readonly treeCount: number;
  readonly beamCount: number;
  /** Photo tiles of `tile` metres: [i, j, 1 when the survey ends in it]. */
  readonly photo: { readonly tile: number; readonly tiles: ReadonlyArray<readonly [number, number, 0 | 1]> };
}

export type SectionName =
  | 'solidHead' | 'solidX' | 'solidZ' | 'solidY' | 'trees' | 'beams' | 'groundX' | 'groundZ' | 'groundY' | 'groundIndex';

export type PortNumbers = Readonly<Record<SectionName, Uint16Array>>;

export const SQUARE_M = 256;

export const KIND = {
  /** A roof, or anything else solid. */
  building: 1,
  /** Containers that were not told apart one by one. */
  block: 2,
  /** `stack + n` is one column of n containers. */
  stack: 8,
} as const;

/** A flat top and upright sides down to `base`. Metres. */
export interface Solid {
  readonly kind: number;
  readonly base: number;
  /** Side colours, top tier first. RGB 565. */
  readonly colours: readonly number[];
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly z: readonly number[];
}

const unzigzag = (v: number) => (v & 1 ? -(v + 1) / 2 : v / 2);

export function rgb565(c: number): [number, number, number] {
  return [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31];
}

export function cutSections(numbers: Uint16Array, sections: PortManifest['sections']): PortNumbers {
  const cut = {} as Record<SectionName, Uint16Array>;
  for (const [name, [start, length]] of Object.entries(sections) as [SectionName, Range][]) {
    if (start + length > numbers.length) throw new Error(`port pack is cut short at ${name}`);
    cut[name] = numbers.subarray(start, start + length);
  }
  return cut;
}

export interface SolidSquare {
  readonly i: number;
  readonly j: number;
  /** The first `far` of them are the big ones. */
  readonly far: number;
  readonly read: () => Solid[];
}

/** Finds where each square starts; its solids are decoded only when they are asked for. */
export function solidSquares(manifest: PortManifest, n: PortNumbers): SolidSquare[] {
  let head = 0;
  let point = 0;
  return manifest.solids.map(([i, j, count, far]) => {
    const from = { head, point };
    for (let k = 0; k < count; k++) {
      const code = n.solidHead[head]!;
      head += 2 + coloursOf(code >> 8);
      point += code & 255;
    }
    return { i, j, far, read: () => readSolids(n, i, j, count, from.head, from.point) };
  });
}

const coloursOf = (kind: number) => (kind > KIND.stack ? kind - KIND.stack : 1);

function readSolids(n: PortNumbers, i: number, j: number, count: number, head: number, point: number): Solid[] {
  const solids: Solid[] = [];
  for (let k = 0; k < count; k++) {
    const code = n.solidHead[head]!;
    const kind = code >> 8;
    const base = n.solidHead[head + 1]!;
    const colours = Array.from(n.solidHead.subarray(head + 2, head + 2 + coloursOf(kind)));
    head += 2 + colours.length;
    const x: number[] = [];
    const y: number[] = [];
    const z: number[] = [];
    let [px, py, pz] = [0, base, 0];
    for (const end = point + (code & 255); point < end; point++) {
      px += unzigzag(n.solidX[point]!);
      py += unzigzag(n.solidY[point]!);
      pz += unzigzag(n.solidZ[point]!);
      x.push(i * SQUARE_M + px / 40);
      y.push(py / 20);
      z.push(j * SQUARE_M + pz / 40);
    }
    solids.push({ kind, base: base / 20, colours, x, y, z });
  }
  return solids;
}

export interface GroundSquare {
  readonly i: number;
  readonly j: number;
  /** x, y, z in local metres. */
  readonly points: Float32Array;
  readonly index: Uint32Array;
}

export function groundSquares(manifest: PortManifest, n: PortNumbers): GroundSquare[] {
  let at = 0;
  let first = 0;
  return manifest.ground.map(([i, j, count, indices]) => {
    const points = new Float32Array(count * 3);
    let [x, y, z] = [0, 0, 0];
    for (let k = 0; k < count; k++, at++) {
      x += unzigzag(n.groundX[at]!);
      y += unzigzag(n.groundY[at]!);
      z += unzigzag(n.groundZ[at]!);
      points.set([i * SQUARE_M + x, y / 20, j * SQUARE_M + z], k * 3);
    }
    const index = new Uint32Array(indices);
    let v = 0;
    for (let k = 0; k < indices; k++, first++) index[k] = v += unzigzag(n.groundIndex[first]!);
    return { i, j, points, index };
  });
}

export interface PortPack {
  readonly manifest: PortManifest;
  readonly numbers: PortNumbers;
}

const folder = (unlocode: string) => `/ports/${unlocode}`;
export const photoUrl = (unlocode: string, tile: readonly [number, number] | null) =>
  `${folder(unlocode)}/photo/${tile ? `${tile[0]}_${tile[1]}` : 'overview'}.webp`;

async function read(url: string, signal: AbortSignal): Promise<Response> {
  const reply = await fetch(url, { signal });
  if (!reply.ok || !reply.body) throw new Error(`${url}: ${reply.status}`);
  return reply;
}

export async function fetchPortPack(unlocode: string, signal: AbortSignal): Promise<PortPack> {
  const [manifest, bytes] = await Promise.all([
    read(`${folder(unlocode)}/port.json`, signal).then((r) => r.json() as Promise<PortManifest>),
    read(`${folder(unlocode)}/port.pack`, signal).then((r) => new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
  ]);
  if (manifest.version !== 1) throw new Error(`port pack version ${String(manifest.version)}`);
  return { manifest, numbers: cutSections(new Uint16Array(bytes), manifest.sections) };
}
