import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const misfits = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.hp-root *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || el.closest('.horizon-sea')) continue;
      const name = `${el.dataset.testid ?? el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
      const isFileInput = el.matches('input[type=file]');
      const caption =
        el instanceof HTMLLabelElement && el.control !== null && !el.contains(el.control);
      if (el.matches('button, select, textarea, label') && !caption && r.height < 43.5) {
        out.push(`${name}: ${r.height} px high`);
      }
      if (!isFileInput && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) {
        out.push(`${name}: outside the window (${r.left}..${r.right} vs ${window.innerWidth})`);
      }
      if (el.textContent?.trim() && parseFloat(getComputedStyle(el).fontSize) < 14) {
        out.push(`${name}: text under 14 px`);
      }
      if (getComputedStyle(el).borderTopLeftRadius !== '0px') {
        out.push(`${name}: round corner`);
      }
    }
    const root = document.querySelector('.hp-root')!;
    if (root.scrollWidth > root.clientWidth) out.push('the page scrolls sideways');
    return out;
  });

const canvasCount = (page: Page) =>
  page.evaluate(() => document.querySelectorAll('canvas').length);

async function maybeSnap(page: Page, filename: string) {
  const dir = process.env.CAELUS_SAVE_PROOF_DIR;
  if (!dir) return;
  await page.evaluate(() => {
    const root = document.querySelector('.hp-root');
    if (root) root.scrollTop = 0;
  });
  await page.screenshot({ path: path.join(dir, filename), fullPage: false });
}

test('Paket C Horizon pages (worldmonitor, world, globe, port_agents tools, notebook/deck_logbook) pass 360px & 1440px geometry and WebGL <= 1', async ({
  page,
}) => {
  test.slow();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route('**/api/v1/traffic/strait-watch*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        mode: 'CANLI AIS',
        fetched_at: '2026-12-25T10:00:00Z',
        sha256: 'a'.repeat(64),
        coverage_note: 'Official terrestrial AIS stream',
        straits: [
          {
            id: 'istanbul',
            name: 'İstanbul Boğazı',
            treaty: 'Montreux 1936',
            min_width_nm: 0.38,
            min_depth_m: 24,
            pilotage_mandatory: true,
            forward_label: 'Kuzey yönlü',
            backward_label: 'Güney yönlü',
            region_bbox: [40.9, 28.9, 41.3, 29.2],
            centerline: [
              [41.0, 29.0],
              [41.12, 29.08],
            ],
            anchorages: [{ id: 'ahirkapi', label: 'Ahırkapı', side: 'south', center: [40.98, 28.96], radius_nm: 1.5, waiting: 5 }],
            in_transit: 11,
            transit_forward: 6,
            transit_backward: 5,
            queue_total: 5,
            avg_transit_sog_knots: 8.6,
            largest_loa_m: 229,
            deepest_draught_m: 11.4,
            by_category: { cargo: 11 },
            risk_level: 'normal',
            risk_reasons: [],
            weather: {
              wave_height_m: 0.85,
              wave_period_s: 4.5,
              sea_temp_c: 13.8,
              current_kn: 2.4,
              wind_kn: 14.0,
              wind_dir_deg: 30,
              visibility_m: 10000,
            },
            ais_ok: true,
            newest_report_age_s: 12,
            source_url: 'https://aisstream.io',
            declared_bound: [],
            declared_bound_total: 0,
            coverage: 'strait',
          },
        ],
        vessels: [
          {
            mmsi: '271000111',
            imo: '9234567',
            name: 'MARMARA STAR',
            category: 'Cargo',
            ais_type: 70,
            lat: 41.04,
            lon: 29.02,
            sog_knots: 9.1,
            cog_deg: 20,
            heading_deg: 20,
            length_m: 176,
            beam_m: 26,
            draught_m: 9.2,
            destination: 'CONSTANTA',
            eta: '12-26 07:00',
            flag: 'TR',
            nav_status: 0,
            seen_at: '2026-12-25T09:59:48Z',
            age_s: 12,
            strait_id: 'istanbul',
            role: 'transit_forward',
            anchorage_id: null,
            source: 'aisstream',
          },
        ],
      },
    })
  );

  await page.route('**/api/v1/traffic/chokepoints*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        count: 24,
        disrupted_count: 1,
        estimate_label: 'IMF PortWatch satellite AIS',
        source_url: 'https://portwatch.imf.org',
        fetched_at: '2026-12-25T08:00:00Z',
        chokepoints: [
          {
            portid: 'chokepoint6',
            slug: 'bab-el-mandeb',
            name: 'Bab el-Mandeb Strait',
            avg7d: 28.4,
            baseline1yAvg: 61.2,
            pctVsBaseline: -53.6,
            zScore: -3.12,
            disruption: true,
            disruptionDirection: 'drop',
            latestDate: '2026-12-24',
          },
        ],
      },
    })
  );

  await page.route('**/api/v1/navwarnings*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        count: 2,
        with_geometry_count: 1,
        warnings: [
          {
            id: 'w1',
            issuer: 'NGA MSI',
            navarea: 'NAVAREA III',
            number: '112/26',
            issuedUtc: '2026-12-25T06:00:00Z',
            title: 'NAVAREA III 112/26',
            rawText: 'CABLE OPERATIONS IN 38-15.0N 026-12.0E.',
            rawTextUrl: 'https://msi.nga.mil/NavWarnings',
            positions: [{ lat: 38.25, lon: 26.2, raw: '38-15.0N 026-12.0E' }],
            geometry: { type: 'Point', coordinates: [26.2, 38.25] },
            source: 'nga-msi',
          },
          {
            id: 'w2',
            issuer: 'NGA MSI',
            navarea: 'HYDROLANT',
            number: '410/26',
            issuedUtc: '2026-12-25T05:00:00Z',
            title: 'HYDROLANT 410/26',
            rawText: 'GENERAL BROADCAST SCHEDULE NOTICE.',
            rawTextUrl: 'https://msi.nga.mil/NavWarnings',
            positions: [],
            geometry: null,
            source: 'nga-msi',
          },
        ],
      },
    })
  );

  for (const [width, height] of [
    [1440, 900],
    [360, 640],
  ] as const) {
    await page.setViewportSize({ width, height });

    // 1. K5.04 StraitsPage (gecit / worldmonitor)
    await page.goto('/?flags=-ocean_intro#/work/worldmonitor', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByTestId('straits-page')).toBeVisible();
    await expect(page.getByTestId('straits-kpi-transit')).toHaveText('11');
    expect(await canvasCount(page)).toBeLessThanOrEqual(1);
    expect(await misfits(page)).toEqual([]);
    await maybeSnap(page, `straits-${width}.png`);

    await page.getByTestId('straits-tab-chokepoints').click();
    await expect(page.getByTestId('global-chokepoints-table')).toBeVisible();
    expect(await misfits(page)).toEqual([]);

    // 2. K5.05 SeaMapPage (harita / world)
    await page.evaluate(() => {
      window.location.hash = '#/work/world';
    });
    await expect(page.getByTestId('sea-map-page')).toBeVisible();
    await expect(page.getByTestId('sea-map-active-warning')).toContainText('CABLE OPERATIONS');
    expect(await canvasCount(page)).toBeLessThanOrEqual(1);
    expect(await misfits(page)).toEqual([]);
    await maybeSnap(page, `seamap-${width}.png`);

    // 3. K5.12 PassagePage (rota / globe)
    await page.evaluate(() => {
      window.location.hash = '#/work/globe';
    });
    await expect(page.getByTestId('passage-page')).toBeVisible();
    await page.getByTestId('passage-origin').fill('TRKUS');
    await page.getByTestId('passage-dest').fill('GRSMI');
    await expect(page.getByTestId('passage-profile-section')).toBeVisible();
    expect(await canvasCount(page)).toBeLessThanOrEqual(1);
    expect(await misfits(page)).toEqual([]);
    await maybeSnap(page, `passage-${width}.png`);

    // 4. K5.08 AgentsPage native M31–M40 tools tab
    await page.evaluate(() => {
      window.location.hash = '#/work/port_agents';
    });
    await expect(page.getByTestId('agents-page')).toBeVisible();
    await page.getByTestId('agents-tab-tools').click();
    await expect(page.getByTestId('agents-native-tools')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    await maybeSnap(page, `agents-tools-${width}.png`);

    // 5. K5.24 NotebookScreen + DeckLogPage (defter deck-logbook half)
    await page.evaluate(() => {
      window.location.hash = '#/work/notebook';
    });
    await expect(page.getByTestId('screen-notebook')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('defter-tab-logbook').click();
    await expect(page.getByTestId('defter-logbook-half')).toBeVisible();
    if (width === 1440) {
      await page.getByTestId('logbook-note-input').fill('15.30 vardiya teslim alındı');
      await page.getByTestId('logbook-submit-btn').click();
      await expect(page.getByTestId('deck-logbook-entry')).toContainText('UTC');
    } else {
      await expect(page.getByTestId('deck-logbook-entry')).toContainText('vardiya teslim alındı');
    }
    expect(await misfits(page)).toEqual([]);
    await maybeSnap(page, `defter-logbook-${width}.png`);
  }

  expect(pageErrors).toEqual([]);
});
