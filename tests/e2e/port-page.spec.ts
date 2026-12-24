import fs from "node:fs";
import path from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const SHIPPED_PORT_COUNT = (
  JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "public/data/ports_index.json"), "utf8")) as {
    ports: unknown[];
  }
).ports.length;
const PORT_COUNT_PATTERN = new RegExp(
  String(SHIPPED_PORT_COUNT).replace(/\B(?=(\d{3})+(?!\d))/g, "[.,\\s\\u202f]?")
);

/** The port page on the built app: a port of any country opens by name, and every light is readable. */
test("finds any port of the world by name and reads well in every light", async ({ page }) => {
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await expect(page.getByTestId("port-headline")).toContainText(PORT_COUNT_PATTERN, { timeout: 20_000 });

  // Valparaíso is not among the ports of the short list.
  await page.getByTestId("port-search-input").fill("valparaiso");
  await page.getByTestId("port-search-results").getByRole("button").first().click();
  await expect(page.getByTestId("canonical-port-page")).toHaveAttribute("data-port-unlocode", "CLVAP");
  await expect(page.getByTestId("canonical-port-selector")).toHaveValue("CLVAP");
  await expect(page.getByTestId("port-map")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  expect(await page.locator("canvas").count()).toBe(1);

  // The modules that wait for data are one press away.
  const toggle = page.getByTestId("slot-awaiting-toggle-ports_authorities");
  const waiting = page.locator('[data-testid="module-slot-ports_authorities"] [data-awaiting-data="true"]').first();
  await expect(waiting).toBeHidden();
  await toggle.click();
  await expect(waiting).toBeVisible();

  for (const light of ["day", "dusk", "night"]) {
    // The reader's own switch: it changes every colour at once, with the fades held off.
    await page.getByTestId("topbar-tools-drawer-btn").click();
    await page.getByTestId(`lighting-mode-${light}`).click();
    await page.getByTestId("topbar-tools-drawer-btn").click();
    await expect(page.getByTestId("topbar-lighting-selector")).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-lighting", light);
    await expect(page.locator("html")).not.toHaveAttribute("data-lighting-switching", /.*/);
    const axe = await new AxeBuilder({ page }).include('[data-testid="operational-view-ports-authorities"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${light} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
});

test("fits a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await page.getByTestId("canonical-port-selector").selectOption("SGSIN");
  await expect(page.getByTestId("port-entry-req-card")).not.toHaveAttribute("open", /.*/);
  await page.getByTestId("port-entry-req-card").locator("summary").click();
  await expect(page.getByTestId("port-entry-req-card")).toHaveAttribute("open", /.*/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("lists the small agencies around a port and shows one on the map", async ({ page }) => {
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await page.getByTestId("port-search-input").fill("TRMER");
  await page.getByTestId("port-search-results").getByRole("button").first().click();
  const card = page.getByTestId("port-agents-card");
  await expect(card.getByTestId("agent-row").nth(5)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("agent-search").fill("klc gemi");
  await expect(card.getByTestId("agent-row")).toHaveCount(1);
  await card.getByTestId("agent-row").getByRole("button").click();
  await expect(page.getByTestId("port-agent-line")).toContainText("KLC");
  await card.getByTestId("agent-view-records").click();
  await expect(card.getByTestId("agent-row")).toHaveCount(0);
});

test("shows the nearest agents of the smallest pier, found by its name from anywhere", async ({ page }) => {
  await page.addInitScript(() => window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1"));
  await page.goto("/#/agencies");
  await page.getByTestId("port-search-input").fill("port bozburun");
  await page.getByTestId("place-result").first().click();
  const card = page.getByTestId("port-place-card");
  await expect(card).toContainText("Bozburun", { timeout: 20_000 });
  await expect(card.getByTestId("place-agent").first()).toBeVisible();
  await expect(page.getByTestId("canonical-port-page")).toHaveAttribute("data-port-unlocode", /^TR/);
  await expect(page.getByTestId("port-coast-card").getByTestId("coast-row").first()).toBeVisible();
  await card.getByRole("button").click();
  await expect(card).toHaveCount(0);
});
