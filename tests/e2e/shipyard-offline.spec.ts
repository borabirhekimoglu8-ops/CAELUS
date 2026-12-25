import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * K1b(3)(g) — Offline On-Device CAELUS Shipyard E2E Proof:
 * Loads Fleet Studio, aborts all subsequent network requests via `page.route`, and builds a 3D ship
 * on-device from a local photo with strictly 0 network calls.
 */
const PHOTO = path.resolve(process.cwd(), 'tests/fixtures/shipyard/foto-eckero.jpg');
const SIZE = { w: 960, h: 720 };
const POINTS = { bow: [213, 483], stern: [884, 481], corner: [365, 372] } as const;

test('Fleet Studio builds a 3D ship on-device with 0 network calls after all network requests are aborted', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Load Fleet Studio and let the lazy FleetHorizon chunk + pre-warmed shipyard worker settle.
  await page.goto('/?flags=-ocean_intro#/home', { waitUntil: 'networkidle' });
  await page.getByTestId('nav-heading-filo').click();
  await expect(page.getByTestId('fleet-horizon')).toBeVisible();
  await expect(page.getByTestId('fleet-add-imo')).toBeVisible();
  await page.waitForLoadState('networkidle');

  // 2. Lock down the network: abort EVERY subsequent HTTP/HTTPS request and record any attempted call.
  const attemptedNetworkCalls: string[] = [];
  await page.route(/^https?:\/\//, async (route) => {
    const req = route.request();
    attemptedNetworkCalls.push(`${req.method()} ${req.url()}`);
    await route.abort('internetdisconnected');
  });

  // 3. Enter particulars by hand (offline manual entry — zero registry lookup calls).
  await page.getByTestId('fleet-add-imo').fill('7633155');
  await page.getByTestId('fleet-add-manual').click();

  for (const [field, value] of [
    ['name', 'ECKERÖ'],
    ['flagIso2', 'AX'],
    ['grossTonnage', '12358'],
    ['loaMeters', '121.1'],
    ['beamMeters', '24.5'],
    ['draftMeters', '5.25'],
  ] as const) {
    await page.getByTestId(`fleet-add-${field}`).fill(value);
  }
  await page.getByTestId('fleet-add-kind-passenger').click();
  await page.getByTestId('fleet-add-next').click();

  // Verify legacy 3D engines sit idle behind "Other ways" / "Diğer yollar" without downloading anything.
  const otherWays = page.getByTestId('fleet-other-ways');
  await expect(otherWays).toBeVisible();
  expect(await otherWays.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);

  // 4. Pick a local photo and place the waterline + bridge corner on-device.
  await page.getByTestId('fleet-add-photo-input').first().setInputFiles(PHOTO);
  const photoBox = page.locator('.fl-line-photo');
  await expect(photoBox).toBeVisible();

  for (const [name, [x, y]] of Object.entries(POINTS)) {
    const box = (await photoBox.boundingBox())!;
    const point = (await page.getByTestId(`shipyard-point-${name}`).boundingBox())!;
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (x / SIZE.w) * box.width, box.y + (y / SIZE.h) * box.height, { steps: 4 });
    await page.mouse.up();
  }

  // 5. Build the 3D twin on-device.
  await page.getByTestId('fleet-add-build').click();
  await expect(page.getByTestId('fleet-add-save')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('fleet-title')).toContainText('ECKERÖ');

  // Strictly 0 network calls were made during the entire offline ship entry, segmentation, and 3D build.
  expect(attemptedNetworkCalls).toEqual([]);
});
