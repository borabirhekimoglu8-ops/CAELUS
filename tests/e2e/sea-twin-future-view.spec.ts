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

function queueArea(area: string, latestCount: number, measured: Array<{ horizonH: number; method: string }>, forecasts: unknown[], waits: Record<string, unknown>, last48h: Array<[string, number]> = [[now, latestCount]]) {
  return { area, latestCount, latestAtUtc: now, last48h, forecasts, measured, waits };
}
const noWaits = { n7d: 0, p50H: null, p90H: null, forecastH: null, forecastErrorN: 0, forecastErrorP50H: null, forecastErrorP90H: null };
const QUEUE = {
  ok: true,
  source_url: 'https://example.invalid/sea_twin_queue.json',
  generatedAtUtc: now,
  minSamplesToShow: 24,
  minCompletedWaits: 10,
  areas: [
    queueArea(
      'gibraltar',
      107,
      [{ horizonH: 1, method: 'persistence' }],
      [
        { horizonH: 1, method: 'persistence', n: 40, p50Ships: 3, p90Ships: 9, latestPredicted: 107, latestTargetUtc: now },
        { horizonH: 6, method: 'persistence', n: 12, p50Ships: 8, p90Ships: 20, latestPredicted: 107, latestTargetUtc: now },
      ],
      { n7d: 14, p50H: 6.5, p90H: 30.2, forecastH: 6.5, forecastErrorN: 11, forecastErrorP50H: 4.1, forecastErrorP90H: 18 }
    ),
    queueArea('bosphorus_approaches', 367, [], [], { ...noWaits, n7d: 3, p50H: 12, p90H: 40 }),
    queueArea('suez_approaches', 0, [], [], noWaits, [[now, 0]]),
  ],
  daily: [],
};

