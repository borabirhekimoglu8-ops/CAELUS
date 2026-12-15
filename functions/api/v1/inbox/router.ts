/**
 * CAELUS Task 10 (Part B) — Inbox-to-Company-Twin API & Cloudflare Email Worker Handler.
 *
 * Inbound email address per company: `<company-slug>@in.caelusmaritime.dev`
 *
 * Security & privacy invariants:
 *  - Verifies the company owns the sending domain AND SPF/DKIM passed before processing.
 *  - Deterministic MIME/NOR/SOF/DA/ETA/PDF/XLSX extraction runs first; Workers AI is called
 *    only for free-text gaps and strictly within the company's daily neuron budget.
 *  - Raw emails are sealed with the company's ML-KEM-768 + AES-256-GCM + ML-DSA-65 key and
 *    deleted immediately after extraction unless `retain_encrypted_raw = 1` (explicit opt-in).
 *  - Nothing mutates `ships`, `port_calls`, `entities`, or `evidence` until a user with
 *    `fleet_manager` (or higher) role accepts the suggestion in the Human Review Queue;
 *    viewers receive `403 ROLE_TOO_LOW`.
 *  - Accepted extractions write Task 09 `'document'` evidence.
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
} from '../company/_auth';
import { normalizeEntityKey } from '../../../../src/domain/entities/evidenceChain';
import {
  extractEmailAddress,
  extractMaritimeOperationsFromEmail,
  parseRawMimeEmail,
  verifySenderDomainAuth,
  type ExtractedMaritimeOperation,
} from '../../../../src/domain/inbox/maritimeEmailExtractor';
import { ensureMarketplaceSchema } from '../marketplace/_schema';
import {
  DOMAIN_PROOF_RECHECK_MS,
  DOMAIN_PROOF_SUBDOMAIN_LABEL,
  checkDomainProof,
  domainProofTxtValue,
  newDomainProofToken,
} from './_domain_proof';
import {
  provisionCompanyVaultKey,
  sealCompanyRawEmail,
  type CompanyVaultKeyMaterial,
} from './_vault_crypto';

export const CAELUS_INBOX_DOMAIN = 'in.caelusmaritime.dev';
export const DEFAULT_DAILY_NEURON_BUDGET = 500;
const WORKERS_AI_EXTRACT_NEURON_COST = 35;
const WORKERS_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export interface ForwardableEmailMessageLike {
  from: string;
  to: string;
  headers: Headers;
  raw: ReadableStream<Uint8Array>;
  rawSize: number;
  setReject(reason: string): void;
  forward?(rcptTo: string, headers?: Headers): Promise<void>;
}

interface CompanyInboxSettingsRow extends CompanyVaultKeyMaterial {
  company_id: string;
  inbox_slug: string;
  allowed_sender_domains_json: string;
  retain_encrypted_raw: number;
  consent_anonymised_benchmarks: number;
  daily_neuron_budget: number;
  neurons_used_today: number;
  neurons_day_utc: string | null;
  created_at: string;
  updated_at: string;
}

interface InboxDomainProofRow {
  company_id: string;
  domain: string;
  token: string;
  verified_utc: string | null;
  last_checked_utc: string | null;
  last_check_detail: string | null;
  created_at: string;
}

function domainProofView(row: InboxDomainProofRow) {
  return {
    domain: row.domain,
    verified: Boolean(row.verified_utc),
    verified_utc: row.verified_utc,
    last_checked_utc: row.last_checked_utc,
    last_check_detail: row.last_check_detail,
    txt_record_names: [row.domain, `${DOMAIN_PROOF_SUBDOMAIN_LABEL}.${row.domain}`],
    txt_record_value: domainProofTxtValue(row.token),
  };
}

async function loadDomainProofs(db: D1DatabaseLike, companyId: string): Promise<InboxDomainProofRow[]> {
  const res = await db
    .prepare('SELECT * FROM inbox_domain_proofs WHERE company_id = ? ORDER BY domain')
    .bind(companyId)
    .all<InboxDomainProofRow>();
  return res.results ?? [];
}

/** Gives every listed domain a proof row (keeping existing tokens) and drops rows for unlisted ones. */
async function syncDomainProofs(
  db: D1DatabaseLike,
  companyId: string,
  domains: readonly string[],
  nowIso: string
): Promise<InboxDomainProofRow[]> {
  const existing = await loadDomainProofs(db, companyId);
  const keep = new Set(domains);
  const have = new Set(existing.map((r) => r.domain));
  const stmts = [];
  for (const row of existing) {
    if (!keep.has(row.domain)) {
      stmts.push(
        db.prepare('DELETE FROM inbox_domain_proofs WHERE company_id = ? AND domain = ?').bind(companyId, row.domain)
      );
    }
  }
  for (const domain of domains) {
    if (!have.has(domain)) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO inbox_domain_proofs (company_id, domain, token, verified_utc, last_checked_utc, last_check_detail, created_at)
             VALUES (?, ?, ?, NULL, NULL, NULL, ?)`
          )
          .bind(companyId, domain, newDomainProofToken(), nowIso)
      );
    }
  }
  if (stmts.length > 0) await db.batch(stmts);
  return loadDomainProofs(db, companyId);
}

async function recordDomainProofCheck(
  db: D1DatabaseLike,
  row: InboxDomainProofRow,
  verified: boolean | null,
  detail: string,
  nowIso: string
): Promise<InboxDomainProofRow> {
  // verified === null means DNS could not be asked: keep the previous state, only log the attempt.
  const verifiedUtc = verified === null ? row.verified_utc : verified ? (row.verified_utc ?? nowIso) : null;
  await db
    .prepare(
      `UPDATE inbox_domain_proofs
          SET verified_utc = ?, last_checked_utc = ?, last_check_detail = ?
        WHERE company_id = ? AND domain = ?`
    )
    .bind(verifiedUtc, nowIso, detail.slice(0, 120), row.company_id, row.domain)
    .run();
  return { ...row, verified_utc: verifiedUtc, last_checked_utc: nowIso, last_check_detail: detail.slice(0, 120) };
}

function normalizeSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (slug.length < 3) {
    throw new HttpError(422, 'INVALID_INBOX_SLUG');
  }
  return slug;
}

function parseAllowedDomains(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const d = String(item ?? '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^@/, '')
      .replace(/\/.*$/, '');
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) out.add(d);
  }
  return Array.from(out).slice(0, 20);
}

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

async function maybeRefineWithWorkersAi(
  env: PagesEnv,
  db: D1DatabaseLike,
  settings: CompanyInboxSettingsRow,
  deterministic: ExtractedMaritimeOperation,
  subject: string,
  bodyExcerpt: string,
  todayUtc: string
): Promise<{ extracted: ExtractedMaritimeOperation; usedAi: boolean; neuronsSpent: number }> {
  if (!deterministic.needs_ai_fallback || !env.AI) {
    return { extracted: deterministic, usedAi: false, neuronsSpent: 0 };
  }
  const usedToday = settings.neurons_day_utc === todayUtc ? Number(settings.neurons_used_today ?? 0) : 0;
  const budget = Number(settings.daily_neuron_budget ?? DEFAULT_DAILY_NEURON_BUDGET);
  if (usedToday + WORKERS_AI_EXTRACT_NEURON_COST > budget) {
    return { extracted: deterministic, usedAi: false, neuronsSpent: 0 };
  }

  try {
    const aiResp = (await env.AI.run(WORKERS_AI_MODEL, {
      messages: [
        {
          role: 'system',
          content:
            'Extract missing maritime port-call JSON fields strictly from the email text. Return ONLY a JSON object with keys: vessel_name, unlocode, port_name, agent_name, terminal_name, cargo_type. Use null if unknown.',
        },
        {
          role: 'user',
          content: `Subject: ${subject}\n\n${bodyExcerpt.slice(0, 1500)}`,
        },
      ],
      max_tokens: 220,
      temperature: 0,
    })) as { response?: string };

    const rawText = typeof aiResp?.response === 'string' ? aiResp.response : '';
    const jsonMatch = /\{[\s\S]*\}/.exec(rawText);
    const merged: ExtractedMaritimeOperation = { ...deterministic };
    if (jsonMatch) {
      const patch = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      if (!merged.vessel_name && typeof patch.vessel_name === 'string' && patch.vessel_name.trim()) {
        merged.vessel_name = patch.vessel_name.trim().toUpperCase();
      }
      if (!merged.unlocode && typeof patch.unlocode === 'string' && /^[A-Z]{2}[A-Z0-9]{3}$/i.test(patch.unlocode.trim())) {
        merged.unlocode = patch.unlocode.trim().toUpperCase();
      }
      if (!merged.port_name && typeof patch.port_name === 'string' && patch.port_name.trim()) {
        merged.port_name = patch.port_name.trim();
      }
      if (!merged.agent_name && typeof patch.agent_name === 'string' && patch.agent_name.trim()) {
        merged.agent_name = patch.agent_name.trim();
      }
      if (!merged.terminal_name && typeof patch.terminal_name === 'string' && patch.terminal_name.trim()) {
        merged.terminal_name = patch.terminal_name.trim();
      }
      if (!merged.cargo_type && typeof patch.cargo_type === 'string' && patch.cargo_type.trim()) {
        merged.cargo_type = patch.cargo_type.trim();
      }
    }

    await db
      .prepare('UPDATE company_inbox_settings SET neurons_used_today = ?, neurons_day_utc = ? WHERE company_id = ?')
      .bind(usedToday + WORKERS_AI_EXTRACT_NEURON_COST, todayUtc, settings.company_id)
      .run();

    return { extracted: merged, usedAi: true, neuronsSpent: WORKERS_AI_EXTRACT_NEURON_COST };
  } catch {
    return { extracted: deterministic, usedAi: false, neuronsSpent: 0 };
  }
}

export interface EmailIngestOutcome {
  ok: boolean;
  rejected: boolean;
  reason: string;
  message_id?: string;
  extraction_id?: string;
  company_id?: string;
  raw_retained?: boolean;
  extraction_method?: 'deterministic' | 'deterministic+workers_ai' | 'rejected_auth';
  extracted?: ExtractedMaritimeOperation;
}

/**
 * Core inbound email processing pipeline shared by Cloudflare Email Routing (`email()` handler)
 * and authenticated company `.eml` uploads (`POST /api/v1/inbox/ingest`).
 */
export async function ingestRawCompanyEmail(params: {
  env: PagesEnv;
  envelopeFrom: string;
  envelopeTo: string;
  rawMimeBytes: Uint8Array;
  companyIdOverride?: string;
  nowMs?: number;
  /** `member_upload` when a signed-in member submitted the .eml by hand (its headers prove nothing). */
  source?: 'email_routing' | 'member_upload';
  fetchFn?: typeof fetch;
}): Promise<EmailIngestOutcome> {
  const db = params.env.DB;
  if (!db) {
    return { ok: false, rejected: true, reason: 'INBOX_STORAGE_NOT_CONFIGURED' };
  }
  await ensureMarketplaceSchema(db);

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const todayUtc = nowIso.slice(0, 10);

  // 1. Resolve target company by `<company-slug>@in.caelusmaritime.dev` or explicit companyIdOverride
  let settings: CompanyInboxSettingsRow | null = null;
  if (params.companyIdOverride) {
    settings = await db
      .prepare('SELECT * FROM company_inbox_settings WHERE company_id = ?')
      .bind(params.companyIdOverride)
      .first<CompanyInboxSettingsRow>();
  } else {
    const toAddr = extractEmailAddress(params.envelopeTo);
    const atIdx = toAddr.indexOf('@');
    if (atIdx <= 0) {
      return { ok: false, rejected: true, reason: 'INVALID_RECIPIENT_ADDRESS' };
    }
    const slug = toAddr.slice(0, atIdx).toLowerCase();
    const host = toAddr.slice(atIdx + 1).toLowerCase();
    if (host !== CAELUS_INBOX_DOMAIN) {
      return { ok: false, rejected: true, reason: 'UNRECOGNIZED_INBOX_DOMAIN' };
    }
    settings = await db
      .prepare('SELECT * FROM company_inbox_settings WHERE inbox_slug = ?')
      .bind(slug)
      .first<CompanyInboxSettingsRow>();
  }

  if (!settings) {
    return { ok: false, rejected: true, reason: 'UNKNOWN_COMPANY_INBOX' };
  }

  const parsed = await parseRawMimeEmail(params.rawMimeBytes);
  const configuredDomains = JSON.parse(settings.allowed_sender_domains_json || '[]') as string[];

  // Only domains whose ownership is proven by DNS TXT count. A proof older than a week is read
  // again from DNS when mail arrives from that domain; if the record is gone, the proof lapses.
  const fromDomain = extractEmailAddress(parsed.from).split('@')[1] ?? '';
  const proofs = (await loadDomainProofs(db, settings.company_id)).filter((p) => configuredDomains.includes(p.domain));
  for (let i = 0; i < proofs.length; i += 1) {
    const p = proofs[i];
    const covers = fromDomain === p.domain || fromDomain.endsWith(`.${p.domain}`);
    const stale = !p.last_checked_utc || nowMs - Date.parse(p.last_checked_utc) > DOMAIN_PROOF_RECHECK_MS;
    if (covers && p.verified_utc && stale) {
      const check = await checkDomainProof({ domain: p.domain, token: p.token, fetchFn: params.fetchFn });
      proofs[i] = await recordDomainProofCheck(db, p, check.verified, check.detail, nowIso);
    }
  }
  const allowedDomains = proofs.filter((p) => p.verified_utc).map((p) => p.domain);
  const auth = verifySenderDomainAuth(parsed, params.envelopeFrom || parsed.from, allowedDomains, {
    mode: params.source ?? 'email_routing',
  });
  if (
    !auth.domainAllowed &&
    auth.senderDomain &&
    configuredDomains.some((d) => auth.senderDomain === d || auth.senderDomain.endsWith(`.${d}`))
  ) {
    auth.reason = 'sender_domain_not_verified';
  }

  const msgId = newId('imsg');
  if (!auth.verified) {
    await db
      .prepare(
        `INSERT INTO inbox_messages (
           id, company_id, message_id_header, envelope_from, envelope_to, sender_domain,
           spf_result, dkim_result, auth_verified, subject, received_utc,
           sealed_raw_json, raw_purged_utc, extraction_method, neurons_spent
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, 'rejected_auth', 0)`
      )
      .bind(
        msgId,
        settings.company_id,
        parsed.messageId,
        params.envelopeFrom || parsed.from,
        params.envelopeTo || parsed.to,
        auth.senderDomain || 'unknown',
        auth.spf,
        auth.dkim,
        parsed.subject.slice(0, 240),
        nowIso,
        nowIso
      )
      .run();
    return { ok: false, rejected: true, reason: auth.reason, message_id: msgId, company_id: settings.company_id };
  }

  // 2. Deterministic extraction first, optional budget-capped Workers AI refinement only if needed
  const deterministic = extractMaritimeOperationsFromEmail(parsed);
  const { extracted, usedAi, neuronsSpent } = await maybeRefineWithWorkersAi(
    params.env,
    db,
    settings,
    deterministic,
    parsed.subject,
    parsed.textBody,
    todayUtc
  );

  // 3. Privacy invariant: seal raw email with company ML-KEM-768+AES-256-GCM+ML-DSA-65 key ONLY if opted in;
  //    otherwise delete raw immediately after extraction (`sealed_raw_json = NULL`, `raw_purged_utc = nowIso`).
  let sealedRawJson: string | null = null;
  let rawPurgedUtc: string | null = nowIso;
  if (settings.retain_encrypted_raw === 1) {
    const sealed = await sealCompanyRawEmail({
      companyId: settings.company_id,
      messageId: msgId,
      createdAtUtc: nowIso,
      rawMimeBytes: params.rawMimeBytes,
      material: settings,
    });
    sealedRawJson = JSON.stringify(sealed);
    rawPurgedUtc = null;
  }

  const extractionMethod = usedAi ? 'deterministic+workers_ai' : 'deterministic';
  const extractionId = newId('iext');

  await db.batch([
    db
      .prepare(
        `INSERT INTO inbox_messages (
           id, company_id, message_id_header, envelope_from, envelope_to, sender_domain,
           spf_result, dkim_result, auth_verified, subject, received_utc,
           sealed_raw_json, raw_purged_utc, extraction_method, neurons_spent
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        msgId,
        settings.company_id,
        parsed.messageId,
        params.envelopeFrom || parsed.from,
        params.envelopeTo || parsed.to,
        auth.senderDomain,
        auth.spf,
        auth.dkim,
        parsed.subject.slice(0, 240),
        nowIso,
        sealedRawJson,
        rawPurgedUtc,
        extractionMethod,
        neuronsSpent
      ),
    db
      .prepare(
        `INSERT INTO inbox_extractions (
           id, message_id, company_id, doc_kind, source_snippet, extracted_json,
           confidence, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .bind(
        extractionId,
        msgId,
        settings.company_id,
        extracted.doc_kind,
        extracted.source_snippet,
        JSON.stringify(extracted),
        extracted.confidence,
        nowIso
      ),
    db
      .prepare(
        `INSERT INTO marketplace_notifications (id, company_id, kind, title, body, ref_id, read_at, created_at)
         VALUES (?, ?, 'inbox_suggestion_ready', ?, ?, ?, NULL, ?)`
      )
      .bind(
        newId('ntf'),
        settings.company_id,
        `Inbox suggestion (${extracted.doc_kind}): ${extracted.vessel_name ?? parsed.subject.slice(0, 48)}`,
        `Pending fleet_manager review${extracted.unlocode ? ` at ${extracted.unlocode}` : ''}.`,
        extractionId,
        nowIso
      ),
  ]);

  return {
    ok: true,
    rejected: false,
    reason: 'queued_for_human_review',
    message_id: msgId,
    extraction_id: extractionId,
    company_id: settings.company_id,
    raw_retained: settings.retain_encrypted_raw === 1,
    extraction_method: extractionMethod,
    extracted,
  };
}

/**
 * Cloudflare Email Routing `email()` entrypoint handler.
 * Buffers `message.raw` once (single-use stream) and rejects unauthenticated/unknown senders.
 */
export async function handleInboundCompanyEmail(
  message: ForwardableEmailMessageLike,
  env: PagesEnv
): Promise<EmailIngestOutcome> {
  const rawBuffer = await new Response(message.raw).arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  const outcome = await ingestRawCompanyEmail({
    env,
    envelopeFrom: message.from,
    envelopeTo: message.to,
    rawMimeBytes: rawBytes,
  });
  if (outcome.rejected) {
    message.setReject(`CAELUS inbox rejected message: ${outcome.reason}`);
  }
  return outcome;
}

export async function handleInboxApi(
  request: Request,
  env: PagesEnv,
  pathname: string
): Promise<Response | null> {
  if (!pathname.startsWith('/api/v1/inbox')) return null;

  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const nowIso = new Date().toISOString();

  try {
    if (!env.DB) {
      if (method === 'GET' || method === 'HEAD') {
        if (pathname === '/api/v1/inbox/settings') {
          return jsonResponse({ ok: true, db_bound: false, signed_in: false, settings: null, fetched_at_utc: nowIso });
        }
        if (pathname === '/api/v1/inbox/extractions') {
          return jsonResponse({ ok: true, db_bound: false, signed_in: false, extractions: [], fetched_at_utc: nowIso });
        }
      }
      return jsonResponse({ ok: false, error: 'INBOX_STORAGE_NOT_CONFIGURED' }, 503);
    }

    const db = env.DB;
    await ensureMarketplaceSchema(db);
    if (method !== 'GET' && method !== 'HEAD') {
      assertSameOrigin(request);
    }

    // ── GET /api/v1/inbox/settings?company_id=... ──
    if (pathname === '/api/v1/inbox/settings' && (method === 'GET' || method === 'HEAD')) {
      const user = await currentUser(db, request);
      if (!user) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: false, settings: null, fetched_at_utc: nowIso });
      }
      const companyId = (url.searchParams.get('company_id') || '').trim();
      if (!companyId) throw new HttpError(422, 'COMPANY_ID_REQUIRED');
      await requireMember(db, user, companyId, 'viewer');

      const row = await db
        .prepare('SELECT * FROM company_inbox_settings WHERE company_id = ?')
        .bind(companyId)
        .first<CompanyInboxSettingsRow>();

      if (!row) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: true, settings: null, fetched_at_utc: nowIso });
      }
      return jsonResponse({
        ok: true,
        db_bound: true,
        signed_in: true,
        settings: {
          company_id: row.company_id,
          inbox_slug: row.inbox_slug,
          inbox_address: `${row.inbox_slug}@${CAELUS_INBOX_DOMAIN}`,
          allowed_sender_domains: JSON.parse(row.allowed_sender_domains_json || '[]'),
          retain_encrypted_raw: row.retain_encrypted_raw === 1,
          consent_anonymised_benchmarks: row.consent_anonymised_benchmarks === 1,
          vault_key_id: row.vault_key_id,
          daily_neuron_budget: row.daily_neuron_budget,
          neurons_used_today: row.neurons_day_utc === nowIso.slice(0, 10) ? row.neurons_used_today : 0,
          updated_at: row.updated_at,
          domain_proofs: (await loadDomainProofs(db, companyId)).map(domainProofView),
        },
        fetched_at_utc: nowIso,
      });
    }

    // ── PUT /api/v1/inbox/settings (admin+ configures forwarding slug, domains, privacy & vault key) ──
    if (pathname === '/api/v1/inbox/settings' && method === 'PUT') {
      const user = await requireUser(db, request);
      const body = await readJsonObject(request);
      const companyId = String(body.company_id ?? '').trim();
      if (!companyId) throw new HttpError(422, 'COMPANY_ID_REQUIRED');
      await requireMember(db, user, companyId, 'admin');

      const company = await db
        .prepare('SELECT id, legal_name, short_code FROM companies WHERE id = ?')
        .bind(companyId)
        .first<{ id: string; legal_name: string; short_code: string | null }>();
      if (!company) throw new HttpError(404, 'COMPANY_NOT_FOUND');

      const existing = await db
        .prepare('SELECT * FROM company_inbox_settings WHERE company_id = ?')
        .bind(companyId)
        .first<CompanyInboxSettingsRow>();

      const slug = normalizeSlug(
        String(body.inbox_slug ?? existing?.inbox_slug ?? company.short_code ?? company.legal_name)
      );
      const domains = parseAllowedDomains(
        body.allowed_sender_domains ?? (existing ? JSON.parse(existing.allowed_sender_domains_json || '[]') : [])
      );
      const retainRaw = body.retain_encrypted_raw !== undefined
        ? (body.retain_encrypted_raw ? 1 : 0)
        : (existing?.retain_encrypted_raw ?? 0);
      const consentBench = body.consent_anonymised_benchmarks !== undefined
        ? (body.consent_anonymised_benchmarks ? 1 : 0)
        : (existing?.consent_anonymised_benchmarks ?? 0);
      const neuronBudget =
        typeof body.daily_neuron_budget === 'number' && Number.isFinite(body.daily_neuron_budget)
          ? Math.max(0, Math.min(2000, Math.floor(body.daily_neuron_budget)))
          : (existing?.daily_neuron_budget ?? DEFAULT_DAILY_NEURON_BUDGET);

      const vaultMat: CompanyVaultKeyMaterial = existing ?? (await provisionCompanyVaultKey(companyId));

      try {
        if (existing) {
          await db
            .prepare(
              `UPDATE company_inbox_settings
                  SET inbox_slug = ?, allowed_sender_domains_json = ?, retain_encrypted_raw = ?,
                      consent_anonymised_benchmarks = ?, daily_neuron_budget = ?, updated_at = ?
                WHERE company_id = ?`
            )
            .bind(slug, JSON.stringify(domains), retainRaw, consentBench, neuronBudget, nowIso, companyId)
            .run();
        } else {
          await db
            .prepare(
              `INSERT INTO company_inbox_settings (
                 company_id, inbox_slug, allowed_sender_domains_json, retain_encrypted_raw,
                 consent_anonymised_benchmarks, vault_key_id, vault_kem_pubkey_b64,
                 vault_dsa_pubkey_b64, vault_wrapped_secret_json, daily_neuron_budget,
                 neurons_used_today, neurons_day_utc, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
            )
            .bind(
              companyId,
              slug,
              JSON.stringify(domains),
              retainRaw,
              consentBench,
              vaultMat.vault_key_id,
              vaultMat.vault_kem_pubkey_b64,
              vaultMat.vault_dsa_pubkey_b64,
              vaultMat.vault_wrapped_secret_json,
              neuronBudget,
              nowIso.slice(0, 10),
              nowIso,
              nowIso
            )
            .run();
        }
      } catch {
        throw new HttpError(409, 'INBOX_SLUG_ALREADY_TAKEN');
      }

      await audit(db, companyId, user.id, 'inbox.settings.save', `${slug}@${CAELUS_INBOX_DOMAIN}`);
      const proofRows = await syncDomainProofs(db, companyId, domains, nowIso);

      return jsonResponse({
        ok: true,
        settings: {
          company_id: companyId,
          inbox_slug: slug,
          inbox_address: `${slug}@${CAELUS_INBOX_DOMAIN}`,
          allowed_sender_domains: domains,
          retain_encrypted_raw: retainRaw === 1,
          consent_anonymised_benchmarks: consentBench === 1,
          vault_key_id: vaultMat.vault_key_id,
          daily_neuron_budget: neuronBudget,
          updated_at: nowIso,
          domain_proofs: proofRows.map(domainProofView),
        },
      });
    }

    // ── POST /api/v1/inbox/domains/verify (admin+ proves a sender domain via DNS TXT, read keylessly over DoH) ──
    if (pathname === '/api/v1/inbox/domains/verify' && method === 'POST') {
      const user = await requireUser(db, request);
      const body = await readJsonObject(request);
      const companyId = String(body.company_id ?? '').trim();
      const domain = String(body.domain ?? '').trim().toLowerCase();
      if (!companyId || !domain) throw new HttpError(422, 'COMPANY_AND_DOMAIN_REQUIRED');
      await requireMember(db, user, companyId, 'admin');
      const row = await db
        .prepare('SELECT * FROM inbox_domain_proofs WHERE company_id = ? AND domain = ?')
        .bind(companyId, domain)
        .first<InboxDomainProofRow>();
      if (!row) throw new HttpError(404, 'DOMAIN_NOT_LISTED');
      const check = await checkDomainProof({ domain: row.domain, token: row.token });
      const updated = await recordDomainProofCheck(db, row, check.verified, check.detail, nowIso);
      await audit(
        db,
        companyId,
        user.id,
        'inbox.domain.verify',
        `${row.domain}:${check.verified === null ? 'unreachable' : check.verified ? 'verified' : 'not_found'}`
      );
      return jsonResponse(
        {
          ok: check.verified !== null,
          ...(check.verified === null ? { error: 'DNS_LOOKUP_UNAVAILABLE' } : {}),
          proof: domainProofView(updated),
          check: { verified: check.verified, detail: check.detail, source_url: check.sourceUrl, checked_utc: nowIso },
        },
        check.verified === null ? 503 : 200
      );
    }

    // ── POST /api/v1/inbox/ingest (fleet_manager+ submits raw .eml to their company inbox pipeline) ──
    if (pathname === '/api/v1/inbox/ingest' && method === 'POST') {
      const user = await requireUser(db, request);
      const body = await readJsonObject(request);
      const companyId = String(body.company_id ?? '').trim();
      const rawEml = String(body.raw_eml ?? '');
      if (!companyId || !rawEml.trim()) throw new HttpError(422, 'COMPANY_AND_EML_REQUIRED');
      await requireMember(db, user, companyId, 'fleet_manager');

      const envelopeFrom = String(body.envelope_from ?? '').trim();
      const envelopeTo = String(body.envelope_to ?? '').trim();
      const outcome = await ingestRawCompanyEmail({
        env,
        envelopeFrom,
        envelopeTo,
        rawMimeBytes: new TextEncoder().encode(rawEml),
        companyIdOverride: companyId,
        source: 'member_upload',
      });

      if (outcome.rejected) {
        return jsonResponse({ ok: false, error: outcome.reason, outcome }, 403);
      }
      return jsonResponse({ ok: true, outcome }, 201);
    }

    // ── GET /api/v1/inbox/extractions?company_id=... (Human Review Queue) ──
    if (pathname === '/api/v1/inbox/extractions' && (method === 'GET' || method === 'HEAD')) {
      const user = await currentUser(db, request);
      if (!user) {
        return jsonResponse({ ok: true, db_bound: true, signed_in: false, extractions: [], fetched_at_utc: nowIso });
      }
      const companyId = (url.searchParams.get('company_id') || '').trim();
      if (!companyId) throw new HttpError(422, 'COMPANY_ID_REQUIRED');
      await requireMember(db, user, companyId, 'viewer');

      const statusFilter = (url.searchParams.get('status') || '').trim().toLowerCase();
      const res = statusFilter && ['pending', 'accepted', 'rejected'].includes(statusFilter)
        ? await db
            .prepare(
              `SELECT x.*, m.subject, m.envelope_from, m.received_utc, m.spf_result, m.dkim_result,
                      m.extraction_method, m.raw_purged_utc,
                      CASE WHEN m.sealed_raw_json IS NOT NULL THEN 1 ELSE 0 END AS raw_encrypted_retained
                 FROM inbox_extractions x
                 JOIN inbox_messages m ON m.id = x.message_id
                WHERE x.company_id = ? AND x.status = ?
                ORDER BY x.created_at DESC LIMIT 100`
            )
            .bind(companyId, statusFilter)
            .all<Record<string, unknown>>()
        : await db
            .prepare(
              `SELECT x.*, m.subject, m.envelope_from, m.received_utc, m.spf_result, m.dkim_result,
                      m.extraction_method, m.raw_purged_utc,
                      CASE WHEN m.sealed_raw_json IS NOT NULL THEN 1 ELSE 0 END AS raw_encrypted_retained
                 FROM inbox_extractions x
                 JOIN inbox_messages m ON m.id = x.message_id
                WHERE x.company_id = ?
                ORDER BY x.created_at DESC LIMIT 100`
            )
            .bind(companyId)
            .all<Record<string, unknown>>();

      return jsonResponse({
        ok: true,
        db_bound: true,
        signed_in: true,
        extractions: (res.results ?? []).map((r) => ({
          ...r,
          extracted: JSON.parse(String(r.extracted_json || '{}')),
          raw_encrypted_retained: Number(r.raw_encrypted_retained) === 1,
        })),
        fetched_at_utc: nowIso,
      });
    }

    // ── POST /api/v1/inbox/extractions/:id/review (fleet_manager+ accepts/rejects; writes Task 09 document evidence) ──
    const reviewMatch = /^\/api\/v1\/inbox\/extractions\/([^/]+)\/review$/.exec(pathname);
    if (reviewMatch && method === 'POST') {
      const user = await requireUser(db, request);
      const extractionId = reviewMatch[1];
      const body = await readJsonObject(request);
      const decision = String(body.decision ?? '').trim().toLowerCase();
      if (decision !== 'accept' && decision !== 'reject') {
        throw new HttpError(422, 'INVALID_REVIEW_DECISION');
      }

      const extRow = await db
        .prepare('SELECT * FROM inbox_extractions WHERE id = ?')
        .bind(extractionId)
        .first<{
          id: string;
          message_id: string;
          company_id: string;
          doc_kind: string;
          extracted_json: string;
          status: string;
        }>();
      if (!extRow) throw new HttpError(404, 'EXTRACTION_NOT_FOUND');

      // Role check (AC 3): viewer MUST get 403 ROLE_TOO_LOW!
      await requireMember(db, user, extRow.company_id, 'fleet_manager');
      if (extRow.status !== 'pending') throw new HttpError(409, 'EXTRACTION_ALREADY_REVIEWED');

      if (decision === 'reject') {
        await db
          .prepare(`UPDATE inbox_extractions SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?`)
          .bind(user.id, nowIso, extractionId)
          .run();
        await audit(db, extRow.company_id, user.id, 'inbox.extraction.reject', extractionId);
        return jsonResponse({ ok: true, extraction_id: extractionId, status: 'rejected' });
      }

      const extracted = JSON.parse(extRow.extracted_json) as ExtractedMaritimeOperation;
      const settings = await db
        .prepare('SELECT consent_anonymised_benchmarks FROM company_inbox_settings WHERE company_id = ?')
        .bind(extRow.company_id)
        .first<{ consent_anonymised_benchmarks: number }>();
      const consentBenchmark = settings?.consent_anonymised_benchmarks === 1 ? 1 : 0;

      // 1. Write Task 09 `'document'` evidence when an agent + port were extracted
      let agentEntityId: string | null = null;
      let evidenceId: string | null = null;
      const unlocode = extracted.unlocode || 'XXXXX';
      const country = unlocode.slice(0, 2);

      if (extracted.agent_name && extracted.unlocode) {
        const key = normalizeEntityKey(extracted.agent_name);
        if (key) {
          agentEntityId = `doc:${unlocode}:agent:${key}`;
          evidenceId = `ev:document:${extractionId}`;
          await db.batch([
            db
              .prepare(
                `INSERT OR IGNORE INTO entities (id, kind, name, country, unlocode, registry_ids_json, claimed_edits_json, created_at, updated_at)
                 VALUES (?, 'agent', ?, ?, ?, '{}', '{}', ?, ?)`
              )
              .bind(agentEntityId, extracted.agent_name, country, unlocode, nowIso, nowIso),
            db
              .prepare(
                `INSERT OR IGNORE INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json)
                 VALUES (?, ?, 'document', ?, ?, ?)`
              )
              .bind(
                evidenceId,
                agentEntityId,
                `caelus://inbox-extractions/${extractionId}`,
                nowIso,
                JSON.stringify({
                  doc_kind: extRow.doc_kind,
                  extraction_id: extractionId,
                  unlocode,
                  vessel_imo: extracted.vessel_imo,
                  vessel_name: extracted.vessel_name,
                  accepted_by_role: 'fleet_manager',
                })
              ),
          ]);
        }
      }

      // 2. Match ship in company fleet if IMO is present
      let shipId: string | null = null;
      let grossTonnage: number | null = null;
      if (extracted.vessel_imo) {
        const shipRow = await db
          .prepare('SELECT id, gross_tonnage FROM ships WHERE company_id = ? AND imo = ?')
          .bind(extRow.company_id, extracted.vessel_imo)
          .first<{ id: string; gross_tonnage: number | null }>();
        if (shipRow) {
          shipId = shipRow.id;
          grossTonnage = shipRow.gross_tonnage;
        }
      }

      // 3. Upsert/create port_calls record in company twin
      const existingPc = extracted.vessel_imo && extracted.unlocode
        ? await db
            .prepare(
              `SELECT id FROM port_calls
                WHERE owner_company_id = ? AND vessel_imo = ? AND unlocode = ?
                ORDER BY created_at DESC LIMIT 1`
            )
            .bind(extRow.company_id, extracted.vessel_imo, extracted.unlocode)
            .first<{ id: string }>()
        : null;

      const portCallId = existingPc?.id ?? newId('pc');
      if (existingPc) {
        await db
          .prepare(
            `UPDATE port_calls
                SET agent_entity_id = COALESCE(agent_entity_id, ?),
                    terminal_name = COALESCE(?, terminal_name),
                    eta_utc = COALESCE(?, eta_utc),
                    nor_tendered_utc = COALESCE(?, nor_tendered_utc),
                    all_fast_utc = COALESCE(?, all_fast_utc),
                    ops_commenced_utc = COALESCE(?, ops_commenced_utc),
                    ops_completed_utc = COALESCE(?, ops_completed_utc),
                    sailed_utc = COALESCE(?, sailed_utc),
                    final_da_currency = COALESCE(?, final_da_currency),
                    final_da_total = COALESCE(?, final_da_total),
                    final_da_lines_json = COALESCE(?, final_da_lines_json),
                    evidence_id = COALESCE(?, evidence_id),
                    updated_at = ?
              WHERE id = ?`
          )
          .bind(
            agentEntityId,
            extracted.terminal_name,
            extracted.eta_utc,
            extracted.nor_tendered_utc,
            extracted.all_fast_utc,
            extracted.ops_commenced_utc,
            extracted.ops_completed_utc,
            extracted.sailed_utc,
            extracted.doc_kind === 'DA' ? extracted.currency : null,
            extracted.doc_kind === 'DA' ? extracted.total_amount : null,
            extracted.doc_kind === 'DA' && extracted.da_lines.length > 0 ? JSON.stringify(extracted.da_lines) : null,
            evidenceId,
            nowIso,
            portCallId
          )
          .run();
      } else {
        await db
          .prepare(
            `INSERT INTO port_calls (
               id, owner_company_id, agent_entity_id, ship_id, vessel_imo, vessel_name,
               ship_category, gross_tonnage, unlocode, terminal_name,
               eta_utc, nor_tendered_utc, all_fast_utc, ops_commenced_utc, ops_completed_utc, sailed_utc,
               final_da_currency, final_da_total, final_da_lines_json,
               consent_benchmark, evidence_id, source_kind, status, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'unknown', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'inbox_accepted', ?, ?, ?, ?)`
          )
          .bind(
            portCallId,
            extRow.company_id,
            agentEntityId,
            shipId,
            extracted.vessel_imo ?? 'UNKNOWN',
            extracted.vessel_name ?? 'UNKNOWN',
            grossTonnage,
            unlocode,
            extracted.terminal_name,
            extracted.eta_utc,
            extracted.nor_tendered_utc,
            extracted.all_fast_utc,
            extracted.ops_commenced_utc,
            extracted.ops_completed_utc,
            extracted.sailed_utc,
            extracted.doc_kind === 'DA' ? extracted.currency : null,
            extracted.doc_kind === 'DA' ? extracted.total_amount : null,
            extracted.doc_kind === 'DA' && extracted.da_lines.length > 0 ? JSON.stringify(extracted.da_lines) : null,
            consentBenchmark,
            evidenceId,
            extracted.sailed_utc ? 'completed' : extracted.all_fast_utc ? 'alongside' : 'scheduled',
            user.id,
            nowIso,
            nowIso
          )
          .run();
      }

      await db
        .prepare(
          `UPDATE inbox_extractions
              SET status = 'accepted', reviewed_by = ?, reviewed_at = ?,
                  applied_port_call_id = ?, applied_evidence_id = ?
            WHERE id = ?`
        )
        .bind(user.id, nowIso, portCallId, evidenceId, extractionId)
        .run();

      await audit(db, extRow.company_id, user.id, 'inbox.extraction.accept', `${extractionId}:${portCallId}`);

      return jsonResponse({
        ok: true,
        extraction_id: extractionId,
        status: 'accepted',
        applied_port_call_id: portCallId,
        applied_evidence_id: evidenceId,
        evidence_kind: evidenceId ? 'document' : null,
      });
    }

    return jsonResponse({ ok: false, error: 'INBOX_ENDPOINT_NOT_FOUND', path: pathname }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
