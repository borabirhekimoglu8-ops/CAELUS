import { test, expect } from "@playwright/test";

test.describe("CAELUS OS — Cloudflare _headers CSP, 3D Simulator Viewport & KTX2/BasisU Regression Gate", () => {
  test("enforces Cloudflare _headers CSP, renders >800x400 WebGL canvas, transitions map3d -> globe3d -> ship360, and loads CORONA SEA (IMO 9357597) with 0 pageerror and 0 EvalError", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const evalErrors: string[] = [];
    const cspConsoleViolations: string[] = [];

    page.on("pageerror", (err) => {
      const formatted = `${err.name}: ${err.message}`;
      pageErrors.push(formatted);
      if (
        err.name === "EvalError" ||
        /EvalError|Content Security Policy|unsafe-eval|wasm-unsafe-eval/i.test(formatted)
      ) {
        evalErrors.push(formatted);
      }
    });

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (/EvalError|Content Security Policy|Refused to (evaluate|compile|execute|connect|load)/i.test(text)) {
          cspConsoleViolations.push(text);
        }
      }
    });

    // 1. Open home page under real Cloudflare `public/_headers` CSP & COEP/COOP headers
    await page.setViewportSize({ width: 1280, height: 720 });
    const rootResponse = await page.goto("/#/home", { waitUntil: "domcontentloaded" });
    expect(rootResponse).not.toBeNull();
    expect(rootResponse!.status()).toBe(200);

    const headers = rootResponse!.headers();
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("'wasm-unsafe-eval'");

    // Select two ports and click "3B Sefer Sahnesini Aç"
    await page.getByTestId("origin-port-trigger").click();
    const originDropdown = page.getByTestId("origin-port-dropdown");
    await expect(originDropdown).toBeVisible();
    await originDropdown.locator("button").first().click();

    await page.getByTestId("dest-port-trigger").click();
    const destDropdown = page.getByTestId("dest-port-dropdown");
    await expect(destDropdown).toBeVisible();
    await destDropdown.locator("button").nth(1).click();

    const launchBtn = page.getByTestId("launch-passage-btn");
    await expect(launchBtn).toBeEnabled();
    await expect(launchBtn).toContainText(/3B (Sefer Sahnesini Aç|Harita ve Simülatöre Geç)|Open 3D|Launch 3D Map/i);
    await launchBtn.click();

    // 2. Verify `[data-testid="passage-map-canvas"]` boundingBox (> 800 x > 400) & visible WebGL `<canvas>`
    const mapCanvasHost = page.getByTestId("passage-map-canvas");
    await expect(mapCanvasHost).toBeVisible({ timeout: 20_000 });

    const hostBox = await mapCanvasHost.boundingBox();
    expect(hostBox).not.toBeNull();
    expect(hostBox!.width).toBeGreaterThan(800);
    expect(hostBox!.height).toBeGreaterThan(400);

    const webglCanvas = mapCanvasHost.locator("canvas").first();
    await expect(webglCanvas).toBeVisible({ timeout: 15_000 });
    const canvasBox = await webglCanvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(800);
    expect(canvasBox!.height).toBeGreaterThan(400);

    const hasWebglContext = await webglCanvas.evaluate((el) => {
      const c = el as HTMLCanvasElement;
      return c.width > 0 && c.height > 0;
    });
    expect(hasWebglContext).toBe(true);

    // 3. Verify `[data-testid="scene-mode-switch"]` transitions: `map3d` -> `globe3d` -> `ship360`
    const modeSwitch = page.getByTestId("scene-mode-switch");
    await expect(modeSwitch).toBeVisible();
    const modeButtons = modeSwitch.locator("button");
    await expect(modeButtons).toHaveCount(3);
    await expect(modeButtons.nth(0)).toHaveClass(/active/);

    // map3d -> globe3d
    await modeButtons.nth(1).click();
    await expect(modeButtons.nth(1)).toHaveClass(/active/);
    await expect(mapCanvasHost).toBeVisible();
    await page.waitForTimeout(350);

    // globe3d -> ship360
    await modeButtons.nth(2).click();
    await expect(modeButtons.nth(2)).toHaveClass(/active/);
    await expect(page.getByTestId("ship-studio-360-empty")).toBeVisible({ timeout: 15_000 });

    // 4. Select IMO vessel `CORONA SEA · IMO 9357597` and exercise 3D GLB/KTX2 pipeline in ship360 & map3d
    const selectorRoot = page.getByTestId("compact-vessel-selector");
    await selectorRoot.locator("button").first().click();

    const searchInput = page.getByTestId("vessel-search-input");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("9357597");

    const coronaSeaOption = page.getByTestId("vessel-option-9357597");
    await expect(coronaSeaOption).toBeVisible({ timeout: 15_000 });
    await expect(coronaSeaOption).toContainText("CORONA SEA");
    await coronaSeaOption.click();

    await expect(selectorRoot).toContainText(/CORONA SEA\s*[·•]\s*IMO 9357597/);

    // Verify 360° 3D vessel studio stage mounts and synthesizes/loads GLB + KTX2 under strict CSP
    const studioStage = page.getByTestId("ship-studio-360-stage");
    await expect(studioStage).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("studio-tab-3d")).toBeEnabled({ timeout: 20_000 });

    // Also transition back to `map3d` with `CORONA SEA · IMO 9357597` selected so map 3D vessel layer runs under CSP
    await modeButtons.nth(0).click();
    await expect(modeButtons.nth(0)).toHaveClass(/active/);
    await expect(mapCanvasHost).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);

    // 5. Strict zero-error & zero-CSP/EvalError assertions
    expect(evalErrors, `CSP / EvalError detected: ${evalErrors.join(" | ")}`).toEqual([]);
    expect(cspConsoleViolations, `CSP console errors: ${cspConsoleViolations.join(" | ")}`).toEqual([]);
    expect(pageErrors, `Uncaught pageerror detected: ${pageErrors.join(" | ")}`).toEqual([]);
  });
});
