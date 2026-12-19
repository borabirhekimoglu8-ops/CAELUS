// Schema from db/d1/0009_desktop_device_sync.sql, the only source of D1 schema (Prompt 18.3).
// The migration runner (functions/api/_d1_migrate.ts) applies it; this module creates no tables itself.
import type { D1DatabaseLike } from '../../_shared';
import { ensureD1Schema, migrationSql } from '../../_d1_migrate';

export const DESKTOP_SYNC_SCHEMA_SQL = migrationSql('0009_desktop_device_sync.sql');

/** Applies the numbered migrations in db/d1/ (functions/api/_d1_migrate.ts). */
export async function ensureDesktopSyncSchema(db: D1DatabaseLike): Promise<void> {
  await ensureD1Schema(db);
}
