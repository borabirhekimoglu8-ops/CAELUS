import { test, expect } from '@playwright/test';

/** Prompt 27 (Part A.7): route options drawer behind `route_alternatives`. */
test.describe('Prompt 27 Part A.7 — Route alternatives (route_alternatives)', () => {
  test('is hidden when route options and the closure scenario are off', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ route_alternatives: false, scenario_simulator: false }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('frame-menu')).toBeVisible();
    await expect(page.getByTestId('primary-rail-route_alternatives')).toHaveCount(0);
  });

  test('opens with the flag on and shows no rule verdict before a wave height is entered', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ route_alternatives: true }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('primary-rail-route_alternatives')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('primary-rail-route_alternatives').click();
    const routePage = page.getByTestId('route-options-page');
    await expect(routePage).toBeVisible();
    await expect(routePage.getByTestId('route-alternatives-speed').or(routePage.getByTestId('route-options-choose'))).toBeVisible();
    // Rule check never reads as met before the user enters a wave height.
    await expect(routePage.locator('[data-testid^="route-alternative-check-"]').filter({ hasText: /Kurallar sağlandı|Rules met/ })).toHaveCount(0);
    await routePage.getByTestId('work-page-back').click();
    await expect(routePage).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
