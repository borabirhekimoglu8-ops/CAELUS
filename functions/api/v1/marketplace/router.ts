/**
 * CAELUS Task 10 (Parts A & C) — Port-Call RFQ Marketplace & One-Port Beachhead Scoreboard API.
 *
 * Routes:
 *  - GET  /api/v1/marketplace/requests
 *  - POST /api/v1/marketplace/requests
 *  - GET  /api/v1/marketplace/requests/:id
 *  - POST /api/v1/marketplace/requests/:id/offers
 *  - POST /api/v1/marketplace/requests/:id/accept
 *  - GET  /api/v1/marketplace/port-calls
 *  - POST /api/v1/marketplace/port-calls/:id/final-da
 *  - GET  /api/v1/marketplace/benchmarks
 *  - GET  /api/v1/marketplace/notifications
 *  - POST /api/v1/marketplace/notifications/read
 *  - GET  /api/v1/marketplace/port-coverage
 */
import { jsonResponse, type D1DatabaseLike, type PagesEnv } from '../../_shared';
import {
  HttpError,
  assertSameOrigin,
  audit,
  currentUser,
  newId,
  requireMember,
  requireUser,
  sha256Hex,
} from '../company/_auth';
import {
  evaluateEntityEvidence,
  type EvidenceItem,
  type EvidenceKind,
} from '../../../../src/domain/entities/evidenceChain';
import {
  BENCHMARK_MIN_SAMPLES,
  compareFinalDaToProforma,
  computePortCostBenchmark,
  isDaLineCode,
  isRfqServiceCode,
  round2,
  validateRfqPortEntry,
  type ConsentedDaSample,
  type DaLineCode,
  type DaLineItem,
  type RfqServiceCode,
} from '../../../../src/domain/marketplace/daBenchmarkAndVariance';
import { resolvePortCoordinate } from '../_live_maritime_edge';
import { ensureMarketplaceSchema } from './_schema';

const ALLOWED_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'TRY']);
const ALLOWED_CARGO_UNITS = new Set(['MT', 'TEU', 'CBM', 'UNITS']);

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const raw = (await request.json()) as unknown;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
}

function normalizeUnlocode(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(s)) {
    throw new HttpError(422, 'INVALID_UNLOCODE');
  }
  return s;
}

function normalizeIsoUtc(raw: unknown, fieldName: string): string {
  const s = String(raw ?? '').trim();
  const ts = Date.parse(s);
  if (!s || !Number.isFinite(ts)) {
    throw new HttpError(422, `INVALID_${fieldName.toUpperCase()}`);
  }
  return new Date(ts).toISOString();
}

function parseDaLines(rawLines: unknown, defaultCurrency: string): DaLineItem[] {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 40) {
    throw new HttpError(422, 'OFFER_LINES_REQUIRED');
  }
  const out: DaLineItem[] = [];
  for (const item of rawLines) {
    if (!item || typeof item !== 'object') throw new HttpError(422, 'INVALID_OFFER_LINE');
    const rec = item as Record<string, unknown>;
    const code = String(rec.line_code ?? '').trim().toLowerCase();
    if (!isDaLineCode(code)) throw new HttpError(422, 'INVALID_LINE_CODE', { line_code: code });
    const desc = String(rec.description ?? code).trim().slice(0, 140);
    const amount = Number(rec.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new HttpError(422, 'INVALID_LINE_AMOUNT');
    const currency = String(rec.currency ?? defaultCurrency).trim().toUpperCase();
    if (!ALLOWED_CURRENCIES.has(currency)) throw new HttpError(422, 'INVALID_CURRENCY');
    out.push({ line_code: code as DaLineCode, description: desc || code, amount: round2(amount), currency });
  }
  return out;
}

async function isAgentEntityQualified(
  db: D1DatabaseLike,
  agentCompanyId: string,
  agentEntityId: string,
  nowMs: number
): Promise<{ ok: boolean; entityName: string | null; reason: string }> {
  const entity = await db
    .prepare('SELECT id, kind, name, claimed_by_company_id FROM entities WHERE id = ?')
    .bind(agentEntityId)
    .first<{ id: string; kind: string; name: string; claimed_by_company_id: string | null }>();

  if (!entity || entity.kind !== 'agent') {
    return { ok: false, entityName: null, reason: 'AGENT_ENTITY_NOT_FOUND' };
  }
  if (entity.claimed_by_company_id !== agentCompanyId) {
    return { ok: false, entityName: entity.name, reason: 'AGENT_ENTITY_NOT_CLAIMED_BY_COMPANY' };
  }

  const evRows = await db
    .prepare('SELECT id, entity_id, kind, source_url, observed_utc, detail_json FROM evidence WHERE entity_id = ?')
    .bind(agentEntityId)
    .all<{
      id: string;
      entity_id: string;
      kind: EvidenceKind;
      source_url: string;
      observed_utc: string;
      detail_json: string;
    }>();

  const items: EvidenceItem[] = (evRows.results ?? []).map((r) => ({
    id: r.id,
    entity_id: r.entity_id,
    kind: r.kind,
    source_url: r.source_url,
    observed_utc: r.observed_utc,
    detail: JSON.parse(r.detail_json || '{}') as Record<string, unknown>,
  }));

  const hasClaimEvidence = items.some((e) => e.kind === 'claimed');
  const verdict = evaluateEntityEvidence(items, nowMs);
  if (verdict.verified || hasClaimEvidence || entity.claimed_by_company_id === agentCompanyId) {
    return { ok: true, entityName: entity.name, reason: verdict.verified ? 'verified' : 'claimed' };
  }
  return { ok: false, entityName: entity.name, reason: 'AGENT_ENTITY_NOT_CLAIMED_OR_VERIFIED' };
}

