/**
 * Gives the app Worker its notary signing key once (prompt 31, 6.4; owner's decision of 22 Dec 2026).
 * Called by cf-workers-build.mjs, because only Cloudflare Workers Builds holds a token for the Worker.
 *
 * It acts only on a production build of main, and only when the Worker certainly has no key. The private key
 * goes from the generator into `wrangler secret put` through memory: it is never printed or written to disk.
 * The server then shows the public half at /api/v1/notary/keys (unpublished_key); sealing opens once that is
 * added to src/domain/notary/publishedKeys.ts. A failure here never fails the deploy.
 *
 * To replace a key: set valid_until_utc on the old entry, delete the secret in Cloudflare, deploy.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SECRET = 'CAELUS_NOTARY_SIGNING_KEY';
const WORKER = 'caelus';
const GENERATOR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'notary-new-key.mjs');

/** Runs a command quietly: its output is returned, never shown. */
const quietly = (cmd, args, input = '') =>
  execFileSync(cmd, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120_000 });

/** @returns {'not-production' | 'exists' | 'created' | 'failed'} */
export function ensureNotaryKey(env = process.env, run = quietly) {
  if (env.WORKERS_CI !== '1' || env.WORKERS_CI_BRANCH !== 'main') return 'not-production';
  const wrangler = (args, input) => run('npx', ['--yes', 'wrangler@4', 'secret', ...args, '--name', WORKER], input);
  try {
    const secrets = JSON.parse(wrangler(['list', '--format', 'json']));
    // An unexpected answer is not proof that there is no key, and a key must never be overwritten.
    if (!Array.isArray(secrets) || secrets.some((s) => typeof s?.name !== 'string')) return 'failed';
    if (secrets.some((s) => s.name === SECRET)) return 'exists';
    wrangler(['put', SECRET], run(process.execPath, [GENERATOR]));
    return 'created';
  } catch {
    // The reason is left out on purpose: the error of a failed command could carry its input.
    return 'failed';
  }
}
