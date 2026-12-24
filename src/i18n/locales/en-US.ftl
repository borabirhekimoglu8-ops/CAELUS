# CAELUS OS — English (en-US) Project Fluent Localization Bundle
# Zero-Missing Parity | WCAG AAA Corporate Maritime Terminology

# --- Core Fail-Closed & Provenance ---
status-no-data = NO DATA
btn-provenance = PROOF
btn-close = CLOSE
btn-reset = RESET
btn-upload = CHOOSE FILE
status-unselected = UNSELECTED
status-loading-module = LOADING MODULE...
status-loading-drawer = LOADING DRAWER...

# --- CARBON Typed Diagnostics (CaelusDiagnostic) ---
diag-fail-closed-data-missing = No checked local data yet. Nothing is shown until it arrives.
diag-z3-berth-loa-exceeded = Berth LOA limit exceeded ({ $port_unlocode }): IMO { $vessel_imo } ({ $vessel_loa_m } m > { $berth_max_loa_m } m).
diag-colreg-rule19-visibility = COLREG Rule 19 Restricted Visibility: { $visibility_nm } NM (< { $threshold_nm } NM). Recommended safe speed: { $recommended_safe_speed_kn } kn.
diag-z3-ukc-insufficient = Under-keel clearance (UKC) insufficient ({ $corridor }): { $effective_ukc_m } m < { $required_ukc_m } m.
diag-z3-draft-exceeded = Vessel draft exceeds berth depth ({ $port_unlocode }): { $vessel_draft_m } m > { $max_depth_m } m.
diag-z3-sat-cleared = Safety and coastal berth constraints verified ({ $corridor }).
diag-z3-unknown-rejected = Constraint verifier rejected indeterminate state — fail-closed lock active.
diag-z3-ukc-below-minimum = Effective under-keel clearance ({ $effective_ukc_m } m) at { $port_unlocode } is below required minimum ({ $required_min_ukc_m } m).
diag-stcw-double-watch-required = STCW watchkeeping fatigue limit exceeded ({ $daily_nav_hours } h > { $stcw_limit_hours } h): at least 2 bridge watches are required.
diag-vault-hash-tamper-detected = VAULT TAMPER DETECTED ({ $record_id }): Expected digest { $expected_sha256 }, observed { $actual_sha256 }. System halted fail-closed.
diag-lean4-proof-rejected = LEAN 4 PROOF REJECTED ({ $theorem_name }): Candidate proposal ({ $proposal_sha256 }) failed formal kernel verification. State mutation blocked.
diag-lean4-kernel-timeout = LEAN 4 KERNEL TIMEOUT ({ $theorem_name }): Proof check exceeded { $timeout_ms } ms ceiling. System locked fail-closed.
diag-crypto-signature-invalid = CRYPTOGRAPHIC SIGNATURE INVALID ({ $record_id }): F*-verified Ed25519 check failed at Merkle height { $merkle_height }.
diag-tla-trace-invariant-breach = TLA+ TRACE INVARIANT BREACH ({ $invariant_name }): Execution step { $state_step } violated the formal protocol specification.
diag-spark-berth-ukc-rejected = ADA SPARK BERTH SAFETY REJECTED (IMO { $vessel_imo }, { $port_unlocode }): Effective UKC ({ $effective_ukc_mm } mm) or hull envelope violates minimum limits ({ $min_ukc_mm } mm).
diag-spark-colreg19-rejected = ADA SPARK COLREG RULE 19 REJECTED ({ $visibility_mnm } mNM): Speed ({ $safe_speed_ckn } ckn) exceeds restricted-visibility cap (0.85 × { $rec_speed_ckn } ckn).
diag-spark-imo-checkdigit-invalid = ADA SPARK IMO CHECK-DIGIT REJECTED ({ $imo_candidate }): Modulo-10 verification failed.
diag-daemon-disconnected = LOCAL ENGINE OFF
diag-daemon-connected = 127.0.0.1:8787 • { $transport } • { $count ->
    [one] 1 RECORD
   *[other] { $count } RECORDS
}
diag-airgap-enforced = AIR-GAP
diag-airgap-open = OPEN NET

