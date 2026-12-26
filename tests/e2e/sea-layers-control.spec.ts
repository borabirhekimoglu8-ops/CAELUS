import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { companyAnswer } from './companyFixture';

/**
 * Prompt 13 §5 (Track D) acceptance in a real browser: `sea_layers` is on by default (Paket O),
 * every layer toggles, shows its source and time, degrades to "bilinmiyor" when its feed fails,
 * obeys 0px geometry / >= 14px text / >= 4.5:1 contrast / zero overlap / WebGLRenderer <= 1,
 * and hides cleanly via `?flags=-sea_layers`.
 */

const PROOF_DIR = process.env.CAELUS_SEA_LAYERS_PROOF_DIR || '';
async function proof(page: Page, name: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, name) });
}

const LAYERS = ['waves', 'wind', 'cyclones', 'wrecks', 'sentinel2', 'stations'] as const;

async function launchPassage(page: Page, url = '/#/home') {
  await page.addInitScript(() => {
    window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  // The map scene mounts only after a passage is launched (same flow as simulator-csp-gate).
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('button').first().click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
}

async function openDefault(page: Page) {
  await launchPassage(page, '/#/home');
  await page.getByTestId('map-controls-toggle').click();
  await expect(page.getByTestId('sea-layers-toggle')).toBeVisible({ timeout: 20_000 });

  // Closed state: 0px corners, >= 14px text, zero overlap with sibling map controls, single WebGL canvas.
  const closedAudit = await page.evaluate(() => {
    const toggle = document.querySelector<HTMLElement>('[data-testid="sea-layers-toggle"]');
    if (!toggle) return { error: 'missing toggle' };
    const tr = toggle.getBoundingClientRect();
    const cs = getComputedStyle(toggle);
    const overlaps: string[] = [];
    for (const id of ['map-v5-controls-bar', 'sea-twin-toggle', 'navwarnings-map-toggle', 'cpa-risk-toggle']) {
      const other = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (!other) continue;
      const or = other.getBoundingClientRect();
      if (or.width === 0 || or.height === 0) continue;
      const hit = tr.left < or.right && tr.right > or.left && tr.top < or.bottom && tr.bottom > or.top;
      if (hit) overlaps.push(id);
    }
    const mapCanvases = document.querySelectorAll('[data-testid="passage-map-canvas"] canvas').length;
    return {
      borderRadius: cs.borderRadius,
      fontSize: parseFloat(cs.fontSize),
      overlaps,
      mapCanvases,
    };
  });
  expect(closedAudit).not.toHaveProperty('error');
  expect(closedAudit.borderRadius).toBe('0px');
  expect(closedAudit.fontSize).toBeGreaterThanOrEqual(14);
  expect(closedAudit.overlaps).toEqual([]);
  expect(closedAudit.mapCanvases).toBeLessThanOrEqual(1);
  await proof(page, 'sea-layers-closed-1440x900.png');

  await page.getByTestId('sea-layers-toggle').click();
  await expect(page.getByTestId('sea-layers-drawer')).toBeVisible();
}

async function assertDrawerGeometryAndContrast(page: Page) {
  const drawerAudit = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="sea-layers-control"]');
    const drawer = document.querySelector<HTMLElement>('[data-testid="sea-layers-drawer"]');
    if (!root || !drawer) return { error: 'missing drawer' };
    const nonZeroRadius: string[] = [];
    const smallText: string[] = [];
    for (const el of [drawer, ...drawer.querySelectorAll<HTMLElement>('button, input, span, strong, label')]) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.borderRadius && cs.borderRadius !== '0px') {
        nonZeroRadius.push(`${el.tagName}:${cs.borderRadius}`);
      }
      const hasDirectText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (hasDirectText && !el.closest('[data-testid="trust-dot"]') && parseFloat(cs.fontSize) < 14) {
        smallText.push(`${el.tagName}:${cs.fontSize}:${el.textContent?.trim().slice(0, 20)}`);
      }
    }
    const dr = drawer.getBoundingClientRect();
    const topBar = document.querySelector<HTMLElement>('[data-testid="map-v5-controls-bar"]')?.getBoundingClientRect();
    const hitsTopBar = topBar
      ? dr.left < topBar.right && dr.right > topBar.left && dr.top < topBar.bottom && dr.bottom > topBar.top
      : false;
    const mapCanvases = document.querySelectorAll('[data-testid="passage-map-canvas"] canvas').length;
    return {
      nonZeroRadius,
      smallText,
      hitsTopBar,
      zIndex: Number(getComputedStyle(root).zIndex),
      mapCanvases,
    };
  });
  expect(drawerAudit).not.toHaveProperty('error');
  expect(drawerAudit.nonZeroRadius).toEqual([]);
  expect(drawerAudit.smallText).toEqual([]);
  expect(drawerAudit.hitsTopBar).toBe(false);
  expect(drawerAudit.zIndex).toBeGreaterThan(12);
  expect(drawerAudit.mapCanvases).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .include('[data-testid="sea-layers-control"]')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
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

