// @vitest-environment node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { clearHotCaelusNetworkCacheForTests } from '../../functions/api/v1/ais/_providers/caelusNetwork';
import { onRequestGet as aegeanGet } from '../../functions/api/v1/ais/aegean-marmara';
import { onRequestGet as trafficLiveGet } from '../../functions/api/v1/traffic/live';
import { onRequestGet as coverageGet } from '../../functions/api/v1/network/coverage';
import {
  onRequestPost as ingestPost,
  resetIngestRateLimiterForTests,
} from '../../functions/api/v1/network/ingest';
import { onRequestPost as registerPost } from '../../functions/api/v1/network/register';
import { computeNmeaChecksum } from '../../functions/api/v1/network/_aivdm';
import { createD1 } from '../helpers/d1Sqlite';

function findStationBinary(): string | null {
  const exe = process.platform === 'win32' ? 'caelus-station.exe' : 'caelus-station';
  const targetDir = process.env.CARGO_TARGET_DIR || path.resolve(process.cwd(), 'target');
  const candidates = [
    path.join(targetDir, 'debug', exe),
    path.join(targetDir, 'release', exe),
    path.resolve(process.cwd(), '../../target/debug', exe),
    path.resolve(process.cwd(), '../../target/release', exe),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function buildAegeanSampleNmeaFile(filePath: string): void {
  const uintBits = (v: number, w: number) => (((Math.round(v) % 2 ** w) + 2 ** w) % 2 ** w).toString(2).padStart(w, '0').slice(-w);
  const sintBits = (v: number, w: number) => (Math.round(v) < 0 ? 2 ** w + Math.round(v) : Math.round(v)).toString(2).padStart(w, '0').slice(-w);
  const pack = (bits: string) => {
    const fill = (6 - (bits.length % 6)) % 6;
    const pad = bits + '0'.repeat(fill);
    let out = '';
    for (let i = 0; i < pad.length; i += 6) {
      const val = Number.parseInt(pad.slice(i, i + 6), 2);
      out += String.fromCharCode(val < 40 ? val + 48 : val + 56);
    }
    const body = `AIVDM,1,1,,A,${out},${fill}`;
    return `!${body}*${computeNmeaChecksum(body)}`;
  };
  const v1 = pack(
    uintBits(1, 6) + uintBits(0, 2) + uintBits(271077101, 30) + uintBits(0, 4) + sintBits(0, 8) +
    uintBits(145, 10) + uintBits(1, 1) + sintBits(Math.round(26.215 * 600_000), 28) +
    sintBits(Math.round(38.352 * 600_000), 27) + uintBits(2750, 12) + uintBits(275, 9) + uintBits(15, 6) + uintBits(0, 25)
  );
  const v2 = pack(
    uintBits(1, 6) + uintBits(0, 2) + uintBits(237991202, 30) + uintBits(0, 4) + sintBits(0, 8) +
    uintBits(122, 10) + uintBits(1, 1) + sintBits(Math.round(23.642 * 600_000), 28) +
    sintBits(Math.round(37.942 * 600_000), 27) + uintBits(900, 12) + uintBits(90, 9) + uintBits(22, 6) + uintBits(0, 25)
  );
  // Include real recorded multi-part Type 5 as well
  const lines = [
    v1,
    v2,
    '!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D',
    '!AIVDM,2,2,3,B,88888888880,2*24',
  ];
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf-8');
}

function runBinAsync(
  bin: string,
  args: string[],
  timeoutMs = 20_000
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Command timed out: ${bin} ${args.join(' ')}`));
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
  });
}

describe('Task 08 E2E — Recorded NMEA over UDP -> caelus-station Rust binary -> ingest -> map source caelus-network', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-station-e2e-'));
  let server: http.Server | null = null;

  afterAll(async () => {
    clearHotCaelusNetworkCacheForTests();
    resetIngestRateLimiterForTests();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('replays NMEA sentences over UDP into caelus-station, verifies Rust Ed25519 gzip ingest, and surfaces ships as caelus-network', async () => {
    let binPath = findStationBinary();
    if (!binPath) {
      const build = spawnSync('cargo', ['build', '-p', 'caelus_station', '--bin', 'caelus-station'], {
        cwd: process.cwd(),
        env: { ...process.env },
        encoding: 'utf-8',
        timeout: 120_000,
      });
      expect(build.status).toBe(0);
      binPath = findStationBinary();
    }
    expect(binPath).toBeTruthy();

    const db = createD1();

    // Start local HTTP server wrapping the exact Cloudflare Worker handlers
    server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const rawBuf = Buffer.concat(chunks);
      const url = `http://127.0.0.1:${(server!.address() as { port: number }).port}${req.url || '/'}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
      }
      const webReq = new Request(url, {
        method: req.method || 'GET',
        headers,
        body: req.method === 'POST' ? rawBuf : undefined,
      });
      const ctx: PagesContext = { request: webReq, env: { DB: db }, params: {} };
      const pathname = new URL(url).pathname;

      let webResp: Response;
      if (pathname === '/api/v1/network/stations/register' && req.method === 'POST') {
        webResp = await registerPost(ctx);
      } else if (pathname === '/api/v1/network/ingest' && req.method === 'POST') {
        webResp = await ingestPost(ctx);
      } else if (pathname === '/api/v1/network/coverage') {
        webResp = await coverageGet(ctx);
      } else if (pathname === '/api/v1/ais/aegean-marmara') {
        webResp = await aegeanGet(ctx);
      } else if (pathname === '/api/v1/traffic/live') {
        webResp = await trafficLiveGet(ctx);
      } else {
        webResp = new Response('not found', { status: 404 });
      }
      res.statusCode = webResp.status;
      webResp.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await webResp.arrayBuffer()));
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const httpPort = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${httpPort}`;

    const keyFile = path.join(tmpDir, 'station-key.json');
    const nmeaFile = path.join(tmpDir, 'aegean-recorded.nmea');
    buildAegeanSampleNmeaFile(nmeaFile);

    // 1. keygen + register via real Rust binary (`caelus_vault` Ed25519) — async so local HTTP server stays responsive
    const regRun = await runBinAsync(binPath!, [
      'register',
      '--key-file',
      keyFile,
      '--endpoint',
      baseUrl,
      '--label',
      'E2E-UDP-Station',
      '--kind',
      'shore',
      '--lat',
      '38.3228',
      '--lon',
      '26.3014',
    ]);
    expect(regRun.status, `register stderr=${regRun.stderr}`).toBe(0);
    const regOut = JSON.parse(regRun.stdout) as { ok: boolean; station_id: string };
    expect(regOut.ok).toBe(true);
    expect(regOut.station_id).toMatch(/^stn_[0-9a-f]{24}$/);

    // 2. Launch `caelus-station run` bound to an ephemeral UDP port (`127.0.0.1:0`) and exit cleanly after 1 batch
    const udpPort = await new Promise<number>((resolve, reject) => {
      const child = spawn(
        binPath!,
        [
          'run',
          '--key-file',
          keyFile,
          '--udp',
          '127.0.0.1:0',
          '--endpoint',
          baseUrl,
          '--batch-max',
          '4',
          '--flush-ms',
          '400',
          '--once-batches',
          '1',
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      let stderrBuf = '';
      let stdoutBuf = '';
      let resolved = false;
      child.stdout.on('data', (d) => {
        stdoutBuf += String(d);
      });
      child.stderr.on('data', (d) => {
        stderrBuf += String(d);
        const m = /udp=127\.0\.0\.1:(\d+)/.exec(stderrBuf);
        if (m && !resolved) {
          resolved = true;
          const boundPort = Number(m[1]);
          // Replay recorded NMEA sentences over UDP asynchronously using `replay-udp`
          void runBinAsync(binPath!, [
            'replay-udp',
            '--file',
            nmeaFile,
            '--target',
            `127.0.0.1:${boundPort}`,
            '--delay-ms',
            '5',
          ]).then((replay) => {
            if (replay.status !== 0) {
              child.kill();
              reject(new Error(`replay-udp failed: ${replay.stderr}`));
            }
          }).catch((err) => {
            child.kill();
            reject(err);
          });
        }
      });
      child.on('exit', (code) => {
        if (code === 0 && stdoutBuf.includes('"ok":true')) {
          resolve(1);
        } else {
          reject(new Error(`caelus-station run exited ${code}: stdout=${stdoutBuf} stderr=${stderrBuf}`));
        }
      });
    });
    expect(udpPort).toBe(1);

    // 3. Verify ingested ships appear on the map feed as source `caelus-network` and public coverage shows 0.1° coords
    const [aegeanRes, covRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/ais/aegean-marmara`),
      fetch(`${baseUrl}/api/v1/network/coverage`),
    ]);
    expect(aegeanRes.status).toBe(200);
    const aegeanJson = (await aegeanRes.json()) as {
      ok: boolean;
      vessels: Array<{ mmsi: string; source_id: string; source_name: string }>;
    };
    expect(aegeanJson.ok).toBe(true);
    const v1 = aegeanJson.vessels.find((v) => v.mmsi === '271077101');
    const v2 = aegeanJson.vessels.find((v) => v.mmsi === '237991202');
    expect(v1?.source_id).toBe('caelus-network');
    expect(v2?.source_id).toBe('caelus-network');

    const covJson = (await covRes.json()) as {
      active_stations: number;
      live_vessels: number;
      stations: Array<{ station_id: string; lat: number; lon: number }>;
    };
    expect(covJson.active_stations).toBe(1);
    expect(covJson.live_vessels).toBe(2);
    expect(covJson.stations[0].lat).toBe(38.3);
    expect(covJson.stations[0].lon).toBe(26.3);
  }, 180_000);
});
