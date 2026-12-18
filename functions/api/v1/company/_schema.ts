import { migrationSql } from '../../_d1_migrate';
// db/d1/0001_company_ecosystem.sql, applied by the D1 migration runner (functions/api/_d1_migrate.ts).
export const COMPANY_SCHEMA_SQL = migrationSql('0001_company_ecosystem.sql');

export function schemaStatements(sql: string = COMPANY_SCHEMA_SQL): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}
