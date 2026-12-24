import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { useOldFrame } from "./oldFrame";

test.beforeEach(useOldFrame);

const BANNED_STRINGS = [
  "Örnek kayıt",
  "(Örnek)",
  "Tedarikçi C",
  "Mock",
  "Demo",
  "Lorem",
  "NaN",
  "Infinity",
  "undefined",
];

test.describe("CAELUS NEON — Phase A (CARBON-Independent Zero-Fake, Air-Gap & Single-WebGL)", () => {
  test("1280x720 clean boot, zero external requests, zero fake strings, single WebGL, WCAG AA, Vision 50 & Shift+P", async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    const externalRequests: string[] = [];
    const failedRequests: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("request", (req) => {
      const url = req.url();
      if (
        url.startsWith("http") &&
        !url.startsWith("http://127.0.0.1") &&
        !url.startsWith("http://localhost")
      ) {
        externalRequests.push(url);
      }
    });
    page.on("requestfailed", (req) => {
      const url = req.url();
      // In OfflineFirst mode when CARBON daemon 8787 is down, ignore local 8787 probe failures
      if (process.env.CAELUS_REQUIRE_LIVE_CARBON !== "1" && url.startsWith("http://127.0.0.1:8787")) {
        return;
      }
      failedRequests.push(`${req.method()} ${url}`);
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(450);

    const bodyText = await page.locator("body").innerText();
    for (const banned of BANNED_STRINGS) {
      expect(bodyText, `Forbidden string detected on boot: ${banned}`).not.toContain(banned);
    }

    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
    expect(externalRequests, `External network leaks: ${externalRequests.join(", ")}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(failedRequests, `Failed requests: ${failedRequests.join(" | ")}`).toEqual([]);

    // The deep-ocean intro fades out over ~380 ms; axe measured its Skip button mid-fade (blended
    // colours, 4.24:1). Scan the app once the intro has finished; ui-pr5-ocean-intro covers the intro.
    // The intro is lazy-loaded: on a slow runner it can be not in the page yet at this point, or
    // already over (it lasts about 1-2 s). The app records in the session that the intro has played
    // when it closes, so wait for that record instead of trying to catch the intro on screen.
    await expect
      .poll(() => page.evaluate(() => window.sessionStorage.getItem("caelus:ocean_intro_seen_v1")), { timeout: 18_000 })
      .toBe("1");
    await expect(page.getByTestId("ocean-intro-overlay")).toBeHidden();
    const axeResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axeResults.violations).toEqual([]);

    // Confirm VisionModulesHub is decommissioned (zero legacy standalone hub tab/button)
    expect(await page.locator('[data-testid="topbar-vision-50-btn"]').count()).toBe(0);
    expect(await page.locator('[data-testid="vision-modules-hub"]').count()).toBe(0);

    // Slot A (global_chrome) lives in the tools tray, which starts closed in a real browser: open it first
    await page.getByTestId("topbar-tools-drawer-btn").click();
    await page.waitForSelector('[data-testid="module-slot-global_chrome"]');
    await page.waitForSelector('[data-testid="header-caelus-logo"]');
    await page.waitForSelector('[data-testid="header-hierarchy-breadcrumb"]');

    // Verify Slot C (Ports & Authorities) & Slot E (Executive Finance) render fail-closed with zero fake strings & WCAG AA
    await page.getByTestId("primary-rail-ports_authorities").click();
    await page.waitForSelector('[data-testid="module-slot-ports_authorities"]');
    const portsText = await page.locator("body").innerText();
    for (const banned of BANNED_STRINGS) {
      expect(portsText, `Forbidden string detected in Ports & Authorities slot: ${banned}`).not.toContain(banned);
    }
    expect(portsText).toMatch(/VERİ YOK|NO DATA/);

    await page.getByTestId("primary-rail-executive_finance").click();
    await page.waitForSelector('[data-testid="module-slot-executive_finance"]');
    await page.waitForSelector('[data-testid="vision-module-CHART-TORNADO"]');
    await page.waitForSelector('[data-testid="vision-module-CHART-AB"]');

    const slotAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(slotAxe.violations).toEqual([]);

    // Verify Shift+P Redaction Curtain toggles data-redacted="true"
    await page.getByTestId("topbar-redaction-btn").click();
    expect(await page.locator('[data-redacted="true"]').count()).toBe(1);
    await page.getByTestId("topbar-redaction-btn").click();

    // Verify Ctrl+K CommandPaletteOS opens cleanly
    await page.getByTestId("topbar-cmd-os-btn").click();
    await page.waitForSelector('[data-testid="command-palette-os"]');
    await page.keyboard.press("Escape");

    // Verify offline resilience
    await context.setOffline(true);
    await page.waitForTimeout(250);
    expect((await page.locator("body").innerText()).length).toBeGreaterThan(0);
    await context.setOffline(false);
  });
});

test.describe("CAELUS NEON — Phase B (Live CARBON 127.0.0.1:8787 Handshake)", () => {
  test("verifies live CARBON /api/health, /mcp JSON-RPC 2.0, and WebSocket /api/stream", async ({
    page,
    request,
  }) => {
    const requireLive = process.env.CAELUS_REQUIRE_LIVE_CARBON === "1";
    let healthRes;
    try {
      healthRes = await request.get("http://127.0.0.1:8787/api/health", { timeout: 2000 });
    } catch {
      if (requireLive) {
        throw new Error(
          "CAELUS_REQUIRE_LIVE_CARBON=1 set, but http://127.0.0.1:8787/api/health is unreachable."
        );
      }
      test.skip(true, "CARBON daemon still building; Phase B skipped in OfflineFirst mode.");
      return;
    }

    expect(healthRes.ok()).toBeTruthy();
    const health = await healthRes.json();
    expect(health.status).toBe("OK");

    let sessionToken = (process.env.CAELUS_SESSION_TOKEN || "").trim();
    if (!sessionToken) {
      const tokenPath = path.resolve(process.cwd(), "data", "daemon_session.token");
      if (fs.existsSync(tokenPath)) {
        sessionToken = fs.readFileSync(tokenPath, "utf8").trim();
      }
    }
    const authHeaders: Record<string, string> = sessionToken
      ? { Authorization: `Bearer ${sessionToken}` }
      : {};

    const mcpRes = await request.post("http://127.0.0.1:8787/mcp", {
      headers: authHeaders,
      data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
    expect(mcpRes.ok()).toBeTruthy();
    const mcpJson = await mcpRes.json();
    expect(Array.isArray(mcpJson?.result?.tools)).toBeTruthy();
    expect(mcpJson.result.tools.length).toBeGreaterThanOrEqual(3);

    // Live browser handshake: verify TopTelemetryBar shows 127.0.0.1:8787 & WebSocket /api/stream opens
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const statusText = await page.getByTestId("topbar-daemon-status-btn").innerText();
    expect(statusText).toContain("127.0.0.1:8787");

    const wsUrl = sessionToken
      ? `ws://127.0.0.1:8787/api/stream?token=${encodeURIComponent(sessionToken)}`
      : "ws://127.0.0.1:8787/api/stream";
    const wsOpened = await page.evaluate(
      (targetWsUrl) =>
        new Promise<boolean>((resolve) => {
          const ws = new WebSocket(targetWsUrl);
          const timer = window.setTimeout(() => {
            ws.close();
            resolve(false);
          }, 2500);
          ws.addEventListener("open", () => {
            window.clearTimeout(timer);
            ws.close();
            resolve(true);
          });
          ws.addEventListener("error", () => {
            window.clearTimeout(timer);
            resolve(false);
          });
        }),
      wsUrl
    );
    expect(wsOpened).toBe(true);
  });
});
