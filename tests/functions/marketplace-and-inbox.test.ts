// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { INBOX_DOMAIN_PROOFS_SCHEMA_SQL, MARKETPLACE_INBOX_SCHEMA_SQL, ensureMarketplaceSchema } from '../../functions/api/v1/marketplace/_schema';
import { handleMarketplaceApi } from '../../functions/api/v1/marketplace/router';
import {
  handleInboxApi,
  handleInboundCompanyEmail,
  type ForwardableEmailMessageLike,
} from '../../functions/api/v1/inbox/router';
import { openCompanyRawEmail, type CompanyVaultKeyMaterial } from '../../functions/api/v1/inbox/_vault_crypto';
import type { SealedRecord } from '../../src/domain/compliance/crypto-pqc-vault';
import { evaluateEntityEvidence, type EvidenceKind } from '../../src/domain/entities/evidenceChain';
import { extractFromLocalMailFolder } from '../../src/domain/inbox/maritimeEmailExtractor';
import { createD1, createKv } from '../helpers/d1Sqlite';
import { buildTenSampleMaritimeEmails } from '../fixtures/inbox-sample-emails';

const ORIGIN = 'https://app.caelusmaritime.dev';

function createApiClient(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, route: string, body?: unknown, extraHeaders: Record<string, string> = {}) => {
    const req = new Request(ORIGIN + route, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const pathname = route.split('?')[0];
    const res =
      (await handleCompanyApi(req, env as never, pathname)) ??
      (await handleMarketplaceApi(req, env as never, pathname)) ??
      (await handleInboxApi(req, env as never, pathname));
    if (!res) throw new Error(`No handler matched ${method} ${pathname}`);
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    const data = (await res.json()) as any;
    return { status: res.status, body: data };
  };
}

function bytesToReadableStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe('Task 10 — Port-Call RFQ Marketplace, Inbox-to-Company-Twin & Beachhead Coverage', () => {
  it('keeps the worker 0007 schema byte-identical to db/d1/0007_marketplace_and_inbox.sql', () => {
    const file = fs
      .readFileSync(path.join(__dirname, '../../db/d1/0007_marketplace_and_inbox.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(MARKETPLACE_INBOX_SCHEMA_SQL).toBe(file);
  });

  it('keeps the inbox domain-proof schema byte-identical to db/d1/0008_inbox_domain_proofs.sql', () => {
    const file = fs
      .readFileSync(path.join(__dirname, '../../db/d1/0008_inbox_domain_proofs.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(INBOX_DOMAIN_PROOFS_SCHEMA_SQL).toBe(file);
  });

  it('AC 1 + AC 3: owner opens RFQ with cert check -> two claimed/verified agents offer -> viewer blocked -> owner accepts -> port call + activity evidence + Final DA variance + beachhead scoreboard', async () => {
    const db = createD1();
    const env = { DB: db, SHIP_PHOTOS: createKv() };
    await ensureMarketplaceSchema(db);

    const owner = createApiClient(env);
    const ownerViewer = createApiClient(env);
    const agent1 = createApiClient(env);
    const agent2 = createApiClient(env);
    const outsiderAgent = createApiClient(env);

    // 1. Register Owner company + ship (`IMO 9074729`, bulk carrier, 24000 GT)
    expect(
      (await owner('POST', '/api/v1/auth/register', { email: 'owner@aegean-ops.test', password: 'owner strong pass 10', display_name: 'Owner Ops' })).status
    ).toBe(201);
    const ownerCo = await owner('POST', '/api/v1/companies', {
      legal_name: 'Anatolia Bulk Carriers A.S.',
      country_iso2: 'TR',
      home_port_unlocode: 'TRMER',
    });
    expect(ownerCo.status).toBe(201);
    const ownerCompanyId = ownerCo.body.company.id as string;

    // Invite a viewer into the owner company (for AC 3 role checks!)
    const viewerInvite = await owner('POST', `/api/v1/companies/${ownerCompanyId}/invites`, { role: 'viewer', note: 'Read-only analyst' });
    expect(viewerInvite.status).toBe(201);
    await ownerViewer('POST', '/api/v1/auth/register', { email: 'viewer@aegean-ops.test', password: 'viewer strong pass 10', display_name: 'Viewer User' });
    expect((await ownerViewer('POST', '/api/v1/invites/accept', { code: viewerInvite.body.invite.code })).body.role).toBe('viewer');

    const shipRes = await owner('POST', `/api/v1/companies/${ownerCompanyId}/ships`, {
      imo: '9074729',
      name: 'ANATOLIA STAR',
      ship_type: 'Bulk Carrier',
      flag_iso2: 'MT',
      loa_m: 179.9,
      beam_m: 28.4,
      gross_tonnage: 24000,
      build_year: 2018,
    });
    expect(shipRes.status).toBe(201);
    const shipId = shipRes.body.ship.id as string;

    // 2. Register Agent 1, Agent 2 (claimed/verified Task 09 entities at TRMER), and Outsider (unclaimed)
    await agent1('POST', '/api/v1/auth/register', { email: 'ops@kilikya-agency.test', password: 'agent1 strong pass 10', display_name: 'Agent One' });
    const a1Co = await agent1('POST', '/api/v1/companies', { legal_name: 'Kilikya Maritime Agency Ltd', country_iso2: 'TR', home_port_unlocode: 'TRMER' });
    const agent1CompanyId = a1Co.body.company.id as string;

    await agent2('POST', '/api/v1/auth/register', { email: 'ops@toros-agency.test', password: 'agent2 strong pass 10', display_name: 'Agent Two' });
    const a2Co = await agent2('POST', '/api/v1/companies', { legal_name: 'Toros Port Agency A.S.', country_iso2: 'TR', home_port_unlocode: 'TRMER' });
    const agent2CompanyId = a2Co.body.company.id as string;

    await outsiderAgent('POST', '/api/v1/auth/register', { email: 'ops@unverified.test', password: 'outsider strong pass', display_name: 'Outsider' });
    const outCo = await outsiderAgent('POST', '/api/v1/companies', { legal_name: 'Unclaimed Broker Ltd', country_iso2: 'TR', home_port_unlocode: 'TRMER' });
    const outsiderCompanyId = outCo.body.company.id as string;

    const nowIso = new Date().toISOString();
    // Seed Task 09 entities for TRMER: Agent 1 (claimed + registry), Agent 2 (claimed + registry), Tug, Pilot, Authority, Unclaimed Agent
    await db.batch([
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES (?, 'agent', 'Kilikya Maritime Agency Ltd', 'TR', 'TRMER', ?, ?, ?)`)
        .bind('ent:trmer:kilikya', agent1CompanyId, nowIso, nowIso),
      db.prepare(`INSERT INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json) VALUES ('ev:reg:kilikya', 'ent:trmer:kilikya', 'registry', 'https://mersis.gtb.gov.tr', ?, '{}')`).bind(nowIso),
      db.prepare(`INSERT INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json) VALUES ('ev:clm:kilikya', 'ent:trmer:kilikya', 'claimed', 'https://cloudflare-dns.com/dns-query', ?, '{}')`).bind(nowIso),
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES (?, 'agent', 'Toros Port Agency A.S.', 'TR', 'TRMER', ?, ?, ?)`)
        .bind('ent:trmer:toros', agent2CompanyId, nowIso, nowIso),
      db.prepare(`INSERT INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json) VALUES ('ev:clm:toros', 'ent:trmer:toros', 'claimed', 'https://toros.test', ?, '{}')`).bind(nowIso),
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES ('ent:trmer:unclaimed', 'agent', 'Unclaimed Broker Ltd', 'TR', 'TRMER', NULL, ?, ?)`)
        .bind(nowIso, nowIso),
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES ('ent:trmer:tug1', 'tug', 'MED TUG I', 'TR', 'TRMER', NULL, ?, ?)`)
        .bind(nowIso, nowIso),
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES ('ent:trmer:pilot1', 'pilot', 'MERSIN PILOT 1', 'TR', 'TRMER', NULL, ?, ?)`)
        .bind(nowIso, nowIso),
      db.prepare(`INSERT INTO entities (id, kind, name, country, unlocode, claimed_by_company_id, created_at, updated_at) VALUES ('ent:trmer:auth1', 'authority', 'Mersin Regional Port Authority', 'TR', 'TRMER', NULL, ?, ?)`)
        .bind(nowIso, nowIso),
      db.prepare(`INSERT INTO lineup_extractor_proposals (id, unlocode, source_url, format, config_json, status, proposed_by, approved_by, created_at, reviewed_at) VALUES ('prop:trmer:1', 'TRMER', 'https://mersinport.com.tr/lineup', 'html_table', '{}', 'approved', 'ops', 'admin', ?, ?)`)
        .bind(nowIso, nowIso),
    ]);

    // 3. AC 3: Viewer cannot open RFQ
    const viewerRfq = await ownerViewer('POST', '/api/v1/marketplace/requests', {
      company_id: ownerCompanyId,
      ship_id: shipId,
      unlocode: 'TRMER',
      eta_from_utc: '2026-12-20T06:00:00Z',
      eta_to_utc: '2026-12-21T06:00:00Z',
      days_alongside: 3,
      services: ['husbandry'],
    });
    expect(viewerRfq.status).toBe(403);
    expect(viewerRfq.body.error).toBe('ROLE_TOO_LOW');

    // 4. Owner opens RFQ at TRMER -> port-entry engine flags missing required certificates!
    const rfqRes = await owner('POST', '/api/v1/marketplace/requests', {
      company_id: ownerCompanyId,
      ship_id: shipId,
      unlocode: 'TRMER',
      eta_from_utc: '2026-12-20T06:00:00Z',
      eta_to_utc: '2026-12-21T12:00:00Z',
      days_alongside: 3,
      cargo_type: 'Milling Wheat',
      cargo_quantity: 28500,
      cargo_unit: 'MT',
      services: ['husbandry', 'bunkers', 'crew_change'],
      held_certificates: ['itc-1969'],
    });
    expect(rfqRes.status).toBe(201);
    const rfqId = rfqRes.body.request.id as string;
    expect(rfqRes.body.port_entry_validation.required_count).toBeGreaterThan(5);
    expect(rfqRes.body.port_entry_validation.missing_required.length).toBeGreaterThan(0);

    // 5. Unclaimed agent company is blocked from offering (`403 AGENT_ENTITY_NOT_CLAIMED_OR_VERIFIED`)
    const blockedOffer = await outsiderAgent('POST', `/api/v1/marketplace/requests/${rfqId}/offers`, {
      agent_company_id: outsiderCompanyId,
      agent_entity_id: 'ent:trmer:unclaimed',
      currency: 'USD',
      valid_until_utc: '2026-12-25T00:00:00Z',
      lines: [{ line_code: 'agency_fee', description: 'Agency fee', amount: 1500, currency: 'USD' }],
    });
    expect(blockedOffer.status).toBe(403);
    expect(blockedOffer.body.error).toBe('AGENT_ENTITY_NOT_CLAIMED_OR_VERIFIED');

    // 6. Two claimed/verified agents submit structured Proforma DA offers
    const offer1 = await agent1('POST', `/api/v1/marketplace/requests/${rfqId}/offers`, {
      agent_company_id: agent1CompanyId,
      agent_entity_id: 'ent:trmer:kilikya',
      currency: 'USD',
      valid_until_utc: '2026-12-25T00:00:00Z',
      notes: 'Includes 24/7 husbandry attendance',
      consent_benchmark: true,
      lines: [
        { line_code: 'port_dues', description: 'Mersin Port Dues', amount: 5000, currency: 'USD' },
        { line_code: 'pilotage', description: 'In/Out Pilotage', amount: 1800, currency: 'USD' },
        { line_code: 'towage', description: '2 Tugs In/Out', amount: 3400, currency: 'USD' },
        { line_code: 'mooring', description: 'Mooring / Unmooring', amount: 700, currency: 'USD' },
        { line_code: 'light_dues', description: 'Turkish Light & Sanitary Dues', amount: 1100, currency: 'USD' },
        { line_code: 'agency_fee', description: 'Agency Attendance Fee', amount: 2000, currency: 'USD' },
      ],
    });
    expect(offer1.status).toBe(201);
    expect(offer1.body.offer.total_amount).toBe(14000);

    const offer2 = await agent2('POST', `/api/v1/marketplace/requests/${rfqId}/offers`, {
      agent_company_id: agent2CompanyId,
      agent_entity_id: 'ent:trmer:toros',
      currency: 'USD',
      valid_until_utc: '2026-12-25T00:00:00Z',
      notes: 'Standard proforma',
      lines: [
        { line_code: 'port_dues', description: 'Port Dues', amount: 5200, currency: 'USD' },
        { line_code: 'pilotage', description: 'Pilotage', amount: 1950, currency: 'USD' },
        { line_code: 'towage', description: 'Towage', amount: 3600, currency: 'USD' },
        { line_code: 'mooring', description: 'Mooring', amount: 750, currency: 'USD' },
        { line_code: 'light_dues', description: 'Light Dues', amount: 1100, currency: 'USD' },
        { line_code: 'agency_fee', description: 'Agency Fee', amount: 2400, currency: 'USD' },
      ],
    });
    expect(offer2.status).toBe(201);
    expect(offer2.body.offer.total_amount).toBe(15000);

    // 7. Benchmark shows "not enough data" with < 5 consented samples
    const detailBefore = await owner('GET', `/api/v1/marketplace/requests/${rfqId}`);
    expect(detailBefore.status).toBe(200);
    expect(detailBefore.body.offers).toHaveLength(2);
    expect(detailBefore.body.port_cost_benchmark.status).toBe('insufficient_data');
    expect(detailBefore.body.port_cost_benchmark.label).toBe('not enough data');

    // Seed 5 consented historical bulk-carrier DAs at TRMER -> median must unlock accurately!
    const histTotals = [13200, 13800, 14100, 14600, 15500];
    for (let i = 0; i < histTotals.length; i++) {
      await db
        .prepare(
          `INSERT INTO port_calls (
             id, owner_company_id, vessel_imo, vessel_name, ship_category, gross_tonnage,
             unlocode, final_da_currency, final_da_total, consent_benchmark, source_kind,
             status, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'bulk_carrier', 23500, 'TRMER', 'USD', ?, 1, 'manual_da', 'final_da_settled', 'seed', ?, ?)`
        )
        .bind(`pc_hist_${i}`, ownerCompanyId, `9074729`, `HIST ${i}`, histTotals[i], nowIso, nowIso)
        .run();
    }
    const detailAfterBench = await owner('GET', `/api/v1/marketplace/requests/${rfqId}`);
    expect(detailAfterBench.body.port_cost_benchmark.status).toBe('ready');
    expect(detailAfterBench.body.port_cost_benchmark.sample_count).toBe(5);
    expect(detailAfterBench.body.port_cost_benchmark.median_total).toBe(14100);

    // 8. AC 3: Viewer CANNOT accept an offer (`403 ROLE_TOO_LOW`)
    const viewerAccept = await ownerViewer('POST', `/api/v1/marketplace/requests/${rfqId}/accept`, {
      offer_id: offer1.body.offer.id,
    });
    expect(viewerAccept.status).toBe(403);
    expect(viewerAccept.body.error).toBe('ROLE_TOO_LOW');

    // 9. Owner accepts Agent 1's offer -> port call created + Task 09 `activity` evidence written!
    const accepted = await owner('POST', `/api/v1/marketplace/requests/${rfqId}/accept`, {
      offer_id: offer1.body.offer.id,
      consent_benchmark: true,
    });
    expect(accepted.status).toBe(200);
    const portCallId = accepted.body.port_call.id as string;
    expect(accepted.body.port_call.evidence_kind).toBe('activity');

    // Verify Task 09 evidence table now holds `activity` evidence for Agent 1 -> Agent 1 is now VERIFIED (`registry` + `claimed` + `activity`)!
    const evRows = await db
      .prepare('SELECT id, entity_id, kind, source_url, observed_utc, detail_json FROM evidence WHERE entity_id = ?')
      .bind('ent:trmer:kilikya')
      .all<{ id: string; entity_id: string; kind: EvidenceKind; source_url: string; observed_utc: string; detail_json: string }>();
    const verdict = evaluateEntityEvidence(
      evRows.results.map((r) => ({ ...r, detail: JSON.parse(r.detail_json || '{}') }))
    );
    expect(verdict.distinctKinds).toContain('activity');
    expect(verdict.verified).toBe(true);

    // 10. Upload Final DA -> viewer blocked, owner succeeds with automatic Proforma-vs-Final variance
    const viewerFinalDa = await ownerViewer('POST', `/api/v1/marketplace/port-calls/${portCallId}/final-da`, {
      currency: 'USD',
      lines: [{ line_code: 'port_dues', description: 'Port Dues', amount: 5100, currency: 'USD' }],
    });
    expect(viewerFinalDa.status).toBe(403);

    const finalDa = await owner('POST', `/api/v1/marketplace/port-calls/${portCallId}/final-da`, {
      currency: 'USD',
      lines: [
        { line_code: 'port_dues', description: 'Mersin Port Dues', amount: 5100, currency: 'USD' },
        { line_code: 'pilotage', description: 'In/Out Pilotage', amount: 1850, currency: 'USD' },
        { line_code: 'towage', description: '2 Tugs In/Out', amount: 3400, currency: 'USD' },
        { line_code: 'mooring', description: 'Mooring', amount: 750, currency: 'USD' },
        { line_code: 'light_dues', description: 'Light Dues', amount: 1100, currency: 'USD' },
        { line_code: 'agency_fee', description: 'Agency Fee', amount: 2000, currency: 'USD' },
        { line_code: 'launch_boat', description: 'Extra Launch Boat', amount: 300, currency: 'USD' },
      ],
    });
    expect(finalDa.status).toBe(200);
    expect(finalDa.body.variance.proforma_total).toBe(14000);
    expect(finalDa.body.variance.final_total).toBe(14500);
    expect(finalDa.body.variance.delta_amount).toBe(500);
    const launchLine = finalDa.body.variance.lines.find((l: any) => l.line_code === 'launch_boat');
    expect(launchLine.flag).toBe('unplanned_line');

    // 11. In-app notifications recorded (no outbound email sent)
    const agentNotifs = await agent1('GET', `/api/v1/marketplace/notifications?company_id=${agent1CompanyId}`);
    expect(agentNotifs.body.notifications.some((n: any) => n.kind === 'offer_accepted')).toBe(true);

    // 12. Part C — One-Port Beachhead Scoreboard (`TRMER`)
    const cov = await owner('GET', '/api/v1/marketplace/port-coverage?unlocode=TRMER');
    expect(cov.status).toBe(200);
    expect(cov.body.agents_total).toBe(3);
    expect(cov.body.agents_verified).toBe(1);
    expect(cov.body.agents_verified_share_pct).toBe(33.33);
    expect(cov.body.tugs_identified).toBe(1);
    expect(cov.body.pilots_identified).toBe(1);
    expect(cov.body.authorities_listed).toBe(1);
    expect(cov.body.lineup_coverage.has_active_feed).toBe(true);
    expect(cov.body.active_owners).toBe(1);
    expect(cov.body.awarded_port_calls).toBe(6);
    expect(cov.body.benchmark_ready).toBe(true);
  });

  it('AC 2 + AC 3: Email Worker processes 10 anonymised maritime emails with high precision/recall, enforces SPF/DKIM, PQC vault privacy & fleet_manager review gate', async () => {
    const db = createD1();
    const env = { DB: db, SHIP_PHOTOS: createKv() };
    await ensureMarketplaceSchema(db);

    const admin = createApiClient(env);
    const fleetMgr = createApiClient(env);
    const viewer = createApiClient(env);

    await admin('POST', '/api/v1/auth/register', { email: 'admin@anatolia-ops.test', password: 'admin strong pass 10', display_name: 'Admin' });
    const coRes = await admin('POST', '/api/v1/companies', { legal_name: 'Anatolia Ops Shipping', short_code: 'anatolia', country_iso2: 'TR' });
    const companyId = coRes.body.company.id as string;

    const fmInv = await admin('POST', `/api/v1/companies/${companyId}/invites`, { role: 'fleet_manager' });
    await fleetMgr('POST', '/api/v1/auth/register', { email: 'fm@anatolia-ops.test', password: 'fleet mgr pass 10', display_name: 'Fleet Manager' });
    await fleetMgr('POST', '/api/v1/invites/accept', { code: fmInv.body.invite.code });

    const vwInv = await admin('POST', `/api/v1/companies/${companyId}/invites`, { role: 'viewer' });
    await viewer('POST', '/api/v1/auth/register', { email: 'viewer@anatolia-ops.test', password: 'viewer pass 1000', display_name: 'Viewer' });
    await viewer('POST', '/api/v1/invites/accept', { code: vwInv.body.invite.code });

    // Configure company inbox (default: retain_encrypted_raw = false -> delete raw immediately after extraction!)
    const setRes = await admin('PUT', '/api/v1/inbox/settings', {
      company_id: companyId,
      inbox_slug: 'anatolia-ops',
      allowed_sender_domains: ['anatolia-ops.test'],
      retain_encrypted_raw: false,
      consent_anonymised_benchmarks: true,
    });
    expect(setRes.status).toBe(200);
    const inboxAddress = setRes.body.settings.inbox_address as string;
    expect(inboxAddress).toBe('anatolia-ops@in.caelusmaritime.dev');

    // 0. A listed domain proves nothing until its DNS TXT record carries the company token.
    const proof = setRes.body.settings.domain_proofs[0];
    expect(proof).toMatchObject({ domain: 'anatolia-ops.test', verified: false });
    expect(proof.txt_record_value).toMatch(/^caelus-verify=[0-9a-f]{32}$/);
    const preProofSamples = await buildTenSampleMaritimeEmails('anatolia-ops.test', inboxAddress);
    const preProofRaw = preProofSamples[0].rawMime;
    const preProof = await handleInboundCompanyEmail(
      {
        from: preProofSamples[0].envelopeFrom,
        to: inboxAddress,
        headers: new Headers(),
        raw: bytesToReadableStream(preProofRaw),
        rawSize: preProofRaw.byteLength,
        setReject() {},
      },
      env as never
    );
    expect(preProof.rejected).toBe(true);
    expect(preProof.reason).toBe('sender_domain_not_verified');

    // Viewer cannot run the DNS check; admin can. DNS is answered by a recorded DoH JSON reply.
    const dohCalls: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      dohCalls.push(url);
      const name = new URL(url).searchParams.get('name');
      const answer =
        name === 'anatolia-ops.test'
          ? [
              { name: 'anatolia-ops.test', type: 16, TTL: 300, data: '"v=spf1 include:_spf.example -all"' },
              { name: 'anatolia-ops.test', type: 16, TTL: 300, data: `"${proof.txt_record_value}"` },
            ]
          : [];
      return new Response(JSON.stringify({ Status: 0, Answer: answer }), {
        headers: { 'Content-Type': 'application/dns-json' },
      });
    });
    try {
      const viewerVerify = await viewer('POST', '/api/v1/inbox/domains/verify', { company_id: companyId, domain: 'anatolia-ops.test' });
      expect(viewerVerify.status).toBe(403);
      const verifyRes = await admin('POST', '/api/v1/inbox/domains/verify', { company_id: companyId, domain: 'anatolia-ops.test' });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.proof.verified).toBe(true);
      expect(verifyRes.body.check.source_url).toContain('https://cloudflare-dns.com/dns-query');
      expect(dohCalls[0]).toContain('type=TXT');
    } finally {
      vi.unstubAllGlobals();
    }

    // 1. Spoofed / unowned sender domain MUST be rejected fail-closed by Email Worker
    let rejectedReason = '';
    const spoofedRaw = new TextEncoder().encode(
      [
        'From: ops@evil-spoof.test',
        `To: ${inboxAddress}`,
        'Subject: Fake DA',
        'Authentication-Results: mx.cloudflare.net; spf=fail; dkim=none',
        '',
        'TOTAL DA: USD 99999',
      ].join('\r\n')
    );
    const spoofMsg: ForwardableEmailMessageLike = {
      from: 'ops@evil-spoof.test',
      to: inboxAddress,
      headers: new Headers({ subject: 'Fake DA' }),
      raw: bytesToReadableStream(spoofedRaw),
      rawSize: spoofedRaw.byteLength,
      setReject(reason) {
        rejectedReason = reason;
      },
    };
    const spoofOutcome = await handleInboundCompanyEmail(spoofMsg, env as never);
    expect(spoofOutcome.rejected).toBe(true);
    expect(rejectedReason).toContain('sender_domain_not_owned');

    // 2. Process all 10 anonymised maritime emails via Cloudflare Email Worker `email()` handler
    const samples = await buildTenSampleMaritimeEmails('anatolia-ops.test', inboxAddress);
    expect(samples).toHaveLength(10);

    let tp = 0;
    let fp = 0;
    let fn = 0;
    const extractionIds: string[] = [];

    const checkField = (got: unknown, expected: unknown) => {
      const hasExp = expected !== undefined && expected !== null;
      const hasGot = got !== undefined && got !== null && got !== '';
      if (hasExp && hasGot) {
        const eq =
          typeof expected === 'string' && typeof got === 'string'
            ? got.trim().toLowerCase() === expected.trim().toLowerCase()
            : got === expected;
        if (eq) tp += 1;
        else {
          fp += 1;
          fn += 1;
        }
      } else if (hasExp && !hasGot) {
        fn += 1;
      } else if (!hasExp && hasGot) {
        // Optional extra fields not annotated in minimal ground-truth are ignored only if not conflicting
      }
    };

    for (const sample of samples) {
      let rejectText = '';
      const msg: ForwardableEmailMessageLike = {
        from: sample.envelopeFrom,
        to: sample.envelopeTo,
        headers: new Headers(),
        raw: bytesToReadableStream(sample.rawMime),
        rawSize: sample.rawMime.byteLength,
        setReject(r) {
          rejectText = r;
        },
      };
      const outcome = await handleInboundCompanyEmail(msg, env as never);
      expect(outcome.ok, `${sample.id} failed: ${outcome.reason} ${rejectText}`).toBe(true);
      expect(outcome.raw_retained).toBe(false);
      extractionIds.push(outcome.extraction_id!);

      const ext = outcome.extracted!;
      checkField(ext.doc_kind, sample.expected.doc_kind);
      checkField(ext.vessel_imo, sample.expected.vessel_imo);
      checkField(ext.vessel_name, sample.expected.vessel_name);
      checkField(ext.unlocode, sample.expected.unlocode);
      checkField(ext.eta_utc, sample.expected.eta_utc);
      checkField(ext.nor_tendered_utc, sample.expected.nor_tendered_utc);
      checkField(ext.all_fast_utc, sample.expected.all_fast_utc);
      checkField(ext.ops_commenced_utc, sample.expected.ops_commenced_utc);
      checkField(ext.ops_completed_utc, sample.expected.ops_completed_utc);
      checkField(ext.sailed_utc, sample.expected.sailed_utc);
      checkField(ext.agent_name, sample.expected.agent_name);
      checkField(ext.terminal_name, sample.expected.terminal_name);
      checkField(ext.cargo_quantity, sample.expected.cargo_quantity);
      checkField(ext.cargo_unit, sample.expected.cargo_unit);
      checkField(ext.currency, sample.expected.currency);
      checkField(ext.total_amount, sample.expected.total_amount);
    }

    const precision = tp / (tp + fp);
    const recall = tp / (tp + fn);
    process.stdout.write(
      `[TASK10_EMAIL_METRICS] samples=10 tp=${tp} fp=${fp} fn=${fn} precision=${(precision * 100).toFixed(2)}% recall=${(recall * 100).toFixed(2)}%\n`
    );
    expect(precision).toBeGreaterThanOrEqual(0.95);
    expect(recall).toBeGreaterThanOrEqual(0.95);

    // 3. Privacy invariant: raw emails MUST be deleted immediately when retain_encrypted_raw = false
    const msgCheck = await db
      .prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN sealed_raw_json IS NULL AND raw_purged_utc IS NOT NULL THEN 1 ELSE 0 END) AS purged FROM inbox_messages WHERE company_id = ? AND auth_verified = 1')
      .bind(companyId)
      .first<{ total: number; purged: number }>();
    expect(msgCheck?.total).toBe(10);
    expect(msgCheck?.purged).toBe(10);

    // 4. Opt-in PQC encrypted retention test (`ML-KEM-768 + AES-256-GCM + ML-DSA-65`)
    expect(
      (await admin('PUT', '/api/v1/inbox/settings', { company_id: companyId, retain_encrypted_raw: true })).status
    ).toBe(200);
    const optInOutcome = await handleInboundCompanyEmail(
      {
        from: samples[0].envelopeFrom,
        to: samples[0].envelopeTo,
        headers: new Headers(),
        raw: bytesToReadableStream(samples[0].rawMime),
        rawSize: samples[0].rawMime.byteLength,
        setReject() {},
      },
      env as never
    );
    expect(optInOutcome.ok).toBe(true);
    expect(optInOutcome.raw_retained).toBe(true);
    const storedMsg = await db
      .prepare('SELECT sealed_raw_json, raw_purged_utc FROM inbox_messages WHERE id = ?')
      .bind(optInOutcome.message_id!)
      .first<{ sealed_raw_json: string | null; raw_purged_utc: string | null }>();
    expect(storedMsg?.raw_purged_utc).toBeNull();
    expect(storedMsg?.sealed_raw_json).toBeTruthy();
    // Ciphertext MUST NOT leak plaintext email contents
    expect(storedMsg!.sealed_raw_json!).not.toContain('ANATOLIA STAR');
    const keyRow = await db
      .prepare('SELECT vault_key_id, vault_kem_pubkey_b64, vault_dsa_pubkey_b64, vault_wrapped_secret_json FROM company_inbox_settings WHERE company_id = ?')
      .bind(companyId)
      .first<CompanyVaultKeyMaterial>();
    const opened = await openCompanyRawEmail({
      companyId,
      sealed: JSON.parse(storedMsg!.sealed_raw_json!) as SealedRecord,
      material: keyRow!,
    });
    expect(Buffer.from(opened.raw_mime_b64, 'base64').toString('utf8')).toContain('ANATOLIA STAR');

    // 5. Human Review Queue invariant: NOTHING changes `port_calls` or `evidence` while extractions are pending!
    const pcBefore = await db.prepare('SELECT COUNT(*) AS cnt FROM port_calls WHERE owner_company_id = ?').bind(companyId).first<{ cnt: number }>();
    expect(pcBefore?.cnt).toBe(0);

    // 6. AC 3: Viewer CANNOT accept or reject extractions (`403 ROLE_TOO_LOW`)
    const viewerReview = await viewer('POST', `/api/v1/inbox/extractions/${extractionIds[6]}/review`, { decision: 'accept' });
    expect(viewerReview.status).toBe(403);
    expect(viewerReview.body.error).toBe('ROLE_TOO_LOW');

    // 7. `fleet_manager` accepts Final DA extraction (#7 PDF) -> updates `port_calls` AND writes Task 09 `document` evidence!
    const fmAccept = await fleetMgr('POST', `/api/v1/inbox/extractions/${extractionIds[6]}/review`, { decision: 'accept' });
    expect(fmAccept.status).toBe(200);
    expect(fmAccept.body.status).toBe('accepted');
    expect(fmAccept.body.evidence_kind).toBe('document');

    const docEv = await db
      .prepare("SELECT kind, source_url FROM evidence WHERE id = ?")
      .bind(fmAccept.body.applied_evidence_id)
      .first<{ kind: string; source_url: string }>();
    expect(docEv?.kind).toBe('document');

    const pcAfter = await db
      .prepare('SELECT vessel_imo, unlocode, final_da_currency, final_da_total, source_kind FROM port_calls WHERE id = ?')
      .bind(fmAccept.body.applied_port_call_id)
      .first<{ vessel_imo: string; unlocode: string; final_da_currency: string; final_da_total: number; source_kind: string }>();
    expect(pcAfter).toMatchObject({
      vessel_imo: '9074729',
      unlocode: 'TRMER',
      final_da_currency: 'USD',
      final_da_total: 14400,
      source_kind: 'inbox_accepted',
    });

    // 8. Verify offline local mail folder extractor (Tauri Task 12 parity, zero network)
    const localBatch = await extractFromLocalMailFolder(
      samples.slice(0, 2).map((s) => ({ filename: `${s.id}.eml`, rawBytes: s.rawMime }))
    );
    expect(localBatch).toHaveLength(2);
    expect(localBatch[0].extracted.unlocode).toBe('TRMER');
    expect(localBatch[1].extracted.unlocode).toBe('GRPIR');
  });
});
