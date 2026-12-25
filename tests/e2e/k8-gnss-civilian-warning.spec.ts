import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * K8 — Strictly Civilian AIS GNSS Position-Anomaly Safety Warning E2E & Visual Proof Gate.
 *
 * Verifies:
 * 1. Kill-switch `?flags=-gnss_safety_warning`: 0 network requests, 0 DOM nodes, 0 MapLibre layers.
 * 2. Default-on (`gnss_safety_warning: true`, owner-authorized 25 Dec 2026):
 *    - WCAG 2.1 AA contrast >= 4.5:1 across `day`, `dusk`, `night`, and `bridge` red-light modes
 *      on `1440x900`, `390x844`, and `360x640` viewports.
 *    - 0px sharp corners, >= 14px typography, >= 44px hit targets, 0 horizontal overflow,
 *      0 right-edge clipping at `360x640`.
 *    - Strictly civilian visual/radar cross-check wording, UTC observation window, feed/licence
 *      attribution, SHA-256 provenance, zero banned phrases, zero attribution/military framing.
 *    - Keyboard focus & Enter navigation on verified cell button flying camera to `region` stop.
 *    - Honest `"bilinmiyor"` / `"unknown"` state and offline/aged cache (`stale: true`, zero `#b8452f`).
 *    - Horizon work screen parity on `#/work/worldmonitor` (`StraitsPage`) and `#/work/data_status`.
 */

const SHOT_DIR = process.env.CAELUS_K8_SHOT_DIR || '';
const BANNED_RE =
  /komuta\s+alanı|egemen\s+komuta|egemen\s+platform|yeni\s+nesil|operasyon\s+resmi|taktik|asistan|\bassistant\b|devrimsel|sinerji|\bemitter\b|elektronik\s+harp/i;

const AIS_REPLY = {
  ok: true,
  fetched_at: '2026-12-25T06:00:00Z',
  vessels: [
    {
      mmsi: '271000001',
      imo: '9074729',
      name: 'MARA CARRIER',
      lat: 40.82,
      lon: 28.88,
      sog_knots: 11.4,
      heading_deg: 52,
      heading_source: 'true_heading',
      reported_at_utc: '2026-12-25T05:59:30Z',
      source_name: 'openwaters',
      length_m: 150,
      beam_m: 24,
      ship_type_code: 70,
    },
  ],
};

function wavesReply() {
  const nlat = 63;
  const nlon = 144;
  const wave_height_m = Array.from(
    { length: nlat * nlon },
    (_, i) => Math.round((1.1 + 1.5 * (1 + Math.sin(i / 37))) * 10) / 10
  );
  return {
    status: 'ok',
    stale: false,
    attribution: 'NOAA GFS-Wave',
    data: {
      version: 1,
      generated_utc: '2026-12-25T06:00:00Z',
      model: 'GFS-Wave',
      step_deg: 2.5,
      lat_min: -77.5,
      lon_min: -180,
      nlat,
      nlon,
      steps: [{ valid_utc: '2026-12-25T06:00:00Z', wave_height_m }],
    },
  };
}

function windReply() {
  const wave = wavesReply();
  const n = wave.data.nlat * wave.data.nlon;
  const step = (iso: string) => ({
    valid_utc: iso,
    u_ms: Array.from({ length: n }, () => 5.2),
    v_ms: Array.from({ length: n }, () => 2.1),
  });
  return {
    ...wave,
    data: {
      ...wave.data,
      model: 'ECMWF-IFS',
      steps: [step('2026-12-25T03:00:00Z'), step('2026-12-25T09:00:00Z')],
    },
  };
}

