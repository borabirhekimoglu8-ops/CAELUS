import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * Prompt 13 §4 (Track A2) in a real browser, behind `sea_twin_beta`: the time control offers only
 * measured horizons, projected ships carry their measured band, unmeasured ones stay faded, and the
 * accuracy tab lists every area against the stays-put baseline. The accuracy endpoint and the live
 * AIS feed are answered by `page.route` with the endpoints' own shapes, so the run is the same
 * with or without network.
 */

const PROOF_DIR = process.env.CAELUS_SEA_TWIN_PROOF_DIR || '';
async function proof(page: Page, name: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, name) });
}

const now = new Date().toISOString();

function bucket(area: string, horizonH: number, method: string, n: number, p50: number, p90: number, b50: number, b90: number) {
  return { area, horizonH, method, n, p50Nm: p50, p90Nm: p90, baselineP50Nm: b50, baselineP90Nm: b90, firstScoredAtUtc: now, lastScoredAtUtc: now };
}

const ACCURACY = {
  ok: true,
  source_url: 'https://example.invalid/sea_twin_accuracy.json',
  generatedAtUtc: now,
  firstRunAtUtc: now,
  runs: 2,
  minSamplesToShow: 50,
  sampleRetentionDays: 8,
  buckets: [
    bucket('gibraltar', 1, 'all', 211, 0.09, 5.56, 0.08, 7.77),
    bucket('gibraltar', 1, 'dead_reckoning', 60, 2.1, 6.4, 1.9, 8.2),
    bucket('gibraltar', 1, 'stationary', 140, 0, 0.12, 0, 0.12),
    bucket('gibraltar', 1, 'route', 11, 2.0, 7.0, 3.0, 9.0),
    bucket('bosphorus_approaches', 1, 'all', 407, 0, 1.38, 0, 1.07),
  ],
  measuredHorizons: { gibraltar: [1], bosphorus_approaches: [1] },
};

function vessel(mmsi: string, lat: number, lon: number, sog: number, cog: number) {
  return {
    id: mmsi,
    imo: '',
    mmsi,
    name: `TEST ${mmsi}`,
    vessel_type: 'cargo',
    lat,
    lon,
    sog_knots: sog,
    cog_deg: cog,
    heading_deg: cog,
    destination: '',
    colreg_status: sog > 0.5 ? 'underway' : 'stationary',
    source_mode: 'LIVE AIS',
    source_name: 'test',
    source_url: 'https://example.invalid/',
    fetched_at: now,
    reported_at_utc: now,
    age_seconds: 0,
  };
}

const TRAFFIC = {
  ok: true,
  source_mode: 'LIVE AIS',
  airgap_strict: false,
  source_url: '/api/v1/traffic/live',
  fetched_at: now,
  vessel_count: 4,
  vessels: [
    vessel('224000001', 35.95, -5.7, 12, 80), // dead reckoning, measured
    vessel('224000002', 36.1, -5.4, 0, 0), // stationary, measured
    vessel('224000003', 0.0, 0.0, 10, 45), // outside every scored area
    vessel('224000004', 36.0, -5.3, 0, 0),
  ],
};

async function openWithFlag(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('caelus:flags', JSON.stringify({ sea_twin_beta: true }));
    window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
  });
  await page.route('**/api/v1/traffic/live', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TRAFFIC) }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('button').first().click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sea-twin-toggle')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('sea-twin-toggle').click();
  await expect(page.getByTestId('sea-twin-drawer')).toBeVisible();
}

test.describe('Track A2 sea twin future view (sea_twin_beta)', () => {
  test('is shown by default (sea_twin_beta on since 21 Dec 2026)', async ({ page }) => {
    await page.addInitScript(() => window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1'));
    await page.route('**/api/v1/traffic/live', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TRAFFIC) }));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('origin-port-trigger').click();
    await page.getByTestId('origin-port-dropdown').locator('button').first().click();
    await page.getByTestId('dest-port-trigger').click();
    await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
    await page.getByTestId('launch-passage-btn').click();
    await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('sea-twin-toggle')).toBeVisible({ timeout: 20_000 });
  });

  test('is hidden when the flag is switched off', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ sea_twin_beta: false }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('origin-port-trigger').click();
    await page.getByTestId('origin-port-dropdown').locator('button').first().click();
    await page.getByTestId('dest-port-trigger').click();
    await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
    await page.getByTestId('launch-passage-btn').click();
    await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('sea-twin-toggle')).toHaveCount(0);
  });

  test('shows no forecast when the accuracy endpoint is down', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'ACCURACY_UNREACHABLE' }) })
    );
    await openWithFlag(page);
    await expect(page.getByTestId('sea-twin-unreachable')).toBeVisible();
    await expect(page.getByTestId('sea-twin-horizon-1')).toHaveCount(0);
    await proof(page, 'sea-twin-unreachable.png');
  });

  test('offers only measured horizons and projects with measured bands', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await openWithFlag(page);
    await expect(page.getByTestId('sea-twin-horizon-1')).toBeEnabled();
    for (const h of [6, 24, 48]) await expect(page.getByTestId(`sea-twin-horizon-${h}`)).toBeDisabled();
    await page.getByTestId('sea-twin-horizon-1').click();
    const summary = page.getByTestId('sea-twin-summary');
    await expect(summary).toBeVisible({ timeout: 20_000 });
    // Three Gibraltar ships have measured bands (one dead reckoning, two stationary); the one at 0,0 is faded.
    await expect(summary).toHaveAttribute('data-projected', '3');
    await expect(summary).toHaveAttribute('data-faded', '1');
    await proof(page, 'sea-twin-future-plus1h.png');
  });

  test('accuracy tab lists every area and marks unmeasured ones', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-accuracy').click();
    await expect(page.getByTestId('sea-twin-accuracy-table')).toBeVisible();
    await expect(page.getByTestId('sea-twin-acc-gibraltar-1')).toHaveAttribute('data-measured', 'true');
    await expect(page.getByTestId('sea-twin-acc-gibraltar-1')).toContainText('5.56 nm');
    await expect(page.getByTestId('sea-twin-acc-suez_approaches-1')).toHaveAttribute('data-measured', 'false');
    await expect(page.locator('[data-testid^="sea-twin-acc-"]')).toHaveCount(24);
    await proof(page, 'sea-twin-accuracy-table.png');
  });
});