# --- Persistent 48px Command Header & Breadcrumbs ---
header-region-aria = Global Command and Telemetry Header
header-brand-wordmark = CAELUS
header-brand-tagline = MARITIME COMMAND
header-corridor-label = CORRIDOR
header-distance-label = DISTANCE
header-imo-label = IMO
header-vram-title = GPU Memory Target: < { $target } MiB (Cap { $budget } MiB) · Toggle Forensic HUD
header-freshness-live = LIVE · { $age }
header-freshness-stale = CACHED · { $age }
header-freshness-4d = 4D TRACK · OFFLINE
header-freshness-live-title = Live telemetry stream
header-freshness-stale-title = Cached or delayed telemetry ({ $age })
header-freshness-4d-title = 4D offline voyage replay mode
header-redaction-active = REDACTED
header-redaction-idle = SHIFT+P
header-redaction-title = Redact Commercial Secrets (Shift+P)
header-board-mode = BOARD
header-board-title = Executive Board Presentation Mode
header-hud-label = HUD
header-hud-title = Live Forensic Audit HUD (FPS / Memory / GPU / Network)
header-cmd-label = Quick jump
header-cmd-title = Quick jump (Ctrl+K)
header-daemon-aria = Local vault daemon provenance seal
header-lang-title = Interface and Report Language (TR / EN / EL / FR)
breadcrumb-aria = Port and Vessel Hierarchy Breadcrumb
breadcrumb-port-authority = Port Authority
breadcrumb-coastal-facility = Coastal Facility
breadcrumb-berth = Berth
breadcrumb-vessel = Vessel
breadcrumb-unassigned-authority = No port chosen yet
breadcrumb-unassigned-facility = Terminal Pending
breadcrumb-unassigned-berth = Berth Pending
breadcrumb-unassigned-vessel = No vessel chosen

# --- Left Collapsible Navigation Rail (56px <-> 240px) ---
rail-aria = Primary Workspace Navigation
rail-expand = Expand Navigation Rail
rail-collapse = Collapse Navigation Rail
rail-more = More
rail-section-plan = Plan
rail-section-watch = Monitor
rail-section-ports = Ports
rail-section-reports = Reports
rail-section-lab = Lab
rail-domain-globe = 3D/4D Globe & Bridge
rail-domain-fleet = Fleet & 360° Studio
rail-domain-ports-authorities = Ports & Authorities
rail-domain-manifests-commercial = Manifests & Commercial
rail-domain-executive-finance = Executive Finance
rail-domain-local-vault = Local Vault & CAELUS Core

# --- Role Profiles (M47) ---
role-group-aria = Operational Role Profile
role-executive = Executive
role-bridge = Operations / Captain
role-compliance = Compliance / Class

# --- Slot Headings & Contextual Inspector Drawer ---
slot-show-all-roles = Show All Roles ({ $visible }/{ $total })
slot-role-filtered = Role Filter: { $role } ({ $visible }/{ $total })
slot-chrome-title = Global Command & Workspace Chrome
slot-bridge-inspector-title = Bridge Contextual Inspector
slot-bridge-inspector-toggle = Bridge Inspector
slot-bridge-inspector-resize-aria = Resize right contextual inspector drawer
slot-ports-title = Ports, Agency & Authorities Modules
slot-ports-subtitle = Customs, port dues, agency scorecards, and contracts bound to active UN/LOCODE pair
slot-manifests-title = Manifests, Passenger & Commercial Operations
slot-manifests-subtitle = Onboard comfort, seat occupancy, boarding flow, and fare yield bound to active voyage
slot-executive-title = Executive, Finance & Fleet Feasibility
slot-executive-subtitle = Debt service, 90-day cash buffer, CSV variance, sensitivity tornado, and A/B vessel comparison
slot-vault-title = Corporate Memory, Local Vault & CAELUS Core

# --- Provenance Popover ---
prov-dialog-aria = Source Verification and Data Lineage
prov-seal-heading = PROVENANCE SEAL • { $tier }
prov-status-label = STATUS
prov-status-fresh = FRESH (VERIFIED)
prov-status-stale = STALE (TTL EXCEEDED)
prov-uri-label = URI
prov-utc-label = UTC
prov-sha-label = SHA-256
prov-lineage-heading = FORMULA LINEAGE

# --- Command Palette OS (Ctrl+K Fuzzy Search) ---
cmd-dialog-aria = CAELUS Command Palette
cmd-search-aria = Search ports, vessels, modules, or commands
cmd-search-placeholder = Search a port, a vessel (IMO) or a screen (Ctrl+K)
cmd-airgap-btn = AIR-GAP: { $state }
cmd-airgap-locked = LOCKED
cmd-airgap-open = OPEN
cmd-privacy-btn = REDACTION CURTAIN (SHIFT+P)
cmd-close-btn = CLOSE (ESC)
cmd-section-modules = OPERATIONAL MODULES (M01–M50)
cmd-section-ports = PORTS (UN/LOCODE)
cmd-section-vessels = REGISTERED VESSELS (IMO)
cmd-section-actions = QUICK ACTIONS
cmd-section-vault = LOCAL VAULT RECORDS
cmd-daemon-unreachable = Local CAELUS daemon (127.0.0.1:8787) unreachable — offline index active.
cmd-no-results = No matching ports, IMO vessels, modules, or vault records found.
cmd-action-lock-toggle = Toggle Plan Lock (M48)
cmd-action-copy-5line = Copy 5-Line Summary (M46)
cmd-action-print-a4 = Print White A4 Executive Summary (M25)
cmd-action-print-auth = Print Redacted Technical Authority File (M31)
cmd-action-cycle-lang = Switch Language (TR / EN / EL / FR)

