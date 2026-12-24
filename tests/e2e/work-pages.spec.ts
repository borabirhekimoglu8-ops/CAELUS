import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { companyAnswer } from './companyFixture';
import { buildGazetteFixture } from './gazetteFixture';
import { marketAnswer } from './marketFixture';
import { buildStraitFixture } from './straitFixture';

/** Work screens redrawn as pages of the horizon design (K1b step 4, K5). */
const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** Controls that are too small for a finger or leave the window, small text, and words wider than the page. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.hp-root *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || el.closest('.horizon-sea')) continue;
      const name = `${el.dataset.testid ?? el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
      const input = el.matches('input[type=file]');
      // A caption that stands apart from its field is not what a finger aims at: the field is, and it is measured itself.
      const caption = el instanceof HTMLLabelElement && el.control !== null && !el.contains(el.control);
      if (el.matches('button, select, textarea, label') && !caption && r.height < 43.5) out.push(`${name}: ${r.height} px high`);
      if (!input && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${name}: outside the window`);
      if (el.textContent?.trim() && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`${name}: text under 14 px`);
      if (getComputedStyle(el).borderTopLeftRadius !== '0px') out.push(`${name}: round corner`);
    }
    const root = document.querySelector('.hp-root')!;
    if (root.scrollWidth > root.clientWidth) out.push('the page scrolls sideways');
    return out;
  });

const shot = (page: Page, name: string, fullPage = false) =>
  fullPage
    ? page.locator('.hp-body').screenshot({ path: `audit-artifacts/horizon/${name}.png` })
    : page.screenshot({ path: `audit-artifacts/horizon/${name}.png` });

for (const size of SIZES) {
  test(`letters: read, act and answer at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=-ocean_intro#/work/correspondence', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('letters-page')).toBeVisible();
    // The words start in the sky, under a bar without a ground of its own.
    expect(await page.evaluate(() => document.querySelector('.hp-stage')!.getBoundingClientRect().top)).toBeLessThan(1);
    expect(await misfits(page)).toEqual([]);
    await shot(page, `letters-${size.width}`);

    await page.getByTestId('correspondence-load-sample-toggle').click();
    await page.getByTestId('correspondence-sample-en').click();
    await expect(page.getByTestId('correspondence-result-card')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `letters-${size.width}-read`);
    await shot(page, `letters-${size.width}-read-body`, true);
  });
}

for (const size of SIZES) {
  test(`deck log: write, check and keep at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    const address = '/?flags=-ocean_intro#/work/deck_logbook';
    await page.goto(address, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('deck-log-page')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    await shot(page, `deck-log-${size.width}`);

    for (const note of ['04.00, rüzgar 12 kt KD, dalga 0.6 m', 'Kılavuz gemide']) {
      await page.getByTestId('logbook-note-input').fill(note);
      await page.getByTestId('logbook-submit-btn').click();
    }
    await expect(page.getByTestId('deck-logbook-entry')).toHaveCount(2);
    await page.getByTestId('logbook-check').click();
    await expect(page.getByTestId('logbook-check-result')).toHaveAttribute('data-valid', 'true');
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await shot(page, `deck-log-${size.width}-body`, true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('deck-logbook-entry')).toHaveCount(2);
  });
}

