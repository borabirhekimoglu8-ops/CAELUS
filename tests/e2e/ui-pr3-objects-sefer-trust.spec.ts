import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const FORBIDDEN_WORDS_RE =
  /\b(asistan|assistant|komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji|Local Mode|CTRL\+K)\b/i;

test.describe('Task 11 PR 3 (`new_menu`) — Ship / Port / Voyage Pages, Sefer Wizard, TrustDot & Çekirdek Bar', () => {
  test('verifies zero-neuron Çekirdek bar routing, Canonical Ship/Port/Voyage pages, TrustDot evidence, 5-step Sefer wizard, Ask Core context, themes & 390x844 mobile', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const externalRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (
          process.env.CAELUS_REQUIRE_LIVE_CARBON !== '1' &&
          (txt.includes('127.0.0.1:8787') || txt.includes('ERR_CONNECTION_REFUSED'))
        ) {
          return;
        }
        // The browser does not put the address in the message, so it is added here.
        consoleErrors.push(`${txt} @ ${msg.location().url}`);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => {
      const url = req.url();
      if (
        /^https?:\/\//i.test(url) &&
        !url.startsWith('http://127.0.0.1') &&
        !url.startsWith('http://localhost')
      ) {
        externalRequests.push(url);
      }
    });

    // A slow ETA source must not hide what is already on the device (the certificate ring).
    await page.route('**/api/v1/voyage/eta**', async (r) => {
      await new Promise((f) => setTimeout(f, 12_000));
      await r.continue().catch(() => {});
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });

    const askViaSearch = async (query: string) => {
      await page.getByTestId('topbar-cmd-os-btn').click();
      await expect(page.getByTestId('command-palette-input')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('command-palette-input').fill(query);
      await page.getByTestId('cmd-ask-caelus').click();
    };

    // 1. Unified Horizon Search visible at 1440x900
    await expect(page.getByTestId('topbar-cmd-os-btn')).toBeVisible({ timeout: 10_000 });

    // 2. Zero-neuron query: "Piraeus entry" -> Canonical Port Page (GRPIR)
    await askViaSearch('Piraeus entry');
    await expect(page.getByTestId('canonical-port-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('canonical-port-selector')).toHaveValue('GRPIR');
    await expect(page.getByTestId('port-entry-req-card')).toBeVisible();
    await expect(page.getByTestId('port-agents-card')).toBeVisible();
    await expect(page.getByTestId('port-activity-card')).toBeVisible();
    await expect(page.getByTestId('port-warnings-card')).toBeVisible();

    // 3. Zero-neuron query: "Mersin hava yarın" -> Canonical Port Page (TRMER + tomorrow weather card)
    await askViaSearch('Mersin hava yarın');
    await expect(page.getByTestId('canonical-port-selector')).toHaveValue('TRMER');
    await expect(page.getByTestId('port-weather-tomorrow-card')).toBeVisible();

    // 4. TrustDot click opens full evidence chain
    const firstTrustDot = page.getByTestId('canonical-port-page').getByTestId('trust-dot').first();
    await expect(firstTrustDot).toBeVisible();
    await firstTrustDot.click();
    await expect(page.getByTestId('trust-dot-evidence').first()).toBeVisible();

    // 5. Zero-neuron query: "9074729 certificate" -> Fleet Horizon with <= 1 canvas
    await askViaSearch('9074729 certificate');
    await expect(page.getByTestId('fleet-horizon')).toBeVisible({ timeout: 15_000 });
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

    // 6. Start a voyage via promoted Horizon Voyage Start page (5 steps -> saves real voyage)
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('primary-rail-voyage_start').click();
    await expect(page.getByTestId('voyage-start-page')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('voyage-imo').fill('9074729');
    await page.getByTestId('voyage-use-imo').click();
    await page.getByTestId('voyage-from').fill('NLRTM');
    await page.getByTestId('voyage-to').fill('TRMER');
    await page.getByTestId('voyage-route-next').click();
    await page.getByTestId('voyage-cargo-container').click();
    await page.getByTestId('voyage-cargo-next').click();
    await page.getByTestId('voyage-papers-next').click();
    await page.getByTestId('voyage-no-agent').click();
    await page.getByTestId('voyage-save').click();
    await expect(page.getByTestId('voyage-saved')).toBeVisible();

    // 7. Return to Canonical Port Page and click "Ask Core" -> opens CAELUS Çekirdek with active screen context prefilled
    await askViaSearch('Piraeus entry');
    await expect(page.getByTestId('canonical-port-page')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('sefer-workspace-header').getByTestId('ask-core-context-btn').click();
    await expect(page.getByTestId('voice-assistant-panel')).toBeVisible({ timeout: 15_000 });
    const coreInputVal = await page.getByTestId('assistant-text-input').inputValue();
    expect(coreInputVal).toContain('sefer_port');
    expect(coreInputVal).toContain('GRPIR');

    // 8. Return to Canonical Port Page and run Axe WCAG AA across Night, Dusk, and Day themes + zero forbidden words
    await askViaSearch('Piraeus entry');
    await expect(page.getByTestId('canonical-port-page')).toBeVisible({ timeout: 10_000 });

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(FORBIDDEN_WORDS_RE);

    for (const mode of ['night', 'dusk', 'day'] as const) {
      await page.getByTestId('frame-menu-btn').click();
      await page.getByTestId('topbar-tools-drawer-btn').click();
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator('html')).toHaveAttribute('data-lighting', mode);
      await page.getByTestId('work-page-back').click();
      await expect(page.getByTestId('sefer-workspace-header')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(120);
      const axe = await new AxeBuilder({ page })
        .include('[data-testid="sefer-workspace-header"]')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(axe.violations, `Axe violations on SeferWorkspaceHeader in ${mode} theme`).toEqual([]);
    }
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await page.getByTestId('lighting-mode-night').click();
    await page.getByTestId('work-page-back').click();

    // 9. Verify mobile 390x844 layout has zero horizontal overflow on Sefer Port Page
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(1);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
