/**
 * Prompt 27 (Part B.2 / 24.2): the fleet draft review list.
 *   GET  /api/v1/companies/:cid/drafts                  list (any member)
 *   POST /api/v1/companies/:cid/drafts                  add prepared drafts (fleet_manager+)
 *   POST /api/v1/companies/:cid/drafts/:did/approve     approve (fleet_manager+)
 *   POST /api/v1/companies/:cid/drafts/:did/dismiss     dismiss (fleet_manager+)
 *   GET  /api/v1/companies/:cid/port-calls              recorded AIS calls of the company's ships (any member)
 * Approving a certificate renewal adds an open task on the ship. Approving an agency request only
 * records the decision; the browser then fills the marketplace form, which the member sends.
 * Approving a route proposal also only records it; the browser opens the route on the map.
 */
import { jsonResponse, type D1DatabaseLike } from '../../_shared';
import { ensureD1Schema } from '../../_d1_migrate';
import { ApproveFleetDraftBodySchema, SubmitFleetDraftsBodySchema } from '../../../../src/contracts/fleetDrafts';
import { DRAFT_COOLDOWN_DAYS, draftDedupeKey } from '../../../../src/domain/fleet/fleetDrafts';
import type { PortCallsReply } from '../../../../src/contracts/fleetDrafts';
import { HttpError, audit, newId, type SessionUser } from './_auth';

async function listDrafts(db: D1DatabaseLike, cid: string) {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.ship_id, s.name AS ship_name, s.imo AS ship_imo, d.kind, d.payload, d.status, d.created_at,
              u.display_name AS decided_by_name, d.decided_at, d.task_id
         FROM fleet_drafts d
         LEFT JOIN ships s ON s.id = d.ship_id
         LEFT JOIN users u ON u.id = d.decided_by
        WHERE d.company_id = ?
        ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.created_at DESC
        LIMIT 200`
    )
    .bind(cid)
    .all<Record<string, unknown>>();
  return results.map((r) => {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(String(r.payload ?? '{}')) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    return { ...r, payload };
  });
}

export async function getFleetDrafts(db: D1DatabaseLike, cid: string): Promise<Response> {
  await ensureD1Schema(db);
  return jsonResponse({ ok: true, drafts: await listDrafts(db, cid) });
}

/**
 * Port calls the AIS recorder saw for this company's ships, newest first. Matched by MMSI (the key of
 * the table, so only these ships' rows are read) and never against a different IMO number.
 */
export async function getCompanyPortCalls(db: D1DatabaseLike, cid: string): Promise<Response> {
  await ensureD1Schema(db);
  const { results } = await db
    .prepare(
      `SELECT p.mmsi, p.unlocode, p.arrived_utc, p.departed_utc
         FROM ships s CROSS JOIN ais_port_calls p ON p.mmsi = s.mmsi
        WHERE s.company_id = ? AND (p.imo IS NULL OR p.imo = '' OR p.imo = s.imo)
        ORDER BY p.arrived_utc DESC LIMIT 1000`
    )
    .bind(cid)
    .all<PortCallsReply['calls'][number]>();
  return jsonResponse({ ok: true, calls: results } satisfies PortCallsReply);
}

export async function submitFleetDrafts(db: D1DatabaseLike, user: SessionUser, cid: string, body: unknown): Promise<Response> {
  const parsed = SubmitFleetDraftsBodySchema.safeParse(body);
  if (!parsed.success) throw new HttpError(422, 'INVALID_DRAFTS');
  await ensureD1Schema(db);
  const cutoff = new Date(Date.now() - DRAFT_COOLDOWN_DAYS * 86_400_000).toISOString();
  let added = 0;
  for (const c of parsed.data.drafts) {
    const ship = await db.prepare('SELECT id FROM ships WHERE id = ? AND company_id = ?').bind(c.ship_id, cid).first();
    if (!ship) continue;
    const key = draftDedupeKey(c);
    const existing = await db
      .prepare(
        `SELECT 1 AS hit FROM fleet_drafts WHERE company_id = ? AND dedupe_key = ?
           AND (status = 'pending' OR decided_at >= ? OR kind = 'cert_renewal')`
      )
      .bind(cid, key, cutoff)
      .first();
    if (existing) continue;
    const id = newId('drf');
    await db
      .prepare(
        `INSERT INTO fleet_drafts (id, company_id, ship_id, kind, dedupe_key, payload, status, prepared_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .bind(id, cid, c.ship_id, c.kind, key, JSON.stringify(c.payload), user.id, new Date().toISOString())
      .run();
    added += 1;
  }
  if (added > 0) await audit(db, cid, user.id, 'draft.prepare', String(added));
  return jsonResponse({ ok: true, drafts: await listDrafts(db, cid), added });
}

export async function decideFleetDraft(
  db: D1DatabaseLike,
  user: SessionUser,
  cid: string,
  did: string,
  decision: 'approve' | 'dismiss',
  body: unknown
): Promise<Response> {
  await ensureD1Schema(db);
  const draft = await db
    .prepare('SELECT id, ship_id, kind, payload, status FROM fleet_drafts WHERE id = ? AND company_id = ?')
    .bind(did, cid)
    .first<{ id: string; ship_id: string; kind: string; payload: string; status: string }>();
  if (!draft) throw new HttpError(404, 'DRAFT_NOT_FOUND');
  if (draft.status !== 'pending') throw new HttpError(409, 'DRAFT_ALREADY_DECIDED');
  const now = new Date().toISOString();
  let taskId: string | null = null;

  if (decision === 'approve' && draft.kind === 'cert_renewal') {
    const parsed = ApproveFleetDraftBodySchema.safeParse(body ?? {});
    const title = parsed.success ? parsed.data.task_title : undefined;
    if (!title) throw new HttpError(422, 'TASK_TITLE_REQUIRED');
    const payload = JSON.parse(draft.payload) as { expires_on?: string };
    taskId = newId('tsk');
    await db
      .prepare(
        `INSERT INTO ship_tasks (id, company_id, ship_id, title, assignee_id, due_date, status, created_by, created_at, updated_at, done_at)
         VALUES (?, ?, ?, ?, NULL, ?, 'open', ?, ?, ?, NULL)`
      )
      .bind(taskId, cid, draft.ship_id, title, payload.expires_on ?? null, user.id, now, now)
      .run();
    await audit(db, cid, user.id, 'task.create', taskId);
  }

  await db
    .prepare('UPDATE fleet_drafts SET status = ?, decided_by = ?, decided_at = ?, task_id = ? WHERE id = ?')
    .bind(decision === 'approve' ? 'approved' : 'dismissed', user.id, now, taskId, did)
    .run();
  await audit(db, cid, user.id, decision === 'approve' ? 'draft.approve' : 'draft.dismiss', did);
  return jsonResponse({ ok: true, drafts: await listDrafts(db, cid) });
}