for (const size of SIZES) {
  test(`end of day: figures, jobs and a rival's tariff at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=-ocean_intro#/work/autonomous_wave2', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('day-end-page')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    await shot(page, `day-end-${size.width}`);

    const typed = { 'planned-passengers': '1.180', 'planned-fareEur': '38', 'planned-fuelKg': '2.240', 'planned-fuelEurPerTon': '815', 'actual-passengers': '1.035', 'actual-fareEur': '39,5', 'actual-fuelKg': '2.690', 'actual-fuelEurPerTon': '815' };
    for (const [field, value] of Object.entries(typed)) await page.getByTestId(`day-${field}`).fill(value);
    await expect(page.getByTestId('day-parts')).toBeVisible();
    await page.getByTestId('meeting-input').fill('Ayşe: Cumaya kadar klas teklifi hazırlanmalı.');
    await page.getByTestId('meeting-extract-btn').click();
    await expect(page.getByTestId('meeting-extraction-result')).toBeVisible();
    await page.getByTestId('tariff-input').fill('08:30 Tek yön 35 EUR');
    await page.getByTestId('competitor-parse-btn').click();
    await expect(page.getByTestId('competitor-parse-result')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `day-end-${size.width}-filled`);
    await shot(page, `day-end-${size.width}-body`, true);
  });
}

for (const size of SIZES) {
  test(`vault: documents, decisions and where they are kept at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=-ocean_intro#/work/local_vault', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('vault-page')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    await shot(page, `vault-${size.width}`);

    for (const [name, days] of [['Klas sertifikası', 24], ['P&I mavi kart', 210]] as const) {
      await page.getByTestId('gbrain-doc-title-input').fill(name);
      await page.getByTestId('vault-doc-until').fill(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));
      await page.getByTestId('gbrain-add-doc-btn').click();
    }
    await expect(page.getByTestId('vault-documents').locator('li')).toHaveCount(2);
    await page.getByTestId('vault-decision-title').fill('İkinci sefer');
    await page.getByTestId('vault-decision-ground').fill('Kurul raporu');
    await page.getByTestId('vault-decision-add').click();
    await expect(page.getByTestId('vault-decisions')).toBeVisible();
    await page.getByTestId('gbrain-semantic-search-input').fill('mavi kart');
    await expect(page.getByTestId('gbrain-semantic-search-results')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `vault-${size.width}-filled`);
    await shot(page, `vault-${size.width}-body`, true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('vault-documents').locator('li')).toHaveCount(2);
  });
}

for (const size of SIZES) {
  test(`gauges: fifty questions and their answers at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/gauges', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('gauges-page')).toBeVisible();
    for (const reader of ['passenger', 'captain', 'finance', 'port', 'team']) {
      await page.getByTestId(`gauges-${reader}`).click();
      const rows = page.locator('.hp-gauges > li');
      await expect(rows).toHaveCount(10);
      // Open every answer at once: what a module brings along has to fit as well.
      for (const row of await rows.all()) await row.locator('> button').click();
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await shot(page, `gauges-${size.width}-${reader}-body`, true);
    }
    await page.getByTestId('gauges-passenger').click();
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `gauges-${size.width}`);
  });
}

for (const size of SIZES) {
  test(`gazette: the story of the day, the straits and the news at ${size.width}`, async ({ page }) => {
    await page.route('**/api/v1/market/gazette*', (route) => route.fulfill({ json: buildGazetteFixture() }));
    await page.route('**/api/v1/traffic/strait-watch*', (route) => route.fulfill({ json: buildStraitFixture(62, 4) }));
    await page.setViewportSize(size);
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/market_watch', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('gazette-stories')).toBeVisible();
    await expect(page.getByTestId('gazette-straits')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await shot(page, `gazette-${size.width}`);
    await shot(page, `gazette-${size.width}-body`, true);
    await page.getByTestId('gazette-tab-mevzuat').click();
    await expect(page.getByTestId('gazette-stories').getByRole('listitem')).toHaveCount(1);
  });
}

for (const size of SIZES) {
  test(`settings: every choice fits and takes effect at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/settings', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('settings-page')).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await shot(page, `settings-${size.width}`);
    await shot(page, `settings-${size.width}-body`, true);
    await page.getByTestId('lighting-mode-night').click();
    await expect(page.locator('html')).toHaveAttribute('data-lighting', 'night');
    await page.getByTestId('settings-large-text-toggle').check();
    expect(await misfits(page)).toEqual([]);
  });
}

