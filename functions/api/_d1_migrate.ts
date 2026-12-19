// ---------------------------------------------------------------------------
// D1 migration runner (Prompt 18.3).
//
// The numbered files in db/d1/ are the only source of schema. They reach the Worker through
// functions/api/_d1_migrations.generated.ts (scripts/build-d1-migrations.mjs), and this runner
// applies the ones a database has not seen yet, in order, recording each in
// `caelus_d1_migrations`. Every statement is `IF NOT EXISTS`, so a database whose tables were
// created by the older per-module code (or by `wrangler d1 migrations apply`) is safe to run on.
// Modules no longer create tables themselves; they call ensureD1Schema(db).
// ---------------------------------------------------------------------------
import type { D1DatabaseLike } from './_shared';
import { D1_MIGRATIONS } from './_d1_migrations.generated';

export { D1_MIGRATIONS };

/** Splits a migration file into statements (comment lines dropped). */
export function migrationStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The text of one migration file, e.g. migrationSql('0001_company_ecosystem.sql'). */
export function migrationSql(name: string): string {
  const m = D1_MIGRATIONS.find((x) => x.name === name);
  if (!m) throw new Error(`Unknown D1 migration ${name}`);
  return m.sql;
}

const MIGRATIONS_TABLE =
  'CREATE TABLE IF NOT EXISTS caelus_d1_migrations (name TEXT PRIMARY KEY, applied_utc TEXT NOT NULL)';

const pending = new WeakMap<object, Promise<string[]>>();

async function runMigrations(db: D1DatabaseLike): Promise<string[]> {
  await db.prepare(MIGRATIONS_TABLE).run();
  const done = await db.prepare('SELECT name FROM caelus_d1_migrations').all<{ name: string }>();
  const seen = new Set((done.results ?? []).map((r) => r.name));
  const applied: string[] = [];
  for (const m of D1_MIGRATIONS) {
    if (seen.has(m.name)) continue;
    const stmts = migrationStatements(m.sql).map((s) => db.prepare(s));
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO caelus_d1_migrations (name, applied_utc) VALUES (?, ?)').bind(m.name, new Date().toISOString())
    );
    await db.batch(stmts);
    applied.push(m.name);
  }
  return applied;
}

/**
 * Brings `db` up to the latest migration once per isolate. Returns the names applied by this call
 * (empty when the database was already current). A failed run is retried on the next call.
 */
export async function ensureD1Schema(db: D1DatabaseLike | undefined): Promise<string[]> {
  if (!db) return [];
  const running = pending.get(db);
  if (running) {
    await running;
    return [];
  }
  const p = runMigrations(db);
  pending.set(db, p);
  try {
    return await p;
  } catch (err) {
    pending.delete(db);
    throw err;
  }
}
