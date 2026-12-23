/**
 * Kâhin on the port-entry step (flag `kahin`): the compiled Rattle program is fetched, checked and run
 * in the page under the live security headers. The arrival estimate is answered by `page.route` with its
 * own shape; everything else is what a user types.
 */
import { expect, test, type Page } from '@playwright/test';

const HOUR = 3_600_000;
const START = Math.floor(Date.now() / HOUR) * HOUR + 48 * HOUR;
const iso = (hours: number) => new Date(START + hours * HOUR).toISOString();
const field = (hours: number) => iso(hours).slice(0, 16);

async function open(page: Page, flags: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/voyage/eta?*', (route) =>
    route.fulfill({
      json: {
        ok: true,
        imo: 9074729,
        position: null,
        positionAgeMinutes: null,
        voyage: { mmsi: null, name: null, destination: null, reportedEtaUtc: null },
        destination: { lat: 51.95, lon: 4.1, unlocode: 'NLRTM' },
        route: null,
        speed: { kn: 12, source: 'manual' },
        eta: { reason: 'ok', etaUtc: iso(0), hours: 48 },
        seaAtShip: null,
        arrival: { reason: 'ok', forecast: { validAtUtc: iso(0), waveHeightM: 1.2 }, portNow: null },
        sources: [],
        computedAtUtc: new Date().toISOString(),
      },
    })
  );
  // Past the first visit's "which ship is yours?", which has its own test.
  await page.addInitScript(() => localStorage.setItem('caelus.world.asked.v1', '1'));
  await page.goto(`/?flags=${flags}#/world`);
  await expect(page.getByTestId('world-stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.getByPlaceholder(/Search ports/).fill('NLRTM');
  await page.getByRole('button', { name: /NLRTM/ }).first().click();
  await page.getByTestId('world-stage-port-entry').locator('summary').first().click();
  await page.getByTestId('world-stage-port-imo').fill('9074729');
  await expect(page.getByTestId('port-entry-eta')).toBeVisible({ timeout: 30_000 });
  return errors;
}

test('is not shown while its flag is off', async ({ page }) => {
  await open(page, 'world_stage,kahin=0');
  await expect(page.getByTestId('port-entry-kahin')).toHaveCount(0);
});

test('runs the Rattle program in the page and names what breaks the plan first', async ({ page }) => {
  const errors = await open(page, 'world_stage,kahin');
  const card = page.getByTestId('port-entry-kahin');
  await expect(card.getByTestId('kahin-least')).toContainText('unknown', { timeout: 30_000 });
  await expect(card.getByTestId('kahin-first-certificate')).toContainText('no certificate entered');

  await expect(card.getByTestId('kahin-speech')).toContainText('When does the berth open for you?');

  // Kâhin asks, and each answer brings the next question with the focus in its field.
  const answers: Array<[string, string]> = [
    [field(-2), 'And when does it close?'],
    [field(12), 'If you are 12 hours 1 minute late, you miss the berth. How many hours will you stay?'],
    ['24', 'You have entered no certificate'],
    ['9.4', 'How many metres do you want under the keel?'],
    ['1.1', 'How deep is the water at the berth?'],
    ['11', 'If the water falls 0.51 m, you lose your clearance.'],
    ['2', '12 hours 1 minute late and the plan breaks, because the berth closes.'],
  ];
  for (const [value, reply] of answers) {
    await card.getByTestId('kahin-answer').fill(value);
    await card.getByTestId('kahin-answer').press('Enter');
    await expect(card.getByTestId('kahin-speech')).toContainText(reply);
  }
  await expect(card.getByTestId('kahin-answer')).toHaveCount(0);

  // The sea is drawn, and it moves.
  const sea = async () => (await card.locator('canvas').screenshot({ animations: 'allow' })).toString('base64');
  await card.locator('canvas').scrollIntoViewIfNeeded();
  const before = await sea();
  await expect.poll(sea).not.toBe(before);

  await expect(card.getByTestId('kahin-least')).toContainText('12 h 1 min');
  await expect(card.getByTestId('kahin-least')).toContainText('the berth closes');
  await card.getByText('What I don’t know yet').click();
  await expect(card.getByTestId('kahin-certificate-delay')).toContainText('missing: certificate expiry');
  await expect(card.getByTestId('kahin-water')).toContainText('0.51 m');
  await expect(card.getByTestId('kahin-wave')).toContainText('0.81 m');
  await card.getByText('Why?').click();
  await expect(card).toContainText('The program itself is not proved');
  expect(errors).toEqual([]);
});
