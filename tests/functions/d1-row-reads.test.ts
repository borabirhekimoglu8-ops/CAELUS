import { describe, expect, it } from 'vitest';
import { getAgentDashboardSnapshot } from '../../functions/api/v1/agents/registry';
import { getNeuronsUsedToday } from '../../functions/api/v1/agents/_sea_memory';
import { recordStraitWatchCronTick } from '../../functions/api/v1/_strait_history_store';
import { createD1 } from '../helpers/d1Sqlite';

/** D1 bills every row a statement walks, so tables that grow with time must be read through an index. */
function watched() {
  const db = createD1();
  const seen: string[] = [];
  return { db, seen, spied: { ...db, prepare: (sql: string) => (seen.push(sql), db.prepare(sql)) } };
}

function scans(db: ReturnType<typeof createD1>, statements: string[], table: RegExp): string[] {
  return statements
    .filter((sql) => table.test(sql) && !/^\s*(CREATE|INSERT)/i.test(sql))
    .flatMap((sql) => (db.raw.prepare(`EXPLAIN QUERY PLAN ${sql.replace(/\?/g, "'[]'")}`).all() as Array<{ detail: string }>).map((r) => r.detail))
    .filter((d) => /^SCAN (?!j\b|\(|SUBQUERY)/.test(d));
}

describe('D1 row reads', () => {
  it('answers what the agents did today without walking every recorded run', async () => {
    const { db, seen, spied } = watched();
    const now = Date.parse('2026-12-26T09:00:00.000Z');
    await getAgentDashboardSnapshot(spied, now);
    const run = (id: string, agent: string, started: string, neurons: number) =>
      db.raw
        .prepare("INSERT INTO agent_runs (id, agent_id, started_utc, ended_utc, status, items_written, neurons_used) VALUES (?, ?, ?, ?, 'ok', 3, ?)")
        .run(id, agent, started, started, neurons);
    run('a', 'traffic', '2026-12-25T23:50:00.000Z', 5);
    run('b', 'traffic', '2026-12-26T08:00:00.000Z', 7);
    run('c', 'traffic', '2026-12-26T08:50:00.000Z', 11);
    run('d', 'sea-weather', '2026-12-24T08:05:00.000Z', 2);

    const snapshot = await getAgentDashboardSnapshot(spied, now);
    const traffic = snapshot.sea_agents.find((a) => a.id === 'traffic');
    expect(traffic).toMatchObject({ last_run_utc: '2026-12-26T08:50:00.000Z', runs_today: 2, items_written_today: 6, neurons_used_today: 18 });
    expect(snapshot.sea_agents.find((a) => a.id === 'sea-weather')).toMatchObject({ last_run_utc: '2026-12-24T08:05:00.000Z', runs_today: 0 });
    expect(await getNeuronsUsedToday(spied, undefined, now)).toBe(18);
    expect(seen.some((sql) => /agent_runs/.test(sql))).toBe(true);
    expect(scans(db, seen, /agent_runs/)).toEqual([]);
  });

  it('prunes old strait samples by key', async () => {
    const { db, seen, spied } = watched();
    await recordStraitWatchCronTick(
      { DB: spied },
      { nowMs: Date.parse('2026-12-26T09:00:00.000Z'), fetcher: async () => ({ fetched_at: '2026-12-26T09:00:00.000Z', straits: [] }) as never }
    );
    expect(seen.some((sql) => /DELETE FROM strait_trend_samples/.test(sql))).toBe(true);
    expect(scans(db, seen, /strait_trend_samples/)).toEqual([]);
  });
});
