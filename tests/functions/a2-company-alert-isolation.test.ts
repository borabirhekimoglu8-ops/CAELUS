// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import { createSession, sha256Hex } from '../../functions/api/v1/company/_auth';
import { emitEvent, listRecentEvents, writeFact } from '../../functions/api/v1/agents/_sea_memory';
import { watchAgent } from '../../functions/api/v1/agents/watch';
import {
  clearMorningBriefCacheForTests,
  onRequestGet,
  onRequestPost,
} from '../../functions/api/v1/core/morning-brief';
import { createD1 } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

interface SeededFixture {
  db: ReturnType<typeof createD1>;
  nowMs: number;
  nowIso: string;
  sidA: string;
  sidB: string;
  expiredSidA: string;
}

async function seedTwoCompaniesAtPiraeus(): Promise<SeededFixture> {
  const db = createD1();
  await ensureD1Schema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Seed two distinct maritime companies (Company A & Company B) with users and memberships
  db.raw
    .prepare(
      `INSERT INTO users (id, email, display_name, pw_hash, pw_salt, pw_iter, created_at)
       VALUES
         ('user_a', 'ops@company-a.test', 'Company A Ops', 'hash_a', 'salt_a', 1, ?),
         ('user_b', 'ops@company-b.test', 'Company B Ops', 'hash_b', 'salt_b', 1, ?)`
    )
    .run(nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO companies (id, legal_name, home_port_unlocode, country_iso2, created_by, created_at, updated_at)
       VALUES
         ('company_a', 'Alpha Aegean Shipping', 'GRPIR', 'GR', 'user_a', ?, ?),
         ('company_b', 'Beta Levant Lines', 'GRPIR', 'GR', 'user_b', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO memberships (company_id, user_id, role, created_at)
       VALUES
         ('company_a', 'user_a', 'owner', ?),
         ('company_b', 'user_b', 'owner', ?)`
    )
    .run(nowIso, nowIso);

  // Seed Company A (IMO 9811000) and Company B (IMO 9700001) vessels near port:GRPIR
  db.raw
    .prepare(
      `INSERT INTO ships (id, company_id, imo, name, flag_iso2, ship_type, loa_m, beam_m, draft_m, field_sources, created_by, created_at, updated_at)
       VALUES
         ('ship_a1', 'company_a', '9811000', 'MV ALPHA PIRAEUS', 'GR', 'general_cargo', 112, 16, 5.2, '{}', 'user_a', ?, ?),
         ('ship_b1', 'company_b', '9700001', 'MV BETA LEVANT', 'GR', 'general_cargo', 118, 17, 5.4, '{}', 'user_b', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso);

  // Seed real authenticated session cookies in D1 (`sessions`)
  const sidA = await createSession(db, 'user_a');
  const sidB = await createSession(db, 'user_b');

  // Seed an expired session for Company A to verify expired cookies never grant access
  const expiredSidA = 'expired_session_token_for_company_a_1234567890';
  const expiredAt = new Date(nowMs - 60_000).toISOString();
  db.raw
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(await sha256Hex(expiredSidA), 'user_a', expiredAt, nowIso);

  // Seed fresh gale marine_weather fact at port:GRPIR (wave_height_m: 4.8, wind_kn: 38)
  await writeFact(
    db,
    {
      subject_kind: 'port',
      subject_id: 'GRPIR',
      predicate: 'marine_weather',
      value: {
        wave_height_m: 4.8,
        wind_kn: 38,
        wind_dir_deg: 20,
      },
      source_id: 'open-meteo-marine-forecast',
      source_url: 'https://marine-api.open-meteo.com/v1/marine?lat=37.94&lon=23.64',
      observed_utc: nowIso,
      ttl_s: 3600,
      confidence: 0.85,
      agent_id: 'sea-weather',
    },
    nowMs
  );

  // Seed a public strait_queue fact (no company vessels) to verify public alerts remain readable
  await writeFact(
    db,
    {
      subject_kind: 'strait',
      subject_id: 'istanbul',
      predicate: 'strait_queue',
      value: {
        strait_name: 'İstanbul Boğazı (Bosporus)',
        queue_total: 52,
        in_transit: 18,
      },
      source_id: 'openwaters-ais',
      source_url: 'https://openwaters.io/api/ais/istanbul',
      observed_utc: nowIso,
      ttl_s: 1800,
      confidence: 0.85,
      agent_id: 'traffic',
    },
    nowMs
  );

  return { db, nowMs, nowIso, sidA, sidB, expiredSidA };
}

function makeGetCtx(
  db: ReturnType<typeof createD1>,
  query = '',
  sid?: string
): PagesContext {
  return {
    request: new Request(`${ORIGIN}/api/v1/core/morning-brief${query}`, {
      method: 'GET',
      headers: sid ? { Cookie: `caelus_sid=${sid}` } : {},
    }),
    env: { DB: db },
    params: {},
  };
}

function makePostCtx(
  db: ReturnType<typeof createD1>,
  body: Record<string, unknown>,
  sid?: string
): PagesContext {
  return {
    request: new Request(`${ORIGIN}/api/v1/core/morning-brief`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(sid ? { Cookie: `caelus_sid=${sid}` } : {}),
      },
      body: JSON.stringify(body),
    }),
    env: { DB: db },
    params: {},
  };
}

