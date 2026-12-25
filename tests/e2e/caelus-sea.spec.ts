import { expect, test } from '@playwright/test';

test('CAELUS is the first thing on the home screen, and the page draws one scene at a time', async ({ page }) => {
  await page.addInitScript(() => window.sessionStorage.setItem('caelus.ocean_intro.seen.v1', '1'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/home', { waitUntil: 'domcontentloaded' });

  const sea = page.getByTestId('home-ask');
  const globe = page.getByTestId('global-hero-globe');
  await expect(sea.locator('canvas')).toHaveCount(1, { timeout: 20_000 });
  await expect(sea).toBeInViewport();
  await expect(sea.getByTestId('home-ask-input')).toBeInViewport();
  await expect(globe.locator('canvas')).toHaveCount(0);

  await globe.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(sea.locator('canvas')).toHaveCount(0);
  await expect(globe.locator('canvas')).toHaveCount(1, { timeout: 20_000 });

  await sea.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(sea.locator('canvas')).toHaveCount(1);
  await expect(globe.locator('canvas')).toHaveCount(0);
});
