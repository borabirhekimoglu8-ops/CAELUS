# CAELUS Global Data Layer — Sources, Licences & Endpoint Contracts

This document records every external public dataset and feed used by the global maritime data layer (`/api/v1/traffic/chokepoints`, `/api/v1/ports/activity`, `/api/v1/navwarnings`, `/api/v1/regulations/country`, `/api/v1/port-entry/requirements`, and the build-time World Port Index table), including its licence/terms, caching rules, honest labelling, and example JSON responses.

---

## 1. IMF PortWatch — Chokepoints & Port Activity

- **Upstream Portal:** `https://portwatch.imf.org` (IMF / UN Global Platform)
- **ArcGIS FeatureServers (keyless public endpoints):**
  - Chokepoint daily transits: `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query`
  - Port reference database: `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/PortWatch_ports_database/FeatureServer/0/query`
  - Daily port calls & trade estimates: `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0/query`
- **Terms & Licence Verified (`https://www.imf.org/en/about/copyright-and-terms`):**
  - Non-commercial / informational use is permitted with mandatory attribution (`Source: IMF PortWatch / UN Global Platform`).
  - Automated bulk scraping and use of IMF materials to train machine-learning / LLM models are prohibited.
  - **Commercial redistribution note (Open Question for Owner):** Commercial resale or redistribution of IMF PortWatch data requires written permission from `copyright@imf.org` before commercial launch.
- **Rate Limits & Caching:**
  - ArcGIS public endpoints share a 6,000 request-unit/min public ceiling. CAELUS queries narrowly by `portid` and date window and applies `Cache-Control: public, max-age=1800, s-maxage=3600` on Cloudflare Workers edge.
- **Honest Labelling:**
  - Every chokepoint and port activity payload carries `estimate_label: "estimate from satellite AIS (IMF PortWatch)"` so users never mistake satellite-AIS estimates for harbour-master official counts.
  - Disruption detection compares the trailing 7-day daily average against the 1-year mean and standard deviation (`|z| > 2` sets `disruption: true` and `disruptionDirection: "drop" | "surge"`).

### Example Response — `GET /api/v1/traffic/chokepoints?id=suez`
```json
{
  "ok": true,
  "count": 1,
  "disrupted_count": 1,
  "estimate_label": "estimate from satellite AIS (IMF PortWatch)",
  "source_url": "https://portwatch.imf.org",
  "fetched_at": "2026-12-15T00:00:00.000Z",
  "chokepoints": [
    {
      "portid": "chokepoint1",
      "slug": "suez",
      "name": "Suez Canal",
      "lat": 30.5852,
      "lon": 32.2654,
      "latestDate": "2026-12-12",
      "daily30d": [{ "date": "2026-12-12", "transits": 34, "capacity": 2890000 }],
      "avg7d": 33.4,
      "baseline1yAvg": 58.2,
      "baseline1yStd": 8.6,
      "pctVsBaseline": -42.6,
      "zScore": -2.88,
      "disruption": true,
      "disruptionDirection": "drop",
      "source": "IMF PortWatch / UN Global Platform",
      "sourceUrl": "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?where=portid%3D'chokepoint1'&f=json"
    }
  ]
}
```

### Example Response — `GET /api/v1/ports/activity?unlocode=NLRTM`
```json
{
  "ok": true,
  "covered": true,
  "unlocode": "NLRTM",
  "estimate_label": "estimate from satellite AIS (IMF PortWatch)",
  "source_url": "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0/query?...",
  "fetched_at": "2026-12-15T00:00:00.000Z",
  "activity": {
    "portid": "port1114",
    "portname": "Rotterdam",
    "unlocode": "NLRTM",
    "latestDate": "2026-12-12",
    "daily30d": [{ "date": "2026-12-12", "portcalls": 72, "importMt": 412500, "exportMt": 289100 }],
    "avg7d": 70.6,
    "avg30d": 68.4,
    "trendPct": 3.2,
    "trendDirection": "up",
    "estimateLabel": "estimate from satellite AIS (IMF PortWatch)"
  }
}
```

---

