/**
 * CAELUS Core Agent Run Stream Endpoint (`GET /api/v1/core/runs/:id/stream`).
 *
 * Reads live execution state for a Sea Memory `agent_runs` record from D1 (`env.DB`)
 * and emits either `text/event-stream` (SSE) or JSON diagnostics.
 */
import { jsonResponse, type PagesContext } from '../../../../_shared';
import { ensureSeaMemorySchema } from '../../../agents/_schema';

export async function onRequestGet(context: PagesContext<{ id: string }>): Promise<Response> {
  const runId = String(context.params?.id ?? '').trim();
  if (!runId || !/^[A-Za-z0-9._-]{3,96}$/.test(runId)) {
    return jsonResponse({ ok: false, error: 'INVALID_RUN_ID' }, 400);
  }

  const db = context.env?.DB;
  if (!db) {
    return jsonResponse({ ok: false, error: 'SEA_MEMORY_DB_UNBOUND' }, 503);
  }

  await ensureSeaMemorySchema(db);
  const run = await db
    .prepare(
      'SELECT id, agent_id, started_utc, ended_utc, status, items_written, neurons_used, error FROM agent_runs WHERE id = ?'
    )
    .bind(runId)
    .first<Record<string, unknown>>();

  if (!run) {
    return jsonResponse({ ok: false, error: 'RUN_NOT_FOUND', run_id: runId }, 404);
  }

  const accept = context.request.headers.get('Accept') || '';
  if (accept.includes('text/event-stream')) {
    const payload = JSON.stringify({ ok: true, core_name: 'CAELUS Çekirdek', run });
    const body = `event: run\ndata: ${payload}\n\nevent: done\ndata: {"run_id":${JSON.stringify(runId)},"status":${JSON.stringify(run.status)}}\n\n`;
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return jsonResponse({ ok: true, core_name: 'CAELUS Çekirdek', run });
}
