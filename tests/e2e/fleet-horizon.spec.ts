import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** The Fleet Studio on the sea (K1b step 3), behind `horizon_frame` until the owner has approved its look. */
const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** A photo with a known ship on it (CREDITS.md), and where its ends and bridge corner are, as shares of its size. */
const PHOTO = path.resolve(process.cwd(), 'tests/fixtures/shipyard/foto-eckero.jpg');
const SIZE = { w: 960, h: 720 };
const POINTS = { bow: [213, 483], stern: [884, 481], corner: [365, 372] } as const;

const open = async (page: Page) => {
  await page.goto('/?flags=horizon_frame,-ocean_intro', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('nav-heading-filo').click();
  await expect(page.getByTestId('fleet-horizon')).toBeVisible();
};

/** Buttons and boxes that are too small for a finger, leave the window, or carry small text. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.fl-root :is(.fl-sky, .fl-water, .fl-panel) :is(button, select, input:not([type=file]):not([type=checkbox]))')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const name = el.dataset.testid ?? el.textContent ?? el.tagName;
      if (r.height < 43.5) out.push(`${name}: ${r.height} px high`);
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${name}: outside the window`);
      if (parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`${name}: text under 14 px`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('the page scrolls sideways');
    return out;
  });

async function addByHand(page: Page) {
  await page.getByTestId('fleet-add-imo').fill('7633155');
  await page.getByTestId('fleet-add-lookup').click();
  for (const [field, value] of [['name', 'ECKERÖ'], ['flagIso2', 'AX'], ['grossTonnage', '12358'], ['loaMeters', '121.1'], ['beamMeters', '24.5'], ['draftMeters', '5.25']]) {
    await page.getByTestId(`fleet-add-${field}`).fill(value, { timeout: 30_000 });
  }
  await page.getByTestId('fleet-add-kind-passenger').click();
}

for (const size of SIZES) {
  test(`the first ship is asked for in one question at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    await expect(page.getByTestId('fleet-add-imo')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    // The bar has no ground of its own over this sea.
    expect(await page.evaluate(() => document.querySelector('.fl-stage')!.getBoundingClientRect().top)).toBeLessThan(1);
    await addByHand(page);
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.fl-water').withTags(['wcag2a', 'wcag2aa']).disableRules(['color-contrast']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });
}

test('a ship is built from its photo on the device, saved and opened again, and its photo never leaves', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await addByHand(page);
  await page.getByTestId('fleet-add-next').click();

  // From here on nothing with a body worth the name may leave the page: not the photo, not the model.
  const sent: string[] = [];
  page.on('request', (r) => {
    const bytes = r.postDataBuffer()?.length ?? 0;
    if (bytes > 2_000) sent.push(`${r.method()} ${r.url()} ${bytes} bytes`);
  });
  await page.getByTestId('fleet-add-photo-input').first().setInputFiles(PHOTO);
  const photo = page.locator('.fl-line-photo');
  await expect(photo).toBeVisible();
  for (const [name, [x, y]] of Object.entries(POINTS)) {
    const box = (await photo.boundingBox())!;
    const point = (await page.getByTestId(`shipyard-point-${name}`).boundingBox())!;
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (x / SIZE.w) * box.width, box.y + (y / SIZE.h) * box.height, { steps: 4 });
    await page.mouse.up();
  }
  await page.getByTestId('fleet-add-build').click();
  await expect(page.getByTestId('fleet-add-save')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('fleet-title')).toContainText('ECKERÖ');
  await page.getByTestId('fleet-add-save').click();
  await expect(page.getByTestId('fleet-proof-verdict')).toHaveAttribute('data-verdict', /holds|roughly/, { timeout: 60_000 });

  expect(sent).toEqual([]);

  // The photo and the line are kept, so the ship stands there again after a reload.
  await open(page);
  await expect(page.getByTestId('fleet-title')).toHaveText('ECKERÖ');
  await expect(page.getByTestId('fleet-proof-verdict')).toHaveAttribute('data-verdict', /holds|roughly/, { timeout: 60_000 });
  await page.getByTestId('fleet-view').click();
  expect(await misfits(page)).toEqual([]);

  // The page itself scrolls down to its last section, by hand and not only when a test asks for it.
  await page.mouse.move(400, 300);
  await expect(async () => {
    await page.mouse.wheel(0, 1500);
    await expect(page.getByTestId('fleet-open-workshop')).toBeInViewport({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
});
