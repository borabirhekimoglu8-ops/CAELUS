import { test, expect } from '@playwright/test';

/**
 * Prompt 27 (Part A.3): Per-user saved filters bar behind `saved_filters` flag.
 * Verifies hiding when off, saving/applying/deleting a filter against `/api/v1/saved-filters`,
 * `N / 20` counter updates, and zero console/page errors.
 */

function buildGazetteFixture() {
  const nowIso = new Date().toISOString();
  return {
    ok: true,
    fetched_at: nowIso,
    sha256: 'e2e-saved-filters-gazette-sha256',
    sources: [],
    edition: {
      date_iso: nowIso.slice(0, 10),
      date_tr: nowIso.slice(0, 10),
      weekday_tr: 'Pazartesi',
      issue_no: 20261221,
    },
    counts: { mevzuat: 1, piyasa: 1, bogaz: 0, sosyal: 0, sektor: 0 },
    fx: null,
    items: [
      {
        id: 'gz-1',
        section: 'piyasa',
        kind: 'market',
        lang: 'en',
        source_id: 'maritime-wire',
        image: null,
        score: 90,
        also_in: [],
        title: 'Black Sea dry bulk freight holds steady',
        summary: 'Handysize charter rates held stable.',
        source: 'Maritime Wire',
        url: 'https://example.com/gz-1',
        published_at: nowIso,
        age_minutes: 15,
        flags: [],
      },
      {
        id: 'gz-2',
        section: 'mevzuat',
        kind: 'regulation',
        lang: 'en',
        source_id: 'imo-circular',
        image: null,
        score: 85,
        also_in: [],
        title: 'IMO winter visibility guidance',
        summary: 'Updated bridge resource reminders.',
        source: 'IMO Circular',
        url: 'https://example.com/gz-2',
        published_at: nowIso,
        age_minutes: 30,
        flags: ['resmî'],
      },
    ],
  };
}

test.describe('Prompt 27 Part A.3 — Saved filters (saved_filters)', () => {
  test('is hidden on Market Watch when saved_filters flag is off', async ({ page }) => {
    await page.route('**/api/v1/market/gazette*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildGazetteFixture()) })
    );
    await page.route('**/api/v1/traffic/strait-watch*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, fetched_at: new Date().toISOString(), straits: [], vessels: [], coverage_note: '' }) })
    );
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ saved_filters: false }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/market', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('market-watch-sections')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('saved-filters-bar-market')).toHaveCount(0);
  });

  test('saves, applies, and deletes a filter with N/20 counter and zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    const store: Array<{
      id: string;
      user_id: string;
      screen: 'fleet' | 'straits' | 'ports' | 'market';
      name: string;
      query: Record<string, unknown>;
      created_utc: string;
    }> = [];
    let seq = 1;

    await page.route('**/api/v1/market/gazette*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildGazetteFixture()) })
    );
    await page.route('**/api/v1/traffic/strait-watch*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, fetched_at: new Date().toISOString(), straits: [], vessels: [], coverage_note: '' }) })
    );
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, user: { id: 'usr_e2e_1', email: 'e2e@example.org', display_name: 'E2E' }, companies: [] }),
      })
    );
    await page.route('**/api/v1/saved-filters**', async (route) => {
      const req = route.request();
      const method = req.method().toUpperCase();
      const url = new URL(req.url());
      if (method === 'GET') {
        const scr = url.searchParams.get('screen');
        const filters = scr ? store.filter((f) => f.screen === scr) : store;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, filters, limit: 20, totalCount: store.length }),
        });
      }
      if (method === 'POST') {
        const body = req.postDataJSON() as { screen: 'market'; name: string; query: Record<string, unknown> };
        const rec = {
          id: `flt_e2e_${seq++}`,
          user_id: 'usr_e2e_1',
          screen: body.screen,
          name: body.name.trim(),
          query: body.query,
          created_utc: new Date().toISOString(),
        };
        store.unshift(rec);
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, filter: rec, limit: 20, totalCount: store.length }),
        });
      }
      if (method === 'DELETE') {
        const id = url.pathname.split('/').pop() ?? '';
        const idx = store.findIndex((f) => f.id === id);
        if (idx >= 0) store.splice(idx, 1);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, deletedId: id, totalCount: store.length }),
        });
      }
      return route.continue();
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ saved_filters: true }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/market', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('saved-filters-bar-market')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('saved-filters-count')).toContainText('0 / 20');

    // Select Mevzuat section and save it as a filter
    await page.getByTestId('market-watch-tab-mevzuat').click();
    await page.getByTestId('saved-filters-open-form').click();
    await page.getByTestId('saved-filters-name-input').fill('IMO Regulatory');
    await page.getByTestId('saved-filters-submit').click();

    await expect(page.getByTestId('saved-filters-count')).toContainText('1 / 20');
    await expect(page.getByTestId('saved-filter-apply-flt_e2e_1')).toContainText('IMO Regulatory');

    // Switch tab to Piyasa, then apply saved filter and confirm Mevzuat becomes active again
    await page.getByTestId('market-watch-tab-piyasa').click();
    await expect(page.getByTestId('market-watch-tab-piyasa')).toHaveClass(/is-on/);
    await page.getByTestId('saved-filter-apply-flt_e2e_1').click();
    await expect(page.getByTestId('market-watch-tab-mevzuat')).toHaveClass(/is-on/);

    // Delete the saved filter and verify count returns to 0 / 20
    await page.getByTestId('saved-filter-delete-flt_e2e_1').click();
    await expect(page.getByTestId('saved-filters-count')).toContainText('0 / 20');
    await expect(page.getByTestId('saved-filters-empty')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
