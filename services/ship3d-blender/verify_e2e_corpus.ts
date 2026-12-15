#!/usr/bin/env tsx
/**
 * End-to-end GitHub Actions verification for Stage 1 Headless Blender + Live OIDC + D1/KV queue.
 *
 * 1. Starts a local HTTP server hosting the EXACT production `handleCompanyApi` + `handleShip3dApi`
 *    backed by `node:sqlite` D1 + KV, verifying the LIVE GitHub Actions OIDC JWT against
 *    `https://token.actions.githubusercontent.com/.well-known/jwks`.
 * 2. Registers a company owner, creates 3 real test-corpus ships with their real IMO photos
 *    (`Stolt Pelican` IMO 9016882, `Venta Maersk` IMO 9775763, `Blue Star Myconos` IMO 9208679),
 *    and enqueues all 3 via `POST /api/v1/fleet/ship3d/jobs`.
 * 3. Runs `services/ship3d-blender/worker.mjs` with headless Blender 4.2 LTS + live OIDC token.
 * 4. Verifies `GET /api/v1/fleet/ship3d/:imo` returns `provenance: 'blender-base'`, valid `created_utc`,
 *    `< 5 MB` GLB size, LOA & beam within `< 1%` (parsed via `parseGlb` + `scenePositions`),
 *    and `"naval-rule"` tags in GLB extras.
 * 5. Also smoke-tests the remaining 3 hull archetypes (`bulk`, `passenger`, `catamaran`) in Blender.
 * 6. Saves the 3 corpus GLBs + `manifest.json` to `SHIP3D_CORPUS_OUT_DIR` for workflow artifact upload.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createD1, createKv } from '../../tests/helpers/d1Sqlite';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { handleShip3dApi } from '../../functions/api/v1/fleet/ship3d';
import { parseGlb, scenePositions } from '../../src/naval/gen3d/generativeGlbFit';
import { runBlenderWorker } from './worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = process.env.SHIP3D_CORPUS_OUT_DIR || path.join(os.tmpdir(), 'ship3d-corpus-out');
const BLENDER_BIN = process.env.BLENDER_BIN || 'blender';

const CORPUS_SHIPS = [
  {
    imo: '9016882',
    name: 'STOLT PELICAN',
    ship_type: 'chemical tanker',
    loa_m: 99.95,
    beam_m: 16.53,
    draft_m: 6.78,
    photo_rel: 'public/assets/ships/IMO_9016882.webp',
  },
  {
    imo: '9775763',
    name: 'VENTA MAERSK',
    ship_type: 'container ship',
    loa_m: 200.0,
    beam_m: 36.0,
    draft_m: 11.8,
    photo_rel: 'public/assets/ships/IMO_9775763.webp',
  },
  {
    imo: '9208679',
    name: 'BLUE STAR MYCONOS',
    ship_type: 'ropax ferry',
    loa_m: 141.0,
    beam_m: 21.0,
    draft_m: 5.4,
    photo_rel: 'public/assets/ships/IMO_9208679.webp',
  },
];

const EXTRA_HULL_SMOKE = [
  { imo: '1067110', name: 'BBC MALMO', ship_type: 'bulk carrier', loa_m: 159.0, beam_m: 23.0, draft_m: 6.5, photo_rel: 'public/assets/ships/IMO_1067110.webp' },
  { imo: '8607933', name: 'IDO EGE', ship_type: 'catamaran hsc', loa_m: 38.8, beam_m: 9.4, draft_m: 2.05, photo_rel: 'public/assets/ships/IMO_8607933.webp' },
  { imo: '9161560', name: 'CHAMPION JET 3', ship_type: 'passenger ship', loa_m: 86.0, beam_m: 26.0, draft_m: 3.6, photo_rel: 'public/assets/ships/IMO_9161560.webp' },
];

function measureGlbBounds(glbBytes: Uint8Array) {
  const { json, bin } = parseGlb(glbBytes);
  const pos = scenePositions(json, bin);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < minX) minX = pos[i];
    if (pos[i] > maxX) maxX = pos[i];
    if (pos[i + 1] < minY) minY = pos[i + 1];
    if (pos[i + 1] > maxY) maxY = pos[i + 1];
    if (pos[i + 2] < minZ) minZ = pos[i + 2];
    if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
  }
  return {
    loaM: maxX - minX,
    heightM: maxY - minY,
    beamM: maxZ - minZ,
    extras: (json.asset?.extras as Record<string, unknown> | undefined) ?? {},
  };
}

async function readBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(chunks);
}

async function main() {
  const env = { DB: createD1(), SHIP_PHOTOS: createKv() };

  const server = http.createServer(async (req, res) => {
    try {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const fullUrl = new URL(req.url || '/', origin);
      const method = (req.method || 'GET').toUpperCase();
      const bodyBuf = method === 'POST' || method === 'PUT' || method === 'PATCH' ? await readBody(req) : null;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }
      const webReq = new Request(fullUrl.toString(), {
        method,
        headers,
        ...(bodyBuf && bodyBuf.length > 0 ? { body: new Uint8Array(bodyBuf) } : {}),
      });
      const resp =
        (await handleCompanyApi(webReq, env as never, fullUrl.pathname)) ||
        (await handleShip3dApi(webReq, env as never, fullUrl.pathname));
      if (!resp) {
        res.statusCode = 404;
        res.end(JSON.stringify({ ok: false, error: 'NOT_FOUND' }));
        return;
      }
      res.statusCode = resp.status;
      resp.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await resp.arrayBuffer()));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[verify_e2e_corpus] Local D1/KV API listening on ${baseUrl}`);

  try {
    // 1. Register company owner + create company
    let cookie = '';
    const apiCall = async (method: string, p: string, body?: unknown, contentType = 'application/json') => {
      const isBin = body instanceof Uint8Array;
      const r = await fetch(`${baseUrl}${p}`, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined ? { 'Content-Type': contentType } : {}),
        },
        body: body === undefined ? undefined : isBin ? body : JSON.stringify(body),
      });
      const sc = r.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      return r;
    };

    const reg = await apiCall('POST', '/api/v1/auth/register', {
      email: 'ci-verifier@caelusmaritime.dev',
      password: 'caelus-ci-verification-password',
      display_name: 'CI Verifier',
    });
    assert.equal(reg.status, 201, 'register failed');

    const comp = await apiCall('POST', '/api/v1/companies', {
      legal_name: 'CAELUS Verification Fleet',
      country_iso2: 'TR',
      home_port_unlocode: 'TRIST',
    });
    assert.equal(comp.status, 201, 'company create failed');
    const cid = ((await comp.json()) as { company: { id: string } }).company.id;

    // 2. Create the 3 corpus ships, upload their real IMO photos, and enqueue Blender jobs
    for (const s of CORPUS_SHIPS) {
      const shipRes = await apiCall('POST', `/api/v1/companies/${cid}/ships`, {
        imo: s.imo,
        name: s.name,
        ship_type: s.ship_type,
        loa_m: s.loa_m,
        beam_m: s.beam_m,
        draft_m: s.draft_m,
      });
      assert.equal(shipRes.status, 201, `create ship ${s.imo} failed`);
      const sid = ((await shipRes.json()) as { ship: { id: string } }).ship.id;

      const photoBytes = new Uint8Array(fs.readFileSync(path.join(REPO_ROOT, s.photo_rel)));
      const upRes = await apiCall('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=starboard`, photoBytes, 'image/webp');
      assert.equal(upRes.status, 201, `upload photo ${s.imo} failed`);

      const enq = await apiCall('POST', '/api/v1/fleet/ship3d/jobs', {
        company_id: cid,
        imo: s.imo,
        vessel_name: s.name,
        ship_type: s.ship_type,
        loa_m: s.loa_m,
        beam_m: s.beam_m,
        draft_m: s.draft_m,
        stages: ['blender'],
      });
      assert.equal(enq.status, 202, `enqueue ${s.imo} failed`);
    }

    // 3. Run the EXACT Blender worker authenticating with LIVE GitHub Actions OIDC JWT!
    const processed = await runBlenderWorker({
      apiBase: baseUrl,
      maxJobs: 5,
      blenderBin: BLENDER_BIN,
      throwOnJobError: true,
    });
    assert.equal(processed.length, 3, `expected 3 processed jobs, got ${processed.length}`);

    // 4. Verify GET /api/v1/fleet/ship3d/:imo metadata + GLB binary + LOA/beam < 1% + < 5 MB + naval-rule extras
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const manifestShips = [];

    for (const s of CORPUS_SHIPS) {
      const metaRes = await fetch(`${baseUrl}/api/v1/fleet/ship3d/${s.imo}`);
      assert.equal(metaRes.status, 200);
      const meta = (await metaRes.json()) as {
        available: boolean;
        provenance: string;
        created_utc: string;
        job_id: string;
        bytes: number;
      };
      assert.equal(meta.available, true, `${s.imo} should be available`);
      assert.equal(meta.provenance, 'blender-base', `${s.imo} provenance must be blender-base`);
      assert.ok(meta.created_utc && meta.created_utc.includes('T'), `${s.imo} missing created_utc`);
      assert.ok(meta.bytes > 10_000 && meta.bytes < 5 * 1024 * 1024, `${s.imo} bytes out of range: ${meta.bytes}`);

      const glbRes = await fetch(`${baseUrl}/api/v1/fleet/ship3d/${s.imo}?format=glb`);
      assert.equal(glbRes.status, 200);
      assert.equal(glbRes.headers.get('x-caelus-3d-provenance'), 'blender-base');
      const glbBytes = new Uint8Array(await glbRes.arrayBuffer());
      const measured = measureGlbBounds(glbBytes);
      const loaErrPct = (Math.abs(measured.loaM - s.loa_m) / s.loa_m) * 100;
      const beamErrPct = (Math.abs(measured.beamM - s.beam_m) / s.beam_m) * 100;

      console.log(
        `[verify_e2e_corpus] IMO ${s.imo} (${s.name}): ${(glbBytes.byteLength / 1024).toFixed(1)} KB | ` +
          `LOA ${measured.loaM.toFixed(2)}m vs ${s.loa_m}m (${loaErrPct.toFixed(3)}%) | ` +
          `Beam ${measured.beamM.toFixed(2)}m vs ${s.beam_m}m (${beamErrPct.toFixed(3)}%)`
      );
      assert.ok(loaErrPct <= 1.0, `IMO ${s.imo} LOA error ${loaErrPct}% > 1%`);
      assert.ok(beamErrPct <= 1.0, `IMO ${s.imo} beam error ${beamErrPct}% > 1%`);
      assert.ok(
        JSON.stringify(measured.extras).includes('"naval-rule"'),
        `IMO ${s.imo} GLB extras must tag non-official dimensions as naval-rule`
      );

      const fileName = `IMO_${s.imo}.glb`;
      fs.writeFileSync(path.join(OUT_DIR, fileName), glbBytes);
      manifestShips.push({
        imo: s.imo,
        name: s.name,
        ship_type: s.ship_type,
        file: fileName,
        job_id: meta.job_id,
        provenance: meta.provenance,
        created_utc: meta.created_utc,
        bytes: glbBytes.byteLength,
        official: { loa_m: s.loa_m, beam_m: s.beam_m, draft_m: s.draft_m },
        measured: {
          loa_m: Number(measured.loaM.toFixed(3)),
          beam_m: Number(measured.beamM.toFixed(3)),
          height_m: Number(measured.heightM.toFixed(3)),
          loa_error_pct: Number(loaErrPct.toFixed(4)),
          beam_error_pct: Number(beamErrPct.toFixed(4)),
        },
        input: {
          imo: s.imo,
          vessel_name: s.name,
          ship_type: s.ship_type,
          loa_m: s.loa_m,
          beam_m: s.beam_m,
          draft_m: s.draft_m,
        },
      });
    }

    // 5. Smoke-test remaining 3 hull archetypes (bulk, catamaran, passenger) directly in Blender
    const smokeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-hull-smoke-'));
    try {
      for (const s of EXTRA_HULL_SMOKE) {
        const inpPath = path.join(smokeDir, `${s.imo}.json`);
        const outPath = path.join(smokeDir, `${s.imo}.glb`);
        fs.writeFileSync(inpPath, JSON.stringify(s));
        execFileSync(
          BLENDER_BIN,
          [
            '--background',
            '--factory-startup',
            '--python-exit-code',
            '1',
            '--python',
            path.join(__dirname, 'build_ship.py'),
            '--',
            '--input',
            inpPath,
            '--photo',
            path.join(REPO_ROOT, s.photo_rel),
            '--output',
            outPath,
          ],
          { encoding: 'utf8' }
        );
        const bytes = new Uint8Array(fs.readFileSync(outPath));
        const m = measureGlbBounds(bytes);
        assert.ok(bytes.byteLength < 5 * 1024 * 1024);
        assert.ok((Math.abs(m.loaM - s.loa_m) / s.loa_m) * 100 <= 1.0);
        assert.ok((Math.abs(m.beamM - s.beam_m) / s.beam_m) * 100 <= 1.0);
        console.log(
          `[verify_e2e_corpus] Hull archetype smoke OK: ${s.ship_type} (${s.imo}) ${(bytes.byteLength / 1024).toFixed(1)} KB`
        );
      }
    } finally {
      fs.rmSync(smokeDir, { recursive: true, force: true });
    }

    fs.writeFileSync(
      path.join(OUT_DIR, 'manifest.json'),
      JSON.stringify({ generated_utc: new Date().toISOString(), ships: manifestShips }, null, 2)
    );
    console.log(`[verify_e2e_corpus] ALL 3 CORPUS IMOs + ALL 6 HULL ARCHETYPES PASSED! Artifacts saved in ${OUT_DIR}`);
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