## 2. Navigational Warnings — NGA MSI & WWNWS NAVAREA Feeds

- **Primary Upstream Sources (keyless):**
  1. **NGA Maritime Safety Information (MSI) Broadcast Warnings:** `https://msi.nga.mil/api/publications/broadcast-warn?output=json&status=A` — US Government Public Domain (NAVAREA IV, NAVAREA XII, HYDROLANT, HYDROPAC, HYDROARC).
     - *Live audit (22 Dec 2026):* Returning HTTP `503 Service Unavailable` (`AkamaiNetStorage`, `"MSI IS CURRENTLY UNDER MAINTENANCE — The Maritime Safety Information (MSI) Portal is currently unavailable"`). Classified as `error_class: "MAINTENANCE"`, `reason: "UPSTREAM_MAINTENANCE"`.
  2. **SeaLagom WWNWS JSON Feed 1.1:** `https://www.sealagom.com/feeds/warnings.json` — Previously open JSON feed aggregating NAVAREA I–XXI.
     - *Live audit (22 Dec 2026):* Returning HTTP `403 Forbidden` (`server: cloudflare`, `<title>Just a moment...</title>` Cloudflare managed bot/WAF challenge). CAELUS **never** bypasses bot challenges; classified honestly as `error_class: "WAF_CHALLENGE"`, `reason: "BLOCKED_WAF_CHALLENGE"`.
- **Delivery, Per-Source Status & Honesty Rules (`functions/api/v1/navwarnings.ts`, `scripts/build-navwarnings-pack.ts`):**
  - Built every 3 hours by `.github/workflows/navwarnings-build.yml` (`world-data-latest/navwarnings.json`, 6-hour staleness threshold, KV mirror). Failed runs publish nothing so the last good pack stays; once older than 6 hours it is served marked `stale: true` only if every live probe fails too.
  - When no pack exists yet, or the pack is stale, `/api/v1/navwarnings` runs live structured probes (12 s timeout, `CAELUS_EDGE_UA`) recording `http_status`, `duration_ms`, `error_class`, `reason`, `status`, and `count` per source.
  - **Partial vs. complete:** One working source sets `completeness: "partial"`, `partial: true`, `source.reason: "PARTIAL_SOURCES"`; `"complete"` requires every configured source to succeed.
  - **No fake empty lists:** When all sources fail (`completeness: "unknown"`), `/api/v1/navwarnings` returns `ok: false`, `warnings: null`, `count: null`, and `source.status: "unknown"`. `warnings: []` and `count: 0` appear only when a working source genuinely returned zero warnings.
- **Official Keyless Hydrographic / NAVAREA Candidates Verified (22 Dec 2026 — Awaiting Owner Approval Before Connecting):**
  1. **Norwegian Coastal Administration (Kystverket) — NAVAREA XIX:** `https://api.kystverket.no/data/navigationwarnings/navareaxix/` (HTTP 200, `1,355 ms`, 3 active JSON warnings with WKT geometry; Licence: NLOD, already used by CAELUS for Kystverket AIS).
  2. **Danish Maritime Authority (DMA) — Niord Public REST API:** `https://niord.dma.dk/rest/public/v1/messages` (HTTP 200, `1,786 ms`, 203 active JSON messages for Denmark/Greenland/Faroes; public keyless MSI REST API; verify DMA reuse terms before commercial launch).
  3. **Fintraffic Marine (Digitraffic) — Finnish AtoN Faults:** `https://meri.digitraffic.fi/api/aton/v1/faults` (HTTP 200, `475 ms`, 73 active GeoJSON faults; Licence: CC BY 4.0, already used by CAELUS for Digitraffic AIS).
  4. **Canadian Coast Guard (CCG) — NIS NAVWARN:** `https://nis.ccg-gcc.gc.ca/public/rest/messages/en/search` (returned HTTP 406 on `Accept: application/json`; needs Open Data WFS/Accept verification if NAVAREA XVII/XVIII coverage is wanted).
