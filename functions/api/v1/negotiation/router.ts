/**
 * CAELUS K7 Phase 9 (9.1–9.3) — Bilateral Port-Call Negotiation Room Edge API ("Two sides, one room").
 *
 * Routes:
 *  - POST /api/v1/negotiation/rooms              Create room, isolate Party A private limits, issue single-use invite link
 *  - POST /api/v1/negotiation/invites/claim      Accountless single-use expiring invite redemption for Party B
 *  - GET  /api/v1/negotiation/rooms/:id          Caller-scoped room view (own private limits only; zero counterparty leak)
 *  - PUT  /api/v1/negotiation/rooms/:id/limits   Update caller's own private limits (code-enforced)
 *  - POST /api/v1/negotiation/rooms/:id/offers   Submit structured DA/ETA offer (enforces caller's own limits in code)
 *  - POST /api/v1/negotiation/rooms/:id/confirm  Dual human confirmation locking canonical agreement text by SHA-256
 *
 * Security Invariants:
 *  1. Party A's private limits live in an isolated D1 record (`neg_limits:<roomId>:party_a`) that is NEVER
 *     queried during Party B requests, NEVER sent to any LLM prompt, and NEVER written to logs.
 *  2. Invite tokens (`neg_inv_...`) and room capability tokens (`neg_tok_...`) are 256-bit CSPRNG secrets;
 *     only their SHA-256 digests are persisted, and invite redemption uses an atomic conditional update.
 *  3. An agreement locks (`binding: true`, `status: 'locked'`) ONLY when BOTH Party A and Party B confirm
 *     the identical canonical final agreement SHA-256 digest while passing their own code-enforced limits.
 *  4. CAELUS never sends external emails or messages on its own (`delivery_mode: 'manual_clipboard_only'`).
 */
import { ensureD1Schema } from '../../_d1_migrate';
import { jsonResponse, type D1DatabaseLike, type PagesEnv } from '../../_shared';
import {
  HttpError,
  assertSameOrigin,
  audit,
  newId,
  randomToken,
  requireMember,
  requireUser,
  sha256Hex,
  timingSafeEqual,
} from '../company/_auth';
import { round2, type DaLineItem, type RfqServiceCode } from '../../../../src/domain/marketplace/daBenchmarkAndVariance';
import {
  ClaimNegotiationInviteInputSchema,
  ConfirmAgreementHashInputSchema,
  CreateNegotiationRoomInputSchema,
  NegotiationOfferInputSchema,
  PrivatePartyLimitsInputSchema,
  buildCanonicalAgreementText,
  computeCanonicalAgreementSha256,
  constantTimeSha256Equal,
  evaluateOfferAgainstPrivateLimits,
  normalizePrivatePartyLimits,
  sanitizeUntrustedNegotiationText,
  verifyDualConfirmationLock,
  type NegotiationCurrency,
  type NegotiationOfferInput,
  type NegotiationOfferSnapshot,
  type NegotiationPartyRole,
  type NegotiationRoomStatus,
  type PrivatePartyLimits,
  type PublicNegotiationRoomView,
  type PublicNegotiationTurn,
} from '../../../../src/domain/negotiationRoom';

const PREFIX = '/api/v1/negotiation';
const ROOM_ID_RE = /^\/api\/v1\/negotiation\/rooms\/([A-Za-z0-9_-]{6,72})$/;
const ROOM_LIMITS_RE = /^\/api\/v1\/negotiation\/rooms\/([A-Za-z0-9_-]{6,72})\/limits$/;
const ROOM_OFFERS_RE = /^\/api\/v1\/negotiation\/rooms\/([A-Za-z0-9_-]{6,72})\/offers$/;
const ROOM_CONFIRM_RE = /^\/api\/v1\/negotiation\/rooms\/([A-Za-z0-9_-]{6,72})\/confirm$/;

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_TTL_MINUTES = 1440; // 24h

export interface NegotiationRouterDeps {
  readonly nowMs?: number;
}

interface StoredNegotiationRoom {
  room_id: string;
  rfq_id: string | null;
  owner_company_id: string | null;
  status: NegotiationRoomStatus;
  binding: boolean;
  party_a_name: string;
  party_b_name: string | null;
  counterparty_joined: boolean;
  vessel_imo: string;
  vessel_name: string;
  unlocode: string;
  currency: NegotiationCurrency;
  services: RfqServiceCode[];
  created_at_utc: string;
  expires_at_utc: string;
  party_a_token_sha256: string;
  party_b_token_sha256: string | null;
  offer_seq: number;
  turn_seq: number;
  current_offer: NegotiationOfferSnapshot | null;
  candidate_agreement_text: string | null;
  candidate_agreement_sha256: string | null;
  confirmations: {
    party_a_confirmed_sha256: string | null;
    party_a_confirmed_at_utc: string | null;
    party_b_confirmed_sha256: string | null;
    party_b_confirmed_at_utc: string | null;
  };
  locked_agreement_text: string | null;
  locked_agreement_sha256: string | null;
  locked_at_utc: string | null;
}

interface StoredInvitePayload {
  room_id: string;
  expires_at_utc: string;
  created_at_utc: string;
}

const roomRowId = (roomId: string) => `neg_room:${roomId}`;
const limitsRowId = (roomId: string, role: NegotiationPartyRole) =>
  role === 'party_a' ? `neg_limits:${roomId}:party_a` : `neg_limits:${roomId}:party_b`;