afterEach(() => {
  clearMorningBriefCacheForTests();
});

describe('Paket M (A2) — Cross-Company Watch Alert Isolation', () => {
  it('emits strictly company-scoped watch_alert rows and isolates GET/POST morning-brief across Company A, Company B, unauthenticated, and spoofing attempts', async () => {
    const { db, nowMs, sidA, sidB, expiredSidA } = await seedTwoCompaniesAtPiraeus();

    const report = await watchAgent.run(
      { env: { DB: db }, db, nowFn: () => nowMs },
      {
        kind: 'event',
        batchKeys: [
          { subject_kind: 'port', subject_id: 'GRPIR', predicate: 'marine_weather' },
          { subject_kind: 'strait', subject_id: 'istanbul', predicate: 'strait_queue' },
        ],
      }
    );
    expect(report.status).toBe('ok');
    expect(report.events_emitted).toBe(3); // company_a GRPIR + company_b GRPIR + public istanbul

    // 1. Verify raw D1 events table NEVER mixes Company A and Company B in the same row
    const grpirEvents = await listRecentEvents(db, {
      kind: 'watch_alert',
      subject_kind: 'port',
      subject_id: 'GRPIR',
    });
    expect(grpirEvents).toHaveLength(2);
    const byCompany = new Map<string, Record<string, unknown>>();
    for (const ev of grpirEvents) {
      const payload = JSON.parse(ev.payload_json) as Record<string, unknown>;
      expect(typeof payload.company_id).toBe('string');
      byCompany.set(String(payload.company_id), payload);
    }
    expect(Array.from(byCompany.keys()).sort()).toEqual(['company_a', 'company_b']);
    expect(byCompany.get('company_a')?.affected_company_ships).toEqual(['9811000']);
    expect(JSON.stringify(byCompany.get('company_a'))).not.toContain('9700001');
    expect(byCompany.get('company_b')?.affected_company_ships).toEqual(['9700001']);
    expect(JSON.stringify(byCompany.get('company_b'))).not.toContain('9811000');

    // Public strait alert carries company_id: null and zero company IMOs
    const straitEvents = await listRecentEvents(db, {
      kind: 'watch_alert',
      subject_kind: 'strait',
      subject_id: 'istanbul',
    });
    expect(straitEvents).toHaveLength(1);
    const straitPayload = JSON.parse(straitEvents[0].payload_json) as Record<string, unknown>;
    expect(straitPayload.company_id).toBeNull();
    expect(straitEvents[0].payload_json).not.toContain('9811000');
    expect(straitEvents[0].payload_json).not.toContain('9700001');

    // 2. Unauthenticated GET: ZERO occurrences of 9811000 or 9700001; still sees public strait alert
    const unauthRes = await onRequestGet(makeGetCtx(db, '?locale=en&role=fleet_manager'));
    expect(unauthRes.status).toBe(200);
    const unauthText = await unauthRes.text();
    expect(unauthText).not.toContain('9811000');
    expect(unauthText).not.toContain('9700001');
    expect(unauthText).not.toContain('company_a');
    expect(unauthText).not.toContain('company_b');
    const unauthJson = JSON.parse(unauthText) as {
      watch_alerts: Array<{ subjectId: string; payload: { company_id: string | null } }>;
    };
    expect(unauthJson.watch_alerts.map((a) => a.subjectId)).toEqual(['istanbul']);
    expect(unauthJson.watch_alerts[0].payload.company_id).toBeNull();

    // 3. Authenticated Company B GET: returns 9700001 and ZERO occurrences of Company A's 9811000
    const compBRes = await onRequestGet(makeGetCtx(db, '?locale=en&role=fleet_manager', sidB));
    expect(compBRes.status).toBe(200);
    const compBText = await compBRes.text();
    expect(compBText).toContain('9700001');
    expect(compBText).not.toContain('9811000');
    expect(compBText).not.toContain('company_a');
    expect(compBText).not.toContain('MV ALPHA PIRAEUS');
    const compBJson = JSON.parse(compBText) as {
      watch_alerts: Array<{
        subjectId: string;
        payload: {
          company_id: string | null;
          affected_company_ships?: string[];
          task06_decisions?: Array<{ imo: string }>;
        };
      }>;
    };
    const compBPortAlert = compBJson.watch_alerts.find((a) => a.subjectId === 'GRPIR');
    expect(compBPortAlert).toBeDefined();
    expect(compBPortAlert?.payload.company_id).toBe('company_b');
    expect(compBPortAlert?.payload.affected_company_ships).toEqual(['9700001']);
    expect(compBPortAlert?.payload.task06_decisions?.map((d) => d.imo)).toEqual(['9700001']);

    // 4. Authenticated Company A GET: returns 9811000 and ZERO occurrences of Company B's 9700001
    const compARes = await onRequestGet(makeGetCtx(db, '?locale=en&role=fleet_manager', sidA));
    expect(compARes.status).toBe(200);
    const compAText = await compARes.text();
    expect(compAText).toContain('9811000');
    expect(compAText).not.toContain('9700001');
    expect(compAText).not.toContain('company_b');
    expect(compAText).not.toContain('MV BETA LEVANT');
    const compAJson = JSON.parse(compAText) as {
      watch_alerts: Array<{
        subjectId: string;
        payload: {
          company_id: string | null;
          affected_company_ships?: string[];
          task06_decisions?: Array<{ imo: string }>;
        };
      }>;
    };
    const compAPortAlert = compAJson.watch_alerts.find((a) => a.subjectId === 'GRPIR');
    expect(compAPortAlert).toBeDefined();
    expect(compAPortAlert?.payload.company_id).toBe('company_a');
    expect(compAPortAlert?.payload.affected_company_ships).toEqual(['9811000']);
    expect(compAPortAlert?.payload.task06_decisions?.map((d) => d.imo)).toEqual(['9811000']);

    // 5. Spoofing query parameters without Company A's valid session cookie NEVER leaks 9811000
    const spoofQueries = [
      '?company_id=company_a',
      '?userKey=company_a',
      '?company_id=company_a&userKey=company_a',
    ];
    for (const q of spoofQueries) {
      const spoofUnauth = await (await onRequestGet(makeGetCtx(db, q))).text();
      expect(spoofUnauth).not.toContain('9811000');
      expect(spoofUnauth).not.toContain('9700001');

      const spoofForgedCookie = await (
        await onRequestGet(makeGetCtx(db, q, 'forged_cookie_value_not_in_d1_sessions_99999999'))
      ).text();
      expect(spoofForgedCookie).not.toContain('9811000');
      expect(spoofForgedCookie).not.toContain('9700001');

      const spoofExpiredCookie = await (
        await onRequestGet(makeGetCtx(db, q, expiredSidA))
      ).text();
      expect(spoofExpiredCookie).not.toContain('9811000');
      expect(spoofExpiredCookie).not.toContain('9700001');

      const spoofFromCompB = await (await onRequestGet(makeGetCtx(db, q, sidB))).text();
      expect(spoofFromCompB).not.toContain('9811000');
      expect(spoofFromCompB).not.toContain('company_a');
    }

    // 6. POST handler also enforces company alert isolation and brief cache namespace separation
    const postCompA = await onRequestPost(
      makePostCtx(
        db,
        {
          locale: 'en',
          role: 'fleet_manager',
          shipsAtSeaCount: 1,
          fleetCount: 1,
          alertCount: 1,
          topHeadlines: ['MV ALPHA PIRAEUS (IMO 9811000): gale warning'],
        },
        sidA
      )
    );
    const postCompAText = await postCompA.text();
    expect(postCompAText).toContain('9811000');
    expect(postCompAText).not.toContain('9700001');

    // Unauthenticated POST spoofing company_a / userKey=company_a leaks neither alerts nor Company A's cached brief
    const postSpoofUnauth = await (
      await onRequestPost(
        makePostCtx(db, {
          locale: 'en',
          role: 'fleet_manager',
          company_id: 'company_a',
          userKey: 'company_a',
          shipsAtSeaCount: 0,
          fleetCount: 0,
          alertCount: 0,
          topHeadlines: [],
        })
      )
    ).text();
    expect(postSpoofUnauth).not.toContain('9811000');
    expect(postSpoofUnauth).not.toContain('9700001');
    expect(postSpoofUnauth).not.toContain('MV ALPHA PIRAEUS');

    // Company B POST returns Company B's 9700001 and ZERO occurrences of Company A's 9811000
    const postCompB = await (
      await onRequestPost(
        makePostCtx(
          db,
          {
            locale: 'en',
            role: 'fleet_manager',
            shipsAtSeaCount: 1,
            fleetCount: 1,
            alertCount: 1,
            topHeadlines: ['Piraeus gale alert'],
          },
          sidB
        )
      )
    ).text();
    expect(postCompB).toContain('9700001');
    expect(postCompB).not.toContain('9811000');

    // Company B POST spoofing company_id=company_a leaks ZERO Company A IMOs
    const postCompBSpoof = await (
      await onRequestPost(
        makePostCtx(
          db,
          {
            locale: 'en',
            role: 'fleet_manager',
            company_id: 'company_a',
            userKey: 'company_a',
            shipsAtSeaCount: 1,
            fleetCount: 1,
            alertCount: 1,
            topHeadlines: [],
          },
          sidB
        )
      )
    ).text();
    expect(postCompBSpoof).not.toContain('9811000');
    expect(postCompBSpoof).not.toContain('company_a');
  });

  it('safely scrubs and filters legacy pre-existing D1 watch_alert rows lacking company_id (and vessel conflicts) on read', async () => {
    const { db, nowMs, nowIso, sidA, sidB } = await seedTwoCompaniesAtPiraeus();

    // Inject a legacy pre-fix watch_alert row directly into D1 `events` without `company_id`,
    // mixing both Company A (9811000) and Company B (9700001) in the same payload.
    await emitEvent(
      db,
      {
        kind: 'watch_alert',
        subject_kind: 'port',
        subject_id: 'GRPIR',
        payload: {
          severity: 'high',
          rule_ids: ['WEATHER_WAVE_LIMIT', 'WEATHER_WIND_LIMIT'],
          wave_height_m: 4.8,
          wave_limit_m: 3.5,
          wind_kn: 38,
          wind_limit_kn: 30,
          affected_company_ships: ['9811000', '9700001'],
          task06_decisions: [
            {
              imo: '9811000',
              verdict: 'NOT_ALLOWED',
              violated_rule_ids: ['WEATHER_WAVE_LIMIT'],
              summary_tr: 'MV ALPHA PIRAEUS dalga limiti aşıldı',
              summary_en: 'MV ALPHA PIRAEUS wave limit exceeded',
            },
            {
              imo: '9700001',
              verdict: 'NOT_ALLOWED',
              violated_rule_ids: ['WEATHER_WAVE_LIMIT'],
              summary_tr: 'MV BETA LEVANT dalga limiti aşıldı',
              summary_en: 'MV BETA LEVANT wave limit exceeded',
            },
          ],
          source_url: 'https://marine-api.open-meteo.com/v1/marine?lat=37.94&lon=23.64',
          observed_utc: nowIso,
          requires_z3_decision: true,
        },
        dedupeKey: `legacy-weather:GRPIR:${nowIso.slice(0, 13)}`,
      },
      nowMs
    );

    // Also inject a legacy vessel-scoped conflict event belonging to Company A's ship
    await emitEvent(
      db,
      {
        kind: 'conflict',
        subject_kind: 'vessel',
        subject_id: '9811000',
        payload: {
          predicate: 'vessel_identity',
          confidence: 0.45,
          independent_sources: 2,
          agreeing_sources: 1,
        },
        dedupeKey: `legacy-vessel-conflict:9811000:${nowIso.slice(0, 13)}`,
      },
      nowMs
    );

    // 1. Unauthenticated GET: receives scrubbed public weather alert with empty ship arrays, ZERO IMOs, ZERO vessel conflict
    const unauthText = await (await onRequestGet(makeGetCtx(db, '?locale=en'))).text();
    expect(unauthText).not.toContain('9811000');
    expect(unauthText).not.toContain('9700001');
    expect(unauthText).not.toContain('MV ALPHA PIRAEUS');
    expect(unauthText).not.toContain('MV BETA LEVANT');
    const unauthJson = JSON.parse(unauthText) as {
      watch_alerts: Array<{
        kind: string;
        subjectId: string;
        payload: {
          company_id: string | null;
          affected_company_ships?: string[];
          task06_decisions?: unknown[];
        };
      }>;
    };
    const unauthLegacy = unauthJson.watch_alerts.find((a) => a.subjectId === 'GRPIR');
    expect(unauthLegacy).toBeDefined();
    expect(unauthLegacy?.payload.company_id).toBeNull();
    expect(unauthLegacy?.payload.affected_company_ships).toEqual([]);
    expect(unauthLegacy?.payload.task06_decisions).toEqual([]);
    expect(unauthJson.watch_alerts.some((a) => a.kind === 'conflict')).toBe(false);

    // 2. Company B GET: sees ONLY 9700001 in legacy row; ZERO occurrences of 9811000 or Company A's vessel conflict
    const compBText = await (await onRequestGet(makeGetCtx(db, '?locale=en', sidB))).text();
    expect(compBText).toContain('9700001');
    expect(compBText).not.toContain('9811000');
    expect(compBText).not.toContain('MV ALPHA PIRAEUS');
    const compBJson = JSON.parse(compBText) as {
      watch_alerts: Array<{
        kind: string;
        subjectId: string;
        payload: {
          affected_company_ships?: string[];
          task06_decisions?: Array<{ imo: string }>;
        };
      }>;
    };
    const compBLegacy = compBJson.watch_alerts.find((a) => a.subjectId === 'GRPIR');
    expect(compBLegacy?.payload.affected_company_ships).toEqual(['9700001']);
    expect(compBLegacy?.payload.task06_decisions?.map((d) => d.imo)).toEqual(['9700001']);
    expect(compBJson.watch_alerts.some((a) => a.kind === 'conflict')).toBe(false);

    // 3. Company A GET: sees ONLY 9811000 in legacy row (plus its own vessel conflict); ZERO occurrences of 9700001
    const compAText = await (await onRequestGet(makeGetCtx(db, '?locale=en', sidA))).text();
    expect(compAText).toContain('9811000');
    expect(compAText).not.toContain('9700001');
    expect(compAText).not.toContain('MV BETA LEVANT');
    const compAJson = JSON.parse(compAText) as {
      watch_alerts: Array<{
        kind: string;
        subjectId: string;
        payload: {
          affected_company_ships?: string[];
          task06_decisions?: Array<{ imo: string }>;
        };
      }>;
    };
    const compALegacy = compAJson.watch_alerts.find((a) => a.subjectId === 'GRPIR');
    expect(compALegacy?.payload.affected_company_ships).toEqual(['9811000']);
    expect(compALegacy?.payload.task06_decisions?.map((d) => d.imo)).toEqual(['9811000']);
    expect(compAJson.watch_alerts.some((a) => a.kind === 'conflict' && a.subjectId === '9811000')).toBe(true);
  });

  it('keeps public marine_weather watch alerts company_id: null with empty ship arrays when no company fleets are registered', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    await writeFact(
      db,
      {
        subject_kind: 'port',
        subject_id: 'GRPIR',
        predicate: 'marine_weather',
        value: { wave_height_m: 4.8, wind_kn: 38 },
        source_id: 'open-meteo-marine-forecast',
        source_url: 'https://marine-api.open-meteo.com/v1/marine?lat=37.94&lon=23.64',
        observed_utc: nowIso,
        ttl_s: 3600,
        confidence: 0.85,
        agent_id: 'sea-weather',
      },
      nowMs
    );

    const report = await watchAgent.run(
      { env: { DB: db }, db, nowFn: () => nowMs },
      {
        kind: 'event',
        batchKeys: [{ subject_kind: 'port', subject_id: 'GRPIR', predicate: 'marine_weather' }],
      }
    );
    expect(report.status).toBe('ok');
    expect(report.events_emitted).toBe(1);

    const unauthRes = await onRequestGet(makeGetCtx(db, '?locale=en'));
    const data = (await unauthRes.json()) as {
      watch_alerts: Array<{
        subjectId: string;
        payload: {
          company_id: string | null;
          affected_company_ships: string[];
          task06_decisions: unknown[];
        };
      }>;
    };
    expect(data.watch_alerts).toHaveLength(1);
    expect(data.watch_alerts[0].subjectId).toBe('GRPIR');
    expect(data.watch_alerts[0].payload.company_id).toBeNull();
    expect(data.watch_alerts[0].payload.affected_company_ships).toEqual([]);
    expect(data.watch_alerts[0].payload.task06_decisions).toEqual([]);
  });
});
