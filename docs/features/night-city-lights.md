# Night City Lights — NASA Black Marble (VIIRS) Layer (Prompt 27 / Part A.4)

- **Feature flag:** `night_city_lights` (default `false` in `src/domain/flags/featureFlags.ts`; flip in KV `CAELUS_FLAGS` or via `?flags=night_city_lights`).
- **Owner external-service approval:** Approved by the owner on 2026-12-21 per `CLAUDE.md`.
- **Bundle impact:** Mounted inside the already lazy-loaded `MaritimeMapScene` (`0 B` added to main entry bundle).

## Problem
When the bridge map runs in night lighting mode (`bridgeLighting === 'night'`), coastlines and port approaches are dark. Showing real satellite night city lights gives operators immediate visual orientation along coasts and straits without brightening the sea canvas.

## Free, Keyless Data Source, Licence & Attribution
- **Service:** NASA Global Imagery Browse Services (GIBS) WMTS (`gibs.earthdata.nasa.gov`), layer `VIIRS_Black_Marble` (`2016-01-01`, `GoogleMapsCompatible_Level8`, EPSG:3857, zoom levels `0`–`8`, PNG tiles, **no API key**).
- **URL template:** `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`
- **Licence:** U.S. Government work / NASA Earth Science Open Data Policy — open access, free of charge, public domain / CC0 equivalent; unrestricted reuse provided no official NASA endorsement is implied.
- **Required Attribution (displayed on the map whenever the layer is visible):**
  > *We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).*

## Design
- **Same-origin edge tile proxy (`functions/api/v1/sea-layers/night-lights.ts`):**
  - `GET /api/v1/sea-layers/night-lights/:z/:y/:x` validates integer coordinates (`0 <= z <= 8`, `0 <= x < 2^z`, `0 <= y < 2^z`), serves cached responses from Cloudflare edge `caches.default` (24-hour TTL), and forwards upstream NASA GIBS PNG tiles with `Cross-Origin-Resource-Policy: same-origin` and `Cache-Control: public, max-age=86400`.
  - Preserves `public/_headers` (`img-src 'self'`, `Cross-Origin-Embedder-Policy: require-corp`) and `MANIFEST.sha256` untouched.
  - Returns `400 INVALID_TILE_COORDS` for out-of-range tiles and `502 NIGHT_LIGHTS_UPSTREAM_UNAVAILABLE` on upstream failures (never fabricates tiles).
- **Night-only map layer (`src/map/NightCityLightsLayer.tsx` + `src/domain/map/nightCityLights.ts`):**
  - Renders **only** when `night_city_lights` flag is enabled **and** `bridgeLighting === 'night'` **and** `!blueprintCadMode`.
  - Automatically hides/removes the MapLibre v5 raster layer (`caelus-night-city-lights-layer`, `raster-opacity: 0.65`) when the user switches to `day` or `dusk` lighting, or toggles the layer off.
  - Displays `<NightLightsAttributionBadge />` (`data-testid="night-city-lights-attribution"`) on the map overlay whenever night mode and the flag are active, showing the NASA GIBS ESDIS attribution and a toggle switch.

## Risks & Mitigations
- **CSP / COEP breakage:** Solved by proxying tiles same-origin with `Cross-Origin-Resource-Policy: same-origin`.
- **Zoom > 8 empty tiles:** Source sets `maxzoom: 8` so MapLibre overzooms level-8 tiles smoothly at high zoom levels without requesting 404s from NASA GIBS.
- **Default visual stability:** Flag defaults to `false`, so default visual regression snapshots remain unchanged.
