#!/usr/bin/env node
/**
 * Builds `crates/caelus_calc_wasm` (`wasm32-unknown-unknown`) and generates browser/Node
 * ES module bindings via `wasm-bindgen 0.2.130`:
 * - `.wasm` binary + `manifest.json` -> `public/generated/caelus-calc/` (lazy fetched via `fetchWasmBytes`)
 * - `.js` + `.d.ts` glue            -> `src/wasm/generated/` (lazy dynamic-imported chunk; 0 KB in main entry)
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WASM_TARGET = path.join(
  REPO_ROOT,
  'target',
  'wasm32-unknown-unknown',
  'release',
  'caelus_calc_wasm.wasm'
);

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function buildCalcWasm(repoRoot = REPO_ROOT) {
  const publicDir = path.join(repoRoot, 'public', 'generated', 'caelus-calc');
  const glueDir = path.join(repoRoot, 'src', 'wasm', 'generated');
  const tmpDir = path.join(repoRoot, 'target', 'wasm-bindgen-out', 'caelus-calc');

  execFileSync(
    'cargo',
    ['build', '-p', 'caelus_calc_wasm', '--target', 'wasm32-unknown-unknown', '--release'],
    { cwd: repoRoot, stdio: 'inherit' }
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  execFileSync(
    'wasm-bindgen',
    [
      '--target',
      'web',
      '--out-dir',
      tmpDir,
      '--out-name',
      'caelus_calc_wasm',
      WASM_TARGET,
    ],
    { cwd: repoRoot, stdio: 'inherit' }
  );

  fs.mkdirSync(publicDir, { recursive: true });
  fs.mkdirSync(glueDir, { recursive: true });

  // Clean stale JS/d.ts from publicDir if present
  for (const stale of ['caelus_calc_wasm.js', 'caelus_calc_wasm.d.ts', 'caelus_calc_wasm_bg.wasm.d.ts']) {
    const p = path.join(publicDir, stale);
    if (fs.existsSync(p)) fs.rmSync(p);
  }

  const wasmPath = path.join(publicDir, 'caelus_calc_wasm_bg.wasm');
  const jsPath = path.join(glueDir, 'caelus_calc_wasm.js');
  const dtsPath = path.join(glueDir, 'caelus_calc_wasm.d.ts');

  fs.copyFileSync(path.join(tmpDir, 'caelus_calc_wasm_bg.wasm'), wasmPath);
  const generatedJs = fs.readFileSync(path.join(tmpDir, 'caelus_calc_wasm.js'), 'utf8');
  fs.writeFileSync(jsPath, `/* oxlint-disable */\n${generatedJs}`, 'utf8');
  fs.copyFileSync(path.join(tmpDir, 'caelus_calc_wasm.d.ts'), dtsPath);

  const wasmBuf = fs.readFileSync(wasmPath);
  const jsBuf = fs.readFileSync(jsPath);
  const wasmGz = zlib.gzipSync(wasmBuf, { level: 9 });
  const jsGz = zlib.gzipSync(jsBuf, { level: 9 });

  const manifest = {
    crate: 'caelus_calc_wasm',
    wasm_bindgen: '0.2.130',
    wasm_url: '/generated/caelus-calc/caelus_calc_wasm_bg.wasm',
    wasm_raw_bytes: wasmBuf.byteLength,
    wasm_gzip_bytes: wasmGz.byteLength,
    wasm_sha256: sha256Hex(wasmBuf),
    js_file: 'src/wasm/generated/caelus_calc_wasm.js',
    js_raw_bytes: jsBuf.byteLength,
    js_gzip_bytes: jsGz.byteLength,
    js_sha256: sha256Hex(jsBuf),
  };
  fs.writeFileSync(path.join(publicDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const manifest = buildCalcWasm();
  console.log(
    `[build-calc-wasm] caelus_calc_wasm built: wasm ${(manifest.wasm_raw_bytes / 1024).toFixed(1)} KB raw / ${(manifest.wasm_gzip_bytes / 1024).toFixed(1)} KB gzip, js ${(manifest.js_raw_bytes / 1024).toFixed(1)} KB raw (${manifest.wasm_sha256.slice(0, 12)}...)`
  );
}