test.describe('Track D sea layers (sea_layers — default ON)', () => {
  test('every layer degrades to bilinmiyor when its feed fails', async ({ page }) => {
    await page.route('**/api/v1/sea-layers/**', (route) => route.fulfill({ status: 503, body: 'down' }));
    await openDefault(page);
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
    await assertDrawerGeometryAndContrast(page);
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
    await openDefault(page);
    for (const id of ['waves', 'wind', 'cyclones', 'stations']) {
      await page.getByTestId(`sea-layer-toggle-${id}`).check();
      await expect(page.getByTestId(`sea-layer-row-${id}`)).toHaveAttribute('data-layer-status', 'ok', { timeout: 10_000 });
      await expect(page.getByTestId(`sea-layer-source-${id}`)).toContainText(`${id} attribution`);
      await expect(page.getByTestId(`sea-layer-source-${id}`)).toContainText('UTC');
    }
    await expect(page.getByTestId('sea-layer-row-cyclones')).toContainText(/Şu an etkin tropik fırtına yok|No active tropical cyclone/);
    await assertDrawerGeometryAndContrast(page);
    await proof(page, 'sea-layers-feeds-up-1440x900.png');
  });

  test('kill-switch ?flags=-sea_layers hides the control cleanly', async ({ page }) => {
    await launchPassage(page, '/?flags=-sea_layers#/home');
    await expect(page.getByTestId('sea-layers-toggle')).toHaveCount(0);
    await expect(page.getByTestId('sea-layers-control')).toHaveCount(0);
  });
});

const SAMPLE_SHIP_PHOTO = path.resolve(process.cwd(), 'tests/fixtures/shipyard/foto-eckero.jpg');

