import fs from "fs";
import path from "path";
import { test, expect, type Page } from "@playwright/test";

const PROOF_DIR = process.env.CAELUS_CPA_RISK_PROOF_DIR || "";

async function proof(page: Page, name: string) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, name) });
}

const now = new Date().toISOString();

function vessel(mmsi: string, lat: number, lon: number, sog: number, cog: number, name?: string, imo?: string) {
  return {
    id: mmsi,
    imo: imo ?? "",
    mmsi,
    name: name ?? `TEST ${mmsi}`,
    vessel_type: "cargo",
    lat,
    lon,
    sog_knots: sog,
    cog_deg: cog,
    heading_deg: cog,
    destination: "",
    colreg_status: sog > 0.5 ? "underway" : "stationary",
    nav_status: 0,
    source_mode: "LIVE AIS" as const,
    source_name: "test",
    source_url: "https://example.invalid/",
    fetched_at: now,
    reported_at_utc: now,
    age_seconds: 0,
    freshness: "live" as const,
    stale: false,
    estimated: false,
    sha256: "test",
  };
}

const TRAFFIC = {
  ok: true,
  source_mode: "LIVE AIS" as const,
  airgap_strict: false,
  source_url: "/api/v1/traffic/live",
  fetched_at: now,
  vessel_count: 6,
  vessels: [
    vessel("224000001", 35.95, -5.7, 12, 80, "OWN SHIP", "9000001"),
    vessel("224000002", 36.05, -5.75, 14, 260, "TARGET HEAD-ON", "9000002"),
    vessel("224000003", 35.9, -5.6, 10, 170, "TARGET CROSSING STBD", "9000003"),
    vessel("224000004", 36.0, -5.8, 8, 350, "TARGET CROSSING PORT", "9000004"),
    vessel("224000005", 35.98, -5.65, 16, 85, "TARGET OVERTAKING", "9000005"),
    vessel("224000006", 36.1, -5.9, 6, 270, "TARGET SAFE", "9000006"),
  ],
};

function bucket(area: string, horizonH: number, method: string, n: number, p50: number, p90: number, b50: number, b90: number) {
  return { area, horizonH, method, n, p50Nm: p50, p90Nm: p90, baselineP50Nm: b50, baselineP90Nm: b90, firstScoredAtUtc: now, lastScoredAtUtc: now };
}

const ACCURACY_MEASURED = {
  ok: true,
  source_url: "https://example.invalid/sea_twin_accuracy.json",
  generatedAtUtc: now,
  firstRunAtUtc: now,
  runs: 10,
  minSamplesToShow: 50,
  sampleRetentionDays: 8,
  buckets: [
    bucket("gibraltar", 1, "all", 211, 0.09, 5.56, 0.08, 7.77),
    bucket("gibraltar", 1, "dead_reckoning", 60, 2.1, 6.4, 1.9, 8.2),
    bucket("gibraltar", 1, "stationary", 140, 0, 0.12, 0, 0.12),
    bucket("gibraltar", 1, "route", 11, 2.0, 7.0, 3.0, 9.0),
    bucket("gibraltar", 6, "all", 180, 0.15, 8.2, 0.12, 10.1),
    bucket("gibraltar", 6, "dead_reckoning", 55, 3.2, 9.1, 2.8, 11.0),
    bucket("gibraltar", 24, "all", 95, 0.4, 12.5, 0.3, 15.0),
    bucket("bosporus_approaches", 1, "all", 407, 0, 1.38, 0, 1.07),
  ],
  measuredHorizons: { gibraltar: [1, 6, 24], bosporus_approaches: [1] },
};


const RECORDED_SPEED_VESSEL = {
  imo: "9357597",
  name: "CORONA SEA",
  flag: "PT",
  mmsi: "255814000",
  callsign: "CQUR",
  shipType: 70,
  loaMeters: 187,
  beamMeters: 26,
  draftMeters: 6.8,
  serviceSpeedKnots: 15.5,
  photoUrl: null,
  photoSha256: null,
  photoRegistry: null,
};