- **Coordinate & Issue-Time Parsing (`src/domain/navwarnings/parser.ts`):**
  - Parses explicit maritime coordinate pairs (NGA hyphenated DM/DMS, degree/minute/second symbols, space-separated NATO/Hellenic DMS, compact notation) and NGA DTG timestamps (`141000Z DEC 2026` -> ISO UTC).
  - Builds GeoJSON `Point`, `MultiPoint`, `LineString` (tracklines/cable ops), or closed `Polygon` (`AREA BOUNDED BY` / `BOUNDED BY`) strictly from parsed positions.
  - Warnings whose coordinates cannot be parsed are never dropped: `geometry` is strictly `null` and the warning remains attached to its `navarea`.

### Example Response — `GET /api/v1/navwarnings?lat=36.0&lon=-5.6&radiusNm=250`
```json
{
  "ok": true,
  "count": 1,
  "with_geometry_count": 1,
  "fetched_at": "2026-12-15T00:00:00.000Z",
  "sources": [
    { "id": "nga-msi", "url": "https://msi.nga.mil/api/publications/broadcast-warn?output=json&status=A", "count": 42, "ok": true },
    { "id": "sealagom-wwnws", "url": "https://www.sealagom.com/feeds/warnings.json", "count": 100, "ok": true }
  ],
  "warnings": [
    {
      "id": "nga:HYDROLANT:1234/26",
      "issuer": "NGA MSI (HYDROLANT)",
      "navarea": "HYDROLANT",
      "number": "1234/26",
      "issuedUtc": "2026-12-14T10:15:00.000Z",
      "title": "STRAIT OF GIBRALTAR — UNDERWATER OPERATIONS",
      "rawText": "STRAIT OF GIBRALTAR. UNDERWATER OPERATIONS IN AREA BOUNDED BY 35-58.0N 005-40.0W, 35-58.0N 005-20.0W, 35-50.0N 005-20.0W, 35-50.0N 005-40.0W.",
      "rawTextUrl": "https://msi.nga.mil/NavWarnings",
      "positions": [{ "lat": 35.96667, "lon": -5.66667, "raw": "35-58.0N 005-40.0W" }],
      "geometry": { "type": "Polygon", "coordinates": [[[-5.66667, 35.96667], [-5.33333, 35.96667], [-5.33333, 35.83333], [-5.66667, 35.83333], [-5.66667, 35.96667]]] },
      "source": "nga-msi"
    }
  ]
}
```

---

## 3. Port State Control (PSC) Regimes — All 9 Regional MoUs + USCG

- **File:** `src/domain/regulations/pscRegimes.json` (versioned, loaded by `src/domain/regulations/pscRegimes.ts` and served in `/api/v1/regulations/country` & `/api/v1/port-entry/requirements`).
- **Coverage Upgrade:** Expanded from **23 countries** (hardcoded map) to **141 member countries** across all 9 IMO-recognized regional PSC MoUs plus USCG:
  1. Paris MoU (`https://parismou.org/about-us/organisation`)
  2. Tokyo MoU (`https://www.tokyo-mou.org/organization/member_authorities.php`)
  3. Mediterranean MoU (`https://www.medmou.org`)
  4. Black Sea MoU (`https://www.bsmou.org/about-us/member-authorities/`)
  5. Indian Ocean MoU (`https://www.iomou.org/member-authorities`)
  6. Abuja MoU (`https://www.abujamou.org/member-states`)
  7. Caribbean MoU (`https://www.caribbeanmou.org/member-states`)
  8. Acuerdo de Viña del Mar (`https://www.acuerdolatino.int.ar/index.php/en/miembros`)
  9. Riyadh MoU (`https://www.riyadhmou.org/member-states`)
  10. United States Coast Guard (`https://www.dco.uscg.mil/Our-Organization/Assistant-Commandant-for-Prevention-Policy-CG-5P/Inspections-Compliance-CG-5PC-/Commercial-Vessel-Compliance/Foreign-Offshore-Compliance-Division/PSC/`)
- **Verification Invariant:** Automated tests enforce that every regime and every country entry carries a valid official `https://` source URL.

---

## 4. NGA World Port Index (Pub 150) — Build-Time Port Specifications

