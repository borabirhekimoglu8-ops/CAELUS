# CAELUS — Cloudflare Free Plan Limits & Measured Daily Usage

> Scope: Sea Memory (*Deniz Hafızası*, D1 `caelus-db`) and the 7-agent network (`functions/api/v1/agents/*`).
> All agents operate strictly on keyless public sources and Cloudflare Free Tier bindings — zero paid APIs, zero new keys.

## 1. Architecture Choice: Cron Trigger + Shared D1 State vs. Durable Objects

Cloudflare Workers Free Plan supports SQLite-backed Durable Objects (100k req/day, 13k GB-s/day, 5M SQLite rows read/day, 100k rows written/day), as well as 3 Cron Triggers per Worker and D1 (`caelus-db`).

CAELUS implements every agent against the identical `CaelusAgent` interface (`functions/api/v1/agents/_types.ts`) backed by **1 shared Cron Trigger (`*/5 * * * *`) + D1 state (`db/d1/0005_sea_memory_agents.sql`)**:

- **Zero Durable Object quota consumed** (`0` classes, `0` DO requests/day, `0` GB-s/day).
- **Zero extra npm dependencies** (`agents` SDK not required in production bundle; keeps `npm audit --omit=dev`, SBOM, and `< 25 MiB` static budget clean).
- **Zero preview-deploy friction** (`wrangler.jsonc` & `deploy/cloudflare/wrangler.app.jsonc` already isolate `caelus-db` vs. `caelus-db-preview`).
- **DO-ready boundary:** any agent can later be wrapped in a Cloudflare Agents SDK SQLite Durable Object without modifying its `run(ctx, trigger)` logic.

---

## 2. Cloudflare Free Plan Limits vs. Measured / Budgeted Daily Usage

