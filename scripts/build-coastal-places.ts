/**
 * Turns the coastal facilities that scripts/extract-overture-coast.py reads out of an Overture Maps
 * release into public/data/coastal-places: `<cell>.json` per 5-degree square, `find/<xx>.json` for the
 * search by name, and index.json.
 *
 *   npx tsx scripts/build-coastal-places.ts --in coast.ndjson --release 2026-12-16.0 [--out dir] [--pack file]
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { firmKey, officeCell } from '../src/domain/agents/officeRules';
import { PLACE_KINDS, placeKind, saysItIsShore, searchFile, searchWords, toRow, type CoastalPlace, type CoastRecord } from '../src/domain/coast/coastalPlaces';
import { haversineNm } from '../src/domain/math/geo';
import { writeCoastalPlaces } from './refresh-coastal-places.mjs';

const arg = (name: string, fallback?: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  const value = i > 0 ? process.argv[i + 1] : fallback;
  if (!value) throw new Error(`--${name} is required`);
  return value;
};

/** The shipped coastline is coarse, so a place counts as coastal up to here. */
const NEAR_COAST_NM = 8;
/** A works called "terminal" counts only with a pier this close. */
const NEAR_PIER_NM = 0.8;
const NEAR_LISTED_NM = 0.3;
const SAME_PLACE_NM = 0.6;
const LEAST_PLACES = 20_000;

const release = arg('release');
if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release)) throw new Error(`Not an Overture release: ${release}`);

/** Points in squares of `deg` degrees, to ask what is near without looking at all of them. */
class Squares<T extends { lat: number; lon: number }> {
  private readonly at = new Map<string, T[]>();
  constructor(private readonly deg: number) {}
  add(p: T): void {
    const k = `${Math.floor(p.lat / this.deg)}_${Math.floor(p.lon / this.deg)}`;
    const had = this.at.get(k);
    if (had) had.push(p);
    else this.at.set(k, [p]);
  }
  *near(p: { lat: number; lon: number }, nm: number): Generator<T> {
    const up = Math.ceil(nm / 60 / this.deg);
    const across = Math.ceil(nm / 60 / Math.max(0.1, Math.cos((p.lat * Math.PI) / 180)) / this.deg);
    const [y, x] = [Math.floor(p.lat / this.deg), Math.floor(p.lon / this.deg)];
    for (let i = -up; i <= up; i += 1) {
      for (let j = -across; j <= across; j += 1) {
        for (const q of this.at.get(`${y + i}_${x + j}`) ?? []) if (haversineNm(p.lat, p.lon, q.lat, q.lon) <= nm) yield q;
      }
    }
  }
  has(p: { lat: number; lon: number }, nm: number): boolean {
    return !this.near(p, nm).next().done;
  }
}

const coast = new Squares(0.1);
const coastline = JSON.parse(fs.readFileSync('public/geo/ne_50m_coastline.geojson', 'utf8')) as { features: Array<{ geometry: { type: string; coordinates: number[][] | number[][][] } }> };
for (const { geometry } of coastline.features) {
  for (const line of (geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates) as number[][][]) {
    for (let i = 1; i < line.length; i += 1) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 0.05));
      for (let s = 0; s < steps; s += 1) coast.add({ lon: a[0]! + ((b[0]! - a[0]!) * s) / steps, lat: a[1]! + ((b[1]! - a[1]!) * s) / steps });
    }
  }
}
// River ports are ports too: a facility by one of them is kept however far the sea is.
for (const p of (JSON.parse(fs.readFileSync('public/data/ports_index.json', 'utf8')) as { ports: Array<{ lat: number; lon: number; functionCode?: string }> }).ports) {
  if (p.functionCode?.startsWith('1')) coast.add({ lat: p.lat, lon: p.lon });
}

