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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staged = path.join(root, '.wrangler-dist-app');
const inWorkersCi = process.env.WORKERS_CI === '1';

if (!inWorkersCi && fs.existsSync(path.join(staged, 'index.html'))) {
  console.log('[cf-workers-build] Using existing .wrangler-dist-app bundle.');
  process.exit(0);
}

const dist = path.join(root, 'dist');
if (inWorkersCi || !fs.existsSync(path.join(dist, 'index.html'))) {
  execSync('node scripts/stage-z3-wasm.mjs', { cwd: root, stdio: 'inherit' });
  execSync('npx vite build', { cwd: root, stdio: 'inherit' });
}

fs.rmSync(staged, { recursive: true, force: true });
fs.cpSync(dist, staged, { recursive: true });
// SPA fallback is handled by assets.not_found_handling; a _redirects file would loop.
fs.rmSync(path.join(staged, '_redirects'), { force: true });
console.log('[cf-workers-build] Staged dist/ into .wrangler-dist-app.');
