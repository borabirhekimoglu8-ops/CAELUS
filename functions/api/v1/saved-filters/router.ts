/**
 * Prompt 27 (Part A.3): per-user saved filters D1 router (`/api/v1/saved-filters`).
 *
 * Routes:
 *   GET    /api/v1/saved-filters[?screen=fleet|straits|ports|market]
 *   POST   /api/v1/saved-filters
 *   DELETE /api/v1/saved-filters/:id
 *
 * Schema comes exclusively from `db/d1/0014_saved_filters.sql` via `requireDb(env)` -> `ensureD1Schema`.
 */
import { jsonResponse, type PagesEnv } from '../../_shared';
import {
  HttpError,
  assertSameOrigin,
  newId,
  requireDb,
  requireUser,
} from '../company/_auth';
import {
  CreateSavedFilterBodySchema,
  MAX_SAVED_FILTERS_PER_USER,
  SavedFilterQuerySchema,
  SavedFilterScreenSchema,
  type SavedFilterRecord,
} from '../../../../src/contracts/savedFiltersApi';

interface SavedFilterRow {
  id: string;
  user_id: string;
  screen: string;
  name: string;
  query_json: string;
  created_utc: string;
}

function rowToRecord(row: SavedFilterRow): SavedFilterRecord | null {
  const screen = SavedFilterScreenSchema.safeParse(row.screen);
  if (!screen.success) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(row.query_json);
  } catch {
    return null;
  }
  const query = SavedFilterQuerySchema.safeParse(parsedJson);
  if (!query.success) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    screen: screen.data,
    name: row.name,
    query: query.data,
    created_utc: row.created_utc,
  };
}

async function readJsonObject(request: Request): Promise<unknown> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
}

export async function handleSavedFiltersApi(
  request: Request,
  env: PagesEnv,
  pathname: string
): Promise<Response | null> {
  if (pathname !== '/api/v1/saved-filters' && !pathname.startsWith('/api/v1/saved-filters/')) {
    return null;
  }

  try {
    const method = request.method.toUpperCase();
    const db = await requireDb(env);

    // Collection: GET / POST /api/v1/saved-filters
    if (pathname === '/api/v1/saved-filters') {
      if (method === 'GET' || method === 'HEAD') {
        const user = await requireUser(db, request);
        const url = new URL(request.url);
        const rawScreen = url.searchParams.get('screen');
        let screenFilter: string | null = null;
        if (rawScreen !== null && rawScreen.trim() !== '') {
          const parsedScreen = SavedFilterScreenSchema.safeParse(rawScreen.trim());
          if (!parsedScreen.success) {
            throw new HttpError(422, 'INVALID_SAVED_FILTER_SCREEN');
          }
          screenFilter = parsedScreen.data;
        }

        const countRow = await db
          .prepare('SELECT COUNT(*) AS n FROM saved_filters WHERE user_id = ?')
          .bind(user.id)
          .first<{ n: number }>();
        const totalCount = Number(countRow?.n ?? 0);

        const rowsRes = screenFilter
          ? await db
              .prepare(
                'SELECT id, user_id, screen, name, query_json, created_utc FROM saved_filters WHERE user_id = ? AND screen = ? ORDER BY created_utc DESC'
              )
              .bind(user.id, screenFilter)
              .all<SavedFilterRow>()
          : await db
              .prepare(
                'SELECT id, user_id, screen, name, query_json, created_utc FROM saved_filters WHERE user_id = ? ORDER BY created_utc DESC'
              )
              .bind(user.id)
              .all<SavedFilterRow>();

        const filters = (rowsRes.results ?? [])
          .map(rowToRecord)
          .filter((r): r is SavedFilterRecord => r !== null);

        return jsonResponse({
          ok: true,
          filters,
          limit: MAX_SAVED_FILTERS_PER_USER,
          totalCount,
        });
      }

      if (method === 'POST') {
        assertSameOrigin(request);
        const user = await requireUser(db, request);
        const rawBody = await readJsonObject(request);
        const parsed = CreateSavedFilterBodySchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new HttpError(422, 'INVALID_SAVED_FILTER_INPUT', {
            issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
          });
        }

        const countRow = await db
          .prepare('SELECT COUNT(*) AS n FROM saved_filters WHERE user_id = ?')
          .bind(user.id)
          .first<{ n: number }>();
        const currentCount = Number(countRow?.n ?? 0);
        if (currentCount >= MAX_SAVED_FILTERS_PER_USER) {
          throw new HttpError(409, 'SAVED_FILTER_LIMIT_REACHED', {
            limit: MAX_SAVED_FILTERS_PER_USER,
            totalCount: currentCount,
          });
        }

        const id = newId('flt');
        const createdUtc = new Date().toISOString();
        const queryJson = JSON.stringify(parsed.data.query);

        await db
          .prepare(
            'INSERT INTO saved_filters (id, user_id, screen, name, query_json, created_utc) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .bind(id, user.id, parsed.data.screen, parsed.data.name, queryJson, createdUtc)
          .run();

        const record: SavedFilterRecord = {
          id,
          user_id: user.id,
          screen: parsed.data.screen,
          name: parsed.data.name,
          query: parsed.data.query,
          created_utc: createdUtc,
        };

        return jsonResponse(
          {
            ok: true,
            filter: record,
            limit: MAX_SAVED_FILTERS_PER_USER,
            totalCount: currentCount + 1,
          },
          201
        );
      }

      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    // Item: DELETE /api/v1/saved-filters/:id
    const itemMatch = /^\/api\/v1\/saved-filters\/([A-Za-z0-9_-]{4,64})$/.exec(pathname);
    if (itemMatch) {
      if (method === 'DELETE') {
        assertSameOrigin(request);
        const user = await requireUser(db, request);
        const filterId = itemMatch[1];

        const existing = await db
          .prepare('SELECT id FROM saved_filters WHERE id = ? AND user_id = ?')
          .bind(filterId, user.id)
          .first<{ id: string }>();
        if (!existing) {
          throw new HttpError(404, 'SAVED_FILTER_NOT_FOUND');
        }

        await db
          .prepare('DELETE FROM saved_filters WHERE id = ? AND user_id = ?')
          .bind(filterId, user.id)
          .run();

        const countRow = await db
          .prepare('SELECT COUNT(*) AS n FROM saved_filters WHERE user_id = ?')
          .bind(user.id)
          .first<{ n: number }>();

        return jsonResponse({
          ok: true,
          deletedId: filterId,
          totalCount: Number(countRow?.n ?? 0),
        });
      }

      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    return jsonResponse({ ok: false, error: 'SAVED_FILTERS_ENDPOINT_NOT_FOUND', path: pathname }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
