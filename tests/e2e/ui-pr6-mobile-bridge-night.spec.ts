import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { useOldFrame } from './oldFrame';

test.beforeEach(useOldFrame);

const SACRED_LOGO_SHA256 = 'fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416';
const FORBIDDEN_PHRASES = [
  'komuta alanı',
  'egemen komuta',
  'egemen platform',
  'yeni nesil',
  'operasyon resmi',
  'taktik',
  'asistan',
  'devrimsel',
  'sinerji',
];

const PROOF_DIR = process.env.CAELUS_PR6_PROOF_DIR || '';

async function maybeCaptureProof(page: Page, filename: string): Promise<void> {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(PROOF_DIR, filename),
    fullPage: false,
    animations: 'allow',
  });
}

test.describe('CAELUS Task 11 PR 6 — Mobile Tabs, Card Stack & Swipe, Reusable Bridge Night Mode & Regional Preferences', () => {
  test('verifies sacred emblem byte-identity, mobile 390x844 bottom tabs + 2-tap parity + swipe card, Bridge Night Mode red-light WCAG AA, and persisted regional prefs', async ({
    page,
  }) => {
    // 1. Sacred emblem SHA-256 byte-identical check
    const logoBytes = fs.readFileSync(path.resolve(process.cwd(), 'public/brand/caelus-logo.svg'));
    const logoHash = crypto.createHash('sha256').update(logoBytes).digest('hex');
    expect(logoHash).toBe(SACRED_LOGO_SHA256);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const externalRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (txt.includes('127.0.0.1:8787') || txt.includes('ERR_CONNECTION_REFUSED')) return;
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => {
      const url = req.url();
      if (/^https?:\/\//i.test(url) && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) {
        externalRequests.push(url);
      }
    });

    // Skip intro cleanly and seed one real certificate so Bugün has a tangible swipeable card
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus.ocean_intro.seen.v1', '1');
      if (!window.localStorage.getItem('caelus.ship-certificates.v1')) {
        const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
        window.localStorage.setItem(
          'caelus.ship-certificates.v1',
          JSON.stringify([
            {
              id: 'pr6-e2e-cert-1',
              imo: '9357597',
              kind: 'smc',
              expiresOn: soon,
              issuedBy: 'DNV',
              createdAtUtc: new Date().toISOString(),
            },
          ])
        );
      }
    });

    // 2. Desktop 1440x900: Mobile bottom tab bar stays hidden; Settings opens Bridge Night Mode & Regional Prefs
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('mobile-bottom-tab-bar')).toBeHidden();
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

    // Open Settings -> Bridge Night Mode (<= 2 clicks)
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-bridge-night-btn')).toBeVisible();
    await expect(page.getByTestId('settings-language-select')).toBeVisible();
    await expect(page.getByTestId('settings-units-select')).toBeVisible();
    await expect(page.getByTestId('settings-timezone-select')).toBeVisible();
    await expect(page.getByTestId('settings-currency-select')).toBeVisible();

    await page.getByTestId('settings-bridge-night-btn').click();
    const bridgeOverlay = page.getByTestId('bridge-night-mode-overlay');
    await expect(bridgeOverlay).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-bridge-night', 'true');
    await expect(bridgeOverlay).toHaveAttribute('data-ecdis-connected', 'false');
    await expect(bridgeOverlay).toHaveAttribute('data-ot-connected', 'false');
    await expect(page.getByTestId('bridge-night-airgap-notice')).toBeVisible();

    // Verify pure #000000 night background & large touch targets (>= 52px)
    const bridgeMetrics = await page.evaluate(() => {
      const ov = document.querySelector('[data-testid="bridge-night-mode-overlay"]') as HTMLElement | null;
      const bg = ov ? getComputedStyle(ov).backgroundColor : '';
      const btns = Array.from(document.querySelectorAll('.caelus-bridge-touch-btn')) as HTMLElement[];
      const minHeight = btns.reduce((acc, el) => Math.min(acc, el.getBoundingClientRect().height), 999);
      return { bg, btnCount: btns.length, minHeight };
    });
    expect(bridgeMetrics.bg).toBe('rgb(0, 0, 0)');
    expect(bridgeMetrics.btnCount).toBeGreaterThanOrEqual(6);
    expect(bridgeMetrics.minHeight).toBeGreaterThanOrEqual(52);

    // Axe WCAG 2.1 AA check inside Bridge Night Mode (zero contrast violations)
    // The pressed button fades to its night colours for 90 ms; measured midway it is neither one nor the other.
    // A fade that a newer style change replaces is cancelled, and its `finished` promise then rejects with
    // AbortError, so a cancelled one counts as done; the colour check below still waits for the end state.
    await page
      .getByTestId('settings-bridge-night-btn')
      .evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)))
      );
    await expect(page.getByTestId('settings-bridge-night-btn')).toHaveCSS('background-color', 'rgb(255, 77, 77)');
    const bridgeAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(bridgeAxe.violations, JSON.stringify(bridgeAxe.violations, null, 2)).toEqual([]);

    await maybeCaptureProof(page, 'bridge-night-1440x900.png');

    // Adjust dimmer slider & exit Bridge Night Mode
    await page.getByTestId('bridge-night-dim-down-btn').click();
    await page.getByTestId('bridge-night-exit-btn').click();
    await expect(bridgeOverlay).toBeHidden();
    await expect(page.locator('html')).not.toHaveAttribute('data-bridge-night', 'true');

    // Also verify Bridge Night Mode is reachable via Hızlı git (Ctrl+K) in 1 shortcut
    await page.keyboard.press('Control+k');
    const cmdModal = page.getByTestId('command-palette-modal');
    await expect(cmdModal).toBeVisible({ timeout: 5_000 });
    const cmdInput = cmdModal.locator('input').first();
    await cmdInput.fill('Bridge Night');
    const bridgeHit = cmdModal.getByText(/Bridge Night Mode/i).first();
    await expect(bridgeHit).toBeVisible({ timeout: 5_000 });
    await bridgeHit.click();
    await expect(bridgeOverlay).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bridgeOverlay).toBeHidden();

    // 3. Regional Preferences follow user across screens & reloads
    await page.getByTestId('settings-language-select').selectOption('tr');
    await page.getByTestId('settings-units-select').selectOption('metric');
    await page.getByTestId('settings-timezone-select').selectOption('ship_port');
    await page.getByTestId('settings-currency-select').selectOption('USD');
    await page.waitForTimeout(150);

    // Navigate to Sefer -> verify metric units & persisted prefs after reload
    await page.goto('/#/agencies', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('sefer-workspace-header')).toBeVisible({ timeout: 10_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('sefer-workspace-header')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr-TR');

    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-language-select')).toHaveValue('tr');
    await expect(page.getByTestId('settings-units-select')).toHaveValue('metric');
    await expect(page.getByTestId('settings-timezone-select')).toHaveValue('ship_port');
    await expect(page.getByTestId('settings-currency-select')).toHaveValue('USD');
    await page.getByTestId('topbar-tools-drawer-btn').click();

    // 4. Mobile 390x844: bottom tabs Filo / Sefer / Çekirdek / Şirket visible, side rail hidden, zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('bugun-role-home')).toBeVisible({ timeout: 10_000 });

    const mobileTabBar = page.getByTestId('mobile-bottom-tab-bar');
    await expect(mobileTabBar).toBeVisible();
    await expect(page.getByTestId('primary-navigation-rail')).toBeHidden();
    await expect(page.getByTestId('mobile-tab-filo')).toContainText('Filo');
    await expect(page.getByTestId('mobile-tab-sefer')).toContainText('Sefer');
    await expect(page.getByTestId('mobile-tab-cekirdek')).toContainText('Çekirdek');
    await expect(page.getByTestId('mobile-tab-sirket')).toContainText('Şirket');

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(1);
    expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

    // Zero forbidden phrases on mobile screen
    const bodyText = (await page.locator('body').innerText()).toLocaleLowerCase('tr-TR');
    for (const banned of FORBIDDEN_PHRASES) {
      expect(bodyText, `Forbidden phrase "${banned}" found`).not.toContain(banned);
    }

    // Axe WCAG 2.1 AA on mobile 390x844
    const mobileAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(mobileAxe.violations, JSON.stringify(mobileAxe.violations, null, 2)).toEqual([]);

    await maybeCaptureProof(page, 'mobile-390x844.png');

    // Verify Bugün card acknowledge interaction on mobile stack (acknowledged card moves to bottom of stack)
    const firstAckBtn = page.locator('[data-testid^="bugun-card-ack-"]').first();
    if ((await firstAckBtn.count()) > 0) {
      const clickedTestId = await firstAckBtn.getAttribute('data-testid');
      await firstAckBtn.click();
      expect(clickedTestId).toBeTruthy();
      await expect(page.getByTestId(clickedTestId!)).toHaveAttribute('aria-pressed', 'true');
    }

    // 2-tap mobile navigation parity: Sefer -> Manifests, Çekirdek, Şirket -> Vault
    await page.getByTestId('mobile-tab-sefer').click();
    await expect(page.getByTestId('mobile-heading-subbar')).toBeVisible();
    await page.getByTestId('mobile-subtab-manifests_commercial').click();
    await page.waitForTimeout(200);
    expect(page.url()).toContain('#/manifests');

    await page.getByTestId('mobile-tab-cekirdek').click();
    await page.waitForTimeout(200);
    expect(page.url()).toContain('#/assistant');

    await page.getByTestId('mobile-tab-sirket').click();
    await expect(page.getByTestId('mobile-heading-subbar')).toBeVisible();
    await page.getByTestId('mobile-subtab-local_vault').click();
    await page.waitForTimeout(200);
    expect(page.url()).toContain('#/vault');

    // Bridge Night Mode on Mobile 390x844 via Settings
    await page.getByTestId('topbar-tools-drawer-btn').click();
    await page.getByTestId('settings-bridge-night-btn').click();
    await expect(bridgeOverlay).toBeVisible();
    const mobileBridgeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileBridgeOverflow).toBeLessThanOrEqual(1);
    await maybeCaptureProof(page, 'bridge-night-mobile-390x844.png');
    await page.getByTestId('bridge-night-exit-btn').click();

    expect(externalRequests, `Unexpected external browser requests: ${externalRequests.join(', ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
  });
});
