// Schema from db/d1/0002_port_entities_evidence.sql, the only source of D1 schema (Prompt 18.3).
// The migration runner (functions/api/_d1_migrate.ts) applies it; this module creates no tables itself.
import { ensureD1Schema, migrationSql } from '../../_d1_migrate';
import type { D1DatabaseLike } from '../../_shared';

export const ENTITIES_EVIDENCE_SCHEMA_SQL = migrationSql('0002_port_entities_evidence.sql');

export function entitiesSchemaStatements(sql: string = ENTITIES_EVIDENCE_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies the numbered migrations in db/d1/ (functions/api/_d1_migrate.ts). */
export async function ensureEntitiesSchema(db: D1DatabaseLike | undefined): Promise<void> {
  await ensureD1Schema(db);
}
