import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { SEA_TWIN_AREAS, type SeaTwinAreaId } from '../../src/domain/seaTwin/areas';
import type { QueueAreaSummary, QueueForecastBucket, QueueSummary } from '../../src/domain/seaTwin/queue';
import { NOTARY_PUBLISHED_KEYS } from '../../src/domain/notary/publishedKeys';
import { buildNotaryRecord } from '../../src/domain/notary/record';
import { notaryKeyId, sealRecord, type NotaryPublicKey } from '../../src/domain/notary/seal';
import { twoSidedCase } from '../domain/notary/fixtures';

const VIEWPORTS = [
  { width: 360, height: 640, tag: '360x640' },
  { width: 390, height: 844, tag: '390x844' },
  { width: 1440, height: 900, tag: '1440x900' },
] as const;

const BANNED_REGEX =
  /\b(asistan|assistant|komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji|8607933|İDO EGE|IDO_EGE)\b/i;

function saveShotIfConfigured(page: Page, filename: string): Promise<void> {
  const dir = process.env.CAELUS_K7_SCREENSHOT_DIR;
  if (!dir) return Promise.resolve();
  fs.mkdirSync(dir, { recursive: true });
  return page.screenshot({ path: path.join(dir, filename), fullPage: false }).then(() => undefined);
}

async function assertHorizonGeometryAndStyle(page: Page): Promise<void> {
  const audit = await page.evaluate(() => {
    const docEl = document.documentElement;
    const horizontalOverflow = docEl.scrollWidth - docEl.clientWidth;
    const navEl = document.querySelector('.k7-nav') as HTMLElement | null;
    const navOverflow = navEl ? navEl.scrollWidth - navEl.clientWidth : 0;
    const root = document.querySelector('.k7-root');
    if (!root) return { hasRoot: false, horizontalOverflow, navOverflow, minFontPx: 0, nonZeroRadius: 0, text: '' };

    let minFontPx = 999;
    let nonZeroRadius = 0;
    const elements = root.querySelectorAll('*');
    for (const el of elements) {
      const htmlEl = el as HTMLElement;
      const rect = htmlEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const cs = window.getComputedStyle(htmlEl);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (cs.borderRadius && cs.borderRadius !== '0px') {
        nonZeroRadius += 1;
      }
      const directText = Array.from(htmlEl.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0,
      );
      if (directText) {
        const fsPx = Number.parseFloat(cs.fontSize);
        if (Number.isFinite(fsPx) && fsPx < minFontPx) minFontPx = fsPx;
      }
    }
    return {
      hasRoot: true,
      horizontalOverflow,
      navOverflow,
      minFontPx: minFontPx === 999 ? 16 : minFontPx,
      nonZeroRadius,
      text: (root as HTMLElement).innerText || '',
    };
  });

  expect(audit.hasRoot).toBe(true);
  expect(audit.horizontalOverflow).toBeLessThanOrEqual(1);
  expect(audit.navOverflow).toBeLessThanOrEqual(1);
  expect(audit.nonZeroRadius).toBe(0);
  expect(audit.minFontPx).toBeGreaterThanOrEqual(14);
  expect(audit.text).not.toMatch(BANNED_REGEX);
}

