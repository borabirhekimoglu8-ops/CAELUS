/**
 * Before the site is built: takes the newest office list published by
 * .github/workflows/agency-offices-build.yml if it is newer than the one in the repository.
 */
import fs from 'node:fs';
import path from 'node:path';

export const PACK_URL = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/agency-offices.json';
const CELL = /^-?\d{1,3}_-?\d{1,3}$/;
const RELEASE = /^\d{4}-\d{2}-\d{2}\.\d+$/;

/** One file per 5-degree square, one office per line, so that a monthly change stays readable. */
export function writeAgencyOffices(dir, pack) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [cell, offices] of Object.entries(pack.cells)) {
    fs.writeFileSync(path.join(dir, `${cell}.json`), `[\n${offices.map((o) => JSON.stringify(o)).join(',\n')}\n]\n`);
  }
  fs.writeFileSync(path.join(dir, 'index.json'), `${JSON.stringify(pack.index, null, 1)}\n`);
}

/** Why a downloaded pack must not replace the current list, or `null` when it may. */
export function refusePack(pack, current) {
  const { index, cells } = pack ?? {};
  if (!index || !cells || !RELEASE.test(index.release ?? '')) return 'not an office list';
  if (index.release <= current.release) return `the list in the repository (${current.release}) is as new`;
  const names = Object.keys(cells);
  if (!names.every((n) => CELL.test(n) && Array.isArray(cells[n])) || names.sort().join() !== [...(index.cells ?? [])].sort().join()) return 'its files do not match its index';
  const count = names.reduce((n, c) => n + cells[c].length, 0);
  if (count !== index.offices || count < current.offices * 0.7) return `it holds ${count} offices, the current one ${current.offices}`;
  return null;
}

export async function refreshAgencyOffices(root, fetchFn = fetch) {
  const dir = path.join(root, 'public/data/agency-offices');
  try {
    const current = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const reply = await fetchFn(PACK_URL, { signal: AbortSignal.timeout(30_000) });
    if (!reply.ok) return `Agency offices kept at ${current.release}: HTTP ${reply.status}.`;
    const pack = await reply.json();
    const refused = refusePack(pack, current);
    if (refused) return `Agency offices kept at ${current.release}: ${refused}.`;
    writeAgencyOffices(dir, pack);
    return `Agency offices updated to ${pack.index.release} (${pack.index.offices}).`;
  } catch (error) {
    return `Agency offices kept as they are: ${error instanceof Error ? error.message : error}.`;
  }
}