- **Upstream Source:** NGA Maritime Safety Information — World Port Index (Pub 150) via NGA official ArcGIS FeatureServer (`https://services.arcgis.com/hRUr1F8lE8Jq2uJo/arcgis/rest/services/World_Port_Index/FeatureServer/0`).
- **Licence:** Public Domain (US Government work).
- **Importer:** `scripts/import-wpi-pub150.mjs` -> generates `public/data/wpi_pub150_by_unlocode.json`.
- **UN/LOCODE Match Rate:** **2,003 / 3,669 WPI ports matched (54.6%)** against the 11,938-port `public/data/ports_index.json` using country-scoped name normalization + 50 km haversine coordinate confirmation.
- **Display & Disagreement Rule:** Displayed on the port page as `WPI (NGA), <edition date>`. Whenever WPI and another source (e.g., UN/LOCODE name/country or local harbour specification) disagree, `compareWpiField` renders **both** values with their respective sources rather than silently overriding either.

---

## 5. Offline Time Zone & User Preferred Units

- **Library:** `tz-lookup` (`CC0-1.0` Public Domain, zero network requests at runtime, zero GPL/AGPL dependencies).
- **Capabilities (`src/domain/ports/portLocaleUnits.ts`):**
  - Resolves IANA time zone and local clock directly from port coordinates (`lat, lon`).
  - Persists user-preferred units (`nm`/`km`, `kn`/`m/s`/`km/h`, `m`/`ft`, `°C`/`°F`, `USD`/`EUR`/`GBP`/`TRY`) in `localStorage` and converts port physical depths & tide ranges accordingly.

---

## 6. NASA GIBS WMTS — VIIRS Black Marble Night City Lights

- **Upstream Service (keyless, owner-approved 2026-12-21):** NASA Global Imagery Browse Services (GIBS) WMTS (`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`, max zoom `8`).
- **Licence:** U.S. Government public domain (NASA Earth Science Open Data Policy / CC0 equivalent); no restrictions on reuse provided no NASA endorsement is implied.
- **Attribution Displayed on Map:** *"We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)."*
- **Edge Proxy & Caching:** Served same-origin via `GET /api/v1/sea-layers/night-lights/:z/:y/:x` (`functions/api/v1/sea-layers/night-lights.ts`) with `Cache-Control: public, max-age=86400` and `Cross-Origin-Resource-Policy: same-origin` so strict CSP (`img-src 'self'`) and COEP (`require-corp`) stay intact. Only rendered in night lighting mode behind the `night_city_lights` flag.

### 6b. NASA GIBS WMTS — Blue Marble Next Generation (world stage land)

- **Upstream Service (keyless, same service as above):** `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`, max zoom `8`.
- **What:** a cloud-free picture of the whole Earth composed from MODIS (Terra) passes of 2004, 500 m per pixel. It is not a live image, and the screen names its year. No country or region is treated differently.
- **Licence:** U.S. Government public domain, as above. Named on the map as *"Land imagery: NASA Blue Marble, MODIS 2004, GIBS/ESDIS"*, only once a picture has arrived.
- **Edge Proxy & Caching:** `GET /api/v1/sea-layers/ground/:z/:y/:x` (`functions/api/v1/sea-layers/ground.ts`), kept for 30 days because the picture never changes. The browser asks only for tiles that touch land.
- **On the map (`src/world/layers/ground.ts`):** cut at the Natural Earth coast, so the sea stays the live wave light; full to zoom 8, gone at zoom 11 with the coarse coast. When a tile cannot be read, the plain land stays.
- **Looked at and left out:** EOX Sentinel-2 cloudless (10 m) needs a paid licence for commercial use.

### 6c. LINZ airborne laser survey and air photo — measured port of Tauranga (NZTRG)

