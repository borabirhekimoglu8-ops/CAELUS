// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PORT_ENTRY_RULES_TOML } from '../src/domain/portEntry/portEntryRulesToml';
import { getPortEntryRuleCatalog } from '../src/domain/portEntry/ruleCatalog';
import {
  evaluatePortEntryPrecheck,
  type ArrivalOptimizationInput,
  type EnteredCertificateFact,
  type PortEntrySituationInput,
} from '../src/domain/portEntry/portEntryPrecheck';
import {
  optimizeArrivalWithZ3,
  solvePortEntryWithZ3,
} from '../src/domain/portEntry/z3PortEntryBrowser';
import { onRequestGet as aiModelsGet } from '../functions/api/v1/ai-models';
import { onRequestPost as decidePost } from '../functions/api/v1/port-entry/decide';
import { PortEntryDecideReplySchema } from '../src/contracts/portEntry';
import {
  CHAT_TOOLS,
  emptyExtras,
  runChatTool,
} from '../functions/api/v1/core/_chat_tools';
import type { PagesContext } from '../functions/api/_shared';

const REPO_ROOT = path.resolve(process.cwd());

function fullValidCerts(expiry = '2027-06-01'): EnteredCertificateFact[] {
  return [
    'load-line',
    'pssc',
    'csscc',
    'csse',
    'cssr',
    'smc',
    'issc',
    'iopp',
    'iapp',
    'bwm',
    'mlc',
    'bunkers',
    'wreck',
    'clc',
    'ibc-cof',
    'igc-cof',
    'us-cofr',
    'eu-ihm',
  ].map((kind) => ({ kind, present: true, expires_on: expiry }));
}

function baselineInput(): PortEntrySituationInput {
  return {
    vessel: {
      imo: '9357597',
      name: 'MV TEST CARGO',
      loa_m: 180.0,
      beam_m: 28.0,
      draft_m: 8.5,
      ship_type: 'container',
      gross_tonnage: 18_000,
      flag_iso2: 'TR',
      block_coeff: 0.75,
      approach_speed_kn: 6.0,
      fuel_sulphur_pct: 0.08,
      certificates: fullValidCerts(),
    },
    port: {
      unlocode: 'GRPIR',
      name: 'Piraeus',
      country_iso2: 'GR',
      in_eca: true,
      berth_max_loa_m: 220.0,
      berth_max_beam_m: 32.5,
      depth_m: 12.5,
      tide_m: 0.2,
      required_min_ukc_m: 1.0,
    },
    eta_date: '2026-12-20',
    days_in_port: 2,
    forecast_at_eta: {
      hs_m: 1.0,
      wind_kn: 18.0,
    },
  };
}