# --- Local Offline File Dropzones (M38 & M45) ---
dropzone-m38-prompt = Drop or select local agency contract JSON or PDF metadata file
dropzone-m38-loaded = Loaded: { $filename } • Expiry: { $expiry } • SLA: { $sla } d
dropzone-m38-invalid = Invalid contract file — JSON/PDF metadata with `expiryDateIso` (YYYY-MM-DD) required.
dropzone-m45-prompt = Drop or select local actual voyage CSV file
dropzone-m45-loaded = Loaded: { $filename } • { $rows } voyage rows • Mean variance: { $variance }%
dropzone-m45-invalid = Invalid voyage CSV — at least 1 numeric variance row is required.
dropzone-clear = CLEAR

# --- Charts (SensitivityTornadoChart & AbSplitComparePanel) ---
chart-tornado-title = Sensitivity Tornado Chart (±15% Shock)
chart-tornado-empty-title = SENSITIVITY TORNADO CHART
chart-tornado-empty-hint = Select origin/destination ports and a vessel to evaluate sensitivity.
chart-tornado-most-fragile = Most sensitive driver
chart-tornado-base-margin = BASE MARGIN
chart-tornado-driver-load = Load Factor (±15%)
chart-tornado-driver-fare = Average Ticket Fare (±15%)
chart-tornado-driver-fuel = Fuel Unit Price (±15%)
chart-tornado-driver-dues = Port Dues (±15%)
chart-tornado-driver-ets = EU ETS Carbon Cost (±15%)
chart-ab-title = A/B Split Compare (Dual-IMO Instant Δ)
chart-ab-select-aria = Comparison Vessel B
chart-ab-select-placeholder = Select Vessel B (IMO)...
chart-ab-col-metric = METRIC
chart-ab-col-delta = Δ (B − A)
chart-ab-row-draft = Vessel Draft
chart-ab-row-pax = Passenger Capacity
chart-ab-row-duration = One-Way Duration
chart-ab-row-fuel = One-Way Fuel Cost

# --- Units ---
unit-score-100 = /100
unit-eur-nm = €/NM
unit-min = min
unit-eur = €
unit-pct = %
unit-eur-day = €/day
unit-days-yr = days/yr
unit-hours-day = hr/day
unit-nm = NM
unit-days = days
unit-records = records
unit-vhf = VHF Ch
unit-kn = kn
unit-eur-yr = €/yr
unit-m-ukc = m UKC
unit-fal = FAL Forms
unit-pax-leg = PAX/leg
unit-a4-page = A4 Page
unit-eur-yr-risk = €/yr risk
unit-pts-threshold = pts margin
unit-eur-yr-net = €/yr net
unit-m-loa = m LOA
unit-vault-rec = vault rec
unit-jurisdictions = jurisdictions
unit-data-nodes = data nodes
unit-pax-day = PAX/day
unit-langs = locales active
unit-m-depth = m depth
unit-scenarios = scenarios
unit-notes = notes
unit-live-src = live source
unit-pct-local = % local
unit-pct-var = % variance
unit-lines = lines
unit-role-profiles = role profiles
unit-steps = steps
unit-line = line
unit-locked = LOCKED
unit-open = OPEN

# --- 50 Vision Modules (M01–M50) ---
mod-m01-title = Onboard Passenger Comfort Index
mod-m01-sub = Real-time comfort index driven by wave height (Hs) and LOA
mod-m01-detail = Wave { $wave } m • LOA { $loa } m
mod-m01-wait = Choose a route and a vessel to see this

mod-m02-title = Family & Senior Comfort Score
mod-m02-sub = Motion sensitivity & gangway accessibility (-12pt swell penalty)
mod-m02-detail-calm = Smooth passage profile
mod-m02-detail-assist = Additional cabin assistance recommended
mod-m02-wait = No vessel selected

mod-m03-title = Ticket Fare Value per Nautical Mile
mod-m03-sub = Average passenger fare normalized per nautical mile (EUR/NM)
mod-m03-detail = { $origin } → { $dest } ({ $dist } NM)
mod-m03-wait = No UN/LOCODE corridor selected

mod-m04-title = Sailing Duration & Sun/Scenic Profile
mod-m04-sub = One-way crossing time and dynamic corridor latitude sweep
mod-m04-detail = Latitude { $lat1 }° → { $lat2 }°
mod-m04-wait = No corridor coordinates

mod-m05-title = Terminal Walking & Turnaround Flow
mod-m05-sub = Gate-to-berth passenger transfer flow within turnaround window
mod-m05-detail = { $origin } & { $dest } terminal turnaround
mod-m05-wait = Awaiting port pair data

