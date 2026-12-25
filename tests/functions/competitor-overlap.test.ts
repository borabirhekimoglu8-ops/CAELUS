// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import { CompetitorOverlapReplySchema } from '../../src/contracts/companyApi';
import {
  computeCompetitorOverlap,
  isoWeekKeyUtc,
  normalizeShipTypeGroup,
} from '../../src/domain/company/competitorOverlap';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

function client(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, path: string, body?: unknown) => {
    const req = new Request(ORIGIN + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = (await handleCompanyApi(req, env as never, path.split('?')[0]))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
}

function isoDaysAgo(nowMs: number, daysAgo: number, extraHours = 0): string {
  // Anchor to 12:00 UTC of the current UTC day so positive extraHours (+1..+3 h) never wrap
  // across Sunday 23:59 -> Monday 00:00 UTC into the next ISO week (which previously broke this
  // test between 22:00 and 23:59 UTC on Wednesdays and Fridays).
  const d = new Date(nowMs);
  const utcDayNoon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0);
  return new Date(utcDayNoon - daysAgo * 86_400_000 + extraHours * 3_600_000).toISOString();
}

describe('competitor overlap score (prompt 26.4 / 22.2 & 22.K2)', () => {
  it('computes overlap %, shared cells, TR reason string and excludes nearby-office-only companies (22.K2)', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    const env = { DB: db, SHIP_PHOTOS: createKv() };

    const ownerX = client(env);
    const ownerY = client(env);
    const ownerZ = client(env);
    const outsider = client(env);

    await ownerX('POST', '/api/v1/auth/register', {
      email: 'x@example.dev',
      password: 'strong password one',
      display_name: 'Owner X',
    });
    const cX = await ownerX('POST', '/api/v1/companies', {
      legal_name: 'Marmara Ro-Ro A.Ş.',
      city: 'İstanbul',
      address: 'Karaköy Rıhtım Cd. No 10',
      home_port_unlocode: 'TRIST',
    });
    const cidX = (cX.body.company as { id: string }).id;
    await ownerX('POST', `/api/v1/companies/${cidX}/ships`, {
      imo: '9074729',
      mmsi: '271000101',
      name: 'MARMARA LINE 1',
      ship_type: 'Ro-Ro Cargo',
    });

    await ownerY('POST', '/api/v1/auth/register', {
      email: 'y@example.dev',
      password: 'strong password two',
      display_name: 'Owner Y',
    });
    const cY = await ownerY('POST', '/api/v1/companies', {
      legal_name: 'Ege Feribot İşletmesi',
      city: 'İzmir',
      home_port_unlocode: 'TRIZM',
    });
    const cidY = (cY.body.company as { id: string }).id;
    await ownerY('POST', `/api/v1/companies/${cidY}/ships`, {
      imo: '9123453',
      mmsi: '271000202',
      name: 'EGE EXPRESS',
      ship_type: 'Ro-Ro Passenger',
    });

    // 22.K2: Company Z shares the exact same office city, address, and home_port_unlocode,
    // plus even a ship whose name starts with Company X's brand, yet never shares a (port x type x week) cell.
    await ownerZ('POST', '/api/v1/auth/register', {
      email: 'z@example.dev',
      password: 'strong password three',
      display_name: 'Owner Z',
    });
    const cZ = await ownerZ('POST', '/api/v1/companies', {
      legal_name: 'Karaköy Komşu Denizcilik',
      city: 'İstanbul',
      address: 'Karaköy Rıhtım Cd. No 10',
      home_port_unlocode: 'TRIST',
    });
    const cidZ = (cZ.body.company as { id: string }).id;
    await ownerZ('POST', `/api/v1/companies/${cidZ}/ships`, {
      imo: '9234563',
      mmsi: '271000303',
      name: 'MARMARA LINE NEIGHBOUR',
      ship_type: 'Chemical Tanker',
    });
    await ownerZ('POST', `/api/v1/companies/${cidZ}/ships`, {
      imo: '9345673',
      mmsi: '271000304',
      name: 'MARMARA OTHER PORT',
      ship_type: 'Ro-Ro Cargo',
    });

    // Seed coverage >= 90 days ago so the full 90-day window is active (early === false).
    const nowMs = Date.now();
    const firstDay = new Date(nowMs - 95 * 86_400_000).toISOString().slice(0, 10);
    await db
      .prepare('INSERT INTO ais_history_coverage (source, day_utc, points, ships) VALUES (?, ?, ?, ?)')
      .bind('openwaters', firstDay, 1200, 40)
      .run();

    const insertCall = async (
      mmsi: string,
      imo: string | null,
      shipType: number | null,
      unlocode: string,
      daysAgo: number,
      extraHours = 0
    ) => {
      await db
        .prepare(
          `INSERT INTO ais_port_calls (mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source)
           VALUES (?, ?, ?, ?, ?, NULL, 'openwaters')`
        )
        .bind(mmsi, imo, shipType, unlocode, isoDaysAgo(nowMs, daysAgo, extraHours))
        .run();
    };

    // 3 shared ports across distinct weeks: TRIST (6 weeks), TRIZM (5 weeks), TRBND (3 weeks) = 14 shared weeks.
    const tristWeeks = [3, 10, 17, 24, 31, 38];
    const trizmWeeks = [4, 11, 18, 25, 32];
    const trbndWeeks = [5, 12, 19];

    for (const d of tristWeeks) {
      await insertCall('271000101', '9074729', 60, 'TRIST', d, 0);
      await insertCall('271000202', '9123453', 60, 'TRIST', d, 2);
    }
    for (const d of trizmWeeks) {
      await insertCall('271000101', '9074729', 60, 'TRIZM', d, 0);
      await insertCall('271000202', '9123453', 60, 'TRIZM', d, 1);
    }
    for (const d of trbndWeeks) {
      await insertCall('271000101', '9074729', 60, 'TRBND', d, 0);
      await insertCall('271000202', '9123453', 60, 'TRBND', d, 3);
    }
    // Two unmatched calls of Company X (total = 16 calls -> 14/16 = 87.5% overlap).
    await insertCall('271000101', '9074729', 60, 'TRTEK', 6, 0);
    await insertCall('271000101', '9074729', 60, 'TRTEK', 13, 0);

    // Company Z calls TRIST in the same week as a Chemical Tanker (different type group)
    // and calls GRPIR as a Ro-Ro (different port). Neither shares a (port x type x week) cell with X!
    await insertCall('271000303', '9234563', 80, 'TRIST', 3, 1);
    await insertCall('271000304', '9345673', 60, 'GRPIR', 3, 1);

    const res = await ownerX('GET', `/api/v1/companies/${cidX}/competitors/overlap?locale=tr`);
    expect(res.status).toBe(200);
    const parsed = CompetitorOverlapReplySchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data.early).toBe(false);
    expect(parsed.data.windowDays).toBe(90);
    expect(parsed.data.totalCompanyCalls).toBe(16);
    expect(parsed.data.competitors).toHaveLength(1);

    const rival = parsed.data.competitors[0];
    expect(rival.companyId).toBe(cidY);
    expect(rival.overlapPct).toBe(87.5);
    expect(rival.sharedCells).toBe(3);
    expect(rival.sharedPorts).toBe(3);
    expect(rival.sharedWeeks).toBe(14);
    expect(rival.reason).toBe('Aynı 3 limanda, Ro-Ro, son 90 günde 14 ortak hafta');

    // 22.K2 assertion: nearby-office-only company Z is NOT listed.
    expect(parsed.data.competitors.some((c) => c.companyId === cidZ)).toBe(false);

    // Outsider cannot read another company's overlap endpoint.
    await outsider('POST', '/api/v1/auth/register', {
      email: 'out@example.dev',
      password: 'outsider strong pass',
      display_name: 'Outsider',
    });
    expect((await outsider('GET', `/api/v1/companies/${cidX}/competitors/overlap`)).status).toBe(404);
  });

  it('marks score as early and reports the real N-day window when fewer than 90 days exist', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    const env = { DB: db, SHIP_PHOTOS: createKv() };

    const ownerX = client(env);
    const ownerY = client(env);

    await ownerX('POST', '/api/v1/auth/register', {
      email: 'early-x@example.dev',
      password: 'strong password one',
      display_name: 'Early X',
    });
    const cX = await ownerX('POST', '/api/v1/companies', { legal_name: 'Alpha Feribot' });
    const cidX = (cX.body.company as { id: string }).id;
    await ownerX('POST', `/api/v1/companies/${cidX}/ships`, {
      imo: '9074729',
      mmsi: '271000501',
      name: 'ALPHA 1',
      ship_type: 'Ro-Ro',
    });

    await ownerY('POST', '/api/v1/auth/register', {
      email: 'early-y@example.dev',
      password: 'strong password two',
      display_name: 'Early Y',
    });
    const cY = await ownerY('POST', '/api/v1/companies', { legal_name: 'Beta Feribot' });
    const cidY = (cY.body.company as { id: string }).id;
    await ownerY('POST', `/api/v1/companies/${cidY}/ships`, {
      imo: '9123453',
      mmsi: '271000502',
      name: 'BETA 1',
      ship_type: 'Ro-Ro',
    });

    const nowMs = Date.now();
    // Earliest record is 12 days ago -> windowDays = 12, early = true.
    await db
      .prepare(
        `INSERT INTO ais_port_calls (mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source)
         VALUES (?, ?, ?, ?, ?, NULL, 'openwaters')`
      )
      .bind('271000501', '9074729', 60, 'TRIST', isoDaysAgo(nowMs, 12, 0))
      .run();
    await db
      .prepare(
        `INSERT INTO ais_port_calls (mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source)
         VALUES (?, ?, ?, ?, ?, NULL, 'openwaters')`
      )
      .bind('271000502', '9123453', 60, 'TRIST', isoDaysAgo(nowMs, 12, 2))
      .run();

    const res = await ownerX('GET', `/api/v1/companies/${cidX}/competitors/overlap?locale=tr`);
    expect(res.status).toBe(200);
    const parsed = CompetitorOverlapReplySchema.parse(res.body);
    expect(parsed.early).toBe(true);
    expect(parsed.windowDays).toBe(12);
    expect(parsed.competitors).toHaveLength(1);
    expect(parsed.competitors[0].reason).toBe('Aynı 1 limanda, Ro-Ro, son 12 günde 1 ortak hafta');
  });

  it('normalizes ship types and ISO weeks deterministically in pure domain scoring', () => {
    expect(normalizeShipTypeGroup('High Speed Catamaran', 60)).toBe('hsc');
    expect(normalizeShipTypeGroup('Ro-Ro Passenger', 70)).toBe('roro');
    expect(normalizeShipTypeGroup(null, 80)).toBe('tanker');
    expect(normalizeShipTypeGroup(null, 70)).toBe('general_cargo');
    expect(isoWeekKeyUtc('2026-12-21T10:00:00Z')).toBe('2026-W52');

    const empty = computeCompetitorOverlap({
      companyId: 'cmp_a',
      locale: 'en',
      nowMs: Date.parse('2026-12-21T12:00:00Z'),
      earliestRecordedUtc: null,
      matchedCalls: [],
    });
    expect(empty.windowDays).toBe(0);
    expect(empty.early).toBe(true);
    expect(empty.competitors).toEqual([]);
  });

  it('matches calls by ISO week in UTC, not by how many hours lie between them', () => {
    const call = (companyId: string, arrivedUtc: string) => ({
      companyId,
      legalName: companyId,
      shortCode: null,
      unlocode: 'TRIST',
      arrivedUtc,
      companyShipType: 'Ro-Ro',
      aisShipType: null,
    });
    const overlap = (ours: string, theirs: string) =>
      computeCompetitorOverlap({
        companyId: 'ours',
        locale: 'en',
        nowMs: Date.parse('2026-12-23T12:00:00Z'),
        earliestRecordedUtc: '2026-09-01T00:00:00Z',
        matchedCalls: [call('ours', ours), call('rival', theirs)],
      }).competitors.map((c) => [c.companyId, c.overlapPct, c.sharedWeeks]);

    // Two hours apart on both lines; the new week starts on Monday 21 December at 00:00 UTC.
    expect(overlap('2026-12-20T23:00:00Z', '2026-12-21T01:00:00Z')).toEqual([]);
    expect(overlap('2026-12-21T01:00:00Z', '2026-12-21T03:00:00Z')).toEqual([['rival', 100, 1]]);
  });
});
