# D1 migrations (Prompt 18.3)

The numbered files in `db/d1/` (`0001_…sql`, `0002_…sql`, …) are the only source of the Cloudflare D1 schema.

- `scripts/build-d1-migrations.mjs` bundles them into `functions/api/_d1_migrations.generated.ts`. Run it after adding a file; CI fails (`--check`) when the bundle is out of date.
- `functions/api/_d1_migrate.ts` applies the files a database has not seen yet, in order, and records each in `caelus_d1_migrations`. Worker modules call `ensureD1Schema(db)` and create no tables themselves; a test fails if a `CREATE TABLE` appears anywhere else under `functions/` or `deploy/cloudflare/`.
- Every statement is `IF NOT EXISTS`, so the runner is safe on a database created by the older per-module code or by `wrangler d1 migrations apply` (both configs point `migrations_dir` at `db/d1`).
- `tests/functions/d1-migrations.test.ts` applies all migrations to an empty SQLite database, checks every declared table exists, that a second run applies nothing, and that a live database with existing rows upgrades cleanly.

A new migration: add `db/d1/NNNN_name.sql` with `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` statements, run `node scripts/build-d1-migrations.mjs`, commit both.

`db/migrations/` is a different schema: the local daemon's database (`crates/caelus_daemon/src/db.rs`), not D1.
