/**
 * CAELUS Task 09 — Port Entity Evidence Chain Edge API Router
 *
 * Routes:
 *  - GET  /api/v1/entities?unlocode=BRSSZ[&portName=&lat=&lon=&shipType=&gt=&flag=&cargoHazard=]
 *  - POST /api/v1/entities/claim          (DNS TXT / <meta name="caelus-verify"> claim + edits)
 *  - POST /api/v1/entities/rate           (Port-call-gated agent rating)
 *  - POST /api/v1/entities/lineups/propose (Propose line-up extractor -> pending human approval)
 *  - POST /api/v1/entities/lineups/approve (Approve/reject a proposed extractor)
 */

import { jsonResponse, type PagesEnv } from '../../_shared';
import {
  COMPANY_PROVIDED_LABEL,
  applyClaimedContactEdits,
  buildClaimVerificationToken,
  canUserRateAgent,
  computeDerivedPortViews,
  evaluateEntityEvidence,
  normalizeEntityKey,
  proposeLineupExtractor,
  verifyClaimTokenInDnsTxt,
  verifyClaimTokenInHtmlMeta,
  type AisDwellObservation,
  type EvaluatedPortEntity,
  type ExtractedLineupCall,
  type PortCallProof,
  type PortEntityRecord,
} from '../../../../src/domain/entities/evidenceChain';
import { COUNTRY_AUTHORITIES } from '../../../../src/domain/regulations/countryAuthorities';
import { CAELUS_EDGE_UA, resolvePortCoordinate, sha256Hex } from '../_live_maritime_edge';
import { ensureEntitiesSchema } from './_schema';
import { buildEntitiesFromAisDwell } from './_sources/aisDwell';
import { extractDocumentEvidence, type UploadedMaritimeDocument } from './_sources/documentsEvidence';
import { fetchFonasbaAssociationEvidence } from './_sources/fonasba';
import { fetchItuMarsCoastStations } from './_sources/ituMars';
import { fetchPortLineupEvidence } from './_sources/lineups';
import {
  corroborateLineupAgentsInRegistries,
  fetchOpenCompanyRegistries,
} from './_sources/openRegistries';

export interface EntitiesAggregationOptions {
  unlocode: string;
  portName?: string | null;
  lat?: number | null;
  lon?: number | null;
  shipType?: string | null;
  grossTonnage?: number | null;
  flagIso2?: string | null;
  cargoHazard?: boolean;
  aisObservations?: readonly AisDwellObservation[];
  consentedDocuments?: readonly UploadedMaritimeDocument[];
  extraEntities?: readonly PortEntityRecord[];
  fetchFn?: typeof fetch;
  nowMs?: number;
}

/**
 * Merges raw entity records from independent keyless sources into deduplicated entities
 * carrying the union of all independent evidence items.
 */
export function mergePortEntities(
  lists: ReadonlyArray<readonly PortEntityRecord[]>
): PortEntityRecord[] {
  const merged = new Map<string, PortEntityRecord>();

  for (const list of lists) {
    for (const item of list) {
      const baseName = item.name.split(/[,/]/)[0].trim();
      const key = `${item.kind}:${normalizeEntityKey(baseName) || normalizeEntityKey(item.name) || item.id}`;
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, {
          ...item,
          registry_ids: { ...item.registry_ids },
          evidence: item.evidence.map((e) => ({ ...e, entity_id: item.id })),
        });
      } else {
        if (!existing.website && item.website) existing.website = item.website;
        if (!existing.lei && item.lei) existing.lei = item.lei;
        if (!existing.claimed_by_company_id && item.claimed_by_company_id) {
          existing.claimed_by_company_id = item.claimed_by_company_id;
          existing.claimed_edits = item.claimed_edits ?? existing.claimed_edits;
        }
        Object.assign(existing.registry_ids, item.registry_ids);
        for (const ev of item.evidence) {
          const normalizedEv = { ...ev, entity_id: existing.id };
          if (
            !existing.evidence.some(
              (x) =>
                x.id === normalizedEv.id ||
                (x.kind === normalizedEv.kind && x.source_url === normalizedEv.source_url)
            )
          ) {
            existing.evidence.push(normalizedEv);
          }
        }
      }
    }
  }

  return Array.from(merged.values());
}