- **Source (keyless, open):** Toitū Te Whenua Land Information New Zealand (LINZ), flown by BOPLASS and Woolpert: 1 m surface and ground heights (`https://registry.opendata.aws/nz-elevation/`) and 0.1 m air photo (`https://registry.opendata.aws/nz-imagery/`), both flown 11 February to 1 March 2025.
- **Licence:** CC BY 4.0. Source, licence and survey days are named on the screen while the port is drawn.
- **What:** `public/ports/NZTRG`: ground, buildings, containers, cranes and trees as solids (`port.pack`, its SHA-256 in `port.json`) and the photo in tiles. It is built once from the survey, not fetched live, and nothing goes to an outside service.
- **Measured and estimated:** places, heights and the colour of tops are measured. The colour of sides and of lower containers, and the shape of crane beams and leaves, are estimates and the screen says so. Ships that lay alongside that day are left out and the water under them is filled with the colour around it.
- **On the map (`src/world/layers/measuredPort.ts`):** fetched only from zoom 12.5 over the port, dropped below zoom 11. A further port is a new folder and one line in `MEASURED_PORTS`.

---

## 7. Port twin geometry: OpenStreetMap through Overpass (prompt 13, Track A4)

- **Endpoint & Terms:** `https://overpass-api.de/api/interpreter` (keyless public Overpass API, fair-use policy — sequential queries with a 10 s pause and backoff on HTTP 429/502/504), read once a week by `scripts/build-port-twin.mjs` (`.github/workflows/port-twin-osm.yml`, Mondays 03:17 UTC) using `CAELUS_EDGE_UA`.
- **What:** quays, piers, breakwaters and groynes (`man_made`), berths, anchorages and harbour basins (`seamark:type`), docks, harbour water and coastline inside each port twin box. Only `kind`, `name`, `ref` and the OSM id are kept.
- **Licence & Attribution:** Open Database License (ODbL 1.0). Both the published GeoJSON and `GET /api/v1/sea-twin/port-twin?layer=osm` include `attribution: "© OpenStreetMap contributors, ODbL"` alongside `source_url: "https://www.openstreetmap.org/copyright"`.
- **Ports:** Rotterdam (`NLRTM`), Singapore (`SGSIN`) and Houston (`USHOU`), one per continent, each inside a scored sea twin area. The weekly job queries them one at a time with a 10 s pause.
- **Adding a port twin (one list entry):** `PORT_TWINS` in `src/domain/seaTwin/portTwin.ts` is the single source of truth. Adding one `{ unlocode, name, area, box }` entry (inside an existing `SEA_TWIN_AREAS` box) automatically wires:
  1. `scripts/build-port-twin.mjs` (`loadPortTwins()` parses `PORT_TWINS` directly — no second list to update),
  2. `.github/workflows/port-twin-osm.yml` (publishes `port_twin_<unlocode>_osm.geojson` to `sea-twin-latest` and mirrors it to Cloudflare KV),
  3. `scripts/sea-twin-batch.ts` (publishes `port_twin_<unlocode>_ships.json`),
  4. `functions/api/v1/sea-twin/port-twin.ts` (accepts `?port=<UNLOCODE>&layer=osm|ships` and returns `status: "unknown"` / `NOT_MEASURED_YET` until the first publish completes), and
  5. `src/map/SeaTwinMapControl.tsx` (renders the port twin entry).
