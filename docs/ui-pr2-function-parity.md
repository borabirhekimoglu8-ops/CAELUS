# Task 11 PR 2 (`new_menu`) — "Bugün" Role-Based Home, Daily 3D Fleet Cover & Morning Brief

This document records the before → after function parity table and architecture decisions for **Task 11 PR 2** (`11-arayuz-devrimi.md` §3 PR 2, flag `new_menu`, rollback via `?flags=new_menu=0`).

## 1. Zero-Deletion Before → After Parity Matrix

| Legacy Surface / Action | Route / Test ID | New Location (`new_menu=true`) | Max Clicks | Hızlı git (`Ctrl+K`) |
|---|---|---|---|---|
| Landing route & 3D stage | `/` · `/#/passage` · `v6-hero-band` | Daily 3D Fleet Cover (`GlobalHeroGlobe` with live fleet/voyage markers + real-count sentence `bugun-daily-cover-sentence`) + `"Bugün"` role-based home (`bugun-role-home`) | 0 (default) | Yes |
| Route planner launcher | `v6-corridor-launcher-card` · `origin-port-trigger` · `dest-port-trigger` · `launch-passage-btn` | Directly below `"Bugün"` on `/` (1-click jump from `"Bugün"` calm CTA or scroll) | 1 | Yes |
| "Ask CAELUS" inline card | `home-ask-card` | Preserved beside the route planner on `/` | 1 | Yes |
| Multi-continent world port photography | `global-world-ports-gallery` · `world-port-card-*` | Preserved inside `v6-hero-band` above `"Bugün"` | 0 | Yes |
| Day Plan band | `home-day-plan` | Preserved on `/` below the route planner | 1 | Yes |
| Executive Morning Briefing | `morning-briefing` | Preserved in `home-morning-brief-band`; complemented by 1×/day cached `CAELUS Çekirdek` Morning Brief (`bugun-morning-brief`) with optional browser Web Speech API | 0 | Yes |
| 15 Operational Modules (`M01–M15`) & White Corporate Band | `home-more-toggle` · `v6-white-corporate-band` · `v6-module-card-M*` | Preserved in full behind `home-more-toggle` on `/` | 1 | Yes |
| Sacred Logo Return to Home | `header-caelus-logo` · `rail-sacred-logo-btn` | Returns to `screen='home'`, `homeTab='passage'` and scrolls directly to `"Bugün"` (`logoResetPulse`) | 1 | Yes |
| 3-Heading Menu (`Filo / Sefer / Şirket`) & Role Order | `primary-navigation-rail` · `settings-persona-*` | 2-way synced with `"Bugün"` inline role switcher (`bugun-role-switcher`) | 1 | Yes |

## 2. Role-Based "Bugün" Prioritization (`captain` / `fleet_manager` / `finance` / `agent`)

| Role (`MenuPersonaId`) | Top 3 Glanceable Facts (Real Data Only, Unknown = `No data`) | Boosted Situation Card Categories | Menu Heading Order |
|---|---|---|---|
| `captain` (Kaptan) | Active ship · Route / open voyages · Live marine weather | Weather/berth envelope (Task 06), ship certificates, strait traffic | `Sefer → Filo → Şirket` |
| `fleet_manager` (Filo Yöneticisi) | Fleet readiness count · Expiring certificates · Open arrivals/voyages | Ship certificates (`<= 30 d` / expired), open voyages, strait queues | `Filo → Sefer → Şirket` |
| `finance` (Finans) | Voyage net estimate (only when evaluated) · Open voyages · Open documents/DAs | Open documents/manifests, open voyages, delay-causing strait queues | `Şirket → Filo → Sefer` |
| `agent` (Acente) | Arriving voyages · Live strait transit & queue · Port/weather alerts | Port arrivals, port weather/NAVAREA alerts, strait traffic | `Sefer → Filo → Şirket` |

## 3. Daily Morning Brief Caching & 10,000-Neuron Free Quota Protection

- Endpoint: `GET` / `POST /api/v1/core/morning-brief` (`functions/api/v1/core/morning-brief.ts`).
- Cache key: `brief:<scopeKey>:<role>:<locale>:<YYYY-MM-DD>` cached in browser `localStorage`, edge isolate memory, and D1 Sea Memory `facts` (`ttl_s = 86400`), ensuring at most **1 generation per user per UTC day**.
- Quota guard: checks D1 `agent_runs` `neurons_used_today` against `8,000` (keeping `>= 2,000` headroom inside Cloudflare Workers AI's `10,000`-neuron daily free quota). Uses Western-only `@cf/meta/llama-3.1-8b-instruct-fast` when bound and within quota; automatically falls back to `buildDeterministicMorningBrief` (0 neurons, 0 external calls) when unbound, offline, or over ceiling.
- Audio: optional browser-native `window.speechSynthesis` (Web Speech API) — zero external audio service, zero API key.