mod-m06-title = Tour Operator 30-PAX Group Quote
mod-m06-sub = Reference 30-passenger group fare with 12% volume discount
mod-m06-detail = 30 PAX one-way group quotation
mod-m06-wait = Choose a route and a vessel to see this

mod-m07-title = Seat Occupancy Heatmap vs Break-Even
mod-m07-sub = Target load factor compared against operational break-even threshold
mod-m07-detail = Break-even threshold: { $bep }%
mod-m07-wait = Corridor not yet evaluated

mod-m08-title = Cancellation & 6% Refund Sensitivity
mod-m08-sub = Weather or schedule-induced 6% daily ticket refund reserve
mod-m08-detail = Refund exposure on daily gross ticket revenue
mod-m08-wait = No revenue data

mod-m09-title = Baggage & Vehicle Boarding Duration
mod-m09-sub = Estimated embarkation/disembarkation window by PAX and Ro-Ro ramp
mod-m09-detail-roro = Ro-Ro capacity: { $cars } vehicles
mod-m09-detail-pax = Passenger-only (no Ro-Ro ramp)
mod-m09-wait = No vessel selected

mod-m10-title = Season Opening & Closing Countdown
mod-m10-sub = Annual operational density across 215 scheduled operating days
mod-m10-detail = { $origin }-{ $dest } seasonal schedule
mod-m10-wait = Choose a route to see this

mod-m11-title = STCW Crew Fatigue & Double-Watch Balance
mod-m11-sub = Daily bridge watchload against STCW rest limits (>11h double-watch)
mod-m11-detail-ok = Compliant with STCW 10h minimum rest
mod-m11-detail-warn = Double-watch crew rotation required
mod-m11-wait = No voyage schedule active

mod-m12-title = Port Wind & Wave Berthing Risk Score
mod-m12-sub = Combined crosswind and swell berthing difficulty score
mod-m12-detail = Wind { $wind } kn • Wave { $wave } m
mod-m12-wait = No port selected

mod-weather-unknown = No weather data
mod-m13-title = Visibility & COLREG Rule 19 Fog Strip
mod-m13-sub = Restricted visibility monitoring (<2.0 NM threshold)
mod-m13-detail-clear = Clear visibility — standard radar watch
mod-m13-detail-fog = Restricted visibility — radar + fog signals
mod-m13-wait = Choose a route to see this

mod-m14-title = Fuel Bunkering Interval Timer
mod-m14-sub = Estimated days between bunker calls from daily consumption
mod-m14-detail = Burn per round trip: { $fuelKg } kg
mod-m14-wait = No fuel profile

mod-m15-title = Captain Port Memory Notebook
mod-m15-sub = Berth and approach notes synced to local vault records
mod-m15-detail-ok = Vault inbox: { $inbox }
mod-m15-wait = Local engine not connected

mod-m16-title = Dynamic MRCC & VHF Ch 16 Emergency Card
mod-m16-sub = Country-pair MRCC readiness and VHF Channel 16 guard
mod-m16-detail = Country pair: { $c1 } ↔ { $c2 } MRCC
mod-m16-wait = Awaiting dynamic UN/LOCODE pair

mod-m17-title = Heavy Weather Safe Speed & Contingency
mod-m17-sub = Reduced safe speed (0.85x) mitigating wave slamming and fuel load
mod-m17-detail = Nominal { $nominal } kn → Storm safe speed (-15%)
mod-m17-wait = No speed profile

mod-m18-title = Class Survey & Annual Drydock Budget
mod-m18-sub = Classification society annual survey and drydock reserve
mod-m18-detail = IMO { $imo } • Class: { $society }
mod-m18-wait = No IMO vessel selected

mod-m19-title = Night Navigation Effective UKC Margin
mod-m19-sub = Effective under-keel clearance vs minimum safety threshold
mod-m19-detail = Required min UKC: { $minUkc } m
mod-m19-wait = Awaiting bathymetry profile

mod-m20-title = Port Authority IMO FAL 1–7 Readiness Pack
mod-m20-sub = IMO FAL Convention Forms 1–7 clearance checklist
mod-m20-detail = { $origin } → { $dest } (IMO { $imo })
mod-m20-wait = Choose a route and a vessel to see this

mod-m21-title = Bank Loan & Net Operating Surplus Plan
mod-m21-sub = Annual net debt service capacity after class & drydock reserves
mod-m21-detail = 215 operating days − annual class/maintenance
mod-m21-wait = Choose a route and a vessel to see this

mod-m22-title = Equity Partnership Split Simulator
mod-m22-sub = Annual net distribution estimate for { $share }% equity share
mod-m22-detail = Selected equity share: { $share }%
mod-m22-action-60 = SET 60%
mod-m22-action-50 = SET 50%

mod-m23-title = First 90-Day Working Capital Buffer
mod-m23-sub = Launch reserve covering 90d fuel, port dues, ETS, and initial maintenance
mod-m23-detail = 90-day working capital liquidity reserve
mod-m23-wait = Missing financial inputs