- **Published as:** `sea-twin-latest/port_twin_<unlocode>_osm.geojson`, served by `GET /api/v1/sea-twin/port-twin?port=<NLRTM|SGSIN|USHOU>&layer=osm` behind `sea_twin_beta`.
- **Ships:** `layer=ships` is the hourly AIS snapshot inside the same box from the sea twin run (Open Waters, keyless). It holds no MMSI or name. Since 21 Dec 2026 (owner's decision) it carries the IMO number when AIS sends one that passes the check digit, so the 3D view can draw a ship with its own model from the browser's model vault. A ship with no believable AIS length is drawn at its type's usual size and marked `lengthFromType`.
- **3D models:** on request ("show nearby ships as models"), up to 24 shown ships within 4 km of the view's centre are drawn as their own vault model, else their type's model from `public/assets/models`; ships of type "other" keep the drawn hull.
- **Time control:** the view moves ships only to horizons the port's sea twin area has measured, each with its measured p90 error ring; ships without a measured band stay where they were seen, faded.

## Liman giriş kurallarının resmî kaynakları (günlük denetim)

`.github/workflows/rule-sources-build.yml` her gün resmî metinlerin son değişiklik tarihini okur ve
`world-data-latest/rule-sources.json` dosyasını yayımlar. Anahtar, D1 ve yapay zekâ kullanmaz.

| Kaynak | Uç | Okunan |
| --- | --- | --- |
| ABD eCFR | `https://www.ecfr.gov/api/versioner/v1/versions/title-33.json` | `meta.latest_amendment_date` |
| AB Yayın Ofisi | `https://publications.europa.eu/webapi/rdf/sparql` | Son birleştirilmiş metnin tarihi ve yürürlük durumu |

- Resmî metin kuraldan yeniyse uygulama "Gözden geçirilmeli" yazar. Kural kendiliğinden değişmez.
- Bir kişi kuralı yeni metinle karşılaştırınca `src/domain/regulations/ruleReviews.json` dosyasına
  PR ile kayıt ekler: `source`, `version`, `reviewed_on`, `reviewed_by`, `note`. Eski kurallar Git geçmişinde durur.
- Aynı sunucuya sırayla sorulur, yavaş kaynağa en çok üç kez sorulur. Okunamayan kaynak işte uyarıdır; üç günden
  uzun süre okunamazsa ya da adres isteği reddederse iş kırmızı olur. Uygulama böyle bir kaynağa "bilinmiyor" der ve
  son okunduğu tarihi yazar.
- IMO, ILO, WHO ve KEGM sayfaları otomatik denetlenmez; uygulama bunu ve kuralın yazıldığı tarihi gösterir.

## Ülke resmî tatilleri (paketten, dış servis yok)

`scripts/build-holidays-pack.ts` her derlemede `date-holidays` npm paketinden ülke başına bir dosya üretir:
`/data/holidays/<ISO2>.json` ve `/data/holidays/index.json`. Kapsam: içinde bulunulan yıl ve sonraki iki yıl.

- **Lisans:** kod ISC, tatil verisi CC BY-SA. Her dosya `source`, `source_url` ve `license` taşır.
- **Kullanım:** sezon haritası. Ülkeler açık rotanın limanlarından gelir ya da kullanıcı seçer; hiçbir ülke varsayılmaz.
- Hilale bağlı dinî günler "tahmini" işaretlidir. Türkiye için tablonun kapsadığı yıllarda Diyanet takvimi geçerlidir.
- Takvimi okunamayan ya da dönemi kapsamayan ülke ekranda adıyla yazılır ve hesaba katılmaz.
- `rule-sources-build.yml` her gün npm kaydından paketin son sürümünü okur ve `holiday-calendar.json` yayımlar.
  `/api/v1/holidays/source` bunu sunar; ekran takvimin tarihini ve daha yeni sürüm olup olmadığını yazar.
  Yeni sürüm uygulamaya PR ve denetimlerle girer, kendiliğinden kurulmaz.

---

---

## 8. Agency offices around the world's ports: Overture Maps places

- **Source:** the monthly `places` theme of the Overture Maps Foundation (Linux Foundation), read without a key from its public Amazon S3 bucket by `scripts/extract-overture-places.py` in `.github/workflows/agency-offices-build.yml` (25th of each month).
- **What:** business listings within 30 km of a UN/LOCODE sea port whose own name says ship agency, shipping company, ship chandler or stevedore, in the words used around the world (`src/domain/agents/officeRules.ts`). Kept: name, position, address, business phone, website, and the day the source last confirmed the listing. No e-mail address and no person's name field is kept.
- **Licence:** CDLA-Permissive-2.0 (Meta, Microsoft and others) and Apache-2.0 (Foursquare, © Foursquare Labs, Inc.; transformed to the Overture schema and filtered here). See <https://docs.overturemaps.org/attribution>. Shown on the page as "Overture Maps" with the release.
- **Published as:** `world-data-latest/agency-offices.json`. The site build (`scripts/cf-workers-build.mjs`) takes it when it is newer than `public/data/agency-offices/` in the repository; a missing, thin or broken pack is refused. The browser loads only the 5-degree squares around the chosen port, so the Worker and D1 do no work.
- **Limits:** a listing is not a licence and not proof that the firm works today. Listings Overture itself gives less than an even chance are marked on the page. **Who handles which ship** comes only from ports that publish it (`data/lineups/`: Santos, Barcelona, and every Finnish port through Fintraffic); elsewhere the page says it is not known.
- **Barcelona:** Port de Barcelona Open Data, "Arrivals planned for the next 7 days", read live when the port is opened; nothing is stored in the repository. It names the agent, not a phone or an address. Licence CC BY-SA 4.0: the page names the port and links the licence, `/api/v1/entities` carries both in its `PORT_LINEUP_EXTRACTOR` source, and those `lineup_calls` rows are shared under the same licence. The port's firewall refuses GitHub's network (HTTP 500 with a block page, seen 24 December 2026), so `source-contracts` does not ask this source; if its columns change or it stops answering, the port page says that the list did not answer.

## 9. Coastal facilities and the port close up: Overture Maps base and buildings

- **Facilities:** `scripts/extract-overture-coast.py` reads piers, quays, ferry landings, marinas, ports, shipyards and terminals of the whole world from the monthly `base` and `places` themes (same public bucket and workflow as section 8). `scripts/build-coastal-places.ts` keeps the named ones at the water (`src/domain/coast/coastalPlaces.ts`), about 61,000, and writes `public/data/coastal-places/`: one file per 5-degree square and one per two letters for the search by name. Published as `world-data-latest/coastal-places.json`; a thin or broken pack is refused.
- **Nearest agent:** distance to the offices of section 8, nothing more. The page says that this does not make the agent the facility's own. Only a ship that the port's own list puts at that berth is shown as evidence of work there.
- **Map tiles:** `GET /api/tiles/earth/<release>/(base|buildings).pmtiles` passes byte ranges of Overture's own tile files through the Worker (`functions/api/tiles/_earth.ts`), kept in the edge cache. Real coastline, sea depth, piers, breakwaters and buildings; a building stands up only where the source gives its height. If the source is silent the map stays as it was without it.
- **Licence:** ODbL 1.0 (© OpenStreetMap contributors) for the base and most buildings, shown on the map as "© OpenStreetMap, Overture Maps"; places as in section 8.
- **Moving sea:** direction, height and period come from `/api/v1/sea-state`. If it has no waves, the height is that of the nearest cell of the world wave grid (NOAA GFS-Wave, 2.5 degrees) with its distance written beside it, and the direction is that of the wind. The length of the crests is drawn larger than life. Without a height or a direction the water lies still.

## 10. World coastline for sea routes: OpenStreetMap land polygons

- **Source (built once, no live call):** "geo-maps earth-lands-100m" 0.6.0 (`https://github.com/simonepri/geo-maps`, November 2017), the OpenStreetMap coastline as land polygons with a 100 m tolerance. `scripts/build-coast-pack.mjs` thins it out into `public/geo/coast-pack.json`, which the app reads on the first route; the SHA-256 of the source file is in the pack. The desktop installer leaves it out for its size and downloads it on the first route.
- **Licence & Attribution:** Open Database License (ODbL 1.0), © OpenStreetMap contributors. The pack is a derived database under the same licence, and the route page names the source.
- **What it is for:** every sea route is checked against it and drawn around it (`src/domain/voyage/landFreeRoute.ts`). Where no way over water is found, the screens show a warning and no distance or time.
- **Limits:** near the lanes and the seaports the shape is kept to about 220 m and islets under about 1 km are left out; elsewhere it is kept to about 1.7 km and 5 km. Harbour works built since 2017 are missing. Rivers and lakes are not in it, so inland ports have no route. The Suez, Panama and Kiel canals follow the Eurostat network's own line. Depths are not checked. For planning distances, not for navigation.
- **Looked at and left out:** Natural Earth 1:10m is up to 7 NM off in the Dardanelles; GSHHG is LGPL, so it was used only outside the repository as an independent check.
