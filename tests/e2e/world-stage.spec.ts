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
    { mmsi: '271000001', imo: '9074729', name: 'TEST FIXTURE ONE', lat: 40.18, lon: 26.4, sog_knots: 11.2, heading_deg: 45, heading_source: 'true_heading', reported_at_utc: new Date().toISOString(), source_name: 'fixture', length_m: 150, beam_m: 24, ship_type_code: 70 },
  ],
};

/** A coarse wave field in the endpoint's envelope, valid now. */
function wavesReply() {
  const nlat = 63;
  const nlon = 144;
  const wave_height_m = Array.from({ length: nlat * nlon }, (_, i) => Math.round((1 + 2.5 * (1 + Math.sin(i / 37))) * 10) / 10);
  return {
    status: 'ok',
    stale: false,
    attribution: 'fixture',
    data: { version: 1, generated_utc: new Date().toISOString(), model: 'fixture-waves', step_deg: 2.5, lat_min: -77.5, lon_min: -180, nlat, nlon, steps: [{ valid_utc: new Date().toISOString(), wave_height_m }] },
  };
}

function windReply() {
  const wave = wavesReply();
  const n = wave.data.nlat * wave.data.nlon;
  // Valid for six hours around now, so the clock always falls between the two steps.
  const step = (hours: number) => ({ valid_utc: new Date(Date.now() + hours * 3_600_000).toISOString(), u_ms: Array.from({ length: n }, (_, i) => 6 + 4 * Math.sin(i / 211)), v_ms: Array.from({ length: n }, (_, i) => 3 * Math.cos(i / 97)) });
  return { ...wave, data: { ...wave.data, model: 'fixture-wind', steps: [step(-3), step(3)] } };
}

async function open(page: Page, flags: string, waves: unknown = wavesReply(), ais: unknown = AIS, asked = true) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: ais }));
  await page.route('**/api/v1/sea-layers/waves?view=world', (route) =>
    waves ? route.fulfill({ json: waves }) : route.fulfill({ status: 404, json: { ok: false, error: 'FEATURE_OFF' } })
  );
  await page.route('**/api/v1/sea-layers/wind?view=world', (route) =>
    waves ? route.fulfill({ json: windReply() }) : route.fulfill({ status: 404, json: { ok: false, error: 'FEATURE_OFF' } })
  );
  await page.route('**/api/v1/fleet/vessel-photo-agent?*', (route) => route.fulfill({ json: { ok: true, verified: [] } }));
  await page.route('**/api/v1/traffic/chokepoints', (route) => route.fulfill({ json: { ok: false, rate_limited: true, chokepoints: [] } }));
  await page.route('**/api/v1/sea-layers/cyclones?view=world', (route) =>
    waves
      ? route.fulfill({ json: { status: 'ok', stale: false, observed_utc: new Date().toISOString(), data: { version: 1, cyclones: [] } } })
      : route.fulfill({ status: 404, json: { ok: false, error: 'FEATURE_OFF' } })
  );
  // The first visit's question has its own test; the others start past it.
  if (asked) await page.addInitScript(() => localStorage.setItem('caelus.world.asked.v1', '1'));
  await page.goto(`/?flags=${flags}#/world`);
  // Wave and wind text exists only once the globe has loaded, which a slow runner can take more
  // than one assertion's 5 s to do. Wait for the stage to say so, then assert.
  if (flags === 'world_stage') await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return errors;
}

const zoomOf = async (page: Page) => Number(new URL(page.url()).hash.split('?c=')[1]?.split(',')[2]);

/** Opens a folded section and waits for its code to arrive, which a slow runner can take a while over. */
async function openPart(page: Page, id: string) {
  await page.getByTestId(id).locator('summary').first().click();
  await expect(page.getByTestId(`${id}-loaded`)).toBeAttached({ timeout: 30_000 });
}

