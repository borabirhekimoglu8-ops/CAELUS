# CAELUS OS — CARBON Formal Methods, Verified Cryptography & Hermetic R&D Architecture

**Branch:** `feat/carbon-formal-rd`  
**Scope:** 100% `CARBON` Backend / Verification / Hermetic Build (`0` modifications to `NEON` UI `src/**`).

---

## 1. End-to-End Verified Data & Proof Flow (`CARBON -> NEON` Boundary)

```mermaid
flowchart TD
    subgraph BUILD["Hermetic Reproducible Cross-Compilation (build/toolchains/)"]
        ZIG["cargo-zigbuild 0.19.5 + zig cc 0.13.0\nPinned Rust + SOURCE_DATE_EPOCH + --remap-path-prefix"]
        SBOM["CycloneDX SBOM + Consecutive Clean SHA-256 Match\n(linux-musl, windows-gnu, wasm32-wasip2)"]
        ZIG --> SBOM
    end

    subgraph PROTO["Workstream 1: TLA+ Verified Protocol Spine (verification/tla/)"]
        INGEST["Local Inputs:\n- WASI 0.2 AIS/NMEA\n- inbox/contracts (M38)\n- inbox/voyages (M45)"]
        SM["Rust CaelusProtocolState\n(crates/caelus_core/src/state_machine.rs)"]
        TLC["TLA+ TLC + Apalache\nCaelusFailClosedSync.tla &\nCaelusFailClosedSyncTrace.tla (NDJSON Replay)"]
        INGEST --> SM
        SM -. "target/dst_trace.ndjson" .-> TLC
    end

    subgraph NEURO["Workstream 3: Neuro-Symbolic Proof Loop (verification/lean4/)"]
        LLM["Local Quantized GGUF LLM + GBNF Pushdown Automaton\n(CARBON_OPERATIONAL_PLAN_GBNF)"]
        QNT["Exact Fixed-Point Boundary Quantizer\n(mm: i64, ckn: u32, mnm: u32, tenths_hr: u32, cents: i64)"]
        Z3["Fast Gate: Pure-Rust QF_LIA verifier + real Z3 cross-check (z3 0.20, default)\nZero IEEE-754 Floats"]
        LEAN["Deep Gate: Sandboxed Lean 4 Kernel (< 500 ms)\nCaelusMaritime.Invariants (0 sorry, 0 custom axioms)"]
        LLM --> QNT --> Z3 --> LEAN
    end

    subgraph VAULT["Workstream 2: F*-Verified Crypto Vault (crates/caelus_vault/)"]
        HACL["Cryspen libcrux / Project Everest HACL*\nArgon2id + HKDF-SHA256 + ChaCha20-Poly1305 / AES-256-GCM\n+ Ed25519 + SHA-256 + BLAKE2b/BLAKE3 + Zeroizing/SecretBox"]
        PQ["Optional pq-hybrid Archive KEM:\nNIST FIPS 203 ML-KEM-768 + X25519"]
        HACL --> PQ
    end

    subgraph NEON["NEON Spatial C2 & Corporate UI (Untouched src/**)"]
        IPC["Typed Arrow IPC / Snapshot SSE\n+ ProvenanceEnvelope (SHA-256)\n+ CaelusDiagnostic (10 Fluent i18n Keys: tr-TR, en-US, el-GR, fr-FR)"]
    end

    SBOM --> PROTO
    SM --> LLM
    LEAN --> HACL
    PQ --> IPC
```

---

## 2. Exact Fixed-Point Quantization Table (`crates/caelus_core/src/fixed_point.rs`)

> **Implementation note:** `crates/caelus_core/src/z3_formal.rs` is a pure-Rust linear verifier. Since the `real-z3` feature became default, `crates/caelus_core/src/z3_real.rs` re-decides every verdict with the real Z3 solver (negated invariant, UNSAT = proven; SAT/UNKNOWN fail closed) and any disagreement rejects the proposal (`Z3_REAL_SOLVER_DISAGREEMENT`). The `< 8 ms` figure comes from the `z3_maritime_gates` test and was measured before the real-Z3 cross-check existed; it has not been re-measured for the real solver.

Neither Z3 (`QF_LIA`) nor the Lean 4 proof kernel ever evaluates raw IEEE-754 floating-point values (`NaN`, `±Inf`, `-0.0`, rounding drift). All maritime physical quantities are quantized at the ingestion boundary:

| Maritime Physical Quantity | Raw Input Unit | Canonical Fixed-Point Type | Scaling Factor | Example |
| :--- | :--- | :--- | :--- | :--- |
| Vessel LOA / Beam / Draft / UKC / Depth | meters (`m`) | `Millimeters(i64)` / `u64` | `× 1,000` | `4.25 m` -> `4250 mm` |
| Speed (`SOG` / Safe Speed) | knots (`kn`) | `CentiKnots(u32)` | `× 100` | `28.50 kn` -> `2850 ckn` |
| Visibility | nautical miles (`NM`) | `MilliNauticalMiles(u32)` | `× 1,000` | `2.0 NM` -> `2000 mnm` |
| Daily Navigation / Watch Hours | hours (`h`) | `TenthsOfHour(u32)` | `× 10` | `11.0 h` -> `110` |
| Currency (Dues / Fare / Margin) | EUR (`€`) | `EuroCents(i64)` | `× 100` | `1450.00 €` -> `145000` |

---

## 3. Typed Formal R&D Diagnostic Contract (`schemas/diagnostic_keys.json`)

All verification rejections and cryptographic tamper detections emit zero raw English prose, mapping 1:1 to localized Fluent keys across `tr-TR`, `en-US`, `el-GR`, and `fr-FR`:

- `diag-lean4-proof-rejected` (`theorem_name`, `proposal_sha256`)
- `diag-lean4-kernel-timeout` (`theorem_name`, `timeout_ms`)
- `diag-crypto-signature-invalid` (`record_id`, `merkle_height`)
- `diag-tla-trace-invariant-breach` (`invariant_name`, `state_step`)
