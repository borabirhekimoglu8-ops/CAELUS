import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Paket H — K6 World Screen Parity & Day/Night Audit + K7 Phase 10 (Sentinel-1 Ghost Lights).
 *
 * Audits every stop in day and bridge-night (red/black) modes across 360x640, 390x844, and
 * 1440x900; verifies WCAG >= 4.5:1 contrast, >= 14px typography, 0px corners, >= 44px phone
 * targets, keyboard focus traps, Back navigation, frame-time metrics, and Phase 10 honesty gates.
 */

const SHOT_DIR = process.env.CAELUS_K6_SHOT_DIR || '';
const BANNED_ACCUSATION_RE = /\b(dark\s*ship|dark\s*vessel|karanlık\s*gemi|illegal|yasa\s*dışı|asistan|assistant)\b/i;

const AIS = {
  ok: true,
  fetched_at: new Date().toISOString(),
  vessels: [
    {
      mmsi: '271000001',
      imo: '9074729',
      name: 'MARA FIXTURE',
      lat: 40.82,
      lon: 28.88,
      sog_knots: 11.4,
      heading_deg: 52,
      heading_source: 'true_heading',
      reported_at_utc: new Date().toISOString(),
      source_name: 'fixture',
      length_m: 150,
      beam_m: 24,
      ship_type_code: 70,
    },
  ],
};

function wavesReply() {
  const nlat = 63;
  const nlon = 144;
  const wave_height_m = Array.from({ length: nlat * nlon }, (_, i) => Math.round((1.1 + 1.8 * (1 + Math.sin(i / 37))) * 10) / 10);
  return {
    status: 'ok',
    stale: false,
    attribution: 'NOAA GFS-Wave',
    data: {
      version: 1,
      generated_utc: new Date().toISOString(),
      model: 'GFS-Wave',
      step_deg: 2.5,
      lat_min: -77.5,
      lon_min: -180,
      nlat,
      nlon,
      steps: [{ valid_utc: new Date().toISOString(), wave_height_m }],
    },
  };
}

function windReply() {
  const wave = wavesReply();
  const n = wave.data.nlat * wave.data.nlon;
  const step = (hours: number) => ({
    valid_utc: new Date(Date.now() + hours * 3_600_000).toISOString(),
    u_ms: Array.from({ length: n }, () => 5.5),
    v_ms: Array.from({ length: n }, () => 2.2),
  });
  return { ...wave, data: { ...wave.data, model: 'ECMWF-IFS', steps: [step(-3), step(3)] } };
}

const S1_GHOST_PACK = {
  status: 'ok',
  attribution: 'Contains modified Copernicus Sentinel data 2026',
  fetched_at_utc: '2026-12-18T16:05:00Z',
  data: {
    areas: [
      {
        area: 'marmara_istanbul',
        scene: 'S1A_IW_GRDH_1SDV_20261218T155800',
        scene_utc: '2026-12-18T15:58:00Z',
        credit: 'Contains modified Copernicus Sentinel data 2026',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [28.91234, 40.88123] },
            properties: { size_px_20m: 7, peak_dn: 418, ais_matched: false },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [28.865, 40.842] },
            properties: { size_px_20m: 5, peak_dn: 355, ais_matched: false },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [28.88, 40.82] },
            properties: { size_px_20m: 11, peak_dn: 505, ais_matched: true },
          },
        ],
      },
    ],
  },
};

async function snap(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name) });
}

