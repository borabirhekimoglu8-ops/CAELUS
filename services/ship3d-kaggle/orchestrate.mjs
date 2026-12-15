#!/usr/bin/env node
/**
 * CAELUS Stage 2 Kaggle Pixal3D Orchestrator (`services/ship3d-kaggle/orchestrate.mjs`).
 *
 * Because GitHub Actions OIDC tokens are unavailable inside Kaggle kernels:
 *   1. Checks `KAGGLE_USERNAME` and `KAGGLE_KEY`. If either is missing, logs `"Kaggle not configured"` and exits 0.
 *   2. Authenticates to CAELUS using GitHub Actions OIDC (`audience=caelus-ship3d`) and pulls up to
 *      `MAX_JOBS_PER_RUN` (4) queued `pixal3d` jobs (respecting Kaggle's ~30 h/week free T4 quota).
 *   3. Downloads each ship's real photo, runs permissive Apache-2.0 U²-Net-p cutout preprocessing
 *      (never RMBG-2.0), stages a private Kaggle batch dataset, pushes `pixal3d_worker.ipynb`,
 *      polls until completion (stopping cleanly before 8.5 h), downloads generated GLBs, fits each to
 *      official LOA/beam + verifies `photoProfileCheck.ts`, and uploads results back via OIDC.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requestGitHubOidcToken } from '../ship3d-blender/worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_JOBS_PER_RUN = Math.min(4, Math.max(1, Number(process.env.KAGGLE_MAX_JOBS || '4') || 4));
const MAX_WAIT_MS = Math.floor(8.5 * 3600 * 1000);
const POLL_INTERVAL_MS = 30_000;

export function isKaggleConfigured(env = process.env) {
  const user = String(env.KAGGLE_USERNAME || '').trim();
  const key = String(env.KAGGLE_KEY || '').trim();
  return user.length > 0 && key.length > 0;
}

export async function runKaggleOrchestrator(opts = {}) {
  const env = opts.env || process.env;
  const log = opts.log || ((m) => console.log(m));

  if (!isKaggleConfigured(env)) {
    log('Kaggle not configured');
    return { configured: false, processed: 0 };
  }

  const username = String(env.KAGGLE_USERNAME).trim();
  const apiBase = (opts.apiBase || env.CAELUS_API_BASE || 'https://app.caelusmaritime.dev').replace(/\/+$/, '');
  const fetchImpl = opts.fetchImpl || fetch;
  const step0Benchmark = opts.step0Benchmark === true || env.CAELUS_STEP0_BENCHMARK === 'true';

  const token = step0Benchmark ? null : opts.oidcToken || (await requestGitHubOidcToken('caelus-ship3d', env, fetchImpl));
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-kaggle-batch-'));
  const datasetDir = path.join(workDir, 'dataset');
  const kernelDir = path.join(workDir, 'kernel');
  const outputDir = path.join(workDir, 'output');
  fs.mkdirSync(datasetDir, { recursive: true });
  fs.mkdirSync(kernelDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const jobs = [];
  const photoSides = new Map();

  try {
    const repoRoot = path.resolve(__dirname, '..', '..');
    const sharpMod = await import('sharp').catch(() => null);
    const { buildPermissiveCutoutForPixal3d, fitAndVerifyPixal3dGlb } = await import('./preprocess_and_fit.ts');

    const decodeImageToRgba = async (buf) => {
      if (!sharpMod?.default) throw new Error('sharp image decoder unavailable');
      const { data, info } = await sharpMod.default(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { width: info.width, height: info.height, rgba: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
    };

    if (step0Benchmark) {
      // Step 0 feasibility spike corpus: Stolt Pelican + Venta Maersk
      const step0Corpus = [
        { id: 'step0_9016882', imo: '9016882', input: { loa_m: 99.95, beam_m: 16.53, ship_type: 'chemical tanker' }, photo: path.join(repoRoot, 'public/assets/ships/IMO_9016882.webp') },
        { id: 'step0_9775763', imo: '9775763', input: { loa_m: 200.0, beam_m: 36.0, ship_type: 'container ship' }, photo: path.join(repoRoot, 'public/assets/ships/IMO_9775763.webp') },
      ];
      for (const item of step0Corpus) {
        const rgba = await decodeImageToRgba(fs.readFileSync(item.photo));
        const { pngBytes, photoSide } = await buildPermissiveCutoutForPixal3d({
          image: rgba,
          loaMeters: item.input.loa_m,
          vesselType: item.input.ship_type,
        });
        const cutFile = `${item.id}.png`;
        fs.writeFileSync(path.join(datasetDir, cutFile), pngBytes);
        photoSides.set(item.id, photoSide);
        jobs.push({ id: item.id, imo: item.imo, cutout_file: cutFile, input: item.input });
      }
    } else {
      for (let i = 0; i < MAX_JOBS_PER_RUN; i++) {
        const res = await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/next?stage=pixal3d`, {
          headers: { ...authHeaders, Accept: 'application/json' },
        });
        if (res.status === 404) {
          log('[ship3d-kaggle] Queue endpoint not deployed yet (404); exiting cleanly.');
          return { configured: true, processed: 0 };
        }
        if (!res.ok) throw new Error(`Failed polling pixal3d job: HTTP ${res.status}`);
        const payload = await res.json();
        const job = payload?.job;
        if (!job) break;

        try {
          const photoUrl = job.photo_url.startsWith('http') ? job.photo_url : `${apiBase}${job.photo_url}`;
          const photoRes = await fetchImpl(photoUrl, { headers: authHeaders });
          if (!photoRes.ok) throw new Error(`Photo fetch HTTP ${photoRes.status}`);
          const rgba = await decodeImageToRgba(Buffer.from(await photoRes.arrayBuffer()));
          const { pngBytes, photoSide } = await buildPermissiveCutoutForPixal3d({
            image: rgba,
            loaMeters: Number(job.input?.loa_m || 100),
            vesselType: job.input?.ship_type ?? null,
          });
          const cutFile = `${job.id}.png`;
          fs.writeFileSync(path.join(datasetDir, cutFile), pngBytes);
          photoSides.set(job.id, photoSide);
          jobs.push({ id: job.id, imo: job.imo, cutout_file: cutFile, input: job.input });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'failed', error: `PREPROCESS_FAILED:${msg.slice(0, 400)}` }),
          }).catch(() => undefined);
        }
      }
    }

    if (jobs.length === 0) {
      log('[ship3d-kaggle] No queued pixal3d jobs; skipping Kaggle GPU push to preserve weekly quota.');
      return { configured: true, processed: 0 };
    }

    // Write Kaggle batch dataset metadata + manifest
    const datasetSlug = `${username}/caelus-ship3d-batch`;
    fs.writeFileSync(
      path.join(datasetDir, 'manifest.json'),
      JSON.stringify({ mode: step0Benchmark ? 'step0_benchmark' : 'queue', jobs }, null, 2)
    );
    fs.writeFileSync(
      path.join(datasetDir, 'dataset-metadata.json'),
      JSON.stringify({ title: 'caelus-ship3d-batch', id: datasetSlug, licenses: [{ name: 'CC0-1.0' }] }, null, 2)
    );

    const kaggleEnv = { ...env, KAGGLE_USERNAME: username, KAGGLE_KEY: String(env.KAGGLE_KEY).trim() };
    try {
      execFileSync('kaggle', ['datasets', 'version', '-p', datasetDir, '-m', `CAELUS batch (${jobs.length} ships)`, '--dir-mode', 'zip'], {
        env: kaggleEnv,
        stdio: 'inherit',
      });
    } catch {
      execFileSync('kaggle', ['datasets', 'create', '-p', datasetDir, '--dir-mode', 'zip'], {
        env: kaggleEnv,
        stdio: 'inherit',
      });
    }

    // Prepare kernel metadata with the configured Kaggle username
    const metaRaw = fs.readFileSync(path.join(__dirname, 'kernel-metadata.json'), 'utf8');
    fs.writeFileSync(path.join(kernelDir, 'kernel-metadata.json'), metaRaw.replaceAll('__KAGGLE_USERNAME__', username));
    fs.copyFileSync(path.join(__dirname, 'pixal3d_worker.ipynb'), path.join(kernelDir, 'pixal3d_worker.ipynb'));

    const kernelSlug = `${username}/caelus-ship3d-pixal3d`;
    execFileSync('kaggle', ['kernels', 'push', '-p', kernelDir], { env: kaggleEnv, stdio: 'inherit' });

    // Poll Kaggle kernel until complete or < 8.5 h runtime guard
    const tStart = Date.now();
    let finalState = 'timeout';
    while (Date.now() - tStart < MAX_WAIT_MS) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      const statusOut = execFileSync('kaggle', ['kernels', 'status', kernelSlug], { env: kaggleEnv, encoding: 'utf8' });
      const lower = statusOut.toLowerCase();
      if (lower.includes('complete')) {
        finalState = 'complete';
        break;
      }
      if (lower.includes('error') || lower.includes('cancel')) {
        finalState = 'error';
        break;
      }
    }

    if (finalState !== 'complete') {
      throw new Error(`Kaggle kernel did not complete cleanly (state=${finalState})`);
    }

    execFileSync('kaggle', ['kernels', 'output', kernelSlug, '-p', outputDir], { env: kaggleEnv, stdio: 'inherit' });
    const resultsFile = path.join(outputDir, 'results.json');
    const summary = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : { results: [] };

    if (step0Benchmark) {
      log(`[ship3d-kaggle] Step 0 T4 Benchmark Summary:\n${JSON.stringify(summary, null, 2)}`);
      return { configured: true, processed: (summary.results || []).length, summary };
    }

    let uploaded = 0;
    for (const item of summary.results || []) {
      const job = jobs.find((j) => j.id === item.id);
      if (!job) continue;
      if (item.status !== 'done' || !item.glb_file || !fs.existsSync(path.join(outputDir, item.glb_file))) {
        await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'failed', error: item.error || 'KAGGLE_PIXAL3D_FAILED' }),
        });
        continue;
      }

      const rawGlb = new Uint8Array(fs.readFileSync(path.join(outputDir, item.glb_file)));
      const fitted = await fitAndVerifyPixal3dGlb({
        rawGlb,
        loaMeters: Number(job.input?.loa_m || 100),
        beamMeters: Number(job.input?.beam_m || 20),
        vesselType: job.input?.ship_type ?? null,
        bowSide: job.input?.bow_side ?? 'auto',
        photoSide: photoSides.get(job.id) ?? null,
      });

      if (!fitted.ok) {
        await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'failed', error: fitted.reason }),
        });
        continue;
      }

      const up = await fetchImpl(`${apiBase}/api/v1/fleet/ship3d/jobs/${encodeURIComponent(job.id)}/result`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'model/gltf-binary' },
        body: fitted.glbBytes,
      });
      if (up.ok) uploaded++;
    }

    return { configured: true, processed: uploaded };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runKaggleOrchestrator()
    .then((r) => {
      if (r.configured) console.log(`[ship3d-kaggle] Finished. Processed ${r.processed} job(s).`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
