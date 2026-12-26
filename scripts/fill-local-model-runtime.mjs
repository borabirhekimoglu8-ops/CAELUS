#!/usr/bin/env node
/**
 * Writes the published on-device model runtimes into apps/desktop/src-tauri/local-model-runtime.json.
 *
 *   node scripts/fill-local-model-runtime.mjs <folder> [<output file>]
 *
 * <folder> holds what the `local-model-runtime-v*` release holds: the binaries and SHA256SUMS. The
 * release job of desktop-local-model.yml runs this and adds the finished file to the release; for a
 * release that is already out, download its files into a folder and run it by hand.
 *
 * Size and SHA-256 are measured from the files, and each must match SHA256SUMS, so nothing in the
 * list is typed in.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PIN_FILE = resolve(import.meta.dirname, '../apps/desktop/src-tauri/local-model-runtime.json');
const RELEASES = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/';
const BINARY = /^caelus-local-model-([a-z0-9_]+(?:-[a-z0-9_]+){2,3})(?:\.exe)?$/;

export function fillRuntimePin(pin, folder) {
  const sums = new Map(
    readFileSync(join(folder, 'SHA256SUMS'), 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => {
        const [sha, name] = l.trim().split(/\s+\*?/);
        return [name, sha];
      })
  );
  const assets = {};
  for (const name of readdirSync(folder).sort()) {
    const target = BINARY.exec(name)?.[1];
    if (!target) continue;
    const bytes = readFileSync(join(folder, name));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sums.get(name) !== sha256) throw new Error(`${name}: SHA256SUMS says ${sums.get(name) ?? 'nothing'}, the file is ${sha256}`);
    assets[target] = { url: `${RELEASES}${pin.release_tag}/${name}`, sha256, bytes: bytes.length };
  }
  if (Object.keys(assets).length === 0) throw new Error(`No caelus-local-model binary in ${folder}`);
  return { ...pin, assets };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, output = PIN_FILE] = process.argv.slice(2);
  if (!folder) {
    console.error('Usage: node scripts/fill-local-model-runtime.mjs <folder> [<output file>]');
    process.exit(1);
  }
  const pin = JSON.parse(readFileSync(PIN_FILE, 'utf8'));
  if (process.env.TAG && process.env.TAG !== pin.release_tag) {
    throw new Error(`The tag is ${process.env.TAG}, but local-model-runtime.json expects ${pin.release_tag}`);
  }
  const filled = fillRuntimePin(pin, folder);
  writeFileSync(output, `${JSON.stringify(filled, null, 2)}\n`);
  console.log(`${output}: ${Object.keys(filled.assets).join(', ')}`);
}