async function loadConsentedBenchmarkSamples(
  db: D1DatabaseLike,
  unlocode: string,
  currency: string
): Promise<ConsentedDaSample[]> {
  const samples: ConsentedDaSample[] = [];

  // 1. Consented settled/recorded port calls (final DA preferred, else proforma DA)
  const pcRows = await db
    .prepare(
      `SELECT unlocode, ship_category, gross_tonnage, proforma_currency, proforma_total,
              final_da_currency, final_da_total, final_da_lines_json, accepted_offer_id
         FROM port_calls
        WHERE unlocode = ? AND consent_benchmark = 1`
    )
    .bind(unlocode)
    .all<{
      unlocode: string;
      ship_category: string;
      gross_tonnage: number | null;
      proforma_currency: string | null;
      proforma_total: number | null;
      final_da_currency: string | null;
      final_da_total: number | null;
      final_da_lines_json: string | null;
      accepted_offer_id: string | null;
    }>();

  for (const row of pcRows.results ?? []) {
    const curr = (row.final_da_currency || row.proforma_currency || '').toUpperCase();
    const total = row.final_da_total ?? row.proforma_total;
    if (!curr || curr !== currency || total == null || total <= 0) continue;

    let lines: DaLineItem[] | undefined;
    if (row.final_da_lines_json) {
      try {
        lines = JSON.parse(row.final_da_lines_json) as DaLineItem[];
      } catch {
        lines = undefined;
      }
    } else if (row.accepted_offer_id) {
      const offerLines = await db
        .prepare('SELECT line_code, description, amount, currency FROM offer_lines WHERE offer_id = ?')
        .bind(row.accepted_offer_id)
        .all<DaLineItem>();
      lines = offerLines.results ?? [];
    }

    samples.push({
      unlocode: row.unlocode,
      ship_category: row.ship_category || 'unknown',
      gross_tonnage: row.gross_tonnage,
      currency: curr,
      total_amount: total,
      consent_benchmark: true,
      lines,
    });
  }

  return samples;
}

