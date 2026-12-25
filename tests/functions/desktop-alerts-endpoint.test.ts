// @vitest-environment node
import { describe, expect, it } from 'vitest';
import worker from '../../deploy/cloudflare/worker-app';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import type { PagesContext } from '../../functions/api/_shared';
import { emitEvent } from '../../functions/api/v1/agents/_sea_memory';
import { createSession, sha256Hex } from '../../functions/api/v1/company/_auth';
import { onRequestGet, type ScopedDesktopAlert } from '../../functions/api/v1/desktop/alerts';
import { createD1 } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

interface AlertsResponseBody {
  ok: boolean;
  error?: string;
  alerts?: ScopedDesktopAlert[];
  count?: number;
  fetched_at_utc?: string;
  cursor_utc?: string;
  source_sha256?: string;
  company_ids_count?: number;
}

interface SeededFixture {
  db: ReturnType<typeof createD1>;
  sidA: string;
  sidB: string;
  sidBC: string;
  expiredSidA: string;
  t1Iso: string;
  t2Iso: string;
  t3Iso: string;
  nowMs: number;
}

async function seedTwoCompaniesFixture(): Promise<SeededFixture> {
  const db = createD1();
  await ensureD1Schema(db);

  const nowMs = Date.parse('2026-12-25T12:00:00.000Z');
  const nowIso = new Date(nowMs).toISOString();
  const t1Ms = Date.parse('2026-12-25T10:00:00.000Z');
  const t2Ms = Date.parse('2026-12-25T11:00:00.000Z');
  const t3Ms = Date.parse('2026-12-25T11:30:00.000Z');
  const t1Iso = new Date(t1Ms).toISOString();
  const t2Iso = new Date(t2Ms).toISOString();
  const t3Iso = new Date(t3Ms).toISOString();

  db.raw
    .prepare(
      `INSERT INTO users (id, email, display_name, pw_hash, pw_salt, pw_iter, created_at)
       VALUES
         ('user_a', 'ops@company-a.test', 'Company A Ops', 'hash_a', 'salt_a', 1, ?),
         ('user_b', 'ops@company-b.test', 'Company B Ops', 'hash_b', 'salt_b', 1, ?),
         ('user_bc', 'ops@company-bc.test', 'Multi Company Ops', 'hash_bc', 'salt_bc', 1, ?)`
    )
    .run(nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO companies (id, legal_name, home_port_unlocode, country_iso2, created_by, created_at, updated_at)
       VALUES
         ('company-a', 'Alpha Aegean Shipping', 'GRPIR', 'GR', 'user_a', ?, ?),
         ('company-b', 'Beta Levant Lines', 'GRPIR', 'GR', 'user_b', ?, ?),
         ('company-c', 'Gamma Marmara Lines', 'TRIST', 'TR', 'user_bc', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO memberships (company_id, user_id, role, created_at)
       VALUES
         ('company-a', 'user_a', 'owner', ?),
         ('company-b', 'user_b', 'owner', ?),
         ('company-b', 'user_bc', 'viewer', ?),
         ('company-c', 'user_bc', 'owner', ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO ships (id, company_id, imo, name, flag_iso2, ship_type, loa_m, beam_m, draft_m, field_sources, created_by, created_at, updated_at)
       VALUES
         ('ship_a1', 'company-a', '9811000', 'MV ALPHA PIRAEUS', 'GR', 'general_cargo', 112, 16, 5.2, '{}', 'user_a', ?, ?),
         ('ship_b1', 'company-b', '9700001', 'MV BETA LEVANT', 'GR', 'general_cargo', 118, 17, 5.4, '{}', 'user_b', ?, ?),
         ('ship_c1', 'company-c', '9600002', 'MV GAMMA MARMARA', 'TR', 'general_cargo', 120, 18, 5.6, '{}', 'user_bc', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso);

  const sidA = await createSession(db, 'user_a');
  const sidB = await createSession(db, 'user_b');
  const sidBC = await createSession(db, 'user_bc');

  const expiredSidA = 'expired_desktop_alerts_token_company_a_1234567890';
  db.raw
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(
      await sha256Hex(expiredSidA),
      'user_a',
      new Date(Date.now() - 60_000).toISOString(),
      nowIso
    );

  // T1: Public strait congestion alert (company_id: null)
  await emitEvent(
    db,
    {
      kind: 'watch_alert',
      subject_kind: 'strait',
      subject_id: 'istanbul',
      payload: {
        company_id: null,
        severity: 'elevated',
        rule_ids: ['STRAIT_QUEUE_CONGESTION'],
        strait_name: 'İstanbul Boğazı',
        queue_total: 48,
        // Even if a rogue writer attached ship fields to a public row, they must be scrubbed to []
        affected_company_ships: ['9811000'],
        task06_decisions: [{ imo: '9811000', verdict: 'NOT_ALLOWED' }],
      },
      dedupeKey: 'pub-istanbul-t1',
    },
    t1Ms
  );

  // T2: Company A private weather alert (IMO 9811000)
  await emitEvent(
    db,
    {
      kind: 'watch_alert',
      subject_kind: 'port',
      subject_id: 'GRPIR',
      payload: {
        company_id: 'company-a',
        severity: 'high',
        rule_ids: ['WEATHER_WAVE_LIMIT'],
        wave_height_m: 4.8,
        affected_company_ships: ['9811000'],
        task06_decisions: [{ imo: '9811000', verdict: 'NOT_ALLOWED', violated_rule_ids: ['WEATHER_WAVE_LIMIT'] }],
      },
      dedupeKey: 'comp-a-grpir-t2',
    },
    t2Ms
  );

  // T2: Company B private weather alert (IMO 9700001; includes a rogue foreign IMO 9811000 to verify scrubbing)
  await emitEvent(
    db,
    {
      kind: 'watch_alert',
      subject_kind: 'port',
      subject_id: 'GRPIR',
      payload: {
        company_id: 'company-b',
        severity: 'high',
        rule_ids: ['WEATHER_WAVE_LIMIT'],
        wave_height_m: 4.8,
        affected_company_ships: ['9700001', '9811000'],
        task06_decisions: [
          { imo: '9700001', verdict: 'NOT_ALLOWED', violated_rule_ids: ['WEATHER_WAVE_LIMIT'] },
          { imo: '9811000', verdict: 'NOT_ALLOWED', violated_rule_ids: ['WEATHER_WAVE_LIMIT'] },
        ],
      },
      dedupeKey: 'comp-b-grpir-t2',
    },
    t2Ms
  );

  // T3: Company C regulation_change alert (IMO 9600002)
  await emitEvent(
    db,
    {
      kind: 'regulation_change',
      subject_kind: 'port',
      subject_id: 'TRIST',
      payload: {
        company_id: 'company-c',
        severity: 'elevated',
        rule_ids: ['PORT_RULE_UPDATE'],
        affected_company_ships: ['9600002'],
        task06_decisions: [],
      },
      dedupeKey: 'comp-c-trist-t3',
    },
    t3Ms
  );

  // Fail-closed edge cases that must NEVER be returned:
  // 1. Legacy row missing `company_id`
  await emitEvent(
    db,
    {
      kind: 'watch_alert',
      subject_kind: 'port',
      subject_id: 'GRPIR',
      payload: {
        severity: 'high',
        affected_company_ships: ['9811000', '9700001'],
        legacy_marker: 'LEGACY_NO_COMPANY_ID',
      },
      dedupeKey: 'legacy-missing-company-id',
    },
    t3Ms
  );

  // 2. Malformed non-string / non-null `company_id`
  await emitEvent(
    db,
    {
      kind: 'conflict',
      subject_kind: 'port',
      subject_id: 'GRPIR',
      payload: {
        company_id: 12345,
        malformed_marker: 'MALFORMED_COMPANY_ID',
      },
      dedupeKey: 'malformed-company-id',
    },
    t3Ms
  );

  // 3. Public alert (`company_id: null`) illegally targeting `subject_kind: vessel`
  await emitEvent(
    db,
    {
      kind: 'conflict',
      subject_kind: 'vessel',
      subject_id: '9811000',
      payload: {
        company_id: null,
        illegal_public_vessel: true,
      },
      dedupeKey: 'illegal-public-vessel',
    },
    t3Ms
  );

  // 4. Non-alert internal event (`source_down`)
  await emitEvent(
    db,
    {
      kind: 'source_down',
      subject_kind: 'agent',
      subject_id: 'traffic',
      payload: {
        company_id: null,
        source_id: 'example-source',
      },
      dedupeKey: 'non-alert-source-down',
    },
    t3Ms
  );

  return { db, sidA, sidB, sidBC, expiredSidA, t1Iso, t2Iso, t3Iso, nowMs };
}

function makeCtx(
  db: ReturnType<typeof createD1> | undefined,
  query = '',
  sid?: string
): PagesContext {
  return {
    request: new Request(`${ORIGIN}/api/v1/desktop/alerts${query}`, {
      method: 'GET',
      headers: sid ? { Cookie: `caelus_sid=${sid}` } : {},
    }),
    env: db ? { DB: db } : {},
    params: {},
  };
}

describe('C2.3 — GET /api/v1/desktop/alerts (Scoped Desktop Alert Source)', () => {
  it('returns 401 with zero alerts when unauthenticated, expired, forged, or DB is missing (query params never grant access)', async () => {
    const { db, expiredSidA, nowMs } = await seedTwoCompaniesFixture();

    const cases: Array<{ label: string; ctx: PagesContext }> = [
      { label: 'no DB binding', ctx: makeCtx(undefined, '?company_id=company-a') },
      { label: 'no cookie', ctx: makeCtx(db) },
      { label: 'spoofed query params without cookie', ctx: makeCtx(db, '?company_id=company-a&userKey=company-a') },
      { label: 'forged cookie', ctx: makeCtx(db, '?company_id=company-a', 'forged_cookie_value_not_in_d1_sessions_99999') },
      { label: 'expired cookie', ctx: makeCtx(db, '?company_id=company-a', expiredSidA) },
    ];

    const results = await Promise.all(
      cases.map(async (c) => {
        const res = await onRequestGet(c.ctx, { nowFn: () => nowMs });
        const text = await res.text();
        return { label: c.label, res, text };
      })
    );

    for (const { label, res, text } of results) {
      expect(res.status, label).toBe(401);
      expect(res.headers.get('Cache-Control'), label).toBe('no-store');
      expect(res.headers.get('Vary'), label).toBe('Cookie');
      expect(res.headers.get('X-Content-Type-Options'), label).toBe('nosniff');
      expect(text, label).not.toContain('9811000');
      expect(text, label).not.toContain('9700001');
      const body = JSON.parse(text) as AlertsResponseBody;
      expect(body).toEqual({ ok: false, error: 'AUTH_REQUIRED' });
    }
  });

  it('strictly isolates Company B from Company A (with and without ?company_id=company-a), sanitizes IMOs, and fails closed on legacy/malformed rows', async () => {
    const { db, sidB, sidA, sidBC, nowMs } = await seedTwoCompaniesFixture();

    // 1. Company B without ?company_id: sees ONLY Company B's alert + public alert, NEVER Company A or 9811000
    const compBRes = await onRequestGet(makeCtx(db, '', sidB), { nowFn: () => nowMs });
    expect(compBRes.status).toBe(200);
    expect(compBRes.headers.get('Cache-Control')).toBe('no-store');
    expect(compBRes.headers.get('Vary')).toBe('Cookie');
    expect(compBRes.headers.get('X-Content-Type-Options')).toBe('nosniff');

    const compBText = await compBRes.text();
    expect(compBText).toContain('9700001');
    expect(compBText).not.toContain('9811000');
    expect(compBText).not.toContain('company-a');
    expect(compBText).not.toContain('company-c');
    expect(compBText).not.toContain('LEGACY_NO_COMPANY_ID');
    expect(compBText).not.toContain('MALFORMED_COMPANY_ID');
    expect(compBText).not.toContain('illegal_public_vessel');
    expect(compBText).not.toContain('source_down');

    const compBJson = JSON.parse(compBText) as AlertsResponseBody;
    expect(compBJson.ok).toBe(true);
    expect(compBJson.count).toBe(2);
    expect(compBJson.company_ids_count).toBe(1);
    expect(compBJson.source_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(compBJson.fetched_at_utc).toBe('2026-12-25T12:00:00.000Z');
    expect(compBJson.cursor_utc).toBe('2026-12-25T11:00:00.000Z');

    const bCompanyAlert = compBJson.alerts?.find((a) => a.payload.company_id === 'company-b');
    expect(bCompanyAlert).toBeDefined();
    expect(bCompanyAlert?.payload.affected_company_ships).toEqual(['9700001']);
    expect(bCompanyAlert?.payload.task06_decisions).toEqual([
      { imo: '9700001', verdict: 'NOT_ALLOWED', violated_rule_ids: ['WEATHER_WAVE_LIMIT'] },
    ]);

    const bPublicAlert = compBJson.alerts?.find((a) => a.payload.company_id === null);
    expect(bPublicAlert).toBeDefined();
    expect(bPublicAlert?.subject_id).toBe('istanbul');
    expect(bPublicAlert?.payload.affected_company_ships).toEqual([]);
    expect(bPublicAlert?.payload.task06_decisions).toEqual([]);

    // 2. Company B attempting to widen scope via ?company_id=company-a: NEVER sees Company A or 9811000
    const compBSpoofRes = await onRequestGet(makeCtx(db, '?company_id=company-a', sidB), {
      nowFn: () => nowMs,
    });
    expect(compBSpoofRes.status).toBe(200);
    const compBSpoofText = await compBSpoofRes.text();
    expect(compBSpoofText).not.toContain('9811000');
    expect(compBSpoofText).not.toContain('company-a');
    const compBSpoofJson = JSON.parse(compBSpoofText) as AlertsResponseBody;
    expect(compBSpoofJson.company_ids_count).toBe(0);
    expect(compBSpoofJson.alerts?.every((a) => a.payload.company_id === null)).toBe(true);

    // 3. Multi-company user (member of company-b + company-c) narrowing via ?company_id=company-b
    const multiAll = (await (await onRequestGet(makeCtx(db, '', sidBC), { nowFn: () => nowMs })).json()) as AlertsResponseBody;
    expect(multiAll.company_ids_count).toBe(2);
    expect(multiAll.alerts?.map((a) => a.payload.company_id).sort((x, y) => String(x).localeCompare(String(y)))).toEqual([
      'company-b',
      'company-c',
      null,
    ]);

    const multiNarrow = (await (
      await onRequestGet(makeCtx(db, '?company_id=company-b', sidBC), { nowFn: () => nowMs })
    ).json()) as AlertsResponseBody;
    expect(multiNarrow.company_ids_count).toBe(1);
    expect(JSON.stringify(multiNarrow)).not.toContain('company-c');
    expect(JSON.stringify(multiNarrow)).not.toContain('9600002');
    expect(JSON.stringify(multiNarrow)).not.toContain('9811000');

    // 4. Company A sees Company A's IMO 9811000 and NEVER Company B's IMO 9700001
    const compAText = await (await onRequestGet(makeCtx(db, '', sidA), { nowFn: () => nowMs })).text();
    expect(compAText).toContain('9811000');
    expect(compAText).not.toContain('9700001');
    expect(compAText).not.toContain('company-b');
  });

  it('filters cleanly with since_utc cursor, honors limit, and rejects invalid since_utc with 400', async () => {
    const { db, sidBC, t1Iso, t2Iso, t3Iso, nowMs } = await seedTwoCompaniesFixture();

    // Since T1 -> returns T2 (company-b) and T3 (company-c), excludes T1 (istanbul)
    const afterT1Res = await onRequestGet(
      makeCtx(db, `?since_utc=${encodeURIComponent(t1Iso)}`, sidBC),
      { nowFn: () => nowMs }
    );
    expect(afterT1Res.status).toBe(200);
    const afterT1 = (await afterT1Res.json()) as AlertsResponseBody;
    expect(afterT1.count).toBe(2);
    expect(afterT1.alerts?.every((a) => a.created_utc > t1Iso)).toBe(true);
    expect(afterT1.cursor_utc).toBe(t3Iso);

    // Since T2 -> returns only T3 (company-c)
    const afterT2Res = await onRequestGet(
      makeCtx(db, `?since_utc=${encodeURIComponent(t2Iso)}`, sidBC),
      { nowFn: () => nowMs }
    );
    const afterT2 = (await afterT2Res.json()) as AlertsResponseBody;
    expect(afterT2.count).toBe(1);
    expect(afterT2.alerts?.[0]?.payload.company_id).toBe('company-c');

    // Polling again with returned cursor_utc yields 0 alerts and preserves cursor_utc
    const afterCursorRes = await onRequestGet(
      makeCtx(db, `?since_utc=${encodeURIComponent(afterT2.cursor_utc!)}`, sidBC),
      { nowFn: () => nowMs }
    );
    const afterCursor = (await afterCursorRes.json()) as AlertsResponseBody;
    expect(afterCursor.count).toBe(0);
    expect(afterCursor.alerts).toEqual([]);
    expect(afterCursor.cursor_utc).toBe(t3Iso);
    expect(afterCursor.source_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(afterCursor.source_sha256).not.toBe(afterT2.source_sha256);

    // Limit parameter bounds result count
    const limited = (await (
      await onRequestGet(makeCtx(db, '?limit=1', sidBC), { nowFn: () => nowMs })
    ).json()) as AlertsResponseBody;
    expect(limited.count).toBe(1);

    // Invalid since_utc values fail with 400
    const badInputs = ['not-a-timestamp', '2026-02-30T00:00:00Z', '12345', '2026-12-25', ''];
    const badResults = await Promise.all(
      badInputs.map(async (bad) => {
        const res = await onRequestGet(
          makeCtx(db, `?since_utc=${encodeURIComponent(bad)}`, sidBC),
          { nowFn: () => nowMs }
        );
        const body = (await res.json()) as AlertsResponseBody;
        return { bad, res, body };
      })
    );
    for (const { bad, res: badRes, body } of badResults) {
      expect(badRes.status, `since_utc=${bad}`).toBe(400);
      expect(badRes.headers.get('Vary')).toBe('Cookie');
      expect(badRes.headers.get('Cache-Control')).toBe('no-store');
      expect(body).toEqual({
        ok: false,
        error: 'INVALID_SINCE_UTC',
      });
    }
  });

  it('is wired into deploy/cloudflare/worker-app.ts for GET/HEAD and rejects POST with 405', async () => {
    const env = { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };
    const ctx = { waitUntil: () => undefined };

    const getRes = await worker.fetch(
      new Request(`${ORIGIN}/api/v1/desktop/alerts`, { method: 'GET' }),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get('Vary')).toBe('Cookie');
    expect(getRes.headers.get('Cache-Control')).toBe('no-store');

    const postRes = await worker.fetch(
      new Request(`${ORIGIN}/api/v1/desktop/alerts`, { method: 'POST' }),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(postRes.status).toBe(405);
  });
});