const piers = new Squares<{ lat: number; lon: number }>(0.02);
const rows: CoastRecord[] = [];
for await (const line of readline.createInterface({ input: fs.createReadStream(arg('in')) })) {
  const r = JSON.parse(line) as CoastRecord;
  if (r.kind !== 'industrial' && !r.listed) piers.add({ lat: r.lat, lon: r.lon });
  if (r.name) rows.push(r);
}

const found: Array<CoastalPlace & { listed: boolean }> = [];
for (const r of rows) {
  const kind = placeKind(r);
  if (!kind || !coast.has(r, NEAR_COAST_NM)) continue;
  if (r.kind === 'industrial' && !/shipyard|port|harbour/.test(r.use ?? '') && !piers.has(r, NEAR_PIER_NM)) continue;
  // A directory also lists firms ashore: it takes a pier next to it or a name that says what it is.
  if (r.listed && !saysItIsShore(r.name!) && !piers.has(r, NEAR_LISTED_NM)) continue;
  found.push({
    name: r.name!.replace(/\s+/g, ' ').trim().slice(0, 90), kind, lat: r.lat, lon: r.lon, listed: r.listed === true,
    ...(r.operator ? { operator: r.operator.slice(0, 80) } : {}),
    ...(r.web && /^https?:\/\//i.test(r.web) ? { web: r.web } : {}),
    ...(r.tel ? { tel: r.tel } : {}),
  });
}
// The larger kind first, the map before the directory, so that a double keeps its better entry.
found.sort((a, b) => Number(a.listed) - Number(b.listed) || PLACE_KINDS.indexOf(a.kind) - PLACE_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name) || a.lat - b.lat);
const kept = new Squares<CoastalPlace & { key: string }>(0.02);
const places: CoastalPlace[] = [];
for (const { listed: _listed, ...p } of found) {
  const key = firmKey(p.name);
  if ([...kept.near(p, SAME_PLACE_NM)].some((q) => q.key === key)) continue;
  kept.add({ ...p, key });
  places.push(p);
}
if (places.length < LEAST_PLACES) throw new Error(`Only ${places.length} places found; the list is not replaced.`);

const kinds = Object.fromEntries(PLACE_KINDS.map((k) => [k, places.filter((p) => p.kind === k).length]));
const cells: Record<string, CoastalPlace[]> = {};
for (const p of places) (cells[officeCell(p.lat, p.lon)] ??= []).push(p);
const find: Record<string, Set<CoastalPlace>> = {};
for (const p of places) for (const word of searchWords(p.name)) (find[searchFile(word)] ??= new Set()).add(p);
/** One place per line, so that a monthly change stays readable. */
const rowsOf = (list: Iterable<CoastalPlace>, brief: boolean) => `[\n${[...list].map((p) => JSON.stringify(brief ? toRow(p).slice(0, 4) : toRow(p))).join(',\n')}\n]\n`;
const pack = {
  index: {
    source: 'Overture Maps Foundation, base and places',
    sourceUrl: 'https://docs.overturemaps.org/guides/base/',
    licence: 'ODbL-1.0 (OpenStreetMap), CDLA-Permissive-2.0 and Apache-2.0 (places)',
    attribution: '© OpenStreetMap contributors, Overture Maps Foundation',
    release,
    places: places.length,
    kinds,
    cells: Object.keys(cells).sort(),
  },
  files: Object.fromEntries([
    ...Object.entries(cells).map(([cell, list]) => [`${cell}.json`, rowsOf(list, false)]),
    ...Object.entries(find).map(([file, list]) => [`find/${file}.json`, rowsOf(list, true)]),
  ]) as Record<string, string>,
};
writeCoastalPlaces(path.resolve(arg('out', 'public/data/coastal-places')), pack);
if (process.argv.includes('--pack')) fs.writeFileSync(arg('pack'), JSON.stringify(pack));
console.log(`${places.length} coastal places (${JSON.stringify(kinds)}) in ${Object.keys(cells).length} files, Overture ${release}.`);
