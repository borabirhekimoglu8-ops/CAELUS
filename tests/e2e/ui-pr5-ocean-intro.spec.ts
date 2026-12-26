import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { serveNightLightTiles } from './nightLightsTiles';
import { buildStraitFixture } from './straitFixture';

const PROOF_DIR = process.env.CAELUS_PR5_PROOF_DIR || '';

async function maybeCaptureProof(page: import('@playwright/test').Page, filename: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, filename), animations: 'allow' });
}

async function attachPageErrorGuards(page: import('@playwright/test').Page) {
  await serveNightLightTiles(page);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (
        process.env.CAELUS_REQUIRE_LIVE_CARBON !== '1' &&
        (txt.includes('127.0.0.1:8787') || txt.includes('ERR_CONNECTION_REFUSED'))
      ) {
        return;
      }
      consoleErrors.push(txt);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  return () => {
    expect(failedResponses, `HTTP >=400 failures: ${failedResponses.join(' ; ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
  };
}

test.describe('Task 11 PR 5 (`ocean_intro`) — Deep-Ocean Intro, Living Logo, Approved Covers, Ocean Studio, Map Life, 3D Port Approach & Ship Bell', () => {
  test('verifies byte-identical sacred emblem, approved covers, skippable intro and once-per-session guard', async ({
    page,
    request,
  }) => {
    const assertClean = await attachPageErrorGuards(page);

    // 1. Sacred emblem served over HTTP must be byte-identical to public/brand/caelus-logo.svg
    const diskLogo = fs.readFileSync(
      path.resolve(process.cwd(), 'public', 'brand', 'caelus-logo.svg')
    );
    const diskSha = crypto.createHash('sha256').update(diskLogo).digest('hex');
    const httpLogoRes = await request.get('/brand/caelus-logo.svg');
    expect(httpLogoRes.status()).toBe(200);
    const httpLogoBuf = await httpLogoRes.body();
    const httpSha = crypto.createHash('sha256').update(httpLogoBuf).digest('hex');
    expect(httpSha).toBe(diskSha);

    for (const assetUrl of ['/brand/kapak-bogaz.jpg', '/brand/kapak-fleet-studio.jpg']) {
      const r = await request.get(assetUrl);
      expect(r.status(), `Approved cover asset ${assetUrl}`).toBe(200);
    }

    // 2. Fresh-session Deep-Ocean Intro (skippable, 0 extra canvases, once per session).
    // Hold the page clock while asserting the overlay and clicking Skip so a busy runner
    // cannot auto-dissolve the 2.05 s overlay before the Skip click lands.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    await page.goto('/?force_ocean_intro=1#/passage', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('ocean-intro-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('ocean-stage-sacred-logo')).toBeVisible();
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);
    await page.getByTestId('ocean-intro-skip-btn').click();
    await expect(page.getByTestId('ocean-intro-overlay')).toBeHidden({ timeout: 5_000 });
    await page.clock.resume();

    // Once per session: reload without force_ocean_intro does not replay
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await expect(page.getByTestId('ocean-intro-overlay')).toBeHidden();

    assertClean();
  });

  test('verifies automatic 2-3 s dissolve on live clock and reduced-motion static intro', async ({
    page,
  }) => {
    const assertClean = await attachPageErrorGuards(page);

    // Capture live intro frame + verify automatic 2-3 s dissolve into the map on an unmocked clock
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?force_ocean_intro=1#/passage', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('ocean-intro-overlay')).toBeVisible({ timeout: 10_000 });
    await maybeCaptureProof(page, 'intro-active-1440x900.png');
    await expect(page.getByTestId('ocean-intro-overlay')).toBeHidden({ timeout: 6_000 });

    // Reduced motion shows static intro version.
    // The overlay lives for 2.05 s (setTimeout under reduced motion). A busy runner can stall
    // longer than that after a reload, so hold the clock while checking it; this runs last on
    // this page so the installed clock never leaks into subsequent map/Axe tests.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('ocean-intro-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('ocean-intro-overlay')).toHaveAttribute(
      'data-reduced-motion',
      'true'
    );
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('ocean-intro-overlay')).toBeHidden({ timeout: 5_000 });
    await page.clock.resume();
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    assertClean();
  });

  test('verifies core:* logo states, ship-bell toggle, living covers and 3D port approach', async ({
    page,
  }) => {
    const assertClean = await attachPageErrorGuards(page);
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });

    // 3. Logo as Çekirdek's face: core:thinking -> core:answering -> core:idle
    const railHalo = page.getByTestId('rail-sacred-logo-halo');
    await expect(railHalo).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('core:thinking')));
    await expect(railHalo).toHaveAttribute('data-core-state', 'thinking');
    await maybeCaptureProof(page, 'logo-core-thinking-1440x900.png');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('core:answering')));
    await expect(railHalo).toHaveAttribute('data-core-state', 'answering');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('core:idle')));
    await expect(railHalo).toHaveAttribute('data-core-state', 'idle');

    // 4. Settings -> Critical Alert Ship-Bell toggle persists
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    const bellBtn = page.getByTestId('settings-ship-bell-toggle');
    await expect(bellBtn).toBeVisible();
    await bellBtn.click();
    await expect(bellBtn).toBeChecked();
    expect(
      await page.evaluate(() => window.localStorage.getItem('caelus_a11y_ship_bell_v1'))
    ).toBe('1');
    await bellBtn.click();
    await expect(bellBtn).not.toBeChecked();
    await page.getByTestId('work-page-back').click();

    // 5. Bosphorus Living Cover on Straits & Sea Watch (0px geometry, naturalWidth > 0, canvas <= 1)
    // The cover needs a strait answer; the live source may be silent, so the test gives its own.
    await page.route('**/api/v1/traffic/strait-watch*', (route) =>
      route.fulfill({ json: buildStraitFixture(4, 2) })
    );
    await page.goto('/#/worldmonitor', { waitUntil: 'domcontentloaded' });
    const bosphorusCover = page.getByTestId('living-cover-bosphorus');
    await expect(bosphorusCover).toBeVisible({ timeout: 12_000 });
    await page.waitForTimeout(300);
    const bosphorusCheck = await bosphorusCover.evaluate((el) => {
      const img = el.querySelector('img');
      const st = getComputedStyle(el);
      return {
        complete: Boolean(img?.complete),
        naturalWidth: img?.naturalWidth ?? 0,
        borderRadius: st.borderRadius,
        canvasCount: document.querySelectorAll('canvas').length,
      };
    });
    expect(bosphorusCheck.complete && bosphorusCheck.naturalWidth > 0).toBe(true);
    expect(bosphorusCheck.borderRadius).toBe('0px');
    expect(bosphorusCheck.canvasCount).toBeLessThanOrEqual(1);
    await maybeCaptureProof(page, 'cover-bosphorus-1440x900.png');

    // 6. Fleet Studio Living Cover + Deep-Ocean Studio Backdrop (via Horizon Fleet workshop, canvas <= 1)
    await page.goto('/#/fleet', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('fleet-horizon')).toBeVisible({ timeout: 12_000 });
    await page.getByTestId('fleet-other-ways-open').click();
    const studioCover = page.getByTestId('living-cover-fleet-studio');
    await expect(studioCover).toBeVisible({ timeout: 12_000 });
    await expect(page.getByTestId('studio-ocean-backdrop')).toBeAttached({ timeout: 12_000 });
    await page.waitForTimeout(300);
    const studioCheck = await studioCover.evaluate((el) => {
      const img = el.querySelector('img');
      const st = getComputedStyle(el);
      return {
        complete: Boolean(img?.complete),
        naturalWidth: img?.naturalWidth ?? 0,
        borderRadius: st.borderRadius,
        canvasCount: document.querySelectorAll('canvas').length,
      };
    });
    expect(studioCheck.complete && studioCheck.naturalWidth > 0).toBe(true);
    expect(studioCheck.borderRadius).toBe('0px');
    expect(studioCheck.canvasCount).toBeLessThanOrEqual(1);
    await maybeCaptureProof(page, 'cover-fleet-studio-1440x900.png');

    // 7. Map Life HUD + 3D Port Approach Scene with Berth/Pilot/Anchorage & Document Countdown
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('origin-port-trigger').click();
    await page.getByText('Seferihisar / Sigacik (Teos)').click();
    await page.getByTestId('dest-port-trigger').click();
    await page.getByText('Samos (Vathy)').click();
    await page.getByTestId('launch-passage-btn').click();

    await expect(page.getByTestId('map-ocean-life-hud')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('map-wind-flow-svg')).toBeVisible();
    await page.getByTestId('map-controls-toggle').click();
    await page.getByTestId('map-port-approach-btn').click();
    await expect(page.getByTestId('port-approach-doc-countdown')).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);
    await maybeCaptureProof(page, 'port-approach-3d-1440x900.png');

    assertClean();
  });

  test('verifies WCAG AA contrast across night, dusk and day and 390x844 mobile zero overflow', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const assertClean = await attachPageErrorGuards(page);
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });

    // 8. WCAG AA Contrast across night / dusk / day & 390x844 mobile zero overflow
    await page.getByTestId('header-caelus-logo').click();
    await page.waitForTimeout(250);
    for (const mode of ['night', 'dusk', 'day'] as const) {
      await page.getByTestId('frame-menu-btn').click();
      await page.getByTestId('topbar-tools-drawer-btn').click();
      await expect(page.getByTestId('settings-page')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator('html')).toHaveAttribute('data-lighting', mode);
      await page.getByTestId('work-page-back').click();
      await page.waitForTimeout(120);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `Axe violations in ${mode}`).toEqual([]);
    }
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('lighting-mode-night').click();
    await page.getByTestId('work-page-back').click();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);
    await maybeCaptureProof(page, 'mobile-390x844.png');

    assertClean();
  });
});
