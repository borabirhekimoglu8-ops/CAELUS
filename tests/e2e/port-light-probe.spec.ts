import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** TEMPORARY, removed before merging: shows which way of changing the light leaves colours half-way. */
const VIEW = '[data-testid="operational-view-ports-authorities"]';

const fades = (page: Page) =>
  page.evaluate((view) => {
    const root = document.querySelector(view)!;
    const all = document
      .getAnimations()
      .filter((a): a is CSSTransition => a instanceof CSSTransition && /color/.test(a.transitionProperty))
      .map((a) => (a.effect as KeyframeEffect).target as HTMLElement);
    const name = (el: HTMLElement) => el.dataset.testid ?? el.className;
    return {
      inside: [...new Set(all.filter((el) => root.contains(el)).map(name))],
      outside: [...new Set(all.filter((el) => !root.contains(el)).map(name))],
      m31: getComputedStyle(document.querySelector('[data-testid="provenance-btn-M31"]')!).color,
    };
  }, VIEW);

for (const way of ["attribute", "switch"] as const) {
  for (const slow of [1, 4, 12]) {
    test(`probe ${way} slowed ${slow}x`, async ({ page }) => {
      test.setTimeout(280_000);
      const cdp = await page.context().newCDPSession(page);
      await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
      for (let i = 0; i < 3; i++) {
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        await page.goto("about:blank");
        await page.goto("/#/agencies");
        await page.getByTestId("port-search-input").fill("valparaiso");
        await page.getByTestId("port-search-results").getByRole("button").first().click();
        await expect(page.getByTestId("port-map")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
        await page.getByTestId("slot-awaiting-toggle-ports_authorities").click();
        if (way === "attribute") {
          await page.evaluate(() => document.documentElement.setAttribute("data-lighting", "day"));
          await page.waitForTimeout(300);
        } else {
          await page.getByTestId("topbar-tools-drawer-btn").click();
          await page.getByTestId("lighting-mode-day").click();
          await page.getByTestId("topbar-tools-drawer-btn").click();
          await expect(page.getByTestId("topbar-lighting-selector")).toBeHidden();
          await expect(page.locator("html")).not.toHaveAttribute("data-lighting-switching", /.*/);
        }
        const before = await fades(page);
        const axe = await new AxeBuilder({ page }).include(VIEW).withRules(["color-contrast"]).analyze();
        const faults = axe.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")} ${JSON.stringify(n.any[0]?.data)}`));
        console.log(`PROBE ${way} x${slow} #${i}`, JSON.stringify({ before, faults: faults.length, first: faults[0] }));
      }
    });
  }
}