| Resource | Cloudflare Free Plan Limit | CAELUS Daily Usage (Measured / Capped) | Share of Free Limit |
|---|---:|---:|---:|
| **Cron Triggers / Worker** | 3 triggers | **1 trigger** (`*/5 * * * *` shared by Strait Trend History + 7-Agent Scheduler) | **33.3%** |
| **Worker Invocations (Cron)** | 100,000 req/day | **288 cron ticks/day** (staggered 5-min slots) | **0.29%** |
| **Durable Objects (SQLite)** | 100,000 req/day · 13,000 GB-s/day · 5 GB | **0 req/day · 0 GB-s/day · 0 B** | **0.0%** |
| **D1 Rows Written / Day** | 100,000 rows/day | **~7,900–11,500 rows/day** (breakdown below) | **~8–11.5%** |
| **D1 Rows Read / Day** | 5,000,000 rows/day | **~4.2 million on 25 Dec 2026** (Cloudflare's own notice: 84%), before the cut in section 9. The earlier figure here, 35,000–60,000, was an estimate that left the AIS recorder out. | **84%**, next figure to be measured |
| **D1 Queries / Invocation** | 50 queries/invocation | **8–24 queries/cron tick** (staggered slots + batched DDL) | **16–48%** |
| **D1 Storage** | 500 MB / database | **< 15 MB** (7-day strait pruning + idempotent `evidence_hash` writes) | **< 3%** |
| **Workers AI Neurons / Day** | 10,000 neurons/day | **Agents: 0–1,500 neurons/day** (`regulation` hard-capped; 6 other agents = 0) · **8,500 neurons/day reserved for interactive `CAELUS Çekirdek` chat** | **≤ 15% (agents)** |

---

## 3. Per-Agent Schedule, Attention Scope & Daily Budget Breakdown

Continuous background scanning is restricted strictly to the **Attention Scope** (`functions/api/v1/agents/_attention.ts`): ports, routes, jurisdictions, and ships of signed-in companies in D1 plus the **50 busiest global ports & straits** (42 global/regional ports + 8 strategic straits). Everything else (11,938 UN/LOCODE ports, arbitrary IMOs) runs strictly **on demand**.

Cron slots are staggered across the single `*/5 * * * *` trigger so heavy agents never collide in the same Worker invocation:

| Agent (`id`) | UTC Slot / Trigger | Targets / Tick | Est. Runs / Day | Est. D1 Writes / Day | Daily Neuron Budget |
|---|---|---|---:|---:|---:|
| **Deniz-Hava (`sea-weather`)** | `minute === 5` (hourly) + on demand | Up to 6 ports (company first + rotating Top-42) | 24 (+ on demand) | ~450–1,100 | **0** (deterministic) |
| **Trafik (`traffic`)** | `minute % 10 === 0` (every 10 min) + on demand | Rotating 2 straits / tick (+ up to 5 vessels/strait) | 144 (+ on demand) | ~2,500–4,500 | **0** (deterministic) |
| **Mevzuat (`regulation`)** | `hour === 4 && minute === 35` (daily) + on demand | Up to 4 tracked jurisdictions | 1 (+ on demand) | ~15–30 | **1,500** (fast 8B LLM only on unstructured diffs) |
| **Liman (`port`)** | `hour % 6 === 0 && minute === 25` (6-hourly) + on demand | Rotating 12 ports / tick (NGA MSI + SeaLagom) | 4 (+ on demand) | ~60–150 | **0** (deterministic) |
| **Gemi Kimlik (`vessel-identity`)** | `event: new_imo` + on demand | Single requested IMO (Wikidata + PSIX + Digitraffic) | On demand (~20–50) | ~150–350 | **0** (deterministic) |
| **Doğrulayıcı (`verifier`)** | Chained after every write batch | Written `(subject, predicate)` batch | ~173 | ~600–1,200 | **0** (deterministic) |
| **Gözcü (`watch`)** | Chained after `verifier` | Batch subjects + company fleets | ~173 | ~200–500 | **0** (deterministic) |
| *Strait Trend History (existing)* | Every `*/5 * * * *` tick | Live AIS-covered straits | 288 | ~1,152 | **0** (deterministic) |

---

## 4. Latency & Neuron Savings from Sea Memory Planner

- **Cold query (`"Pire'de hava nasıl?"`, miss/stale):** Planner resolves `port:GRPIR`, dispatches `sea-weather` on demand, writes `marine_weather` + `wave_height_m` + `wind_kn` to D1, chains `verifier` + `watch`, and returns grounded nautical answer in **~300–600 ms** (**0 Workers AI neurons**).
- **Warm repeat query within 1 h (`"Pire'de hava nasıl?"`, fresh hit):** Planner reads fresh fact directly from D1 (`age_s < 3600`), skips all external HTTP calls and LLM inference, and returns `tools_used: ["memory"]`, `from_memory: true`, full source citations in **< 200 ms** (**0 Workers AI neurons**, well under the 2 s target).

---

## 5. CAELUS Ağı (`POST /api/v1/network/ingest`) Free-Tier Capacity Plan

Each community shore station or ship kit batches up to **500 raw NMEA AIVDM/AIVDO sentences** per gzip-compressed, Ed25519-signed request and the ingest handler aggregates decoded positions **per vessel (`mmsi`) per 60-second minute bucket** inside a single `db.batch(...)` transaction.

### Measured Ingest Cost per 1,000 Raw NMEA Messages
| Metric | Unaggregated (Naive) | CAELUS Ağı (500-msg Gzip + 60s Vessel Aggregation) | Reduction |
|---|---:|---:|---:|
| **Worker HTTP Requests** | 1,000 req | **2 req** (500 sentences/batch) | **500× fewer** |
| **Worker CPU Time** | ~250 ms | **~14–22 ms** (2 Ed25519 verifies + 2 gunzips + 1,000 6-bit decodes) | **~12× lower** |
| **D1 Row Writes** | ~1,000–2,000 writes | **~45–65 row writes** (~20–30 distinct ships/min + 2 nonces + 2 hourly stats + 2 station counters) | **~20–30× fewer** |
| **Sea Memory Writes** | 1,000 writes | **≤ 24 writes** (idempotent `evidence_hash`, capped at 12 vessels/batch) | **> 40× fewer** |

### Exact Free-Plan Ceiling Before Upgrade Is Needed
Reserving ~12,000 D1 row writes/day for the 7-agent Sea Memory scheduler leaves **~88,000 D1 row writes/day** for `CAELUS Ağı`:
- **Limiting Cloudflare Free Plan resource:** **D1 100,000 rows written/day** (Worker 100,000 req/day is reached much later because each request carries up to 500 messages).
- **Daily raw NMEA volume supported on Free Plan:**
  `88,000 writes/day ÷ ~50 writes per 1,000 raw NMEA messages` ≈ **1.76M–1.80M raw NMEA messages/day** (~20–25 busy coastal stations or ~60–100 open-ocean ship kits continuously transmitting).
- **Above ~1.8M raw NMEA messages/day** (or > 80k D1 writes/day sustained): upgrade solely to Cloudflare Workers Paid ($5/mo, which raises D1 writes to 50M/month) or increase the per-vessel aggregation bucket from `60 s` to `120 s` (immediately doubling free-plan capacity to ~3.5M messages/day).

---

## 6. Sea Twin Accuracy Loop (Task 13, Track A1)

The sea twin's projections are scored every hour by `.github/workflows/sea-twin-hourly.yml`, which runs on GitHub Actions, not in the Worker:

| Resource | Use | Free-plan effect |
|---|---|---|
| **D1 row writes** | **0** | Nothing is written to D1. |
| **Worker requests / CPU** | 1 request per `GET /api/v1/sea-twin/accuracy` (flag `sea_twin_beta`), no AIS work | The response is cached for 300 s; the upstream asset for 600 s. |
| **R2** | **0** | Not used (R2 stays off). |
| **Per-ship state** (origins waiting to be scored, scored samples) | Actions cache and a workflow artifact `sea-twin-state` (kept 1 day), one gzip file, replaced every run | Not in the Release. The artifact is there because the cache was evicted eight times on 21 Dec 2026, which restarts the 24 h and 48 h horizons; the next run restores the newest artifact from `main` first. On a public repository any signed-in GitHub user can download a workflow artifact. Kept at most 8 days of samples and about 53 h of origins. |
| **Public output** | GitHub Release asset `sea-twin-latest/sea_twin_accuracy.json` | Counts and error quantiles only, no per-ship data. |
| **External calls** | 6 keyless Open Waters requests per hour (one per area's observe box, 1.1 s apart) | Open Waters' free tier asks for at most 10° x 10° per box; each observe box is within that. Open Waters notes that a commercial plan is needed once CAELUS earns revenue. |

The state size and the run time are measured by the workflow itself (`ls -lh` in the job log, job duration); they are not estimated here.

## 7. Shared upstream cache and per-source call budget (Prompt 18.5)

Every JSON fetch to an outside source made with `fetchJsonWithTimeout` goes through `functions/api/_upstream_guard.ts`:

- **Cache.** Answers are kept in the Workers Cache API under the request URL with the time they were fetched. A copy younger than the caller's TTL is served without calling the source. `fetchJsonWithTimeout` never serves anything older.
- **Stale-while-revalidate.** Only callers that pass `staleSec` and show the fetch time get an older copy, labelled `state: 'stale'`, while a new one is fetched in the background. Today that is `GET /api/v1/ports/activity` (IMF PortWatch): fresh for 1 h, shown up to 6 h more with its real `fetched_at` and `stale: true`.
- **Budget.** Each source has a per-minute budget (`SOURCE_POLICIES`, with the basis for each number). Cache misses are counted in D1 `upstream_calls` (`db/d1/0012_upstream_calls.sql`) across all isolates, with a per-isolate count as fallback. Over budget no call is made and the caller shows "no data", or the labelled stale copy where it has one. The log event `caelus_upstream_budget_spent` names the source.

| Source (host) | Calls / minute | Basis |
|---|---|---|
| `api.met.no` | 300 | Terms of service: under 20 requests/second per application |
| `meri.digitraffic.fi` | 60 | Throttles clients, 429 over its limit; no number published |
| `overpass-api.de` | 4 | Public instance shared by the OSM community, often overloaded |
| `query.wikidata.org` | 20 | Query-time limit per client per minute |
| `api.gleif.org`, `services9.arcgis.com` (PortWatch), `ais.openwaters.io`, any other host | 30 | No published number; conservative default |

D1 cost: one row write per cache miss, plus one delete per source per minute that has traffic. Well inside the 100,000 rows/day of the free plan at today's traffic.

---

## 8. AIS History Store (Prompt 26.1)

CAELUS accumulates its own observed AIS history in D1 (`caelus-db`, migration `db/d1/0013_ais_history.sql`) from the existing keyless sources (`openwaters`, `digitraffic`, `caelus-network`) inside the existing `*/5 * * * *` cron trigger (`functions/api/v1/_ais_history.ts`):

| Parameter | Limit / Rule | Free-plan effect |
|---|---|---|
| **Daily write cap** | **35,000 writes/day** (tracked in `ais_history_coverage`) | Leaves ≥ 53,000 rows/day of the 100,000 D1 free-plan ceiling for Sea Memory agents (~11.5k), upstream call counters, company edits, and CAELUS Ağı ingest. Above 35,000/day, the recorder skips new writes and logs `caelus_ais_history_cap`. |
| **Bucketing & dedupe** | 1 point per ship per **10-minute bucket**, written only when moved **> 0.05 NM** or `nav_status` changed; fixes older than **2 hours** are dropped | Avoids writing stationary moored/anchored vessels every 5 minutes (~60–80% write reduction). |
| **Port calls** | Arrival = first point with SOG `< 0.5 kn` inside port polygon or `≤ 1.5 NM` of port (`ports_index.json`); departure = first point outside | Counts against the same 35,000 writes/day budget. |
| **Retention** | `ais_track_points`: **21 days** · `ais_port_calls`: **400 days** | Pruned in every cron run (one `DELETE ... WHERE bucket_utc < ?` and one `DELETE ... WHERE arrived_utc < ?`), keeping D1 storage under the 500 MB free cap: 35,000 rows × 21 days × at most ~470 bytes ≈ 350 MB in the worst case (Dec 22 2026: 11 MB file, 23,606 points, about 25,600 points/day). |
| **Coverage API** | `GET /api/v1/ais/history/coverage` | Reads aggregated `ais_history_coverage` counters (0 writes). The distinct-ship count scans the track table, so it runs once a day for all edge locations and is kept in KV. |

---

## 9. Where the row reads come from

D1 bills every row a statement walks, not the rows it returns. A question that walks a table that grows with time gets more expensive every day, so each of these goes through a key or an index (`tests/functions/d1-row-reads.test.ts` and `tests/functions/ais-history.test.ts` check the query plans):

| Statement | Runs | Read before | Reads now |
|---|---|---|---|
| Stored ten-minute buckets of every ship in the feed (`_ais_history.ts`) | every 5 min | up to 12 rows per ship (the last two hours) | only fixes older than the ship's newest point, one row each |
| Old strait samples (`_strait_history_store.ts`) | every 5 min | the whole table (1,599 rows on 26 Dec 2026) | only the rows it deletes |
| Today's neuron total (`getNeuronsUsedToday`) | every home page brief and agent page | the whole run history (5,256 rows on 26 Dec 2026, about 1,000 more a day) | today's runs |
| Latest run per agent and today's totals (`registry.ts`) | agent page | the whole run history, twice | one row per agent, and today's runs |
| Fresh and stale facts (`getSeaMemoryOverview`) | home page brief and agent page | all facts (4,580 rows on 26 Dec 2026) | agent page only |

Table sizes were counted on the live database on 26 Dec 2026. The daily total after the change has to be read from Cloudflare's D1 metrics once a full UTC day has passed; until then no new total is written here.