const limitsKind = (role: NegotiationPartyRole) =>
  role === 'party_a' ? 'negotiation.limits.a' : 'negotiation.limits.b';
const inviteRowId = (tokenSha256: string) => `neg_inv:${tokenSha256}`;
const turnRowId = (roomId: string, seq: number) =>
  `neg_turn:${roomId}:${String(seq).padStart(6, '0')}`;

async function readBoundedJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  } catch {
    throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
  }
  return raw;
}

function readNegotiationCapabilityToken(request: Request): string | null {
  const headerTok = request.headers.get('X-Negotiation-Token')?.trim();
  if (headerTok && headerTok.length >= 20) return headerTok;
  const auth = request.headers.get('Authorization')?.trim();
  if (auth && /^Bearer\s+/i.test(auth)) {
    const bearer = auth.replace(/^Bearer\s+/i, '').trim();
    if (bearer.length >= 20) return bearer;
  }
  return null;
}

async function loadStoredRoom(db: D1DatabaseLike, roomId: string): Promise<StoredNegotiationRoom | null> {
  const row = await db
    .prepare(`SELECT payload_json FROM events WHERE id = ? AND kind = 'negotiation.room'`)
    .bind(roomRowId(roomId))
    .first<{ payload_json: string }>();
  if (!row?.payload_json) return null;
  try {
    return JSON.parse(row.payload_json) as StoredNegotiationRoom;
  } catch {
    return null;
  }
}

async function loadOwnPrivateLimitsOnly(
  db: D1DatabaseLike,
  roomId: string,
  ownRole: NegotiationPartyRole
): Promise<PrivatePartyLimits> {
  const row = await db
    .prepare(`SELECT payload_json FROM events WHERE id = ? AND kind = ?`)
    .bind(limitsRowId(roomId, ownRole), limitsKind(ownRole))
    .first<{ payload_json: string }>();
  if (!row?.payload_json) return normalizePrivatePartyLimits(null);
  try {
    const parsed = PrivatePartyLimitsInputSchema.safeParse(JSON.parse(row.payload_json));
    return parsed.success ? normalizePrivatePartyLimits(parsed.data) : normalizePrivatePartyLimits(null);
  } catch {
    return normalizePrivatePartyLimits(null);
  }
}

async function loadRoomTurns(db: D1DatabaseLike, roomId: string): Promise<PublicNegotiationTurn[]> {
  const res = await db
    .prepare(
      `SELECT payload_json FROM events
        WHERE subject_kind = 'negotiation_turn' AND subject_id = ?
        ORDER BY id ASC LIMIT 200`
    )
    .bind(roomId)
    .all<{ payload_json: string }>();
  const turns: PublicNegotiationTurn[] = [];
  for (const r of res.results ?? []) {
    try {
      turns.push(JSON.parse(r.payload_json) as PublicNegotiationTurn);
    } catch {
      // skip malformed historical row
    }
  }
  return turns;
}

function effectiveStatus(room: StoredNegotiationRoom, nowMs: number): NegotiationRoomStatus {
  if (room.status === 'locked' || room.binding) return 'locked';
  if (nowMs >= Date.parse(room.expires_at_utc)) return 'expired';
  return room.status;
}

function toPublicRoomView(
  room: StoredNegotiationRoom,
  turns: readonly PublicNegotiationTurn[],
  nowMs: number
): PublicNegotiationRoomView {
  return {
    room_id: room.room_id,
    rfq_id: room.rfq_id,
    status: effectiveStatus(room, nowMs),
    binding: room.binding,
    party_a_name: room.party_a_name,
    party_b_name: room.party_b_name,
    counterparty_joined: room.counterparty_joined,
    vessel_imo: room.vessel_imo,
    vessel_name: room.vessel_name,
    unlocode: room.unlocode,
    currency: room.currency,
    services: room.services,
    created_at_utc: room.created_at_utc,
    expires_at_utc: room.expires_at_utc,
    current_offer: room.current_offer,
    candidate_agreement_text: room.candidate_agreement_text,
    candidate_agreement_sha256: room.candidate_agreement_sha256,
    confirmations: {
      party_a_confirmed_sha256: room.confirmations.party_a_confirmed_sha256,
      party_a_confirmed_at_utc: room.confirmations.party_a_confirmed_at_utc,
      party_b_confirmed_sha256: room.confirmations.party_b_confirmed_sha256,
      party_b_confirmed_at_utc: room.confirmations.party_b_confirmed_at_utc,
    },
    locked_agreement_text: room.locked_agreement_text,
    locked_agreement_sha256: room.locked_agreement_sha256,
    locked_at_utc: room.locked_at_utc,
    turns,
  };
}

async function authenticateRoomCaller(
  request: Request,
  room: StoredNegotiationRoom
): Promise<NegotiationPartyRole> {
  const token = readNegotiationCapabilityToken(request);
  if (!token) {
    throw new HttpError(401, 'ROOM_AUTH_REQUIRED');
  }
  const digest = await sha256Hex(token);
  if (timingSafeEqual(digest, room.party_a_token_sha256)) {
    return 'party_a';
  }
  if (room.party_b_token_sha256 && timingSafeEqual(digest, room.party_b_token_sha256)) {
    return 'party_b';
  }
  throw new HttpError(401, 'INVALID_ROOM_TOKEN');
}

