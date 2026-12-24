import { test, expect, type Page } from '@playwright/test';

const misfits = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.hp-root *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || el.closest('.horizon-sea')) continue;
      const name = `${el.dataset.testid ?? el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
      const input = el.matches('input[type=file]');
      const caption =
        el instanceof HTMLLabelElement && el.control !== null && !el.contains(el.control);
      if (el.matches('button, select, textarea, label') && !caption && r.height < 43.5) {
        out.push(`${name}: ${r.height} px high`);
      }
      if (!input && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) {
        out.push(`${name}: outside the window`);
      }
      if (el.textContent?.trim() && parseFloat(getComputedStyle(el).fontSize) < 14) {
        out.push(`${name}: text under 14 px`);
      }
      if (getComputedStyle(el).borderTopLeftRadius !== '0px') {
        out.push(`${name}: round corner`);
      }
    }
    const root = document.querySelector('.hp-root')!;
    if (root.scrollWidth > root.clientWidth) out.push('the page scrolls sideways');
    return out;
  });

test('PR #360 pages work without and with a route, and never report Clear without a sanctions list', async ({
  page,
}) => {
  test.slow();
  await page.route('**/api/v1/port-entry/requirements*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        port: { authority: { name: 'Test Authority' } },
        summary: { required: 1, conditional: 0 },
        requirements: [
          {
            id: 'd1',
            title: { tr: 'Test belgesi', en: 'Test paper' },
            basis: 'FAL 1',
            status: 'required',
          },
        ],
      },
    })
  );

  // 1. Without a route: diversion asks for a route; Legal Desk says Not screened even with IMO entered.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?flags=horizon_next,-ocean_intro#/work/operations_ports', {
    waitUntil: 'domcontentloaded',
  });
  await page.getByTestId('screen-tab-diversion').click();
  await expect(page.getByTestId('module-choose-route')).toBeVisible();
  await expect(page.getByTestId('screen-diversion')).toHaveCount(0);
  expect(await misfits(page)).toEqual([]);

  await page.goto('/?flags=horizon_next,-ocean_intro#/work/suppliers_legal', {
    waitUntil: 'domcontentloaded',
  });
  await page.getByTestId('screen-tab-desk').click();
  await expect(page.getByTestId('screen-desk')).toBeVisible();
  await page.locator('#ld-vessel').fill('TEST SHIP');
  await page.locator('#ld-imo').fill('9074729');
  await expect(page.getByText('Not screened, no list loaded').first()).toBeVisible();
  await expect(page.getByText('Clear (CLEAR)')).toHaveCount(0);
  await expect(
    page.getByText('No sanctions match found in the loaded offline dataset.')
  ).toHaveCount(0);
  await expect(page.getByText('0 list match(es)')).toHaveCount(0);
  expect(await misfits(page)).toEqual([]);

  // 2. Choose a route (GRPIR -> GRSMI) via voyage_start, then open all 4 pages with route active.
  await page.goto('/?flags=horizon_next,-ocean_intro#/work/voyage_start', {
    waitUntil: 'domcontentloaded',
  });
  await page.getByTestId('voyage-imo').fill('9074729');
  await page.getByTestId('voyage-use-imo').click();
  await page.getByTestId('voyage-from').fill('GRPIR');
  await page.getByTestId('voyage-to').fill('GRSMI');
  await page.getByTestId('voyage-route-next').click();
  await page.getByTestId('voyage-cargo-container').click();
  await page.getByTestId('voyage-cargo-next').click();
  await page.getByTestId('voyage-papers-next').click();
  await page.getByTestId('voyage-no-agent').click();
  await page.getByTestId('voyage-save').click();
  await expect(page.getByTestId('voyage-saved')).toBeVisible();

  for (const width of [1440, 390] as const) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });

    await page.evaluate(() => {
      window.location.hash = '#/work/operations_ports';
    });
    await page.getByTestId('screen-tab-diversion').click();
    await expect(page.getByTestId('screen-diversion')).toBeVisible();
    await expect(page.getByTestId('module-lead')).not.toHaveText(/-\d/);
    expect(await misfits(page)).toEqual([]);

    await page.getByTestId('screen-tab-schedule').click();
    await expect(page.getByTestId('screen-schedule')).toBeVisible();
    await expect(page.getByTestId('module-lead')).not.toHaveText(/-\d/);
    expect(await misfits(page)).toEqual([]);

    await page.evaluate(() => {
      window.location.hash = '#/work/port_dossier';
    });
    await expect(page.getByTestId('screen-dossier')).toBeVisible();
    await expect(page.getByTestId('module-lead')).toContainText('Samos');
    expect(await misfits(page)).toEqual([]);

    await page.evaluate(() => {
      window.location.hash = '#/work/emergency_cards';
    });
    await expect(page.getByTestId('screen-cards')).toBeVisible();
    expect(await misfits(page)).toEqual([]);

    await page.evaluate(() => {
      window.location.hash = '#/work/suppliers_legal';
    });
    await page.getByTestId('screen-tab-desk').click();
    await expect(page.getByTestId('screen-desk')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
  }
});

test('old drawer without horizon_next also says Not screened when no sanctions list is loaded', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?flags=-ocean_intro#/passage?origin=GRPIR&dest=GRSMI', {
    waitUntil: 'domcontentloaded',
  });
  await page.getByTestId('frame-menu-btn').click();
  await page.getByTestId('primary-rail-suppliers_legal').click();
  await page.getByTestId('screen-tab-desk').click();
  await expect(page.getByTestId('screen-desk')).toBeVisible();
  await page.locator('#ld-vessel').fill('TEST SHIP');
  await page.locator('#ld-imo').fill('9074729');
  await expect(page.getByText('Not screened, no list loaded').first()).toBeVisible();
  await expect(page.getByText('Clear (CLEAR)')).toHaveCount(0);
  await expect(
    page.getByText('No sanctions match found in the loaded offline dataset.')
  ).toHaveCount(0);
  await expect(page.getByText('0 list match(es)')).toHaveCount(0);
});
