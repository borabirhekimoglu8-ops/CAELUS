// Schema from db/d1/0005_sea_memory_agents.sql, the only source of D1 schema (Prompt 18.3).
// The migration runner (functions/api/_d1_migrate.ts) applies it; this module creates no tables itself.
import { ensureD1Schema, migrationSql } from '../../_d1_migrate';
import type { D1DatabaseLike } from '../../_shared';

export const SEA_MEMORY_SCHEMA_SQL = migrationSql('0005_sea_memory_agents.sql');

export function seaMemorySchemaStatements(sql: string = SEA_MEMORY_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies the numbered migrations in db/d1/ (functions/api/_d1_migrate.ts). */
export async function ensureSeaMemorySchema(db: D1DatabaseLike | undefined): Promise<void> {
  await ensureD1Schema(db);
}
