import { test, expect } from '@playwright/test';

/** Prompt 27 (Part B.5 / 24.7): `#/vitrin/<address>` renders the public showcase without the app shell. */
test.describe('Prompt 27 Part B.5 — Public fleet showcase', () => {
  test('an unknown address shows the not-found page, not the app', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/#/vitrin/no-such-company', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('public-showcase-not-found')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('neon-top-telemetry-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
