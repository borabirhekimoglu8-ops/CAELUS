<p align="center">
  <img src="public/brand/caelus-logo.svg" alt="CAELUS emblem" width="128" height="128">
</p>

# CAELUS

**Maritime fleet platform for small and mid-sized ship owners (1–20 ships), worldwide.**

CAELUS puts a ship owner's fleet, live vessel positions, port-entry paperwork, port agents and 3D digital twins of their own ships in one web app. Every number on screen comes from a live public source or from data the user entered, and each value carries its source and timestamp. When a source has no answer, the app says so instead of guessing.

- **Live app:** https://app.caelusmaritime.dev
- **Website:** https://caelusmaritime.dev
- **Contact:** contact@caelusmaritime.dev

> **Status:** early stage and pre-revenue. CAELUS is an independent project; it is not a registered company yet and has no paying customers.

---

## What works today

Each item below is implemented in this repository; the main code path is given so it can be checked.

| Feature | What it does | Where |
| --- | --- | --- |
| **Live AIS (multi-provider)** | Vessel positions merged by MMSI from Open Waters (global, keyless free tier), Fintraffic Digitraffic (Baltic) and Kystverket (Norway). Reports older than 15 min are marked stale, older than 6 h are dropped. The legacy aisstream.io feed is switched off automatically on 31 Dec 2026, when that service closes. | `functions/api/v1/ais/_providers/`, [`docs/ais-sources.md`](docs/ais-sources.md) |
| **Port-entry requirements** | For a ship (IMO) and a port (UN/LOCODE): ship particulars from public records, the national maritime authority, the regional PSC regime, and the certificates, notifications and crew qualifications that apply, each with its legal basis. Unknown inputs return `unknown`, never a guess. | `functions/api/v1/port-entry/`, `src/domain/portEntry/` |
| **Port agents with an evidence chain** | Finds agents, tugs, pilots and terminals at a port from open sources (OpenStreetMap, official business registers, AIS service-vessel activity, ITU coast stations, FONASBA associations). An entity is shown as verified only with two independent kinds of evidence, at least one of them activity or a document, seen within 180 days. | `functions/api/v1/agencies.ts`, `functions/api/v1/entities/`, [`docs/entity-evidence-chain.md`](docs/entity-evidence-chain.md) |
| **Company and fleet profiles** | Company accounts with roles, manually entered ships and ship photos, stored on Cloudflare D1 and KV. | `functions/api/v1/company/`, `db/d1/` |
| **3D digital twins from photos** | A photo agent finds identity-checked photos of a ship by IMO/MMSI. A model is built from the photo: in the browser first, then by a headless Blender job on GitHub Actions, with an optional higher-quality generative stage. | `functions/api/v1/fleet/`, `.github/workflows/ship3d-*.yml`, `src/views/FleetStudio/` |
| **CAELUS Çekirdek (in-app AI)** | Chat assistant that answers with tool calls against the live endpoints above and cites its sources. Runs on Cloudflare Workers AI (open-weight models), rate-limited. | `functions/api/v1/core/` |
| **Voyage ETA and sea state** | Position from the last AIS report, distance along a sea-lane network, ETA from speed, and live sea state. | `functions/api/v1/voyage/eta.ts`, `functions/api/v1/sea-state.ts` |
| **Global traffic layer** | Chokepoint and port-activity estimates (IMF PortWatch), navigational warnings (NGA MSI / NAVAREA), PSC regimes. | `functions/api/v1/traffic/`, `functions/api/v1/ports/`, `functions/api/v1/navwarnings.ts` |
| **Z3 safety checks** | Safety invariants are checked with the real Z3 solver in Rust tests (`crates/caelus_core/tests/z3_evidence.rs`) and in the browser (`z3-solver` WASM). The API serves the recorded evidence and fails closed if it is missing or does not match. | `functions/api/v1/invariants.ts`, `crates/caelus_core/` |
| **Map** | MapLibre GL v5 with a self-hosted PMTiles basemap, globe/mercator views and live AIS targets. | `src/map/`, `public/tiles/` |
| **Signed SBOM** | CycloneDX 1.5 SBOM generated from npm and Cargo metadata. | `scripts/generate-sbom.mjs`, `functions/api/v1/security/sbom.ts` |

The interface is available in four languages: Turkish, English, Greek and French (`src/i18n/locales/`).

---

## Architecture

```
Browser (React 19 + Vite, MapLibre GL v5, three.js, z3-solver WASM)
        │
        ▼
Cloudflare Workers  ──  /api/* handlers in functions/api/
   ├─ D1      company, fleet, evidence chain, 3D job queue
   ├─ KV      ship photos and 3D models
   ├─ Workers AI   CAELUS Çekirdek chat and photo analysis
   └─ outbound fetch to public data sources (keyless, cached, rate-limited)

GitHub Actions  ──  CI gates, headless Blender ship-model worker (OIDC-authenticated)

Rust workspace (crates/)  ──  caelus_core (rules + Z3), caelus_daemon (optional local
   server), caelus_vault (Ed25519 + ML-KEM-768 hybrid crypto), ingest, GLB forge, MCP connectors
```

- Production deploy config: `wrangler.jsonc` (entry `deploy/cloudflare/worker-app.ts`).
- The Rust daemon (`crates/caelus_daemon`) can serve the same API locally on `127.0.0.1:8787`; it is used by the CI end-to-end tests and for local work.
- Formal verification gates in CI: Ada SPARK (`gnatprove`), Lean 4 (`verification/lean4`), Z3. See [`docs/ci.md`](docs/ci.md).

---

## Data sources and licences

CAELUS uses only keyless public sources or official open-data APIs. It does not bypass CAPTCHAs or WAFs, and it does not scrape sites whose terms forbid it.

