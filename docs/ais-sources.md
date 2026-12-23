# CAELUS Live AIS Sources & Provider Architecture

CAELUS replaces its direct `aisstream.io` dependency (shutting down `2026-12-31T00:00:00Z` UTC) with a multi-provider AIS layer under `functions/api/v1/ais/_providers/`.

## Provider Catalog

| Provider ID | Endpoint / Protocol | Geographic Coverage | Auth / Keys | Limits & Throttling | Licence / Terms | Failure Behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| `openwaters` | `https://ais.openwaters.io/v1/vessels?bbox=...` (GeoJSON snapshot; `wss://ais.openwaters.io/` is aisstream-compatible) | Global coastal / terrestrial volunteer & open-gov receivers | Keyless (free personal/evaluation tier) | Free tier: no account, 2 streams, ~20 msg/s, max 10°×10° bbox. Enforced via per-isolate `TokenBucket` and 10°×10° bbox clamping. | Personal/pre-revenue free tier. **Commercial note:** CAELUS is currently pre-revenue; once CAELUS earns revenue, a receiver contributor feed (Task 08) or commercial Open Waters plan will be required. | Isolated 4 s timeout; returns `[]` on error/quota without failing other providers. |
| `digitraffic` | `https://meri.digitraffic.fi/api/ais/v1/locations` + `/vessels` | Baltic Sea & Northern Europe (`53°N–67°N`, `8°E–32°E`) + direct MMSI lookup | Keyless (`Digitraffic-User` header) | Public open API; 15-min rolling window (`from=now-15m`). | Creative Commons Attribution 4.0 (CC BY 4.0) — Fintraffic Marine. | Isolated 4 s timeout; skipped automatically outside coverage bbox. |
| `kystverket` | `https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson` | Norwegian Economic Zone, Svalbard & Jan Mayen (`56°N–82°N`, `10°W–36°E`) | Keyless (anonymous open-data GeoJSON endpoint) | Open-data filtering excludes fishing vessels `< 15 m` and recreational craft `< 45 m`. | Norwegian Licence for Open Government Data (NLOD) — Norwegian Coastal Administration (Kystverket). | Isolated 4 s timeout; skipped automatically outside coverage bbox. |
| `aisstream` | `wss://stream.aisstream.io/v0/stream` | Global (legacy) | Optional `AISSTREAM_API_KEY` | **Hard date-gated:** automatically skipped with zero network calls on or after `2026-12-31T00:00:00Z` (or when `AISSTREAM_API_KEY` is unset). | Service shutting down 31 Dec 2026; no new keys issued. | Short 2.5 s WS sample window inside 4 s router budget; returns `[]` on error/close. |
| `caelus-network` | Reserved for Task 08 receiver network | Receiver coverage (TBD in Task 08) | Keyless (own network) | Highest router priority once deployed. | CAELUS community / operator receiver network. | Currently inert (`covers() => false`, returns `[]`). |

## Sources Explicitly Excluded (Require Registration / Keys)

- **BarentsWatch Structured AIS REST API** (`id.barentswatch.no` OAuth2 client credentials): requires user account registration and client secret issuance; excluded per CAELUS's zero-new-keys policy. Keyless Norwegian coverage is served instead by Kystverket's Kystdatahuset realtime GeoJSON endpoint (`kystverket`) above.
- **Kystverket Raw TCP NMEA Stream** (`153.44.253.27:5631`): keyless under NLOD, but raw TCP sockets are unsuitable for stateless Cloudflare Workers HTTP handlers; suitable for the local Rust daemon (`caelus_daemon`) in a future receiver ingestor.

## Routing, Merging & Freshness Rules

1. **Coverage filter & priority:** `routeAisPositions` filters providers via `provider.covers(bbox)` and runs all matching providers in parallel with a strict **4 s per-provider `AbortController` timeout**.
2. **Merge by MMSI:** duplicate MMSIs across providers are merged by keeping the **newest `reportedAtUtc`** report (breaking ties by provider priority: `caelus-network` > `openwaters` > `digitraffic` > `kystverket` > `aisstream`).
3. **Freshness classification (never silently interpolated):**
   - `<= 15 minutes`: `freshness: "live"`, `stale: false`.
   - `> 15 minutes` and `<= 6 hours`: `freshness: "stale"`, `stale: true` (rendered faded in the UI with its exact age).
   - `> 6 hours` (or missing/invalid timestamp): **dropped** from current positions (`dropped_expired_count` incremented).
   - Raw AIS positions carry `estimated: false`; any future dead-reckoned position must explicitly set `estimated: true`.
4. **Provenance on every response:** `/api/v1/ais/aegean-marmara`, `/api/v1/traffic/live`, and `/api/v1/traffic/strait-watch` include `sources: [{ id, url, count, newestUtc }]` alongside all existing fields.

## Ships wherever the user looks: `GET /api/v1/world/ships?bbox=west,south,east,north`

- Contract: `WorldShipsReplySchema` in `src/contracts/worldData.ts`. West greater than east crosses the date line. A box wider than 60 degrees is refused with 400 `BBOX_TOO_LARGE`; no planet-wide sweep is made.
- The box is cut into fixed 10 x 10 degree cells (`src/domain/ais/worldGrid.ts`). At most 4 cells are asked per request; the rest are `not_asked`. The map asks one cell per request, because a busy cell is about a megabyte of reports and the Workers Free plan limits CPU per request.
- A cell's answer is cached for 60 s and may be served for 10 more minutes marked `stale` while it is asked again. Two requests that both miss the cache at the same moment both call the source.
- `no_reports` = the source answered with no ship (no traffic or no receiver). `error` = it did not answer. `truncated` = the list was cut, by the source, at 3,000 ships per cell or at 2,000 per reply.
- Open Waters is asked first. Digitraffic and Kystverket stand in only when it does not answer.
- Open Waters' published limits (`docs/limits.md` in openwatersio/aiscast): 120 requests per minute for `/v1/vessels` and 100 square degrees per anonymous area. CAELUS uses at most 60 per minute. Commercial use is by arrangement.
- Coverage is coastal. The open ocean has no free live source; it stays `no_reports`.