function makeQueueSummary(nowMs: number, passingAreas: readonly SeaTwinAreaId[]): QueueSummary {
  const nowIso = new Date(nowMs).toISOString();
  const isoPlus = (h: number) => new Date(nowMs + h * 3_600_000).toISOString();
  const mkArea = (id: SeaTwinAreaId): QueueAreaSummary => {
    const better = passingAreas.includes(id);
    const bucket = (
      horizonH: 1 | 6 | 24,
      method: 'persistence' | 'daily_cycle',
      p50Ships: number,
    ): QueueForecastBucket => ({
      horizonH,
      method,
      n: 30,
      p50Ships,
      p90Ships: p50Ships * 2,
      latestPredicted: 28,
      latestTargetUtc: isoPlus(horizonH),
    });
    return {
      area: id,
      latestCount: 28,
      latestAtUtc: nowIso,
      last48h: [[nowIso, 28]],
      forecasts: ([1, 6, 24] as const).flatMap((h) => [
        bucket(h, 'persistence', 6),
        bucket(h, 'daily_cycle', better ? 3 : 8),
      ]),
      measured: better ? [{ horizonH: 6, method: 'daily_cycle' }] : [],
      waits: {
        n7d: 26,
        p50H: 8,
        p90H: 12,
        forecastH: 8,
        forecastErrorN: 18,
        forecastErrorP50H: 1,
        forecastErrorP90H: 2.5,
      },
    };
  };
  return {
    generatedAtUtc: nowIso,
    minSamplesToShow: 24,
    minCompletedWaits: 10,
    areas: SEA_TWIN_AREAS.map((a) => mkArea(a.id)),
    daily: [],
  };
}

