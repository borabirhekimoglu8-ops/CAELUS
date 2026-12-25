import { test, expect } from '@playwright/test';

/** Prompt 27 (Part B.6 / 24.8): closure scenario on the route options page, behind `scenario_simulator`. */
test.describe('Prompt 27 Part B.6 — Closure scenario (scenario_simulator)', () => {
  test('opens the route options page with only the scenario when route options are off', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ scenario_simulator: true, route_alternatives: false }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('primary-rail-route_alternatives')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('primary-rail-route_alternatives').click();
    const routePage = page.getByTestId('route-options-page');
    await expect(routePage).toBeVisible();
    await expect(routePage.getByTestId('route-alternatives-speed')).toHaveCount(0);
    await routePage.getByTestId('work-page-back').click();
    await expect(routePage).toHaveCount(0);

    // With a chosen route, ONLY the closure scenario renders (zero route-alternatives inputs).
    await page.goto('/?flags=-ocean_intro#/work/route_alternatives?origin=NLRTM&dest=SGSIN', { waitUntil: 'domcontentloaded' });
    await expect(routePage).toBeVisible({ timeout: 20_000 });
    await expect(routePage.getByTestId('closure-scenario')).toBeVisible({ timeout: 20_000 });
    await expect(routePage.getByTestId('route-alternatives-speed')).toHaveCount(0);
    await routePage.getByTestId('work-page-back').click();
    await expect(routePage).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
