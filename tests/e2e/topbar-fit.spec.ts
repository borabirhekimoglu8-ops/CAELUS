import { expect, test } from "@playwright/test";

/**
 * The unified Horizon bar's buttons must stay clear of the emblem and of each other at every width,
 * across all four base locales (Greek and French labels are wider than Turkish and English).
 */
for (const locale of ["tr", "en", "el", "fr"]) {
  test(`horizon bar buttons stay clear of the emblem and never clip from 360 to 1440 px (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => {
      window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
      window.localStorage.setItem("caelus.user.locale.v1", value);
    }, locale);
    await page.goto("/#/agencies", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("horizon-frame")).toBeVisible();
    await expect(page.getByTestId("topbar-crisis-btn")).toBeVisible();
    await expect(page.getByTestId("topbar-cmd-os-btn")).toBeVisible();
    await expect(page.getByTestId("frame-menu-btn")).toBeVisible();

    const tooTight: string[] = [];
    for (let width = 360; width <= 1440; width += 20) {
      await page.setViewportSize({ width, height: 900 });
      const faults = await page.evaluate(() => {
        const out: string[] = [];
        const logo = document.querySelector('[data-testid="header-caelus-logo"]')!.getBoundingClientRect();
        const acts = document.querySelector(".hf-acts")!.getBoundingClientRect();
        if (acts.left - logo.right < 4) out.push(`acts-logo gap ${Math.round(acts.left - logo.right)}`);
        if (acts.right > window.innerWidth + 0.5) out.push(`acts overflow ${Math.round(acts.right - window.innerWidth)}`);
        const btns = [...document.querySelectorAll<HTMLElement>(".hf-bar button")]
          .map((b) => ({ name: b.dataset.testid ?? b.textContent ?? "", r: b.getBoundingClientRect() }))
          .filter((x) => x.r.width > 0 && x.r.height > 0);
        for (let i = 0; i < btns.length; i++) {
          for (let j = i + 1; j < btns.length; j++) {
            const a = btns[i].r;
            const b = btns[j].r;
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) {
              out.push(`overlap ${btns[i].name} & ${btns[j].name}`);
            }
          }
        }
        return out;
      });
      if (faults.length > 0) tooTight.push(`${width}px: ${faults.join(", ")}`);
    }
    expect(tooTight).toEqual([]);
  });
}