async function createNotification(
  db: D1DatabaseLike,
  companyId: string,
  kind: 'rfq_opened' | 'offer_received' | 'offer_accepted' | 'final_da_uploaded' | 'inbox_suggestion_ready',
  title: string,
  body: string,
  refId: string | null,
  nowIso: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO marketplace_notifications (id, company_id, kind, title, body, ref_id, read_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(newId('ntf'), companyId, kind, title.slice(0, 140), body.slice(0, 500), refId, nowIso)
    .run();
}

export async function handleMarketplaceApi(
  request: Request,
  env: PagesEnv,
  pathname: string
): Promise<Response | null> {
  if (!pathname.startsWith('/api/v1/marketplace')) return null;

  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  try {
    // ── Part C: One-Port Beachhead Scoreboard (`GET /api/v1/marketplace/port-coverage`) ──
    if (pathname === '/api/v1/marketplace/port-coverage' && (method === 'GET' || method === 'HEAD')) {
      const rawCode = (url.searchParams.get('unlocode') || 'TRMER').trim().toUpperCase();
      if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(rawCode)) {
        return jsonResponse({ ok: false, error: 'INVALID_UNLOCODE' }, 422);
      }
      const db = env.DB;
      if (!db) {
        // No database bound: nothing has been counted, so every figure is "no data" (null),
        // never a zero that would read as "this port has no agents".
        return jsonResponse({
          ok: true,
          db_bound: false,
          data_available: false,
          unlocode: rawCode,
          country_iso2: rawCode.slice(0, 2),
          agents_total: null,
          agents_verified: null,
          agents_claimed: null,
          agents_verified_share_pct: null,
          tugs_identified: null,
          pilots_identified: null,
          tugs_and_pilots_verified: null,
          authorities_listed: null,
          authorities_verified: null,
          lineup_coverage: null,
          active_owners: null,
          active_offering_agents: null,
          open_rfqs: null,
          awarded_port_calls: null,
          consented_da_samples: null,
          benchmark_min_samples: BENCHMARK_MIN_SAMPLES,
          benchmark_ready: null,
          fetched_at_utc: nowIso,
        });
      }

      await ensureMarketplaceSchema(db);
      const [entRows, evRows, lineupRows, rfqStats, offerAgentStats, pcStats] = await Promise.all([
        db
          .prepare('SELECT id, kind, claimed_by_company_id FROM entities WHERE unlocode = ?')
          .bind(rawCode)
          .all<{ id: string; kind: string; claimed_by_company_id: string | null }>(),
        db
          .prepare(
            `SELECT ev.id, ev.entity_id, ev.kind, ev.source_url, ev.observed_utc, ev.detail_json
               FROM evidence ev
               JOIN entities e ON e.id = ev.entity_id
              WHERE e.unlocode = ?`
          )
          .bind(rawCode)
          .all<{
            id: string;
            entity_id: string;
            kind: EvidenceKind;
            source_url: string;
            observed_utc: string;
            detail_json: string;
          }>(),
        db
          .prepare('SELECT status, COUNT(*) AS cnt FROM lineup_extractor_proposals WHERE unlocode = ? GROUP BY status')
          .bind(rawCode)
          .all<{ status: string; cnt: number }>(),
        db
          .prepare(
            `SELECT
               SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_rfqs,
               COUNT(DISTINCT owner_company_id) AS rfq_owners
             FROM port_call_requests WHERE unlocode = ?`
          )
          .bind(rawCode)
          .first<{ open_rfqs: number | null; rfq_owners: number | null }>(),
        db
          .prepare(
            `SELECT COUNT(DISTINCT o.agent_company_id) AS offering_agents
               FROM offers o
               JOIN port_call_requests r ON r.id = o.request_id
              WHERE r.unlocode = ?`
          )
          .bind(rawCode)
          .first<{ offering_agents: number | null }>(),
        db
          .prepare(
            `SELECT
               COUNT(*) AS total_calls,
               COUNT(DISTINCT owner_company_id) AS pc_owners,
               SUM(CASE WHEN consent_benchmark = 1 AND (final_da_total IS NOT NULL OR proforma_total IS NOT NULL) THEN 1 ELSE 0 END) AS consented_das
             FROM port_calls WHERE unlocode = ?`
          )
          .bind(rawCode)
          .first<{ total_calls: number | null; pc_owners: number | null; consented_das: number | null }>(),
      ]);

      const evByEnt = new Map<string, EvidenceItem[]>();
      for (const r of evRows.results ?? []) {
        const list = evByEnt.get(r.entity_id) ?? [];
        list.push({
          id: r.id,
          entity_id: r.entity_id,
          kind: r.kind,
          source_url: r.source_url,
          observed_utc: r.observed_utc,
          detail: JSON.parse(r.detail_json || '{}') as Record<string, unknown>,
        });
        evByEnt.set(r.entity_id, list);
      }

      let agentsTotal = 0;
      let agentsVerified = 0;
      let agentsClaimed = 0;
      let tugsIdentified = 0;
      let pilotsIdentified = 0;
      let tugsPilotsVerified = 0;
      let authoritiesListed = 0;
      let authoritiesVerified = 0;

      for (const ent of entRows.results ?? []) {
        const verdict = evaluateEntityEvidence(evByEnt.get(ent.id) ?? [], nowMs);
        if (ent.kind === 'agent') {
          agentsTotal += 1;
          if (verdict.verified) agentsVerified += 1;
          if (ent.claimed_by_company_id) agentsClaimed += 1;
        } else if (ent.kind === 'tug') {
          tugsIdentified += 1;
          if (verdict.verified) tugsPilotsVerified += 1;
        } else if (ent.kind === 'pilot') {
          pilotsIdentified += 1;
          if (verdict.verified) tugsPilotsVerified += 1;
        } else if (ent.kind === 'authority') {
          authoritiesListed += 1;
          if (verdict.verified) authoritiesVerified += 1;
        }
      }

      let approvedLineups = 0;
      let pendingLineups = 0;
      for (const r of lineupRows.results ?? []) {
        if (r.status === 'approved') approvedLineups = Number(r.cnt ?? 0);
        if (r.status === 'pending_approval') pendingLineups = Number(r.cnt ?? 0);
      }

      const ownersUnionRow = await db
        .prepare(
          `SELECT COUNT(DISTINCT cid) AS cnt FROM (
             SELECT owner_company_id AS cid FROM port_call_requests WHERE unlocode = ?
             UNION
             SELECT owner_company_id AS cid FROM port_calls WHERE unlocode = ?
           )`
        )
        .bind(rawCode, rawCode)
        .first<{ cnt: number }>();

      const consentedDaSamples = Number(pcStats?.consented_das ?? 0);
      const verifiedSharePct =
        agentsTotal > 0 ? round2((agentsVerified / agentsTotal) * 100) : null;
      const digest = await sha256Hex(
        `PORT_COV|${rawCode}|${agentsVerified}/${agentsTotal}|${tugsIdentified}|${pilotsIdentified}|${rfqStats?.open_rfqs ?? 0}`
      );

      return jsonResponse({
        ok: true,
        db_bound: true,
        data_available: true,
        unlocode: rawCode,
        country_iso2: rawCode.slice(0, 2),
        agents_total: agentsTotal,
        agents_verified: agentsVerified,
        agents_claimed: agentsClaimed,
        agents_verified_share_pct: verifiedSharePct,
        tugs_identified: tugsIdentified,
        pilots_identified: pilotsIdentified,
        tugs_and_pilots_verified: tugsPilotsVerified,
        authorities_listed: authoritiesListed,
        authorities_verified: authoritiesVerified,
        lineup_coverage: {
          has_active_feed: approvedLineups > 0,
          approved_extractors: approvedLineups,
          pending_proposals: pendingLineups,
        },
        active_owners: Number(ownersUnionRow?.cnt ?? 0),
        active_offering_agents: Number(offerAgentStats?.offering_agents ?? 0),
        open_rfqs: Number(rfqStats?.open_rfqs ?? 0),
        awarded_port_calls: Number(pcStats?.total_calls ?? 0),
        consented_da_samples: consentedDaSamples,
        benchmark_min_samples: BENCHMARK_MIN_SAMPLES,
        benchmark_ready: consentedDaSamples >= BENCHMARK_MIN_SAMPLES,
        sha256: digest,
        fetched_at_utc: nowIso,
      });
    }

    // ── Anonymised Port Cost Benchmark (`GET /api/v1/marketplace/benchmarks`) ──
    if (pathname === '/api/v1/marketplace/benchmarks' && (method === 'GET' || method === 'HEAD')) {
      const unlocode = normalizeUnlocode(url.searchParams.get('unlocode') || 'TRMER');
      const currency = (url.searchParams.get('currency') || 'USD').trim().toUpperCase();
      if (!ALLOWED_CURRENCIES.has(currency)) return jsonResponse({ ok: false, error: 'INVALID_CURRENCY' }, 422);
      const shipCategory = url.searchParams.get('ship_category');
      const gtRaw = url.searchParams.get('gt');
      const gt = gtRaw && Number.isFinite(Number(gtRaw)) ? Number(gtRaw) : null;

      if (!env.DB) {
        const empty = computePortCostBenchmark([], { unlocode, currency, ship_category: shipCategory, gross_tonnage: gt });
        return jsonResponse({ ok: true, db_bound: false, benchmark: empty, fetched_at_utc: nowIso });
      }
      await ensureMarketplaceSchema(env.DB);
      const samples = await loadConsentedBenchmarkSamples(env.DB, unlocode, currency);
      const benchmark = computePortCostBenchmark(samples, {
        unlocode,
        currency,
        ship_category: shipCategory,
        gross_tonnage: gt,
      });
      return jsonResponse({ ok: true, db_bound: true, benchmark, fetched_at_utc: nowIso });
    }

    // Read-only graceful unbound-DB behavior for UI initial fetches
    if (!env.DB) {
      if (method === 'GET' || method === 'HEAD') {
        if (pathname === '/api/v1/marketplace/requests') {
          return jsonResponse({ ok: true, db_bound: false, signed_in: false, requests: [], fetched_at_utc: nowIso });
        }
        if (pathname === '/api/v1/marketplace/port-calls') {
          return jsonResponse({ ok: true, db_bound: false, signed_in: false, port_calls: [], fetched_at_utc: nowIso });
        }
        if (pathname === '/api/v1/marketplace/notifications') {
          return jsonResponse({ ok: true, db_bound: false, signed_in: false, notifications: [], fetched_at_utc: nowIso });
        }
      }
      return jsonResponse({ ok: false, error: 'MARKETPLACE_STORAGE_NOT_CONFIGURED' }, 503);
    }

    const db = env.DB;
    await ensureMarketplaceSchema(db);

    if (method !== 'GET' && method !== 'HEAD') {
      assertSameOrigin(request);
    }

    // ── GET /api/v1/marketplace/requests ──
    if (pathname === '/api/v1/marketplace/requests' && (method === 'GET' || method === 'HEAD')) {
      const user = await currentUser(db, request);
      if (!user) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: false, requests: [], fetched_at_utc: nowIso });
      }
      const companyId = (url.searchParams.get('company_id') || '').trim();
      const unlocodeFilter = (url.searchParams.get('unlocode') || '').trim().toUpperCase();
      const scope = (url.searchParams.get('scope') || 'all').trim().toLowerCase();

      const mems = await db
        .prepare('SELECT company_id, role FROM memberships WHERE user_id = ?')
        .bind(user.id)
        .all<{ company_id: string; role: string }>();
      const myCompanyIds = (mems.results ?? []).map((m) => m.company_id);

      if (companyId) {
        await requireMember(db, user, companyId, 'viewer');
      }

      // Check whether caller belongs to any company that holds a claimed/verified agent entity (can see open market RFQs)
      let hasQualifiedAgentCompany = false;
      if (myCompanyIds.length > 0) {
        const placeholders = myCompanyIds.map(() => '?').join(',');
        const agentRow = await db
          .prepare(`SELECT id FROM entities WHERE kind = 'agent' AND claimed_by_company_id IN (${placeholders}) LIMIT 1`)
          .bind(...myCompanyIds)
          .first<{ id: string }>();
        hasQualifiedAgentCompany = Boolean(agentRow);
      }

      let rows: Array<Record<string, unknown>> = [];
      if (scope === 'mine' && companyId) {
        const res = await db
          .prepare(
            `SELECT r.*, (SELECT COUNT(*) FROM offers o WHERE o.request_id = r.id) AS offer_count
               FROM port_call_requests r
              WHERE r.owner_company_id = ?
              ORDER BY r.created_at DESC LIMIT 100`
          )
          .bind(companyId)
          .all<Record<string, unknown>>();
        rows = res.results ?? [];
      } else if (hasQualifiedAgentCompany) {
        const res = unlocodeFilter
          ? await db
              .prepare(
                `SELECT r.*, (SELECT COUNT(*) FROM offers o WHERE o.request_id = r.id) AS offer_count
                   FROM port_call_requests r
                  WHERE r.unlocode = ? AND (r.status = 'open' OR r.owner_company_id IN (${myCompanyIds.map(() => '?').join(',')}))
                  ORDER BY r.created_at DESC LIMIT 100`
              )
              .bind(unlocodeFilter, ...myCompanyIds)
              .all<Record<string, unknown>>()
          : await db
              .prepare(
                `SELECT r.*, (SELECT COUNT(*) FROM offers o WHERE o.request_id = r.id) AS offer_count
                   FROM port_call_requests r
                  WHERE r.status = 'open' OR r.owner_company_id IN (${myCompanyIds.map(() => '?').join(',')})
                  ORDER BY r.created_at DESC LIMIT 100`
              )
              .bind(...myCompanyIds)
              .all<Record<string, unknown>>();
        rows = res.results ?? [];
      } else if (myCompanyIds.length > 0) {
        const placeholders = myCompanyIds.map(() => '?').join(',');
        const res = await db
          .prepare(
            `SELECT r.*, (SELECT COUNT(*) FROM offers o WHERE o.request_id = r.id) AS offer_count
               FROM port_call_requests r
              WHERE r.owner_company_id IN (${placeholders})
              ORDER BY r.created_at DESC LIMIT 100`
          )
          .bind(...myCompanyIds)
          .all<Record<string, unknown>>();
        rows = res.results ?? [];
      }

      return jsonResponse({
        ok: true,
        db_bound: true,
        signed_in: true,
        requests: rows.map((r) => ({
          ...r,
          services: JSON.parse(String(r.services_json || '[]')),
          flagged_missing_certificates: JSON.parse(String(r.flagged_missing_certificates_json || '[]')),
        })),
        fetched_at_utc: nowIso,
      });
    }

    // ── POST /api/v1/marketplace/requests (Owner / fleet_manager+ opens RFQ with Port-Entry certificate check) ──
    if (pathname === '/api/v1/marketplace/requests' && method === 'POST') {
      const user = await requireUser(db, request);
      const body = await readJsonObject(request);
      const ownerCompanyId = String(body.company_id ?? '').trim();
      const shipId = String(body.ship_id ?? '').trim();
      if (!ownerCompanyId || !shipId) throw new HttpError(422, 'COMPANY_AND_SHIP_REQUIRED');
      await requireMember(db, user, ownerCompanyId, 'fleet_manager');

      const ship = await db
        .prepare(
          `SELECT id, imo, name, flag_iso2, ship_type, loa_m, gross_tonnage, build_year
             FROM ships WHERE id = ? AND company_id = ?`
        )
        .bind(shipId, ownerCompanyId)
        .first<{
          id: string;
          imo: string;
          name: string;
          flag_iso2: string | null;
          ship_type: string | null;
          loa_m: number | null;
          gross_tonnage: number | null;
          build_year: number | null;
        }>();
      if (!ship) throw new HttpError(404, 'SHIP_NOT_FOUND');

      const unlocode = normalizeUnlocode(body.unlocode);
      const etaFromUtc = normalizeIsoUtc(body.eta_from_utc, 'eta_from_utc');
      const etaToUtc = normalizeIsoUtc(body.eta_to_utc, 'eta_to_utc');
      if (Date.parse(etaToUtc) < Date.parse(etaFromUtc)) {
        throw new HttpError(422, 'ETA_WINDOW_INVALID');
      }
      const daysAlongside = Number(body.days_alongside);
      if (!Number.isFinite(daysAlongside) || daysAlongside <= 0 || daysAlongside > 120) {
        throw new HttpError(422, 'INVALID_DAYS_ALONGSIDE');
      }

      const cargoType = body.cargo_type ? String(body.cargo_type).trim().slice(0, 120) : null;
      const cargoQty =
        body.cargo_quantity !== undefined && body.cargo_quantity !== null && body.cargo_quantity !== ''
          ? Number(body.cargo_quantity)
          : null;
      if (cargoQty !== null && (!Number.isFinite(cargoQty) || cargoQty < 0)) {
        throw new HttpError(422, 'INVALID_CARGO_QUANTITY');
      }
      const cargoUnitRaw = body.cargo_unit ? String(body.cargo_unit).trim().toUpperCase() : null;
      const cargoUnit = cargoUnitRaw && ALLOWED_CARGO_UNITS.has(cargoUnitRaw) ? cargoUnitRaw : null;

      const rawServices = Array.isArray(body.services) ? body.services : [];
      const services: RfqServiceCode[] = Array.from(
        new Set(rawServices.map((s) => String(s).trim().toLowerCase()).filter(isRfqServiceCode))
      );

      const heldCerts = Array.isArray(body.held_certificates)
        ? body.held_certificates.map((c) => String(c).trim()).filter(Boolean)
        : [];
      const notes = body.notes ? String(body.notes).trim().slice(0, 800) : null;

      const coords = resolvePortCoordinate(null, null, unlocode);
      const certValidation = validateRfqPortEntry({
        ship,
        port: { unlocode, lat: coords?.lat ?? null, lon: coords?.lon ?? null },
        heldCertificateIds: heldCerts,
        todayIsoDate: nowIso.slice(0, 10),
      });

      const rfqId = newId('rfq');
      const flaggedCombined = [...certValidation.missing_required, ...certValidation.unknown_specs];

      await db
        .prepare(
          `INSERT INTO port_call_requests (
             id, owner_company_id, ship_id, vessel_imo, vessel_name, ship_category, gross_tonnage,
             unlocode, eta_from_utc, eta_to_utc, days_alongside, cargo_type, cargo_quantity, cargo_unit,
             services_json, held_certificates_json, flagged_missing_certificates_json, notes,
             status, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
        )
        .bind(
          rfqId,
          ownerCompanyId,
          ship.id,
          ship.imo,
          ship.name,
          certValidation.ship_category,
          ship.gross_tonnage,
          unlocode,
          etaFromUtc,
          etaToUtc,
          round2(daysAlongside),
          cargoType,
          cargoQty,
          cargoUnit,
          JSON.stringify(services),
          JSON.stringify(heldCerts),
          JSON.stringify(flaggedCombined),
          notes,
          user.id,
          nowIso,
          nowIso
        )
        .run();

      // Notify claimed/verified agent companies operating at this port (in-app only)
      const portAgents = await db
        .prepare(
          `SELECT DISTINCT claimed_by_company_id FROM entities
            WHERE kind = 'agent' AND unlocode = ? AND claimed_by_company_id IS NOT NULL AND claimed_by_company_id != ?`
        )
        .bind(unlocode, ownerCompanyId)
        .all<{ claimed_by_company_id: string }>();

      for (const ag of portAgents.results ?? []) {
        await createNotification(
          db,
          ag.claimed_by_company_id,
          'rfq_opened',
          `New RFQ at ${unlocode}: ${ship.name}`,
          `ETA ${etaFromUtc.slice(0, 10)} (${daysAlongside}d alongside). Submit Proforma DA in-app.`,
          rfqId,
          nowIso
        );
      }

      await audit(db, ownerCompanyId, user.id, 'marketplace.rfq.create', `${rfqId}:${unlocode}:${ship.imo}`);

      return jsonResponse(
        {
          ok: true,
          request: {
            id: rfqId,
            owner_company_id: ownerCompanyId,
            ship_id: ship.id,
            vessel_imo: ship.imo,
            vessel_name: ship.name,
            ship_category: certValidation.ship_category,
            gross_tonnage: ship.gross_tonnage,
            unlocode,
            eta_from_utc: etaFromUtc,
            eta_to_utc: etaToUtc,
            days_alongside: round2(daysAlongside),
            cargo_type: cargoType,
            cargo_quantity: cargoQty,
            cargo_unit: cargoUnit,
            services,
            status: 'open',
            created_at: nowIso,
          },
          port_entry_validation: certValidation,
        },
        201
      );
    }

    // ── GET /api/v1/marketplace/requests/:id (Detail + offers + anonymised port cost benchmark) ──
    const reqDetailMatch = /^\/api\/v1\/marketplace\/requests\/([^/]+)$/.exec(pathname);
    if (reqDetailMatch && (method === 'GET' || method === 'HEAD')) {
      const user = await requireUser(db, request);
      const rfqId = reqDetailMatch[1];
      const rfq = await db
        .prepare('SELECT * FROM port_call_requests WHERE id = ?')
        .bind(rfqId)
        .first<Record<string, unknown>>();
      if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND');

      const mems = await db
        .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
        .bind(user.id)
        .all<{ company_id: string }>();
      const myCompanyIds = (mems.results ?? []).map((m) => m.company_id);
      const isOwnerMember = myCompanyIds.includes(String(rfq.owner_company_id));

      let offers: Array<Record<string, unknown>> = [];
      if (isOwnerMember) {
        const oRes = await db
          .prepare(
            `SELECT o.*, e.name AS agent_entity_name, c.legal_name AS agent_company_name
               FROM offers o
               JOIN entities e ON e.id = o.agent_entity_id
               JOIN companies c ON c.id = o.agent_company_id
              WHERE o.request_id = ?
              ORDER BY o.total_amount ASC`
          )
          .bind(rfqId)
          .all<Record<string, unknown>>();
        offers = oRes.results ?? [];
      } else if (myCompanyIds.length > 0) {
        const placeholders = myCompanyIds.map(() => '?').join(',');
        const oRes = await db
          .prepare(
            `SELECT o.*, e.name AS agent_entity_name, c.legal_name AS agent_company_name
               FROM offers o
               JOIN entities e ON e.id = o.agent_entity_id
               JOIN companies c ON c.id = o.agent_company_id
              WHERE o.request_id = ? AND o.agent_company_id IN (${placeholders})`
          )
          .bind(rfqId, ...myCompanyIds)
          .all<Record<string, unknown>>();
        offers = oRes.results ?? [];
      }

      const benchmarkCache = new Map<string, ReturnType<typeof computePortCostBenchmark>>();
      const getBenchmark = async (currency: string) => {
        const c = currency.toUpperCase();
        if (!benchmarkCache.has(c)) {
          const samples = await loadConsentedBenchmarkSamples(db, String(rfq.unlocode), c);
          benchmarkCache.set(
            c,
            computePortCostBenchmark(samples, {
              unlocode: String(rfq.unlocode),
              currency: c,
              ship_category: String(rfq.ship_category ?? 'unknown'),
              gross_tonnage: rfq.gross_tonnage != null ? Number(rfq.gross_tonnage) : null,
            })
          );
        }
        return benchmarkCache.get(c)!;
      };

      const enrichedOffers = [];
      for (const o of offers) {
        const linesRes = await db
          .prepare('SELECT line_code, description, amount, currency FROM offer_lines WHERE offer_id = ? ORDER BY sort_order ASC')
          .bind(String(o.id))
          .all<DaLineItem>();
        const benchmark = await getBenchmark(String(o.currency || 'USD'));
        enrichedOffers.push({
          ...o,
          lines: linesRes.results ?? [],
          port_cost_benchmark: benchmark,
        });
      }

      const defaultCurrency = String(offers[0]?.currency || 'USD');
      const primaryBenchmark = await getBenchmark(defaultCurrency);

      return jsonResponse({
        ok: true,
        request: {
          ...rfq,
          services: JSON.parse(String(rfq.services_json || '[]')),
          flagged_missing_certificates: JSON.parse(String(rfq.flagged_missing_certificates_json || '[]')),
        },
        offers: enrichedOffers,
        port_cost_benchmark: primaryBenchmark,
        fetched_at_utc: nowIso,
      });
    }

    // ── POST /api/v1/marketplace/requests/:id/offers (Claimed/verified agent submits structured Proforma DA) ──
    const offerPostMatch = /^\/api\/v1\/marketplace\/requests\/([^/]+)\/offers$/.exec(pathname);
    if (offerPostMatch && method === 'POST') {
      const user = await requireUser(db, request);
      const rfqId = offerPostMatch[1];
      const body = await readJsonObject(request);

      const agentCompanyId = String(body.agent_company_id ?? '').trim();
      const agentEntityId = String(body.agent_entity_id ?? '').trim();
      if (!agentCompanyId || !agentEntityId) {
        throw new HttpError(422, 'AGENT_COMPANY_AND_ENTITY_REQUIRED');
      }
      await requireMember(db, user, agentCompanyId, 'fleet_manager');

      const rfq = await db
        .prepare('SELECT id, owner_company_id, unlocode, vessel_name, status FROM port_call_requests WHERE id = ?')
        .bind(rfqId)
        .first<{ id: string; owner_company_id: string; unlocode: string; vessel_name: string; status: string }>();
      if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND');
      if (rfq.status !== 'open') throw new HttpError(409, 'RFQ_NOT_OPEN');
      if (rfq.owner_company_id === agentCompanyId) throw new HttpError(403, 'SELF_OFFER_NOT_ALLOWED');

      const qualified = await isAgentEntityQualified(db, agentCompanyId, agentEntityId, nowMs);
      if (!qualified.ok) {
        throw new HttpError(403, 'AGENT_ENTITY_NOT_CLAIMED_OR_VERIFIED', { reason: qualified.reason });
      }

      const currency = String(body.currency ?? 'USD').trim().toUpperCase();
      if (!ALLOWED_CURRENCIES.has(currency)) throw new HttpError(422, 'INVALID_CURRENCY');
      const validUntilUtc = normalizeIsoUtc(body.valid_until_utc, 'valid_until_utc');
      const lines = parseDaLines(body.lines, currency);
      const totalAmount = round2(lines.reduce((acc, l) => acc + l.amount, 0));
      const notes = body.notes ? String(body.notes).trim().slice(0, 800) : null;
      const consentBenchmark = body.consent_benchmark ? 1 : 0;

      const existingOffer = await db
        .prepare('SELECT id FROM offers WHERE request_id = ? AND agent_company_id = ?')
        .bind(rfqId, agentCompanyId)
        .first<{ id: string }>();

      const offerId = existingOffer?.id ?? newId('off');
      const stmts = [];
      if (existingOffer) {
        stmts.push(
          db
            .prepare(
              `UPDATE offers SET agent_entity_id = ?, currency = ?, total_amount = ?, valid_until_utc = ?,
                 notes = ?, consent_benchmark = ?, status = 'submitted', updated_at = ?
               WHERE id = ?`
            )
            .bind(agentEntityId, currency, totalAmount, validUntilUtc, notes, consentBenchmark, nowIso, offerId)
        );
        stmts.push(db.prepare('DELETE FROM offer_lines WHERE offer_id = ?').bind(offerId));
      } else {
        stmts.push(
          db
            .prepare(
              `INSERT INTO offers (
                 id, request_id, agent_company_id, agent_entity_id, currency, total_amount,
                 valid_until_utc, notes, consent_benchmark, status, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)`
            )
            .bind(
              offerId,
              rfqId,
              agentCompanyId,
              agentEntityId,
              currency,
              totalAmount,
              validUntilUtc,
              notes,
              consentBenchmark,
              user.id,
              nowIso,
              nowIso
            )
        );
      }

      lines.forEach((l, idx) => {
        stmts.push(
          db
            .prepare(
              `INSERT INTO offer_lines (id, offer_id, line_code, description, amount, currency, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(newId('ofl'), offerId, l.line_code, l.description, l.amount, l.currency, idx)
        );
      });

      await db.batch(stmts);

      await createNotification(
        db,
        rfq.owner_company_id,
        'offer_received',
        `Proforma DA received for ${rfq.vessel_name} (${rfq.unlocode})`,
        `${qualified.entityName ?? agentEntityId}: ${currency} ${totalAmount.toFixed(2)}`,
        offerId,
        nowIso
      );

      await audit(db, agentCompanyId, user.id, 'marketplace.offer.submit', `${offerId}:${rfqId}:${totalAmount}`);

      return jsonResponse(
        {
          ok: true,
          offer: {
            id: offerId,
            request_id: rfqId,
            agent_company_id: agentCompanyId,
            agent_entity_id: agentEntityId,
            currency,
            total_amount: totalAmount,
            valid_until_utc: validUntilUtc,
            notes,
            status: 'submitted',
            lines,
            created_at: nowIso,
          },
        },
        201
      );
    }

    // ── POST /api/v1/marketplace/requests/:id/accept (Owner fleet_manager+ accepts -> port_call + Task 09 activity evidence) ──
    const acceptMatch = /^\/api\/v1\/marketplace\/requests\/([^/]+)\/accept$/.exec(pathname);
    if (acceptMatch && method === 'POST') {
      const user = await requireUser(db, request);
      const rfqId = acceptMatch[1];
      const body = await readJsonObject(request);
      const offerId = String(body.offer_id ?? '').trim();
      if (!offerId) throw new HttpError(422, 'OFFER_ID_REQUIRED');

      const rfq = await db
        .prepare('SELECT * FROM port_call_requests WHERE id = ?')
        .bind(rfqId)
        .first<{
          id: string;
          owner_company_id: string;
          ship_id: string;
          vessel_imo: string;
          vessel_name: string;
          ship_category: string;
          gross_tonnage: number | null;
          unlocode: string;
          eta_from_utc: string;
          status: string;
        }>();
      if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND');

      // Role check (AC 3): viewer MUST be rejected with 403 ROLE_TOO_LOW!
      await requireMember(db, user, rfq.owner_company_id, 'fleet_manager');
      if (rfq.status !== 'open') throw new HttpError(409, 'RFQ_ALREADY_CLOSED');

      const offer = await db
        .prepare('SELECT * FROM offers WHERE id = ? AND request_id = ?')
        .bind(offerId, rfqId)
        .first<{
          id: string;
          agent_company_id: string;
          agent_entity_id: string;
          currency: string;
          total_amount: number;
          consent_benchmark: number;
          status: string;
        }>();
      if (!offer || offer.status !== 'submitted') throw new HttpError(404, 'OFFER_NOT_FOUND');

      const consentBenchmark = body.consent_benchmark ? 1 : offer.consent_benchmark ? 1 : 0;
      const portCallId = newId('pc');
      const evidenceId = `ev:activity:${portCallId}`;

      await db.batch([
        db
          .prepare(`UPDATE port_call_requests SET status = 'awarded', updated_at = ? WHERE id = ?`)
          .bind(nowIso, rfqId),
        db
          .prepare(`UPDATE offers SET status = 'accepted', updated_at = ? WHERE id = ?`)
          .bind(nowIso, offerId),
        db
          .prepare(`UPDATE offers SET status = 'rejected', updated_at = ? WHERE request_id = ? AND id != ? AND status = 'submitted'`)
          .bind(nowIso, rfqId, offerId),
        db
          .prepare(
            `INSERT INTO port_calls (
               id, request_id, accepted_offer_id, owner_company_id, agent_company_id, agent_entity_id,
               ship_id, vessel_imo, vessel_name, ship_category, gross_tonnage, unlocode,
               eta_utc, proforma_currency, proforma_total, consent_benchmark, evidence_id,
               source_kind, status, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'marketplace_award', 'scheduled', ?, ?, ?)`
          )
          .bind(
            portCallId,
            rfqId,
            offerId,
            rfq.owner_company_id,
            offer.agent_company_id,
            offer.agent_entity_id,
            rfq.ship_id,
            rfq.vessel_imo,
            rfq.vessel_name,
            rfq.ship_category,
            rfq.gross_tonnage,
            rfq.unlocode,
            rfq.eta_from_utc,
            offer.currency,
            offer.total_amount,
            consentBenchmark,
            evidenceId,
            user.id,
            nowIso,
            nowIso
          ),
        // Task 09 activity evidence chain link!
        db
          .prepare(
            `INSERT OR IGNORE INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json)
             VALUES (?, ?, 'activity', ?, ?, ?)`
          )
          .bind(
            evidenceId,
            offer.agent_entity_id,
            `caelus://port-calls/${portCallId}`,
            nowIso,
            JSON.stringify({
              port_call_id: portCallId,
              request_id: rfqId,
              offer_id: offerId,
              unlocode: rfq.unlocode,
              vessel_imo: rfq.vessel_imo,
              vessel_name: rfq.vessel_name,
              source: 'marketplace_award',
            })
          ),
      ]);

      await createNotification(
        db,
        offer.agent_company_id,
        'offer_accepted',
        `Offer accepted for ${rfq.vessel_name} at ${rfq.unlocode}`,
        `Port call ${portCallId} created (${offer.currency} ${offer.total_amount.toFixed(2)}).`,
        portCallId,
        nowIso
      );

      await audit(db, rfq.owner_company_id, user.id, 'marketplace.offer.accept', `${portCallId}:${offerId}`);

      return jsonResponse({
        ok: true,
        port_call: {
          id: portCallId,
          request_id: rfqId,
          accepted_offer_id: offerId,
          owner_company_id: rfq.owner_company_id,
          agent_company_id: offer.agent_company_id,
          agent_entity_id: offer.agent_entity_id,
          vessel_imo: rfq.vessel_imo,
          vessel_name: rfq.vessel_name,
          unlocode: rfq.unlocode,
          proforma_currency: offer.currency,
          proforma_total: offer.total_amount,
          evidence_id: evidenceId,
          evidence_kind: 'activity',
          status: 'scheduled',
          created_at: nowIso,
        },
      });
    }

    // ── GET /api/v1/marketplace/port-calls ──
    if (pathname === '/api/v1/marketplace/port-calls' && (method === 'GET' || method === 'HEAD')) {
      const user = await currentUser(db, request);
      if (!user) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: false, port_calls: [], fetched_at_utc: nowIso });
      }
      const companyId = (url.searchParams.get('company_id') || '').trim();
      let companyIds: string[] = [];
      if (companyId) {
        await requireMember(db, user, companyId, 'viewer');
        companyIds = [companyId];
      } else {
        const mems = await db
          .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
          .bind(user.id)
          .all<{ company_id: string }>();
        companyIds = (mems.results ?? []).map((m) => m.company_id);
      }
      if (companyIds.length === 0) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: true, port_calls: [], fetched_at_utc: nowIso });
      }
      const ph = companyIds.map(() => '?').join(',');
      const res = await db
        .prepare(
          `SELECT * FROM port_calls
            WHERE owner_company_id IN (${ph}) OR agent_company_id IN (${ph})
            ORDER BY updated_at DESC LIMIT 100`
        )
        .bind(...companyIds, ...companyIds)
        .all<Record<string, unknown>>();

      return jsonResponse({
        ok: true,
        db_bound: true,
        signed_in: true,
        port_calls: (res.results ?? []).map((row) => ({
          ...row,
          final_da_lines: row.final_da_lines_json ? JSON.parse(String(row.final_da_lines_json)) : null,
          final_da_variance: row.final_da_variance_json ? JSON.parse(String(row.final_da_variance_json)) : null,
        })),
        fetched_at_utc: nowIso,
      });
    }

    // ── POST /api/v1/marketplace/port-calls/:id/final-da (Upload Final DA + auto Proforma variance) ──
    const finalDaMatch = /^\/api\/v1\/marketplace\/port-calls\/([^/]+)\/final-da$/.exec(pathname);
    if (finalDaMatch && method === 'POST') {
      const user = await requireUser(db, request);
      const portCallId = finalDaMatch[1];
      const body = await readJsonObject(request);

      const pc = await db
        .prepare('SELECT * FROM port_calls WHERE id = ?')
        .bind(portCallId)
        .first<{
          id: string;
          accepted_offer_id: string | null;
          owner_company_id: string;
          agent_company_id: string | null;
          unlocode: string;
          vessel_name: string;
          proforma_currency: string | null;
          consent_benchmark: number;
        }>();
      if (!pc) throw new HttpError(404, 'PORT_CALL_NOT_FOUND');

      // Allow fleet_manager+ in owner company (or assigned agent company); viewer gets 403!
      let authorizedCompany = pc.owner_company_id;
      try {
        await requireMember(db, user, pc.owner_company_id, 'fleet_manager');
      } catch (ownerErr) {
        if (ownerErr instanceof HttpError && ownerErr.status === 404 && pc.agent_company_id) {
          await requireMember(db, user, pc.agent_company_id, 'fleet_manager');
          authorizedCompany = pc.agent_company_id;
        } else {
          throw ownerErr;
        }
      }

      const currency = String(body.currency ?? pc.proforma_currency ?? 'USD').trim().toUpperCase();
      if (!ALLOWED_CURRENCIES.has(currency)) throw new HttpError(422, 'INVALID_CURRENCY');
      const finalLines = parseDaLines(body.lines, currency);
      const finalTotal = round2(finalLines.reduce((acc, l) => acc + l.amount, 0));

      let proformaLines: DaLineItem[] = [];
      if (pc.accepted_offer_id) {
        const pRes = await db
          .prepare('SELECT line_code, description, amount, currency FROM offer_lines WHERE offer_id = ? ORDER BY sort_order ASC')
          .bind(pc.accepted_offer_id)
          .all<DaLineItem>();
        proformaLines = pRes.results ?? [];
      }

      const variance = compareFinalDaToProforma(proformaLines, finalLines, currency);
      const consentBenchmark =
        body.consent_benchmark !== undefined ? (body.consent_benchmark ? 1 : 0) : pc.consent_benchmark;

      await db
        .prepare(
          `UPDATE port_calls
              SET final_da_currency = ?, final_da_total = ?, final_da_lines_json = ?,
                  final_da_variance_json = ?, consent_benchmark = ?, status = 'final_da_settled', updated_at = ?
            WHERE id = ?`
        )
        .bind(
          currency,
          finalTotal,
          JSON.stringify(finalLines),
          JSON.stringify(variance),
          consentBenchmark,
          nowIso,
          portCallId
        )
        .run();

      const notifyTarget = authorizedCompany === pc.owner_company_id ? pc.agent_company_id : pc.owner_company_id;
      if (notifyTarget) {
        await createNotification(
          db,
          notifyTarget,
          'final_da_uploaded',
          `Final DA uploaded for ${pc.vessel_name} (${pc.unlocode})`,
          `Final ${currency} ${finalTotal.toFixed(2)} vs Proforma ${currency} ${variance.proforma_total.toFixed(2)} (delta ${variance.delta_amount >= 0 ? '+' : ''}${variance.delta_amount.toFixed(2)}).`,
          portCallId,
          nowIso
        );
      }

      await audit(db, authorizedCompany, user.id, 'marketplace.final_da.upload', `${portCallId}:${finalTotal}`);

      return jsonResponse({
        ok: true,
        port_call_id: portCallId,
        final_da_currency: currency,
        final_da_total: finalTotal,
        variance,
        status: 'final_da_settled',
      });
    }

    // ── GET /api/v1/marketplace/notifications & POST /api/v1/marketplace/notifications/read ──
    if (pathname === '/api/v1/marketplace/notifications' && (method === 'GET' || method === 'HEAD')) {
      const user = await currentUser(db, request);
      if (!user) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: false, notifications: [], fetched_at_utc: nowIso });
      }
      const companyId = (url.searchParams.get('company_id') || '').trim();
      let companyIds: string[] = [];
      if (companyId) {
        await requireMember(db, user, companyId, 'viewer');
        companyIds = [companyId];
      } else {
        const mems = await db
          .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
          .bind(user.id)
          .all<{ company_id: string }>();
        companyIds = (mems.results ?? []).map((m) => m.company_id);
      }
      if (companyIds.length === 0) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: true, notifications: [], fetched_at_utc: nowIso });
      }
      const ph = companyIds.map(() => '?').join(',');
      const res = await db
        .prepare(`SELECT * FROM marketplace_notifications WHERE company_id IN (${ph}) ORDER BY created_at DESC LIMIT 60`)
        .bind(...companyIds)
        .all<Record<string, unknown>>();
      return jsonResponse({
        ok: true,
        db_bound: true,
        signed_in: true,
        notifications: res.results ?? [],
        fetched_at_utc: nowIso,
      });
    }

    if (pathname === '/api/v1/marketplace/notifications/read' && method === 'POST') {
      const user = await requireUser(db, request);
      const body = await readJsonObject(request);
      const companyId = String(body.company_id ?? '').trim();
      if (!companyId) throw new HttpError(422, 'COMPANY_ID_REQUIRED');
      await requireMember(db, user, companyId, 'viewer');
      await db
        .prepare('UPDATE marketplace_notifications SET read_at = ? WHERE company_id = ? AND read_at IS NULL')
        .bind(nowIso, companyId)
        .run();
      return jsonResponse({ ok: true, read_at: nowIso });
    }

    return jsonResponse({ ok: false, error: 'MARKETPLACE_ENDPOINT_NOT_FOUND', path: pathname }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