const CONGESTION = {
  ok: true,
  source_url: 'https://example.invalid/sea_twin_congestion.json',
  generatedAtUtc: now,
  windowH: 24,
  minSamplesToShow: 24,
  ports: [
    { unlocode: 'SGSIN', name: 'Singapore', area: 'singapore_malacca', forecastNext24h: 22, forecastAtUtc: now, arrivalsLast24h: 19, arrivalsPerDay: [], n: 30, p50Ships: 3, p90Ships: 8, baselineP50Ships: 5, baselineP90Ships: 11, measured: true },
    { unlocode: 'TRIST', name: 'Istanbul', area: 'bosphorus_approaches', forecastNext24h: 4, forecastAtUtc: now, arrivalsLast24h: 2, arrivalsPerDay: [], n: 5, p50Ships: 1, p90Ships: 3, baselineP50Ships: 2, baselineP90Ships: 4, measured: false },
  ],
  daily: [],
};
const WINDOWS = {
  ok: true,
  source_url: 'https://example.invalid/sea_twin_windows.json',
  generatedAtUtc: now,
  limits: { waveHeightM: 2, windKn: 25 },
  minSamplesToShow: 24,
  areas: [
    {
      area: 'rotterdam_approaches',
      point: { lat: 52, lon: 3.9, label: 'Maas approach (pilot station)' },
      atUtc: now,
      provider: 'test',
      current: { timeUtc: now, waveHeightM: 1.1, windKn: 11 },
      currentState: 'open',
      changes: [
        { atUtc: now, state: 'open', hoursAhead: 0 },
        { atUtc: now, state: 'closed', hoursAhead: 5 },
        { atUtc: now, state: 'open', hoursAhead: 30 },
      ],
      horizons: [
        { horizonH: 6, n: 30, nWave: 30, nState: 30, waveErrP50M: 0.2, waveErrP90M: 0.5, windErrP50Kn: 2, windErrP90Kn: 5, stateHitRate: 0.9, measured: true },
        { horizonH: 24, n: 12, nWave: 12, nState: 12, waveErrP50M: 0.3, waveErrP90M: 0.8, windErrP50Kn: 3, windErrP90Kn: 6, stateHitRate: 0.8, measured: false },
        { horizonH: 48, n: 0, nWave: 0, nState: 0, waveErrP50M: null, waveErrP90M: null, windErrP50Kn: null, windErrP90Kn: null, stateHitRate: null, measured: false },
      ],
    },
    {
      area: 'gibraltar',
      point: { lat: 36.08, lon: -5.33, label: 'Bay of Gibraltar eastern anchorage' },
      atUtc: now,
      provider: 'test',
      current: { timeUtc: now, waveHeightM: null, windKn: 28 },
      currentState: 'closed',
      changes: [{ atUtc: now, state: 'closed', hoursAhead: 0 }],
      horizons: [
        { horizonH: 6, n: 4, nWave: 0, nState: 0, waveErrP50M: null, waveErrP90M: null, windErrP50Kn: 2, windErrP90Kn: 4, stateHitRate: null, measured: false },
        { horizonH: 24, n: 0, nWave: 0, nState: 0, waveErrP50M: null, waveErrP90M: null, windErrP50Kn: null, windErrP90Kn: null, stateHitRate: null, measured: false },
        { horizonH: 48, n: 0, nWave: 0, nState: 0, waveErrP50M: null, waveErrP90M: null, windErrP50Kn: null, windErrP90Kn: null, stateHitRate: null, measured: false },
      ],
    },
  ],
  daily: [],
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
  // Only the ships above: the view must not add the real ones.
  await page.route('**/api/v1/world/ships*', (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('button').first().click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('map-controls-toggle').click();
  await expect(page.getByTestId('sea-twin-toggle')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('sea-twin-toggle').click();
  await expect(page.getByTestId('sea-twin-drawer')).toBeVisible();
}

test.describe('Track A2 sea twin future view (sea_twin_beta)', () => {
  test('is shown by default (sea_twin_beta on since 21 Dec 2026)', async ({ page }) => {
    await page.addInitScript(() => window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1'));
    await page.route('**/api/v1/traffic/live', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TRAFFIC) }));
    // Only the ships above: the view must not add the real ones.
    await page.route('**/api/v1/world/ships*', (route) => route.fulfill({ status: 503, json: { ok: false } }));
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('origin-port-trigger').click();
    await page.getByTestId('origin-port-dropdown').locator('button').first().click();
    await page.getByTestId('dest-port-trigger').click();
    await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
    await page.getByTestId('launch-passage-btn').click();
    await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('map-controls-toggle').click();
  await expect(page.getByTestId('sea-twin-toggle')).toBeVisible({ timeout: 20_000 });
  });

  test('is hidden when the flag is switched off', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ sea_twin_beta: false }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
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

  test('queue tab shows waiting ships and only measured queue forecasts', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await page.route('**/api/v1/sea-twin/queue', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(QUEUE) }));
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-queue').click();
    await expect(page.getByTestId('sea-twin-queue-table')).toBeVisible();
    await expect(page.getByTestId('sea-twin-queue-gibraltar')).toHaveAttribute('data-count', '107');
    await expect(page.getByTestId('sea-twin-queue-gibraltar-1')).toHaveAttribute('data-measured', 'true');
    await expect(page.getByTestId('sea-twin-queue-gibraltar-1')).toContainText('107 ± 3 / 9');
    // 12 scored samples are below the 24 needed: no number, only the progress.
    await expect(page.getByTestId('sea-twin-queue-gibraltar-6')).toHaveAttribute('data-measured', 'false');
    await expect(page.getByTestId('sea-twin-queue-gibraltar-6')).not.toContainText('107');
    await expect(page.getByTestId('sea-twin-queue-bosphorus_approaches-1')).toHaveAttribute('data-measured', 'false');
    await expect(page.locator('[data-testid^="sea-twin-queue-"][data-count]')).toHaveCount(6);
    await proof(page, 'sea-twin-queue-table.png');
  });

  test('queue tab says so when the queue is not published yet', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await page.route('**/api/v1/sea-twin/queue', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'NOT_MEASURED_YET' }) })
    );
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-queue').click();
    await expect(page.getByTestId('sea-twin-queue-not-yet')).toBeVisible();
    await expect(page.getByTestId('sea-twin-queue-table')).toHaveCount(0);
  });

  test('ports tab shows arrivals and only measured port forecasts', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await page.route('**/api/v1/sea-twin/congestion', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CONGESTION) }));
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-ports').click();
    await expect(page.getByTestId('sea-twin-ports-table')).toBeVisible();
    await expect(page.getByTestId('sea-twin-port-SGSIN')).toHaveAttribute('data-measured', 'true');
    await expect(page.getByTestId('sea-twin-port-SGSIN')).toContainText('22 ± 3 / 8');
    await expect(page.getByTestId('sea-twin-port-TRIST')).toHaveAttribute('data-measured', 'false');
    await expect(page.getByTestId('sea-twin-port-TRIST')).not.toContainText('± ');
    await proof(page, 'sea-twin-ports-table.png');
  });

  test('windows tab shows the state now and changes only within the measured horizon', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await page.route('**/api/v1/sea-twin/windows', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WINDOWS) }));
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-windows').click();
    await expect(page.getByTestId('sea-twin-windows-list')).toBeVisible();
    const rtm = page.getByTestId('sea-twin-window-rotterdam_approaches');
    await expect(rtm).toHaveAttribute('data-state', 'open');
    await expect(rtm).toHaveAttribute('data-measured-h', '6');
    // The change at +5 h is within the measured 6 h; the one at +30 h is not shown.
    await expect(rtm).toContainText('+5');
    await expect(rtm).not.toContainText('+30');
    const gib = page.getByTestId('sea-twin-window-gibraltar');
    await expect(gib).toHaveAttribute('data-state', 'closed');
    await expect(gib).toHaveAttribute('data-measured-h', '0');
    await expect(page.locator('[data-testid^="sea-twin-window-"][data-state]')).toHaveCount(6);
    await proof(page, 'sea-twin-windows-list.png');
  });

  test('past time slider bounds left end to first recorded day, queries AIS replay, and states weather history is not kept', async ({ page }) => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    let replayRequested = false;
    await page.route('**/api/v1/sea-twin/accuracy', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) })
    );
    await page.route('**/api/v1/ais/history/coverage', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sources: [{ source: 'openwaters', firstDay: yesterday, days: 2, points: 640, ships: 95 }],
        }),
      })
    );
    await page.route('**/api/v1/ais/replay*', (route) => {
      replayRequested = true;
      const reqUrl = new URL(route.request().url());
      const atUtc = reqUrl.searchParams.get('at') ?? now;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          atUtc,
          windowMinutes: 10,
          bbox: [-10, 34, 30, 44],
          maxShips: 2000,
          truncated: false,
          coverage: { firstRecordedUtc: `${yesterday}T00:00:00.000Z`, firstDay: yesterday, recordedDays: 2 },
          weatherHistoryAvailable: false,
          ships: [
            {
              mmsi: '224000001',
              lat: 35.95,
              lon: -5.7,
              sogKn: 11.4,
              cogDeg: 80,
              navStatus: 0,
              source: 'openwaters',
              bucketUtc: atUtc,
              observedUtc: atUtc,
            },
            {
              mmsi: '224000002',
              lat: 36.1,
              lon: -5.4,
              sogKn: 0.1,
              cogDeg: 0,
              navStatus: 1,
              source: 'openwaters',
              bucketUtc: atUtc,
              observedUtc: atUtc,
            },
          ],
        }),
      });
    });

    await openWithFlag(page);
    const covEl = page.getByTestId('sea-twin-past-coverage');
    await expect(covEl).toBeVisible();
    await expect(covEl).toHaveAttribute('data-recorded-days', '2');
    await expect(covEl).toContainText('2');

    const slider = page.getByTestId('sea-twin-time-slider');
    const minVal = Number(await slider.getAttribute('min'));
    expect(minVal).toBeLessThan(0);
    expect(minVal).toBeGreaterThan(-168);

    await slider.fill('-6');
    await expect(page.getByTestId('sea-twin-replay-summary')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('sea-twin-replay-summary')).toHaveAttribute('data-ships', '2');
    await expect(page.getByTestId('sea-twin-weather-history-note')).toBeVisible();
    expect(replayRequested).toBe(true);
  });
});

