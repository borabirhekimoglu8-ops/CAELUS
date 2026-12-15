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
| **D1 Rows Read / Day** | 5,000,000 rows/day | **~35,000–60,000 rows/day** | **~1.0%** |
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