for (const size of SIZES) {
  test(`market: every part of the port-call market fits at ${size.width}`, async ({ page }) => {
    await page.route(/\/api\/v1\/(auth\/me|marketplace|inbox|companies)/, async (route) => {
      const { pathname, search } = new URL(route.request().url());
      const answer = marketAnswer(pathname + search);
      await route.fulfill(answer ? { json: answer } : { status: 404, json: { ok: false } });
    });
    await page.setViewportSize(size);
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/marketplace', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('market-ship')).toBeVisible();
    await page.getByTestId('market-port').fill('NLRTM');
    for (const tab of ['ask', 'requests', 'costs', 'coverage', 'mail']) {
      await page.getByTestId(`market-tab-${tab}`).click();
      if (tab === 'requests') {
        await page.getByTestId('market-offers-rfq_1').click();
        await page.getByTestId('market-choose-off_1').click();
      }
      if (tab === 'costs') await expect(page.getByTestId('work-page-title')).toContainText('12');
      if (tab === 'coverage') await expect(page.getByTestId('work-page-title')).toContainText('3');
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await shot(page, `market-${size.width}-${tab}-body`, true);
    }
    await page.getByTestId('market-tab-ask').click();
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `market-${size.width}`);
  });
}

for (const size of SIZES) {
  test(`company: the account, the profile and the team fit at ${size.width}`, async ({ page }) => {
    let signedIn = false;
    await page.route(/\/api\/v1\/(auth|companies)/, async (route) => {
      const answer = companyAnswer(new URL(route.request().url()).pathname, { signedIn });
      await route.fulfill(answer ? { json: answer } : { status: 404, json: { ok: false, error: 'NOT_FOUND' } });
    });
    await page.setViewportSize(size);
    const fits = async (name: string) => {
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await shot(page, `company-${size.width}-${name}-body`, true);
    };
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/company_team', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('company-auth')).toBeVisible();
    await page.getByTestId('company-auth-tab-register').click();
    await fits('account');
    signedIn = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('company-fleet-showcase')).toBeVisible();
    await page.getByTestId('company-member-assign-fleet@shipping.test').locator('summary').click();
    await fits('team');
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `company-${size.width}`);
  });
}

for (const size of SIZES) {
  test(`voyage start: five steps to a saved voyage at ${size.width}`, async ({ page }) => {
    await page.route('**/api/v1/port-entry/requirements*', (route) =>
      route.fulfill({
        json: { ok: true, port: { authority: { name: 'Test Authority' } }, summary: { required: 1, conditional: 0 }, requirements: [{ id: 'd1', title: { tr: 'Test belgesi', en: 'Test paper' }, basis: 'FAL 1', status: 'required' }] },
      })
    );
    await page.setViewportSize(size);
    const fits = async (name: string) => {
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await shot(page, `voyage-${size.width}-${name}-body`, true);
    };
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/voyage_start', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('voyage-imo').fill('9074729');
    await fits('ship');
    await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `voyage-${size.width}`);
    await page.getByTestId('voyage-use-imo').click();
    await page.getByTestId('voyage-from').fill('NLRTM');
    await page.getByTestId('voyage-to').fill('SGSIN');
    await fits('route');
    await page.getByTestId('voyage-route-next').click();
    await page.getByTestId('voyage-cargo-container').click();
    await fits('cargo');
    await page.getByTestId('voyage-cargo-next').click();
    await expect(page.getByTestId('voyage-papers-list')).toBeVisible();
    await fits('papers');
    await page.getByTestId('voyage-papers-next').click();
    await page.getByTestId('voyage-no-agent').click();
    await fits('agent');
    await page.getByTestId('voyage-save').click();
    await expect(page.getByTestId('voyage-saved')).toBeVisible();
    await fits('saved');
    await page.getByTestId('voyage-open-route').click();
    await expect(page.getByTestId('voyage-start-page')).toHaveCount(0);
  });
}