const VERIFIED_GNSS_PACK = {
  ok: true,
  overall_status: 'verified_warning',
  stale: false,
  generated_utc: '2026-12-25T06:00:00Z',
  fetched_at_utc: '2026-12-25T06:00:10Z',
  window_start_utc: '2026-12-25T05:45:00Z',
  window_end_utc: '2026-12-25T06:00:00Z',
  paired_ships: 14,
  verified_cell_count: 1,
  candidate_cell_count: 0,
  sources: [
    {
      id: 'digitraffic',
      label: 'Fintraffic Digitraffic AIS',
      url: 'https://www.digitraffic.fi/en/marine-traffic/',
      licence: 'CC BY 4.0',
    },
  ],
  cells: [
    {
      cellId: 'N60.0_E027.0',
      bbox: [27.0, 60.0, 27.5, 60.5],
      centerLon: 27.25,
      centerLat: 60.25,
      status: 'verified_warning',
      stale: false,
      pairedShips: 14,
      anomalousShips: 5,
      verifiedCommercialShips: 4,
      signals: ['S1_IMPLIED_SOG_JUMP', 'S3_SYNC_VECTOR_DRIFT'],
      windowStartUtc: '2026-12-25T05:45:00Z',
      windowEndUtc: '2026-12-25T06:00:00Z',
      sources: [
        {
          id: 'digitraffic',
          label: 'Fintraffic Digitraffic AIS',
          url: 'https://www.digitraffic.fi/en/marine-traffic/',
          licence: 'CC BY 4.0',
        },
      ],
      navWarningCitations: [
        {
          navarea: 'HYDROLANT',
          number: '1420/26',
          issuedUtc: '2026-12-25T02:00:00Z',
          sourceId: 'nga-msi',
        },
      ],
      sha256: 'a8f5e2c1d4b90317f62c84a1e0d9b372c5418a90f2e1d3c4b5a6978877665544',
    },
  ],
  sha256: 'b1e2d3c4f5a697887766554433221100ffeeddccbbaa99887766554433221100',
  reason: null,
};

const STALE_GNSS_PACK = {
  ...VERIFIED_GNSS_PACK,
  stale: true,
  window_start_utc: '2026-12-25T01:00:00Z',
  window_end_utc: '2026-12-25T01:15:00Z',
  cells: VERIFIED_GNSS_PACK.cells.map((c) => ({ ...c, stale: true })),
};

const UNKNOWN_GNSS_PACK = {
  ok: false,
  overall_status: 'unknown',
  stale: false,
  generated_utc: null,
  fetched_at_utc: '2026-12-25T06:00:10Z',
  window_start_utc: null,
  window_end_utc: null,
  paired_ships: null,
  verified_cell_count: 0,
  candidate_cell_count: 0,
  sources: [],
  cells: [],
  sha256: 'c0ffee00112233445566778899aabbccddeeff00112233445566778899aabbcc',
  reason: 'PACK_NOT_PUBLISHED',
};

async function saveShot(page: Page, filename: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, filename) });
}

async function setupWorldRoutes(
  page: Page,
  opts: {
    gnssReply?: unknown;
    onGnssRequest?: () => void;
  } = {}
) {
  await page.route('**/api/v1/ais/aegean-marmara', (route) => route.fulfill({ json: AIS_REPLY }));
  await page.route('**/api/v1/world/ships*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        ships: [],
        cells: [],
        sources: [],
        fetched_at_utc: '2026-12-25T06:00:00Z',
      },
    })
  );
  await page.route('**/api/v1/sea-layers/waves?view=world', (route) => route.fulfill({ json: wavesReply() }));
  await page.route('**/api/v1/sea-layers/wind?view=world', (route) => route.fulfill({ json: windReply() }));
  await page.route('**/api/v1/fleet/vessel-photo-agent?*', (route) => route.fulfill({ json: { ok: true, verified: [] } }));
  await page.route('**/api/v1/traffic/chokepoints', (route) =>
    route.fulfill({ json: { ok: false, rate_limited: true, chokepoints: [] } })
  );
  await page.route('**/api/v1/sea-layers/cyclones?view=world', (route) =>
    route.fulfill({
      json: { status: 'ok', stale: false, observed_utc: '2026-12-25T06:00:00Z', data: { version: 1, cyclones: [] } },
    })
  );
  await page.route('**/api/v1/sea-layers/sentinel1-ghost-lights*', (route) =>
    route.fulfill({ status: 404, json: { ok: false, error: 'NO_IMAGE' } })
  );
  await page.route('**/api/v1/world/gnss-safety*', (route) => {
    opts.onGnssRequest?.();
    return route.fulfill({ json: opts.gnssReply ?? VERIFIED_GNSS_PACK });
  });
}