// Track A4: the 3D port twin. Test fixtures only; the live files come from the hourly run.
const TWIN_ACCURACY = {
  ...ACCURACY,
  buckets: [
    ...ACCURACY.buckets,
    bucket('rotterdam_approaches', 1, 'all', 300, 0.02, 0.9, 0.3, 1.8),
    bucket('rotterdam_approaches', 1, 'dead_reckoning', 80, 0.6, 1.4, 1.5, 3.1),
    bucket('rotterdam_approaches', 1, 'stationary', 200, 0, 0.05, 0, 0.05),
  ],
  measuredHorizons: { ...ACCURACY.measuredHorizons, rotterdam_approaches: [1] },
};

function twinShip(lat: number, lon: number, category: string, lengthM: number, sogKn: number, cogDeg: number | null, navStatus: number, lengthFromType = false) {
  return { lat, lon, headingDeg: cogDeg, cogDeg, sogKn, navStatus, category, lengthM, lengthFromType, ageMin: 6 };
}

const TWIN_SHIPS = {
  ok: true,
  unlocode: 'NLRTM',
  name: 'Rotterdam (Maasvlakte, Europoort, Botlek)',
  area: 'rotterdam_approaches',
  box: [51.86, 3.3, 52.12, 4.4],
  generatedAtUtc: now,
  ships: [
    twinShip(51.955, 4.03, 'cargo', 399, 0, 270, 5),
    twinShip(51.96, 4.05, 'cargo', 366, 0, 90, 5),
    twinShip(51.95, 4.08, 'tanker', 250, 0, 180, 5),
    twinShip(51.985, 4.0, 'cargo', 300, 11, 105, 0),
    twinShip(51.982, 4.02, 'tug', 30, 7, 110, 0, true),
    twinShip(51.99, 3.98, 'pilot', 20, 14, 280, 0),
    twinShip(52.02, 3.62, 'tanker', 230, 0, 30, 1),
  ],
  counts: { tug: 1, pilot: 1, tanker: 2, cargo: 3, passenger: 0, service: 0, other: 0 },
};