mod-m24-title = Charter vs Purchase Break-Even Point
mod-m24-sub = Required daily break-even passengers per leg
mod-m24-detail = Break-even load factor: { $bep }%
mod-m24-wait = Choose a route to see this

mod-m25-title = Investor 1-Page Summary (White A4)
mod-m25-sub = Clean White A4 executive print layout with SHA-256 verification seal
mod-m25-detail = Print directly in monochrome A4 executive layout
mod-m25-action = PRINT A4
mod-m25-toast = White A4 Executive Summary sent to print dialog.

mod-m26-title = 15% Fuel / FX Shock EBITDA Shield
mod-m26-sub = Annual EBITDA exposure under a 15% fuel or FX shock
mod-m26-detail = Base fuel price: { $fuelPrice } €/ton

mod-m27-title = New Route Launch Cost Checklist
mod-m27-sub = Initial 30-day port dues deposit plus 18% class mobilization budget
mod-m27-detail = { $origin } → { $dest } launch items
mod-m27-wait = No corridor selected

mod-m28-title = Fleet Expansion Trigger Roadmap
mod-m28-sub = Second-vessel capacity trigger (distance to 82% load factor)
mod-m28-detail-triggered = Second-vessel capacity trigger EXCEEDED
mod-m28-detail-band = Within single-vessel capacity band
mod-m28-wait = No occupancy data

mod-m29-title = H&M + P&I Insurance Benchmark
mod-m29-sub = Annual hull, machinery, and P&I estimate scaled by LOA
mod-m29-detail = IMO { $imo } • LOA { $loa } m
mod-m29-wait = No IMO vessel selected

mod-m30-title = Annual Net Revenue Target Tracker
mod-m30-sub = Six-channel annual net collection projection
mod-m30-detail = Weighted channel commission: { $comm }%
mod-m30-wait = Awaiting commercial model

mod-m31-title = Redacted Technical Authority File
mod-m31-sub = Pure technical port filing with EBITDA, profit, and commissions redacted
mod-m31-detail = Technical particulars only under Shift+P (Draft { $draft } m)
mod-m31-wait = Choose a route and a vessel to see this
mod-m31-action = PRINT TECHNICAL
mod-m31-toast = Redacted technical authority file prepared for print.

mod-m32-title = Agency Performance Scorecard
mod-m32-sub = Verified port agency registries from local vault records
mod-m32-detail = { $origin } / { $dest } vault query
mod-m32-wait = Awaiting port code

mod-m33-title = Customs & Passport Queue Forecast
mod-m33-sub = Estimated booth queue time by border regime and PAX load
mod-m33-detail-intl = International crossing ({ $c1 } → { $c2 })
mod-m33-detail-dom = Domestic cabotage corridor ({ $c1 })
mod-m33-wait = No corridor selected

mod-m34-title = Bilateral Timezone & Holiday Calendar
mod-m34-sub = Dynamic ISO-3166 origin-destination jurisdiction pairing
mod-m34-detail = { $c1 } ({ $origin }) ↔ { $c2 } ({ $dest })
mod-m34-wait = Awaiting country pair

mod-m35-title = Daily Port Dues Comparison Table
mod-m35-sub = Combined daily berth, light, and pilotage dues
mod-m35-detail = { $origin } + { $dest } combined dues
mod-m35-wait = Route not evaluated

mod-m36-title = Regional Events & Festival Markers
mod-m36-sub = Demand peak matching against local vault calendar files
mod-m36-detail = Drop local CSV/ICS calendar files into vault inbox

mod-m37-title = Municipality & Local Authority Briefing
mod-m37-sub = Estimated daily passenger throughput and coastal economic footprint
mod-m37-detail = { $originName } ↔ { $destName }
mod-m37-wait = Choose a route to see this

mod-m38-title = Agency Contract Expiry Tracker
mod-m38-sub = Contract renewal & SLA notice countdown (Fail-Closed local inbox)
mod-m38-wait = Load local contract JSON/PDF metadata to activate (NO DATA)

mod-m39-title = Quad-Lingual Passenger Tariff Export
mod-m39-sub = Synchronized TR / EN / EL / FR passenger tariff and timetable sheet
mod-m39-detail = Active fare: { $fare } € • 4 locale templates ready
mod-m39-wait = TR / EN / EL / FR localization suite active

mod-m40-title = Port Bunkering & Minimum Depth Notes
mod-m40-sub = Minimum controlling depth across origin and destination berths
mod-m40-detail = { $origin } ({ $d1 } m) / { $dest } ({ $d2 } m)
mod-m40-wait = Awaiting port depth data

mod-m41-title = Scenario Folder & Active Plan Switcher
mod-m41-sub = Active scenario tag and local workspace versioning
mod-m41-label = SCENARIO
mod-m41-detail = Active folder: { $name }

