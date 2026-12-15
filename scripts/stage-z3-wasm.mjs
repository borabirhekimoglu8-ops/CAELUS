/**
 * Stages the pinned Z3 5.5.0 WebAssembly runtime from `node_modules/z3-solver/build/`
 * into `public/wasm/` with strict SHA-256 verification and gzip compression so the
 * Cloudflare static asset stays strictly under 25 MiB (`~8.85 MiB`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const PINNED_Z3_SOLVER_VERSION = '5.5.0';
export const EXPECTED_Z3_BUILT_JS_SHA256 =
  'e80399eaa0b0c83259b07c36fd49151ab543f0847fe6d668ccdec90cc1112b6e';
export const EXPECTED_Z3_BUILT_WASM_SHA256 =
  'b3c9cf615f5e20101572fcd865e6e25f10a2b1194966a32a7d2231789d7ba1b0';

const MAX_CLOUDFLARE_ASSET_BYTES = 25 * 1024 * 1024;

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function stageZ3WasmAssets(repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const srcDir = path.join(repoRoot, 'node_modules', 'z3-solver', 'build');
  const srcJs = path.join(srcDir, 'z3-built.js');
  const srcWasm = path.join(srcDir, 'z3-built.wasm');
  const outDir = path.join(repoRoot, 'public', 'wasm');
  const outJs = path.join(outDir, 'z3-built.js');
  const outWasmGz = path.join(outDir, 'z3-built.wasm.data');
  const outStamp = path.join(outDir, 'z3-manifest.json');

  if (!fs.existsSync(srcJs) || !fs.existsSync(srcWasm)) {
    throw new Error(
      `[stage-z3-wasm] Missing z3-solver@${PINNED_Z3_SOLVER_VERSION} build artifacts in ${srcDir}. Run npm install.`
    );
  }

  // Fast skip if already staged with matching expected checksums
  if (fs.existsSync(outJs) && fs.existsSync(outWasmGz) && fs.existsSync(outStamp)) {
    try {
      const stamp = JSON.parse(fs.readFileSync(outStamp, 'utf8'));
      if (
        stamp.version === PINNED_Z3_SOLVER_VERSION &&
        stamp.js_sha256 === EXPECTED_Z3_BUILT_JS_SHA256 &&
        stamp.wasm_sha256 === EXPECTED_Z3_BUILT_WASM_SHA256
      ) {
        return stamp;
      }
    } catch {
      // Re-stage below
    }
  }

  const jsBuf = fs.readFileSync(srcJs);
  const actualJsHash = sha256Hex(jsBuf);
  if (actualJsHash !== EXPECTED_Z3_BUILT_JS_SHA256) {
    throw new Error(
      `[stage-z3-wasm] z3-built.js SHA-256 mismatch: expected ${EXPECTED_Z3_BUILT_JS_SHA256}, got ${actualJsHash}`
    );
  }

  const wasmBuf = fs.readFileSync(srcWasm);
  const actualWasmHash = sha256Hex(wasmBuf);
  if (actualWasmHash !== EXPECTED_Z3_BUILT_WASM_SHA256) {
    throw new Error(
      `[stage-z3-wasm] z3-built.wasm SHA-256 mismatch: expected ${EXPECTED_Z3_BUILT_WASM_SHA256}, got ${actualWasmHash}`
    );
  }

  const wasmGzBuf = zlib.gzipSync(wasmBuf, { level: 9 });
  if (wasmGzBuf.byteLength >= MAX_CLOUDFLARE_ASSET_BYTES) {
    throw new Error(
      `[stage-z3-wasm] Compressed z3-built.wasm.data (${wasmGzBuf.byteLength} bytes) exceeds 25 MiB cap`
    );
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outJs, jsBuf);
  fs.writeFileSync(outWasmGz, wasmGzBuf);

  const manifest = {
    version: PINNED_Z3_SOLVER_VERSION,
    js_bytes: jsBuf.byteLength,
    js_sha256: actualJsHash,
    wasm_raw_bytes: wasmBuf.byteLength,
    wasm_sha256: actualWasmHash,
    wasm_gzip_bytes: wasmGzBuf.byteLength,
    wasm_gzip_sha256: sha256Hex(wasmGzBuf),
  };
  fs.writeFileSync(outStamp, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const manifest = stageZ3WasmAssets();
    console.log(
      `[stage-z3-wasm] Verified Z3 ${manifest.version}: z3-built.js (${(manifest.js_bytes / 1024).toFixed(1)} KB) + z3-built.wasm.data (${(manifest.wasm_gzip_bytes / 1048576).toFixed(2)} MiB gzip < 25 MiB)`
    );
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
