import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * Prompt 13 §5 (Track D) acceptance in a real browser: every layer toggles, shows its source and
 * time, and degrades to "bilinmiyor" when its feed fails. The API is answered by `page.route`
 * so the run is the same with or without network; the shapes are the endpoint's own envelopes.
 */

const PROOF_DIR = process.env.CAELUS_SEA_LAYERS_PROOF_DIR || '';
async function proof(page: Page, name: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, name) });
}

const LAYERS = ['waves', 'wind', 'cyclones', 'wrecks', 'sentinel2', 'stations'] as const;

async function openWithFlag(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('caelus:flags', JSON.stringify({ sea_layers: true }));
    window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  // The map scene mounts only after a passage is launched (same flow as simulator-csp-gate).
  await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('button').first().click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sea-layers-toggle')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('sea-layers-toggle').click();
  await expect(page.getByTestId('sea-layers-drawer')).toBeVisible();
}

function envelope(layer: string, data: unknown, observed: string) {
  return {
    layer,
    status: 'ok',
    source_label: `${layer} source`,
    source_url: 'https://example.invalid/',
    licence: 'test licence',
    attribution: `${layer} attribution`,
    fetched_at_utc: new Date().toISOString(),
    observed_utc: observed,
    expected_cadence_s: 32_400,
    stale: false,
    reason: null,
    data,
  };
}

test.describe('Track D sea layers (sea_layers)', () => {
  test('every layer degrades to bilinmiyor when its feed fails', async ({ page }) => {
    await page.route('**/api/v1/sea-layers/**', (route) => route.fulfill({ status: 503, body: 'down' }));
    await openWithFlag(page);
    for (const id of LAYERS) await page.getByTestId(`sea-layer-toggle-${id}`).check();
    for (const id of ['waves', 'wind', 'cyclones', 'stations']) {
      const row = page.getByTestId(`sea-layer-row-${id}`);
      await expect(row).toHaveAttribute('data-layer-status', 'bilinmiyor', { timeout: 10_000 });
      await expect(page.getByTestId(`sea-layer-unknown-${id}`)).toContainText(/bilinmiyor|unknown/);
    }
    // Wrecks and Sentinel-2 need a small viewport box; at world zoom they ask to zoom in.
    for (const id of ['wrecks', 'sentinel2']) {
      await expect(page.getByTestId(`sea-layer-row-${id}`)).toHaveAttribute('data-layer-status', /zoom|bilinmiyor/);
    }
    await proof(page, 'sea-layers-feeds-down-1440x900.png');
  });

  test('a working feed shows its source and observed time', async ({ page }) => {
    const now = new Date();
    const observed = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const validUtc = new Date(Math.floor(now.getTime() / 10_800_000) * 10_800_000).toISOString().replace('.000Z', 'Z');
    const grid = { version: 1, generated_utc: observed, step_deg: 2.5, lat_min: 35, lon_min: 20, nlat: 2, nlon: 2 };
    await page.route('**/api/v1/sea-layers/**', (route) => {
      const layer = new URL(route.request().url()).pathname.split('/').pop() ?? '';
      const data: Record<string, unknown> = {
        waves: { ...grid, model: 'ncep_gfswave025', steps: [{ valid_utc: validUtc, wave_height_m: [0.8, 1.6, null, 2.4] }] },
        wind: { ...grid, model: 'ecmwf_ifs025', steps: [{ valid_utc: validUtc, u_ms: [5, 8, null, -6], v_ms: [2, -3, null, 7] }] },
        cyclones: { version: 1, generated_utc: observed, source_url: 'https://www.gdacs.org', listed_events: 0, cyclones: [] },
        stations: [],
      };
      if (!(layer in data)) return route.fulfill({ status: 503, body: 'down' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope(layer, data[layer], observed)) });
    });
    await openWithFlag(page);
    for (const id of ['waves', 'wind', 'cyclones', 'stations']) {
      await page.getByTestId(`sea-layer-toggle-${id}`).check();
      await expect(page.getByTestId(`sea-layer-row-${id}`)).toHaveAttribute('data-layer-status', 'ok', { timeout: 10_000 });
      await expect(page.getByTestId(`sea-layer-source-${id}`)).toContainText(`${id} attribution`);
      await expect(page.getByTestId(`sea-layer-source-${id}`)).toContainText('UTC');
    }
    await expect(page.getByTestId('sea-layer-row-cyclones')).toContainText(/Şu an etkin tropik fırtına yok|No active tropical cyclone/);
    await proof(page, 'sea-layers-feeds-up-1440x900.png');
  });
});
