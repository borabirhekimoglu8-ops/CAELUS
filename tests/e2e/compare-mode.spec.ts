import { test, expect } from '@playwright/test';

/**
 * Prompt 27 (Part A.2): Compare mode (two ships or two ports side by side) behind `compare_mode`.
 * Verifies hiding when off, flag-on ship & port side-by-side comparison, trust dots, source
 * labels, honest "bilinmiyor" / "unknown" on missing fields, and 0 console/page errors.
 */
test.describe('Prompt 27 Part A.2 — Compare mode (compare_mode)', () => {
  test('is hidden when compare_mode flag is off', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ compare_mode: false }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('neon-top-telemetry-bar')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('topbar-tools-menu-btn').click();
    await expect(page.getByTestId('topbar-tools-menu')).toBeVisible();
    await expect(page.getByTestId('topbar-compare-btn')).toHaveCount(0);
  });

  test('compares two ships and two ports side by side with trust dots and honest unknowns', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    const nowIso = new Date().toISOString();
    await page.route('**/api/v1/fleet/imo/*/identity', (route) => {
      const url = route.request().url();
      const imoMatch = /\/imo\/(\d{7})\/identity/.exec(url);
      const imo = imoMatch ? Number(imoMatch[1]) : 9074729;
      const isFirst = imo === 9074729;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          imo,
          found: true,
          name: isFirst ? 'TEST SHIP ALPHA' : 'TEST SHIP BETA',
          mmsi: isFirst ? 271000101 : null,
          callSign: isFirst ? 'TCAA' : null,
          flagIso2: isFirst ? 'TR' : 'GR',
          flagName: isFirst ? 'Turkey' : 'Greece',
          builder: isFirst ? 'Tuzla' : null,
          buildYear: isFirst ? 2016 : null,
          grossTonnage: isFirst ? 5200 : 7800,
          shipClass: isFirst ? 'General Cargo' : null,
          loaMm: isFirst ? 118000 : 142000,
          beamMm: isFirst ? 17500 : null,
          draftMm: isFirst ? 6400 : null,
          sources: [{ id: 'wikidata', url: 'https://www.wikidata.org/wiki/Q1' }],
          fetchedAtUtc: nowIso,
        }),
      });
    });

    await page.route('**/api/v1/ports/activity**', (route) => {
      const u = new URL(route.request().url());
      const code = (u.searchParams.get('unlocode') ?? '').toUpperCase();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          covered: code === 'NLRTM',
          unlocode: code,
          estimate_label: 'estimate from satellite AIS (IMF PortWatch)',
          source_url: 'https://portwatch.imf.org',
          fetched_at: nowIso,
          activity: code === 'NLRTM' ? { avg_daily_calls_30d: 88.2 } : null,
        }),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ compare_mode: true }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('topbar-tools-menu-btn').click();
    await expect(page.getByTestId('topbar-compare-btn')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('topbar-compare-btn').click();
    await expect(page.getByTestId('compare-drawer')).toBeVisible();
    await expect(page.getByTestId('compare-empty-state')).toBeVisible();

    // Load two ships side by side
    await page.getByTestId('compare-imo-input-left').fill('9074729');
    await page.getByTestId('compare-imo-load-left').click();
    await page.getByTestId('compare-imo-input-right').fill('9123456');
    await page.getByTestId('compare-imo-load-right').click();

    await expect(page.getByTestId('compare-table')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('compare-cell-loa-left')).toContainText('118 m');
    await expect(page.getByTestId('compare-cell-loa-left')).toContainText('wikidata');
    await expect(page.getByTestId('compare-cell-draft-right')).toHaveAttribute('data-unknown', 'true');
    await expect(page.getByTestId('compare-cell-draft-right')).toContainText(/bilinmiyor|unknown/i);
    await expect(page.getByTestId('compare-cell-loa-left').getByTestId('trust-dot')).toHaveAttribute('data-trust-level', 'green');
    await expect(page.getByTestId('compare-cell-draft-right').getByTestId('trust-dot')).toHaveAttribute('data-trust-level', 'grey');

    // Switch to Ports mode and compare two ports
    await page.getByTestId('compare-tab-ports').click();
    await page.getByTestId('compare-port-input-left').fill('NLRTM');
    await page.getByTestId('compare-port-load-left').click();
    await page.getByTestId('compare-port-input-right').fill('GRPIR');
    await page.getByTestId('compare-port-load-right').click();

    await expect(page.getByTestId('compare-cell-unlocode-left')).toContainText('NLRTM');
    await expect(page.getByTestId('compare-cell-unlocode-right')).toContainText('GRPIR');
    await expect(page.getByTestId('compare-cell-portDailyCalls-left')).toContainText('88.2');
    await expect(page.getByTestId('compare-cell-portDailyCalls-left').getByTestId('trust-dot')).toHaveAttribute('data-trust-level', 'grey');
    await expect(page.getByTestId('compare-cell-portDailyCalls-right')).toHaveAttribute('data-unknown', 'true');

    await page.getByTestId('compare-drawer-close').click();
    await expect(page.getByTestId('compare-drawer')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