| Source | Used for | Licence / terms |
| --- | --- | --- |
| Open Waters | Global AIS | Free tier, personal / pre-revenue use; a commercial plan or contributor feed is needed once CAELUS earns revenue |
| Fintraffic Digitraffic | Baltic AIS, vessel registry | CC BY 4.0 |
| Kystverket (Kystdatahuset) | Norwegian AIS | NLOD (Norwegian open government data) |
| IMF PortWatch | Chokepoint and port activity estimates | Attribution required; commercial redistribution needs IMF permission |
| NGA MSI, NAVAREA | Navigational warnings | Public / official notices |
| NGA World Port Index (Pub 150) | Port specifications | Public domain (US Government) |
| OpenStreetMap (Overpass) | Port offices and facilities | ODbL |
| Wikidata | Ship particulars | CC0 |
| Official business registers (e.g. France SIRENE), ITU MARS, FONASBA | Port agent evidence | Per source; see linked docs |

Details, caching rules and example responses: [`docs/data-sources.md`](docs/data-sources.md), [`docs/ais-sources.md`](docs/ais-sources.md), [`docs/entity-evidence-chain.md`](docs/entity-evidence-chain.md).

---

## Run locally

Requirements: Node.js 22, npm. Rust (see `rust-toolchain.toml`) is needed only for the crates and the local daemon.

**Bootstrap scripts**

```powershell
# Windows (PowerShell)
.\scripts\dev-bootstrap.ps1
```

```bash
# Linux / macOS
chmod +x scripts/dev-bootstrap.sh
./scripts/dev-bootstrap.sh
```

**Manual commands**

```bash
npm install --legacy-peer-deps
npm run dev           # dev server on http://127.0.0.1:5173
npm run build         # i18n + zero-fake gates, type check, production bundle (dist/), SBOM
npm run test          # Vitest unit and schema tests
npm run typecheck     # tsc --noEmit
npm run lint          # oxlint
npm run audit:video   # 1280x720 visual regression
npm run audit:perf    # FPS, memory and WebGL budget check

cargo test --workspace   # Rust crates (needs the Z3 setup described in docs/ci.md)
```

The full list of CI checks and how to run them locally is in [`docs/ci.md`](docs/ci.md).

---

## Repository layout

- `src/` — React app (views, map, 3D, domain logic, i18n)
- `functions/api/` — Cloudflare Workers API handlers
- `crates/` — Rust workspace (core rules, daemon, vault, ingest, GLB, MCP)
- `db/d1/` — D1 migrations
- `data/` — reference seeds (UN/LOCODE, PSC regimes, regulations, letter templates) and geo layers
- `public/brand/` — CAELUS emblem, favicons, PWA icons (built by `scripts/build-brand-assets.mjs`)
- `verification/` — Lean 4, TLA+ and Rust proof harnesses; Ada SPARK gate in `crates/caelus_spark_gate/`
- `docs/` — data contracts, sources, CI guide

---

## Agent tools

Coding agents working on this repo follow `AGENTS.md` (the binding rules) and the project skills in `.claude/skills/` and `.agents/skills/`. Third-party skills are added only through the reviewed intake (pinned commit, licence and SHA-256 lock), never by a remote install script inside the repo.

Tools the owner installs on their own machine (Google Antigravity):

| Tool | What it adds | Install |
|---|---|---|
| superpowers | Plan and tests first, then code, then self-review | `agy plugin install https://github.com/obra/superpowers` |
| grill-me | Questions a plan before a large change | copy `SKILL.md` from github.com/mattpocock/skills into `.agent/skills/grill-me/` |
| ponytail | Small diffs, one task per PR | copy `SKILL.md` from github.com/DietrichGebert/ponytail into `.agent/skills/ponytail/` |
| gsap-skills | GSAP animation patterns | `npx skills add https://github.com/greensock/gsap-skills --agent antigravity` |
| UI UX Pro Max | Interface and UX rules | `uipro init --ai antigravity` (github.com/nextlevelbuilder/ui-ux-pro-max) |
| frontend-design | Distinctive, non-generic interface design | copy Anthropic's `frontend-design` `SKILL.md` into `.agent/skills/frontend-design/` |
| motion-design | Motion and Lottie guidance | copy LottieFiles `motion-design-skill` `SKILL.md` into `.agent/skills/motion-design/` |

Not used: `agent-skills` as a whole (overlaps superpowers) and `gemini-app2api` (breaks the provider's terms).

AI models: Western-origin only (NVIDIA Nemotron, OpenAI gpt-oss, Google Gemma, Meta Llama, Mistral, Microsoft). `tests/functions/core-western-models.test.ts` fails when a Chinese-origin model id appears in the code.

---

## Roadmap (short)

- CAELUS Ağı: a community AIS receiver network to replace free-tier AIS limits
- More regional coverage for port agents and port-entry rules
- Higher-quality 3D ship models
- A native desktop build

---

## Licence

No open-source licence is granted. The code is proprietary (`license = "PROPRIETARY"` in `Cargo.toml`); all rights reserved. Third-party data keeps the licence of its source (see above).

---

## Türkçe özet

CAELUS, 1–20 gemilik küçük ve orta ölçekli armatörler için küresel bir filo platformudur: canlı AIS, liman giriş gereklilikleri, kanıt zincirli acente bulma, şirket ve filo profilleri, fotoğraftan 3D dijital ikiz ve uygulama içi yapay zekâ (CAELUS Çekirdek). Uygulama Cloudflare Workers, D1, KV ve Workers AI üzerinde canlı çalışır: https://app.caelusmaritime.dev. Proje erken aşamadadır, gelir elde etmemektedir ve henüz kayıtlı bir şirket değildir. İletişim: contact@caelusmaritime.dev
