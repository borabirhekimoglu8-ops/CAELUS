-- CAELUS 3D ship model job queue (Cloudflare D1: database "caelus-db", binding DB).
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
