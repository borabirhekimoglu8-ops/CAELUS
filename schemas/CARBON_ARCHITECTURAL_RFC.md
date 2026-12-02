# CAELUS OS — CARBON Deterministic Core Architectural RFC

- **Branch:** `feat/carbon-deterministic-core`
- **Owned Scope:** `crates/`, `daemon/`, `wit/`, `schemas/`, `verification/` (strictly zero modification to NEON-owned `src/**`, CSS, or 3D web assets)
- **Status:** Active Execution

---

## 1. Constitutional Guarantees (Fail-Closed)
1. **Zero-Internet / Air-Gapped First:** 100% local execution on `127.0.0.1:8787`. Outbound calls are blocked under `airgap_strict = true` with zero cloud runtime dependencies.
2. **Zero-Fake Telemetry:** Absent verified local records emit `Option::None` / `DataUnavailable` paired with `CaelusDiagnostic::FailClosedDataMissing` and a `ProvenanceEnvelope` (`sourceUri`, `observedAtIso`, `sha256`, `formulaChain`).
3. **Bit-for-Bit Determinism:** All state transitions, Z3 proofs, CRDT merges, and spatial queries execute deterministically under a `VirtualMonotonicClock` and `ChaCha8Rng` seed.
4. **Zero Raw English Prose:** Rust/WASM/Z3 modules emit strongly-typed `CaelusDiagnostic` enums (`schemas/diagnostic_keys.json`) mapped 1:1 to Fluent IDs for `tr-TR`, `en-US`, `el-GR`, and `fr-FR`.

---

## 2. Memory, Zero-Copy Storage & Pipeline Budget
| Metric | Legacy Ceiling | Measured Pre-CARBON Daemon | CARBON Hard Ceiling | Mechanism |
| :--- | :--- | :--- | :--- | :--- |
| `WorkingSet` (Idle) | 350.0 MiB | ~33.4 MiB (350 MiB gate) | **< 140.0 MiB** | `redb` ACID B-tree + `rkyv` (`bytecheck`) zero-copy + DuckDB `48MB` cap + lazy `OnceLock<wasmtime::Engine>` |
| `PrivateBytes` (Idle) | 270.0 MiB | ~16.0 MiB (270 MiB gate) | **< 100.0 MiB** | `bumpalo` per-batch scratch arenas + bounded `crossbeam-channel` ring queues |
| Telemetry Ingest `p99` | Unbounded | N/A | **< 1.5 ms** | Zero-alloc NMEA/AIS parsers + `bumpalo` arena + H3 (`h3o`) / R*-tree (`rstar`) batch index |
| Z3 Safety Gate Check | 250 ms | ~0.1 ms | **< 8.0 ms** | Pre-compiled incremental `Z3IncrementalSolver` (`push` / `pop`) |

---

## 3. Canonical Maritime Ontology & Spatial Indexing
- **Strict Global-First Ontology (`crates/caelus_core/src/ontology.rs`):**
  `Jurisdiction (ISO-3166-1 alpha-2, TZ, Holidays) -> PortAuthority -> CoastalFacility (UN/LOCODE, VHF, MRCC) -> Berth (Max LOA, Max Beam, Max Draft, Depth_m, Bollard Pull) -> Vessel (7-digit IMO mod-10 check-digit, MMSI, Callsign, IACS Class, Pax/Car Cap) -> VoyageLeg (Origin/Dest UN/LOCODE, ETD/ETA, UKC, Manifest SHA-256)`.
- **Hybrid Spatial Index (`crates/caelus_ingest/src/spatial_index.rs`):**
  Hierarchical **H3 (`h3o`)** cells across resolutions **5–11** paired with an **R*-tree (`rstar`)** for sub-millisecond berth proximity, bounding-box geofencing, and multi-modal AIS (`res9`) <-> metocean (`res6`) correlation.
- **WASI 0.2 Component Model (`wit/caelus_ingest.wit` & `crates/caelus_plugin_ingest`):**
  Capability-sandboxed `wasm32-wasip2` component implementing `nmea-ais-parser` and `environment-parser`, alongside deterministic parsers for NMEA-0183/2000, AIS (ITU-R M.1371), OpenSky ADS-B, USGS Seismic/Tsunami, OpenSanctions/OSINT, and MobilityData GTFS.

---

## 4. Neuro-Symbolic Loop, Hardened Vault & Multi-Pier CRDT
- **GBNF -> Z3 Fail-Closed Loop (`crates/caelus_core/src/neuro_symbolic_gbnf.rs`):** Grammar-guided token/JSON state machine constrains local quantized model outputs to typed proposals that must pass Z3 before state mutation.
- **Tamper-Evident Local Vault (`crates/caelus_hybrid_db/src/crypto_vault_dag.rs`):** **Argon2id** key derivation + **AES-256-GCM** encryption + **Ed25519** signatures + **BLAKE3 Merkle-DAG** append-only audit log (`diag-vault-hash-tamper-detected` on any bit-flip).
- **Multi-Pier Offline CRDT (`crates/caelus_hybrid_db/src/pier_crdt.rs`):** **Automerge** + deterministic HLC state sync across pier terminals for `M15` (Captain Memos), `M32` (Agency Records), and `M42` (Decision Notes), converging to an identical BLAKE3 root digest under arbitrary message reordering.

---

## 5. Unified Daemon (`daemon/` + `crates/caelus_daemon`) & Formal Verification (`verification/`)
- **Coalesced `127.0.0.1:8787` Spine:** Exposes `/api/health`, `/api/v1/snapshot`, SSE `/api/sse`, and WebSocket `/api/stream` feeding `M15`, `M32`, `M36`, `M38`, `M43`, and `M45` without duplicate polling.
- **Fail-Closed Inbox Watchers:**
  - `M38` (`AUTH-CONTRACT`): Validates `inbox/contracts/` against `schemas/m38_contract_schema.json` with `M31` commercial-secret redaction.
  - `M45` (`WRK-DIFF`): Validates `inbox/voyages/` CSVs against `schemas/m45_actual_voyage_csv_spec.json` and computes `pax_variance_pct`, `duration_variance_min`, `fuel_variance_mt`, and `net_margin_variance_eur`.
- **Verification Suite (`verification/`):**
  - **Z3 SMT Gates:** Berth LOA/Beam/Draft/UKC (`M19`, `M40`), COLREGs Rule 19 (`M13`, `M17`), STCW fatigue (`M11`), Pax/Vehicle envelope (`M07`, `M09`), Commercial Secret Redaction (`M31`), and Cross-Border FAL Cutoff (`M20`, `M33`, `M34`).
  - **Kani Model-Checking Harnesses:** `kani_verify_imo_check_digit`, `kani_verify_ukc_no_nan_inf`, `kani_verify_ring_buffer_no_oob` (`#[cfg(kani)]` + bounded exhaustive verification in `cargo test --release`).
  - **10,000-Seed DST Runner:** Virtual monotonic clock + `ChaCha8Rng` injecting `F1` (daemon mid-request disconnect), `F2` (truncated `M45` CSV), `F3` (`USER_VAULT` Merkle-DAG bit-flip), and `F4` (3-pier out-of-order CRDT merge).
