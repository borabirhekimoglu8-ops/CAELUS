import { expect, test } from "@playwright/test";
import { useOldFrame } from "./oldFrame";

test.beforeEach(useOldFrame);

/**
 * The top bar's buttons must stay clear of the logo at every width, not only at the common ones:
 * labels are longer in Greek and French, and the online status button is wider than the offline one.
 */
for (const locale of ["tr", "en", "el", "fr"]) {
  test(`top bar buttons stay clear of the logo from 360 to 1440 px (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => {
      window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
      window.localStorage.setItem("caelus.user.locale.v1", value);
    }, locale);
    await page.route("**/api/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ status: "OK", version: "4.0.0", timestamp_utc: new Date().toISOString(), verified_records: 1 }),
      })
    );
    await page.goto("/#/agencies", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("topbar-crisis-btn")).toBeVisible();
    await expect(page.getByTestId("topbar-tools-menu-btn")).toBeVisible();
    await expect(page.getByTestId("topbar-daemon-status-btn")).toContainText("127.0.0.1:8787");

    const tooTight: string[] = [];
    for (let width = 360; width <= 1440; width += 20) {
      await page.setViewportSize({ width, height: 900 });
      const { gap, overflow } = await page.evaluate(() => {
        const logo = document.querySelector('[data-testid="header-caelus-logo"]')!.getBoundingClientRect();
        const buttons = document.querySelector(".caelus-topbar-right-cluster")!.getBoundingClientRect();
        return { gap: buttons.left - logo.right, overflow: buttons.right - window.innerWidth };
      });
      if (gap < 4 || overflow > 0) tooTight.push(`${width}px: gap ${Math.round(gap)}, overflow ${Math.round(overflow)}`);
    }
    expect(tooTight).toEqual([]);
  });
}
