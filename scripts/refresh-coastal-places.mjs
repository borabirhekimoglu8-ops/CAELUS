/**
 * Before the site is built: takes the newest list of coastal facilities published by
 * .github/workflows/agency-offices-build.yml if it is newer than the one in the repository.
 */
import fs from 'node:fs';
import path from 'node:path';

export const COAST_PACK_URL = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/coastal-places.json';
const FILE = /^(-?\d{1,3}_-?\d{1,3}|find\/[a-z0-9]{1,12})\.json$/;
const RELEASE = /^\d{4}-\d{2}-\d{2}\.\d+$/;

export function writeCoastalPlaces(dir, { index, files }) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'find'), { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  fs.writeFileSync(path.join(dir, 'index.json'), `${JSON.stringify(index, null, 1)}\n`);
}

/** Why a downloaded pack must not replace the current list, or `null` when it may. */
export function refuseCoastPack(pack, current) {
  const { index, files } = pack ?? {};
  if (!index || !files || !RELEASE.test(index.release ?? '')) return 'not a list of coastal places';
  if (index.release <= current.release) return `the list in the repository (${current.release}) is as new`;
  if (!Object.entries(files).every(([name, text]) => FILE.test(name) && typeof text === 'string' && text.startsWith('[\n['))) return 'it holds a file it should not';
  if (!(index.cells ?? []).length || !index.cells.every((c) => `${c}.json` in files)) return 'its files do not match its index';
  if (!(index.places >= current.places * 0.7)) return `it holds ${index.places} places, the current one ${current.places}`;
  return null;
}

export async function refreshCoastalPlaces(root, fetchFn = fetch) {
  const dir = path.join(root, 'public/data/coastal-places');
  try {
    const current = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const reply = await fetchFn(COAST_PACK_URL, { signal: AbortSignal.timeout(30_000) });
    if (!reply.ok) return `Coastal places kept at ${current.release}: HTTP ${reply.status}.`;
    const pack = await reply.json();
    const refused = refuseCoastPack(pack, current);
    if (refused) return `Coastal places kept at ${current.release}: ${refused}.`;
    writeCoastalPlaces(dir, pack);
    return `Coastal places updated to ${pack.index.release} (${pack.index.places}).`;
  } catch (error) {
    return `Coastal places kept as they are: ${error instanceof Error ? error.message : error}.`;
  }
}
