import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const FORBIDDEN_WORDS_RE =
  /\b(asistan|assistant|komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji|Local Mode|CTRL\+K)\b/i;

test.describe('Task 11 PR 2 (`new_menu`) — "Bugün" Role-Based Home, Daily 3D Cover & Cached Morning Brief', () => {
  test('verifies Bugün daily cover, Morning Brief, 4-role switching synced with 3-heading rail, seeded real certificate card, logo return, mobile 390x844, and WCAG AA across themes', async ({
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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });

    // 1. Daily 3D Fleet Cover + "Bugün" landing view visible with zero fabricated alerts
    await expect(page.getByTestId('bugun-daily-cover-sentence')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('bugun-morning-brief')).toBeVisible();
    await expect(page.getByTestId('bugun-morning-brief-text')).not.toBeEmpty();
    await expect(page.getByTestId('bugun-role-metrics')).toBeVisible();
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

    const initialCover = await page.getByTestId('bugun-daily-cover-sentence').innerText();
    expect(initialCover).toMatch(/Today:\s*\d+\s+ships?\s+at\s+sea,\s*\d+\s+alerts?/i);

    // 2. Role switcher on Bugün syncs 2-way with Horizon menu group order
    await page.getByTestId('bugun-role-btn-captain').click();
    await expect(page.getByTestId('bugun-role-home')).toHaveAttribute('data-active-role', 'captain');
    await page.getByTestId('frame-menu-btn').click();
    const captainHeadings = await page
      .locator('[data-testid="frame-menu"] [data-testid^="nav-group-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(captainHeadings).toEqual(['nav-group-sefer', 'nav-group-filo', 'nav-group-sirket', 'nav-group-cekirdek']);
    await page.getByTestId('frame-menu-close').click();

    await page.getByTestId('bugun-role-btn-finance').click();
    await expect(page.getByTestId('bugun-role-home')).toHaveAttribute('data-active-role', 'finance');
    await page.getByTestId('frame-menu-btn').click();
    const financeHeadings = await page
      .locator('[data-testid="frame-menu"] [data-testid^="nav-group-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(financeHeadings).toEqual(['nav-group-sirket', 'nav-group-filo', 'nav-group-sefer', 'nav-group-cekirdek']);
    await page.getByTestId('frame-menu-close').click();

    await page.getByTestId('bugun-role-btn-agent').click();
    await expect(page.getByTestId('bugun-role-home')).toHaveAttribute('data-active-role', 'agent');
    await page.getByTestId('bugun-role-btn-fleet_manager').click();
    await expect(page.getByTestId('bugun-role-home')).toHaveAttribute('data-active-role', 'fleet_manager');

    // 3. Seed a real ship IOPP certificate expiring in 9 days into browser certificate store -> verify ranked situation card
    const nineDaysFromNow = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
    await page.evaluate((expIso) => {
      window.localStorage.setItem(
        'caelus.ship-certificates.v1',
        JSON.stringify([
          {
            id: 'e2e-cert-iopp-9d',
            imo: '9074729',
            kind: 'iopp',
            customTitle: null,
            number: 'IOPP-2026-9D',
            issuedBy: 'DNV',
            issuedOn: '2021-12-24',
            expiresOn: expIso,
            createdAtUtc: new Date().toISOString(),
          },
        ])
      );
    }, nineDaysFromNow);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });

    const firstCard = page.getByTestId('bugun-situation-card').first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard).toHaveAttribute('data-severity', 'critical');
    await expect(firstCard.getByTestId('bugun-card-headline')).toContainText(/IOPP/i);
    await expect(firstCard.getByTestId('bugun-card-headline')).toContainText(/9 days/i);

    // Toggle evidence strip on situation card
    await firstCard.getByTestId('bugun-card-evidence-btn').click();
    await expect(firstCard.getByTestId('bugun-card-evidence-drawer')).toContainText('CERT_IOPP');

    // Click primary action -> navigates to Fleet Studio (Horizon); clicking sacred emblem returns to Bugün
    await firstCard.getByTestId('bugun-card-action').click();
    await expect(page.getByTestId('fleet-horizon')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('header-caelus-logo').click();
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });

    // 4. Verify zero banned words and zero Axe WCAG AA violations across Night, Dusk, and Day themes
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(FORBIDDEN_WORDS_RE);

    for (const mode of ['night', 'dusk', 'day'] as const) {
      await page.getByTestId('frame-menu-btn').click();
      await page.getByTestId('topbar-tools-drawer-btn').click();
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator('html')).toHaveAttribute('data-lighting', mode);
      await page.getByTestId('work-page-back').click();
      await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(120);
      const axe = await new AxeBuilder({ page }).include('[data-testid="bugun-role-home"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `Axe violations on Bugün in ${mode} theme`).toEqual([]);
    }
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await page.getByTestId('lighting-mode-night').click();
    await page.getByTestId('work-page-back').click();

    // 5. Verify 390x844 mobile layout has zero horizontal overflow and shows Bugün cleanly
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
