import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The Horizon work pages and crisis drawer must be readable in the light day theme, not only in the dark ones. */
async function openDay(page: Page) {
  await page.addInitScript(() => {
    window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
    window.localStorage.setItem("caelus.user.locale.v1", "tr");
  });
  await page.goto("/#/home", { waitUntil: "domcontentloaded" });
  await page.getByTestId("frame-menu-btn").click();
  await page.getByTestId("topbar-tools-drawer-btn").click();
  await expect(page.getByTestId("settings-page")).toBeVisible();
  await page.getByTestId("lighting-mode-day").click();
  await expect(page.locator("html")).toHaveAttribute("data-lighting", "day");
}

async function contrastFaults(page: Page, selector: string) {
  const result = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast"]).analyze();
  return result.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.any[0]?.message ?? ""}`));
}

test("crisis room, fuel and route pages are readable in the day theme", async ({ page }) => {
  test.setTimeout(120_000);
  await openDay(page);

  await page.getByTestId("topbar-crisis-btn").click();
  await expect(page.getByTestId("crisis-room-drawer")).toBeVisible();
  expect(await contrastFaults(page, '[data-testid="crisis-room-drawer"]')).toEqual([]);
  await page.getByTestId("crisis-room-close").click();

  await page.getByTestId("frame-menu-btn").click();
  await page.getByTestId("primary-rail-fuel_emissions").click();
  await expect(page.getByTestId("fuel-page")).toBeVisible();
  expect(await contrastFaults(page, ".hp-body")).toEqual([]);

  await page.goto("/?flags=-ocean_intro#/work/route_alternatives?origin=NLRTM&dest=SGSIN", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-lighting", "day");
  await expect(page.locator('[data-testid^="route-alternative-check-"]').first()).toBeVisible({ timeout: 30_000 });
  expect(await contrastFaults(page, ".hp-body")).toEqual([]);
});

test("the feature list in the settings page stays inside its box on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDay(page);
  const details = page.locator('[data-testid="settings-diagnostics-section"] details');
  await details.locator("summary").click();
  await expect(page.getByTestId("diagnostics-flags-summary")).toBeVisible();
  const spill = await page.getByTestId("diagnostics-flags-summary").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return Math.round(r.right - window.innerWidth);
  });
  expect(spill).toBeLessThanOrEqual(0);
});

test("the Horizon menu keeps every navigation group inside the viewport on a short screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDay(page);
  await page.getByTestId("frame-menu-btn").click();
  const menu = page.getByTestId("frame-menu");
  await expect(menu).toBeVisible();
  const overflow = await menu.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
