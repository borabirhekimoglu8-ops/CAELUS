# CAELUS OS — Z3 Formal Verification Invariants Specification (Fail-Closed)

## Execution Rules
- Solver mode: Incremental (`push` / `pop` per transaction).
- Hard timeout: `250ms` per `check()` call.
- Verdict policy:
  - `SAT` -> State mutation allowed; proof hash committed to `audit_decision_ledger`.
  - `UNSAT` -> State mutation BLOCKED; extract `unsat_core` rule IDs and pass to Assistant Unsat-Core Translator.
  - `UNKNOWN` / Timeout -> State mutation BLOCKED (fail-closed).

## Core Invariant Families
1. `INV_BERTH_DRAFT`: `vessel.draft_m + under_keel_clearance_m <= berth.max_draft_m`
2. `INV_PAX_CAP`: `manifest.pax_count <= vessel.pax_cert_cap`
3. `INV_PORT_DAG`: `forall f in CoastalFacility: exists! p in PortAuthority: GOVERNS_FACILITY(p, f)`
4. `INV_SANCTION_BLOCK`: `vessel.sanction_risk_tier < CRITICAL_THRESHOLD OR explicit_authority_override == true`
5. `INV_WEATHER_LIMIT`: `weather(vessel.h3, t).wave_height_m <= vessel_class.max_sig_wave_m`
6. `INV_CERT_VALIDITY`: `cert.expiry_ms > voyage.eta_ms`
