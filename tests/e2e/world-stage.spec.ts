import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * Tek dünya Phase 1.6 in a real browser: planet to ship and back on one map, behind
 * `world_stage`. The AIS endpoint is answered by `page.route` with its own shape.
 */

const PROOF_DIR = process.env.CAELUS_WORLD_PROOF_DIR || '';
async function proof(page: Page, name: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, name) });
}

const AIS = {
  ok: true,
  fetched_at: new Date().toISOString(),
  vessels: [
    { mmsi: '271000001', name: 'TEST FIXTURE ONE', lat: 40.18, lon: 26.4, sog_knots: 11.2, heading_deg: 45, heading_source: 'true_heading', reported_at_utc: new Date().toISOString(), source_name: 'fixture' },
  ],
};

async function open(page: Page, flags: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: AIS }));
  await page.goto(`/?flags=${flags}#/world`);
  return errors;
}

const zoomOf = async (page: Page) => Number(new URL(page.url()).hash.split('?c=')[1]?.split(',')[2]);

test.describe('world stage (world_stage)', () => {
  test('is absent while the flag is off', async ({ page }) => {
    await open(page, 'world_stage=0');
    await expect(page.locator('#root > *').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('world-stage')).toHaveCount(0);
  });

  test('flies from the planet to a ship and Back returns, on one canvas', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await expect(page.getByTestId('world-stage-headline')).toContainText('1');
    await proof(page, '1-planet.png');

    await page.getByTestId('world-stage-fly').click();
    await expect(page.getByTestId('world-stage-ship')).toContainText('TEST FIXTURE ONE');
    await expect(page).toHaveURL(/#\/world\/ship\/271000001/);
    await page.waitForTimeout(7000);
    expect(await zoomOf(page)).toBeCloseTo(16.5, 1);
    await proof(page, '2-ship.png');

    await page.goBack();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('reads the basemap from the route that answers Range requests', async ({ page }) => {
    const tiles = page.waitForResponse((r) => r.url().endsWith('/api/tiles/basemap.pmtiles'));
    await open(page, 'world_stage');
    expect((await tiles).status()).toBe(206);
  });

  test('speaks the language the user chose in the app', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('caelus.user.locale.v1', 'tr'));
    await open(page, 'world_stage');
    await expect(page.getByTestId('world-stage-headline')).toContainText('gemi konum bildiriyor');
  });

  test('keeps its memory over 20 round trips', async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await open(page, 'world_stage');
    const cdp = await page.context().newCDPSession(page);
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      return (await cdp.send('Runtime.getHeapUsage')).usedSize;
    };
    const trip = async () => {
      await page.getByTestId('world-stage-fly').click();
      await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'ship');
      await page.waitForTimeout(300);
      await page.goBack();
      await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
      await page.waitForTimeout(300);
    };
    for (let i = 0; i < 3; i++) await trip();
    const before = await heap();
    for (let i = 0; i < 20; i++) await trip();
    const grown = (await heap()) - before;
    console.log(`[WORLD STAGE] heap growth over 20 round trips: ${(grown / 1e6).toFixed(1)} MB (from ${(before / 1e6).toFixed(1)} MB)`);
    expect(grown).toBeLessThan(10e6);
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