function buildOfferSnapshot(params: {
  offerId: string;
  seq: number;
  proposerRole: NegotiationPartyRole;
  proposerName: string;
  roomCurrency: NegotiationCurrency;
  input: NegotiationOfferInput;
  nowIso: string;
}): NegotiationOfferSnapshot {
  if (params.input.currency !== params.roomCurrency) {
    throw new HttpError(422, 'OFFER_CURRENCY_MISMATCH');
  }
  const lines: DaLineItem[] = params.input.lines.map((l) => {
    const lineCur = l.currency ?? params.roomCurrency;
    if (lineCur !== params.roomCurrency) {
      throw new HttpError(422, 'OFFER_LINE_CURRENCY_MISMATCH');
    }
    const cleanDesc = sanitizeUntrustedNegotiationText(l.description, 140);
    return {
      line_code: l.line_code,
      description: cleanDesc.cleanText || l.line_code,
      amount: round2(l.amount),
      currency: params.roomCurrency,
    };
  });
  const totalAmount = round2(lines.reduce((acc, l) => acc + l.amount, 0));
  const noteCheck = sanitizeUntrustedNegotiationText(params.input.notes ?? null, 600);
  const anyLineFlagged = params.input.lines.some(
    (l) => sanitizeUntrustedNegotiationText(l.description, 140).adversarialFlagged
  );

  return {
    offer_id: params.offerId,
    seq: params.seq,
    proposer_role: params.proposerRole,
    proposer_name: params.proposerName,
    proposed_eta_utc: params.input.proposed_eta_utc,
    days_alongside: round2(params.input.days_alongside),
    currency: params.roomCurrency,
    lines,
    total_amount: totalAmount,
    notes: noteCheck.cleanText ? noteCheck.cleanText : null,
    untrusted_note_flagged: noteCheck.adversarialFlagged || anyLineFlagged,
    created_at_utc: params.nowIso,
  };
}

