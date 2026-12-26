/**
 * Builds `dist-desktop/` for the Tauri app (apps/desktop) from the web build in `dist/`.
 *
 * The web build stays exactly as it is. Two things differ in the desktop copy, both to keep
 * the Windows installer under 25 MB:
 *
 * 1. `wasm/z3-built.wasm.data` holds the raw Z3 WebAssembly instead of the gzip copy. Tauri
 *    compresses every embedded asset with brotli, which packs the raw binary far smaller than
 *    gzip does. The loader in `src/core/z3RouteSolver.ts` already accepts both forms.
 * 2. The photo-to-3D vessel mask model (`models/u2netp.onnx`), the ONNX Runtime WebAssembly, the
 *    HiGHS optimizer WebAssembly, the world coastline for sea routes (`geo/coast-pack.json`) and the measured ports (`ports/`: model and air photo) are left out of the installer. The app downloads them from
 *    https://app.caelusmaritime.dev the first time they are used, checks each against the SHA-256
 *    recorded here and keeps them in the app's cache (see `src/platform/dataAccess.ts`). Workers
 *    ask the main window for them (`src/platform/workerWasmAsset.ts`).
 * 3. The coastal facilities and agency offices (`data/`) are left out too. They change monthly, so
 *    the app asks the live site and keeps the last answer for offline use.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EXPECTED_Z3_BUILT_WASM_SHA256 } from './stage-z3-wasm.mjs';

export const DESKTOP_ON_DEMAND_MANIFEST = 'desktop-on-demand.json';
/** Monthly/annual data: too large for the installer and rebuilt on the site, so fetched live by the app. */
export const DESKTOP_LIVE_DATA = ['data/coastal-places', 'data/agency-offices', 'data/holidays'];

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function contentTypeFor(file) {
  if (file.endsWith('.wasm')) return 'application/wasm';
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

export function prepareDesktopDist(repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const webDist = path.join(repoRoot, 'dist');
  const outDir = path.join(repoRoot, 'dist-desktop');
  if (!fs.existsSync(path.join(webDist, 'index.html'))) {
    throw new Error('[prepare-desktop-dist] dist/index.html yok. Önce `npm run build` çalıştırın.');
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.cpSync(webDist, outDir, { recursive: true });

  // 1. Raw Z3 WebAssembly, verified against the pinned hash.
  const rawZ3 = fs.readFileSync(path.join(repoRoot, 'node_modules', 'z3-solver', 'build', 'z3-built.wasm'));
  const z3Hash = sha256Hex(rawZ3);
  if (z3Hash !== EXPECTED_Z3_BUILT_WASM_SHA256) {
    throw new Error(`[prepare-desktop-dist] z3-built.wasm SHA-256 uyuşmuyor: ${z3Hash}`);
  }
  fs.writeFileSync(path.join(outDir, 'wasm', 'z3-built.wasm.data'), rawZ3);

  // 2. Assets fetched on first use instead of being bundled.
  const assetsDir = path.join(outDir, 'assets');
  const ortWasm = fs
    .readdirSync(assetsDir)
    .filter((name) => /^ort-wasm-simd-threaded-[\w-]+\.wasm$/.test(name))
    .map((name) => `/assets/${name}`);
  if (ortWasm.length !== 1) {
    throw new Error(`[prepare-desktop-dist] ONNX Runtime WebAssembly bulunamadı ya da birden fazla: ${ortWasm.join(', ')}`);
  }
  const highsWasm = fs
    .readdirSync(assetsDir)
    .filter((name) => /^highs-[\w-]+\.wasm$/.test(name))
    .map((name) => `/assets/${name}`);
  if (highsWasm.length !== 1) {
    throw new Error(`[prepare-desktop-dist] HiGHS WebAssembly bulunamadı ya da birden fazla: ${highsWasm.join(', ')}`);
  }
  // The small port.json stays, so that the app can name the port's source without a connection.
  const ports = fs
    .readdirSync(path.join(outDir, 'ports'), { recursive: true })
    .map((name) => `/ports/${String(name).split(path.sep).join('/')}`)
    .filter((name) => /\.(pack|webp)$/.test(name))
    .sort();
  if (ports.length === 0) throw new Error('[prepare-desktop-dist] Ölçülmüş liman dosyaları bulunamadı.');
  const onDemandPaths = [
    '/models/u2netp.onnx',
    '/assets/ibl/aegean_daylight.hdr',
    '/data/wpi_pub150_by_unlocode.json',
    '/data/vessels_index.json',
    '/geo/coast-pack.json',
    ...ortWasm,
    ...highsWasm,
    ...ports,
  ];
  const assets = onDemandPaths.map((urlPath) => {
    const file = path.join(outDir, urlPath.slice(1));
    const bytes = fs.readFileSync(file);
    fs.rmSync(file);
    return { path: urlPath, sha256: sha256Hex(bytes), bytes: bytes.byteLength, contentType: contentTypeFor(urlPath) };
  });

  for (const dir of DESKTOP_LIVE_DATA) {
    const folder = path.join(outDir, dir);
    if (!fs.existsSync(folder)) throw new Error(`[prepare-desktop-dist] ${dir} bulunamadı.`);
    fs.rmSync(folder, { recursive: true });
  }

  const live = DESKTOP_LIVE_DATA.map((dir) => `/${dir}/`);
  const manifest = { version: 1, source: 'https://app.caelusmaritime.dev', assets, live };
  fs.writeFileSync(path.join(outDir, DESKTOP_ON_DEMAND_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = prepareDesktopDist();
  const mib = manifest.assets.reduce((sum, a) => sum + a.bytes, 0) / 1048576;
  console.log(
    `[prepare-desktop-dist] dist-desktop hazır. İlk kullanımda indirilecek: ${manifest.assets.length} dosya, ${mib.toFixed(2)} MiB.`
  );
}
