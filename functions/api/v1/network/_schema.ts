// Schema from db/d1/0006_caelus_ais_network.sql, the only source of D1 schema (Prompt 18.3).
// The migration runner (functions/api/_d1_migrate.ts) applies it; this module creates no tables itself.
import { ensureD1Schema, migrationSql } from '../../_d1_migrate';
import type { D1DatabaseLike } from '../../_shared';

export const CAELUS_NETWORK_SCHEMA_SQL = migrationSql('0006_caelus_ais_network.sql');

export function caelusNetworkSchemaStatements(sql: string = CAELUS_NETWORK_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies the numbered migrations in db/d1/ (functions/api/_d1_migrate.ts). */
export async function ensureCaelusNetworkSchema(db: D1DatabaseLike | undefined): Promise<void> {
  await ensureD1Schema(db);
}
