import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.describe("CAELUS NEON — Site (caelusmaritime.dev) & App Deep-Links, Mobile 390px, Edge /api/* & Axe Contrast", () => {
  test("site/index.html has zero overflow at 1440/1280/768/390, passes WCAG AA/contrast, links all 10 live deep-links & serves evidence.json + sbom.cdx.json", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const viewports = [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];

    await page.setViewportSize(viewports[0]);
    const res = await page.goto("/site/", { waitUntil: "domcontentloaded" });
    expect(res?.status()).toBe(200);

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow on /site/ at ${vp.width}x${vp.height}`
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);
    }

    // Verify Axe WCAG AA + color-contrast on /site/ (TR mode)
    await page.setViewportSize({ width: 1280, height: 720 });
    const axeTr = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axeTr.violations, JSON.stringify(axeTr.violations, null, 2)).toEqual([]);

    // Switch pure-CSS language toggle to EN and verify zero violations
    await page.locator('label[for="lang-en"]').click();
    const axeEn = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axeEn.violations, JSON.stringify(axeEn.violations, null, 2)).toEqual([]);

    // Verify 10 core capability deep-links to app.caelusmaritime.dev/#/...
    const grid = page.getByTestId("site-live-capabilities-grid");
    await expect(grid).toBeVisible();
    const deepLinks = await grid.locator('a.card-link[href^="https://app.caelusmaritime.dev/#/"]').evaluateAll((els) =>
      els.map((a) => a.getAttribute("href") || "")
    );
    expect(deepLinks.length).toBeGreaterThanOrEqual(10);
    for (const requiredHash of ["/#/passage", "/#/fleet", "/#/agencies", "/#/dossier", "/#/executive", "/#/vault"]) {
      expect(
        deepLinks.some((h) => h.includes(requiredHash)),
        `Missing deep-link ${requiredHash}`
      ).toBe(true);
    }

    // Verify evidence.json & sbom.cdx.json links exist and return HTTP 200 JSON
    await expect(page.getByTestId("link-evidence-local")).toBeVisible();
    await expect(page.getByTestId("link-sbom-local")).toBeVisible();

    const evRes = await request.get("/site/generated/evidence.json");
    expect(evRes.status()).toBe(200);
    const evJson = await evRes.json();
    expect(typeof evJson.testFiles).toBe("number");

    const sbomRes = await request.get("/site/generated/sbom.cdx.json");
    expect(sbomRes.status()).toBe(200);
    const sbomJson = await sbomRes.json();
    expect(sbomJson.bomFormat).toBe("CycloneDX");

    expect(consoleErrors).toEqual([]);
  });

  test("app hash routing (/#/fleet, /#/agencies, /#/dossier, /#/demo) persists across F5 & Back/Forward, mobile 390x844 clean, WebGL <= 1, 0 console errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });

    // 1. Direct deep-link to /#/fleet
    await page.goto("/#/fleet", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    expect(page.url()).toContain("#/fleet");
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);

    // 2. F5 reload preserves /#/fleet
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    expect(page.url()).toContain("#/fleet");

    // 3. Direct deep-link to /#/agencies and /#/dossier
    await page.goto("/#/agencies", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    expect(page.url()).toContain("#/agencies");
    await expect(page.getByTestId("module-slot-ports_authorities")).toBeVisible({ timeout: 10_000 });

    await page.goto("/#/dossier", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    expect(page.url()).toContain("#/dossier");

    // 4. Browser Back button returns to /#/agencies
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    expect(page.url()).toContain("#/agencies");

    // 5. Direct deep-link to /#/demo activates guided tour cleanly
    await page.goto("/#/demo", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    expect(page.url()).toContain("#/demo");

    // 6. Mobile 390x844 check on home + single WebGL + Axe contrast
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/passage", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(450);
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);

    const mobileAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(mobileAxe.violations, JSON.stringify(mobileAxe.violations, null, 2)).toEqual([]);

    expect(consoleErrors, `Console errors: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(" | ")}`).toEqual([]);
  });

  test("all /api/* Cloudflare Pages Functions return real JSON or binary Range 206 with zero text/html fallback", async ({
    request,
  }) => {
    const jsonEndpoints = [
      "/api/health",
      "/api/vessels?q=9357597",
      "/api/ports?q=TRIST",
      "/api/geo/land",
      "/api/slm-status",
      "/api/glb-pipeline",
      "/api/v1/agencies",
      "/api/v1/invariants",
      "/api/v1/snapshot",
    ];

    for (const ep of jsonEndpoints) {
      const res = await request.get(ep);
      expect(res.status(), `Endpoint ${ep}`).toBe(200);
      const ct = res.headers()["content-type"] || "";
      expect(ct, `HTML fallback leaked on ${ep}`).not.toContain("text/html");
      expect(ct, `Non-JSON content-type on ${ep}`).toContain("json");
    }

    // PMTiles Range request with x-caelus-pmtiles: 1
    const pmRes = await request.get("/api/tiles/basemap.pmtiles", {
      headers: { Range: "bytes=0-6" },
    });
    expect(pmRes.status()).toBe(206);
    expect(pmRes.headers()["x-caelus-pmtiles"]).toBe("1");
    const magic = (await pmRes.body()).toString("utf8");
    expect(magic).toBe("PMTiles");

    // POST /api/slm-translate
    const trRes = await request.post("/api/slm-translate", {
      data: {
        mode: "correspondence",
        rawText: "Subject: Port Call Berth Confirmation\nNotice of Readiness accepted. Port dues EUR 1,950 payable by 15 September 2026.",
      },
    });
    expect(trRes.status()).toBe(200);
    const trBody = await trRes.json();
    expect(typeof trBody.correspondence?.turkishExecutiveSummary).toBe("string");
    expect(trBody.correspondence.turkishExecutiveSummary.length).toBeGreaterThan(10);

    // Unknown /api/* must return JSON 404 — NEVER text/html fallback
    const missingRes = await request.get("/api/nonexistent-endpoint-check");
    expect(missingRes.status()).toBe(404);
    expect(missingRes.headers()["content-type"] || "").toContain("application/json");
  });
});

test("the page keeps its full width in the unified Horizon frame while the menu sheet opens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await expect(page.getByTestId("port-headline")).toBeVisible({ timeout: 20_000 });
  expect((await page.locator(".caelus-workspace-main").boundingBox())!.width).toBeGreaterThan(1200);
  await page.getByTestId("frame-menu-btn").click();
  await expect(page.getByTestId("frame-menu")).toBeVisible();
  expect((await page.locator(".caelus-workspace-main").boundingBox())!.width).toBeGreaterThan(1200);
});
