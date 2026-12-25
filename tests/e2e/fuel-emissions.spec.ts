import { test, expect } from '@playwright/test';

/**
 * Prompt 27 (Part A.6): fuel and emissions drawer behind `fuel_emissions`.
 * Hidden with the flag off; with the flag on, entered fuel gives CO2 and, with distance, ship type and
 * capacity, a CII grade. No console or page errors.
 */
test.describe('Prompt 27 Part A.6 — Fuel and emissions (fuel_emissions)', () => {
  test('is hidden when the flag is off', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ fuel_emissions: false }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('frame-menu')).toBeVisible();
    await expect(page.getByTestId('primary-rail-fuel_emissions')).toHaveCount(0);
  });

  test('works out CO2 and the CII grade from what the user enters', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ fuel_emissions: true }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('primary-rail-fuel_emissions').click();
    const fuelPage = page.getByTestId('fuel-page');
    await expect(fuelPage).toBeVisible();
    await expect(fuelPage.getByTestId('fuel-lead')).toBeVisible();
    await expect(fuelPage.getByTestId('fuel-result')).toHaveCount(0);

    await fuelPage.getByTestId('fuel-emissions-tonnes-0').fill('100');
    await expect(fuelPage.getByTestId('fuel-result')).toContainText('311');
    await expect(fuelPage.getByTestId('fuel-grades')).toHaveCount(0);

    await fuelPage.getByTestId('fuel-emissions-distance').fill('2000');
    await fuelPage.getByTestId('fuel-emissions-ship-type').selectOption('general_cargo');
    await fuelPage.getByTestId('fuel-emissions-capacity').fill('12000');
    await expect(fuelPage.getByTestId('fuel-grades')).toBeVisible();
    await expect(fuelPage.getByTestId('fuel-grades').locator('[aria-current="true"]')).toBeVisible();
    await expect(fuelPage.getByTestId('fuel-emissions-sources')).toContainText('MEPC.354(78)');

    await fuelPage.getByTestId('work-page-back').click();
    await expect(fuelPage).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
