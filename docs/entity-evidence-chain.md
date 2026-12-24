# CAELUS Port Entity Evidence Chain — Architecture, Sources & Terms

This document describes the evidence-chain model, keyless source agent modules, D1 schema (`db/d1/0002_port_entities_evidence.sql`), trust mechanisms, and derived views implemented for `/api/v1/entities`.

---

## 1. Core Verification & Decay Rule (`src/domain/entities/evidenceChain.ts`)

- **Entity kinds:** `agent`, `authority`, `operator`, `tug`, `pilot`, `terminal`, `chandler`.
- **Independent evidence kinds:** `registry`, `map`, `activity`, `document`, `association`, `claimed`, `radio_licence`.
- **Verified status requires ALL THREE conditions:**
  1. At least **2 distinct independent evidence kinds** (`distinctKinds.length >= 2`).
  2. At least one evidence item of kind **`activity`** or **`document`**.
  3. Newest evidence observed within **180 days** (`daysSinceNewest <= 180`).
- **Decay (> 180 days):** Shown faded (`faded: true`, `status: 'stale'`, `verified: false`) with `"last evidence N days ago"`. Never shown as current or verified silently.
- **Map-only prohibition:** Any entity backed exclusively by `'map'` evidence (e.g., OSM Overpass only) is **strictly never verified** (`verified: false`, `reason: 'map_only_never_verified'`).

---

## 2. Keyless Source Agent Modules (`functions/api/v1/entities/_sources/`)

1. **`aisDwell.ts` — AIS Service Vessel Behaviour (Types 50/51/52/53/55):**
   - Tracks pilot (`50`), SAR (`51`), tug (`52`), port tender (`53`), and law enforcement (`55`) vessels dwelling within 15 km of the port on **≥ 5 distinct UTC calendar days in 30 days** -> emits `'activity'` evidence.
   - Where the vessel operator cannot be resolved from public registries, displays `"<role> operator unknown, vessel name <X>"` honestly.
2. **`ituMars.ts` — ITU MARS Coast Stations (`https://mmsapp.itu.int/mmsapp/CoastStation/list`):**
   - Polite cached lookup (24h isolate cache) returning coast radio, DSC watch, and VTS stations per country -> emits `'radio_licence'` evidence. Respects Azure WAF rate limits without bypassing them.
3. **`lineups.ts` — Configurable Port Line-Up Extractors (`data/lineups/<UNLOCODE>.json`):**
   - Each extracted row emits `'activity'` evidence for both the shipping agent and the ship operator.
   - Includes a `"propose extractor"` endpoint (`POST /api/v1/entities/lineups/propose`) that generates candidate configs with `status: 'pending_approval'` and `approved: false`; extraction remains blocked until an authorized human calls `POST /api/v1/entities/lineups/approve`.
4. **`fonasba.ts` — FONASBA National Associations (`https://www.fonasba.com/fonasba-member/fonasba-membership-list/`):**
   - Parses the public FONASBA membership directory (cached 24h, covering 50+ countries including all 3 Turkish associations) -> emits `'association'` evidence.
5. **`openRegistries.ts` — Keyless Company Registers (NACE 52.22 & Equivalents + GLEIF LEI):**
   - Norway Brønnøysund (`data.brreg.no`, NACE 52.22, NLOD)
   - Finland PRH Open Data YTJ v3 (`avoindata.prh.fi`, TOL 52220, CC BY 4.0)
   - Estonia e-Business Register Äriregister (`ariregister.rik.ee`)
   - Denmark CVR (`cvrapi.dk`, graceful quota handling)
   - France INSEE SIRENE (`recherche-entreprises.api.gouv.fr`, NAF 52.22Z, Licence Ouverte)
   - Global GLEIF LEI API v1 (`api.gleif.org`, CC0) with local-language query terms storing original text + English translation.
6. **`documentsEvidence.ts` — Uploaded SOF / NOR / DA Documents:**
   - Strictly gated on explicit owner consent (`consentToShareEvidence: true`); emits `'document'` evidence linked to the port call.

---

## 3. Eleven Openly Published Port Line-Up Configs (`data/lineups/`)

| UN/LOCODE | Port | Source | Format | Terms / Licence |
|---|---|---|---|---|
| `BRSSZ` | Santos, Brazil | Autoridade Portuária de Santos (`portodesantos.com.br/.../navios-esperados-carga/`) | HTML Table | Public Brazilian Government Operational Data (LAI 12.527/2011) |
| `FIHEL` | Helsinki, Finland | Fintraffic Digitraffic Port Call API v1 (`meri.digitraffic.fi`) | JSON | CC BY 4.0 (attribution: Fintraffic / Digitraffic.fi) |
| `FIKTK` | HaminaKotka, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FITKU` | Turku, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FIOUL` | Oulu, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FIRAU` | Rauma, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FIPOR` | Pori, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FIKOK` | Kokkola, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FINLI` | Naantali, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `FIKEM` | Kemi, Finland | Fintraffic Digitraffic Port Call API v1 | JSON | CC BY 4.0 |
| `ESBCN` | Barcelona, Spain | Port de Barcelona Open Data, arrivals planned for the next 7 days (`opendata.portdebarcelona.cat`) | CSV | CC BY-SA 4.0 (attribution: Port de Barcelona; a list derived from it is shared under the same licence) |

---

## 4. Derived Views & Trust Mechanisms

- **Derived Views (`computeDerivedPortViews`):**
  - **Ranked Agents:** evidence-weighted 90-day activity + line-up market share `%`.
  - **Customers & Sales Radar:** operators calling in 90 days + call counts + next expected arrival; alerts `"operator X's ship arrives in N days, no agent known"` for expected arrivals within 7 days lacking an agent.
  - **Competitors:** computed for agents (same port), ferry operators (same corridor), and shipowners (same ship type + ±25% GT band calling same ports).
  - **Authorities for This Ship:** computed by ship type, cargo hazard, and flag with ITU MARS `radio_licence` and official-domain evidence links.
- **No-Email Profile Claim (`POST /api/v1/entities/claim`):**
  - Verifies domain ownership via DNS TXT (`caelus-verify=<token>` checked over Cloudflare DoH) or `<meta name="caelus-verify" content="<token>">` on the company homepage. Contact edits are labelled `"provided by the company"`.
- **Port-Call-Gated Ratings (`POST /api/v1/entities/rate`):**
  - Returns HTTP `403 RATING_REQUIRES_VERIFIED_PORT_CALL` unless a real port call linking the agent and port exists in uploaded `'document'` evidence or port line-up `'activity'` evidence.
