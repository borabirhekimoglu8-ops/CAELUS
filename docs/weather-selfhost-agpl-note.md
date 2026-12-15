# AGPL-3.0 Network-Service Boundary & Data Licence Note (Track 0 — Self-Hosted Weather)

## 1. Why CAELUS Leaves `api.open-meteo.com`
Open-Meteo's free hosted endpoint (`api.open-meteo.com` / `marine-api.open-meteo.com`) is licensed for **non-commercial use only** and caps daily usage. The underlying meteorological datasets it redistributes on AWS Open Data (`s3://openmeteo`, `--no-sign-request`) are openly licensed for commercial use (**CC BY 4.0** for Open-Meteo processed data & ECMWF Open Data, **US Public Domain** for NOAA GFS / WaveWatch III).

## 2. AGPL-3.0 Software Isolation Boundary (Same Pattern as `AIS-catcher` in PR #105)
- The upstream Open-Meteo server binary (`ghcr.io/open-meteo/open-meteo:latest`) is licensed under **AGPL-3.0**.
- CAELUS **never vendors, compiles, statically links, dynamically links, imports, or bundles** any Open-Meteo source code or library into the CAELUS repository, Cloudflare Worker, frontend bundle, or Rust crates (`cargo deny check licenses` and CycloneDX 1.5 SBOM remain strictly **0 GPL/LGPL/AGPL**).
- Open-Meteo runs exclusively as an **external, unmodified network service** on the operator's Ubuntu host (`deploy/weather/docker-compose.yml`), communicating with CAELUS solely over standard HTTP JSON APIs via Cloudflare Tunnel (`cloudflared`, **Apache-2.0**).
- **AGPL §13 Duty:** Because the upstream container image is run **unmodified**, no derivative source exists. If CAELUS ever modifies the Open-Meteo server code in the future, those modifications must be published under AGPL-3.0 as required by §13.

## 3. Mandatory Data Attribution (CC BY 4.0)
Every CAELUS weather and sea-state response attaches:
> `"Weather data by Open-Meteo.com (CC BY 4.0), ECMWF (CC BY 4.0) & NOAA NCEP (Public Domain)"`
alongside model name, model run time (`model_run_utc`), valid time (`valid_utc`), source path (`self-host` / `fallback` / `cache`), and trust dot (`green` / `amber` / `grey`).
