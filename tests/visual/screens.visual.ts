import { expect, test, type Page } from "@playwright/test";

/**
 * Prompt 25.1: the top-level screens, compared with `main` at 1440 / 1024 / 768 / 390.
 *
 * Live data would make two runs minutes apart differ, so every `/api/*` call answers with the same
 * "no data" reply and the clock is fixed: what is compared is the design (layout, type, colour,
 * empty states), not the day's AIS or weather. Map and 3D canvases are masked for the same reason.
 */
const SCREENS: Array<{ name: string; path: string }> = [
  { name: "home", path: "/" },
  { name: "fleet", path: "/#/fleet" },
  { name: "agencies", path: "/#/agencies" },
  { name: "manifests", path: "/#/manifests" },
  { name: "executive", path: "/#/executive" },
  { name: "worldmonitor", path: "/#/worldmonitor" },
  { name: "market", path: "/#/market" },
  { name: "vault", path: "/#/vault" },
  { name: "assistant", path: "/#/assistant" },
];

const FIXED_TIME = new Date("2026-12-15T09:00:00Z");

async function freezePage(page: Page) {
  await page.clock.setFixedTime(FIXED_TIME);
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "VISUAL_TEST_NO_DATA" }),
    })
  );
  // First run: no intro scene, Turkish interface, default theme.
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
      window.localStorage.setItem("caelus.user.locale.v1", "tr");
    } catch {
      // storage unavailable
    }
  });
}

for (const screen of SCREENS) {
  test(`${screen.name} screen looks like main`, async ({ page }) => {
    await freezePage(page);
    await page.goto(screen.path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(1200);
    // The speaking sea learns up to 2 s after it appears whether the device has a voice, and then
    // adds a line under the question box. Taken before or after that, one build differs from itself.
    if (screen.name === "home") {
      await expect(page.getByTestId("home-ask")).toBeVisible();
      await page.waitForTimeout(2500);
    }
    await expect(page).toHaveScreenshot(`${screen.name}.png`, {
      fullPage: false,
      mask: [page.locator("canvas"), page.locator("video"), page.locator('[data-visual-mask="true"]')],
    });
  });
}
