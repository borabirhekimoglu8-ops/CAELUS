import { test, expect } from '@playwright/test';

/** Prompt 27 (Part B.6 / 24.8): closure scenario in the route options drawer, behind `scenario_simulator`. */
test.describe('Prompt 27 Part B.6 — Closure scenario (scenario_simulator)', () => {
  test('opens the route options drawer with only the scenario when route options are off', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ scenario_simulator: true, route_alternatives: false }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('topbar-tools-menu-btn').click();
    await expect(page.getByTestId('topbar-route-alternatives-btn')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('topbar-route-alternatives-btn').click();
    const drawer = page.getByTestId('route-alternatives-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('route-alternatives-panel')).toHaveCount(0);
    await expect(drawer.getByTestId('route-alternatives-need-ports')).toHaveCount(0);
    await drawer.getByTestId('route-alternatives-close').click();
    await expect(drawer).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
