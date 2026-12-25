import { test, expect } from "@playwright/test";
import { buildGazetteFixture } from "./gazetteFixture";
import { buildStraitFixture } from "./straitFixture";

const TURKISH_ONLY_CHAR_RE = /[ğĞşŞıİ]/;

test.describe("CAELUS NEON — N2 Themes & Risk Borders + N5b Straits / Market / Home E2E", () => {
  test("verifies Day/Dusk/Night themes, #63 B&W isolation, 4 locales, risk borders with text labels, Straits view/trend, Market listen, and Home stats", async ({
    page,
  }) => {
    let straitReads = 0;
    await page.route("**/api/v1/traffic/strait-watch*", async (route) => {
      straitReads += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildStraitFixture(62 + straitReads, 4 + (straitReads % 2))),
      });
    });
    await page.route("**/api/v1/market/gazette*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildGazetteFixture()),
      });
    });

    // 1. English Home: zero Turkish chars + live Home domain counters
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/#/home", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await page.getByTestId("home-more-toggle").click();
    await expect(page.getByTestId("v6-domain-stat-worldmonitor")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("v6-domain-stat-market_watch")).toBeVisible({ timeout: 10_000 });
    const homeEnText = await page.locator("body").innerText();
    expect(
      TURKISH_ONLY_CHAR_RE.test(homeEnText),
      `Turkish leak in EN Home: ${homeEnText.match(/.{0,24}[ğĞşŞıİ].{0,24}/)?.[0] ?? ""}`
    ).toBe(false);

    // 2. Switch Day / Dusk / Night via Settings page & verify persistence + #63 B&W preservation
    await page.getByTestId("frame-menu-btn").click();
    await page.getByTestId("topbar-tools-drawer-btn").click();
    await expect(page.getByTestId("settings-page")).toBeVisible();

    for (const mode of ["day", "dusk", "night"] as const) {
      await page.getByTestId(`lighting-mode-${mode}`).click();
      await expect(page.locator("html")).toHaveAttribute("data-lighting", mode);
    }
    await page.getByTestId("lighting-mode-day").click();
    expect(await page.evaluate(() => localStorage.getItem("caelus_lighting_theme_pref_v1"))).toBe("day");

    // #63 Neutral B&W stays independent
    await page.getByTestId("theme-mode-mono-dark").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "mono-dark");
    await page.getByTestId("lighting-mode-dusk").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "mono-dark");
    await expect(page.locator("html")).toHaveAttribute("data-lighting", "dusk");
    await page.getByTestId("theme-mode-color").click();

    // 3. Straits view: risk border color + text labels + view buttons + session trend + 4 locales
    await page.goto("/#/worldmonitor", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("straits-chip-istanbul")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("straits-chip-istanbul")).toHaveAttribute("data-risk", "high");
    await expect(page.getByTestId("straits-chip-canakkale")).toHaveAttribute("data-risk", "elevated");
    await expect(page.getByTestId("straits-chip-risk-istanbul")).toHaveText(/High risk/i);
    await expect(page.getByTestId("straits-map-frame")).toHaveAttribute("data-risk", "high");
    await expect(page.getByTestId("straits-map-risk-badge")).toContainText(/High risk/i);
    await expect(page.getByTestId("straits-risk")).toHaveAttribute("data-risk-docs", "docs/DATA_CONTRACTS.md#6");

    // View buttons
    for (const kind of ["strait", "all", "anchorage"] as const) {
      const btn = page.getByTestId(`straits-view-${kind}`);
      await expect(btn).toBeVisible();
      await btn.click();
    }

    // Trigger 2nd live reading so session trend renders
    await page.getByTestId("straits-refresh").click();
    await expect(page.getByTestId("straits-trend")).toBeVisible({ timeout: 8_000 });

    // Sharp 0px geometry & zero box-shadow check on Straits cards/map
    const geom = await page.evaluate(() => {
      const chip = document.querySelector('[data-testid="straits-chip-istanbul"]');
      const mapWrap = document.querySelector('[data-testid="straits-map-frame"]');
      return {
        chipRadius: chip ? getComputedStyle(chip).borderRadius : "",
        chipShadow: chip ? getComputedStyle(chip).boxShadow : "",
        mapRadius: mapWrap ? getComputedStyle(mapWrap).borderRadius : "",
        mapShadow: mapWrap ? getComputedStyle(mapWrap).boxShadow : "",
      };
    });
    expect(geom.chipRadius).toBe("0px");
    expect(geom.chipShadow).toBe("none");
    expect(geom.mapRadius).toBe("0px");
    expect(geom.mapShadow).toBe("none");

    // Cycle all 4 locales via Horizon menu language selector and verify risk text badge updates in every language
    const seenLabels = new Set<string>();
    for (const loc of ["en", "tr", "el", "fr"] as const) {
      await page.getByTestId("frame-menu-btn").click();
      await page.getByTestId("frame-language-select").selectOption(loc);
      await page.getByTestId("frame-menu-close").click();
      await page.waitForTimeout(150);
      const txt = (await page.getByTestId("straits-chip-risk-istanbul").innerText()).trim();
      seenLabels.add(txt);
    }
    expect(seenLabels.size).toBeGreaterThanOrEqual(4);

    // Mobile viewport check across themes (zero horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);

    // 4. Market Watch: listen button renders & clicks cleanly without React crash
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/#/market", { waitUntil: "domcontentloaded" });
    const firstListen = page.locator('[data-testid^="market-watch-listen-"]').first();
    await expect(firstListen).toBeVisible({ timeout: 10_000 });
    await firstListen.click();
    await expect(page.getByTestId("market-watch-bulletin")).toBeVisible();
  });
});