for (const size of SIZES) {
  test(`crew: watches, rest rules and documents at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/crew_stcw', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('crew-week')).toBeVisible();
    const title = page.getByTestId('work-page-title');
    const before = await title.textContent();
    expect(await misfits(page)).toEqual([]);
    await shot(page, `crew-${size.width}`);

    // One hour touched turns; fifteen hours a day break the rules.
    const cell = page.locator('[data-hour="9"]');
    await cell.click();
    await expect(cell).toHaveAttribute('data-watch', 'true');
    await page.getByTestId('crew-pattern-long15').click();
    await expect(title).not.toHaveText(before!);
    await page.locator('[data-testid="crew-range"] summary').click();
    await page.getByTestId('crew-add-master').click();
    await page.getByTestId('crew-master-coc').fill('2020-01-01');
    await expect(page.getByTestId('crew-post-master')).toHaveAttribute('data-urgent', 'true');
    expect(await misfits(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await shot(page, `crew-${size.width}-body`, true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('crew-post-master')).toHaveAttribute('data-urgent', 'true');
  });
}

const MODULES = {
  class_fleet: ['iacs', 'certs', 'pi', 'drydock', 'fit'],
  emergency_cards: ['cards'],
  operations_ports: ['turnaround', 'schedule', 'pda_fda', 'laytime', 'nmea_bridge'],
  port_dossier: ['dossier'],
  suppliers_legal: ['quotes', 'authorities', 'desk'],
  season_calendar: ['heatmap'],
  notebook: ['notebook'],
} as const;

/** Pages that work out a voyage: they open with the route and ship in the address, and ask for the ship's figures. */
const VOYAGE_MODULES = {
  finance_cash: ['cashflow', 'hedge', 'autopsy'],
  fleet_investment: ['studio', 'valuation', 'shock'],
  network_strategy: ['hub', 'nash'],
  commercial_class: ['channels', 'pricing', 'campaign', 'allotment', 'segments', 'onboard'],
  route_safety: ['whatif', 'split', 'safety'],
  executive_report: ['report', 'board_pack', 'nato_dataroom'],
  agents_competitors: ['agents', 'goldenslot'],
} as const;

for (const size of SIZES) {
  for (const [id, screens] of Object.entries(MODULES)) {
    test(`${id}: every screen says its answer and fits at ${size.width}`, async ({ page }) => {
      test.slow();
      await page.setViewportSize(size);
      await page.goto(`/?flags=horizon_next,-ocean_intro#/work/${id}`, { waitUntil: 'domcontentloaded' });
      for (const screen of screens) {
        if (screens.length > 1) await page.getByTestId(`screen-tab-${screen}`).click();
        await expect(page.locator(`[data-testid="module-body"][data-screen="${screen}"] .cx`).first()).toBeVisible();
        await expect(page.getByTestId('module-lead')).not.toHaveText('');
        expect(await misfits(page)).toEqual([]);
        const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
        await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
        await shot(page, `${id}-${screen}-${size.width}`);
        await shot(page, `${id}-${screen}-${size.width}-body`, true);
      }
    });
  }
}