test.describe('Paket F (K7 Phase 6 Notary & Phase 7 Wait Killer)', () => {
  test('Phase 6.3 & 6.6: Notary split timeline renders single gold disagreement gap and exports PDF/JSON cleanly across 360/390/1440', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/notary');
    await expect(page.getByTestId('notary-page')).toBeVisible();
    await expect(page.getByTestId('notary-legal-limit-banner')).toContainText(/not legal advice/i);

    await page.getByTestId('notary-input-vessel').fill('NORTHERN HORIZON');
    await page.getByTestId('notary-input-port').fill('Rotterdam');
    await page.getByTestId('notary-input-tz').fill('Europe/Amsterdam');
    await page.getByTestId('notary-input-nor').fill('2026-03-02T05:00');
    await page.getByTestId('notary-input-completed').fill('2026-03-10T05:00');
    await page.getByTestId('notary-input-cargo').fill('30000');
    await page.getByTestId('notary-input-allowance').fill('72');
    await page.getByTestId('notary-input-turntime').fill('12');
    await page.getByTestId('notary-input-owner-dem').fill('14400');
    await page.getByTestId('notary-input-charterer-dem').fill('14400');
    await page.getByTestId('notary-input-int-kind').selectOption('weather');
    await page.getByTestId('notary-input-int-from').fill('2026-03-03T06:00');
    await page.getByTestId('notary-input-int-to').fill('2026-03-03T16:00');
    await page.getByTestId('notary-input-clause-num').fill('8');
    await page.getByTestId('notary-input-clause-text').fill('Weather interruption clause text.');
    await page.getByTestId('notary-build-submit').click();

    await expect(page.getByTestId('notary-timeline-unified-line')).toBeVisible();
    await expect(page.getByTestId('notary-timeline-part-marker')).toBeVisible();
    await expect(page.getByTestId('notary-timeline-disagreement-gap')).toBeVisible();
    await expect(page.locator('.k7-gold-decision')).toHaveCount(0);

    // Verify PDF download starts with %PDF-
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('notary-export-pdf').click(),
    ]);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const header = fs.readFileSync(pdfPath!).subarray(0, 5).toString('ascii');
    expect(header).toBe('%PDF-');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.getByTestId('notary-active-record-section').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await assertHorizonGeometryAndStyle(page);
      await saveShotIfConfigured(page, `notary-split-${vp.tag}.png`);
    }

    expect(errors).toEqual([]);
  });

  test('Phase 6.5: Public accountless /notary/verify checks seals locally with zero upload and catches 1 changed byte', async ({
    page,
  }) => {
    const errors: string[] = [];
    const postRequests: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('request', (req) => {
      if (req.method() !== 'GET' && req.method() !== 'HEAD') {
        postRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    const pair = (await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const pubHex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
    const testKey: NotaryPublicKey = {
      key_id: notaryKeyId(pubHex),
      public_key_hex: pubHex,
      valid_from_utc: '2026-01-01T00:00:00.000Z',
      valid_until_utc: '2026-09-01T00:00:00.000Z',
      compromised: false,
    };

    const built = buildNotaryRecord({
      vessel: { name: 'BALTIC VERIFIER', imo: null, mmsi: null },
      port: { name: 'Singapore', unlocode: 'SGSIN', time_zone: 'Asia/Singapore' },
      events: [],
      laytime: twoSidedCase(),
      corrects_sha256: null,
    });
    if (!built.ok) throw new Error('record fixture failed');

    const sealed = await sealRecord(built.record, {
      sealedAtUtc: '2026-05-10T12:00:00.000Z',
      keyId: testKey.key_id,
      sign: async (m) => new Uint8Array(await webcrypto.subtle.sign('Ed25519', pair.privateKey, m)),
    });
    const validBuf = Buffer.from(sealed.text, 'utf8');

    await page.route('**/api/v1/notary/keys', (route) =>
      route.fulfill({
        json: {
          ok: true,
          sealing_available: true,
          keys: [...NOTARY_PUBLISHED_KEYS, testKey],
          unpublished_key: null,
        },
      }),
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/notary/verify');
    await expect(page.getByTestId('notary-verify-page')).toBeVisible();
    await expect(page.getByTestId('notary-verify-legal-limit')).toContainText(/not legal advice/i);

    await page.getByTestId('notary-verify-file-input').setInputFiles({
      name: 'caelus-seal-test.json',
      mimeType: 'application/json',
      buffer: validBuf,
    });

    await expect(page.getByTestId('notary-verify-verdict')).toHaveAttribute('data-status', 'valid');
    await expect(page.getByTestId('notary-verify-key-id')).toContainText(/Rotated historical key/i);
    await expect(page.getByTestId('notary-timeline-disagreement-gap')).toBeVisible();
    expect(postRequests).toEqual([]);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      await assertHorizonGeometryAndStyle(page);
      await saveShotIfConfigured(page, `notary-verify-${vp.tag}.png`);
    }

    // Now flip 1 byte and verify visible failure!
    const tamperedBuf = Buffer.from(validBuf);
    tamperedBuf[18] ^= 1;
    await page.getByTestId('notary-verify-file-input').setInputFiles({
      name: 'caelus-seal-tampered.json',
      mimeType: 'application/json',
      buffer: tamperedBuf,
    });
    await expect(page.getByTestId('notary-verify-verdict')).toHaveAttribute('data-status', 'broken');
    expect(postRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('Phase 7.1–7.6: Wait Killer renders honest queue-only state when <2 areas pass, and Z3 + red warning + single gold draft button when open', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    const distWasmDir = path.resolve(process.cwd(), 'dist', 'wasm');
    await page.route('**/api/v1/ai-models/z3-solver-js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: fs.readFileSync(path.join(distWasmDir, 'z3-built.js')),
      }),
    );
    await page.route('**/api/v1/ai-models/z3-solver-wasm', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/octet-stream',
        body: fs.readFileSync(path.join(distWasmDir, 'z3-built.wasm.data')),
      }),
    );
    await page.route('**/api/v1/sea-twin/windows', (route) =>
      route.fulfill({ json: { ok: true, areas: [] } }),
    );
    await page.route('**/api/v1/ports/open-sea**', (route) =>
      route.fulfill({ json: { ok: true, cells: [] } }),
    );
    await page.route('**/data/open_sea_cells.json', (route) =>
      route.fulfill({ json: { cells: [] } }),
    );

    // 1. Gate closed (< 2 areas pass): honest queue-only state, 0 gold buttons.
    let openTwoAreas = false;
    await page.route('**/api/v1/sea-twin/queue', (route) =>
      route.fulfill({
        json: {
          ok: true,
          ...makeQueueSummary(
            Date.now(),
            openTwoAreas ? ['gibraltar', 'singapore_malacca'] : ['gibraltar'],
          ),
        },
      }),
    );
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: {
          ok: true,
          user: { id: 'usr_1', email: 'ops@alpha.example', display_name: 'Ops Manager' },
          companies: [
            {
              id: 'cmp_alpha',
              legal_name: 'Alpha Maritime',
              short_code: 'ALP',
              brand_color: null,
              home_port_unlocode: 'NLRTM',
              role: 'owner',
              ship_count: 0,
            },
          ],
        },
      }),
    );
    await page.route('**/api/v1/companies/cmp_alpha/ships', (route) =>
      route.fulfill({ json: { ok: true, ships: [] } }),
    );
    await page.route('**/api/v1/wait-killer/companies/cmp_alpha/ledger', (route) =>
      route.fulfill({
        json: {
          ok: true,
          entries: [],
          head: null,
          verified: true,
          verification: { ok: true },
          summary: {
            rows: [],
            accepted: 2,
            declined: 1,
            undecided: 0,
            right: 1,
            tooLate: 1,
            tooEarly: 0,
            notKnown: 0,
            corrected: 0,
            seaFuelSavedKg: 3200,
            savingNotKnown: 0,
          },
        },
      }),
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/wait-killer');
    await expect(page.getByTestId('wait-killer-queue-only')).toBeVisible();
    await expect(page.getByTestId('wait-killer-honest-refusal')).toContainText(/at least 2 areas/i);
    await expect(page.locator('.k7-gold-decision')).toHaveCount(0);
    await assertHorizonGeometryAndStyle(page);
    await saveShotIfConfigured(page, 'wait-killer-queue-only-1440x900.png');

    // 2. Gate open (>= 2 areas pass): run real Z3 WASM solver, unknown fuel, red contract warning & single gold button.
    openTwoAreas = true;
    await page.reload();
    await expect(page.getByTestId('wait-killer-queue-section')).toBeVisible();

    await page.getByTestId('wk-input-ship-name').fill('ATLANTIC MERIDIAN');
    await page.getByTestId('wk-input-min-speed').fill('6');
    await page.getByTestId('wk-input-max-speed').fill('15');
    await page.getByTestId('wk-input-max-wave').fill('3');
    await page.getByTestId('wk-input-max-wind').fill('30');

    await page.getByTestId('wk-select-charter-kind').selectOption('voyage');
    await page.getByTestId('wk-input-confirmed-by').fill('Ops Manager');
    await page.getByTestId('wk-confirm-contract').click();
    await expect(page.getByTestId('wait-killer-red-contract-warning')).toBeVisible();

    await page.getByTestId('wk-input-distance').fill('120');
    await page.getByTestId('wk-input-speed').fill('12');
    await page.getByTestId('wk-input-margin').fill('60');
    await page.getByTestId('wk-select-cancelling').selectOption('none');
    await page.getByTestId('wk-input-route-wave').fill('1.2');
    await page.getByTestId('wk-input-route-wind').fill('14');
    await page.getByTestId('wait-killer-evaluate-btn').click();

    await expect(page.getByTestId('wait-killer-decision-sentence')).toContainText(/Slow from 12\.0 kn/i, {
      timeout: 35_000,
    });
    await expect(page.getByTestId('wait-killer-burn-just_in_time')).toHaveText('unknown');
    await expect(page.getByTestId('wait-killer-red-contract-warning')).toBeVisible();
    await expect(page.locator('.k7-gold-decision')).toHaveCount(1);
    await expect(page.getByTestId('wk-ledger-too-late')).toHaveText('1');

    await page.getByTestId('wait-killer-draft-btn').click();
    await expect(page.getByTestId('wait-killer-draft-paper')).toContainText('Fuel saving: not known.');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      await assertHorizonGeometryAndStyle(page);
      await saveShotIfConfigured(page, `wait-killer-open-${vp.tag}.png`);
    }

    expect(errors).toEqual([]);
  });
});
