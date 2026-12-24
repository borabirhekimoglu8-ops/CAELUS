import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { useOldFrame } from "./oldFrame";

test.beforeEach(useOldFrame);

/** The drawers of the top bar must be readable in the light day theme, not only in the dark ones. */
async function openDay(page: Page) {
  await page.addInitScript(() => {
    window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
    window.localStorage.setItem("caelus.user.locale.v1", "tr");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("topbar-tools-drawer-btn").click();
  await page.getByTestId("lighting-mode-day").click();
  await expect(page.locator("html")).toHaveAttribute("data-lighting", "day");
}

async function contrastFaults(page: Page, testId: string) {
  const result = await new AxeBuilder({ page }).include(`[data-testid="${testId}"]`).withRules(["color-contrast"]).analyze();
  return result.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.any[0]?.message ?? ""}`));
}

test("crisis room, fuel and route drawers are readable in the day theme", async ({ page }) => {
  await openDay(page);
  for (const [side, port] of [["origin", "Piraeus"], ["dest", "Mykonos"]] as const) {
    await page.getByTestId(`${side}-port-trigger`).click();
    const dropdown = page.getByTestId(`${side}-port-dropdown`);
    await dropdown.locator("input").first().fill(port);
    await dropdown.locator("button", { hasText: port }).first().click();
  }

  await page.getByTestId("topbar-crisis-btn").click();
  await expect(page.getByTestId("crisis-room-drawer")).toBeVisible();
  expect(await contrastFaults(page, "crisis-room-drawer")).toEqual([]);
  await page.getByTestId("crisis-room-close").click();

  await page.getByTestId("topbar-tools-menu-btn").click();
  await page.getByTestId("topbar-fuel-emissions-btn").click();
  await expect(page.getByTestId("fuel-emissions-drawer")).toBeVisible();
  expect(await contrastFaults(page, "fuel-emissions-drawer")).toEqual([]);
  await page.getByTestId("fuel-emissions-close").click();

  await page.getByTestId("topbar-tools-menu-btn").click();
  await page.getByTestId("topbar-route-alternatives-btn").click();
  await expect(page.locator('[data-testid^="route-alternative-check-"]').first()).toBeVisible({ timeout: 20_000 });
  expect(await contrastFaults(page, "route-alternatives-drawer")).toEqual([]);
});

test("the feature list in the settings panel stays inside its box on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDay(page);
  const spill = await page.getByTestId("diagnostics-flags-summary").evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    return Math.round(text.getBoundingClientRect().height - el.getBoundingClientRect().height);
  });
  expect(spill).toBeLessThanOrEqual(0);
});

test("the open settings panel does not push menu items under the rail toggle on a short screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDay(page);
  const covered = await page.getByTestId("primary-navigation-rail").evaluate((rail) => {
    const toggle = rail.querySelector('[data-testid="primary-rail-toggle"]')!.getBoundingClientRect();
    return Array.from(rail.querySelectorAll<HTMLElement>("[data-rail-tier]"))
      .filter((item) => item.getBoundingClientRect().bottom > toggle.top)
      .map((item) => item.dataset.testid);
  });
  expect(covered).toEqual([]);
});
