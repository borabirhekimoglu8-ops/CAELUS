import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { serveNightLightTiles } from "./nightLightsTiles";
import { useOldFrame } from "./oldFrame";

test.beforeEach(useOldFrame);

const FORBIDDEN_V6_PHRASES = [
  "komuta alanı",
  "egemen komuta",
  "egemen platform",
  "yeni nesil",
  "operasyon resmi",
  "taktik",
  "asistan",
  "devrimsel",
  "sinerji",
];

const TURKISH_ONLY_CHAR_RE = /[ğĞşŞıİ]/;

function assertNoTurkishLeakInEnglish(text: string, label: string): void {
  expect(
    TURKISH_ONLY_CHAR_RE.test(text),
    `Unexpected Turkish character leaked in English ${label}: ${text.match(/.{0,30}[ğĞşŞıİ].{0,30}/)?.[0] ?? ''}`
  ).toBe(false);
}
function assertNoForbiddenPhrases(text: string, label: string): void {
  const lower = text.toLocaleLowerCase("tr-TR");
  for (const phrase of FORBIDDEN_V6_PHRASES) {
    expect(lower, `Forbidden phrase "${phrase}" found in ${label}`).not.toContain(phrase);
  }
}

test.describe("CAELUS v6 — Complete Live Verification & Visual Proof Gate (1440x900 & 1024x768 Screenshots, 0px Overlap/Clipping, Real Photos, White Corporate Band, MapLibre v5, Fleet Studio, CAELUS Çekirdek, SPARK+Lean4+PQ+SBOM)", () => {
  test("verifies v6 visual layout at 1440x900, 1024x768, 768x1024, 650x800 with 0 text clipping, 0 label overlap, 0 broken photos, 0 static weather, and captures live proof screenshots", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (
          process.env.CAELUS_REQUIRE_LIVE_CARBON !== "1" &&
          (txt.includes("127.0.0.1:8787") || txt.includes("ERR_CONNECTION_REFUSED"))
        ) {
          return;
        }
        consoleErrors.push(txt);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const outDir = path.resolve(process.cwd(), "verify-output");
    fs.mkdirSync(outDir, { recursive: true });

    const viewports = [
      { width: 1440, height: 900, capture: true },
      { width: 1024, height: 768, capture: true },
      { width: 768, height: 1024, capture: false },
      { width: 650, height: 800, capture: false },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/#/passage", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(550);
      // Lower home sections live behind the "All workspaces and verification" disclosure: open it before auditing them
      await page.getByTestId("home-more-toggle").click();
      await page.waitForTimeout(150);

      // 1. Horizontal overflow check + TopTelemetryBar clipping/overlap + Port label-button overlap + Image integrity
      const audit = await page.evaluate(() => {
        const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const header = document.querySelector('[data-testid="neon-top-telemetry-bar"]') as HTMLElement | null;
        const headerRect = header?.getBoundingClientRect() ?? null;

        // Check every visible topbar priority control for zero clipping & inside header bounds
        const topbarSelectors = [
          '[data-testid="header-caelus-logo"]',
          '[data-testid="topbar-vram-fps-pill"]',
          '[data-testid="topbar-freshness-badge"]',
          '[data-testid="topbar-daemon-status-btn"]',
          '[data-testid="topbar-locale-switcher-btn"]',
          '[data-testid="topbar-cmd-os-btn"]',
          '[data-testid="topbar-tools-drawer-btn"]',
        ];
        const clippedTopbar: string[] = [];
        for (const sel of topbarSelectors) {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (!el) continue;
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (el.scrollWidth > el.clientWidth + 2) {
            clippedTopbar.push(`${sel}: scrollWidth(${el.scrollWidth}) > clientWidth(${el.clientWidth})`);
          }
          if (headerRect && (r.right > headerRect.right + 2 || r.left < headerRect.left - 2)) {
            clippedTopbar.push(`${sel}: outside header [${Math.round(r.left)}..${Math.round(r.right)}] vs [${Math.round(headerRect.left)}..${Math.round(headerRect.right)}]`);
          }
        }

        // Check brand vs right cluster overlap
        const brandEl = document.querySelector('[data-testid="header-caelus-logo"]') as HTMLElement | null;
        const rightCluster = document.querySelector(".caelus-topbar-right-cluster") as HTMLElement | null;
        let headerOverlap = false;
        if (brandEl && rightCluster) {
          const br = brandEl.getBoundingClientRect();
          const rr = rightCluster.getBoundingClientRect();
          if (br.right > rr.left + 1) headerOverlap = true;
        }

        // Check origin/dest label vs button overlap (`getBoundingClientRect`)
        const originLabel = document.querySelector('[data-testid="origin-port-label"]')?.getBoundingClientRect();
        const originBtn = document.querySelector('[data-testid="origin-port-trigger"]')?.getBoundingClientRect();
        const destLabel = document.querySelector('[data-testid="dest-port-label"]')?.getBoundingClientRect();
        const destBtn = document.querySelector('[data-testid="dest-port-trigger"]')?.getBoundingClientRect();

        const originOverlapPx =
          originLabel && originBtn ? Math.max(0, originLabel.bottom - originBtn.top) : -1;
        const destOverlapPx =
          destLabel && destBtn ? Math.max(0, destLabel.bottom - destBtn.top) : -1;

        // Check all images loaded cleanly (`naturalWidth > 0`)
        const imgs = Array.from(document.querySelectorAll("img"));
        const brokenImgs = imgs
          .filter((img) => !img.complete || img.naturalWidth === 0)
          .map((img) => img.getAttribute("src") || "(missing)");

        // Check white corporate band background
        const whiteBand = document.querySelector('[data-testid="v6-white-corporate-band"]') as HTMLElement | null;
        const whiteBandBg = whiteBand ? getComputedStyle(whiteBand).backgroundColor : null;

        return {
          docOverflow,
          headerHeight: headerRect ? Math.round(headerRect.height) : 0,
          headerRadius: header ? getComputedStyle(header).borderRadius : null,
          clippedTopbar,
          headerOverlap,
          originOverlapPx,
          destOverlapPx,
          imgCount: imgs.length,
          brokenImgs,
          whiteBandBg,
          canvasCount: document.querySelectorAll("canvas").length,
        };
      });

      expect(audit.docOverflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1);
      expect(audit.headerHeight, `Topbar height at ${vp.width}`).toBe(64);
      expect(audit.headerRadius).toBe("0px");
      expect(audit.clippedTopbar, `Topbar clipping at ${vp.width}x${vp.height}`).toEqual([]);
      expect(audit.headerOverlap, `Topbar brand/right overlap at ${vp.width}x${vp.height}`).toBe(false);
      expect(audit.originOverlapPx, `Origin label overlaps button at ${vp.width}x${vp.height}`).toBe(0);
      expect(audit.destOverlapPx, `Destination label overlaps button at ${vp.width}x${vp.height}`).toBe(0);
      expect(audit.imgCount).toBeGreaterThanOrEqual(6);
      expect(audit.brokenImgs, `Broken images at ${vp.width}x${vp.height}`).toEqual([]);
      expect(audit.whiteBandBg).toBe("rgb(255, 255, 255)");
      expect(audit.canvasCount).toBeLessThanOrEqual(1);

      // Verify ZERO static hardcoded weather (16,6 kn · 21,4 °C · 10,0 NM) & ZERO forbidden phrases
      const bodyText = await page.locator("body").innerText();
      expect(bodyText).not.toContain("16,6 kn");
      expect(bodyText).not.toContain("16.6 kn");
      expect(bodyText).not.toContain("21,4 °C");
      expect(bodyText).not.toContain("21.4 °C");
      expect(bodyText).not.toContain("625 Gemi/Gün");
      expect(bodyText).not.toContain("812 €/ton");
      assertNoForbiddenPhrases(bodyText, `Home v6 (${vp.width}x${vp.height})`);
      assertNoTurkishLeakInEnglish(bodyText, `Home v6 (${vp.width}x${vp.height})`);

      // Verify 15 operational modules grid exists
      expect(await page.locator('[data-testid^="v6-module-card-M"]').count()).toBe(15);

      // Capture visual proof screenshots at 1440x900 and 1024x768
      if (vp.capture) {
        await page.screenshot({ path: path.join(outDir, `v6-home-${vp.width}x${vp.height}.png`) });
        if (vp.width === 1440) {
          // Scroll to white corporate band & capture second proof screenshot
          await page.getByTestId("v6-white-corporate-band").scrollIntoViewIfNeeded();
          await page.waitForTimeout(150);
          await page.screenshot({ path: path.join(outDir, `v6-home-white-1440x900.png`) });
          await page.getByTestId("v6-hero-band").scrollIntoViewIfNeeded();
        }
      }

      // Axe WCAG AA contrast check at 1440x900 & 1024x768
      if (vp.capture) {
        const axeRes = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        expect(axeRes.violations, `Axe violations at ${vp.width}x${vp.height}: ${JSON.stringify(axeRes.violations, null, 2)}`).toEqual([]);
      }
    }

    expect(consoleErrors, `Console errors: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(" | ")}`).toEqual([]);
  });

  test("verifies all 6 live technologies end-to-end: MapLibre v5 + PMTiles + AIS, Fleet Studio Cutaway + OpenUSD, CAELUS Çekirdek 7-Agent, SPARK + Lean 4 + ML-KEM-768 + SBOM", async ({
    page,
    request,
  }) => {
    await serveNightLightTiles(page);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (
          process.env.CAELUS_REQUIRE_LIVE_CARBON !== "1" &&
          (txt.includes("127.0.0.1:8787") || txt.includes("ERR_CONNECTION_REFUSED"))
        ) {
          return;
        }
        consoleErrors.push(txt);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    const failedResponses: string[] = [];
    page.on("response", (res) => {
      if (res.status() >= 400) {
        const head = `${res.status()} ${res.request().method()} ${res.url()}`;
        void res
          .text()
          .then((body) => failedResponses.push(`${head} body=${body.slice(0, 400)}`))
          .catch(() => failedResponses.push(head));
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/passage", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(450);

    // 1. MapLibre v5 + PMTiles + Live AIS Strait Monitoring
    await page.getByTestId("origin-port-trigger").click();
    await page.getByText("Seferihisar / Sigacik (Teos)").click();
    await page.getByTestId("dest-port-trigger").click();
    await page.getByText("Samos (Vathy)").click();
    await page.getByTestId("launch-passage-btn").click();

    await expect(page.getByTestId("map-v5-controls-bar")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("map-projection-toggle-btn")).toBeVisible();
    await expect(page.getByTestId("map-layer-tss-toggle")).toBeVisible();
    await expect(page.getByTestId("map-ais-source-badge")).toBeVisible();
    await expect(page.getByTestId("map-camera-presets-bar")).toBeVisible();
    await expect(page.getByTestId("map-preset-istanbul_strait")).toBeVisible();
    await expect(page.getByTestId("map-preset-canakkale_strait")).toBeVisible();
    await expect(page.getByTestId("map-preset-suez")).toBeVisible();
    await expect(page.getByTestId("map-preset-global")).toBeVisible();

    await page.getByTestId("map-projection-toggle-btn").click();
    await page.getByTestId("map-layer-tss-toggle").click();
    await page.getByTestId("map-preset-istanbul_strait").click();
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
    assertNoForbiddenPhrases(await page.locator("body").innerText(), "MapLibre v5 Passage Stage");

    // 2. WorldMonitor — Return from Passage stage to Home shell and open WorldMonitor
    await page.getByTestId("header-caelus-logo").click();
    await expect(page.getByTestId("primary-rail-worldmonitor")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("primary-rail-worldmonitor").click();
    // The Straits page keeps the operator records (WorldMonitorTab) in a collapsible section.
    await expect(page.getByTestId("straits-view")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("straits-operator-details").locator("summary").click();
    await expect(page.getByTestId("worldmonitor-tab")).toBeVisible({ timeout: 10_000 });
    const wmText = await page.getByTestId("worldmonitor-tab").innerText();
    expect(wmText).not.toContain("625 Gemi/Gün");
    expect(wmText).not.toContain("812 €/ton");
    assertNoForbiddenPhrases(wmText, "WorldMonitorTab");
    assertNoTurkishLeakInEnglish(wmText, "WorldMonitorTab");

    // 3. Fleet Studio — 4-stage plan (company account -> IMO & name), 3D Cutaway Anatomy & Real OpenUSD (.USDA/.USDZ)
    // Since #50 the first stage is a company account, which needs the D1 database that the preview server
    // lacks, so a visitor with no session sees the sign-in form. They can still open the IMO stage
    // themselves, and the photo-free path is the parametric forge.
    await page.getByTestId("primary-rail-fleet").click();
    await expect(page.getByTestId("fleet-studio-view")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("fleet-stage-card-1")).toHaveAttribute("data-status", "active");
    await expect(page.getByTestId("company-auth")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("fleet-imo-search-bar")).toBeHidden();
    await page.getByTestId("fleet-stage-card-2").locator(".fleet-wp-head").click();

    await expect(page.getByTestId("fleet-imo-search-bar")).toBeVisible();
    await page.getByTestId("fleet-vessel-name-input").fill("M/V AEGEAN ARROW");
    await page.getByTestId("fleet-imo-input").fill("9074729");
    await expect(page.getByTestId("fleet-imo-mod10-badge")).toHaveAttribute("data-valid", "true");
    await expect(page.getByTestId("fleet-stage-card-2")).toHaveAttribute("data-status", "done");

    // The size is asked for, never assumed.
    await page.getByTestId("fleet-loa-input").fill("42");
    await page.getByTestId("fleet-beam-input").fill("11.2");
    await page.getByTestId("fleet-draft-input").fill("2.1");
    await page.getByTestId("fleet-btn-parametric-fallback").click();
    await expect(page.getByTestId("fleet-forge-status-line")).toBeAttached({ timeout: 15_000 });
    await expect(page.getByTestId("studio-btn-cutaway-anatomy")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("studio-btn-cutaway-anatomy").click();
    await expect(page.getByTestId("studio-cutaway-active-banner")).toBeVisible();
    await page.getByTestId("studio-btn-wireframe").click();
    await page.getByTestId("studio-btn-deck-lights").click();

    await expect(page.getByTestId("studio-btn-inspect-usda")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("studio-btn-inspect-usda").click();
    await expect(page.getByTestId("studio-usda-inspector-modal")).toBeVisible();
    const usdaCode = await page.getByTestId("studio-usda-source-code").innerText();
    expect(usdaCode).toContain("#usda 1.0");
    await page.getByTestId("studio-btn-close-usda-modal").click();
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
    assertNoForbiddenPhrases(await page.locator("body").innerText(), "Fleet Studio 3D + OpenUSD");

    // 4. CAELUS Çekirdek — Central Brain & agent matrix
    await page.getByTestId("primary-rail-assistant").click();
    await expect(page.getByTestId("voice-assistant-panel")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("caelus-core-brain-status")).toBeVisible();
    await expect(page.getByTestId("caelus-core-metrics-bar")).toBeVisible();
    await expect(page.getByTestId("caelus-core-agents-matrix")).toBeVisible();
    const coreText = await page.getByTestId("voice-assistant-panel").innerText();
    expect(coreText).toContain("CAELUS Core");
    assertNoTurkishLeakInEnglish(coreText, "CAELUS Core Panel");
    // Prompt 19: agents that never ran are folded under "Not run yet"; open it so every agent is reachable.
    const neverRun = page.getByTestId("core-agents-never-run");
    if (await neverRun.count()) await neverRun.locator("summary").click();
    for (const agentId of [
      "caelus-vessel-harvester",
      "caelus-traffic-agent",
      "caelus-web-research-agent",
      "caelus-spark-verifier",
      "caelus-port-docs-agent",
      "caelus-finance-class-agent",
      "caelus-vault-voice-agent",
    ]) {
      await expect(page.getByTestId(`core-agent-chip-${agentId}`)).toBeVisible();
    }
    assertNoForbiddenPhrases(coreText, "CAELUS Çekirdek Panel");

    // 5. Local Vault & System Security Audit Panel (Ada SPARK + Lean 4 + Ed25519/ML-KEM-768 + CycloneDX 1.5 SBOM)
    await page.getByTestId("primary-rail-local_vault").click();
    await expect(page.getByTestId("system-security-audit-panel")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("security-spark-lean4-section")).toBeVisible();
    await expect(page.getByTestId("security-pqc-crypto-section")).toBeVisible();
    await expect(page.getByTestId("security-sbom-section")).toBeVisible();
    await expect(page.getByTestId("security-sbom-gpl-badge")).toContainText("0");

    await page.getByTestId("security-btn-run-crypto-selftest").click();
    await expect(page.getByTestId("security-crypto-selftest-result")).toBeVisible({ timeout: 10_000 });
    const selfTestText = await page.getByTestId("security-crypto-selftest-result").innerText();
    expect(selfTestText).toContain("ML-KEM-768");

    assertNoForbiddenPhrases(await page.locator("body").innerText(), "Local Vault & Security Audit");
    assertNoTurkishLeakInEnglish(await page.locator("body").innerText(), "Local Vault & Security Audit");

    const vaultAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(vaultAxe.violations, JSON.stringify(vaultAxe.violations, null, 2)).toEqual([]);

    // 6. Verify ALL v6 JSON endpoints return real JSON with zero text/html fallback
    const v6Endpoints = [
      "/api/v1/feeds/status",
      "/api/v1/traffic/live",
      "/api/v1/traffic/straits",
      "/api/v1/invariants",
      "/api/v1/vault/crypto-status",
      "/api/v1/security/sbom",
      "/api/v1/core/agents",
    ];
    for (const ep of v6Endpoints) {
      const res = await request.get(ep);
      expect(res.status(), `v6 endpoint ${ep}`).toBe(200);
      const ct = res.headers()["content-type"] || "";
      expect(ct, `HTML fallback leaked on ${ep}`).not.toContain("text/html");
      expect(ct, `Non-JSON content-type on ${ep}`).toContain("json");
    }

    const sbomRes = await request.get("/api/v1/security/sbom");
    const sbomJson = await sbomRes.json();
    expect(sbomJson.bomFormat).toBe("CycloneDX");
    expect(sbomJson.specVersion).toBe("1.5");
    expect(sbomJson.rfc4122_valid).toBe(true);
    expect(sbomJson.ed25519_verified).toBe(true);
    expect(sbomJson.gpl_agpl_count).toBe(0);

    expect(consoleErrors, `Console errors: ${consoleErrors.join(" | ")} || HTTP failures: ${failedResponses.join(" ; ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(" | ")}`).toEqual([]);
  });
});
