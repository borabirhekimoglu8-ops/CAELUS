import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Prompt 25.1: the top-level screens, compared with `main` at 1440 / 1024 / 768 / 390.
 *
 * Live data would make two runs minutes apart differ, so every `/api/*` call answers with the same
 * "no data" reply and the clock is fixed: what is compared is the design (layout, type, colour,
 * empty states), not the day's AIS or weather. Map and 3D canvases are masked for the same reason.
 */
const SCREENS: Array<{ name: string; path: string }> = [
  { name: "home", path: "/#/home" },
  { name: "fleet", path: "/#/fleet" },
  { name: "agencies", path: "/#/agencies" },
  { name: "manifests", path: "/#/manifests" },
  { name: "executive", path: "/#/executive" },
  { name: "worldmonitor", path: "/#/worldmonitor" },
  { name: "market", path: "/#/market" },
  { name: "vault", path: "/#/vault" },
  { name: "assistant", path: "/#/assistant" },
];

const FIXED_TIME = new Date("2026-12-15T09:00:00Z");

async function freezePage(page: Page) {
  await page.clock.setFixedTime(FIXED_TIME);
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "VISUAL_TEST_NO_DATA" }),
    })
  );
  // The app's fonts are `optional`: one that arrives a moment late is not used at all, so the same build
  // was drawn sometimes with its own type and sometimes with the system's. Here the page waits for it.
  await page.route("**/*.css", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/font-display:\s*optional/g, "font-display:block") });
  });
  // First run: no intro scene, Turkish interface, default theme.
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem("caelus:ocean_intro_seen_v1", "1");
      window.localStorage.setItem("caelus.user.locale.v1", "tr");
    } catch {
      // storage unavailable
    }
  });
}

/** Every element in view with its place, colours, type and own words: what a picture shows, as lines that can be compared. */
const outline = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll("body *")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return [];
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.opacity === "0") return [];
      const words = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent?.trim()).filter(Boolean).join(" ").slice(0, 60);
      const name = `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `#${el.getAttribute("data-testid")}` : ""}.${String(el.getAttribute("class") ?? "").slice(0, 40)}`;
      return [`${name} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} ${s.color} on ${s.backgroundColor} ${s.fontWeight} ${s.fontSize} ${s.fontFamily.split(",")[0]} "${words}"`];
    })
  );

/**
 * The run against main writes each screen's outline beside its picture; when the PR's picture differs,
 * the lines that differ go to the log, so the cause can be read without opening the pictures.
 */
async function sayWhatDiffers(page: Page, name: string, info: TestInfo, compare: () => Promise<void>) {
  const dir = process.env.CAELUS_VISUAL_SNAPSHOT_DIR || path.join("audit-artifacts", "visual-baseline");
  const file = path.join(dir, `${name}-${info.project.name}.outline.txt`);
  const now = await outline(page);
  if (info.config.updateSnapshots === "all" || info.config.updateSnapshots === "changed") {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, now.join("\n"));
  }
  try {
    await compare();
  } catch (err) {
    const before = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
    const [was, is] = [new Set(before), new Set(now)];
    const [gone, come] = [before.filter((l) => !is.has(l)), now.filter((l) => !was.has(l))];
    process.stdout.write(`${name} at ${info.project.name}: ${gone.length} lines of main are gone, ${come.length} are new\n${[...gone.slice(0, 30).map((l) => `- ${l}`), ...come.slice(0, 30).map((l) => `+ ${l}`)].join("\n")}\n`);
    throw err;
  }
}

for (const screen of SCREENS) {
  test(`${screen.name} screen looks like main`, async ({ page }, info) => {
    await freezePage(page);
    await page.goto(screen.path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(1200);
    // The speaking sea learns up to 2 s after it appears whether the device has a voice, and then
    // adds a line under the question box. Taken before or after that, one build differs from itself.
    if (screen.name === "home") {
      await expect(page.getByTestId("home-ask")).toBeVisible();
      await page.waitForTimeout(2500);
    }
    await sayWhatDiffers(page, screen.name, info, () =>
      expect(page).toHaveScreenshot(`${screen.name}.png`, {
        fullPage: false,
        mask: [page.locator("canvas"), page.locator("video"), page.locator('[data-visual-mask="true"]')],
      })
    );
  });
}
