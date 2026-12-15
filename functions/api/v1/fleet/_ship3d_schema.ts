// Exact runtime mirror of db/d1/0003_ship3d_jobs.sql (verified by unit test).
// Runs lazily once per Worker isolate so a fresh D1 database needs no manual migration.
import type { D1DatabaseLike } from '../../_shared';

export const SHIP3D_JOBS_SCHEMA_SQL = `-- CAELUS 3D ship model job queue (Cloudflare D1: database "caelus-db", binding DB).
-- Stage 1: headless Blender base model on GitHub Actions free runners.
-- Stage 2: TencentARC Pixal3D (MIT) upgrade on Kaggle free T4 GPU.
-- Photo inputs and output .glb models are stored in KV binding SHIP_PHOTOS.

CREATE TABLE IF NOT EXISTS ship3d_jobs (
  id TEXT PRIMARY KEY,
  imo TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('blender', 'pixal3d')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  input_json TEXT NOT NULL,
  photo_keys TEXT NOT NULL DEFAULT '[]',
  result_key TEXT,
  error TEXT,
  created_utc TEXT NOT NULL,
  updated_utc TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ship3d_jobs_stage_status ON ship3d_jobs(stage, status, created_utc);
CREATE INDEX IF NOT EXISTS ship3d_jobs_imo_stage ON ship3d_jobs(imo, stage, updated_utc);
`;

export function ship3dSchemaStatements(sql: string = SHIP3D_JOBS_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const initializedShip3dDbs = new WeakSet<D1DatabaseLike>();

export async function ensureShip3dSchema(db: D1DatabaseLike | undefined): Promise<void> {
  if (!db || initializedShip3dDbs.has(db)) return;
  const stmts = ship3dSchemaStatements().map((s) => db.prepare(s));
  await db.batch(stmts);
  initializedShip3dDbs.add(db);
}
