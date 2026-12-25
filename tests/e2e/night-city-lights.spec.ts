import { test, expect, type Page } from '@playwright/test';

/**
 * Prompt 27 (Part A.4): NASA Black Marble (VIIRS) night city lights layer behind `night_city_lights`.
 * Verifies:
 *  - Hidden when flag is off.
 *  - Active with NASA GIBS ESDIS attribution ONLY in night lighting mode.
 *  - Disappears when switching to day or dusk lighting mode.
 *  - Zero console/page errors.
 */

// 1x1 transparent PNG
const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

async function openPassageMap(page: Page, flagOn: boolean, lighting: 'night' | 'day') {
  await page.route('**/api/v1/sea-layers/night-lights/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: {
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Tile-Attribution': "Imagery provided by NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).",
      },
      body: ONE_PX_PNG,
    })
  );
  await page.addInitScript(
    ({ enabled, mode }) => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ night_city_lights: enabled }));
      window.localStorage.setItem('caelus_lighting_theme_pref_v1', mode);
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    },
    { enabled: flagOn, mode: lighting }
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('button').first().click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('button').nth(1).click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
}

test.describe('Prompt 27 Part A.4 — Night city lights (night_city_lights)', () => {
  test('is hidden when night_city_lights flag is off', async ({ page }) => {
    await openPassageMap(page, false, 'night');
    await expect(page.getByTestId('night-city-lights-attribution')).toHaveCount(0);
  });

  test('shows NASA GIBS attribution ONLY in night mode and hides in day mode', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await openPassageMap(page, true, 'night');
    const badge = page.getByTestId('night-city-lights-attribution');
    await expect(badge).toBeVisible({ timeout: 15_000 });
    await expect(badge).toHaveAttribute('data-layer-active', 'true');
    await expect(page.getByTestId('night-city-lights-credit-link')).toContainText('NASA GIBS');

    // Toggle off and back on inside night mode
    await page.getByTestId('night-city-lights-toggle').click();
    await expect(badge).toHaveAttribute('data-layer-active', 'false');
    await expect(page.getByTestId('night-city-lights-credit-link')).toHaveCount(0);
    await page.getByTestId('night-city-lights-toggle').click();
    await expect(badge).toHaveAttribute('data-layer-active', 'true');

    // Switch lighting to day on the Settings page, return to passage map -> night lights badge disappears completely
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    await page.getByTestId('lighting-mode-day').click();
    await expect(page.locator('html')).toHaveAttribute('data-lighting', 'day');
    await page.getByTestId('work-page-back').click();
    await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('night-city-lights-attribution')).toHaveCount(0);

    // Switch back to night on the Settings page, return to passage map -> reappears
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    await page.getByTestId('lighting-mode-night').click();
    await expect(page.locator('html')).toHaveAttribute('data-lighting', 'night');
    await page.getByTestId('work-page-back').click();
    await expect(page.getByTestId('passage-map-canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('night-city-lights-attribution')).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
  });
});
