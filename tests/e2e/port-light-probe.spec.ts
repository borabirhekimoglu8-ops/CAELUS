import { expect, test, type Page } from "@playwright/test";

/** TEMPORARY, removed before merging: shows which way of changing the light leaves colours half-way. */
const read = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="provenance-btn-M31"]')!;
    const css = getComputedStyle(el);
    const fades = document.getAnimations().filter((a) => a instanceof CSSTransition && /color/.test((a as CSSTransition).transitionProperty));
    return { light: document.documentElement.dataset.lighting, fades: fades.length, color: css.color, bg: css.backgroundColor };
  });

test("probe: colours after a light change", async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await page.getByTestId("port-search-input").fill("valparaiso");
  await page.getByTestId("port-search-results").getByRole("button").first().click();
  await expect(page.getByTestId("port-map")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await page.getByTestId("slot-awaiting-toggle-ports_authorities").click();
  console.log("PROBE start", JSON.stringify(await read(page)));
  for (let i = 0; i < 6; i++) {
    for (const light of ["night", "day"]) {
      await page.evaluate((v) => document.documentElement.setAttribute("data-lighting", v), light);
      await page.waitForTimeout(300);
      const early = await read(page);
      await page.waitForTimeout(3000);
      console.log("PROBE attribute", JSON.stringify({ early, settled: await read(page) }));
    }
  }
  for (let i = 0; i < 3; i++) {
    for (const light of ["night", "day"]) {
      await page.getByTestId("topbar-tools-drawer-btn").click();
      await page.getByTestId(`lighting-mode-${light}`).click();
      await page.getByTestId("topbar-tools-drawer-btn").click();
      await expect(page.locator("html")).not.toHaveAttribute("data-lighting-switching", /.*/);
      const early = await read(page);
      await page.waitForTimeout(3000);
      console.log("PROBE switch", JSON.stringify({ early, settled: await read(page) }));
    }
  }
});