/**
 * Orchestrates all keyless sources for a selected port, merges independent evidence chains,
 * enforces the strict verification & 180-day decay rules, and computes derived views.
 */
export async function buildPortEntitiesPayload(options: EntitiesAggregationOptions) {
  const unlocode = (options.unlocode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const iso2 = unlocode.slice(0, 2);
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const resolvedPort =
    options.lat != null && options.lon != null
      ? { lat: options.lat, lon: options.lon }
      : resolvePortCoordinate(null, null, unlocode);
  const portName = options.portName || unlocode;
  const lat = options.lat ?? resolvedPort?.lat ?? null;
  const lon = options.lon ?? resolvedPort?.lon ?? null;

  const [regRes, fonasbaRes, ituRes, lineupRes] = await Promise.all([
    fetchOpenCompanyRegistries({
      countryIso2: iso2,
      unlocode,
      portName,
      lat,
      lon,
      fetchFn: options.fetchFn,
      nowIso,
    }),
    fetchFonasbaAssociationEvidence(iso2, {
      fetchFn: options.fetchFn,
      nowIso,
      unlocode,
    }),
    fetchItuMarsCoastStations(iso2, {
      fetchFn: options.fetchFn,
      nowIso,
      unlocode,
      portName,
    }),
    fetchPortLineupEvidence(unlocode, {
      fetchFn: options.fetchFn,
      nowIso,
    }),
  ]);

  const aisDwellRes =
    lat != null && lon != null && options.aisObservations && options.aisObservations.length > 0
      ? buildEntitiesFromAisDwell({
          unlocode,
          countryIso2: iso2,
          lat,
          lon,
          observations: options.aisObservations,
          nowMs,
        })
      : null;

  const docRes =
    options.consentedDocuments && options.consentedDocuments.length > 0
      ? extractDocumentEvidence(options.consentedDocuments)
      : null;

  // Official national maritime authority baseline (registry evidence only — NEVER verified unless corroborated by activity/document!)
  const nationalAuthorities: PortEntityRecord[] = [];
  const countryAuth = COUNTRY_AUTHORITIES[iso2];
  if (countryAuth) {
    const authId = `authority:${iso2}:${normalizeEntityKey(countryAuth.authorityName)}`;
    nationalAuthorities.push({
      id: authId,
      kind: 'authority',
      name: countryAuth.authorityName,
      country: iso2,
      unlocode,
      website: countryAuth.portalUrl,
      lei: null,
      registry_ids: { country_iso2: iso2 },
      claimed_by_company_id: null,
      evidence: [
        {
          id: `ev:official-authority:${iso2}`,
          entity_id: authId,
          kind: 'registry',
          source_url: countryAuth.portalUrl,
          observed_utc: nowIso,
          detail: {
            source: 'National Maritime Administration Registry',
            psc_mou: countryAuth.pscMou,
          },
        },
      ],
    });
  }

  const corroboratedLineupEntities =
    lineupRes.calls.length > 0
      ? await corroborateLineupAgentsInRegistries({
          countryIso2: iso2,
          unlocode,
          agentNames: lineupRes.calls.map((c) => c.agentName).filter((n): n is string => Boolean(n)),
          fetchFn: options.fetchFn,
          nowIso,
        })
      : [];

  const merged = mergePortEntities([
    regRes.entities,
    corroboratedLineupEntities,
    fonasbaRes.entities,
    ituRes.entities,
    lineupRes.entities,
    aisDwellRes?.entities ?? [],
    docRes?.entities ?? [],
    nationalAuthorities,
    options.extraEntities ?? [],
  ]);

  const evaluated: EvaluatedPortEntity[] = merged
    .map((entity) => ({
      ...entity,
      verdict: evaluateEntityEvidence(entity.evidence, nowMs),
    }))
    .sort((a, b) => {
      if (a.verdict.verified !== b.verdict.verified) return a.verdict.verified ? -1 : 1;
      if (a.verdict.faded !== b.verdict.faded) return a.verdict.faded ? 1 : -1;
      if (b.verdict.distinctKinds.length !== a.verdict.distinctKinds.length) {
        return b.verdict.distinctKinds.length - a.verdict.distinctKinds.length;
      }
      return a.name.localeCompare(b.name);
    });

  const derived = computeDerivedPortViews({
    unlocode,
    countryIso2: iso2,
    entities: evaluated,
    lineupCalls: lineupRes.calls,
    shipContext: {
      shipType: options.shipType,
      grossTonnage: options.grossTonnage,
      flagIso2: options.flagIso2,
      cargoHazard: options.cargoHazard,
    },
    nowMs,
  });

  const verifiedAgents = evaluated.filter((e) => e.kind === 'agent' && e.verdict.verified).length;
  const verifiedAuthorities = evaluated.filter(
    (e) => (e.kind === 'authority' || e.kind === 'pilot') && e.verdict.verified
  ).length;
  const sha = await sha256Hex(
    `ENTITIES|${unlocode}|${evaluated.length}|${verifiedAgents}|${verifiedAuthorities}|${nowIso.slice(0, 13)}`
  );

  return {
    ok: true,
    unlocode,
    port_name: portName,
    country_iso2: iso2,
    lat,
    lon,
    fetched_at: nowIso,
    sha256: sha,
    counts: {
      total_entities: evaluated.length,
      verified_total: evaluated.filter((e) => e.verdict.verified).length,
      verified_agents: verifiedAgents,
      verified_authorities: verifiedAuthorities,
      stale_faded: evaluated.filter((e) => e.verdict.faded).length,
      lineup_calls: lineupRes.calls.length,
    },
    local_language_queries: regRes.localLanguageTerms,
    sources: [
      ...regRes.sourcesQueried,
      { id: 'FONASBA_DIRECTORY', url: fonasbaRes.sourceUrl, records: fonasbaRes.members.length, ok: fonasbaRes.ok },
      { id: 'ITU_MARS_COAST_STATIONS', url: ituRes.sourceUrl, records: ituRes.stations.length, ok: ituRes.ok },
      {
        id: 'PORT_LINEUP_EXTRACTOR',
        url: lineupRes.config?.sourceUrl ?? null,
        records: lineupRes.calls.length,
        ok: lineupRes.ok,
        has_config: lineupRes.hasConfig,
        name: lineupRes.config?.sourceName ?? null,
        page_url: lineupRes.config?.pageUrl ?? null,
        licence: lineupRes.config?.licence ?? null,
        licence_url: lineupRes.config?.licenceUrl ?? null,
      },
      ...(aisDwellRes
        ? [{ id: aisDwellRes.sourceId, url: aisDwellRes.sourceUrl, records: aisDwellRes.detections.length, ok: true }]
        : []),
    ],
    entities: evaluated,
    lineup_calls: lineupRes.calls,
    derived,
  };
}

/**
 * Verifies a profile claim live via Cloudflare DoH (`dns_txt`) or website HTML `<meta name="caelus-verify">`.
 */
export async function verifyLiveProfileClaim(params: {
  domain: string;
  method: 'dns_txt' | 'meta_tag';
  token: string;
  fetchFn?: typeof fetch;
}): Promise<{ verified: boolean; checkedUrl: string; detail: string }> {
  const fetchFn = params.fetchFn ?? fetch;
  const cleanDomain = params.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)) {
    return { verified: false, checkedUrl: '', detail: 'INVALID_DOMAIN' };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    if (params.method === 'dns_txt') {
      const dohUrl = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(cleanDomain)}&type=TXT`;
      const resp = await fetchFn(dohUrl, {
        method: 'GET',
        signal: ctrl.signal,
        headers: { Accept: 'application/dns-json', 'User-Agent': CAELUS_EDGE_UA },
      });
      if (!resp.ok) return { verified: false, checkedUrl: dohUrl, detail: `DOH_HTTP_${resp.status}` };
      const data = (await resp.json()) as { Answer?: Array<{ data?: string }> };
      const records = (data.Answer ?? []).map((a) => String(a.data ?? '')).filter(Boolean);
      const ok = verifyClaimTokenInDnsTxt(records, params.token);
      return {
        verified: ok,
        checkedUrl: dohUrl,
        detail: ok ? 'DNS_TXT_VERIFIED' : 'TOKEN_NOT_FOUND_IN_DNS_TXT',
      };
    }

    const siteUrl = `https://${cleanDomain}/`;
    const resp = await fetchFn(siteUrl, {
      method: 'GET',
      signal: ctrl.signal,
      headers: { Accept: 'text/html', 'User-Agent': CAELUS_EDGE_UA },
    });
    if (!resp.ok) return { verified: false, checkedUrl: siteUrl, detail: `SITE_HTTP_${resp.status}` };
    const html = await resp.text();
    const ok = verifyClaimTokenInHtmlMeta(html, params.token);
    return {
      verified: ok,
      checkedUrl: siteUrl,
      detail: ok ? 'META_TAG_VERIFIED' : 'TOKEN_NOT_FOUND_IN_META_TAG',
    };
  } catch {
    return { verified: false, checkedUrl: cleanDomain, detail: 'NETWORK_CHECK_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

async function persistEntitiesToD1(
  env: PagesEnv,
  entities: readonly EvaluatedPortEntity[],
  nowIso: string
): Promise<void> {
  if (!env.DB) return;
  try {
    await ensureEntitiesSchema(env.DB);
    const stmts = [];
    for (const ent of entities.slice(0, 60)) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO entities (id, kind, name, country, unlocode, website, lei, registry_ids_json, claimed_by_company_id, claimed_edits_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             website = COALESCE(excluded.website, entities.website),
             lei = COALESCE(excluded.lei, entities.lei),
             registry_ids_json = excluded.registry_ids_json,
             updated_at = excluded.updated_at`
        ).bind(
          ent.id,
          ent.kind,
          ent.name,
          ent.country,
          ent.unlocode,
          ent.website,
          ent.lei,
          JSON.stringify(ent.registry_ids),
          ent.claimed_by_company_id,
          JSON.stringify(ent.claimed_edits ?? {}),
          nowIso,
          nowIso
        )
      );
      for (const ev of ent.evidence.slice(0, 10)) {
        stmts.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).bind(
            ev.id,
            ent.id,
            ev.kind,
            ev.source_url,
            ev.observed_utc,
            JSON.stringify(ev.detail)
          )
        );
      }
    }
    if (stmts.length > 0) await env.DB.batch(stmts);
  } catch {
    // Non-blocking persistence: read-only edge requests still succeed if D1 is absent
  }
}

export async function handleEntitiesApi(
  request: Request,
  env: PagesEnv,
  pathname: string
): Promise<Response | null> {
  if (!pathname.startsWith('/api/v1/entities')) return null;
  const method = request.method.toUpperCase();

  // 1. GET /api/v1/entities?unlocode=...
  if (pathname === '/api/v1/entities' && (method === 'GET' || method === 'HEAD')) {
    const url = new URL(request.url);
    const q = url.searchParams;
    const unlocode = (q.get('unlocode') || '').trim().toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) {
      return jsonResponse({ ok: false, error: 'INVALID_UNLOCODE' }, 422);
    }
    const parseOptNum = (v: string | null) => {
      if (!v || !v.trim()) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const payload = await buildPortEntitiesPayload({
      unlocode,
      portName: q.get('portName'),
      lat: parseOptNum(q.get('lat')),
      lon: parseOptNum(q.get('lon')),
      shipType: q.get('shipType'),
      grossTonnage: parseOptNum(q.get('gt')),
      flagIso2: q.get('flag'),
      cargoHazard: q.get('cargoHazard') === '1' || q.get('cargoHazard') === 'true',
    });

    await persistEntitiesToD1(env, payload.entities, payload.fetched_at);

    return jsonResponse(payload, 200, {
      'Cache-Control': 'public, max-age=300, s-maxage=900',
    });
  }

  // 2. POST /api/v1/entities/claim
  if (pathname === '/api/v1/entities/claim' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
    }
    const action = String(body.action || 'initiate');
    const entityId = String(body.entity_id || '').trim();
    const companyId = String(body.company_id || '').trim();
    const domain = String(body.domain || '').trim();
    const methodType = body.method === 'meta_tag' ? 'meta_tag' : 'dns_txt';

    if (!entityId || !companyId || !domain) {
      return jsonResponse({ ok: false, error: 'MISSING_REQUIRED_FIELDS' }, 422);
    }
    const nowIso = new Date().toISOString();

    if (action === 'initiate') {
      const nonce = (await sha256Hex(`${entityId}|${companyId}|${domain}|${nowIso}`)).slice(0, 12);
      const token = buildClaimVerificationToken(entityId, companyId, nonce);
      if (env.DB) {
        await ensureEntitiesSchema(env.DB);
        await env.DB.prepare(
          `INSERT INTO entity_claim_challenges (id, entity_id, domain, token, method, status, company_id, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
          .bind(`claim:${nonce}`, entityId, domain, token, methodType, companyId, nowIso)
          .run()
          .catch(() => null);
      }
      return jsonResponse({
        ok: true,
        action: 'initiate',
        entity_id: entityId,
        domain,
        method: methodType,
        token,
        instructions:
          methodType === 'dns_txt'
            ? `Add DNS TXT record on ${domain} with value: ${token}`
            : `Add <meta name="caelus-verify" content="${token}"> inside <head> on https://${domain}/`,
      });
    }

    if (action === 'verify') {
      const token = String(body.token || '').trim();
      if (!token) return jsonResponse({ ok: false, error: 'MISSING_TOKEN' }, 422);
      const check = await verifyLiveProfileClaim({ domain, method: methodType, token });
      if (!check.verified) {
        return jsonResponse({ ok: false, verified: false, detail: check.detail, checked_url: check.checkedUrl }, 422);
      }
      const edits = (body.contact_edits as Record<string, string | null> | undefined) ?? null;
      const sampleEntity: PortEntityRecord = {
        id: entityId,
        kind: 'agent',
        name: String(body.entity_name || entityId),
        country: String(body.country || 'XX'),
        unlocode: typeof body.unlocode === 'string' ? body.unlocode : null,
        website: `https://${domain}`,
        lei: null,
        registry_ids: {},
        claimed_by_company_id: companyId,
        evidence: [],
      };
      const updated = edits ? applyClaimedContactEdits(sampleEntity, companyId, edits, nowIso) : sampleEntity;

      if (env.DB) {
        await ensureEntitiesSchema(env.DB);
        await env.DB.prepare(
          `UPDATE entities SET claimed_by_company_id = ?, claimed_edits_json = ?, updated_at = ? WHERE id = ?`
        )
          .bind(companyId, JSON.stringify(updated.claimed_edits ?? {}), nowIso, entityId)
          .run()
          .catch(() => null);
        await env.DB.prepare(
          `INSERT OR IGNORE INTO evidence (id, entity_id, kind, source_url, observed_utc, detail_json)
           VALUES (?, ?, 'claimed', ?, ?, ?)`
        )
          .bind(
            `ev:claimed:${entityId}:${nowIso.slice(0, 10)}`,
            entityId,
            check.checkedUrl,
            nowIso,
            JSON.stringify({ method: methodType, domain, source_label: COMPANY_PROVIDED_LABEL })
          )
          .run()
          .catch(() => null);
      }

      return jsonResponse({
        ok: true,
        verified: true,
        entity_id: entityId,
        claimed_by_company_id: companyId,
        source_label: COMPANY_PROVIDED_LABEL,
        claimed_edits: updated.claimed_edits ?? null,
        checked_url: check.checkedUrl,
      });
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  }

  // 3. POST /api/v1/entities/rate (strictly gated on verified real port call)
  if (pathname === '/api/v1/entities/rate' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
    }
    const entityId = String(body.entity_id || '').trim();
    const agentName = String(body.agent_name || '').trim();
    const unlocode = String(body.unlocode || '').trim().toUpperCase();
    const userId = String(body.user_id || '').trim();
    const rating = Number(body.rating);
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 600) : null;

    if (!entityId || !unlocode || !userId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonResponse({ ok: false, error: 'INVALID_RATING_PAYLOAD' }, 422);
    }

    const userDocCalls = Array.isArray(body.user_document_calls)
      ? (body.user_document_calls as PortCallProof[])
      : [];
    const lineupCalls = Array.isArray(body.lineup_calls)
      ? (body.lineup_calls as PortCallProof[])
      : [];

    const gate = canUserRateAgent({
      agentEntityId: entityId,
      agentName: agentName || entityId,
      unlocode,
      userDocumentCalls: userDocCalls,
      lineupCalls,
    });

    if (!gate.allowed || !gate.matchedCallRef || !gate.evidenceKind) {
      return jsonResponse(
        {
          ok: false,
          error: gate.reason,
          message: 'Ratings require an actual port call with this agent in your uploaded documents or port line-up evidence.',
        },
        403
      );
    }

    const nowIso = new Date().toISOString();
    const ratingId = `rate:${(await sha256Hex(`${entityId}|${userId}|${gate.matchedCallRef}|${nowIso}`)).slice(0, 16)}`;
    if (env.DB) {
      await ensureEntitiesSchema(env.DB);
      await env.DB.prepare(
        `INSERT INTO agent_ratings (id, entity_id, user_id, unlocode, port_call_ref, evidence_kind, rating, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(ratingId, entityId, userId, unlocode, gate.matchedCallRef, gate.evidenceKind, rating, comment, nowIso)
        .run()
        .catch(() => null);
    }

    return jsonResponse({
      ok: true,
      rating_id: ratingId,
      entity_id: entityId,
      unlocode,
      rating,
      verified_via: gate.evidenceKind,
      port_call_ref: gate.matchedCallRef,
      created_at: nowIso,
    });
  }

  // 4. POST /api/v1/entities/lineups/propose (requires human approval before activation)
  if (pathname === '/api/v1/entities/lineups/propose' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
    }
    const unlocode = String(body.unlocode || '').trim().toUpperCase();
    const portName = String(body.port_name || unlocode).trim();
    const country = String(body.country || unlocode.slice(0, 2)).trim().toUpperCase();
    const sourceUrl = String(body.source_url || '').trim();
    const sampleBody = String(body.sample_body || '');
    const proposedBy = String(body.proposed_by || 'operator').trim();

    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode) || !/^https?:\/\//i.test(sourceUrl) || !sampleBody.trim()) {
      return jsonResponse({ ok: false, error: 'INVALID_PROPOSAL_INPUT' }, 422);
    }

    const proposal = proposeLineupExtractor({ unlocode, portName, country, sourceUrl, sampleBody });
    const nowIso = new Date().toISOString();
    const proposalId = `prop:${unlocode}:${(await sha256Hex(`${sourceUrl}|${nowIso}`)).slice(0, 12)}`;

    if (env.DB) {
      await ensureEntitiesSchema(env.DB);
      await env.DB.prepare(
        `INSERT INTO lineup_extractor_proposals (id, unlocode, source_url, format, config_json, status, proposed_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending_approval', ?, ?)`
      )
        .bind(proposalId, unlocode, sourceUrl, proposal.config.format, JSON.stringify(proposal.config), proposedBy, nowIso)
        .run()
        .catch(() => null);
    }

    return jsonResponse({
      ok: true,
      proposal_id: proposalId,
      status: proposal.status,
      requires_human_approval: proposal.requiresHumanApproval,
      detected_columns: proposal.detectedColumns,
      sample_preview_rows: proposal.samplePreviewRows,
      config: proposal.config,
    });
  }

  // 5. POST /api/v1/entities/lineups/approve
  if (pathname === '/api/v1/entities/lineups/approve' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
    }
    const proposalId = String(body.proposal_id || '').trim();
    const approvedBy = String(body.approved_by || '').trim();
    const decision = body.decision === 'rejected' ? 'rejected' : 'approved';
    if (!proposalId || !approvedBy) {
      return jsonResponse({ ok: false, error: 'MISSING_APPROVAL_FIELDS' }, 422);
    }
    const nowIso = new Date().toISOString();
    if (env.DB) {
      await ensureEntitiesSchema(env.DB);
      await env.DB.prepare(
        `UPDATE lineup_extractor_proposals SET status = ?, approved_by = ?, reviewed_at = ? WHERE id = ?`
      )
        .bind(decision, approvedBy, nowIso, proposalId)
        .run()
        .catch(() => null);
    }
    return jsonResponse({
      ok: true,
      proposal_id: proposalId,
      status: decision,
      approved_by: approvedBy,
      reviewed_at: nowIso,
    });
  }

  return jsonResponse({ ok: false, error: 'ENTITIES_ENDPOINT_NOT_FOUND', path: pathname }, 404);
}

export type { ExtractedLineupCall };
