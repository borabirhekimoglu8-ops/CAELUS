#!/usr/bin/env node
/**
 * CAELUS Stage 1 Headless Blender Worker (`services/ship3d-blender/worker.mjs`).
 *
 * Authenticates to the CAELUS Cloudflare Worker using a keyless GitHub Actions OIDC JWT
 * (audience `caelus-ship3d`, zero pasted secrets), leases up to `SHIP3D_MAX_JOBS` queued
 * `blender` jobs, downloads each vessel's real photo, runs headless Blender (`build_ship.py`),
 * and uploads the verified `< 5 MB` `.glb` back to `/api/v1/fleet/ship3d/jobs/:id/result`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_SCRIPT = path.join(__dirname, 'build_ship.py');
const OIDC_AUDIENCE = 'caelus-ship3d';

export async function requestGitHubOidcToken(audience = OIDC_AUDIENCE, env = process.env, fetchImpl = fetch) {
  if (env.CAELUS_OIDC_TOKEN) {
    return env.CAELUS_OIDC_TOKEN.trim();
  }
  const reqUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const reqToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!reqUrl || !reqToken) {
    throw new Error('ACTIONS_ID_TOKEN_REQUEST_URL/TOKEN unavailable (ensure permissions: id-token: write)');
  }
  const sep = reqUrl.includes('?') ? '&' : '?';
  const res = await fetchImpl(`${reqUrl}${sep}audience=${encodeURIComponent(audience)}`, {
    headers: { Authorization: `Bearer ${reqToken}`, Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`OIDC token request failed: HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data?.value) throw new Error('OIDC token response missing value');
  return String(data.value);
}

function extensionFromContentType(ct) {
  const s = (ct || '').toLowerCase();
  if (s.includes('png')) return '.png';
  if (s.includes('webp')) return '.webp';
  return '.jpg';
}

export async function runBlenderWorker(opts = {}) {
  const apiBase = (opts.apiBase || process.env.CAELUS_API_BASE || 'https://app.caelusmaritime.dev').replace(/\/+$/, '');
  const maxJobs = Math.max(1, Number(opts.maxJobs || process.env.SHIP3D_MAX_JOBS || '5') || 5);
  const blenderBin = opts.blenderBin || process.env.BLENDER_BIN || 'blender';
  const fetchImpl = opts.fetchImpl || fetch;

  const token = opts.oidcToken || (await requestGitHubOidcToken(OIDC_AUDIENCE, process.env, fetchImpl));
  const authHeaders = { Authorization: `Bearer ${token}` };

  const processed = [];

  for (let i = 0; i < maxJobs; i++) {
    const nextRes = await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/next?stage=blender`, {
      method: 'GET',
      headers: { ...authHeaders, Accept: 'application/json' },
    });

    if (nextRes.status === 404) {
      console.log(`[ship3d-blender] Endpoint ${apiBase}/api/v1/fleet/ship3d/jobs/next not deployed yet (404); exiting cleanly.`);
      break;
    }
    if (!nextRes.ok) {
      const text = await nextRes.text().catch(() => '');
      throw new Error(`Failed to poll next blender job: HTTP ${nextRes.status} ${text}`);
    }

    const payload = await nextRes.json();
    const job = payload?.job;
    if (!job) {
      console.log(`[ship3d-blender] Queue empty after processing ${processed.length} job(s).`);
      break;
    }

    console.log(`[ship3d-blender] Processing job ${job.id} (IMO ${job.imo}, attempt ${job.attempts})...`);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `caelus-blender-${job.imo}-`));
    try {
      const photoUrl = job.photo_url.startsWith('http') ? job.photo_url : `${apiBase}${job.photo_url}`;
      const photoRes = await fetchImpl(photoUrl, { headers: authHeaders });
      if (!photoRes.ok) {
        throw new Error(`Failed to fetch job photo: HTTP ${photoRes.status}`);
      }
      const photoBuf = Buffer.from(await photoRes.arrayBuffer());
      const photoExt = extensionFromContentType(photoRes.headers.get('content-type'));
      const photoFile = path.join(tmpDir, `photo${photoExt}`);
      const inputFile = path.join(tmpDir, 'input.json');
      const outputGlb = path.join(tmpDir, `IMO_${job.imo}.glb`);

      fs.writeFileSync(photoFile, photoBuf);
      fs.writeFileSync(inputFile, JSON.stringify({ imo: job.imo, ...(job.input || {}) }, null, 2));

      const stdout = execFileSync(
        blenderBin,
        ['--background', '--factory-startup', '--python-exit-code', '1', '--python', BUILD_SCRIPT, '--', '--input', inputFile, '--photo', photoFile, '--output', outputGlb],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
      );
      const summaryLine = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith('{') && l.endsWith('}'))
        .pop();
      console.log(`[ship3d-blender] Blender completed IMO ${job.imo}: ${summaryLine || 'ok'}`);

      const glbBuf = fs.readFileSync(outputGlb);
      const uploadRes = await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': 'model/gltf-binary',
        },
        body: glbBuf,
      });
      if (!uploadRes.ok) {
        const errText = await uploadRes.text().catch(() => '');
        throw new Error(`Upload failed: HTTP ${uploadRes.status} ${errText}`);
      }
      const uploadJson = await uploadRes.json();
      processed.push({ id: job.id, imo: job.imo, status: 'done', bytes: glbBuf.byteLength, upload: uploadJson });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ship3d-blender] Job ${job.id} failed: ${msg}`);
      await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'failed', error: msg.slice(0, 480) }),
      }).catch(() => undefined);
      processed.push({ id: job.id, imo: job.imo, status: 'failed', error: msg });
      if (opts.throwOnJobError) throw err;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return processed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBlenderWorker()
    .then((list) => {
      console.log(`[ship3d-blender] Done. Processed ${list.length} job(s).`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