mod-m42-title = Decision Notes Drawer
mod-m42-sub = Timestamped parameter rationale sealed to session memory
mod-m42-btn = NOTES ({ $count })
mod-m42-placeholder = Record decision rationale...
mod-m42-aria = Decision rationale input
mod-m42-seal-btn = SEAL NOTE
mod-m42-toast = Decision note sealed to scenario log.
mod-m42-empty = No decision notes recorded yet.

mod-m43-title = Morning 60-Second Operational Brief
mod-m43-sub = Active corridor, wind state, and local daemon verification
mod-m43-btn = 60S BRIEF
mod-m43-detail = { $origin }→{ $dest } • Wind { $wind } kn
mod-m43-wait = Brief activates once a corridor is selected

mod-m44-title = Local Offline Voice Deck Log
mod-m44-sub = 100% local offline voice deck logbook (zero cloud calls)
mod-m44-btn = VOICE LOG
mod-m44-detail = Air-gap compliant — zero external voice calls
mod-m44-toast = Local offline voice deck logbook opened.

mod-m45-title = Planned vs Actual Voyage CSV Variance
mod-m45-sub = Deterministic variance computation from local actual voyage CSV (Fail-Closed)
mod-m45-wait = Load local actual voyage CSV to evaluate variance (NO DATA)

mod-m46-title = 1-Click 5-Line Operational Summary
mod-m46-sub = Copies corridor, IMO, UKC, daily margin, and plan lock status
mod-m46-btn = 5-LINE COPY
mod-m46-toast = 5-line executive summary copied to clipboard.

mod-m47-title = Operational Role Profile Switcher
mod-m47-sub = Executive / Bridge / Compliance workspace filter

mod-m48-title = Plan Lock Guard
mod-m48-sub = Lock approved feasibility parameters against accidental edits
mod-m48-btn-locked = LOCKED
mod-m48-btn-open = LOCK PLAN
mod-m48-toast-locked = Plan locked — accidental parameter edits blocked.
mod-m48-toast-open = Plan unlocked — parameter editing enabled.

mod-m49-title = 4-Step Quick Onboarding Guide
mod-m49-sub = Select UN/LOCODE → Assign IMO vessel → Verify 3D/UKC → Print A4
mod-m49-btn = GUIDE
mod-m49-step1 = 1. Select origin and destination UN/LOCODE port pair.
mod-m49-step2 = 2. Assign a verified IMO vessel from the selector.
mod-m49-step3 = 3. Verify UKC and COLREG checks in the 3D/4D Globe & Bridge Inspector.
mod-m49-step4 = 4. Export the White A4 Executive Summary or Redacted Technical Authority File.

mod-m50-title = Calm Status Confirmation Bar
mod-m50-sub = Noise-free single-line monochrome operational confirmation bar
mod-m50-default = System ready — local deterministic records verified.
mod-m50-test-toast = Operation verified — all local records consistent.

# --- 4D WGS84 Globe & Timeline Scrubber ---
globe-scrubber-aria = 4D Voyage Timeline Scrubber
globe-scrubber-play = Play 4D Voyage
globe-scrubber-pause = Pause 4D Voyage
globe-hlod-lod0 = LOD0 (<1.5 km · Full 3D Model)
globe-hlod-lod1 = LOD1 (1.5–15 km · Instanced Hull)
globe-hlod-lod2 = LOD2 (>15 km · Vector Chevron)
globe-precision-badge = WGS84 RTE+ds64 (<1 mm)

# --- Fleet Studio, 3D GLB / NVIDIA OpenUSD Room, Ada SPARK & RAPIDS Lakehouse ---
fleet-studio-title = Fleet & 3D Vessel Studio
fleet-empty-state = Fleet vault is empty. Create a company profile and add your first vessel to begin.
fleet-photo-dropzone = Drop vessel side-profile photo here (CPU < 1s .GLB forge)
fleet-btn-flip-bow = Flip Bow (+Z)
fleet-btn-parametric-fallback = Use Parametric Hull
fleet-btn-seal-vault = Add to Fleet & Seal Vault

studio-tier-cpu = Engine: CPU-Native INT8 (< 1s)
studio-tier-tensorrt = Engine: NVIDIA TensorRT (< 50 ms)
studio-btn-export-usd = Export OpenUSD (.usdc)
studio-badge-ada-spark-ok = Ada SPARK Safety Gate: VERIFIED
studio-badge-rapids-synced = Spark + RAPIDS Parquet Summary: READY