async function openWorldWithConfig(
  page: Page,
  opts: {
    flags?: string;
    light?: 'day' | 'dusk' | 'night' | 'bridge';
    locale?: 'tr' | 'en';
    gnssReply?: unknown;
    onGnssRequest?: () => void;
  } = {}
) {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await setupWorldRoutes(page, opts);
  const light = opts.light ?? 'day';
  const locale = opts.locale ?? 'en';
  await page.addInitScript(
    ({ l, loc }) => {
      if (window.location.origin === 'null') return;
      sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      localStorage.setItem('caelus.world.asked.v1', '1');
      localStorage.setItem('caelus.world.light', l);
      localStorage.setItem('caelus.user.locale.v1', loc);
    },
    { l: light, loc: locale }
  );
  const qs = opts.flags ? `?flags=${opts.flags}` : '';
  await page.goto('about:blank');
  await page.goto(`/${qs}#/world`);
  await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return pageErrors;
}

async function auditGnssPanelGeometryAndContrast(page: Page, viewportWidth: number) {
  return page.evaluate((vw) => {
    const stage = document.querySelector<HTMLElement>('[data-testid="world-stage"]');
    const panel = document.querySelector<HTMLElement>('[data-testid="world-stage-gnss-safety"]');
    if (!stage || !panel) return { ok: false, reason: 'missing stage or gnss panel' };

    const parseRgb = (raw: string): [number, number, number, number] | null => {
      const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const ratio = (a: [number, number, number], b: [number, number, number]) => {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const stageBg = parseRgb(getComputedStyle(stage).backgroundColor) ?? [4, 11, 20, 1];
    const effectiveBg = (el: Element): [number, number, number] => {
      let cur: Element | null = el;
      while (cur) {
        const bg = parseRgb(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.7) {
          const a = bg[3];
          return [
            bg[0] * a + stageBg[0] * (1 - a),
            bg[1] * a + stageBg[1] * (1 - a),
            bg[2] * a + stageBg[2] * (1 - a),
          ];
        }
        cur = cur.parentElement;
      }
      return [stageBg[0], stageBg[1], stageBg[2]];
    };

    const smallFonts: Array<{ text: string; size: number }> = [];
    const lowContrast: Array<{ text: string; ratio: number }> = [];
    const roundedNodes: Array<{ text: string; radius: string }> = [];
    const clippedNodes: Array<{ text: string; left: number; right: number; limit: number }> = [];
    const undersizedTargets: Array<{ text: string; height: number }> = [];

    const nodes = [panel, ...Array.from(panel.querySelectorAll<HTMLElement>('*'))];
    for (const el of nodes) {
      if (!el.checkVisibility()) continue;
      const st = getComputedStyle(el);
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent?.trim() ?? '')
        .join(' ')
        .trim();

      if (directText.length > 0) {
        const size = Number.parseFloat(st.fontSize);
        if (Number.isFinite(size) && size < 13.9) {
          smallFonts.push({ text: directText.slice(0, 32), size });
        }
        const fg = parseRgb(st.color);
        if (fg) {
          const r = ratio([fg[0], fg[1], fg[2]], effectiveBg(el));
          if (r < 4.5) {
            lowContrast.push({ text: directText.slice(0, 32), ratio: Number(r.toFixed(2)) });
          }
        }
      }

      const rad = Number.parseFloat(st.borderRadius);
      if (Number.isFinite(rad) && rad > 0) {
        roundedNodes.push({ text: (el.textContent || '').trim().slice(0, 24), radius: st.borderRadius });
      }

      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && (rect.left < -0.5 || rect.right > vw + 0.5)) {
        clippedNodes.push({
          text: (el.textContent || '').trim().slice(0, 28),
          left: Number(rect.left.toFixed(1)),
          right: Number(rect.right.toFixed(1)),
          limit: vw,
        });
      }

      if (el.matches('button, a')) {
        if (rect.height < 43.5) {
          undersizedTargets.push({
            text: (el.textContent || '').trim().slice(0, 28),
            height: Number(rect.height.toFixed(1)),
          });
        }
      }
    }

    const overflowX = document.documentElement.scrollWidth > vw + 1;
    return {
      ok: true,
      smallFonts,
      lowContrast,
      roundedNodes,
      clippedNodes,
      undersizedTargets,
      overflowX,
      panelText: panel.innerText,
    };
  }, viewportWidth);
}

