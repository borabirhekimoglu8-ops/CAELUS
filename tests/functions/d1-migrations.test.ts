import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { D1_MIGRATIONS, ensureD1Schema, migrationStatements } from '../../functions/api/_d1_migrate';
import type { D1DatabaseLike } from '../../functions/api/_shared';
import { createD1 } from '../helpers/d1Sqlite';

const ROOT = resolve(__dirname, '../..');
const MIGRATION_DIR = join(ROOT, 'db', 'd1');

function tablesIn(db: ReturnType<typeof createD1>): string[] {
  return (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
}

/** Same database, new object identity: a fresh Worker isolate looking at an existing D1. */
function sameDatabase(db: D1DatabaseLike): D1DatabaseLike {
  return { prepare: (sql) => db.prepare(sql), batch: (s) => db.batch(s) };
}

describe('Prompt 18.3: numbered D1 migrations are the only source of schema', () => {
  it('bundles exactly the numbered files in db/d1/, in order', () => {
    const files = readdirSync(MIGRATION_DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    expect(D1_MIGRATIONS.map((m) => m.name)).toEqual(files);
    for (const m of D1_MIGRATIONS) {
      expect(m.sql).toBe(readFileSync(join(MIGRATION_DIR, m.name), 'utf8').replace(/\r\n/g, '\n'));
    }
    expect(() => execFileSync('node', ['scripts/build-d1-migrations.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' })).not.toThrow();
  });

  it('applies every migration to an empty database and creates every table they declare', async () => {
    const db = createD1();
    const applied = await ensureD1Schema(db);
    expect(applied).toEqual(D1_MIGRATIONS.map((m) => m.name));
    const declared = new Set<string>(['caelus_d1_migrations']);
    for (const m of D1_MIGRATIONS) {
      for (const stmt of migrationStatements(m.sql)) {
        const t = /^CREATE TABLE IF NOT EXISTS\s+([a-z0-9_]+)/i.exec(stmt)?.[1];
        if (t) declared.add(t);
      }
    }
    expect(tablesIn(db)).toEqual([...declared].sort());
    for (const t of ['paid_api_usage', 'auth_attempts', 'users', 'facts', 'strait_trend_samples', 'desktop_sync_packets']) {
      expect(tablesIn(db)).toContain(t);
    }
  });

  it('applies nothing twice: a new isolate on a migrated database finds every file recorded', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    expect(await ensureD1Schema(sameDatabase(db))).toEqual([]);
    const recorded = db.raw.prepare('SELECT COUNT(*) AS n FROM caelus_d1_migrations').get() as { n: number };
    expect(recorded.n).toBe(D1_MIGRATIONS.length);
  });

  it('upgrades a live database whose tables the old per-module code created', async () => {
    const db = createD1();
    // What production looks like before this change: tables exist, nothing recorded.
    for (const m of D1_MIGRATIONS.slice(0, 9)) db.raw.exec(migrationStatements(m.sql).join(';\n') + ';');
    db.raw.exec('CREATE TABLE IF NOT EXISTS paid_api_usage (day TEXT NOT NULL, kind TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind))');
    db.raw.exec("INSERT INTO paid_api_usage (day, kind, calls) VALUES ('2026-12-18', 'chat', 12)");
    const applied = await ensureD1Schema(db);
    expect(applied).toHaveLength(D1_MIGRATIONS.length);
    // Existing rows survive.
    expect((db.raw.prepare("SELECT calls FROM paid_api_usage WHERE kind = 'chat'").get() as { calls: number }).calls).toBe(12);
  });

  it('no Worker module creates tables on its own any more', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, name.name);
        if (name.isDirectory()) walk(full);
        else if (name.name.endsWith('.ts') && !/_d1_migrat(e|ions\.generated)\.ts$/.test(name.name)) {
          if (/CREATE TABLE/i.test(readFileSync(full, 'utf8'))) offenders.push(full.slice(ROOT.length + 1));
        }
      }
    };
    walk(join(ROOT, 'functions'));
    walk(join(ROOT, 'deploy', 'cloudflare'));
    expect(offenders).toEqual([]);
  });
});
