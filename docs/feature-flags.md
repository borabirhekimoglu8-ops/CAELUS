# Feature flags (Prompt 18.1)

CAELUS reads its flags at the edge from KV and the app picks them up on the next visit.

| Flag | Default | What it switches |
|---|---|---|
| `weather_selfhost` | on | Self-hosted weather & marine routing (Track 0) via KV/Release wave grid + MET Norway + fallback tiles |
| `new_menu` | on | The Filo / Sefer / Şirket menu (prompt 11) |
| `ocean_intro` | on | Ocean opening scene and the emblem reacting to Çekirdek |
| `core_model_next` | on | Çekirdek on gpt-oss-120b with Gemma 4 as fallback (prompt 19). Live check on 19 Dec 2026: gpt-oss 24/26, Gemma 4 25/26, Llama 3.3 failed every question. Set it to false in KV to go back to Llama 3.3 |
| `doc_drop_review` | on | A dropped SOF, ship certificate or charter party opens a review card with the dates and terms read from it, each with its source line; it is saved only after the user confirms (prompt 23.5) |
| `sea_twin_beta` | on | Sea twin: +48 h future view and CPA/TCPA risk cards, queue, port and window tabs, and the Rotterdam 3D port twin (prompt 13). On since 21 Dec 2026; set it to false in KV to hide it again |
| `sea_layers` | on | Keyless sea layers on the passage map (NOAA GFS-Wave height, ECMWF wind flow, GDACS tropical cyclones, EMODnet wrecks, Sentinel-2 true colour, CAELUS Network stations), 3 km glyph-to-3D vessel transition, and Wikidata/Commons ship photo view (prompt 13 Track D). Default-on since 25 Dec 2026 (owner-authorized Paket O); kill-switch via KV `flags:v1` (`"sea_layers":false`) or `?flags=-sea_layers` (wave, wind and storm packs still answer `?view=world` while killed) |
| `compare_mode` | on | Side-by-side comparison of two ships or two ports with trust dots and sources (prompt 27 Part A.2; on since 22 Dec 2026) |
| `saved_filters` | on | Per-user D1 saved filters bar on filterable screens, max 20 per user (prompt 27 Part A.3; on since 22 Dec 2026) |
| `night_city_lights` | on | NASA GIBS VIIRS Black Marble night city lights raster layer in night lighting mode (prompt 27 Part A.4; on since 22 Dec 2026) |
| `company_white_label` | on | Applies member company brand colour and logo next to the CAELUS emblem across the app shell (prompt 27 Part A.5; on since 22 Dec 2026) |
| `route_alternatives` | on | Two or three routes between the chosen ports from the sea router (the shortest, then the same router avoiding one canal or strait it used), each with distance, time at the user's speed and the Z3 rule check; none is shown as safe without a SAT verdict (prompt 27 Part A.7; on since 22 Dec 2026) |
| `public_showcase` | on | Settings card on the company page for the public fleet showcase at `/#/vitrin/<address>`: stays private per company until an admin turns it on; shows only ship fields the company made public and only values taken from the official IMO record, with the last update date (prompt 27 Part B.5 / 24.7; on since 22 Dec 2026) |
| `fleet_drafts` | on | Prepared drafts on the company page: certificate renewals (a certificate entered for a fleet ship ends within 30 days) and agency requests (the ship's AIS destination is a UN/LOCODE). Nothing leaves the list until a fleet manager or above approves; a renewal becomes a ship task, an agency request fills the marketplace form, which the member still publishes (prompt 27 Part B.2 / 24.2; on since 22 Dec 2026) |
| `world_stage` | on | The one-camera world at `/` and `/#/world` (tek dünya, prompt 31 / K6): globe, live AIS ships, one flight down to a ship and back. Default startup landing since 25 Dec 2026 (owner-authorized Paket L); `/#/home` opens the app directly, and KV `flags:v1` (`"world_stage":false`) or `?flags=-world_stage` restores the app on `/` without a deploy |
| `kahin` | on | Kâhin (Rattle): the smallest upset that breaks a port call, on the port-entry step. On since 23 Dec 2026; KV `flags:v1` (`"kahin":false`) or `?flags=-kahin` turns it off without a deploy |
| `ship_voice` | on | "The ship says": short first-person lines for each fleet ship (certificates ending within 30 days, last AIS fix in 24 h), each with its source; fixed wording, nothing estimated (prompt 27 Part B.1, idea 24.1; on since 22 Dec 2026) |
| `fuel_emissions` | on | Fuel and emissions screen: CO2 per fuel and the CII grade from fuel, distance and capacity the user enters; IMO factors and their MEPC sources shown (prompt 27 Part A.6; on since 22 Dec 2026) |
| `ship_collab` | on | Per-ship chat, tasks and activity feed for company members in the fleet registry; in-app only, no outside notifications (prompt 27 Part A.9; on since 22 Dec 2026) |
| `crisis_room` | on | Crisis room: one top-bar button opens an incident view (accident, storm, piracy, pollution, medical) with affected ships, nearest UN/LOCODE seaports to a typed position, contacts the company types in and a user-written timeline; kept in this browser, CAELUS contacts no one (prompt 27 Part B.3, idea 24.5; on since 22 Dec 2026) |
| `agency_one_click` | on | **Prepare agency request** button on the port page: fills the port-call marketplace request form with the port and the selected ship; the user enters the arrival window and presses Publish (prompt 27 Part A.10; on since 22 Dec 2026) |
| `photo_damage_note` | on | Damage or rust note under each ship photo in the fleet registry. Gemma 4 on Workers AI (vision) can write a draft when requested; nothing is stored until a member explicitly confirms, recorded with confirmer name and timestamp (prompt 27 Part A.8). Default-on since 25 Dec 2026 (owner-authorized Paket O); kill-switch via KV `flags:v1` (`"photo_damage_note":false`) or `?flags=-photo_damage_note` |
| `captain_voice` | on | Captain voice mode in the bridge night screen: spoken or tapped questions (status, wind, wave, alerts, port, time, keel) answered aloud from the screen's own telemetry; says whether recognition works offline in this browser (prompt 27 Part B.4, idea 24.6; on since 22 Dec 2026) |
| `ar_table` | on | **AR on table** in the Fleet Studio dock: the ship's own studio GLB placed on a table with WebXR (immersive-ar, hit-test), scaled to 45 cm with the real scale shown when the length is known; a plain 3D view where the device has no AR (prompt 27 Part B.7, idea 24.9; on since 22 Dec 2026) |
| `scenario_simulator` | on | Closure scenario in the route options drawer: if a canal or strait the route uses closes for N days, compares waiting with sailing round. Distances come from the sea router; speed, closure length, daily cost, fuel, fuel price, toll and fuel type are the user's own inputs, nothing is filled in (prompt 27 Part B.6 / 24.8; on since 22 Dec 2026) |
| `horizon_next` | on | Promoted Horizon work pages (`UNSEEN_PAGES` emptied in `src/domain/navigation/workPage.ts`, default-on since Paket E) |
| `horizon_frame` | on | Unified Horizon frame around every screen (legacy top bar, side rail and phone tab bar retired in Paket E) |
| `sentinel1_ghost_lights` | on | Phase 10 ("Second eye from space") on the world screen (`/` & `#/world`): draws unmatched Sentinel-1 IW GRD CA-CFAR detections as faint ghost lights at the exact satellite acquisition UTC timestamp, labelled `"denizde parlak cisim"` / `"bright object at sea"` (not live tracking; never accusatory). Default-on since 25 Dec 2026 (owner-authorized Paket L) after visual inspection of run `#50408379305` artifact `17274729804` (`s1-cfar-hand-check`), with coastal `10m` land-mask false-alarm caveat shown in UI (`docs/research/sentinel1-dark-vessels.md`). Kill-switch: KV `flags:v1` `"sentinel1_ghost_lights":false` or `?flags=-sentinel1_ghost_lights` |
| `gnss_safety_warning` | on | K8 civilian AIS GNSS position anomaly navigation safety warning (`/` & `#/world`, `#/work/worldmonitor`, `#/work/data_status`): evaluates deterministic multi-vessel AIS physics anomalies (`S1` hull-envelope jump, `S2` offshore stacking/ring/grid, `S3` synchronized vector drift, `N >= 3` commercial ships within `25 nm` / `15 min`) and displays a strictly civilian visual/radar cross-check advisory with UTC window and feed attribution (`docs/roadmap/k8-gnss-civilian-design.md`). Default-on since 25 Dec 2026 (owner-authorized Paket L) following live hourly probe `#51779372927` (528 paired vessels, 0 verified/candidate false alarms, SHA-256 `d4126fae00f75552`). Kill-switch: KV `flags:v1` `"gnss_safety_warning":false` or `?flags=-gnss_safety_warning` |
| `native_station` | on | Native desktop (Tauri 2) in-app AIS station screen (`İstasyonum`, `C1.3`). Takes effect **only** inside the native desktop Tauri runtime (`isTauriRuntime()`); web browser users are untouched. Kill-switch: KV `flags:v1` `"native_station":false` or `?flags=-native_station` |
| `native_bridge` | on | Native desktop (Tauri 2) Bridge Night Mode native window controls — always-on-top pin and native full-screen hook (`C2.1`) and separate bridge window (`C2.2`). Takes effect **only** inside the native desktop Tauri runtime (`isTauriRuntime()`); web browser users are untouched. Kill-switch: KV `flags:v1` `"native_bridge":false` or `?flags=-native_bridge` |
| `native_alerts` | on | Native desktop (Tauri 2) background watch alerts and offline certificate expiry notifications (`C2.4`). Takes effect **only** inside the native desktop Tauri runtime (`isTauriRuntime()`); web browser users are untouched. Kill-switch: KV `flags:v1` `"native_alerts":false` or `?flags=-native_alerts` |

## Flip a flag without a deploy

The Worker reads the JSON object under the key `flags:v1` of the KV binding `CAELUS_FLAGS`. Only the flags you list change; the rest keep their defaults.

```
npx wrangler kv key put --binding CAELUS_FLAGS --remote flags:v1 '{"sea_layers":false,"photo_damage_note":false}'
```

The same can be done in the Cloudflare dashboard: Workers & Pages → KV → the namespace bound as `CAELUS_FLAGS` → key `flags:v1`.

## Order (later wins)

1. Defaults in `src/domain/flags/featureFlags.ts`
2. KV `flags:v1`, then the `CAELUS_FEATURE_FLAGS` variable (read by `/api/v1/flags`)
3. In the browser: `localStorage` overrides (`caelus:flags`, `caelus_flag_<name>`)
4. The URL: `?flags=sea_twin_beta` or `?flag_sea_twin_beta=1`
