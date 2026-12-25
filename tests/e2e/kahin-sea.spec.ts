import { expect, test } from '@playwright/test';

const ETA_ISO = '2026-12-24T11:30:00.000Z';

test('opens Kâhin on the sea from the route screen and CAELUS, runs Rattle, and raises the sea to the plan-breaking wave', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.route('**/api/v1/sea-layers/waves*', async (route) => {
    const heights = new Array(73 * 144).fill(0.56);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        attribution: 'NOAA GFS-Wave',
        stale: false,
        data: {
          version: 1,
          generated_utc: ETA_ISO,
          model: 'GFS-Wave',
          step_deg: 2.5,
          lat_min: -90,
          lon_min: -180,
          nlat: 73,
          nlon: 144,
          steps: [{ valid_utc: ETA_ISO, wave_height_m: heights }],
        },
      }),
    });
  });

  await page.addInitScript(() => {
    window.sessionStorage.setItem('caelus.ocean_intro.seen.v1', '1');
    window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    window.localStorage.setItem('caelus.user.locale.v1', 'tr');
    window.localStorage.setItem('caelus.kahin.voice.v1', 'off');
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/home', { waitUntil: 'domcontentloaded' });

  await page.getByTestId('origin-port-trigger').click();
  await page.getByTestId('origin-port-dropdown').locator('input').fill('TRIST');
  await page.getByTestId('origin-port-dropdown').locator('button', { hasText: 'TRIST' }).first().click();

  await page.getByTestId('dest-port-trigger').click();
  await page.getByTestId('dest-port-dropdown').locator('input').fill('NLRTM');
  await page.getByTestId('dest-port-dropdown').locator('button', { hasText: 'NLRTM' }).first().click();

  // Launch the route screen and open Kâhin from RouteResultPanel.
  await page.getByTestId('launch-passage-btn').click();
  const routeKahinBtn = page.getByTestId('route-open-kahin-btn');
  await expect(routeKahinBtn).toBeVisible({ timeout: 20_000 });
  await routeKahinBtn.click();

  const sea = page.getByTestId('home-ask');
  await expect(sea.getByTestId('caelus-kahin-speech')).toContainText('Rıhtım size ne zaman açılıyor?');
  await expect(sea.getByTestId('caelus-kahin-back-route')).toBeVisible();

  // Set arrival instant and step through all 7 questions.
  if (await sea.getByTestId('caelus-kahin-eta-input').count()) {
    await sea.getByTestId('caelus-kahin-eta-input').fill('2026-12-24T11:30');
    await sea.getByRole('button', { name: 'Varışı ayarla' }).click();
  }

  const tell = async (val: string) => {
    await sea.getByTestId('caelus-kahin-input').fill(val);
    await sea.getByTestId('caelus-kahin-tell').click();
  };
  await tell('2026-12-24T09:30');
  await tell('2026-12-24T23:30');
  await tell('12');
  await tell('10,5');
  await tell('1,0');
  await tell('14');
  await tell('2,5');

  await expect(sea.getByTestId('caelus-kahin-verdict')).toBeVisible();
  await expect(sea.getByTestId('caelus-kahin-margin-water')).toContainText('2,51 m');
  await expect(sea.getByTestId('caelus-kahin-margin-wave')).toContainText('1,95 m');

  // Sea ends raised to 2,5 m (0.56 + 1.95 = 2.51 m) and toggles back to 0,6 m arrival sea.
  await expect(sea.getByTestId('caelus-sea-wave')).toContainText('planı bozan dalga 2,5 m');
  await expect(sea.getByTestId('caelus-sea-wave')).toContainText('Rotterdam');
  const toggle = sea.getByTestId('caelus-kahin-wave-toggle');
  await expect(toggle).toContainText('Varıştaki 0,6 metrelik denize dön');
  await toggle.click();
  await expect(sea.getByTestId('caelus-sea-wave')).toContainText('açıkta dalga 0,6 m');

  // Only one canvas inside CAELUS sea (zero extra 2D canvas).
  await expect(sea.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});
