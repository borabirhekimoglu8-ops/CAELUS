import { LandIndex, type CoastPack } from './landIndex';

/**
 * The world coastline as a file of the app, read on the first route. The desktop installer leaves it
 * out for its size and downloads it then (scripts/prepare-desktop-dist.mjs).
 */
const COAST_PACK_URL = '/geo/coast-pack.json';

let source: (() => CoastPack) | null = null;
let index: LandIndex | null = null;
let reading: Promise<void> | null = null;

/** Hands over the coastline where there is no site to fetch it from: the route worker, tests, scripts. */
export function provideCoastPack(read: () => CoastPack): void {
  source = read;
  index = null;
}

/** True when `coastline()` can answer now. */
export function hasCoastline(): boolean {
  return source !== null;
}

/** Fetches the coastline once; await it before asking for a route. A failed read is tried again next time. */
export function readCoastline(): Promise<void> {
  if (source) return Promise.resolve();
  reading ??= fetchCoastPack()
    .then((bytes) => {
      if (!source) provideCoastPack(() => parseCoastPack(bytes));
    })
    .finally(() => {
      reading = null;
    });
  return reading;
}

export async function fetchCoastPack(): Promise<ArrayBuffer> {
  const res = await fetch(COAST_PACK_URL);
  if (!res.ok) throw new Error(`COASTLINE_HTTP_${res.status}`);
  return res.arrayBuffer();
}

export function parseCoastPack(bytes: ArrayBuffer): CoastPack {
  return JSON.parse(new TextDecoder().decode(bytes)) as CoastPack;
}

/** The coastline that was read; without it no route is given, because it could not be checked. */
export function coastline(): LandIndex {
  if (!source) throw new Error('COASTLINE_NOT_READ');
  index ??= new LandIndex(source());
  return index;
}
