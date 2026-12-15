import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  canonicalizeRfc8785Jcs,
  computeJcsSha256,
  generateDeterministicUuidV7,
  sealJcsProvenanceEnvelope,
} from '../../src/core/rfc8785Jcs';
import {
  createBimcoSof,
  exportBimcoSof,
  fetchAgencyScorecard,
  ingestGlobalAgenciesBatch,
  listBimcoSof,
  queryGlobalAgencies,
  triggerDaemonAgencyHarvest,
  verifyDaemonCarbonInvariants,
} from '../../src/data/globalAgencySofClient';
import { setNetworkDisciplineMode, resetOfflineModeTelemetry } from '../../src/core/offlineModeController';
import { setDaemonBearerToken } from '../../src/core/daemonBridgeClient';

function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Could not determine ephemeral port')));
      }
    });
    srv.on('error', reject);
  });
}

function resolveOrBuildDaemonBinary(repoRoot: string, cargoTargetRoot: string): string {
  const daemonBinName = process.platform === 'win32' ? 'caelus_daemon.exe' : 'caelus_daemon';
  const envBin = (process.env.CAELUS_DAEMON_BIN || '').trim();
  const candidates = Array.from(
    new Set([
      ...(envBin ? [path.resolve(envBin)] : []),
      path.join(cargoTargetRoot, 'release', daemonBinName),
      path.join(cargoTargetRoot, 'debug', daemonBinName),
      path.join(repoRoot, 'target', 'release', daemonBinName),
      path.join(repoRoot, 'target', 'debug', daemonBinName),
    ])
  );
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  // Hermetic fallback: build the real daemon binary if neither release nor debug artifact exists yet.
  try {
    execFileSync('cargo', ['build', '-p', 'caelus_daemon', '--bin', 'caelus_daemon'], {
      cwd: repoRoot,
      env: { ...process.env, CARGO_TARGET_DIR: cargoTargetRoot },
      stdio: 'pipe',
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Required native daemon binary not found and automatic \`cargo build -p caelus_daemon --bin caelus_daemon\` failed (${detail}). ` +
        `Build it first with \`cargo build --release -p caelus_daemon\` ` +
        `(or point CAELUS_DAEMON_BIN / CARGO_TARGET_DIR to a built target). ` +
        `On Windows, also ensure \`duckdb.dll\` from \`target/release/build/libduckdb-sys-*/out/\` ` +
        `is next to \`caelus_daemon.exe\`. See docs/DATA_CONTRACTS.md (Windows Test Parity).`,
      { cause: err }
    );
  }
  const builtDebug = path.join(cargoTargetRoot, 'debug', daemonBinName);
  if (!fs.existsSync(builtDebug)) {
    throw new Error(
      `cargo build succeeded but ${builtDebug} was not found. ` +
        `Build it explicitly with \`cargo build --release -p caelus_daemon\`. See docs/DATA_CONTRACTS.md.`
    );
  }
  return builtDebug;
}

function mergeLoopbackNoProxy(current: string | undefined): string {
  const existing = (current || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return Array.from(new Set([...existing, '127.0.0.1', 'localhost', '::1'])).join(',');
}

async function waitForDaemonReady(
  origin: string,
  proc: ChildProcess,
  stderrChunks: string[],
  maxWaitMs = 20_000
): Promise<void> {
  let spawnFailure: string | null = null;
  let exitFailure: string | null = null;

  proc.once('error', (err) => {
    spawnFailure = err.message;
  });
  proc.once('exit', (code, signal) => {
    exitFailure = `code=${code ?? 'null'} signal=${signal ?? 'null'}`;
  });

  const start = performance.now();
  while (performance.now() - start < maxWaitMs) {
    if (spawnFailure) {
      throw new Error(`Failed to spawn caelus_daemon: ${spawnFailure}`);
    }
    if (exitFailure) {
      const stderrTail = stderrChunks.join('').trim().slice(-600);
      throw new Error(
        `caelus_daemon exited before becoming ready (${exitFailure})${stderrTail ? `: ${stderrTail}` : ''}`
      );
    }
    try {
      const resp = await fetch(`${origin}/api/health`);
      if (resp.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const stderrTail = stderrChunks.join('').trim().slice(-600);
  throw new Error(
    `Daemon at ${origin} did not become ready within ${maxWaitMs}ms.${stderrTail ? ` stderr: ${stderrTail}` : ''}`
  );
}

function findLean4Workspace(repoRoot: string, targetRoot: string): { bin: string; cwd: string } | null {
  const names = process.platform === 'win32' ? ['caelus_lean4_gate.exe', 'caelus_lean4_gate'] : ['caelus_lean4_gate'];
  const roots = Array.from(new Set([repoRoot, path.dirname(targetRoot)]));
  if (process.env.CAELUS_LEAN4_GATE_BIN) {
    const cwd =
      roots.find((root) =>
        fs.existsSync(path.join(root, 'verification', 'lean4', '.lake', 'build', 'lib', 'CaelusMaritime', 'KernelGate.olean'))
      ) ?? repoRoot;
    return { bin: process.env.CAELUS_LEAN4_GATE_BIN, cwd };
  }
  for (const root of roots) {
    for (const name of names) {
      const candidate = path.join(root, 'verification', 'lean4', '.lake', 'build', 'bin', name);
      if (fs.existsSync(candidate)) return { bin: candidate, cwd: root };
    }
  }
  return null;
}

function findDuckDbLibDirs(repoRoot: string, targetRoot: string): string[] {
  const libNames = ['libduckdb.so', 'libduckdb.dylib', 'duckdb.dll'];
  const matches = new Set<string>();

  const scan = (dir: string, depth: number): void => {
    if (!fs.existsSync(dir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((ent) => ent.isFile() && libNames.includes(ent.name))) {
      matches.add(dir);
    }
    if (depth >= 2) return;
    for (const ent of entries) {
      if (ent.isDirectory()) {
        scan(path.join(dir, ent.name), depth + 1);
      }
    }
  };

  const targetRoots = Array.from(new Set([targetRoot, path.join(repoRoot, 'target')]));
  for (const root of targetRoots) {
    scan(path.join(root, 'duckdb-download'), 0);
    for (const profile of ['release', 'debug']) {
      const profileDir = path.join(root, profile);
      if (libNames.some((name) => fs.existsSync(path.join(profileDir, name)))) {
        matches.add(profileDir);
      }
      // libduckdb-sys also copies libduckdb into its own OUT_DIR. That copy is the one that survives a
      // restored Rust cache, because `target/duckdb-download` is not part of the cached build output.
      const buildDir = path.join(profileDir, 'build');
      if (!fs.existsSync(buildDir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(buildDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.isDirectory() || !ent.name.startsWith('libduckdb-sys-')) continue;
        const outDir = path.join(buildDir, ent.name, 'out');
        if (libNames.some((name) => fs.existsSync(path.join(outDir, name)))) {
          matches.add(outDir);
        }
      }
    }
  }
  return Array.from(matches);
}

describe('CARBON V1 — Global Maritime Agencies, Transparent Scorecards, BIMCO SOF & RFC 8785 JCS Kernel', () => {
  const cargoTargetRoot = process.env.CARGO_TARGET_DIR
    ? path.resolve(process.env.CARGO_TARGET_DIR)
    : path.join(process.cwd(), 'target');
  const testSessionToken = crypto.randomBytes(32).toString('hex');
  let tempDir = '';
  let daemonPort = 0;
  let feedPort = 0;
  let daemonOrigin = '';
  let daemonProc: ChildProcess | null = null;

  beforeAll(async () => {
    // Allow localhost loopback fetches inside Vitest JSDOM fetch guard and bypass host HTTP proxies
    const noProxy = mergeLoopbackNoProxy(process.env.NO_PROXY || process.env.no_proxy);
    process.env.NO_PROXY = noProxy;
    process.env.no_proxy = noProxy;

    setNetworkDisciplineMode('ONLINE_OPT_IN', '2026-12-01T12:00:00.000Z');
    setDaemonBearerToken(testSessionToken);

    const daemonExe = resolveOrBuildDaemonBinary(process.cwd(), cargoTargetRoot);
    const duckDbLibDirs = findDuckDbLibDirs(process.cwd(), cargoTargetRoot);
    const daemonDir = path.dirname(daemonExe);
    if (
      process.platform === 'win32' &&
      !fs.existsSync(path.join(daemonDir, 'duckdb.dll')) &&
      duckDbLibDirs.length === 0
    ) {
      throw new Error(
        `Required Windows runtime library "duckdb.dll" was not found next to "${daemonExe}" ` +
          `or under "${cargoTargetRoot}/release/build/libduckdb-sys-*/out/". ` +
          `Without duckdb.dll, caelus_daemon.exe exits silently with STATUS_DLL_NOT_FOUND (0xC0000135). ` +
          `Copy duckdb.dll next to caelus_daemon.exe before running this suite.`
      );
    }

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-carbon-v1-test-'));
    daemonPort = await allocateFreePort();
    feedPort = await allocateFreePort();
    daemonOrigin = `http://127.0.0.1:${daemonPort}`;

    // Windows env keys are case-insensitive ('Path'); reuse the existing key so the override is not shadowed.
    const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    const prependPath = (current: string | undefined): string =>
      [...duckDbLibDirs, ...(current ? [current] : [])].join(path.delimiter);
    const lean4Workspace = findLean4Workspace(process.cwd(), cargoTargetRoot);

    const stderrChunks: string[] = [];
    daemonProc = spawn(daemonExe, [], {
      cwd: lean4Workspace?.cwd ?? process.cwd(),
      env: {
        ...process.env,
        NO_PROXY: noProxy,
        no_proxy: noProxy,
        ...(duckDbLibDirs.length > 0
          ? {
              LD_LIBRARY_PATH: prependPath(process.env.LD_LIBRARY_PATH),
              DYLD_LIBRARY_PATH: prependPath(process.env.DYLD_LIBRARY_PATH),
              [pathKey]: prependPath(process.env[pathKey]),
            }
          : {}),
        ...(lean4Workspace ? { CAELUS_LEAN4_GATE_BIN: lean4Workspace.bin } : {}),
        CAELUS_DAEMON_PORT: String(daemonPort),
        CAELUS_DATA_DIR: tempDir,
        CAELUS_DB_PATH: path.join(tempDir, 'test_world.db'),
        CAELUS_INBOX_DIR: path.join(tempDir, 'inbox'),
        CAELUS_DLQ_DIR: path.join(tempDir, 'dead_letter'),
        CAELUS_AIRGAP_STRICT: '1',
        CAELUS_SESSION_TOKEN: testSessionToken,
        CAELUS_HARVEST_TEST_LOOPBACK_ORIGIN: `http://127.0.0.1:${feedPort}`,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    daemonProc.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderrChunks.length < 32) {
        stderrChunks.push(chunk.toString());
      }
    });

    await waitForDaemonReady(daemonOrigin, daemonProc, stderrChunks);
  }, 180_000);

  afterAll(async () => {
    setDaemonBearerToken(null);
    resetOfflineModeTelemetry();
    if (daemonProc && !daemonProc.killed) {
      daemonProc.kill();
      await new Promise((r) => setTimeout(r, 250));
    }
    if (tempDir && fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore Windows file-handle release lag
      }
    }
  });

  it('1. Zero-Mock / Zero-Seed Startup & RFC 8785 (JCS) Cross-Language Cryptographic Parity', async () => {
    // Clean DB must have 0 synthetic/seed agency or SOF records
    const initialAgencies = await queryGlobalAgencies({}, { daemonOrigin });
    expect(initialAgencies.status).toBe(200);
    expect(initialAgencies.data?.count).toBe(0);
    expect(initialAgencies.data?.items).toEqual([]);

    const initialSof = await listBimcoSof({}, { daemonOrigin });
    expect(initialSof.count).toBe(0);

    // RFC 8785 JCS canonicalization edge cases (-0, 100.0 -> "100", UTF-16 key order, Unicode)
    const jcsSample = canonicalizeRfc8785Jcs({
      z_num: 100.0,
      a_zero: -0,
      m_str: 'Rotterdam — Søren\nLine2',
      b_arr: [true, false, null, 0.000001],
    });
    expect(jcsSample).toBe(
      '{"a_zero":0,"b_arr":[true,false,null,0.000001],"m_str":"Rotterdam — Søren\\nLine2","z_num":100}'
    );

    const env = sealJcsProvenanceEnvelope({
      source_url: 'https://www.fonasba.com/directory/nlrtm',
      verified_at_utc: '2026-12-01T10:00:00Z',
      payload: { unlocode: 'NLRTM', score: 100.0 },
    });
    expect(env.sha256_provenance).toMatch(/^[a-f0-9]{64}$/);
  });

  it('2. Idempotent Global Ingestion, Exact Rust<->TS JCS SHA-256 Match, FTS5, Cursor Pagination, ETag 304 & Dead-Letter Queue', async () => {
    const batchReport = await ingestGlobalAgenciesBatch(
      [
        {
          legal_name: 'Rotterdam Europort Maritime Agency B.V.',
          iso_country_code: 'NL',
          headquarters_unlocode: 'NLRTM',
          imo_company_number: '5814209',
          website_url: 'https://europort-agency.example.nl',
          ops_email: 'ops@europort-agency.example.nl',
          ops_phone_24_7: '+31 10 555 0199',
          accreditations: ['FONASBA_QAS', 'BIMCO', 'ISO_9001'],
          source_url: 'https://www.fonasba.com/members/nl-rotterdam-europort',
          verified_at_utc: '2026-12-01T10:15:00Z',
          port_coverage: [
            {
              unlocode: 'NLRTM',
              services: ['PORT_AGENCY', 'HUSBANDRY', 'BUNKER_COORDINATION', 'CUSTOMS_CLEARANCE'],
              is_branch_office: true,
              local_ops_email: 'rtm@europort-agency.example.nl',
              local_ops_phone_24_7: '+31 10 555 0199',
            },
            {
              unlocode: 'BEANR',
              services: ['PORT_AGENCY', 'CREW_CHANGE'],
              is_branch_office: false,
            },
          ],
        },
        {
          legal_name: 'Singapore Straits Hub Agency Pte. Ltd.',
          iso_country_code: 'SG',
          headquarters_unlocode: 'SGSIN',
          accreditations: ['FONASBA_QAS'],
          source_url: 'https://www.mpa.gov.sg/port-agencies/sgsin-straits',
          verified_at_utc: '2026-12-01T10:20:00Z',
          port_coverage: [
            {
              unlocode: 'SGSIN',
              services: ['PORT_AGENCY', 'BUNKER_COORDINATION', 'CREW_CHANGE'],
              is_branch_office: true,
            },
          ],
        },
        // Malformed item: invalid 3-letter country code & empty source_url -> must route to dead-letter queue!
        {
          legal_name: 'Invalid Country Agency',
          iso_country_code: 'XYZ',
          source_url: '',
        },
      ],
      { daemonOrigin }
    );

    expect(batchReport.accepted_count).toBe(2);
    expect(batchReport.rejected_count).toBe(1);
    expect(batchReport.upserted_agency_ids).toHaveLength(2);
    expect(batchReport.dead_letter_ids).toHaveLength(1);

    // Dead-letter JSONL log written to disk
    const dlqFile = path.join(tempDir, 'dead_letter', 'agencies_ingest_dlq.jsonl');
    expect(fs.existsSync(dlqFile)).toBe(true);

    // Re-ingesting the first agency with updated phone must be 100% idempotent (total count remains 2!)
    const nlAgencyId = batchReport.upserted_agency_ids[0];
    const expectedDeterministicId = generateDeterministicUuidV7(
      Date.parse('2026-12-01T10:15:00Z'),
      'agency:NL:rotterdam europort maritime agency b.v.:5814209'
    );
    expect(nlAgencyId).toBe(expectedDeterministicId);

    await ingestGlobalAgenciesBatch(
      [
        {
          agency_id: nlAgencyId,
          legal_name: 'Rotterdam Europort Maritime Agency B.V.',
          iso_country_code: 'NL',
          headquarters_unlocode: 'NLRTM',
          imo_company_number: '5814209',
          website_url: 'https://europort-agency.example.nl',
          ops_email: 'ops@europort-agency.example.nl',
          ops_phone_24_7: '+31 10 555 0200',
          accreditations: ['BIMCO', 'FONASBA_QAS', 'ISO_9001'],
          source_url: 'https://www.fonasba.com/members/nl-rotterdam-europort',
          verified_at_utc: '2026-12-01T11:00:00Z',
          port_coverage: [
            {
              unlocode: 'BEANR',
              services: ['CREW_CHANGE', 'PORT_AGENCY'],
              is_branch_office: false,
            },
            {
              unlocode: 'NLRTM',
              services: ['BUNKER_COORDINATION', 'CUSTOMS_CLEARANCE', 'HUSBANDRY', 'PORT_AGENCY'],
              is_branch_office: true,
              local_ops_email: 'rtm@europort-agency.example.nl',
              local_ops_phone_24_7: '+31 10 555 0199',
            },
          ],
        },
      ],
      { daemonOrigin }
    );

    // Verify exact Rust <-> TypeScript RFC 8785 JCS sha256_provenance parity
    const nlRes = await queryGlobalAgencies({ unlocode: 'BEANR' }, { daemonOrigin });
    expect(nlRes.status).toBe(200);
    expect(nlRes.data?.count).toBe(1);
    const nlRec = nlRes.data!.items[0];
    expect(nlRec.ops_phone_24_7).toBe('+31 10 555 0200');

    const tsCanonicalCheck = computeJcsSha256({
      agency_id: nlRec.agency_id,
      legal_name: nlRec.legal_name,
      iso_country_code: nlRec.iso_country_code,
      headquarters_unlocode: nlRec.headquarters_unlocode,
      imo_company_number: nlRec.imo_company_number,
      website_url: nlRec.website_url,
      ops_email: nlRec.ops_email,
      ops_phone_24_7: nlRec.ops_phone_24_7,
      accreditations: nlRec.accreditations,
      port_coverage: nlRec.port_coverage,
      source_url: nlRec.source_url,
      verified_at_utc: nlRec.verified_at_utc,
    });
    expect(nlRec.sha256_provenance).toBe(tsCanonicalCheck.sha256Hex);

    // Conditional ETag -> 304 Not Modified
    expect(nlRes.etag).toBeTruthy();
    const cached304 = await queryGlobalAgencies(
      { unlocode: 'BEANR' },
      { daemonOrigin, ifNoneMatch: nlRes.etag! }
    );
    expect(cached304.status).toBe(304);
    expect(cached304.data).toBeNull();

    // FTS5 query + Cursor pagination (limit=1 -> page1 + page2)
    const ftsHit = await queryGlobalAgencies({ q: 'Straits Singapore' }, { daemonOrigin });
    expect(ftsHit.data?.count).toBe(1);
    expect(ftsHit.data?.items[0].iso_country_code).toBe('SG');

    const page1 = await queryGlobalAgencies({ limit: 1 }, { daemonOrigin });
    expect(page1.data?.items).toHaveLength(1);
    expect(page1.data?.next_cursor).toBeTruthy();

    const page2 = await queryGlobalAgencies(
      { limit: 1, cursor: page1.data!.next_cursor! },
      { daemonOrigin }
    );
    expect(page2.data?.items).toHaveLength(1);
    expect(page2.data?.items[0].agency_id).not.toBe(page1.data!.items[0].agency_id);
  });

  it('3. Transparent Agency Scorecard (NULL before SOF, verified after SOF) & BIMCO SOF Laytime Seal + RFC 4180 CSV / RFC 8785 JSON Export', async () => {
    const listRes = await queryGlobalAgencies({ country: 'NL' }, { daemonOrigin });
    const agencyId = listRes.data!.items[0].agency_id;

    // Before any SOF is recorded, operational_reliability_score MUST be strictly null
    const cardBefore = await fetchAgencyScorecard(agencyId, 'NLRTM', { daemonOrigin });
    expect(cardBefore.accreditation_score).toBe(100);
    expect(cardBefore.service_breadth_score).toBe(50);
    expect(cardBefore.operational_reliability_score).toBeNull();
    expect(cardBefore.composite_score).not.toBeNull();

    // Create & cryptographically seal a BIMCO Statement of Facts (180 min total, 30 min weather deductible -> 150 min net laytime)
    const createdSof = await createBimcoSof(
      {
        vessel_imo: '9321483',
        unlocode: 'NLRTM',
        agency_id: agencyId,
        voyage_number: 'VOY-2026-88',
        berth_or_terminal: 'Europoort Terminal 4, Berth "North"',
        nor_tendered_utc: '2026-12-01T08:00:00Z',
        all_fast_utc: '2026-12-01T08:20:00Z',
        atd_utc: '2026-12-01T11:00:00Z',
        events: [
          {
            event_code: 'NOR_TENDERED',
            timestamp_utc: '2026-12-01T08:00:00Z',
            duration_minutes: 20,
            is_deductible: false,
            remarks_i18n_key: 'sof.remarks.nor_accepted',
            recorded_by: 'Master',
          },
          {
            event_code: 'WEATHER_STOPPAGE',
            timestamp_utc: '2026-12-01T09:10:00Z',
            duration_minutes: 30,
            is_deductible: true,
            remarks_i18n_key: 'sof.remarks.high_swell, "gusts > 35kt"',
            recorded_by: 'Port Agent',
          },
          {
            event_code: 'CARGO_COMPLETED',
            timestamp_utc: '2026-12-01T10:50:00Z',
            duration_minutes: 100,
            is_deductible: false,
          },
        ],
      },
      { daemonOrigin }
    );

    expect(createdSof.total_turnaround_minutes).toBe(180);
    expect(createdSof.deductible_delay_minutes).toBe(30);
    expect(createdSof.net_laytime_minutes).toBe(150);
    expect(createdSof.sha256_seal).toMatch(/^[a-f0-9]{64}$/);
    expect(createdSof.events).toHaveLength(3);

    // Scorecard now reflects verified operational reliability: 100 * (1 - 30/180) = 83.33
    const cardAfter = await fetchAgencyScorecard(agencyId, 'NLRTM', { daemonOrigin });
    expect(cardAfter.operational_reliability_score).toBeCloseTo(83.33, 2);

    // Export in RFC 8785 JCS JSON
    const jsonExport = await exportBimcoSof(createdSof.sof_id, 'json', { daemonOrigin });
    expect(jsonExport.contentType).toContain('application/json');
    const parsedExport = JSON.parse(jsonExport.body);
    expect(jsonExport.body).toBe(canonicalizeRfc8785Jcs(parsedExport));

    // Export in RFC 4180 CSV (CRLF line endings + escaped quotes/commas)
    const csvExport = await exportBimcoSof(createdSof.sof_id, 'csv', { daemonOrigin });
    expect(csvExport.contentType).toContain('text/csv');
    expect(csvExport.body.includes('\r\n')).toBe(true);
    expect(csvExport.body).toContain('"Europoort Terminal 4, Berth ""North"""');
    expect(csvExport.body).toContain('"sof.remarks.high_swell, ""gusts > 35kt"""');
  });

  it('4. Conditional ETag Directory Harvester (Air-Gap 403 -> Opt-In 200 -> Conditional 304) & SQLite STRICT Invariants Gate', async () => {
    const feedEtag = '"registry-v1-etag-991"';
    const feedPayload = JSON.stringify({
      agencies: [
        {
          legal_name: 'Yokohama Bay Maritime Services Co., Ltd.',
          iso_country_code: 'JP',
          headquarters_unlocode: 'JPYOK',
          accreditations: ['BIMCO'],
          source_url: 'https://mlit.go.jp/maritime/agencies/jpyok-bay',
          verified_at_utc: '2026-12-01T11:30:00Z',
          port_coverage: [
            {
              unlocode: 'JPYOK',
              services: ['PORT_AGENCY', 'HUSBANDRY'],
              is_branch_office: true,
            },
          ],
        },
      ],
    });

    const mockRegistryServer = http.createServer((req, res) => {
      if (req.headers['if-none-match'] === feedEtag) {
        res.statusCode = 304;
        res.setHeader('ETag', feedEtag);
        res.end();
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('ETag', feedEtag);
      res.end(feedPayload);
    });

    await new Promise<void>((resolve) => mockRegistryServer.listen(feedPort, '127.0.0.1', resolve));
    const feedUrl = `http://127.0.0.1:${feedPort}/directory.json`;

    try {
      // 0. Unauthenticated POST /api/airgap MUST fail closed with 401 Unauthorized
      const unauthAirgap = await fetch(`${daemonOrigin}/api/airgap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ airgap_strict: false }),
      });
      expect(unauthAirgap.status).toBe(401);

      // 1. Air-Gap strict=true must refuse remote harvest with HTTP 403
      await expect(
        triggerDaemonAgencyHarvest(feedUrl, 1, { daemonOrigin })
      ).rejects.toThrow(/403/);

      // 2. Authenticated operator explicitly opens air-gap -> 200 INGESTED
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${testSessionToken}`,
      };
      const openAirgap = await fetch(`${daemonOrigin}/api/airgap`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ airgap_strict: false }),
      });
      expect(openAirgap.status).toBe(200);

      // 2b. SSRF guard MUST still block metadata IPs, private RFC1918 IPs, and non-pinned loopback ports!
      await expect(
        triggerDaemonAgencyHarvest('http://169.254.169.254/latest/meta-data/', 0, { daemonOrigin })
      ).rejects.toThrow(/403/);
      await expect(
        triggerDaemonAgencyHarvest(`http://127.0.0.1:${daemonPort}/api/health`, 0, { daemonOrigin })
      ).rejects.toThrow(/403/);

      const firstHarvest = await triggerDaemonAgencyHarvest(feedUrl, 1, { daemonOrigin });
      expect(firstHarvest.status).toBe('INGESTED');

      // 3. Second harvest uses cached ETag -> NOT_MODIFIED_304
      const secondHarvest = await triggerDaemonAgencyHarvest(feedUrl, 1, { daemonOrigin });
      expect(secondHarvest.status).toBe('NOT_MODIFIED_304');

      // Re-arm strict air-gap
      await fetch(`${daemonOrigin}/api/airgap`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ airgap_strict: true }),
      });
    } finally {
      await new Promise<void>((resolve) => mockRegistryServer.close(() => resolve()));
    }

    // Mandatory Gate 4: Execute SQLite STRICT integrity, FK, provenance & scorecard invariants
    const inv = await verifyDaemonCarbonInvariants({ daemonOrigin });
    expect(inv).toEqual({
      ok: true,
      integrity_check: 'ok',
      foreign_key_violations: 0,
      invalid_provenance_count: 0,
      invalid_scorecard_count: 0,
    });
  });
});
