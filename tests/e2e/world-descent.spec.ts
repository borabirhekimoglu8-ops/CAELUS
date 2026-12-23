import { expect, test, type Page } from '@playwright/test';

const AIS = {
  ok: true,
  fetched_at: new Date().toISOString(),
  vessels: [
    {
      mmsi: '271000001',
      imo: '9074729',
      name: 'TEST FIXTURE ONE',
      lat: 40.18,
      lon: 26.4,
      sog_knots: 11.2,
      heading_deg: 45,
      heading_source: 'true_heading',
      reported_at_utc: new Date().toISOString(),
      source_name: 'fixture',
      length_m: 150,
      beam_m: 24,
      ship_type_code: 70,
    },
  ],
};

function wavesReply() {
  const nlat = 63;
  const nlon = 144;
  const wave_height_m = Array.from({ length: nlat * nlon }, (_, i) =>
    Math.round((1.2 + 2.1 * (1 + Math.sin(i / 37))) * 10) / 10,
  );
  return {
    status: 'ok',
    stale: false,
    attribution: 'NOAA GFS-Wave',
    data: {
      version: 1,
      generated_utc: new Date().toISOString(),
      model: 'GFS-Wave',
      step_deg: 2.5,
      lat_min: -77.5,
      lon_min: -180,
      nlat,
      nlon,
      steps: [{ valid_utc: new Date().toISOString(), wave_height_m }],
    },
  };
}

function windReply() {
  const wave = wavesReply();
  const n = wave.data.nlat * wave.data.nlon;
  const step = (hours: number) => ({
    valid_utc: new Date(Date.now() + hours * 3_600_000).toISOString(),
    u_ms: Array.from({ length: n }, () => 7.5),
    v_ms: Array.from({ length: n }, () => 2.5),
  });
  return { ...wave, data: { ...wave.data, model: 'GFS-Wind', steps: [step(-3), step(3)] } };
}

async function openWorld(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: AIS }));
  await page.route('**/api/v1/sea-layers/waves?view=world', (route) => route.fulfill({ json: wavesReply() }));
  await page.route('**/api/v1/sea-layers/wind?view=world', (route) => route.fulfill({ json: windReply() }));
  await page.route('**/api/v1/fleet/vessel-photo-agent?*', (route) => route.fulfill({ json: { ok: true, verified: [] } }));
  await page.route('**/api/v1/traffic/chokepoints', (route) =>
    route.fulfill({ json: { ok: false, rate_limited: true, chokepoints: [] } }),
  );
  await page.route('**/api/v1/sea-layers/cyclones?view=world', (route) =>
    route.fulfill({ json: { status: 'ok', stale: false, observed_utc: new Date().toISOString(), data: { version: 1, cyclones: [] } } }),
  );
  await page.addInitScript(() => {
    window.localStorage.setItem('caelus.world.asked.v1', '1');
  });
  await page.goto('/#/world');
  await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return errors;
}

test.describe('world-to-sea descent (K4)', () => {
  test('descends into HorizonSea on a sea tap at matching horizon height, reads waveHeightAt, and reverses on rise', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const errors = await openWorld(page);
    await expect(page.getByTestId('world-stage-waves')).toContainText('GFS-Wave');

    // Wait briefly for the basemap land polygons so coastline hit-testing is live, then tap the Mediterranean Sea
    // (south of Greece / north of Libya at center [27E, 30N], zoom 1.6 -> ~(590, 340) is open eastern Mediterranean water).
    await page.waitForTimeout(800);
    await page.mouse.click(590, 340);

    const surfaceSea = page.getByTestId('world-stage-surface-sea');
    await expect(surfaceSea).toHaveAttribute('data-settled', 'true', { timeout: 15_000 });
    await expect(page.getByTestId('world-stage-height-value')).toHaveText('14 m');
    await expect(page.getByTestId('world-stage-waves')).toContainText(/\d\.\d m/);

    const horizonAttr = Number(await surfaceSea.getAttribute('data-horizon'));
    expect(horizonAttr).toBeGreaterThan(0.35);
    expect(horizonAttr).toBeLessThan(0.45);

    // Rising reverses the descent back to the planet and releases the surface sea canvas.
    await page.getByTestId('world-stage-rise').click();
    await expect(surfaceSea).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('world-stage')).not.toHaveAttribute('data-descended', 'true');
    await expect(page.getByTestId('world-stage-height-value')).toContainText('km');
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('extends HeightScale down to the 14 m horizon without a second slider and switches directly under reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 720 });
    const errors = await openWorld(page);

    // Only one height slider exists.
    await expect(page.getByTestId('world-stage-height').getByRole('slider')).toHaveCount(1);

    // Reduced-motion sea tap switches directly with zero flight wait.
    await page.waitForTimeout(600);
    await page.mouse.click(590, 340);
    const surfaceSea = page.getByTestId('world-stage-surface-sea');
    await expect(surfaceSea).toHaveAttribute('data-settled', 'true');
    await expect(page.getByTestId('world-stage-height-value')).toHaveText('14 m');

    // Moving the same HeightScale slider back up returns to the map immediately.
    await page.getByTestId('world-stage-height-slider').fill('9');
    await expect(surfaceSea).toHaveCount(0);
    await expect(page.getByTestId('world-stage-height-value')).toContainText('km');

    // Dragging the same HeightScale slider all the way down to 21 enters the 14 m horizon sea again.
    await page.getByTestId('world-stage-height-slider').fill('21');
    await expect(surfaceSea).toHaveAttribute('data-settled', 'true');
    await expect(page.getByTestId('world-stage-height-value')).toHaveText('14 m');

    expect(errors).toEqual([]);
  });
});
