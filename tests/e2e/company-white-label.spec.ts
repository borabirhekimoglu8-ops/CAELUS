import { test, expect } from '@playwright/test';

/**
 * Prompt 27 (Part A.5): White-label across the app behind `company_white_label`.
 * Verifies:
 *  - Off by default (no company cobrand badge or CSS vars).
 *  - When enabled for a signed-in company member, applies company colour CSS variables AND places
 *    the company logo NEXT TO the untouched sacred CAELUS 3-crescent emblem.
 *  - Zero console/page errors.
 */

const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

test.describe('Prompt 27 Part A.5 — Company white-label (company_white_label)', () => {
  test('does not show co-brand or apply company CSS vars when flag is off', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
      window.localStorage.setItem('caelus:flags', JSON.stringify({ company_white_label: false }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('header-caelus-logo')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('header-company-cobrand')).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-company-whitelabel', 'true');
  });

  test('applies member company brand colour and shows company logo next to untouched CAELUS logo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: 'usr_wl_1', email: 'ops@aegean.dev', display_name: 'Ops Lead' },
          companies: [
            {
              id: 'cmp_wl_1',
              legal_name: 'Aegean Bulk Shipping A.S.',
              short_code: 'ABS',
              brand_color: '#1E6F5C',
              home_port_unlocode: 'TRIST',
              role: 'owner',
              ship_count: 2,
            },
          ],
        }),
      })
    );

    await page.route('**/api/v1/companies/cmp_wl_1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          company: {
            id: 'cmp_wl_1',
            legal_name: 'Aegean Bulk Shipping A.S.',
            short_code: 'ABS',
            country_iso2: 'TR',
            city: 'Istanbul',
            address: null,
            home_port_unlocode: 'TRIST',
            imo_company_number: null,
            tax_number: null,
            website: null,
            email: null,
            phone: null,
            brand_color: '#1E6F5C',
            accent_color: '#E5C07B',
            has_logo: true,
            created_at: '2026-12-20T00:00:00Z',
            updated_at: '2026-12-21T00:00:00Z',
          },
          role: 'owner',
        }),
      })
    );

    await page.route('**/api/v1/companies/cmp_wl_1/logo**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'Cross-Origin-Resource-Policy': 'same-origin' },
        body: ONE_PX_PNG,
      })
    );

    await page.addInitScript(() => {
      window.localStorage.setItem('caelus:flags', JSON.stringify({ company_white_label: true }));
      window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1');
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/home', { waitUntil: 'domcontentloaded' });

    // Sacred CAELUS logo must remain present & untouched
    const caelusLogoImg = page.locator('[data-testid="header-caelus-logo"] img');
    await expect(caelusLogoImg).toBeVisible({ timeout: 20_000 });
    await expect(caelusLogoImg).toHaveAttribute('src', '/brand/caelus-logo.svg');

    // Company co-brand badge sits next to it and root CSS variable is set
    await expect(page.getByTestId('header-company-cobrand')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('header-company-cobrand-name')).toContainText('ABS');
    await expect(page.getByTestId('header-company-cobrand-logo')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-company-whitelabel', 'true');

    const cssBrand = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue('--caelus-company-brand').trim()
    );
    expect(cssBrand).toBe('#1E6F5C');
    expect(errors).toEqual([]);
  });
});
