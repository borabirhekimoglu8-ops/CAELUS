/**
 * Prompt 27 (Part B.5 / 24.7): public, verified fleet showcase.
 *   GET  /api/v1/companies/:cid/public-page   settings (any member)
 *   PUT  /api/v1/companies/:cid/public-page   settings (admin+)
 *   GET  /api/v1/public/fleet/:slug           the public page data (no sign-in)
 * Rules live in src/domain/company/publicShowcase.ts: a value leaves the company only when the
 * company made the field public and the value's source is the official IMO record.
 */
import { jsonResponse, type D1DatabaseLike } from '../../_shared';
import { PublicPageSettingsSchema, SavePublicPageBodySchema, type PublicPageSettings } from '../../../../src/contracts/publicShowcase';
import { PUBLIC_SHIP_FIELDS, buildPublicShowcase, type ShowcaseShipRow } from '../../../../src/domain/company/publicShowcase';
import { HttpError, audit, type SessionUser } from './_auth';

interface PageRow {
  company_id: string;
  slug: string;
  enabled: number;
  ship_fields: string;
  updated_at: string;
}

function parseFields(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && PUBLIC_SHIP_FIELDS.includes(k)) : [];
  } catch {
    return [];
  }
}

export async function getPublicPageSettings(db: D1DatabaseLike, cid: string): Promise<PublicPageSettings> {
  const row = await db.prepare('SELECT * FROM company_public_pages WHERE company_id = ?').bind(cid).first<PageRow>();
  if (!row) return { enabled: false, slug: null, ship_fields: [], updated_at: null };
  return PublicPageSettingsSchema.parse({
    enabled: row.enabled === 1,
    slug: row.slug,
    ship_fields: parseFields(row.ship_fields),
    updated_at: row.updated_at,
  });
}

export async function savePublicPageSettings(db: D1DatabaseLike, user: SessionUser, cid: string, body: unknown): Promise<Response> {
  const parsed = SavePublicPageBodySchema.safeParse(body);
  if (!parsed.success) throw new HttpError(422, 'VALIDATION_FAILED', { errors: parsed.error.issues.map((i) => i.path.join('.') || 'body') });
  const { enabled, slug, ship_fields } = parsed.data;
  const taken = await db
    .prepare('SELECT company_id FROM company_public_pages WHERE slug = ? AND company_id != ?')
    .bind(slug, cid)
    .first<{ company_id: string }>();
  if (taken) throw new HttpError(409, 'SLUG_TAKEN');
  const fields = PUBLIC_SHIP_FIELDS.filter((k) => ship_fields.includes(k));
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO company_public_pages (company_id, slug, enabled, ship_fields, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(company_id) DO UPDATE SET slug = excluded.slug, enabled = excluded.enabled,
         ship_fields = excluded.ship_fields, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
    )
    .bind(cid, slug, enabled ? 1 : 0, JSON.stringify(fields), user.id, now)
    .run();
  await audit(db, cid, user.id, enabled ? 'public_page.on' : 'public_page.off', slug);
  return jsonResponse({ ok: true, page: await getPublicPageSettings(db, cid) });
}

export async function publicShowcaseResponse(db: D1DatabaseLike, slug: string): Promise<Response> {
  const page = await db
    .prepare('SELECT * FROM company_public_pages WHERE slug = ? AND enabled = 1')
    .bind(slug)
    .first<PageRow>();
  // An unknown slug and a page that is switched off answer the same.
  if (!page) throw new HttpError(404, 'PUBLIC_PAGE_NOT_FOUND');
  const company = await db.prepare('SELECT legal_name FROM companies WHERE id = ?').bind(page.company_id).first<{ legal_name: string }>();
  if (!company) throw new HttpError(404, 'PUBLIC_PAGE_NOT_FOUND');
  const cols = ['imo', 'status', 'updated_at', 'field_sources', ...PUBLIC_SHIP_FIELDS.filter((k) => k !== 'imo')];
  const { results } = await db
    .prepare(`SELECT ${cols.join(', ')} FROM ships WHERE company_id = ? ORDER BY name`)
    .bind(page.company_id)
    .all<Record<string, unknown>>();
  const rows: ShowcaseShipRow[] = results.map((r) => {
    let sources: Record<string, string> = {};
    try {
      sources = JSON.parse(String(r.field_sources ?? '{}')) as Record<string, string>;
    } catch {
      sources = {};
    }
    return { ...r, imo: String(r.imo), status: (r.status as string | null) ?? null, updated_at: String(r.updated_at), field_sources: sources };
  });
  const showcase = buildPublicShowcase(company.legal_name, rows, parseFields(page.ship_fields), page.updated_at, new Date().getUTCFullYear());
  return jsonResponse({ ok: true, showcase }, 200, { 'Cache-Control': 'public, max-age=300' });
}
