// Schema from db/d1/0007_marketplace_and_inbox.sql, the only source of D1 schema (Prompt 18.3).
// The migration runner (functions/api/_d1_migrate.ts) applies it; this module creates no tables itself.
import { ensureD1Schema, migrationSql } from '../../_d1_migrate';
import type { D1DatabaseLike } from '../../_shared';

export const MARKETPLACE_INBOX_SCHEMA_SQL = migrationSql('0007_marketplace_and_inbox.sql');

// Exact runtime mirror of db/d1/0008_inbox_domain_proofs.sql (verified by unit test).
export const INBOX_DOMAIN_PROOFS_SCHEMA_SQL = migrationSql('0008_inbox_domain_proofs.sql');

export function marketplaceSchemaStatements(sql: string = MARKETPLACE_INBOX_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies the numbered migrations in db/d1/ (functions/api/_d1_migrate.ts). */
export async function ensureMarketplaceSchema(db: D1DatabaseLike | undefined): Promise<void> {
  await ensureD1Schema(db);
}
