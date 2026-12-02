# CAELUS OS — Authoritative Formal Methods, Verified Cryptography & Systems R&D References

## 1. TLA+ Protocol Verification & Implementation Trace Validation
- **Leslie Lamport — *Specifying Systems: The TLA+ Language and Tools for Hardware and Software Engineers*:** Safety invariants (`TypeOK`, `StrictFailClosedOnMissingData`, `NoPartialInboxCommit`, `NoSplitBrainState`), action properties (`MonotonicMerkleDagRoot`), and weak-fairness temporal liveness (`EventualPierConvergence`).
- **Apalache Symbolic Model Checker (`apalache-mc` v0.63.0):** Z3-backed symbolic bounded model checking with Snowcat `@type:` static type annotations (`verification/tla/CaelusFailClosedSyncApalache.tla`).
- **TLA+ Trace Validation (Markus Kuppe / Microsoft Research):** Replaying concrete Rust DST NDJSON execution logs (`target/dst_trace.ndjson`) through `CaelusFailClosedSyncTrace.tla` (`CommunityModules` `Json` & `IOUtils!ndJsonDeserialize`) to prove implementation-to-spec refinement.
- **Newcombe et al., CACM 2015 (*How Amazon Web Services Uses Formal Methods*):** Industrial verification methodology for distributed CRDT and fail-closed local state machines.

## 2. F*-Verified Cryptography & Post-Quantum Hybrid Readiness
- **Project Everest & HACL\* (INRIA / Microsoft Research / CMU):** High-Assurance Cryptographic Library proven in F\* for memory safety, functional correctness, and secret-independent constant-time execution.
- **Cryspen `libcrux` & `hax`:** Formally verified pure-Rust cryptographic primitives (`libcrux-chacha20poly1305`, `libcrux-ed25519`, `libcrux-sha2`, `libcrux-hkdf`, `libcrux-blake2`, `libcrux-curve25519`, and **NIST FIPS 203 `libcrux-ml-kem`**).
- **Project Wycheproof & Cryptographic KAT Standards:** Adversarial edge-case vectors alongside **NIST CAVP (FIPS 180-4 / SP 800-38D)**, **RFC 8032 (Ed25519)**, **RFC 8439 (ChaCha20-Poly1305)**, **RFC 5869 (HKDF-SHA256)**, **RFC 9106 (Argon2id)**, and **NIST FIPS 203 (ML-KEM-768)**.

## 3. Lean 4 Theorem Proving & Neuro-Symbolic Verification
- **Leonardo de Moura & Sebastian Ullrich — *The Lean 4 Theorem Prover and Programming Language* (CADE-28):** Dependent type theory proof kernel (`verification/lean4/CaelusMaritime/Invariants.lean`) verified with `0 sorry` and zero custom axioms (`[propext, Quot.sound]`).
- **Grammar-Constrained Neuro-Symbolic Decoding (`GBNF` / `CFG`):** Constraining local quantized LLM outputs (`CARBON_OPERATIONAL_PLAN_GBNF`) before fast Z3 `QF_LIA` (`< 8 ms`) and sandboxed `lean --stdin` (`<= 500 ms`) kernel proof checking.

## 4. Hermetic Reproducible Builds & Supply Chain Integrity
- **Zig (`zig cc` `0.13.0`) & `cargo-zigbuild` (`0.19.5`):** Hermetic C/FFI cross-compilation across `x86_64-unknown-linux-musl`, `x86_64-pc-windows-gnu`, and `wasm32-wasip2`.
- **Reproducible Builds (`SOURCE_DATE_EPOCH`, `--remap-path-prefix`, `-C codegen-units=1`) & CycloneDX SBOM (`cargo-cyclonedx` `0.5.10`):** Bit-for-bit identical SHA-256 binary attestation across clean builds.