const quay = (coords: Array<[number, number]>) => ({ type: 'Feature', properties: { kind: 'quay' }, geometry: { type: 'LineString', coordinates: coords } });
const TWIN_OSM = {
  ok: true,
  type: 'FeatureCollection',
  attribution: '© OpenStreetMap contributors (ODbL)',
  features: [
    quay([[4.02, 51.952], [4.04, 51.958], [4.06, 51.962]]),
    quay([[4.07, 51.946], [4.09, 51.948]]),
    { type: 'Feature', properties: { kind: 'breakwater' }, geometry: { type: 'LineString', coordinates: [[3.98, 51.975], [4.02, 51.975]] } },
    { type: 'Feature', properties: { kind: 'berth', ref: 'fixture' }, geometry: { type: 'Point', coordinates: [4.05, 51.96] } },
    {
      type: 'Feature',
      properties: { kind: 'anchorage', name: 'fixture anchorage' },
      geometry: { type: 'Polygon', coordinates: [[[3.58, 52.0], [3.68, 52.0], [3.68, 52.05], [3.58, 52.05], [3.58, 52.0]]] },
    },
  ],
};

test.describe('Track A4 3D port twin (sea_twin_beta)', () => {
  test('opens lazily, draws ships and OSM geometry, and scrubs only to measured horizons', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWIN_ACCURACY) }));
    await page.route((u) => u.pathname.endsWith('/api/v1/sea-twin/port-twin') && u.searchParams.get('layer') === 'ships', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWIN_SHIPS) })
    );
    await page.route((u) => u.pathname.endsWith('/api/v1/sea-twin/port-twin') && u.searchParams.get('layer') === 'osm', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWIN_OSM) })
    );
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-twin').click();
    // Three ports on three continents.
    for (const code of ['NLRTM', 'SGSIN', 'USHOU']) await expect(page.getByTestId(`port-twin-open-${code}`)).toBeVisible();
    await page.getByTestId('port-twin-open-NLRTM').click();
    const twin = page.getByTestId('port-twin-3d');
    await expect(twin).toBeVisible({ timeout: 20_000 });
    await expect(twin).toHaveAttribute('data-webgl', 'ok', { timeout: 20_000 });
    await expect(twin).toHaveAttribute('data-ships', '7');
    await expect(twin).toHaveAttribute('data-walls', '4');
    await expect(twin).toHaveAttribute('data-anchorages', '1');
    await expect(twin).toHaveAttribute('data-berths', '1');
    await expect(page.getByTestId('port-twin-count-tug')).toContainText('1');
    await expect(twin).toContainText('OpenStreetMap');
    await expect(page.getByTestId('port-twin-horizon-6')).toBeDisabled();
    await proof(page, 'port-twin-3d-now.png');

    // Nearby ships turn into 3D models: none of these test ships has a model in this browser's
    // vault, so all get their type's model (or a plain silhouette if the model cannot be decoded).
    await page.getByTestId('port-twin-models').click();
    await expect
      .poll(async () => Number(await twin.getAttribute('data-models-class')) + Number(await twin.getAttribute('data-models-silhouette')), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(5);
    await expect(twin).toHaveAttribute('data-models-loading', 'false');
    await expect(twin).toHaveAttribute('data-models-own', '0');
    await expect(page.getByTestId('port-twin-model-stats')).toBeVisible();
    await proof(page, 'port-twin-3d-models.png');

    await page.getByTestId('port-twin-horizon-1').click();
    await expect(twin).toHaveAttribute('data-projected', '7');
    await expect(twin).toHaveAttribute('data-faded', '0');
    await proof(page, 'port-twin-3d-plus1h.png');

    await page.getByTestId('port-twin-close').click();
    await expect(twin).toHaveCount(0);
  });

  test('says so when the twin is not published yet', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWIN_ACCURACY) }));
    await page.route((u) => u.pathname.endsWith('/api/v1/sea-twin/port-twin'), (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'NOT_MEASURED_YET' }) })
    );
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-twin').click();
    await page.getByTestId('port-twin-open-NLRTM').click();
    await expect(page.getByTestId('port-twin-not-yet')).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('Track A2 strait queue on the map (sea_twin_beta)', () => {
  test('the queue tab marks the waiting ships of the map feed and moves the map to an area', async ({ page }) => {
    await page.route('**/api/v1/sea-twin/accuracy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACCURACY) }));
    await page.route('**/api/v1/sea-twin/queue', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(QUEUE) }));
    await openWithFlag(page);
    await page.getByTestId('sea-twin-tab-queue').click();
    const live = page.getByTestId('sea-twin-live-queue');
    await expect(live).toBeVisible();
    // Two stopped test ships sit in the Gibraltar box; the one under way and the one outside do not count.
    await expect(page.getByTestId('sea-twin-live-queue-gibraltar')).toHaveAttribute('data-count', '2');
    await expect(page.getByTestId('sea-twin-live-queue-bosphorus_approaches')).toHaveAttribute('data-count', '0');
    await expect(page.locator('[data-testid^="sea-twin-live-queue-"][data-count]')).toHaveCount(6);
    await page.getByTestId('sea-twin-live-queue-show-gibraltar').click();
    await page.waitForTimeout(1200);
    await proof(page, 'sea-twin-queue-on-map.png');
  });
});