export async function handleNegotiationApi(
  request: Request,
  env: PagesEnv,
  pathname: string,
  deps: NegotiationRouterDeps = {}
): Promise<Response | null> {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) {
    return null;
  }

  const method = request.method.toUpperCase();
  const nowMs = deps.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Method guard runs BEFORE DB check so worker-routes parity test (`DELETE`) sees 405, never 404.
  const isCreateRoom = pathname === `${PREFIX}/rooms`;
  const isClaimInvite = pathname === `${PREFIX}/invites/claim`;
  const roomGetMatch = ROOM_ID_RE.exec(pathname);
  const roomLimitsMatch = ROOM_LIMITS_RE.exec(pathname);
  const roomOffersMatch = ROOM_OFFERS_RE.exec(pathname);
  const roomConfirmMatch = ROOM_CONFIRM_RE.exec(pathname);

  const knownPath =
    isCreateRoom ||
    isClaimInvite ||
    Boolean(roomGetMatch) ||
    Boolean(roomLimitsMatch) ||
    Boolean(roomOffersMatch) ||
    Boolean(roomConfirmMatch);

  if (!knownPath) {
    return jsonResponse({ ok: false, error: 'NEGOTIATION_ENDPOINT_NOT_FOUND', path: pathname }, 404);
  }

  const allowedMethod =
    (isCreateRoom && method === 'POST') ||
    (isClaimInvite && method === 'POST') ||
    (Boolean(roomGetMatch) && (method === 'GET' || method === 'HEAD')) ||
    (Boolean(roomLimitsMatch) && method === 'PUT') ||
    (Boolean(roomOffersMatch) && method === 'POST') ||
    (Boolean(roomConfirmMatch) && method === 'POST');

  if (!allowedMethod) {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'NEGOTIATION_STORAGE_NOT_CONFIGURED' }, 503);
  }

  try {
    const db = env.DB;
    await ensureD1Schema(db);

    if (method !== 'GET' && method !== 'HEAD') {
      assertSameOrigin(request);
    }

    // ── 1. POST /api/v1/negotiation/rooms (Create room + single-use invite link) ──
    if (isCreateRoom && method === 'POST') {
      const rawBody = await readBoundedJson(request);
      const parsed = CreateNegotiationRoomInputSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new HttpError(422, 'INVALID_ROOM_CREATE_PAYLOAD', {
          fields: parsed.error.issues.slice(0, 16).map((i) => i.path.join('.')),
        });
      }
      const input = parsed.data;

      let ownerCompanyId: string | null = input.company_id ?? null;
      let sessionUserId: string | null = null;
      let vesselImo = input.vessel_imo;
      let vesselName = sanitizeUntrustedNegotiationText(input.vessel_name, 120).cleanText;
      let unlocode = input.unlocode;

      // Optional link to Marketplace PRs #202 / #214 (`port_call_requests` & company RBAC)
      if (ownerCompanyId || input.rfq_id) {
        const user = await requireUser(db, request);
        sessionUserId = user.id;
        if (input.rfq_id) {
          const rfq = await db
            .prepare(
              `SELECT id, owner_company_id, vessel_imo, vessel_name, unlocode
                 FROM port_call_requests WHERE id = ?`
            )
            .bind(input.rfq_id)
            .first<{
              id: string;
              owner_company_id: string;
              vessel_imo: string;
              vessel_name: string;
              unlocode: string;
            }>();
          if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND');
          if (ownerCompanyId && rfq.owner_company_id !== ownerCompanyId) {
            throw new HttpError(404, 'RFQ_NOT_FOUND');
          }
          ownerCompanyId = rfq.owner_company_id;
          vesselImo = rfq.vessel_imo;
          vesselName = rfq.vessel_name;
          unlocode = rfq.unlocode;
        }
        if (ownerCompanyId) {
          await requireMember(db, user, ownerCompanyId, 'fleet_manager');
        }
      }

      const partyAName = sanitizeUntrustedNegotiationText(input.party_a_name, 120).cleanText;
      if (partyAName.length < 2 || vesselName.length < 2) {
        throw new HttpError(422, 'INVALID_PARTY_OR_VESSEL_NAME');
      }

      const ownLimits = normalizePrivatePartyLimits(input.private_limits);
      const roomId = newId('nrm');
      const partyAToken = `neg_tok_${randomToken(32)}`;
      const partyATokenSha256 = await sha256Hex(partyAToken);
      const inviteToken = `neg_inv_${randomToken(32)}`;
      const inviteTokenSha256 = await sha256Hex(inviteToken);
      const ttlMinutes = input.ttl_minutes ?? DEFAULT_TTL_MINUTES;
      const expiresAtUtc = new Date(nowMs + ttlMinutes * 60_000).toISOString();
      const services = Array.from(new Set(input.services ?? []));

      let initialOffer: NegotiationOfferSnapshot | null = null;
      let candidateText: string | null = null;
      let candidateSha256: string | null = null;

      if (input.initial_offer) {
        initialOffer = buildOfferSnapshot({
          offerId: newId('nof'),
          seq: 1,
          proposerRole: 'party_a',
          proposerName: partyAName,
          roomCurrency: input.currency,
          input: input.initial_offer,
          nowIso,
        });
        // 9.1: Code enforces Party A's own private limits on Party A's opening offer
        const evalCheck = evaluateOfferAgainstPrivateLimits(initialOffer, ownLimits);
        if (!evalCheck.within_own_limits) {
          throw new HttpError(422, 'OWN_LIMIT_EXCEEDED', {
            violations: evalCheck.violations,
          });
        }
        candidateText = buildCanonicalAgreementText({
          room_id: roomId,
          rfq_id: input.rfq_id ?? null,
          party_a_name: partyAName,
          party_b_name: null,
          vessel_name: vesselName,
          vessel_imo: vesselImo,
          unlocode,
          services,
          currency: input.currency,
          offer: initialOffer,
        });
        candidateSha256 = computeCanonicalAgreementSha256(candidateText);
      }

      const turns: PublicNegotiationTurn[] = [
        {
          turn_id: newId('ntn'),
          seq: 1,
          kind: 'room_created',
          actor_role: 'party_a',
          actor_name: partyAName,
          summary: `${vesselName} (IMO ${vesselImo}) · ${unlocode}`,
          offer: null,
          confirmed_sha256: null,
          created_at_utc: nowIso,
        },
      ];

      if (initialOffer) {
        turns.push({
          turn_id: newId('ntn'),
          seq: 2,
          kind: 'offer_submitted',
          actor_role: 'party_a',
          actor_name: partyAName,
          summary: `${initialOffer.total_amount.toFixed(2)} ${initialOffer.currency}`,
          offer: initialOffer,
          confirmed_sha256: null,
          created_at_utc: nowIso,
        });
      }

      const storedRoom: StoredNegotiationRoom = {
        room_id: roomId,
        rfq_id: input.rfq_id ?? null,
        owner_company_id: ownerCompanyId,
        status: 'open',
        binding: false,
        party_a_name: partyAName,
        party_b_name: null,
        counterparty_joined: false,
        vessel_imo: vesselImo,
        vessel_name: vesselName,
        unlocode,
        currency: input.currency,
        services,
        created_at_utc: nowIso,
        expires_at_utc: expiresAtUtc,
        party_a_token_sha256: partyATokenSha256,
        party_b_token_sha256: null,
        offer_seq: initialOffer ? 1 : 0,
        turn_seq: turns.length,
        current_offer: initialOffer,
        candidate_agreement_text: candidateText,
        candidate_agreement_sha256: candidateSha256,
        confirmations: {
          party_a_confirmed_sha256: null,
          party_a_confirmed_at_utc: null,
          party_b_confirmed_sha256: null,
          party_b_confirmed_at_utc: null,
        },
        locked_agreement_text: null,
        locked_agreement_sha256: null,
        locked_at_utc: null,
      };

      const invitePayload: StoredInvitePayload = {
        room_id: roomId,
        expires_at_utc: expiresAtUtc,
        created_at_utc: nowIso,
      };

      const stmts = [
        db
          .prepare(
            `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.room', 'negotiation_room', ?, ?, ?, '[]')`
          )
          .bind(roomRowId(roomId), roomId, JSON.stringify(storedRoom), nowIso),
        db
          .prepare(
            `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.limits.a', 'negotiation_limits_a', ?, ?, ?, '[]')`
          )
          .bind(limitsRowId(roomId, 'party_a'), roomId, JSON.stringify(ownLimits), nowIso),
        db
          .prepare(
            `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.invite', 'negotiation_invite', ?, ?, ?, '[]')`
          )
          .bind(inviteRowId(inviteTokenSha256), roomId, JSON.stringify(invitePayload), nowIso),
        ...turns.map((t) =>
          db
            .prepare(
              `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
               VALUES (?, 'negotiation.turn', 'negotiation_turn', ?, ?, ?, '[]')`
            )
            .bind(turnRowId(roomId, t.seq), roomId, JSON.stringify(t), nowIso)
        ),
      ];

      await db.batch(stmts);

      if (ownerCompanyId && sessionUserId) {
        // Never log private limits or token values in audit trail
        await audit(db, ownerCompanyId, sessionUserId, 'negotiation.room.create', roomId);
      }

      const origin = new URL(request.url).origin;
      const inviteUrl = `${origin}/#/agencies?negotiation_invite=${encodeURIComponent(inviteToken)}`;
      const ownEvaluation = initialOffer
        ? evaluateOfferAgainstPrivateLimits(initialOffer, ownLimits)
        : null;

      return jsonResponse(
        {
          ok: true,
          room: toPublicRoomView(storedRoom, turns, nowMs),
          own_role: 'party_a' as const,
          own_limits: ownLimits,
          own_limit_evaluation: ownEvaluation,
          party_a_token: partyAToken,
          invite: {
            invite_token: inviteToken,
            invite_url: inviteUrl,
            expires_at_utc: expiresAtUtc,
            single_use: true as const,
            delivery_mode: 'manual_clipboard_only' as const,
          },
        },
        201
      );
    }

    // ── 2. POST /api/v1/negotiation/invites/claim (Accountless single-use expiring invite claim) ──
    if (isClaimInvite && method === 'POST') {
      const rawBody = await readBoundedJson(request);
      const parsed = ClaimNegotiationInviteInputSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new HttpError(422, 'INVALID_INVITE_CLAIM_PAYLOAD', {
          fields: parsed.error.issues.slice(0, 10).map((i) => i.path.join('.')),
        });
      }
      const input = parsed.data;
      const partyBName = sanitizeUntrustedNegotiationText(input.party_b_name, 120).cleanText;
      if (partyBName.length < 2) {
        throw new HttpError(422, 'INVALID_COUNTERPARTY_NAME');
      }

      const tokenHash = await sha256Hex(input.invite_token);
      const invId = inviteRowId(tokenHash);
      const invRow = await db
        .prepare(
          `SELECT payload_json, consumed_by FROM events
            WHERE id = ? AND kind = 'negotiation.invite'`
        )
        .bind(invId)
        .first<{ payload_json: string; consumed_by: string }>();

      if (!invRow) {
        throw new HttpError(404, 'INVITE_NOT_FOUND');
      }

      const invPayload = JSON.parse(invRow.payload_json) as StoredInvitePayload;
      if (nowMs >= Date.parse(invPayload.expires_at_utc)) {
        throw new HttpError(410, 'INVITE_EXPIRED');
      }
      if (invRow.consumed_by !== '[]') {
        throw new HttpError(410, 'INVITE_ALREADY_USED');
      }

      // Atomic conditional single-use redemption: only the single caller changing consumed_by from '[]' wins
      const claimMarker = JSON.stringify({ claim_id: newId('clm'), claimed_at_utc: nowIso });
      await db
        .prepare(
          `UPDATE events SET consumed_by = ?
            WHERE id = ? AND kind = 'negotiation.invite' AND consumed_by = '[]'`
        )
        .bind(claimMarker, invId)
        .run();

      const verifyClaim = await db
        .prepare(`SELECT consumed_by FROM events WHERE id = ? AND kind = 'negotiation.invite'`)
        .bind(invId)
        .first<{ consumed_by: string }>();

      if (!verifyClaim || verifyClaim.consumed_by !== claimMarker) {
        throw new HttpError(410, 'INVITE_ALREADY_USED');
      }

      const room = await loadStoredRoom(db, invPayload.room_id);
      if (!room) {
        throw new HttpError(404, 'ROOM_NOT_FOUND');
      }
      if (effectiveStatus(room, nowMs) === 'expired') {
        throw new HttpError(410, 'INVITE_EXPIRED');
      }
      if (room.counterparty_joined || room.party_b_token_sha256) {
        throw new HttpError(410, 'INVITE_ALREADY_USED');
      }

      const partyBToken = `neg_tok_${randomToken(32)}`;
      const partyBTokenSha256 = await sha256Hex(partyBToken);
      const partyBLimits = normalizePrivatePartyLimits(input.private_limits);

      const nextTurnSeq = room.turn_seq + 1;
      const joinTurn: PublicNegotiationTurn = {
        turn_id: newId('ntn'),
        seq: nextTurnSeq,
        kind: 'counterparty_joined',
        actor_role: 'party_b',
        actor_name: partyBName,
        summary: partyBName,
        offer: null,
        confirmed_sha256: null,
        created_at_utc: nowIso,
      };

      // Recompute canonical agreement text now that Party B's legal name is bound, resetting any premature hash
      let updatedCandidateText = room.candidate_agreement_text;
      let updatedCandidateSha = room.candidate_agreement_sha256;
      if (room.current_offer) {
        updatedCandidateText = buildCanonicalAgreementText({
          room_id: room.room_id,
          rfq_id: room.rfq_id,
          party_a_name: room.party_a_name,
          party_b_name: partyBName,
          vessel_name: room.vessel_name,
          vessel_imo: room.vessel_imo,
          unlocode: room.unlocode,
          services: room.services,
          currency: room.currency,
          offer: room.current_offer,
        });
        updatedCandidateSha = computeCanonicalAgreementSha256(updatedCandidateText);
      }

      const updatedRoom: StoredNegotiationRoom = {
        ...room,
        party_b_name: partyBName,
        counterparty_joined: true,
        party_b_token_sha256: partyBTokenSha256,
        turn_seq: nextTurnSeq,
        candidate_agreement_text: updatedCandidateText,
        candidate_agreement_sha256: updatedCandidateSha,
        confirmations: {
          party_a_confirmed_sha256: null,
          party_a_confirmed_at_utc: null,
          party_b_confirmed_sha256: null,
          party_b_confirmed_at_utc: null,
        },
      };

      await db.batch([
        db
          .prepare(`UPDATE events SET payload_json = ? WHERE id = ? AND kind = 'negotiation.room'`)
          .bind(JSON.stringify(updatedRoom), roomRowId(room.room_id)),
        db
          .prepare(
            `INSERT OR REPLACE INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.limits.b', 'negotiation_limits_b', ?, ?, ?, '[]')`
          )
          .bind(limitsRowId(room.room_id, 'party_b'), room.room_id, JSON.stringify(partyBLimits), nowIso),
        db
          .prepare(
            `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.turn', 'negotiation_turn', ?, ?, ?, '[]')`
          )
          .bind(turnRowId(room.room_id, nextTurnSeq), room.room_id, JSON.stringify(joinTurn), nowIso),
      ]);

      const turns = await loadRoomTurns(db, room.room_id);
      // Notice: Party A's limits (`neg_limits:<roomId>:party_a`) were NEVER read during this entire handler.
      const ownEvaluation = updatedRoom.current_offer
        ? evaluateOfferAgainstPrivateLimits(updatedRoom.current_offer, partyBLimits)
        : null;

      return jsonResponse({
        ok: true,
        room: toPublicRoomView(updatedRoom, turns, nowMs),
        own_role: 'party_b' as const,
        own_limits: partyBLimits,
        own_limit_evaluation: ownEvaluation,
        party_b_token: partyBToken,
      });
    }

    // ── 3. GET /api/v1/negotiation/rooms/:id (Caller-scoped room state) ──
    if (roomGetMatch && (method === 'GET' || method === 'HEAD')) {
      const roomId = roomGetMatch[1]!;
      const room = await loadStoredRoom(db, roomId);
      if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND');

      const callerRole = await authenticateRoomCaller(request, room);
      // Strictly query ONLY callerRole's private limits row
      const [ownLimits, turns] = await Promise.all([
        loadOwnPrivateLimitsOnly(db, roomId, callerRole),
        loadRoomTurns(db, roomId),
      ]);

      const ownEvaluation = room.current_offer
        ? evaluateOfferAgainstPrivateLimits(room.current_offer, ownLimits)
        : null;

      return jsonResponse({
        ok: true,
        room: toPublicRoomView(room, turns, nowMs),
        own_role: callerRole,
        own_limits: ownLimits,
        own_limit_evaluation: ownEvaluation,
      });
    }

    // ── 4. PUT /api/v1/negotiation/rooms/:id/limits (Update caller's own private limits) ──
    if (roomLimitsMatch && method === 'PUT') {
      const roomId = roomLimitsMatch[1]!;
      const room = await loadStoredRoom(db, roomId);
      if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND');

      const callerRole = await authenticateRoomCaller(request, room);
      const st = effectiveStatus(room, nowMs);
      if (st === 'locked') throw new HttpError(409, 'ROOM_ALREADY_LOCKED');
      if (st === 'expired') throw new HttpError(410, 'ROOM_EXPIRED');

      const rawBody = await readBoundedJson(request);
      const parsed = PrivatePartyLimitsInputSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new HttpError(422, 'INVALID_PRIVATE_LIMITS', {
          fields: parsed.error.issues.slice(0, 12).map((i) => i.path.join('.')),
        });
      }
      const nextLimits = normalizePrivatePartyLimits(parsed.data);

      await db
        .prepare(
          `INSERT OR REPLACE INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
           VALUES (?, ?, ?, ?, ?, ?, '[]')`
        )
        .bind(
          limitsRowId(roomId, callerRole),
          limitsKind(callerRole),
          callerRole === 'party_a' ? 'negotiation_limits_a' : 'negotiation_limits_b',
          roomId,
          JSON.stringify(nextLimits),
          nowIso
        )
        .run();

      const ownEvaluation = room.current_offer
        ? evaluateOfferAgainstPrivateLimits(room.current_offer, nextLimits)
        : null;

      return jsonResponse({
        ok: true,
        own_role: callerRole,
        own_limits: nextLimits,
        own_limit_evaluation: ownEvaluation,
      });
    }

    // ── 5. POST /api/v1/negotiation/rooms/:id/offers (Submit offer / counter-offer) ──
    if (roomOffersMatch && method === 'POST') {
      const roomId = roomOffersMatch[1]!;
      const room = await loadStoredRoom(db, roomId);
      if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND');

      const callerRole = await authenticateRoomCaller(request, room);
      const st = effectiveStatus(room, nowMs);
      if (st === 'locked') throw new HttpError(409, 'ROOM_ALREADY_LOCKED');
      if (st === 'expired') throw new HttpError(410, 'ROOM_EXPIRED');

      const rawBody = await readBoundedJson(request);
      const parsed = NegotiationOfferInputSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new HttpError(422, 'INVALID_OFFER_PAYLOAD', {
          fields: parsed.error.issues.slice(0, 16).map((i) => i.path.join('.')),
        });
      }

      // Load ONLY the proposer's own private limits — counterparty limits are NEVER read here!
      const ownLimits = await loadOwnPrivateLimitsOnly(db, roomId, callerRole);
      const proposerName =
        callerRole === 'party_a' ? room.party_a_name : (room.party_b_name ?? 'Counterparty');

      const nextOfferSeq = room.offer_seq + 1;
      const offerSnap = buildOfferSnapshot({
        offerId: newId('nof'),
        seq: nextOfferSeq,
        proposerRole: callerRole,
        proposerName,
        roomCurrency: room.currency,
        input: parsed.data,
        nowIso,
      });

      // 9.1: Code enforces caller's own private limits before accepting caller's offer
      const ownCheck = evaluateOfferAgainstPrivateLimits(offerSnap, ownLimits);
      if (!ownCheck.within_own_limits) {
        throw new HttpError(422, 'OWN_LIMIT_EXCEEDED', {
          violations: ownCheck.violations,
        });
      }

      const candidateText = buildCanonicalAgreementText({
        room_id: room.room_id,
        rfq_id: room.rfq_id,
        party_a_name: room.party_a_name,
        party_b_name: room.party_b_name,
        vessel_name: room.vessel_name,
        vessel_imo: room.vessel_imo,
        unlocode: room.unlocode,
        services: room.services,
        currency: room.currency,
        offer: offerSnap,
      });
      const candidateSha256 = computeCanonicalAgreementSha256(candidateText);

      const nextTurnSeq = room.turn_seq + 1;
      const offerTurn: PublicNegotiationTurn = {
        turn_id: newId('ntn'),
        seq: nextTurnSeq,
        kind: 'offer_submitted',
        actor_role: callerRole,
        actor_name: proposerName,
        summary: `${offerSnap.total_amount.toFixed(2)} ${offerSnap.currency}`,
        offer: offerSnap,
        confirmed_sha256: null,
        created_at_utc: nowIso,
      };

      const updatedRoom: StoredNegotiationRoom = {
        ...room,
        offer_seq: nextOfferSeq,
        turn_seq: nextTurnSeq,
        current_offer: offerSnap,
        candidate_agreement_text: candidateText,
        candidate_agreement_sha256: candidateSha256,
        // Any new offer invalidates prior unfinalized confirmations
        confirmations: {
          party_a_confirmed_sha256: null,
          party_a_confirmed_at_utc: null,
          party_b_confirmed_sha256: null,
          party_b_confirmed_at_utc: null,
        },
      };

      await db.batch([
        db
          .prepare(`UPDATE events SET payload_json = ? WHERE id = ? AND kind = 'negotiation.room'`)
          .bind(JSON.stringify(updatedRoom), roomRowId(roomId)),
        db
          .prepare(
            `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
             VALUES (?, 'negotiation.turn', 'negotiation_turn', ?, ?, ?, '[]')`
          )
          .bind(turnRowId(roomId, nextTurnSeq), roomId, JSON.stringify(offerTurn), nowIso),
      ]);

      const turns = await loadRoomTurns(db, roomId);

      return jsonResponse(
        {
          ok: true,
          room: toPublicRoomView(updatedRoom, turns, nowMs),
          own_role: callerRole,
          own_limits: ownLimits,
          own_limit_evaluation: ownCheck,
        },
        201
      );
    }

    // ── 6. POST /api/v1/negotiation/rooms/:id/confirm (Dual human SHA-256 confirmation lock) ──
    if (roomConfirmMatch && method === 'POST') {
      const roomId = roomConfirmMatch[1]!;
      const room = await loadStoredRoom(db, roomId);
      if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND');

      const callerRole = await authenticateRoomCaller(request, room);
      const st = effectiveStatus(room, nowMs);
      if (st === 'locked') throw new HttpError(409, 'ROOM_ALREADY_LOCKED');
      if (st === 'expired') throw new HttpError(410, 'ROOM_EXPIRED');
      if (!room.counterparty_joined || !room.party_b_name) {
        throw new HttpError(409, 'COUNTERPARTY_NOT_JOINED');
      }
      if (!room.current_offer || !room.candidate_agreement_text || !room.candidate_agreement_sha256) {
        throw new HttpError(409, 'NO_OFFER_TO_CONFIRM');
      }

      const rawBody = await readBoundedJson(request);
      const parsed = ConfirmAgreementHashInputSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new HttpError(422, 'INVALID_CONFIRMATION_PAYLOAD', {
          fields: parsed.error.issues.slice(0, 8).map((i) => i.path.join('.')),
        });
      }

      // 9.1: Code enforces caller's own private limits BEFORE allowing caller to confirm!
      const ownLimits = await loadOwnPrivateLimitsOnly(db, roomId, callerRole);
      const ownCheck = evaluateOfferAgainstPrivateLimits(room.current_offer, ownLimits);
      if (!ownCheck.within_own_limits) {
        throw new HttpError(422, 'OWN_LIMIT_VIOLATION_BLOCKS_CONFIRM', {
          violations: ownCheck.violations,
        });
      }

      // Recompute canonical text & SHA-256 from current offer to guarantee integrity
      const expectedText = buildCanonicalAgreementText({
        room_id: room.room_id,
        rfq_id: room.rfq_id,
        party_a_name: room.party_a_name,
        party_b_name: room.party_b_name,
        vessel_name: room.vessel_name,
        vessel_imo: room.vessel_imo,
        unlocode: room.unlocode,
        services: room.services,
        currency: room.currency,
        offer: room.current_offer,
      });
      const expectedSha256 = computeCanonicalAgreementSha256(expectedText);

      // 9.3: Reject immediately if confirmed_text (even 1 byte) or confirmed_sha256 (even 1 hex char) mismatches
      if (parsed.data.confirmed_text !== undefined) {
        const callerTextSha = computeCanonicalAgreementSha256(parsed.data.confirmed_text);
        if (
          parsed.data.confirmed_text !== expectedText ||
          !constantTimeSha256Equal(callerTextSha, parsed.data.confirmed_sha256) ||
          !constantTimeSha256Equal(callerTextSha, expectedSha256)
        ) {
          throw new HttpError(409, 'AGREEMENT_SHA256_MISMATCH');
        }
      }

      if (
        !constantTimeSha256Equal(parsed.data.confirmed_sha256, expectedSha256) ||
        !constantTimeSha256Equal(room.candidate_agreement_sha256, expectedSha256)
      ) {
        throw new HttpError(409, 'AGREEMENT_SHA256_MISMATCH');
      }

      const nextConfirmations =
        callerRole === 'party_a'
          ? {
              ...room.confirmations,
              party_a_confirmed_sha256: expectedSha256,
              party_a_confirmed_at_utc: nowIso,
            }
          : {
              ...room.confirmations,
              party_b_confirmed_sha256: expectedSha256,
              party_b_confirmed_at_utc: nowIso,
            };

      const lockCheck = verifyDualConfirmationLock({
        candidateText: expectedText,
        candidateSha256: expectedSha256,
        partyAConfirmedSha256: nextConfirmations.party_a_confirmed_sha256,
        partyBConfirmedSha256: nextConfirmations.party_b_confirmed_sha256,
        counterpartyJoined: room.counterparty_joined,
      });

      const actorName = callerRole === 'party_a' ? room.party_a_name : room.party_b_name;
      const newTurns: PublicNegotiationTurn[] = [];
      let turnSeq = room.turn_seq + 1;
      newTurns.push({
        turn_id: newId('ntn'),
        seq: turnSeq,
        kind: 'hash_confirmed',
        actor_role: callerRole,
        actor_name: actorName,
        summary: `SHA-256 ${expectedSha256.slice(0, 16)}…`,
        offer: null,
        confirmed_sha256: expectedSha256,
        created_at_utc: nowIso,
      });

      if (lockCheck.binding) {
        turnSeq += 1;
        newTurns.push({
          turn_id: newId('ntn'),
          seq: turnSeq,
          kind: 'agreement_locked',
          actor_role: callerRole,
          actor_name: `${room.party_a_name} & ${room.party_b_name}`,
          summary: `LOCKED SHA-256 ${expectedSha256}`,
          offer: room.current_offer,
          confirmed_sha256: expectedSha256,
          created_at_utc: nowIso,
        });
      }

      const updatedRoom: StoredNegotiationRoom = {
        ...room,
        status: lockCheck.binding ? 'locked' : 'open',
        binding: lockCheck.binding,
        turn_seq: turnSeq,
        candidate_agreement_text: expectedText,
        candidate_agreement_sha256: expectedSha256,
        confirmations: nextConfirmations,
        locked_agreement_text: lockCheck.binding ? expectedText : null,
        locked_agreement_sha256: lockCheck.binding ? expectedSha256 : null,
        locked_at_utc: lockCheck.binding ? nowIso : null,
      };

      await db.batch([
        db
          .prepare(`UPDATE events SET payload_json = ? WHERE id = ? AND kind = 'negotiation.room'`)
          .bind(JSON.stringify(updatedRoom), roomRowId(roomId)),
        ...newTurns.map((t) =>
          db
            .prepare(
              `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
               VALUES (?, 'negotiation.turn', 'negotiation_turn', ?, ?, ?, '[]')`
            )
            .bind(turnRowId(roomId, t.seq), roomId, JSON.stringify(t), nowIso)
        ),
      ]);

      const turns = await loadRoomTurns(db, roomId);

      return jsonResponse({
        ok: true,
        binding: lockCheck.binding,
        awaiting_counterparty_confirmation: !lockCheck.binding,
        locked_agreement_sha256: updatedRoom.locked_agreement_sha256,
        room: toPublicRoomView(updatedRoom, turns, nowMs),
        own_role: callerRole,
        own_limits: ownLimits,
        own_limit_evaluation: ownCheck,
      });
    }

    return jsonResponse({ ok: false, error: 'NEGOTIATION_ENDPOINT_NOT_FOUND', path: pathname }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