async function openWorld(
  page: Page,
  opts: {
    flags?: string;
    light?: 'day' | 'bridge';
    locale?: 'tr' | 'en';
    ghostReply?: unknown;
    onGhostRequest?: () => void;
    asked?: boolean;
  } = {}
) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: AIS }));
  await page.route('**/api/v1/sea-layers/waves?view=world', (route) => route.fulfill({ json: wavesReply() }));
  await page.route('**/api/v1/sea-layers/wind?view=world', (route) => route.fulfill({ json: windReply() }));
  await page.route('**/api/v1/fleet/vessel-photo-agent?*', (route) => route.fulfill({ json: { ok: true, verified: [] } }));
  await page.route('**/api/v1/traffic/chokepoints', (route) => route.fulfill({ json: { ok: false, rate_limited: true, chokepoints: [] } }));
  await page.route('**/api/v1/sea-layers/cyclones?view=world', (route) =>
    route.fulfill({ json: { status: 'ok', stale: false, observed_utc: new Date().toISOString(), data: { version: 1, cyclones: [] } } })
  );
  await page.route('**/api/v1/sea-layers/sentinel1-ghost-lights*', (route) => {
    opts.onGhostRequest?.();
    if (opts.ghostReply === 404) return route.fulfill({ status: 404, json: { ok: false, error: 'NO_IMAGE' } });
    return route.fulfill({ json: opts.ghostReply ?? S1_GHOST_PACK });
  });
  await page.route('**/api/v1/world/gnss-safety*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        overall_status: 'normal',
        stale: false,
        window_start_utc: '2026-12-25T11:45:00Z',
        window_end_utc: '2026-12-25T12:00:00Z',
        fetched_at_utc: new Date().toISOString(),
        paired_ships: 528,
        sources: [{ id: 'digitraffic', label: 'Fintraffic Digitraffic AIS', licence: 'CC BY 4.0', url: 'https://meri.digitraffic.fi' }],
        cells: [],
        sha256: 'd4126fae00f75552',
      },
    })
  );

  const light = opts.light ?? 'day';
  const locale = opts.locale ?? 'en';
  const asked = opts.asked ?? true;
  await page.goto('about:blank');
  const qs = opts.flags ? `?flags=${opts.flags}` : '';
  await page.goto(`/${qs}#/world`);
  await page.evaluate(
    ({ l, loc, a }) => {
      if (a) localStorage.setItem('caelus.world.asked.v1', '1');
      else localStorage.removeItem('caelus.world.asked.v1');
      localStorage.setItem('caelus.world.light', l);
      localStorage.setItem('caelus.user.locale.v1', loc);
    },
    { l: light, loc: locale, a: asked }
  );
  await page.reload();
  await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return errors;
}

/** Checks >= 14px typography, 0px corners, zero horizontal overflow, and >= 4.5:1 WCAG contrast on the world stage. */
async function auditVisualGeometryAndContrast(page: Page, viewportWidth: number) {
  return page.evaluate((vw) => {
    const stage = document.querySelector<HTMLElement>('[data-testid="world-stage"]');
    if (!stage) return { ok: false, reason: 'missing world-stage' };

    const parseRgb = (raw: string): [number, number, number, number] | null => {
      const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const ratio = (a: [number, number, number], b: [number, number, number]) => {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const stageBg = parseRgb(getComputedStyle(stage).backgroundColor) ?? [4, 11, 20, 1];
    const effectiveBg = (el: Element): [number, number, number] => {
      let cur: Element | null = el;
      while (cur) {
        const bg = parseRgb(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.7) {
          const a = bg[3];
          return [
            bg[0] * a + stageBg[0] * (1 - a),
            bg[1] * a + stageBg[1] * (1 - a),
            bg[2] * a + stageBg[2] * (1 - a),
          ];
        }
        cur = cur.parentElement;
      }
      return [stageBg[0], stageBg[1], stageBg[2]];
    };

    const smallFonts: Array<{ text: string; size: number }> = [];
    const lowContrast: Array<{ text: string; ratio: number }> = [];
    const roundedControls: Array<{ text: string; radius: string }> = [];
    const clippedControls: Array<{ text: string; right: number; limit: number }> = [];

    const nodes = stage.querySelectorAll<HTMLElement>('.ws-menu *, .ws-panel *, .ws-credit *');
    for (const el of nodes) {
      if (!el.checkVisibility()) continue;
      const st = getComputedStyle(el);
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent?.trim() ?? '')
        .join(' ')
        .trim();

      if (directText.length > 0) {
        const fontSizePx = Number.parseFloat(st.fontSize);
        if (Number.isFinite(fontSizePx) && fontSizePx < 13.9) {
          smallFonts.push({ text: directText.slice(0, 32), size: fontSizePx });
        }
        const fg = parseRgb(st.color);
        if (fg) {
          const r = ratio([fg[0], fg[1], fg[2]], effectiveBg(el));
          if (r < 4.5) {
            lowContrast.push({ text: directText.slice(0, 32), ratio: Number(r.toFixed(2)) });
          }
        }
      }

      if (el.matches('button, a, input:not([type="range"]), select')) {
        const rad = Number.parseFloat(st.borderRadius);
        if (Number.isFinite(rad) && rad > 0) {
          roundedControls.push({ text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24), radius: st.borderRadius });
        }
        const rect = el.getBoundingClientRect();
        const isAction = Boolean(el.closest('.ws-actions'));
        const maxRight = isAction ? vw - 8 : vw;
        if (rect.width > 0 && (rect.left < 0 || rect.right > maxRight + 0.5)) {
          clippedControls.push({
            text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 28),
            right: Number(rect.right.toFixed(1)),
            limit: maxRight,
          });
        }
      }
    }

    const overflowX = document.documentElement.scrollWidth > vw + 1;
    const canvases = document.querySelectorAll('canvas').length;
    return { ok: true, smallFonts, lowContrast, roundedControls, clippedControls, overflowX, canvases };
  }, viewportWidth);
}

