/** A small edition of the gazette for the browser tests. */
export function buildGazetteFixture() {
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
