import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** The unified Horizon frame (K1b step 2) and promoted Horizon work pages (Paket E). */
const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

const open = async (page: Page) => {
  await page.goto('/?flags=-ocean_intro#/home', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('horizon-frame')).toBeVisible();
};

/** Buttons of the frame that are smaller than a fingertip or reach outside the window. */
const misfits = (page: Page, root: string) =>
  page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`${sel} :is(button, a, select, input)`)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const name = el.dataset.testid ?? el.textContent ?? el.tagName;
      if (r.height < 43.5) out.push(`${name}: ${r.height} px high`);
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${name}: outside the window`);
      if (parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`${name}: text under 14 px`);
    }
    // Words that are no button must stay inside the sheet too.
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${sel}: ${el.scrollWidth} px of content in ${el.clientWidth}`);
    }
    return out;
  }, root);

for (const size of SIZES) {
  test(`frame, menu, settings and search fit at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    await expect(page.getByTestId('primary-navigation-rail')).toHaveCount(0);
    await expect(page.getByTestId('neon-top-telemetry-bar')).toHaveCount(0);
    expect(await misfits(page, '.hf-bar')).toEqual([]);

    // The words on the bar never run into each other.
    const overlaps = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.hf-bar button')].map((b) => b.getBoundingClientRect());
      return r.some((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
    });
    expect(overlaps).toBe(false);

    await page.getByTestId('frame-menu-btn').click();
    await expect(page.getByTestId('frame-menu')).toBeVisible();
    expect(await misfits(page, '.hf-sheet')).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hf-sheet').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

    await page.getByTestId('topbar-tools-drawer-btn').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    await page.getByTestId('work-page-back').click();
    await expect(page.getByTestId('settings-page')).toHaveCount(0);

    await page.getByTestId('topbar-cmd-os-btn').click();
    await expect(page.getByTestId('command-palette-modal')).toBeVisible();
    await page.getByTestId('command-palette-input').fill('M13');
    await expect(page.getByTestId('cmd-hit-screen:emergency_cards')).toBeVisible();
    expect(await misfits(page, '.hf-palette')).toEqual([]);
    await page.keyboard.press('Escape');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('the frame leads directly to promoted Horizon work pages by default', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const go = async (id: string) => {
    await page.getByTestId('frame-menu-btn').click();
    await page.getByTestId(`primary-rail-${id}`).click();
    await expect(page.getByTestId('frame-menu')).toHaveCount(0);
  };

  await go('marketplace');
  await expect(page.getByTestId('market-page')).toBeVisible();
  await expect(page.getByTestId('nav-heading-sefer')).toHaveAttribute('aria-current', 'page');
  await page.getByTestId('nav-heading-sirket').click();
  await expect(page.getByTestId('nav-heading-sirket')).toHaveAttribute('aria-current', 'page');
  await go('compare');
  await expect(page.getByTestId('compare-page')).toBeVisible();

  // The page under the bar starts below it.
  await open(page);
  await page.getByTestId('nav-heading-sirket').click();
  const top = await page.evaluate(() => document.querySelector('.caelus-workspace-main')!.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(64);

  // Promoted Data Status page opens directly from the menu.
  await go('data_status');
  await expect(page.getByTestId('data-status-page')).toBeVisible();
});

for (const width of [390, 1440]) {
  test(`the bar keeps its own ground once a page has scrolled at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => window.sessionStorage.setItem('caelus:ocean_intro_seen_v1', '1'));
    // Opened straight on the page, so no other screen has brought the colours along.
    await page.goto('/?flags=-ocean_intro#/work/globe', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.hp-root')).toBeVisible();
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 400));
    const bar = page.getByTestId('horizon-frame');
    await expect(bar).not.toHaveAttribute('data-over-sea', 'true');
    expect(await bar.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(4, 16, 26)');
    expect(await bar.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(238, 243, 247)');
  });
}