async function openFleetRegistryPhotos(page: Page, url = '/#/fleet') {
  let savedNote: {
    photo_id: string;
    kind: 'damage' | 'rust' | 'damage_and_rust' | 'none';
    note: string;
    drafted_by_model: string | null;
    confirmed_by: string;
    confirmed_by_name: string;
    confirmed_at: string;
  } | null = null;
  let saveCalls = 0;
  const photoBytes = fs.readFileSync(SAMPLE_SHIP_PHOTO);

  await page.addInitScript(() => {
    window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
  });
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: companyAnswer('/api/v1/auth/me') }));
  await page.route('**/api/v1/companies/**', async (route) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (pathname === '/api/v1/companies/cmp_1/ships/shp_1' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          ok: true,
          ship: { id: 'shp_1', company_id: 'cmp_1', field_sources: {}, imo: '9074729', name: 'TEST VESSEL', deadweight_t: 5000, flag_iso2: 'TR', status: 'active' },
          photos: [{ id: 'pho_1', ship_id: 'shp_1', view: 'starboard', caption: 'Istanbul drydock', is_primary: true, created_at: '2026-12-20T09:00:00Z' }],
        },
      });
    }
    if (pathname === '/api/v1/companies/cmp_1/ships/shp_1/photos/pho_1' && req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'image/jpeg', body: photoBytes });
    }
    if (pathname === '/api/v1/companies/cmp_1/ships/shp_1/photos/pho_1/note') {
      if (req.method() === 'GET') {
        return route.fulfill({ json: { ok: true, note: savedNote } });
      }
      if (req.method() === 'PUT') {
        saveCalls += 1;
        const body = req.postDataJSON() as { kind: 'damage' | 'rust' | 'damage_and_rust' | 'none'; note: string; drafted_by_model: string | null };
        savedNote = {
          photo_id: 'pho_1',
          kind: body.kind,
          note: body.note,
          drafted_by_model: body.drafted_by_model ?? null,
          confirmed_by: 'usr_1',
          confirmed_by_name: 'Test Owner',
          confirmed_at: '2026-12-25T15:00:00Z',
        };
        return route.fulfill({ json: { ok: true, note: savedNote } });
      }
    }
    if (pathname === '/api/v1/companies/cmp_1/ships/shp_1/photos/pho_1/note-draft' && req.method() === 'POST') {
      return route.fulfill({
        json: {
          ok: true,
          draft: { kind: 'rust', note: 'Sancak baş omuzlukta su hattı üzerinde yüzey pası görülüyor.' },
          model: '@cf/google/gemma-4-26b-a4b-it',
          stored: false,
        },
      });
    }
    const ans = companyAnswer(pathname);
    if (ans !== null) return route.fulfill({ json: ans });
    return route.fulfill({ status: 200, json: { ok: true } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('fleet-open-workshop')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('fleet-open-workshop').click();
  const stage2 = page.getByTestId('fleet-stage-card-2');
  await expect(stage2).toBeVisible({ timeout: 20_000 });
  // Wait for CompanyWorkspace auth hydration (which mounts FleetRegistry and auto-opens stage 2)
  // before deciding whether stage 2 still needs a manual toggle click.
  const registry = page.getByTestId('fleet-registry');
  await expect(registry).toBeAttached({ timeout: 20_000 });
  if (!(await registry.isVisible())) {
    await stage2.locator('button.fleet-wp-head').first().click();
  }
  await expect(registry).toBeVisible({ timeout: 15_000 });
  const shipRow = page.getByTestId('fleet-registry-ship-9074729');
  await expect(shipRow).toBeVisible({ timeout: 20_000 });
  await shipRow.getByRole('button', { name: /^(Fotoğraflar|Photos)$/ }).click();
  await expect(page.getByTestId('fleet-ship-photos-9074729')).toBeVisible({ timeout: 15_000 });
  return { getSaveCalls: () => saveCalls };
}

test.describe('Photo damage note (photo_damage_note — default ON)', () => {
  test('renders by default under fleet photos, drafts without saving, confirms with member name, and passes contrast/0px checks', async ({ page }) => {
    const tracker = await openFleetRegistryPhotos(page, '/#/fleet');
    const noteBox = page.getByTestId('photo-damage-note');
    await expect(noteBox).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('photo-damage-note-draft').click();
    await expect(page.getByTestId('photo-damage-note-draft-notice')).toBeVisible({ timeout: 10_000 });
    expect(tracker.getSaveCalls()).toBe(0);
    await page.getByTestId('fleet-ship-photos-9074729').scrollIntoViewIfNeeded();
    await proof(page, 'fleet-registry-photo-damage-note-draft-1440x900.png');

    await page.getByTestId('photo-damage-note-confirm').click();
    await expect(page.getByTestId('photo-damage-note-saved')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('photo-damage-note-saved')).toContainText('Test Owner');
    expect(tracker.getSaveCalls()).toBe(1);
    await proof(page, 'fleet-registry-photo-damage-note-1440x900.png');

    const radiusIssues = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="fleet-ship-photos-9074729"]');
      if (!root) return ['missing'];
      const bad: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('figure, img, button, select, textarea')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const br = getComputedStyle(el).borderRadius;
        if (br && br !== '0px') bad.push(`${el.tagName}:${br}`);
      }
      return bad;
    });
    expect(radiusIssues).toEqual([]);

    const axe = await new AxeBuilder({ page })
      .include('[data-testid="fleet-ship-photos-9074729"]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  test('kill-switch ?flags=-photo_damage_note hides the damage note block cleanly', async ({ page }) => {
    await openFleetRegistryPhotos(page, '/?flags=-photo_damage_note#/fleet');
    await expect(page.getByTestId('photo-damage-note')).toHaveCount(0);
  });
});
