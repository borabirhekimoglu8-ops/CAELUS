/**
 * Turns the candidate listings that scripts/extract-overture-places.py reads out of an Overture Maps
 * release into the files the port page loads: public/data/agency-offices/<cell>.json + index.json.
 *
 *   npx tsx scripts/build-agency-offices.ts --in candidates.ndjson --release 2026-12-16.0 [--out dir] [--pack file]
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { firmKey, officeCell, officeRole, type Office, type OfficeListing } from '../src/domain/agents/officeRules';
import { writeAgencyOffices } from './refresh-agency-offices.mjs';
import { haversineNm } from '../src/domain/math/geo';

const arg = (name: string, fallback?: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  const value = i > 0 ? process.argv[i + 1] : fallback;
  if (!value) throw new Error(`--${name} is required`);
  return value;
};

/** An office further than this from every sea port is not a port's agency. */
const NEAR_PORT_NM = 30 / 1.852;
/** A bad download must not replace a good list. */
const LEAST_OFFICES = 5000;

const release = arg('release');
if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release)) throw new Error(`Not an Overture release: ${release}`);
const out = path.resolve(arg('out', 'public/data/agency-offices'));

const ports = (JSON.parse(fs.readFileSync('public/data/ports_index.json', 'utf8')) as { ports: Array<{ lat: number; lon: number }> }).ports;
const grid = new Map<string, Array<{ lat: number; lon: number }>>();
const square = (lat: number, lon: number) => `${Math.floor(lat)}_${Math.floor(lon)}`;
for (const p of ports) {
  const k = square(p.lat, p.lon);
  grid.set(k, [...(grid.get(k) ?? []), p]);
}
const nearPort = (lat: number, lon: number): boolean => {
  for (let i = -1; i <= 1; i += 1) {
    for (let j = -1; j <= 1; j += 1) {
      if (grid.get(square(lat + i, lon + j))?.some((p) => haversineNm(lat, lon, p.lat, p.lon) <= NEAR_PORT_NM)) return true;
    }
  }
  return false;
};

const best = new Map<string, OfficeListing & { role: Office['role'] }>();
for await (const line of readline.createInterface({ input: fs.createReadStream(arg('in')) })) {
  const row = JSON.parse(line) as OfficeListing;
  const role = officeRole(row);
  if (!role || !nearPort(row.lat, row.lon)) continue;
  // One firm, one entry per town-sized square; the better-known listing wins and borrows contacts.
  const key = `${firmKey(row.name)}@${Math.round(row.lat * 4)}_${Math.round(row.lon * 4)}`;
  const had = best.get(key);
  const [win, lose] = had && had.confidence >= row.confidence ? [had, row] : [{ ...row, role }, had];
  best.set(key, { ...win, web: win.web ?? lose?.web ?? null, tel: win.tel ?? lose?.tel ?? null });
}
if (best.size < LEAST_OFFICES) throw new Error(`Only ${best.size} offices found; the list is not replaced.`);

const cells = new Map<string, Office[]>();
for (const o of best.values()) {
  const address = [o.street, o.town].filter(Boolean).join(', ');
  const office: Office = {
    id: o.id,
    name: o.name.replace(/\s+/g, ' ').trim(),
    role: o.role,
    lat: Number(o.lat.toFixed(4)),
    lon: Number(o.lon.toFixed(4)),
    ...(o.web && /^https?:\/\//i.test(o.web) ? { web: o.web } : {}),
    ...(o.tel ? { tel: o.tel } : {}),
    ...(address ? { address } : {}),
    ...(o.country ? { country: o.country } : {}),
    ...(o.seen ? { seen: o.seen } : {}),
    ...(o.confidence < 0.5 ? { unsure: true as const } : {}),
  };
  const cell = officeCell(o.lat, o.lon);
  cells.set(cell, [...(cells.get(cell) ?? []), office]);
}

for (const offices of cells.values()) offices.sort((a, b) => a.id.localeCompare(b.id));
const roles = { agent: 0, maritime: 0, supply: 0 };
for (const o of best.values()) roles[o.role] += 1;
const pack = {
  index: {
    source: 'Overture Maps Foundation, places',
    sourceUrl: 'https://docs.overturemaps.org/guides/places/',
    licence: 'CDLA-Permissive-2.0 (Meta, Microsoft and others), Apache-2.0 (Foursquare)',
    release,
    offices: best.size,
    roles,
    cells: [...cells.keys()].sort(),
  },
  cells: Object.fromEntries(cells),
};
writeAgencyOffices(out, pack);
if (process.argv.includes('--pack')) fs.writeFileSync(arg('pack'), JSON.stringify(pack));
console.log(`${best.size} offices (${JSON.stringify(roles)}) in ${cells.size} files, Overture ${release}.`);