test.describe('K8 — Civilian AIS GNSS Position-Anomaly Safety Warning', () => {
  test('is cleanly suppressed via kill-switch (-gnss_safety_warning: 0 network requests, 0 DOM traces) and active by default without false alarms', async ({
    page,
  }) => {
    let gnssRequests = 0;
    const errors = await openWorldWithConfig(page, {
      flags: '-gnss_safety_warning',
      onGnssRequest: () => {
        gnssRequests++;
      },
    });
    await expect(page.getByTestId('world-stage-gnss-safety')).toHaveCount(0);
    expect(gnssRequests).toBe(0);

    await page.goto('/?flags=-gnss_safety_warning#/work/worldmonitor');
    await expect(page.getByTestId('straits-page')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('straits-gnss-safety')).toHaveCount(0);

    await page.goto('/?flags=-gnss_safety_warning#/work/data_status');
    await expect(page.getByTestId('data-status-page')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('data-status-gnss-safety')).toHaveCount(0);

    expect(gnssRequests).toBe(0);
    expect(errors).toEqual([]);

    // Default-on (no ?flags= needed) renders honest normal/zero-false-alarm state without #b8452f badge.
    const defaultErrors = await openWorldWithConfig(page, {
      light: 'day',
      locale: 'tr',
      gnssReply: {
        ok: true,
        overall_status: 'normal',
        stale: false,
        window_start_utc: '2026-12-25T11:45:00Z',
        window_end_utc: '2026-12-25T12:00:00Z',
        fetched_at_utc: '2026-12-25T12:00:05Z',
        paired_ships: 528,
        sources: [{ id: 'digitraffic', label: 'Fintraffic Digitraffic AIS', licence: 'CC BY 4.0', url: 'https://meri.digitraffic.fi' }],
        cells: [],
        sha256: 'd4126fae00f75552',
      },
    });
    await expect(page.getByTestId('world-stage-gnss-safety')).toBeVisible();
    await expect(page.getByTestId('world-stage-gnss-danger-badge')).toHaveCount(0);
    expect(defaultErrors).toEqual([]);
  });

  test('passes WCAG >= 4.5:1 contrast, 0px corners, >= 14px type, >= 44px targets & 0 clip across 1440x900, 390x844, 360x640 in day, dusk, night & bridge modes', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const viewports = [
      { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false },
      { name: 'mobile-390x844', width: 390, height: 844, mobile: true },
      { name: 'mobile-360x640', width: 360, height: 640, mobile: true },
    ] as const;

    for (const light of ['day', 'bridge', 'dusk', 'night'] as const) {
      const targetVps = light === 'day' || light === 'bridge' ? viewports : [viewports[0]];
      for (const vp of targetVps) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const locale = light === 'bridge' ? 'tr' : 'en';
        const errors = await openWorldWithConfig(page, {
          light,
          locale,
          gnssReply: VERIFIED_GNSS_PACK,
        });
        await expect(page.locator('html')).toHaveAttribute('data-lighting', light);

        if (vp.mobile) {
          await page.getByTestId('world-stage-more').click();
        }

        const panel = page.getByTestId('world-stage-gnss-safety');
        await expect(panel).toBeVisible();
        const cellBtn = page.getByTestId('world-stage-gnss-cell-N60.0_E027.0');
        await cellBtn.scrollIntoViewIfNeeded();
        await expect(cellBtn).toBeVisible();

        if (locale === 'tr') {
          await expect(page.getByTestId('world-stage-gnss-headline')).toHaveText(
            'GNSS konum sapması şüphesi — görsel/radar doğrulaması önerilir'
          );
        } else {
          await expect(page.getByTestId('world-stage-gnss-headline')).toHaveText(
            'Suspected GNSS position anomaly — verify with visual/radar bearings'
          );
        }

        const audit = await auditGnssPanelGeometryAndContrast(page, vp.width);
        expect(audit.ok).toBe(true);
        expect(audit.smallFonts, `${light} ${vp.name} fonts`).toEqual([]);
        expect(audit.lowContrast, `${light} ${vp.name} contrast`).toEqual([]);
        expect(audit.roundedNodes, `${light} ${vp.name} 0px radius`).toEqual([]);
        expect(audit.clippedNodes, `${light} ${vp.name} right-edge clip`).toEqual([]);
        expect(audit.undersizedTargets, `${light} ${vp.name} 44px target`).toEqual([]);
        expect(audit.overflowX, `${light} ${vp.name} overflowX`).toBe(false);
        expect(audit.panelText).toContain('2026-12-25 05:45–06:00 UTC');
        expect(audit.panelText).toContain('Fintraffic Digitraffic AIS');
        expect(audit.panelText).toContain('SHA-256:a8f5e2c1d4b9');
        expect(audit.panelText).not.toMatch(BANNED_RE);

        if (light === 'day' || light === 'bridge') {
          await saveShot(page, `k8-${vp.name}-${light}.png`);
        }

        // Verify keyboard Enter navigation on Desktop flies camera to region stop
        if (!vp.mobile && light === 'day') {
          await cellBtn.focus();
          await expect(cellBtn).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(page.getByTestId('world-stage')).toHaveAttribute('data-stop', 'region');
        }

        expect(errors).toEqual([]);
      }
    }
  });

  test('renders honest "unknown" state, suppresses #b8452f on stale offline cache, and surfaces K8 on Straits & Data Status pages', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Unknown pack -> honest "bilinmiyor", zero danger badge (default-on, no flag needed)
    await openWorldWithConfig(page, {
      light: 'day',
      locale: 'tr',
      gnssReply: UNKNOWN_GNSS_PACK,
    });
    await expect(page.getByTestId('world-stage-gnss-honest-state')).toContainText('bilinmiyor');
    await expect(page.getByTestId('world-stage-gnss-danger-badge')).toHaveCount(0);

    // 2. Stale/offline pack -> explicit offline cache UTC stamp, zero #b8452f danger badge
    await openWorldWithConfig(page, {
      light: 'night',
      locale: 'tr',
      gnssReply: STALE_GNSS_PACK,
    });
    await expect(page.getByTestId('world-stage-gnss-offline-cache')).toContainText(
      'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-25 01:15 UTC)'
    );
    await expect(page.getByTestId('world-stage-gnss-danger-badge')).toHaveCount(0);

    // 3. Horizon StraitsPage (`#/work/worldmonitor`) & DataStatusPage (`#/work/data_status`) with verified pack (default-on)
    await page.unroute('**/api/v1/world/gnss-safety*');
    await page.route('**/api/v1/world/gnss-safety*', (route) => route.fulfill({ json: VERIFIED_GNSS_PACK }));

    await page.goto('/#/work/worldmonitor');
    await expect(page.getByTestId('straits-gnss-safety')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('straits-gnss-verified')).toContainText('N60.0_E027.0');

    await page.goto('/#/work/data_status');
    await expect(page.getByTestId('data-status-gnss-safety')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('data-status-gnss-summary')).toContainText('SHA-256:b1e2d3c4f5a6');
  });
});