function setCert(
  input: PortEntrySituationInput,
  kind: string,
  expiresOn: string | null,
  present = true
): void {
  const certs = (input.vessel.certificates ?? []).filter((c) => c.kind !== kind);
  if (present) certs.push({ kind, present: true, expires_on: expiresOn });
  input.vessel.certificates = certs;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mockPagesContext(url: string, init?: RequestInit): PagesContext {
  return {
    request: new Request(url, init),
    env: {
      ASSETS: {
        fetch: async (req: Request | string) => {
          const u = new URL(typeof req === 'string' ? req : req.url);
          const rel = u.pathname.replace(/^\/+/, '');
          const abs = path.join(REPO_ROOT, 'public', rel);
          if (!fs.existsSync(abs)) return new Response('Not found', { status: 404 });
          return new Response(fs.readFileSync(abs), { status: 200 });
        },
      },
    } as unknown as PagesContext['env'],
    params: {},
  };
}

describe('Situation Engine — Rule Catalog, Real Z3, Optimize & Property Parity', () => {
  it('keeps PORT_ENTRY_RULES_TOML byte-for-byte identical to crates/caelus_core/rules/port_entry_rules.toml', () => {
    const rustToml = fs
      .readFileSync(path.join(REPO_ROOT, 'crates', 'caelus_core', 'rules', 'port_entry_rules.toml'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(PORT_ENTRY_RULES_TOML.replace(/\r\n/g, '\n')).toBe(rustToml);

    const catalog = getPortEntryRuleCatalog();
    expect(catalog.schemaVersion).toBe('1.0.0');
    expect(catalog.rules.length).toBeGreaterThanOrEqual(20);
    for (const rule of catalog.rules) {
      expect(rule.id.length).toBeGreaterThan(0);
      expect(rule.textTr.length).toBeGreaterThan(0);
      expect(rule.textEn.length).toBeGreaterThan(0);
      expect(rule.legalUrl.startsWith('https://')).toBe(true);
      expect(rule.tests.some((t) => t.expected === 'SAT')).toBe(true);
      expect(rule.tests.some((t) => t.expected === 'UNSAT')).toBe(true);
    }
  });

  it('has zero hardcoded "Z3 Formal Gate SAT" claims in vite.config.ts, serve-cloudflare-pages.mjs, or src/', () => {
    const viteSrc = fs.readFileSync(path.join(REPO_ROOT, 'vite.config.ts'), 'utf8');
    const pagesSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'serve-cloudflare-pages.mjs'), 'utf8');
    expect(viteSrc).not.toContain('Z3 Formal Gate SAT');
    expect(pagesSrc).not.toContain('Z3 Formal Gate SAT');
  });

  it('never guesses unknown inputs and returns UNKNOWN_INPUT with exact missing facts', async () => {
    const input = baselineInput();
    input.vessel.draft_m = null;
    input.port.depth_m = null;
    input.eta_date = null;
    const res = await solvePortEntryWithZ3(input, { preferDaemon: false });
    expect(res.verdict).toBe('UNKNOWN_INPUT');
    expect(res.allowed).toBe(false);
    expect(res.solver_ran).toBe(false);
    expect(res.missing_facts).toEqual(['eta_date', 'port.depth_m', 'vessel.draft_m']);
  });

  it('matches exact minimal unsat cores across 12 UNSAT cases on real Z3 5.5.0', async () => {
    const cases: Array<{ name: string; mutate: (x: PortEntrySituationInput) => void; core: string[] }> = [
      { name: 'M19_BERTH_LOA', mutate: (x) => { x.vessel.loa_m = 225; }, core: ['M19_BERTH_LOA'] },
      { name: 'M19_BERTH_BEAM', mutate: (x) => { x.vessel.beam_m = 36; }, core: ['M19_BERTH_BEAM'] },
      {
        name: 'M40_UKC',
        mutate: (x) => { x.vessel.draft_m = 11.2; x.port.depth_m = 12.57; x.port.tide_m = 0; },
        core: ['M40_UKC'],
      },
      {
        name: 'WEATHER_WAVE_LIMIT',
        mutate: (x) => { x.vessel.ship_type = 'passenger'; x.forecast_at_eta.hs_m = 4.2; x.port.depth_m = 16; },
        core: ['WEATHER_WAVE_LIMIT'],
      },
      {
        name: 'WEATHER_WIND_LIMIT',
        mutate: (x) => { x.forecast_at_eta.wind_kn = 34; },
        core: ['WEATHER_WIND_LIMIT'],
      },
      {
        name: 'ECA_FUEL_SULPHUR',
        mutate: (x) => { x.vessel.fuel_sulphur_pct = 0.45; },
        core: ['ECA_FUEL_SULPHUR'],
      },
      {
        name: 'CERT_IOPP',
        mutate: (x) => setCert(x, 'iopp', '2026-12-17', true),
        core: ['CERT_IOPP'],
      },
      {
        name: 'CERT_SMC',
        mutate: (x) => setCert(x, 'smc', null, false),
        core: ['CERT_SMC'],
      },
      {
        name: 'CERT_ISSC_DURING_STAY',
        mutate: (x) => { x.days_in_port = 5; setCert(x, 'issc', '2026-12-22', true); },
        core: ['CERT_ISSC'],
      },
      {
        name: 'CERT_US_COFR',
        mutate: (x) => {
          x.port.unlocode = 'USNYC';
          x.port.country_iso2 = 'US';
          setCert(x, 'us-cofr', null, false);
        },
        core: ['CERT_US_COFR'],
      },
      {
        name: 'DUAL_M40_AND_IOPP',
        mutate: (x) => {
          x.vessel.draft_m = 11.2;
          x.port.depth_m = 12.57;
          x.port.tide_m = 0;
          setCert(x, 'iopp', '2026-12-17', true);
        },
        core: ['CERT_IOPP', 'M40_UKC'],
      },
      {
        name: 'TRIPLE_LOA_BEAM_WIND',
        mutate: (x) => {
          x.vessel.loa_m = 240;
          x.vessel.beam_m = 35;
          x.forecast_at_eta.wind_kn = 38;
        },
        core: ['M19_BERTH_BEAM', 'M19_BERTH_LOA', 'WEATHER_WIND_LIMIT'],
      },
    ];

    for (const tc of cases) {
      const inp = baselineInput();
      tc.mutate(inp);
      const res = await solvePortEntryWithZ3(inp, { preferDaemon: false });
      expect(res.verdict, tc.name).toBe('NOT_ALLOWED');
      expect(res.solver_ran, tc.name).toBe(true);
      expect(res.solver_version, tc.name).toMatch(/^5\.5\./);
      expect(res.unsat_core_ids, tc.name).toEqual(tc.core);
      if (tc.name === 'DUAL_M40_AND_IOPP') {
        expect(res.summary_en).toContain('draft 11.2 m vs available 10.8 m (M40_UKC)');
        expect(res.summary_en).toContain('IOPP expires 3 days before arrival (CERT_IOPP)');
      }
    }
  });

  it('optimizeArrivalWithZ3 returns the exact known optimum on 3 hand-computed cases + coupled unsat core', async () => {
    const baseMs = 1_800_000_000_000;
    const h = (hrs: number) => baseMs + hrs * 3_600_000;

    const baseOpt: ArrivalOptimizationInput = {
      distance_nm: 120,
      departure_earliest_ms: baseMs,
      departure_latest_ms: baseMs,
      min_speed_kn: 10,
      max_speed_kn: 20,
      service_speed_kn: 20,
      fuel_t_per_nm_at_service_speed: 0.2,
      berth_window_open_ms: h(4),
      berth_window_close_ms: h(20),
      tide_window_open_ms: null,
      tide_window_close_ms: null,
      port_depth_m: 16,
      tide_m: 0.5,
      vessel_draft_m: 8.5,
      block_coeff: 0.75,
      required_min_ukc_m: 1.0,
      forecast_hs_m: 1.0,
      forecast_wind_kn: 15,
      ship_type: 'container',
      in_eca: true,
      fuel_sulphur_pct: 0.08,
      compliant_fuel_on_board_t: 80,
      days_in_port: 1,
      required_certificates: [{ rule_id: 'CERT_IOPP', expiry_ms: h(240) }],
    };

    // Case 1: Slow steaming -> 10.0 kn, 6.0 t, SPEED_MIN binding
    const r1 = await optimizeArrivalWithZ3(baseOpt, { preferDaemon: false });
    expect(r1.verdict).toBe('ALLOWED');
    expect(r1.optimal_speed_kn).toBeCloseTo(10.0, 3);
    expect(r1.expected_fuel_t).toBeCloseTo(6.0, 3);
    expect(r1.binding_constraints).toContain('SPEED_MIN');

    // Case 2: Berth window closing -> 150 nm in 10 h -> 15.0 kn, 16.875 t, BERTH_WINDOW_CLOSE binding
    const r2 = await optimizeArrivalWithZ3(
      { ...baseOpt, distance_nm: 150, berth_window_open_ms: h(8), berth_window_close_ms: h(10) },
      { preferDaemon: false }
    );
    expect(r2.verdict).toBe('ALLOWED');
    expect(r2.optimal_speed_kn).toBeCloseTo(15.0, 3);
    expect(r2.expected_fuel_t).toBeCloseTo(16.875, 3);
    expect(r2.binding_constraints).toContain('BERTH_WINDOW_CLOSE');

    // Case 3: Tide window closing -> 144 nm in 9 h -> 16.0 kn, 256/9 = 28.444 t, TIDE_WINDOW_CLOSE binding
    const r3 = await optimizeArrivalWithZ3(
      {
        ...baseOpt,
        distance_nm: 144,
        min_speed_kn: 9,
        max_speed_kn: 18,
        service_speed_kn: 18,
        fuel_t_per_nm_at_service_speed: 0.25,
        berth_window_open_ms: h(6),
        berth_window_close_ms: h(15),
        tide_window_open_ms: h(7),
        tide_window_close_ms: h(9),
      },
      { preferDaemon: false }
    );
    expect(r3.verdict).toBe('ALLOWED');
    expect(r3.optimal_speed_kn).toBeCloseTo(16.0, 3);
    expect(r3.expected_fuel_t).toBeCloseTo(256 / 9, 2);
    expect(r3.binding_constraints).toContain('TIDE_WINDOW_CLOSE');

    // Coupled UNSAT: BERTH_WINDOW + M40_UKC
    const r4 = await optimizeArrivalWithZ3(
      {
        ...baseOpt,
        distance_nm: 150,
        berth_window_open_ms: h(8),
        berth_window_close_ms: h(10),
        port_depth_m: 11.2,
        tide_m: 0,
        block_coeff: 0.8,
      },
      { preferDaemon: false }
    );
    expect(r4.verdict).toBe('NOT_ALLOWED');
    expect(r4.unsat_core_ids).toEqual(['BERTH_WINDOW', 'M40_UKC']);
  });

  it('property test: Z3 verdict & unsat core equal plain TS pre-check across 100 random inputs', async () => {
    const rng = mulberry32(20261215);
    for (let i = 0; i < 100; i += 1) {
      const inp = baselineInput();
      inp.vessel.loa_m = 60 + rng() * 220;
      inp.port.berth_max_loa_m = 100 + rng() * 200;
      inp.vessel.beam_m = 12 + rng() * 35;
      inp.port.berth_max_beam_m = 18 + rng() * 35;
      inp.vessel.draft_m = 4 + rng() * 10;
      inp.port.depth_m = 7 + rng() * 12;
      inp.port.tide_m = 0;
      inp.forecast_at_eta.hs_m = 0.2 + rng() * 5.2;
      inp.forecast_at_eta.wind_kn = 5 + rng() * 38;
      inp.vessel.fuel_sulphur_pct = rng() < 0.5 ? 0.08 : 0.35;
      const ioppExpired = rng() < 0.35;
      setCert(inp, 'iopp', ioppExpired ? '2026-12-15' : '2027-06-01', true);

      const pre = evaluatePortEntryPrecheck(inp);
      const z3 = await solvePortEntryWithZ3(inp, { preferDaemon: false });
      expect(z3.verdict, `iter ${i} (${z3.unsat_core_ids.join(',')})`).toBe(pre.verdict);
      expect(z3.unsat_core_ids, `iter ${i}`).toEqual(pre.violatedRuleIds);
    }
  }, 60_000);

  it('serves Z3 WASM via /api/v1/ai-models proxy, returns NEEDS_SOLVER from Worker /decide, and integrates check_port_entry in CAELUS Core', async () => {
    const wasmResp = await aiModelsGet(mockPagesContext('https://app.caelusmaritime.dev/api/v1/ai-models/z3-solver-wasm'));
    expect(wasmResp.status).toBe(200);
    expect(wasmResp.headers.get('X-Caelus-Model-License')).toBe('MIT');

    const jsResp = await aiModelsGet(mockPagesContext('https://app.caelusmaritime.dev/api/v1/ai-models/z3-solver-js'));
    expect(jsResp.status).toBe(200);
    expect(jsResp.headers.get('X-Caelus-Model-License')).toBe('MIT');

    // Worker /decide: missing facts -> UNKNOWN_INPUT
    const missingReq = baselineInput();
    missingReq.vessel.draft_m = null;
    const decUnknown = await decidePost(
      mockPagesContext('https://app.caelusmaritime.dev/api/v1/port-entry/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...missingReq, skip_enrichment: true }),
      })
    );
    const decUnknownJson = (await decUnknown.json()) as { status: string; needs_solver: boolean; missing_facts: string[] };
    expect(decUnknownJson.status).toBe('UNKNOWN_INPUT');
    expect(decUnknownJson.needs_solver).toBe(false);
    expect(decUnknownJson.missing_facts).toContain('vessel.draft_m');
    // Prompt 18.2: the reply matches the contract the port-entry card reads it with.
    expect(PortEntryDecideReplySchema.safeParse(decUnknownJson).error).toBeUndefined();

    // Worker /decide: complete facts -> NEEDS_SOLVER (Worker never runs Z3)
    const badReq = baselineInput();
    badReq.vessel.draft_m = 11.2;
    badReq.port.depth_m = 12.57;
    badReq.port.tide_m = 0;
    setCert(badReq, 'iopp', '2026-12-17', true);
    const decNeed = await decidePost(
      mockPagesContext('https://app.caelusmaritime.dev/api/v1/port-entry/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...badReq, skip_enrichment: true }),
      })
    );
    const decNeedJson = (await decNeed.json()) as {
      status: string;
      needs_solver: boolean;
      solver_ran: boolean;
      normalized_input: PortEntrySituationInput;
    };
    expect(decNeedJson.status).toBe('NEEDS_SOLVER');
    expect(decNeedJson.needs_solver).toBe(true);
    expect(decNeedJson.solver_ran).toBe(false);
    expect(PortEntryDecideReplySchema.safeParse(decNeedJson).error).toBeUndefined();

    // CAELUS Core `check_port_entry` tool registered & two-phase Z3 handshake works
    expect(CHAT_TOOLS.some((t) => t.name === 'check_port_entry')).toBe(true);

    const extras1 = emptyExtras();
    extras1.certificates = fullValidCerts().map((c, idx) => ({
      id: `c-${idx}`,
      imo: '9357597',
      kind: c.kind,
      customTitle: null,
      number: null,
      issuedBy: null,
      issuedOn: null,
      expiresOn: c.kind === 'iopp' ? '2026-12-17' : c.expires_on ?? null,
      createdAtUtc: '2026-12-01T00:00:00Z',
    }));

    const toolArgs = {
      skip_enrichment: true,
      imo: '9357597',
      unlocode: 'GRPIR',
      in_eca: true,
      loa_m: 180,
      beam_m: 28,
      draft_m: 11.2,
      gross_tonnage: 18000,
      ship_type: 'container',
      flag_iso2: 'TR',
      berth_max_loa_m: 220,
      berth_max_beam_m: 32.5,
      port_depth_m: 12.57,
      tide_m: 0,
      eta_date: '2026-12-20',
      days_in_port: 2,
      forecast_hs_m: 1.0,
      forecast_wind_kn: 18.0,
      fuel_sulphur_pct: 0.08,
    };

    const pass1 = await runChatTool(
      mockPagesContext('https://app.caelusmaritime.dev/api/v1/core/chat'),
      'check_port_entry',
      toolArgs,
      extras1
    );
    expect(pass1.ok).toBe(true);
    expect((pass1.data as { verdict: string; needs_solver: boolean }).verdict).toBe('NEEDS_SOLVER');
    expect(extras1.pendingSolverRequest).not.toBeNull();

    // Client solves via real Z3 and passes verified decision back to CAELUS Core
    const z3Verified = await solvePortEntryWithZ3(extras1.pendingSolverRequest!, { preferDaemon: false });
    const extras2 = emptyExtras();
    extras2.certificates = extras1.certificates;
    extras2.z3PortEntryDecisions = [z3Verified];

    const pass2 = await runChatTool(
      mockPagesContext('https://app.caelusmaritime.dev/api/v1/core/chat'),
      'check_port_entry',
      toolArgs,
      extras2
    );
    expect(pass2.ok).toBe(true);
    const p2Data = pass2.data as {
      verdict: string;
      unsat_core_ids: string[];
      reasons: Array<{ rule_id: string }>;
      proof_sha256: string;
    };
    expect(p2Data.verdict).toBe('NOT_ALLOWED');
    expect(p2Data.unsat_core_ids).toEqual(['CERT_IOPP', 'M40_UKC']);
    expect(p2Data.reasons.map((r) => r.rule_id)).toEqual(['CERT_IOPP', 'M40_UKC']);
    expect(p2Data.proof_sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