studio-badge-ada-spark-halt = Ada SPARK Safety Gate: FAIL-CLOSED HALT
studio-badge-rapids-pending = Spark + RAPIDS Parquet Summary: PENDING
studio-badge-rapids-sync-btn = Sync Parquet
studio-badge-rapids-detail = M07 · M33 · M45 — { $rows } rows · { $sizeKb } KB
studio-btn-export-glb = Export .GLB
studio-btn-open-globe = Open on 3D Globe
studio-btn-custom-cad = Upload Custom CAD (.glb)
studio-tab-photo-forge = Photo-to-GLB
studio-tab-custom-cad = Custom CAD (.glb)
studio-cad-dropzone = Drop custom CAD .glb file here or browse
studio-forging-progress = Forging 3D hull and livery ({ $tier })...
studio-forge-ready = 3D model verified ({ $tris } tris · { $kb } KB · { $ms } ms)
studio-forge-error = 3D model forge verification failed.
studio-room-empty-hint = Create a company profile and drop a side-profile photo or use Parametric Hull to preview.
studio-cam-iso = Iso
studio-cam-port = Port
studio-cam-starboard = Starboard
studio-cam-bow = Bow
studio-waterline-label = Waterline Z = 0.00 m · UKC Clearance Plane ({ $ukc } m)
studio-dim-loa = LOA { $val } m
studio-dim-beam = BEAM { $val } m
studio-dim-draft = DRAFT { $val } m
studio-bow-flipped = Bow +Z Flipped (180°)
studio-bow-standard = Bow +Z Standard
studio-formal-gate-label = Ada SPARK (GNATprove) + Z3/Lean 4
studio-formal-cleared = CLEARED
studio-formal-halt = FAIL-CLOSED HALT
studio-ed25519-verified = Ed25519 Signature: VERIFIED
studio-ed25519-pending = Ed25519 Signature: AWAITING SEAL
prov-ed25519-label = ED25519 SIGNATURE
prov-formal-gate-label = FORMAL GATE

fleet-company-heading = COMPANY PROFILE
fleet-company-select-aria = Select company profile
fleet-company-none = No company profile selected
fleet-company-new-btn = + New Company
fleet-company-save-btn = Save Company
fleet-company-legal-name = Legal Company Name
fleet-company-short-code = Short Code
fleet-company-home-port = Home Port (UN/LOCODE)
fleet-company-brand-color = Brand Color
fleet-company-accent-color = Accent Color
fleet-company-logo = Company Logo (PNG/SVG/WEBP)
fleet-company-logo-upload = Upload Logo
fleet-company-created-toast = Company profile { $name } sealed to local vault.

fleet-form-heading = VESSEL TECHNICAL PARTICULARS
fleet-field-vessel-name = Vessel Name
fleet-field-imo = IMO Number (7 digits)
fleet-imo-valid = Mod-10 Valid
fleet-imo-invalid = Invalid IMO Check Digit
fleet-field-mmsi = MMSI (9 digits)
fleet-field-flag = Flag (ISO-3166)
fleet-field-class-society = Classification Society
fleet-field-archetype = Hull Archetype
fleet-field-loa = Length Overall LOA (m)
fleet-field-beam = Beam (m)
fleet-field-draft = Draft (m)
fleet-field-speed = Service Speed (kn)
fleet-field-pax = PAX Capacity
fleet-field-cars = Car Capacity
fleet-arch-hsc-catamaran = High-Speed Catamaran (HSC)
fleet-arch-ropax-ferry = Ro-Pax Ferry
fleet-arch-monohull-pax = Monohull Passenger Vessel
fleet-arch-tug-pilot = Tug / Pilot Craft
fleet-arch-cargo-tanker = Cargo / Tanker
fleet-vaulted-heading = SEALED FLEET VAULT ({ $count })
fleet-vault-sealed-toast = { $name } (IMO { $imo }) sealed to USER_VAULT and bound to Globe, Bridge Inspector & A/B Compare.
fleet-usd-exported-toast = Exported IMO { $imo } NVIDIA OpenUSD (.usdc) package.
fleet-glb-exported-toast = Exported IMO { $imo } binary .GLB model.
fleet-seal-validation-err = Sealing requires a company profile, valid 7-digit IMO, and verified 3D model.
fleet-size-required-err = Enter the length, beam and draft first. No model is built or saved with a made-up size.
fleet-seal-missing = Still needed to seal: { $items }
fleet-seal-missing-company = company profile
fleet-seal-missing-name = vessel name
fleet-seal-missing-imo = valid IMO number
fleet-seal-missing-size = length, beam and draft
fleet-seal-missing-model = 3D model
fleet-m25-brand-badge = Corporate Letterhead: { $company } ({ $port })

# --- Sadeleştirme: aşamalı gösterim ---
home-more-sections = All workspaces and verification
route-shoal-where = Shallow water at { $nm } NM, lowest UKC { $ukc } m
route-shoal-jump = Move the slider to the shallowest point
btn-why = Why?
slot-awaiting-data = Waiting for data ({ $count })
cmd-slot-global-chrome = Tools tray