for (const size of SIZES) {
  for (const [id, screens] of Object.entries(VOYAGE_MODULES)) {
    test(`${id}: asks for the ship's figures, then every screen fits at ${size.width}`, async ({ page }) => {
      test.slow();
      // A ship as the registers know it: measured and dated, without speed, seats or fuel.
      const ship = { imo: '9074729', name: 'TEST SHIP', loaMeters: 145, beamMeters: 22, draftMeters: 5.6, grossTonnage: 11500, yearBuilt: 2008 };
      await page.route(/\/api\/vessels\?|\/data\/vessels_index\.json/, (route) => route.fulfill({ json: { vessels: [ship] } }));
      await page.setViewportSize(size);
      await page.goto(`/?flags=horizon_next,-ocean_intro#/work/${id}?origin=GRPIR&dest=GRSMI&imo=${ship.imo}`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId(`screen-tab-${screens[0]}`).click();
      // Only the rivals page works without knowing the ship.
      if (id !== 'agents_competitors') {
        await expect(page.getByTestId('ship-figures')).toBeVisible();
        expect(await misfits(page)).toEqual([]);
        await shot(page, `${id}-asks-${size.width}`);
        await page.getByTestId('ship-figures-speed').fill('20');
        await page.getByTestId('ship-figures-seats').fill('900');
        await page.getByTestId('ship-figures-fuel').fill('1800');
        await page.getByTestId('ship-figures-save').click();
      }
      for (const screen of screens) {
        await page.getByTestId(`screen-tab-${screen}`).click();
        await expect(page.locator(`[data-testid="module-body"][data-screen="${screen}"] .cx`).first()).toBeVisible();
        await expect(page.getByTestId('module-lead')).not.toHaveText('');
        expect(await misfits(page)).toEqual([]);
        const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
        await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
        await shot(page, `${id}-${screen}-${size.width}`);
        await shot(page, `${id}-${screen}-${size.width}-body`, true);
      }
    });
  }
}

test('the page keeps its place: Back leaves it, reload returns to it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?flags=-ocean_intro', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('frame-menu-btn').click();
  await page.getByTestId('primary-rail-correspondence').click();
  await expect(page).toHaveURL(/#\/work\/correspondence$/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('letters-page')).toBeVisible();
  await page.getByTestId('header-caelus-logo').click();
  await expect(page.getByTestId('letters-page')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('letters-page')).toBeVisible();
});

for (const size of SIZES) {
  test(`fuel, route options and compare: say their answer and fit at ${size.width}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    const fits = async (name: string) => {
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await shot(page, `${name}-${size.width}`);
      await shot(page, `${name}-${size.width}-body`, true);
    };
    const title = page.getByTestId('work-page-title');

    await page.goto('/?flags=horizon_next,-ocean_intro#/work/fuel_emissions', { waitUntil: 'domcontentloaded' });
    const typed = { 'tonnes-0': '320', year: '2026', distance: '3295', capacity: '50000' };
    for (const [field, value] of Object.entries(typed)) await page.getByTestId(`fuel-emissions-${field}`).fill(value);
    await page.getByTestId('fuel-emissions-ship-type').selectOption('container');
    await expect(page.getByTestId('fuel-grades')).toBeVisible();
    await fits('fuel');

    await page.goto('/?flags=horizon_next,-ocean_intro#/work/route_alternatives?origin=NLRTM&dest=SGSIN', { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('route-alternative-avoid-suez')).toBeVisible({ timeout: 40_000 });
    await page.getByTestId('route-alternatives-speed').fill('14');
    await page.getByTestId('closure-scenario-preset-suez').click();
    await page.getByTestId('closure-scenario-input-speedKnots').fill('14');
    await expect(page.getByTestId('closure-scenario-better')).toBeVisible({ timeout: 40_000 });
    await fits('route-options');

    await page.goto('/?flags=horizon_next,-ocean_intro#/work/compare', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('compare-tab-ports').click();
    const before = await title.textContent();
    await page.getByTestId('compare-port-input-left').fill('NLRTM');
    await page.getByTestId('compare-port-load-left').click();
    await page.getByTestId('compare-port-input-right').fill('SGSIN');
    await page.getByTestId('compare-port-load-right').click();
    await expect(title).not.toHaveText(before!);
    await page.getByTestId('compare-cell-country-left').getByTestId('trust-dot').click();
    await expect(page.getByTestId('trust-dot-evidence')).toBeVisible();
    await fits('compare');
  });
}

for (const size of SIZES) {
  test(`agencies: the port's records, a scorecard and a statement of facts at ${size.width}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    const fits = async (name: string) => {
      expect(await misfits(page)).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.hp-body').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await page.locator('.hp-root').evaluate((el) => el.scrollTo(0, 0));
      await shot(page, `agents-${name}-${size.width}`);
      await shot(page, `agents-${name}-${size.width}-body`, true);
    };
    await page.goto('/?flags=horizon_next,-ocean_intro#/work/port_agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('agents-page')).toBeVisible();
    await page.getByTestId('agents-narrow').click();
    await fits('who');
    await page.getByTestId('agents-tab-score').click();
    await fits('score');
    await page.getByTestId('agents-tab-facts').click();
    const typed = { imo: '9074729', unlocode: 'NLRTM', voyage: 'TEST 1', berth: 'Test berth', allfast: '2026-05-01T08:00', atd: '2026-05-01T17:30' };
    for (const [field, value] of Object.entries(typed)) await page.getByTestId(`sof-create-${field}`).fill(value);
    await page.getByTestId('sof-add-event-btn').click();
    await page.getByTestId('sof-event-0').selectOption('OPS_SUSPENDED_WEATHER');
    await page.getByTestId('sof-event-minutes-0').fill('90');
    await page.getByTestId('sof-event-off-0').click();
    await fits('facts-form');
    await page.getByTestId('sof-submit-create-btn').click();
    await expect(page.getByTestId('sof-events').locator('li')).toHaveCount(1);
    await fits('facts');
  });
}
