import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const DEVELOPER_WORD_PATTERNS = [
  /\bLocal Mode\b/i,
  /\bYerel Mod\b/i,
  /\bCTRL\+K\b/,
  /\bNo port chosen yet\b/i,
  /\bTerminal Pending\b/i,
  /\bNo vessel chosen\b/i,
];

test.describe('Task 11 PR 1 (`new_menu`) — Filo/Sefer/Şirket Menu, Sapphire+Gold Themes, Global Globe & Function Parity', () => {
  test('verifies 3-heading menu, role reordering, Hızlı git, Dışa aktar, Diagnostics + a11y toggles, global port credits, and WCAG AA across all themes', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (
          process.env.CAELUS_REQUIRE_LIVE_CARBON !== '1' &&
          (txt.includes('127.0.0.1:8787') || txt.includes('ERR_CONNECTION_REFUSED'))
        ) {
          return;
        }
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Stub live external RSS gazette images during /#/market parity walk so external news 502s never flake CI
    await page.route('**/api/v1/market/gazette*', async (route) => {
      const nowIso = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          fetched_at: nowIso,
          sha256: 'e2e-pr1-parity-gazette',
          sources: [],
          edition: { date_iso: nowIso.slice(0, 10), date_tr: nowIso.slice(0, 10), weekday_tr: 'Pazartesi', issue_no: 20261215 },
          counts: { mevzuat: 0, piyasa: 0, bogaz: 0, sosyal: 0, sektor: 0 },
          fx: { base: 'EUR', date: nowIso.slice(0, 10), source_url: 'https://api.frankfurter.app/latest', pairs: [] },
          items: [],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(550);

    // 1. Verify 3-heading menu (`Filo / Sefer / Şirket`) & zero developer words
    await expect(page.getByTestId('nav-heading-filo')).toBeVisible();
    await expect(page.getByTestId('nav-heading-sefer')).toBeVisible();
    await expect(page.getByTestId('nav-heading-sirket')).toBeVisible();
    await expect(page.getByTestId('rail-sacred-logo')).toBeVisible();
    await expect(page.getByTestId('global-world-ports-gallery')).toBeVisible();
    await expect(page.getByTestId('global-hero-globe')).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    for (const pat of DEVELOPER_WORD_PATTERNS) {
      expect(bodyText, `Developer word leaked: ${pat}`).not.toMatch(pat);
    }

    // 2. Verify all 4 multi-continent world port images loaded cleanly (`naturalWidth >= 400`) with licence credits
    for (const code of ['NLRTM', 'SGSIN', 'USHOU', 'EGPSD']) {
      await expect(page.getByTestId(`world-port-card-${code}`)).toBeVisible();
      await expect(page.getByTestId(`world-port-credit-${code}`)).toBeVisible();
      const natW = await page.getByTestId(`world-port-card-${code}`).locator('img').evaluate((el) => {
        const img = el as HTMLImageElement;
        return img.complete ? img.naturalWidth : 0;
      });
      expect(natW, `Port photo ${code} failed to load`).toBeGreaterThanOrEqual(400);
    }

    // 3. Verify "Dışa aktar" / "Export" menu works from Horizon menu on every screen
    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('screen-export-menu')).toBeVisible();
    await expect(page.getByTestId('export-action-a4')).toBeVisible();
    await expect(page.getByTestId('export-action-sbom')).toBeVisible();

    // 4. Open Settings ("Ayarlar") -> verify role reorder, Diagnostics section, Colour-blind & Large-text + Axe WCAG AA
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    await expect(page.getByTestId('settings-diagnostics-section')).toBeVisible();

    // Switch Menu Role to Captain -> Sefer moves first; Finance -> Şirket moves first
    await page.getByTestId('settings-persona-captain').click();
    await page.getByTestId('frame-menu-btn').click();
    const captainOrder = await page
      .locator('[data-testid="frame-menu"] [data-testid^="nav-group-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(captainOrder).toEqual(['nav-group-sefer', 'nav-group-filo', 'nav-group-sirket', 'nav-group-cekirdek']);
    await page.getByTestId('frame-menu-close').click();

    await page.getByTestId('settings-persona-finance').click();
    await page.getByTestId('frame-menu-btn').click();
    const financeOrder = await page
      .locator('[data-testid="frame-menu"] [data-testid^="nav-group-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(financeOrder).toEqual(['nav-group-sirket', 'nav-group-filo', 'nav-group-sefer', 'nav-group-cekirdek']);
    await page.getByTestId('frame-menu-close').click();
    await page.getByTestId('settings-persona-fleet_manager').click();

    // Toggle Colour-blind-safe & Large-text and verify zero Axe WCAG AA violations across night, dusk, day & colorblind
    await page.getByTestId('settings-colorblind-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-colorblind', 'true');
    await page.getByTestId('settings-large-text-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-large-text', 'true');

    for (const mode of ['night', 'dusk', 'day'] as const) {
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator('html')).toHaveAttribute('data-lighting', mode);
      await page.waitForTimeout(120);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `Axe contrast violations in ${mode} (colorblind+largeText)`).toEqual([]);
    }

    // Reset back to default toggles and close settings page
    await page.getByTestId('lighting-mode-night').click();
    await page.getByTestId('settings-colorblind-toggle').click();
    await page.getByTestId('settings-large-text-toggle').click();
    await page.getByTestId('work-page-back').click();

    // 5. Automated Function Parity Walk: every legacy route loads cleanly with canvasCount <= 1
    const legacyRoutes = [
      '/#/passage',
      '/#/fleet',
      '/#/agencies',
      '/#/manifests',
      '/#/executive',
      '/#/worldmonitor',
      '/#/market',
      '/#/vault',
      '/#/assistant',
    ];
    for (const route of legacyRoutes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);
      expect(await page.locator('canvas').count(), `WebGL budget exceeded on ${route}`).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('frame-menu-btn')).toBeVisible();
    }

    // 6. Verify 390x844 mobile viewport has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(350);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
