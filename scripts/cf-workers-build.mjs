/**
 * Builds and stages the app bundle for the `caelus` Cloudflare Worker (app.caelusmaritime.dev).
 * Used as the `build.command` of wrangler.jsonc and deploy/cloudflare/wrangler.app.jsonc so that
 * Cloudflare Workers Builds can deploy without a separate dashboard build command.
 * Outside Workers Builds, an already staged bundle (e.g. from the GitHub Actions artifact) is kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refreshAgencyOffices } from './refresh-agency-offices.mjs';
import { refreshCoastalPlaces } from './refresh-coastal-places.mjs';
import { ensureNotaryKey } from './notary-ensure-key.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staged = path.join(root, '.wrangler-dist-app');
const inWorkersCi = process.env.WORKERS_CI === '1';

if (!inWorkersCi && fs.existsSync(path.join(staged, 'index.html'))) {
  console.log('[cf-workers-build] Using existing .wrangler-dist-app bundle.');
  process.exit(0);
}

const dist = path.join(root, 'dist');
const distIndex = path.join(dist, 'index.html');
const hasFreshDist =
  fs.existsSync(distIndex) && Date.now() - fs.statSync(distIndex).mtimeMs < 10 * 60 * 1000;

if (!hasFreshDist) {
  // Offline or refused, the list in the repository is built in as it is.
  if (inWorkersCi) {
    console.log(`[cf-workers-build] ${await refreshAgencyOffices(root)}`);
    console.log(`[cf-workers-build] ${await refreshCoastalPlaces(root)}`);
  }
  execSync('node scripts/stage-z3-wasm.mjs', { cwd: root, stdio: 'inherit' });
  execSync('npx vite build', { cwd: root, stdio: 'inherit' });
} else if (inWorkersCi) {
  console.log('[cf-workers-build] Reusing fresh dist/ built earlier in this Workers CI run.');
}

fs.rmSync(staged, { recursive: true, force: true });
fs.cpSync(dist, staged, { recursive: true });
// SPA fallback is handled by assets.not_found_handling; a _redirects file would loop.
fs.rmSync(path.join(staged, '_redirects'), { force: true });
// Keep oversized optional ONNX asyncify WASM chunks excluded from Workers static assets (< 25 MiB limit).
const assetsIgnorePath = path.join(staged, '.assetsignore');
const ignoreEntry = 'assets/ort-wasm-simd-threaded.asyncify-*.wasm';
const existingIgnore = fs.existsSync(assetsIgnorePath) ? fs.readFileSync(assetsIgnorePath, 'utf8') : '';
if (!existingIgnore.includes(ignoreEntry)) {
  const prefix = existingIgnore.length > 0 && !existingIgnore.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(assetsIgnorePath, `${existingIgnore}${prefix}${ignoreEntry}\n`, 'utf8');
}
console.log('[cf-workers-build] Staged dist/ into .wrangler-dist-app.');
if (inWorkersCi) console.log(`[cf-workers-build] Notary signing key: ${ensureNotaryKey()}.`);
