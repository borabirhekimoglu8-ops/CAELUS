import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { useOldFrame } from './oldFrame';

test.beforeEach(useOldFrame);

const FORBIDDEN_WORDS_RE =
  /\b(asistan|assistant|komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji|Local Mode|CTRL\+K)\b/i;

test.describe('Task 11 PR 3 (`new_menu`) — Ship / Port / Voyage Pages, Sefer Wizard, TrustDot & Çekirdek Bar', () => {
  test('verifies zero-neuron Çekirdek bar routing, Canonical Ship/Port/Voyage pages, TrustDot evidence, 5-step Sefer wizard, Ask Core context, themes & 390x844 mobile', async ({
    page,
  }) => {
    test.setTimeout(120_000);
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
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // 1. Top-center Çekirdek bar visible at 1440x900
    const topInput = page.getByTestId('topbar-core-search-input');
    await expect(topInput).toBeVisible({ timeout: 10_000 });

    // 2. Zero-neuron query: "Piraeus entry" -> Canonical Port Page (GRPIR)
    await topInput.fill('Piraeus entry');
    await topInput.press('Enter');
    await expect(page.getByTestId('canonical-port-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('canonical-port-selector')).toHaveValue('GRPIR');
    await expect(page.getByTestId('port-entry-req-card')).toBeVisible();
    await expect(page.getByTestId('port-agents-card')).toBeVisible();
    await expect(page.getByTestId('port-activity-card')).toBeVisible();
    await expect(page.getByTestId('port-warnings-card')).toBeVisible();

    // 3. Zero-neuron query: "Mersin hava yarın" -> Canonical Port Page (TRMER + tomorrow weather card)
    await topInput.fill('Mersin hava yarın');
    await topInput.press('Enter');
    await expect(page.getByTestId('canonical-port-selector')).toHaveValue('TRMER');
    await expect(page.getByTestId('port-weather-tomorrow-card')).toBeVisible();

    // 4. TrustDot click opens full evidence chain
    const firstTrustDot = page.getByTestId('canonical-port-page').getByTestId('trust-dot').first();
    await expect(firstTrustDot).toBeVisible();
    await firstTrustDot.click();
    await expect(page.getByTestId('trust-dot-evidence').first()).toBeVisible();

    // 5. Zero-neuron query: "9074729 certificate" -> Canonical Ship Page with flag strip + certificate ring + <= 1 canvas
    await topInput.fill('9074729 certificate');
    await topInput.press('Enter');
    await expect(page.getByTestId('fleet-studio-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('canonical-ship-page')).toBeVisible();
    await expect(page.getByTestId('ship-flag-strip')).toBeVisible();
    await expect(page.getByTestId('ship-certificate-ring')).toBeVisible();
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

    // 6. Click "Start voyage" from Ship Page -> 5-step Sefer Başlat wizard -> saves real voyage -> Canonical Voyage Page
    await page.getByTestId('ship-start-voyage-btn').click();
    await expect(page.getByTestId('sefer-baslat-wizard')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('wizard-imo-input').fill('9074729');
    for (let i = 0; i < 4; i++) {
      await page.getByTestId('wizard-next-btn').click();
      if (i === 0 && !(await page.getByTestId('wizard-origin-select').inputValue())) {
        await page.getByTestId('wizard-origin-select').selectOption('NLRTM');
      }
    }
    await page.getByTestId('wizard-launch-btn').click();
    await expect(page.getByTestId('canonical-voyage-page')).toBeVisible();
    await expect(page.getByTestId('sefer-wizard-saved-banner')).toBeVisible();

    // 7. Click "Ask Core" -> opens CAELUS Çekirdek with active screen context prefilled
    await page.getByTestId('sefer-workspace-header').getByTestId('ask-core-context-btn').click();
    await expect(page.getByTestId('voice-assistant-panel')).toBeVisible({ timeout: 15_000 });
    const coreInputVal = await page.getByTestId('assistant-text-input').inputValue();
    expect(coreInputVal).toContain('sefer_voyage');
    expect(coreInputVal).toContain('TRMER');

    // 8. Return to Canonical Port Page and run Axe WCAG AA across Night, Dusk, and Day themes + zero forbidden words
    await topInput.fill('Piraeus entry');
    await topInput.press('Enter');
    await expect(page.getByTestId('canonical-port-page')).toBeVisible({ timeout: 10_000 });

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(FORBIDDEN_WORDS_RE);

    await page.getByTestId('topbar-tools-drawer-btn').click();
    for (const mode of ['night', 'dusk', 'day'] as const) {
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator('html')).toHaveAttribute('data-lighting', mode);
      await page.waitForTimeout(120);
      const axe = await new AxeBuilder({ page })
        .include('[data-testid="sefer-workspace-header"]')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(axe.violations, `Axe violations on SeferWorkspaceHeader in ${mode} theme`).toEqual([]);
    }
    await page.getByTestId('lighting-mode-night').click();
    await page.getByTestId('topbar-tools-drawer-btn').click();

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