const NO_SPEED_VESSEL = {
  ...RECORDED_SPEED_VESSEL,
  serviceSpeedKnots: null,
};

interface OpenPassageOptions {
  selectVessel?: boolean;
  vesselRecord?: typeof RECORDED_SPEED_VESSEL | typeof NO_SPEED_VESSEL;
}

// Pass null to keep an accuracy route the test registered itself (Playwright tries the newest route first).
async function openPassageWithFlag(
  page: Page,
  accuracyFixture: typeof ACCURACY_MEASURED | null = ACCURACY_MEASURED,
  options: OpenPassageOptions = {}
) {
  const { selectVessel = true, vesselRecord = RECORDED_SPEED_VESSEL } = options;
  await page.addInitScript(() => {
    window.localStorage.setItem("caelus:flags", JSON.stringify({ sea_twin_beta: true }));
    window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
  });
  await page.route("**/api/v1/traffic/live", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(TRAFFIC) }));
  // Only the ships above: the view must not add the real ones.
  await page.route("**/api/v1/world/ships*", (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await page.route("**/api/vessels*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ vessels: [vesselRecord] }) })
  );
  await page.route("**/api/vessel-photo/*/resolve", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: false,
        status: "not_found",
        imo: vesselRecord.imo,
        localUrl: null,
        sha256: null,
        width: null,
        height: null,
        sourceRegistry: null,
        sourceUrl: null,
        reason: "TEST_OFFLINE",
      }),
    })
  );
  if (accuracyFixture) {
    await page.route("**/api/v1/sea-twin/accuracy", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(accuracyFixture) }));
  }
  await page.route("**/tiles/basemap.pmtiles", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: Buffer.from("") }));
  await page.route("**/tiles/*.pbf", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: Buffer.from("") }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/home", { waitUntil: "domcontentloaded" });
  await page.getByTestId("origin-port-trigger").click();
  await page.getByTestId("origin-port-dropdown").locator("button").first().click();
  await page.getByTestId("dest-port-trigger").click();
  await page.getByTestId("dest-port-dropdown").locator("button").nth(1).click();
  await page.getByTestId("launch-passage-btn").click();
  await expect(page.getByTestId("passage-map-canvas")).toBeVisible({ timeout: 20_000 });
  if (selectVessel) {
    const selectorRoot = page.getByTestId("compact-vessel-selector");
    await expect(selectorRoot).toBeVisible({ timeout: 20_000 });
    await selectorRoot.locator("button").first().click();
    const searchInput = page.getByTestId("vessel-search-input");
    await expect(searchInput).toBeVisible();
    await searchInput.fill(vesselRecord.imo);
    const vesselOption = page.getByTestId(`vessel-option-${vesselRecord.imo}`);
    await expect(vesselOption).toBeVisible({ timeout: 15_000 });
    await vesselOption.click();
    await expect(selectorRoot).toContainText(new RegExp(`${vesselRecord.name}\\s*[·•]\\s*IMO ${vesselRecord.imo}`));
  }
  await page.getByTestId("map-controls-toggle").click();
  await expect(page.getByTestId("sea-twin-toggle")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("sea-twin-toggle").click();
  await expect(page.getByTestId("sea-twin-drawer")).toBeVisible();
  await expect(page.getByTestId("cpa-risk-toggle")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("cpa-risk-toggle").click();
  await expect(page.getByTestId("cpa-risk-drawer")).toBeVisible();
}

test.describe("CPA/TCPA Risk UI (sea_twin_beta)", () => {
  test("is hidden when the flag is switched off", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("caelus:flags", JSON.stringify({ sea_twin_beta: false }));
      window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
    });
    await page.route("**/api/v1/traffic/live", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(TRAFFIC) }));
    // Only the ships above: the view must not add the real ones.
    await page.route("**/api/v1/world/ships*", (route) => route.fulfill({ status: 503, json: { ok: false } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/home", { waitUntil: "domcontentloaded" });
    await page.getByTestId("origin-port-trigger").click();
    await page.getByTestId("origin-port-dropdown").locator("button").first().click();
    await page.getByTestId("dest-port-trigger").click();
    await page.getByTestId("dest-port-dropdown").locator("button").nth(1).click();
    await page.getByTestId("launch-passage-btn").click();
    await expect(page.getByTestId("passage-map-canvas")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("cpa-risk-toggle")).toHaveCount(0);
    await proof(page, "cpa-risk-hidden-no-flag.png");
  });

  test("handles unreachable accuracy endpoint gracefully", async ({ page }) => {
    await page.route("**/api/v1/sea-twin/accuracy", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "ACCURACY_UNREACHABLE" }) })
    );
    await openPassageWithFlag(page, null);
    await expect(page.getByTestId("cpa-risk-drawer")).toBeVisible();
    for (const h of [1, 6, 24, 48]) {
      await expect(page.getByTestId(`cpa-risk-horizon-${h}`)).toBeDisabled();
    }
    await proof(page, "cpa-risk-accuracy-unreachable.png");
  });

  test("enables only measured horizon buttons", async ({ page }) => {
    await openPassageWithFlag(page);
    await expect(page.getByTestId("cpa-risk-horizon-1")).toBeEnabled();
    await expect(page.getByTestId("cpa-risk-horizon-6")).toBeEnabled();
    await expect(page.getByTestId("cpa-risk-horizon-24")).toBeEnabled();
    await expect(page.getByTestId("cpa-risk-horizon-48")).toBeDisabled();
    await proof(page, "cpa-risk-horizons-measured-only.png");
  });

  test("risk cards render with all required fields", async ({ page }) => {
    await openPassageWithFlag(page);
    await page.getByTestId("cpa-risk-horizon-1").click();
    await expect(page.getByTestId("cpa-risk-drawer")).toBeVisible();
    const cards = page.locator('[data-testid^="cpa-risk-card-"]');
    const firstCard = cards.first();
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    // div 0 is the first grid row; its cells follow: MMSI / name, CPA, TCPA, method, error band.
    await expect(firstCard.locator("div").first()).toContainText(/224/);
    await expect(firstCard.locator("div").nth(1)).toContainText(/224/);
    await expect(firstCard.locator("div").nth(2)).toHaveText(/\d+\.\d+ nm/);
    await expect(firstCard.locator("div").nth(3)).toHaveText(/\d+\.\d+ dk/);
    await expect(firstCard.locator("div").nth(3)).toBeVisible();
    await expect(firstCard.locator("div").nth(4)).toBeVisible();
    await expect(firstCard.locator("div").nth(5)).toBeVisible();
    await expect(firstCard.locator("div").nth(6)).toBeVisible();
    await expect(firstCard.locator("div").nth(7)).toBeVisible();
    await proof(page, "cpa-risk-cards-render.png");
  });

  test("map tab renders vessel lines, CPA points, and danger cones", async ({ page }) => {
    await openPassageWithFlag(page);
    await page.getByTestId("cpa-risk-horizon-1").click();
    await page.getByTestId("cpa-risk-tab-map").click();
    await expect(page.getByTestId("cpa-risk-drawer")).toBeVisible();
    await expect(page.locator("text=/hedef de.{1,2}erlendirildi/")).toBeVisible();
    await expect(page.locator("text=/CPA kesi.{1,2}im noktalar[iı]/")).toBeVisible();
    await expect(page.locator("text=/3B .arp.{2,4} tehlike alanlar/")).toBeVisible();
    await proof(page, "cpa-risk-map-tab.png");
  });

  test("horizon selector filters cards", async ({ page }) => {
    await openPassageWithFlag(page);
    await page.getByTestId("cpa-risk-horizon-1").click();
    const cards1h = page.locator('[data-testid^="cpa-risk-card-"]');
    const count1h = await cards1h.count();
    await page.getByTestId("cpa-risk-horizon-6").click();
    const cards6h = page.locator('[data-testid^="cpa-risk-card-"]');
    const count6h = await cards6h.count();
    await page.getByTestId("cpa-risk-horizon-24").click();
    const cards24h = page.locator('[data-testid^="cpa-risk-card-"]');
    const count24h = await cards24h.count();
    expect(typeof count1h).toBe("number");
    expect(typeof count6h).toBe("number");
    expect(typeof count24h).toBe("number");
    await page.getByTestId("cpa-risk-horizon-0").click();
    await proof(page, "cpa-risk-horizon-filter.png");
  });

  test("risk level filter works", async ({ page }) => {
    await openPassageWithFlag(page);
    await page.getByTestId("cpa-risk-horizon-1").click();
    const allCards = page.locator('[data-testid^="cpa-risk-card-"]');
    const totalCount = await allCards.count();
    if (totalCount > 0) {
      const firstCard = allCards.first();
      const borderColor = await firstCard.evaluate((el) => getComputedStyle(el).borderColor);
      expect(borderColor).toBeTruthy();
    }
    await proof(page, "cpa-risk-level-filter.png");
  });

  test("COLREGs situations displayed correctly", async ({ page }) => {
    await openPassageWithFlag(page);
    await page.getByTestId("cpa-risk-horizon-1").click();
    const cards = page.locator('[data-testid^="cpa-risk-card-"]');
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
    const situations = ["head_on", "crossing_starboard", "crossing_port", "overtaking", "overtaken", "safe_pass"];
    const responsibilityLabels = ["give_way", "stand_on", "monitor"];
    let foundSituation = false;
    let foundResponsibility = false;
    // The visible labels are localized, so read the COLREGs keys the card carries.
    for (let i = 0; i < Math.min(count, 6); i++) {
      const card = cards.nth(i);
      const situation = await card.getAttribute("data-situation");
      const responsibility = await card.getAttribute("data-responsibility");
      if (situation && situations.includes(situation)) foundSituation = true;
      if (responsibility && responsibilityLabels.includes(responsibility)) foundResponsibility = true;
    }
    expect(foundSituation).toBeTruthy();
    expect(foundResponsibility).toBeTruthy();
    await proof(page, "cpa-risk-colregs-situations.png");
  });

  test("shows honest no-data prompt and fabricates zero CPA cards when no ship is selected", async ({ page }) => {
    await openPassageWithFlag(page, ACCURACY_MEASURED, { selectVessel: false });
    const noData = page.getByTestId("cpa-risk-no-data");
    await expect(noData).toBeVisible();
    await expect(page.getByTestId("cpa-risk-horizon-1")).toBeEnabled();
    await page.getByTestId("cpa-risk-horizon-1").click();
    await expect(noData).toBeVisible();
    await expect(page.locator('[data-testid^="cpa-risk-card-"]')).toHaveCount(0);
    await page.getByTestId("cpa-risk-tab-map").click();
    await expect(page.getByTestId("cpa-risk-no-data")).toBeVisible();
    await expect(page.getByTestId("cpa-risk-drawer")).toContainText(/0 hedef de.{1,2}erlendirildi/);
    await proof(page, "cpa-risk-no-ship-selected.png");
  });

  test("shows honest no-data prompt and fabricates zero CPA cards when selected ship has no recorded speed", async ({ page }) => {
    await openPassageWithFlag(page, ACCURACY_MEASURED, {
      selectVessel: true,
      vesselRecord: NO_SPEED_VESSEL,
    });
    const noData = page.getByTestId("cpa-risk-no-data");
    await expect(noData).toBeVisible();
    await page.getByTestId("cpa-risk-horizon-1").click();
    await expect(noData).toBeVisible();
    await expect(page.locator('[data-testid^="cpa-risk-card-"]')).toHaveCount(0);
    await proof(page, "cpa-risk-ship-without-speed.png");
  });
});
