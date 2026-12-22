import type { Page } from '@playwright/test';

// 1x1 transparent PNG
const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

/**
 * With the `auto` theme the map asks for NASA night light tiles between 21:00 and 05:00 local time.
 * The local E2E server has no such route, so any spec that opens the map and allows no HTTP error
 * failed at night only. Call this before the first `goto`.
 */
export async function serveNightLightTiles(page: Page): Promise<void> {
  await page.route('**/api/v1/sea-layers/night-lights/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'Cross-Origin-Resource-Policy': 'same-origin' },
      body: ONE_PX_PNG,
    })
  );
}