# --- Route summary panel and flat fallback map ---
route-panel-title = Route summary
route-panel-distance = Distance
route-panel-distance-value = { $nm } NM
route-panel-distance-why = Route length measured along the sea-lane network. Straight-line distance is { $direct } NM.
route-panel-duration = Estimated time
route-panel-duration-value = { $hours } h
route-panel-duration-why = Distance divided by the ship's service speed. Without a selected ship, 20 knots is assumed. Port and waiting time are not included.
route-panel-straits = Straits
route-panel-straits-none = None
route-panel-straits-why = The route passes through: { $names }.
route-panel-straits-why-none = The route does not pass through a strait.
route-panel-margin = Lowest water margin
route-panel-margin-value = { $m } m at { $nm } NM
route-panel-need-vessel = Select a ship
route-panel-need-draft = Draft missing
route-panel-margin-why = Water left under the keel. With a ship selected, its draft and speed-related squat are included. The depth curve is a model estimate, not a surveyed chart.
route-panel-margin-jump = Go to this point
route-panel-warnings = Warnings
route-panel-warnings-value = { $critical } critical, { $caution } caution
route-panel-warnings-none = No warnings
route-panel-warnings-why = Critical: margin below 1.3 m. Caution: below 3 m. Based on a model estimate; check an official chart for navigation decisions.
route-flat-title = The 3D map could not open
route-flat-note = The route is shown as a flat drawing. Coastline and depth are not in this view.
route-flat-retry = Try the 3D map again
route-flat-aria = Flat drawing of the route from { $from } to { $to }

# --- Home: route form and Ask CAELUS ---
home-route-same-port = Departure and arrival port can't be the same
home-ask-title = Ask CAELUS
home-ask-open-full = Full view
home-ask-lead = Answers questions on ports, ships, weather and routes, and shows where each answer came from.
home-ask-lead-route = The { $from } → { $to } route is sent with your question.
home-ask-input-label = Your question
home-ask-placeholder = For example: Which documents are needed to enter this port?
home-ask-submit = Ask
home-ask-busy = Answering
home-ask-chips-label = Ready questions
home-ask-chip-straits = Which straits does this route pass through?
home-ask-chip-entry = What is needed to enter { $port }?
home-ask-chip-weather = How is the sea around { $port }?
home-ask-chip-entry-generic = Which documents are needed to enter a port?
home-ask-chip-weather-generic = What is the sea like around Rotterdam today?
home-ask-chip-agents-generic = Which ship agents are there in Singapore?
home-ask-failed = No answer right now. Please try again shortly.
home-ask-source = Source:
home-ask-ungrounded = No verified data used, based on general knowledge
home-ask-from-app = CAELUS's own calculation
home-ask-why = Why this answer?
home-ask-why-body = This screen information was sent with your question: { $context }

# CAELUS, the speaking sea
caelus-sea-greeting = I am CAELUS. Ask me anything about the sea.
caelus-sea-listen = Listen
caelus-sea-voice-off = Turn voice off
caelus-sea-voice-on = Turn voice on
caelus-sea-no-voice = This device has no speaking voice for this language. You can read the answers and hear the sea.
caelus-sea-voice-failed = The device could not start its voice.
caelus-sea-listening = I am listening.
caelus-sea-mic = Ask by voice
caelus-sea-mic-title = Your browser may use its own server to turn your voice into text.
caelus-sea-mic-none = This browser cannot take spoken questions. Please type yours.
caelus-sea-mic-failed = I could not hear you.
caelus-sea-placeholder = Type your question
caelus-sea-wave = Waves {$height} m
caelus-sea-wave-unknown = Wave height unknown
caelus-sea-wave-at = {$place} · {$height} m waves offshore
caelus-sea-wave-unknown-at = {$place} · wave height unknown
caelus-sea-roughest = Roughest sea right now, {$height} m · {$place}
caelus-sea-more = Scroll for more
caelus-kahin-trigger = What would break my plan?
caelus-kahin-cancel = Cancel
caelus-kahin-ask-other = Ask something else
caelus-kahin-back-route = Back to route
caelus-kahin-delay-margin = delay margin
caelus-kahin-water-margin = water margin
caelus-kahin-wave-margin = wave margin
caelus-kahin-cert-margin = certificate margin
caelus-kahin-show-breaking = Show the {$height} m sea that breaks the plan
caelus-kahin-return-arrival = Return to the {$height} m arrival sea
caelus-kahin-preset-before = {$hours} h before
caelus-kahin-preset-arrival = On arrival
caelus-kahin-preset-after = {$hours} h after
caelus-kahin-eta-input = Estimated arrival time (UTC)
caelus-kahin-eta-apply = Set arrival
caelus-kahin-eta-estimate = Estimated arrival · {$eta}
caelus-kahin-breaking-wave-at = {$place} · {$height} m wave that breaks the plan
world-stage-rise = Rise to the world
world-height-aria = Height
world-height-planet = Planet
world-height-sea = Sea
world-height-port = Port
world-height-ship = Ship
world-height-horizon = Horizon