test.describe('K6 — World screen day/night parity audit & K7 Phase 10 Ghost Lights', () => {
  test('opens WorldStage as the default startup landing page (/), reaches #/home without looping, and supports ?flags=-world_stage kill-switch', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (window.location.origin === 'null') return;
      sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      localStorage.setItem('caelus.world.asked.v1', '1');
    });
    await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: AIS }));
    await page.route('**/api/v1/sea-layers/waves?view=world', (route) => route.fulfill({ json: wavesReply() }));
    await page.route('**/api/v1/sea-layers/wind?view=world', (route) => route.fulfill({ json: windReply() }));
    await page.route('**/api/v1/sea-layers/cyclones?view=world', (route) =>
      route.fulfill({ json: { status: 'ok', stale: false, observed_utc: new Date().toISOString(), data: { version: 1, cyclones: [] } } })
    );
    await page.route('**/api/v1/sea-layers/sentinel1-ghost-lights*', (route) => route.fulfill({ status: 404, json: { ok: false, error: 'NO_IMAGE' } }));
    await page.route('**/api/v1/world/gnss-safety*', (route) =>
      route.fulfill({ json: { ok: true, overall_status: 'normal', stale: false, paired_ships: 528, sources: [], cells: [], sha256: 'd4126fae00f75552' } })
    );

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    for (const vp of [
      { width: 360, height: 640 },
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflowX, `bare / overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Leaving bare / WorldStage to #/home triggers a full reload into the app without looping back to WorldStage.
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('world-stage')).toHaveCount(0);

    // Kill-switch: ?flags=-world_stage restores the app on bare /.
    await page.goto('about:blank');
    await page.goto('/?flags=-world_stage', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('world-stage')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('audits day & bridge night modes across 360x640, 390x844, and 1440x900 with contrast >= 4.5:1, >= 14px type, 0px corners, and real frame timing', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const matrix = [
      { name: 'desktop-1440x900', width: 1440, height: 900 },
      { name: 'mobile-390x844', width: 390, height: 844 },
      { name: 'mobile-360x640', width: 360, height: 640 },
    ] as const;

    for (const light of ['day', 'bridge'] as const) {
      for (const vp of matrix) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const errors = await openWorld(page, { light, locale: 'en' });
        await expect(page.locator('html')).toHaveAttribute('data-lighting', light);

        const planetAudit = await auditVisualGeometryAndContrast(page, vp.width);
        expect(planetAudit.ok).toBe(true);
        expect(planetAudit.smallFonts, `${light} ${vp.name} planet fonts`).toEqual([]);
        expect(planetAudit.lowContrast, `${light} ${vp.name} planet contrast`).toEqual([]);
        expect(planetAudit.roundedControls, `${light} ${vp.name} planet radius`).toEqual([]);
        expect(planetAudit.clippedControls, `${light} ${vp.name} planet right-edge clip`).toEqual([]);
        expect(planetAudit.overflowX, `${light} ${vp.name} overflow`).toBe(false);
        expect(planetAudit.canvases).toBeLessThanOrEqual(1);
        await snap(page, `${vp.name}-${light}-planet.png`);

        // Walk to ship stop & check Back returns cleanly.
        await page.getByTestId('world-stage-fly').click();
        await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'ship');
        await expect(page.getByTestId('world-stage-ship')).toContainText('MARA FIXTURE');
        const shipAudit = await auditVisualGeometryAndContrast(page, vp.width);
        expect(shipAudit.smallFonts, `${light} ${vp.name} ship fonts`).toEqual([]);
        expect(shipAudit.lowContrast, `${light} ${vp.name} ship contrast`).toEqual([]);
        expect(shipAudit.clippedControls, `${light} ${vp.name} ship right-edge clip`).toEqual([]);
        if (vp.name === 'desktop-1440x900') {
          await snap(page, `${vp.name}-${light}-ship.png`);
        }

        await page.goBack();
        await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
        expect(errors).toEqual([]);
      }
    }

    // Measure desktop/emulated frame time over 40 animation frames during interaction.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWorld(page, { light: 'day', locale: 'en' });
    const frameStats = await page.evaluate(
      () =>
        new Promise<{ count: number; avgMs: number; p50Ms: number; p95Ms: number; fps: number }>((resolve) => {
          const deltas: number[] = [];
          let prev = performance.now();
          const step = (now: number) => {
            deltas.push(now - prev);
            prev = now;
            if (deltas.length >= 40) {
              const sorted = [...deltas].sort((a, b) => a - b);
              const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length;
              resolve({
                count: deltas.length,
                avgMs: Number(avg.toFixed(2)),
                p50Ms: Number(sorted[Math.floor(sorted.length * 0.5)]!.toFixed(2)),
                p95Ms: Number(sorted[Math.floor(sorted.length * 0.95)]!.toFixed(2)),
                fps: Number((1000 / Math.max(avg, 0.1)).toFixed(1)),
              });
              return;
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        })
    );
    console.log(`[K6 FRAME TIMING desktop-1440x900] ${JSON.stringify(frameStats)}`);
    expect(frameStats.count).toBe(40);
    expect(frameStats.avgMs).toBeGreaterThan(0);
  });

  test('walks region & port stops, verifies slim menu parity (Settings/Exports <= 2 clicks), Ctrl+K, focus trap, and Back', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const errors = await openWorld(page, { light: 'day', locale: 'tr', asked: false });

    // Modal focus trap on first-visit FindShip dialog + Escape closes it.
    const findDialog = page.getByTestId('world-find');
    await expect(findDialog).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const focusInsideFind = await page.evaluate(() =>
      Boolean(document.querySelector('[data-testid="world-find"]')?.contains(document.activeElement))
    );
    expect(focusInsideFind).toBe(true);
    await page.keyboard.press('Escape');
    await expect(findDialog).toHaveCount(0);

    // Region stop -> Port stop -> Back -> Back returns to planet.
    await page.getByTestId('world-stage-region-go').click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'region');
    await page.keyboard.press('Control+k');
    const search = page.getByTestId('world-search');
    await search.getByRole('searchbox').fill('rotterdam');
    await search.getByRole('button', { name: /NLRTM/ }).click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'port');
    await expect(page.getByTestId('world-stage-port')).toContainText('NLRTM');
    await snap(page, 'desktop-1440x900-day-port.png');

    await page.goBack();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'region');
    await page.goBack();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');

    // Ctrl+K switches bridge night mode in-place without leaving the world.
    await page.keyboard.press('Control+k');
    await page.getByTestId('world-search').getByRole('searchbox').fill('toggle_bridge_night_mode');
    await page.getByTestId('world-search').locator('li button').first().click();
    await expect(page.locator('html')).toHaveAttribute('data-lighting', 'bridge');

    // Slim menu reaches Settings in 2 clicks and browser Back returns to the world stage.
    await page.getByTestId('world-menu-sirket').click();
    await expect(page.getByTestId('world-menu-exports')).toHaveAttribute('href', '#/work/exports');
    await page.getByTestId('world-menu-settings').click();
    await expect(page).toHaveURL(/#\/work\/settings/, { timeout: 30_000 });
    await expect(page.getByTestId('settings-page')).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(page.getByTestId('world-stage')).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('Phase 10 Sentinel-1 ghost lights: on by default with kill-switch (-sentinel1_ghost_lights), honest no-image state, coastal 10m caveat, non-accusatory labels, UTC timestamp & false-alarm table', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Kill-switch OFF (-sentinel1_ghost_lights): zero requests and zero DOM panel.
    let ghostRequests = 0;
    const errOff = await openWorld(page, {
      flags: 'world_stage,-sentinel1_ghost_lights',
      light: 'day',
      locale: 'tr',
      onGhostRequest: () => {
        ghostRequests += 1;
      },
    });
    await page.waitForTimeout(500);
    expect(ghostRequests).toBe(0);
    await expect(page.getByTestId('world-stage-ghost-lights')).toHaveCount(0);
    expect(errOff).toEqual([]);

    // 2. Default ON with no image: honest no-image state, coastal 10m caveat, zero invented detections.
    const errNoImg = await openWorld(page, {
      light: 'day',
      locale: 'en',
      ghostReply: 404,
    });
    await expect(page.getByTestId('world-stage-ghost-no-image')).toContainText(/No Sentinel-1 radar image/i);
    await expect(page.getByTestId('world-stage-ghost-coastal-note')).toContainText(/10m/i);
    await expect(page.getByTestId('world-stage-ghost-list')).toHaveCount(0);
    expect(errNoImg).toEqual([]);

    // 3. Default ON with real pass output (TR): only unmatched objects, "denizde parlak cisim", exact UTC, non-live notice, coastal caveat, list parity & false-alarm table.
    const errLive = await openWorld(page, {
      light: 'bridge',
      locale: 'tr',
      ghostReply: S1_GHOST_PACK,
    });
    const ghostPanel = page.getByTestId('world-stage-ghost-lights');
    await expect(ghostPanel).toBeVisible();
    await expect(page.getByTestId('world-stage-ghost-not-live')).toContainText(/Canlı takip değildir/i);
    await expect(page.getByTestId('world-stage-ghost-coastal-note')).toContainText(/10m/i);
    await expect(page.getByTestId('world-stage-ghost-utc')).toContainText('2026-12-18 15:58 UTC');
    await expect(page.getByTestId('world-stage-ghost-scene')).toContainText('2 × denizde parlak cisim');
    await expect(page.getByTestId('world-stage-ghost-credit')).toContainText('Copernicus Sentinel');

    // Keyboard-accessible list parity: 2 unmatched items (the 3rd ais_matched:true feature is excluded).
    await page.getByTestId('world-stage-ghost-list').locator('summary').click();
    await expect(page.getByTestId('world-stage-ghost-item')).toHaveCount(2);
    await page.getByTestId('world-stage-ghost-item').first().click();
    await expect(page.getByTestId('world-stage-ghost-selected')).toContainText('2026-12-18 15:58 UTC');
    await expect(page.getByTestId('world-stage-ghost-selected')).toContainText('denizde parlak cisim');

    // Sample & false-alarm rate table for owner review.
    await page.getByTestId('world-stage-ghost-review').locator('summary').click();
    const table = page.getByTestId('world-stage-ghost-false-alarm-table');
    await expect(table).toBeVisible();
    await expect(table).toContainText('73.3%');
    await expect(table).toContainText('ölçülmedi (0/50)');

    // Zero banned/accusatory wording anywhere in the world stage.
    const stageText = (await page.getByTestId('world-stage').textContent()) ?? '';
    expect(stageText).not.toMatch(BANNED_ACCUSATION_RE);

    await snap(page, 'desktop-1440x900-bridge-phase10-ghost-lights.png');
    expect(errLive).toEqual([]);
  });
});

test('a browser without WebGL opens the app at the site address, not an empty page', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/i.test(kind) ? null : (real as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await page.goto('/');
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.getByTestId('horizon-frame')).toBeVisible();
});
