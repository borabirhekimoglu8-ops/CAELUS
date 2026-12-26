// @vitest-environment node
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fillRuntimePin } from '../../scripts/fill-local-model-runtime.mjs';

const pin = JSON.parse(readFileSync(resolve(__dirname, '../../apps/desktop/src-tauri/local-model-runtime.json'), 'utf8'));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const LINUX = 'caelus-local-model-x86_64-unknown-linux-gnu';
const WINDOWS = 'caelus-local-model-x86_64-pc-windows-msvc.exe';

function release(sums: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'local-model-'));
  writeFileSync(join(dir, LINUX), 'linux binary');
  writeFileSync(join(dir, WINDOWS), 'windows binary!');
  writeFileSync(join(dir, 'SHA256SUMS'), sums);
  return dir;
}

describe('list of published on-device model runtimes', () => {
  it('takes address, size and SHA-256 from the released files', () => {
    const base = `https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/${pin.release_tag}/`;
    const filled = fillRuntimePin(pin, release(`${sha('linux binary')}  ${LINUX}\n${sha('windows binary!')} *${WINDOWS}\n`));
    expect(filled).toEqual({
      ...pin,
      assets: {
        'x86_64-pc-windows-msvc': { url: base + WINDOWS, sha256: sha('windows binary!'), bytes: 15 },
        'x86_64-unknown-linux-gnu': { url: base + LINUX, sha256: sha('linux binary'), bytes: 12 },
      },
    });
  });

  it('stops when a file is not the one SHA256SUMS lists, or when there is no binary', () => {
    expect(() => fillRuntimePin(pin, release(`${sha('other')}  ${LINUX}\n`))).toThrow(/SHA256SUMS says/);
    const empty = mkdtempSync(join(tmpdir(), 'local-model-'));
    writeFileSync(join(empty, 'SHA256SUMS'), '');
    expect(() => fillRuntimePin(pin, empty)).toThrow(/No caelus-local-model binary/);
  });
});
