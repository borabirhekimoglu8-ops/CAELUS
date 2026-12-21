// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { handleSavedFiltersApi } from '../../functions/api/v1/saved-filters/router';
import {
  CreateSavedFilterResponseSchema,
  DeleteSavedFilterResponseSchema,
  MAX_SAVED_FILTERS_PER_USER,
  SavedFiltersListResponseSchema,
} from '../../src/contracts/savedFiltersApi';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

function makeClient(env: Record<string, unknown>) {
  let cookie = '';
  return async (
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ) => {
    const req = new Request(ORIGIN + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const cleanPath = path.split('?')[0];
    const res =
      (await handleSavedFiltersApi(req, env as never, cleanPath)) ??
      (await handleCompanyApi(req, env as never, cleanPath));
    if (!res) throw new Error(`Unhandled route: ${path}`);
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
}

describe('Prompt 27 (Part A.3): /api/v1/saved-filters D1 API', () => {
  it('returns 503 when D1 is unbound and 401 when unauthenticated', async () => {
    const res503 = await handleSavedFiltersApi(
      new Request(ORIGIN + '/api/v1/saved-filters'),
      {} as never,
      '/api/v1/saved-filters'
    );
    expect(res503!.status).toBe(503);

    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const anon = makeClient(env);
    expect((await anon('GET', '/api/v1/saved-filters')).status).toBe(401);
    expect(
      (
        await anon('POST', '/api/v1/saved-filters', {
          screen: 'straits',
          name: 'Blocked',
          query: { query: 'test' },
        })
      ).status
    ).toBe(401);
  });

  it('supports CRUD, screen filtering, cross-user isolation, same-origin check, and enforces max 20 per user', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const alice = makeClient(env);
    const bob = makeClient(env);

    expect(
      (
        await alice('POST', '/api/v1/auth/register', {
          email: 'alice@fleet.dev',
          password: 'correct horse battery',
          display_name: 'Alice',
        })
      ).status
    ).toBe(201);
    expect(
      (
        await bob('POST', '/api/v1/auth/register', {
          email: 'bob@fleet.dev',
          password: 'another long secret pass',
          display_name: 'Bob',
        })
      ).status
    ).toBe(201);

    // Cross-origin write is rejected
    expect(
      (
        await alice(
          'POST',
          '/api/v1/saved-filters',
          { screen: 'straits', name: 'Bad origin', query: {} },
          { Origin: 'https://evil.example' }
        )
      ).status
    ).toBe(403);

    // Invalid input rejected with 422
    expect(
      (
        await alice('POST', '/api/v1/saved-filters', {
          screen: 'straits',
          name: '   ',
          query: {},
        })
      ).status
    ).toBe(422);

    // Create filters on two different screens
    const created1 = await alice('POST', '/api/v1/saved-filters', {
      screen: 'straits',
      name: 'Istanbul Queue',
      query: { straitId: 'istanbul', roleFilter: 'queue', query: 'tanker' },
    });
    expect(created1.status).toBe(201);
    const parsedCreate = CreateSavedFilterResponseSchema.parse(created1.body);
    expect(parsedCreate.totalCount).toBe(1);
    expect(parsedCreate.limit).toBe(MAX_SAVED_FILTERS_PER_USER);

    const created2 = await alice('POST', '/api/v1/saved-filters', {
      screen: 'market',
      name: 'IMO Regulatory',
      query: { section: 'mevzuat', query: 'CII' },
    });
    expect(created2.status).toBe(201);

    // Screen filter returns only matching screen while totalCount tracks all user filters
    const straitsList = await alice('GET', '/api/v1/saved-filters?screen=straits');
    expect(straitsList.status).toBe(200);
    const parsedList = SavedFiltersListResponseSchema.parse(straitsList.body);
    expect(parsedList.filters).toHaveLength(1);
    expect(parsedList.filters[0].name).toBe('Istanbul Queue');
    expect(parsedList.totalCount).toBe(2);

    // Bob cannot see or delete Alice's filters
    const bobList = SavedFiltersListResponseSchema.parse((await bob('GET', '/api/v1/saved-filters')).body);
    expect(bobList.filters).toHaveLength(0);
    expect(bobList.totalCount).toBe(0);
    expect((await bob('DELETE', `/api/v1/saved-filters/${parsedCreate.filter.id}`)).status).toBe(404);

    // Fill Alice up to 20 total filters, then confirm 21st returns 409
    const bulkResults = await Promise.all(
      Array.from({ length: MAX_SAVED_FILTERS_PER_USER - 2 }, (_, idx) =>
        alice('POST', '/api/v1/saved-filters', {
          screen: 'fleet',
          name: `Preset ${idx + 3}`,
          query: { idx },
        })
      )
    );
    for (const r of bulkResults) expect(r.status).toBe(201);

    const overflow = await alice('POST', '/api/v1/saved-filters', {
      screen: 'fleet',
      name: 'Filter 21',
      query: { overflow: true },
    });
    expect(overflow.status).toBe(409);
    expect(overflow.body.error).toBe('SAVED_FILTER_LIMIT_REACHED');

    // Deleting one frees a slot
    const del = await alice('DELETE', `/api/v1/saved-filters/${parsedCreate.filter.id}`);
    expect(del.status).toBe(200);
    const parsedDel = DeleteSavedFilterResponseSchema.parse(del.body);
    expect(parsedDel.deletedId).toBe(parsedCreate.filter.id);
    expect(parsedDel.totalCount).toBe(MAX_SAVED_FILTERS_PER_USER - 1);

    const retry = await alice('POST', '/api/v1/saved-filters', {
      screen: 'ports',
      name: 'Rotterdam ECA',
      query: { unlocode: 'NLRTM' },
    });
    expect(retry.status).toBe(201);
  });
});