test.describe('world stage (world_stage)', () => {
  test('is absent while the flag is off', async ({ page }) => {
    await open(page, 'world_stage=0');
    await expect(page.locator('#root > *').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('world-stage')).toHaveCount(0);
  });

  test('is on without a flag and leaves the world monitor screen alone', async ({ page }) => {
    await page.goto('/#/world');
    await expect(page.getByTestId('world-stage')).toBeVisible({ timeout: 20_000 });
    await page.goto('/#/worldmonitor');
    await expect(page.getByTestId('world-stage')).toHaveCount(0);
    // And on a cold load: a reload here can race the map's teardown, so leave the document first.
    await page.goto('about:blank');
    await page.goto('/#/worldmonitor');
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
    // The hull fills about half the screen: 150 m at 40°N on a 720 px tall view.
    expect(await zoomOf(page)).toBeCloseTo(17.3, 1);
    await expect(page.getByTestId('world-stage-ship-look')).toHaveAttribute('data-look', 'outline');
    await expect(page.getByTestId('world-stage-ship-photo-missing')).toBeVisible();
    await proof(page, '2-ship.png');

    // Planet, ship, certificate without leaving the map.
    await openPart(page, 'world-stage-ship-certificates');
    await expect(page.getByTestId('port-entry-certificates')).toBeVisible();
    await expect(page.getByTestId('world-stage-ship').getByTestId('trust-dot')).toHaveCount(7);
    await proof(page, '2b-certificate.png');

    await page.goBack();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('draws no shape for a ship that does not send its size', async ({ page }) => {
    const { length_m: _length, beam_m: _beam, ...unsized } = AIS.vessels[0]!;
    await open(page, 'world_stage', wavesReply(), { ...AIS, vessels: [unsized] });
    await page.getByTestId('world-stage-fly').click();
    await expect(page.getByTestId('world-stage-ship-look')).toHaveAttribute('data-look', 'mark');
    await expect(page.getByTestId('world-stage-ship-basis')).toContainText(/unknown|bilinmiyor/);
    await expect(page.getByTestId('world-stage-ship-build')).toHaveCount(0);
  });

  test('moves the world through the forecast, tours it, and shows a ship’s way ahead', async ({ page }) => {
    // The sea builds hour by hour, so the hardest part of the way lies ahead.
    const base = wavesReply();
    const [step] = base.data.steps;
    const steps = [0, 3, 6, 9, 12].map((h) => ({ valid_utc: new Date(Date.now() + h * 3_600_000 + 60_000).toISOString(), wave_height_m: step!.wave_height_m.map((m) => m + h) }));
    const errors = await open(page, 'world_stage', { ...base, data: { ...base.data, steps } }, { ...AIS, vessels: [{ ...AIS.vessels[0]!, destination: 'TRIST>GR PIR' }] });
    const lever = page.getByTestId('world-stage-world-time-slider');
    await expect(lever).toHaveAttribute('max', '12');
    await page.getByTestId('world-stage-play').click();
    await expect(page.getByTestId('world-stage-world-time-value')).toHaveText(/\+12/, { timeout: 20_000 });

    // Tour: the highest sea, the ship with the hardest way, and that hour.
    const tour = page.getByTestId('world-stage-tour');
    await page.getByTestId('world-stage-tour-start').click();
    await expect(tour).toHaveAttribute('data-tour-stop', 'highest-sea', { timeout: 20_000 });
    await expect(page.getByTestId('world-stage-world-time-value')).not.toHaveText(/\+/);
    await page.getByTestId('world-stage-tour-next').click();
    await expect(tour).toHaveAttribute('data-tour-stop', 'hardest-way');
    await expect(tour).toContainText('Piraeus (GRPIR)');
    await expect(page.getByTestId('world-stage-route')).toContainText('Piraeus (GRPIR)');
    await page.getByTestId('world-stage-route-point').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('world-stage-route-reading')).toContainText(/nm|mil/);
    await proof(page, '6-way-ahead.png');
    await page.evaluate(() => {
      const w = window as unknown as { __log: string[] };
      w.__log = [];
      let was = '';
      const say = (what: string) => w.__log.push(`${Math.round(performance.now())} ${what}`);
      const look = () => {
        const now = `${document.querySelector('[data-tour-stop]')?.getAttribute('data-tour-stop')} | ${document.querySelector('[data-testid=world-stage-world-time-value]')?.textContent}`;
        if (now !== was) say(now);
        was = now;
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-tour-stop'] });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__log.push(`${Math.round(e.startTime)} long ${Math.round(e.duration)}`))).observe({ type: 'longtask' });
      document.addEventListener('click', () => { say('click'); setTimeout(() => say('timer 0 ran')); }, true);
      look();
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
    await page.getByTestId('world-stage-tour-next').click();
    await expect(tour).toHaveAttribute('data-tour-stop', 'that-hour');
    const from = Date.now();
    const came = await expect(page.getByTestId('world-stage-world-time-value')).toHaveText(/\+\d/, { timeout: 15_000 }).then(() => true, () => false);
    console.log(`PROBE came=${came} after=${Date.now() - from}ms\n${(await page.evaluate(() => (window as unknown as { __log: string[] }).__log)).map((l) => 'PROBE   ' + l).join('\n')}`);
    const { profile } = await cdp.send('Profiler.stop');
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map<number, number>();
    profile.nodes.forEach((n) => n.children?.forEach((k) => parent.set(k, n.id)));
    const name = (id: number) => { const f = byId.get(id)!.callFrame; return `${f.functionName || '?'} ${f.url.split('/').pop()}:${f.lineNumber}`; };
    const self = new Map<string, number>(); const total = new Map<string, number>(); const paths = new Map<string, number>();
    profile.samples!.forEach((id, i) => {
      const ms = (profile.timeDeltas![i] ?? 0) / 1000;
      self.set(name(id), (self.get(name(id)) ?? 0) + ms);
      const seen = new Set<string>(); const way: string[] = [];
      for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) { const n = name(at); way.push(n); if (!seen.has(n)) { seen.add(n); total.set(n, (total.get(n) ?? 0) + ms); } }
      const key = way.slice(0, 12).join(' < '); paths.set(key, (paths.get(key) ?? 0) + ms);
    });
    const top = (m: Map<string, number>, n: number) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `PROBE   ${Math.round(v)}ms ${k}`).join('\n');
    console.log(`PROBE SELF\n${top(self, 14)}\nPROBE TOTAL\n${top(total, 40)}\nPROBE PATHS\n${top(paths, 6)}`);
    expect(came).toBe(true);
    await page.getByTestId('world-stage-tour-end').click();
    await expect(page.getByTestId('world-stage-tour-start')).toBeVisible();

    // The height scale moves the one camera.
    const height = page.getByTestId('world-stage-height-value');
    const before = await height.textContent();
    await page.getByTestId('world-stage-height-slider').fill('9');
    await expect(height).not.toHaveText(before!);
    expect(errors).toEqual([]);
  });

  test('goes back through recorded fixes and forward only as far as the error is measured', async ({ page }) => {
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    const points = [180, 170, 20, 10].map((m, i) => ({ bucketUtc: at(m), observedUtc: at(m), lat: 40.9 + i * 0.02, lon: 28.9 + i * 0.02, sogKn: 11, cogDeg: 45, navStatus: 0, source: 'openwaters' }));
    await page.route('**/api/v1/ais/track/**', (route) => route.fulfill({ json: { ok: true, mmsi: '271000001', requestedHours: 192, firstObservedUtc: points[0]!.observedUtc, coverageHours: 3, points } }));
    const areas = ['bosphorus_approaches', 'dardanelles', 'marmara', 'izmit', 'izmir', 'aegean', 'piraeus'];
    const bucket = (area: string, method: string) => ({ area, horizonH: 1, method, n: 80, p50Nm: 1, p90Nm: 4, baselineP50Nm: 1, baselineP90Nm: 4 });
    await page.route('**/api/v1/sea-twin/accuracy', (route) =>
      route.fulfill({ json: { ok: true, minSamplesToShow: 50, measuredHorizons: Object.fromEntries(areas.map((a) => [a, [1]])), buckets: areas.flatMap((a) => ['dead_reckoning', 'route', 'stationary'].map((m) => bucket(a, m))) } })
    );
    // Inside a measured area: the approaches of the Bosphorus.
    const errors = await open(page, 'world_stage', wavesReply(), { ...AIS, vessels: [{ ...AIS.vessels[0]!, lat: 40.98, lon: 28.98 }] });
    await page.getByTestId('world-stage-fly').click();
    const lever = page.getByTestId('world-stage-time');
    const note = page.getByTestId('world-stage-time-note');
    await expect(lever).toHaveAttribute('max', '1');
    await expect(lever).toHaveAttribute('min', '-3');

    await lever.fill('-3');
    await expect(note).toContainText('Recorded position');
    await lever.fill('-2');
    await expect(note).toContainText('No position was recorded');
    await lever.fill('1');
    await expect(note).toContainText('4.0 nm');
    await page.waitForTimeout(1500);
    await proof(page, '2c-future.png');
    await lever.fill('0');
    await expect(page.getByTestId('world-stage-time-value')).toHaveText('Now');
    expect(errors).toEqual([]);
  });

  test('says the past is unknown when the history cannot be read', async ({ page }) => {
    await page.route('**/api/v1/ais/track/**', (route) => route.fulfill({ status: 500, json: { error: 'EDGE_INTERNAL_ERROR' } }));
    await open(page, 'world_stage');
    await page.getByTestId('world-stage-fly').click();
    await expect(page.getByTestId('world-stage-history-unread')).toContainText('unknown');
  });

  test('draws the harbour where it is published and says unknown where it is not', async ({ page }) => {
    const quay = { type: 'Feature', properties: { kind: 'quay' }, geometry: { type: 'LineString', coordinates: [[4.05, 51.95], [4.12, 51.96]] } };
    await page.route('**/api/v1/sea-twin/port-twin?port=NLRTM&layer=osm', (route) => route.fulfill({ json: { ok: true, features: [quay], attribution: '© OpenStreetMap contributors (ODbL)' } }));
    const errors = await open(page, 'world_stage');
    const search = page.getByPlaceholder(/Search ports/);
    await search.fill('NLRTM');
    await page.getByRole('button', { name: /NLRTM/ }).first().click();
    await expect(page.getByTestId('world-stage-port-shape')).toContainText('OpenStreetMap');
    // The live feed does not look at Rotterdam, so its ships are unknown, not none.
    await expect(page.getByTestId('world-stage-region')).toContainText('unknown');
    await page.waitForTimeout(7000);
    await proof(page, '3-port.png');
    // Phase 4.2: the port's tools open from the same sheet.
    await openPart(page, 'world-stage-port-entry');
    await page.getByTestId('world-stage-port-imo').fill('9074729');
    await expect(page.getByTestId('port-entry-panel')).toBeVisible();
    await openPart(page, 'world-stage-port-agents');
    await openPart(page, 'world-stage-port-request');
    await expect(page.getByTestId('world-stage-port-request').locator('button').first()).toBeVisible();
    await proof(page, '3-port-tools.png');

    // A port in another continent, with no drawing and no live ships, is the same screen.
    await page.getByTestId('world-stage-planet').click();
    await search.fill('BRSSZ');
    await page.getByRole('button', { name: /BRSSZ/ }).first().click();
    await expect(page.getByTestId('world-stage-port-shape')).toContainText('unknown');
    await expect(page.getByTestId('world-stage-region')).toContainText('unknown');
    expect(errors).toEqual([]);
  });

  test('shows the same port screen on every continent', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    const search = page.getByPlaceholder(/Search ports/);
    for (const code of ['NLRTM', 'CNSGH', 'ZADUR', 'AUSYD', 'BRSSZ', 'USHOU']) {
      await search.fill(code);
      await page.getByRole('button', { name: new RegExp(code) }).first().click();
      await expect(page.getByTestId('world-stage-port')).toContainText(code);
      // No port here has live ships: each says unknown, not none.
      await expect(page.getByTestId('world-stage-region')).toContainText('unknown');
      await expect(page.getByTestId('world-stage-port-sea')).toBeVisible();
      for (const part of ['entry', 'agents', 'request']) await expect(page.getByTestId(`world-stage-port-${part}`)).toBeVisible();
      await page.getByTestId('world-stage-planet').click();
    }
    expect(errors).toEqual([]);
  });

  test('counts the ships of a region, and says unknown where the feed does not look', async ({ page }) => {
    await open(page, 'world_stage');
    await page.getByTestId('world-stage-region-go').click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'region');
    await expect(page.getByTestId('world-stage-region')).toContainText('unknown');

    await page.goto('/?flags=world_stage#/world/region/40.18,26.40?c=26.4,40.18,6.5,0,0');
    await page.reload();
    await expect(page.getByTestId('world-stage-region')).toContainText('Moving 1');
    await page.waitForTimeout(2000);
    await proof(page, '4-region.png');
  });

  test('shows the model behind the sea light and the height at a tapped point', async ({ page }) => {
    await open(page, 'world_stage');
    const line = page.getByTestId('world-stage-waves');
    await expect(line).toContainText('fixture-waves');
    await page.mouse.click(640, 520);
    await expect(line).toContainText(/\d\.\d m/);
    await page.waitForTimeout(1000);
    await proof(page, '3-waves.png');
  });

  test('names the wind model and reads the wind at a tapped point', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    const line = page.getByTestId('world-stage-wind');
    await expect(line).toContainText('fixture-wind');
    await page.mouse.click(640, 520);
    await expect(line).toContainText(/\d\.\d kn/);
    await expect(page.getByTestId('world-stage-sun')).toContainText(/Daylight|Twilight|Night/);
    await expect(page.getByTestId('world-stage-storms')).toContainText(/No active tropical storm|Etkin tropik fırtına yok/);
    await page.waitForTimeout(1500);
    await proof(page, '4-wind.png');
    expect(errors).toEqual([]);
  });

  test('lists the ships and says the rest of the world is unknown until the world feed answers', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await expect(page.getByTestId('world-stage-coverage')).toContainText(/unknown|bilinmiyor/);
    const list = page.getByTestId('world-stage-list');
    await list.locator('summary').click();
    await list.getByRole('button').first().click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'ship');
    expect(errors).toEqual([]);
  });

  test('asks for the ships of the sea it is looking at', async ({ page }) => {
    const asked: string[] = [];
    await page.route('**/api/v1/world/ships?*', (route) => {
      const [w, s, e, n] = new URL(route.request().url()).searchParams.get('bbox')!.split(',').map(Number) as [number, number, number, number];
      asked.push(`${w},${s}`);
      const cell = { cell: `${Math.floor(s / 10) * 10}_${Math.floor(w / 10) * 10}`, bbox: [w, s, e, n], status: 'no_reports', ship_count: 0, truncated: false };
      return route.fulfill({ json: { ok: true, ships: [], cells: [cell], sources: [], fetched_at_utc: new Date().toISOString() } });
    });
    const errors = await open(page, 'world_stage');
    // The whole planet is too wide to ask for.
    await expect(page.getByTestId('world-stage-coverage')).toContainText(/Zoom in|yaklaştırın/);
    expect(asked).toEqual([]);
    const ports = page.getByTestId('world-stage-ports');
    await ports.getByRole('searchbox').fill('singapore');
    await ports.getByRole('button', { name: /SGSIN/ }).click();
    await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'port');
    expect(errors).toEqual([]);
  });

  test('keeps the phone to a headline and one row, with everything else behind details', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await open(page, 'world_stage');
    const coverage = page.getByTestId('world-stage-coverage');
    await expect(page.getByTestId('world-stage-region-go')).toBeVisible();
    await expect(coverage).toBeHidden();
    await expect(page.getByTestId('world-stage-ports')).toBeHidden();
    await page.getByTestId('world-stage-more').click();
    await expect(coverage).toBeVisible();
    await expect(page.getByTestId('world-stage-ports')).toBeVisible();
    await expect(page.getByTestId('world-stage-list')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reaches a screen from the slim menu, and Back returns to the world', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await page.getByTestId('world-menu-sefer').click();
    await page.getByRole('link', { name: /Liman, Acente|Ports, Agents/ }).click();
    // Leaving the stage loads the app afresh, which a slow runner takes more than 5 s to do. While that
    // page loads the address reads empty, so the address check gets the same 30 s as the checks below.
    await expect(page).toHaveURL(/#\/agencies/, { timeout: 30_000 });
    await expect(page.getByTestId('world-stage')).toHaveCount(0, { timeout: 30_000 });
    // Back is pressed on a page that has arrived, which is when a person presses it.
    await expect(page.getByTestId('horizon-frame')).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(page.getByTestId('world-stage')).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('searches with Ctrl+K and flies to the port typed', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await page.keyboard.press('Control+k');
    const search = page.getByTestId('world-search');
    await search.getByRole('searchbox').fill('rotterdam');
    await search.getByRole('button', { name: /NLRTM/ }).click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'port');
    await expect(search).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('opens an operational module from the one search', async ({ page }) => {
    await open(page, 'world_stage');
    await page.keyboard.press('Control+k');
    const search = page.getByTestId('world-search');
    await search.getByRole('searchbox').fill('M05');
    await search.getByRole('link', { name: /M05/ }).click();
    // No route is chosen, so the app asks for the ports, as the module's card does.
    await expect(page.getByText(/kalkış ve varış limanlarını|origin and destination ports first/)).toBeVisible({ timeout: 30_000 });
  });

  test('asks which ship is yours on a first visit and flies to the one named', async ({ page }) => {
    const errors = await open(page, 'world_stage', wavesReply(), AIS, false);
    const find = page.getByTestId('world-find');
    await find.getByRole('searchbox').fill('fixture one');
    await find.getByRole('button', { name: /TEST FIXTURE ONE/ }).click();
    await expect(find).toHaveCount(0);
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'ship');
    expect(errors).toEqual([]);
  });

  test('says plainly when a named ship is not found, and offers the manual way', async ({ page }) => {
    const errors = await open(page, 'world_stage', wavesReply(), AIS, false);
    const find = page.getByTestId('world-find');
    await find.getByRole('searchbox').fill('zzzz no such ship');
    await expect(find).toContainText(/not found|bulunamadı/);
    await expect(find.getByTestId('world-find-manual')).toHaveAttribute('href', '#/fleet');
    await find.getByTestId('world-find-skip').click();
    await expect(find).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('gives every control on a narrow phone a thumb-sized target inside the screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const errors = await open(page, 'world_stage');
    await page.getByTestId('world-stage-more').click();
    const small = await page.getByTestId('world-stage').evaluate((stage) =>
      [...stage.querySelectorAll('.ws-menu a, .ws-menu button, .ws-panel :is(button, select, input, summary), .ws-actions > a')]
        .filter((e) => e.checkVisibility())
        .map((e) => ({ what: e.textContent?.trim().slice(0, 30) || e.getAttribute('aria-label'), height: Math.round(e.getBoundingClientRect().height) }))
        .filter((c) => c.height < 44)
    );
    expect(small).toEqual([]);
    const menu = await page.getByTestId('world-menu-search').boundingBox();
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(360);
    expect(errors).toEqual([]);
  });

  test('opens CAELUS in the middle of the world and comes back', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await page.getByTestId('world-stage-core').click();
    await expect(page.getByTestId('world-sea').getByTestId('home-ask-input')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('world-sea')).toHaveCount(0);
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
    expect(errors).toEqual([]);
  });

  test('lists all 24 chokepoints as unknown when the feed has no counts', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    const list = page.getByTestId('world-stage-straits');
    await list.locator('summary').click();
    await expect(list.getByRole('listitem')).toHaveCount(24);
    await expect(list.getByRole('listitem').first()).toContainText(/unknown|bilinmiyor/);
    expect(errors).toEqual([]);
  });

  test('opens with a sentence computed from the data, with its source', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    const sentence = page.getByTestId('world-stage-sentence');
    await expect(sentence).toContainText(/\d\.\d m/);
    await expect(sentence).toContainText('fixture-waves');
    expect(errors).toEqual([]);
  });

  test('finds a port by name and flies to it', async ({ page }) => {
    const errors = await open(page, 'world_stage');
    await page.getByTestId('world-stage-ports').getByRole('searchbox').fill('rotterdam');
    await page.getByTestId('world-stage-ports').getByRole('button', { name: /NLRTM/ }).click();
    await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'port');
    await expect(page.getByTestId('world-stage-port')).toContainText('NLRTM');
    expect(errors).toEqual([]);
  });

  test('names the land imagery only once a real picture has arrived', async ({ page }) => {
    const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    let up = false;
    await page.route('**/api/v1/sea-layers/ground/**', (route) => (up ? route.fulfill({ body: pixel, contentType: 'image/png' }) : route.fulfill({ status: 502, json: { ok: false } })));
    const failed = page.waitForResponse((r) => r.url().includes('/sea-layers/ground/') && r.status() === 502);
    const errors = await open(page, 'world_stage');
    await failed;
    await expect(page.getByTestId('world-stage-ground')).toHaveCount(0);

    up = true;
    await page.reload();
    await expect(page.getByTestId('world-stage-ground')).toContainText('NASA Blue Marble', { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test('fetches a measured port only when close to it, names its survey, and lets it go again', async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const asked: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/ports/')) asked.push(r.url());
    });
    const errors = await open(page, 'world_stage');
    expect(asked).toEqual([]);

    await page.getByTestId('world-stage-ports').getByRole('searchbox').fill('tauranga');
    await page.getByTestId('world-stage-ports').getByRole('button', { name: /NZTRG/ }).click();
    await expect(page.getByTestId('world-stage-measured')).toContainText('2025', { timeout: 30_000 });
    await expect(page.getByTestId('world-stage-measured')).toContainText('CC BY 4.0');
    await expect.poll(() => asked.some((url) => url.endsWith('/port.pack'))).toBe(true);
    await proof(page, 'measured-port.png');

    await page.getByTestId('world-stage-planet').click();
    await expect(page.getByTestId('world-stage-measured')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('says wave height is unknown when the layer is off', async ({ page }) => {
    const errors = await open(page, 'world_stage', null);
    await expect(page.getByTestId('world-stage-waves')).toContainText(/unknown|bilinmiyor/);
    await expect(page.getByTestId('world-stage-wind')).toContainText(/unknown|bilinmiyor/);
    await expect(page.getByTestId('world-stage-storms')).toContainText(/unknown|bilinmiyor/);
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
      const t0 = Date.now();
      await page.getByTestId('world-stage-fly').click();
      await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'ship');
      await page.waitForTimeout(300);
      await page.goBack();
      await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'planet');
      await page.waitForTimeout(300);
      return Date.now() - t0;
    };
    for (let i = 0; i < 3; i++) await trip();
    const before = await heap();
    const tripMs: number[] = [];
    for (let i = 0; i < 20; i++) tripMs.push(await trip());
    const grown = (await heap()) - before;
    const sortedMs = [...tripMs].sort((a, b) => a - b);
    const totalMs = tripMs.reduce((sum, ms) => sum + ms, 0);
    console.log(
      `[WORLD STAGE] heap growth over 20 round trips: ${(grown / 1e6).toFixed(1)} MB (from ${(before / 1e6).toFixed(1)} MB); trips total=${totalMs}ms min=${sortedMs[0]}ms p50=${sortedMs[10]}ms max=${sortedMs[19]}ms (${tripMs.join(',')}ms)`
    );
    expect(grown).toBeLessThan(10e6);
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
