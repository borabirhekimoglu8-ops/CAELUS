import { test, expect } from "@playwright/test";

const TURKISH_ONLY_CHAR_RE = /[ğĞşŞıİ]/;

function buildStraitFixture(queueCount: number, transitCount: number) {
  const nowIso = new Date().toISOString();
  return {
    ok: true,
    fetched_at: nowIso,
    sha256: "e2e-fixture-strait-sha256",
    coverage_note: "Deterministic E2E strait fixture",
    straits: [
      {
        id: "istanbul",
        name: "İstanbul Boğazı",
        treaty: "Montrö 1936",
        coverage: "strait",
        forward_label: "Karadeniz yönü",
        backward_label: "Marmara yönü",
        transit_forward: Math.max(1, transitCount - 1),
        transit_backward: 1,
        in_transit: transitCount,
        queue_total: queueCount,
        risk_level: "high",
        risk_reasons: ["Demirleme kuyruğu yüksek"],
        pilotage_mandatory: true,
        min_width_nm: 0.38,
        min_depth_m: 30,
        avg_transit_sog_knots: 9.4,
        largest_loa_m: 229,
        deepest_draught_m: 12.1,
        newest_report_age_s: 12,
        declared_bound: [],
        declared_bound_total: 0,
        region_bbox: [40.8, 28.7, 41.4, 29.4],
        centerline: [
          [41.0, 29.0],
          [41.12, 29.07],
          [41.23, 29.13],
        ],
        anchorages: [
          {
            id: "ahirkapi",
            label: "Ahırkapı (Güney)",
            center: [40.98, 28.98],
            radius_nm: 2.2,
            waiting: queueCount,
          },
        ],
        weather: {
          wind_kn: 32,
          wind_dir_deg: 25,
          wave_height_m: 2.7,
          visibility_m: 900,
          current_kn: 2.4,
          sea_temp_c: 14.2,
        },
      },
      {
        id: "canakkale",
        name: "Çanakkale Boğazı",
        treaty: "Montrö 1936",
        coverage: "strait",
        forward_label: "Marmara yönü",
        backward_label: "Ege yönü",
        transit_forward: 2,
        transit_backward: 1,
        in_transit: 3,
        queue_total: 42,
        risk_level: "elevated",
        risk_reasons: ["Kuyruk eşiğinde"],
        pilotage_mandatory: true,
        min_width_nm: 0.65,
        min_depth_m: 50,
        avg_transit_sog_knots: 10.2,
        largest_loa_m: 195,
        deepest_draught_m: 10.4,
        newest_report_age_s: 18,
        declared_bound: [],
        declared_bound_total: 0,
        region_bbox: [39.9, 26.0, 40.5, 26.8],
        centerline: [
          [40.0, 26.18],
          [40.15, 26.4],
          [40.4, 26.68],
        ],
        anchorages: [
          {
            id: "bozcaada",
            label: "Bozcaada (Güney)",
            center: [39.95, 26.05],
            radius_nm: 2.5,
            waiting: 42,
          },
        ],
        weather: {
          wind_kn: 23,
          wind_dir_deg: 40,
          wave_height_m: 1.5,
          visibility_m: 4500,
          current_kn: 1.6,
          sea_temp_c: 15.1,
        },
      },
    ],
    vessels: [
      {
        mmsi: "271000901",
        name: "M/V MARMARA STAR",
        strait_id: "istanbul",
        role: "transit_forward",
        category: "Cargo",
        lat: 41.12,
        lon: 29.07,
        sog_knots: 9.8,
        cog_deg: 28,
        heading_deg: 28,
        length_m: 180,
        draught_m: 9.2,
        destination: "TRIST",
        eta: "14:30",
        flag: "TR",
        age_s: 8,
      },
      {
        mmsi: "271000902",
        name: "M/T BOSPHORUS ONE",
        strait_id: "istanbul",
        role: "anchored_queue",
        category: "Tanker",
        lat: 40.98,
        lon: 28.98,
        sog_knots: 0.1,
        cog_deg: 110,
        heading_deg: 110,
        length_m: 229,
        draught_m: 12.1,
        destination: "TRIST ANCH",
        eta: "16:00",
        flag: "MT",
        age_s: 15,
      },
    ],
  };
}

function buildGazetteFixture() {
  const nowIso = new Date().toISOString();
  return {
    ok: true,
    fetched_at: nowIso,
    sha256: "e2e-fixture-gazette-sha256",
    sources: [],
    edition: {
      date_iso: nowIso.slice(0, 10),
      date_tr: nowIso.slice(0, 10),
      weekday_tr: "Pazartesi",
      issue_no: 20261214,
    },
    counts: { mevzuat: 1, piyasa: 1, bogaz: 0, sosyal: 0, sektor: 0 },
    fx: {
      base: "EUR",
      date: nowIso.slice(0, 10),
      source_url: "https://api.frankfurter.app/latest",
      pairs: [
        { code: "USD", rate: 1.0842, prev: 1.083, change_pct: 0.12 },
        { code: "TRY", rate: 37.85, prev: 37.88, change_pct: -0.08 },
      ],
    },
    items: [
      {
        id: "gz-1",
        section: "piyasa",
        kind: "market",
        lang: "en",
        source_id: "maritime-wire",
        image: null,
        score: 90,
        also_in: [],
        title: "Black Sea dry bulk freight holds steady amid winter transit queues",
        summary: "Handysize charter rates held stable while Bosphorus anchorage wait times increased.",
        source: "Maritime Wire",
        url: "https://example.com/gz-1",
        published_at: nowIso,
        age_minutes: 18,
        flags: [],
      },
      {
        id: "gz-2",
        section: "mevzuat",
        kind: "regulation",
        lang: "en",
        source_id: "imo-circular",
        image: null,
        score: 85,
        also_in: [],
        title: "IMO winter visibility guidance for narrow straits",
        summary: "Updated bridge resource reminders for fog and strong surface currents.",
        source: "IMO Circular",
        url: "https://example.com/gz-2",
        published_at: nowIso,
        age_minutes: 45,
        flags: ["resmî"],
      },
    ],
  };
}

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
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await page.getByTestId("home-more-toggle").click();
    await expect(page.getByTestId("v6-domain-stat-worldmonitor")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("v6-domain-stat-market_watch")).toBeVisible({ timeout: 10_000 });
    const homeEnText = await page.locator("body").innerText();
    expect(
      TURKISH_ONLY_CHAR_RE.test(homeEnText),
      `Turkish leak in EN Home: ${homeEnText.match(/.{0,24}[ğĞşŞıİ].{0,24}/)?.[0] ?? ""}`
    ).toBe(false);

    // 2. Switch Day / Dusk / Night via Tools tray & verify persistence + #63 B&W preservation
    await page.getByTestId("topbar-tools-drawer-btn").click();
    await expect(page.getByTestId("topbar-lighting-selector")).toBeVisible();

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

    // Cycle all 4 locales and verify risk text badge updates in every language
    const seenLabels = new Set<string>();
    for (let i = 0; i < 4; i += 1) {
      const txt = (await page.getByTestId("straits-chip-risk-istanbul").innerText()).trim();
      seenLabels.add(txt);
      await page.getByTestId("topbar-locale-switcher-btn").click();
      await page.waitForTimeout(150);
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
