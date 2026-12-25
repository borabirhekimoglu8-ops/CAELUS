import { expect, test, type Page } from "@playwright/test";

/** Live ships of the sea in view, anywhere in the world (`/api/v1/world/ships`). */

const now = new Date().toISOString();

const ship = (i: number, lat: number, lon: number) => ({
  mmsi: String(563000000 + i), imo: null, name: `VIEW SHIP ${i}`, lat, lon, sog_kn: 9, cog_deg: 80, heading_deg: 80, nav_status: 0,
  ship_type: 70, length_m: null, beam_m: null, draught_m: null, destination: null, reported_utc: now, freshness: "live", source_id: "openwaters",
});

function reply(url: string, withShips: boolean) {
  const [west, south, east, north] = (new URL(url).searchParams.get("bbox") ?? "").split(",").map(Number);
  const ships = withShips ? [ship(Math.abs(Math.round(west * 1000 + south)), (south + north) / 2, (west + east) / 2)] : [];
  return {
    ok: true,
    ships,
    cells: [{ cell: "x", bbox: [west, south, east, north], status: withShips ? "seen" : "no_reports", ship_count: ships.length, truncated: false }],
    sources: [{ id: "openwaters", label: "Open Waters AIS", url: "https://openwaters.io/ais/", licence: "x", observed_utc: now, fetched_utc: now, stale: false, status: "ok", reason: null }],
    fetched_at_utc: now,
  };
}

/** The map's other live feed, kept empty: where the network allows it, real ships would be added. */
const NO_TRAFFIC = { ok: true, source_mode: "LIVE AIS", source_url: "/api/v1/traffic/live", fetched_at: now, vessel_count: 0, vessels: [] };

async function openMap(page: Page, withShips: boolean) {
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.route("**/api/v1/traffic/live**", (route) => route.fulfill({ json: NO_TRAFFIC }));
  await page.route("**/api/v1/world/ships*", (route) => route.fulfill({ json: reply(route.request().url(), withShips) }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/home", { waitUntil: "domcontentloaded" });
  await page.getByTestId("origin-port-trigger").click();
  await page.getByTestId("origin-port-dropdown").locator("button").first().click();
  await page.getByTestId("dest-port-trigger").click();
  await page.getByTestId("dest-port-dropdown").locator("button").nth(1).click();
  await page.getByTestId("launch-passage-btn").click();
  await expect(page.getByTestId("passage-map-canvas")).toBeVisible({ timeout: 20_000 });
}

/** Zooms with the wheel until the view is narrow enough to list ships. */
async function zoomIn(page: Page) {
  const box = await page.getByTestId("passage-map-canvas").boundingBox();
  if (!box) throw new Error("no map");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 6; i += 1) {
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(150);
  }
}

test.describe("Ships of the sea in view", () => {
  test("adds the ships reported where the user looks", async ({ page }) => {
    await openMap(page, true);
    await zoomIn(page);
    await expect.poll(async () => Number(await page.locator("[data-ais-count]").getAttribute("data-ais-count")), { timeout: 20_000 }).toBeGreaterThan(0);
  });

  test("says so when nobody reports ships there", async ({ page }) => {
    await openMap(page, false);
    await zoomIn(page);
    await expect(page.getByTestId("map-view-coverage")).toHaveAttribute("data-coverage", /none|part/, { timeout: 20_000 });
    await expect(page.locator("[data-ais-count]")).toHaveAttribute("data-ais-count", "0");
    await page.screenshot({ path: "test-results/world-ships-none.png" });
  });
});
