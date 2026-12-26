import { test, expect, type Page } from '@playwright/test';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `audit-artifacts/horizon/rota-haritasi-${name}.png` });

async function openRouteMap(page: Page): Promise<void> {
  await page.addInitScript(() => window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1'));
  await page.goto('/#/passage', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('origin-port-trigger').click();
  await page.getByText('Seferihisar / Sigacik (Teos)').click();
  await page.getByTestId('dest-port-trigger').click();
  await page.getByText('Samos (Vathy)').click();
  await page.getByTestId('launch-passage-btn').click();
  await expect(page.getByTestId('route-map-title')).toContainText('Samos', { timeout: 20_000 });
  await expect(page.getByTestId('spatial-assistant-bar')).toBeVisible({ timeout: 20_000 });
}

/** What of the route map's own words is too small to press or read, cornered, or off the screen. */
const misfits = (page: Page, within: string) =>
  page.evaluate((selector) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll<HTMLElement>(selector)) {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || el.closest('svg')) continue;
        const name = `${el.dataset.testid ?? el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
        if (el.matches('button') && r.height < 43.5) out.push(`${name}: ${r.height} px high`);
        const drawnSideways = el.closest('.caelus-route-result-body, .rm-choices > .rm-words, .rm-old');
        if (!drawnSideways && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${name}: outside the window`);
        const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
        if (ownText && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`${name}: text under 14 px`);
        if (getComputedStyle(el).borderTopLeftRadius !== '0px' && !el.closest('[data-testid="caelus-rail-brand"]')) out.push(`${name}: round corner`);
      }
    }
    return out;
  }, within);

test.describe('the route map in the horizon design', () => {
  test('on a desk: the chart, its layers, the tools and one drawer', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await openRouteMap(page);
    await page.waitForTimeout(2500);
    await shot(page, '1440');
    expect(await misfits(page, '.rm-head, .rm-ask, .rm-strip')).toEqual([]);

    await page.getByTestId('map-controls-toggle').click();
    await expect(page.getByTestId('map-layer-satellite')).toBeVisible();
    await shot(page, 'katmanlar-1440');
    expect(await misfits(page, '.rm-chart')).toEqual([]);
    await page.getByTestId('map-controls-close').click();
    await expect(page.getByTestId('map-controls-panel')).toBeHidden();

    await page.getByTestId('route-map-tools-btn').click();
    await expect(page.getByTestId('rail-btn-route_safety')).toBeVisible();
    await expect(page.getByTestId('rail-role-switch')).toBeVisible();
    await shot(page, 'araclar-1440');
    expect(await misfits(page, '.rm-tools')).toEqual([]);

    await page.getByTestId('rail-btn-tactical_layers').click();
    await expect(page.getByTestId('tactical-physics-drawer')).toBeVisible();
    await expect(page.getByTestId('left-56px-rail')).toBeHidden();
    const layers = page.getByTestId('toggle-layer-subseaInfra');
    await expect(layers).toHaveAttribute('aria-pressed', 'true');
    await layers.click();
    await expect(layers).toHaveAttribute('aria-pressed', 'false');
    await shot(page, 'cekmece-1440');
    await page.getByTestId('drawer-close-btn').click();
    await expect(page.getByTestId('route-map-title')).toBeVisible();
  });

  for (const width of [390, 360]) {
    test(`on a phone ${width} px wide everything fits and the chart keeps room`, async ({ page }) => {
      test.slow();
      await page.setViewportSize({ width, height: 844 });
      await openRouteMap(page);
      await page.waitForTimeout(2500);
      await shot(page, String(width));
      expect(await misfits(page, '.rm-head, .rm-ask, .rm-strip')).toEqual([]);
      const free = await page.evaluate(() => {
        const head = document.querySelector('.rm-head')!.getBoundingClientRect();
        const foot = document.querySelector('.rm-ask')!.getBoundingClientRect();
        return foot.top - head.bottom;
      });
      expect(free).toBeGreaterThan(200);

      await page.getByTestId('spatial-more-btn').click();
      await expect(page.getByTestId('spatial-crisis-toggle-btn')).toBeVisible();
      await page.getByTestId('spatial-more-btn').click();

      await page.getByTestId('map-controls-toggle').click();
      await expect(page.getByTestId('map-layer-satellite')).toBeVisible();
      await shot(page, `katmanlar-${width}`);
      await page.getByTestId('map-controls-close').click();
      await page.getByTestId('route-map-tools-btn').click();
      await shot(page, `araclar-${width}`);
      expect(await misfits(page, '.rm-tools')).toEqual([]);
    });
  }
});
