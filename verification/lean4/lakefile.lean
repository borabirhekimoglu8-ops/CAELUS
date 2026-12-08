import Lake
open Lake DSL

package «caelus-maritime-proofs» where
  -- Zero external dependencies for 100% air-gapped offline builds
  moreLeanArgs := #["-DwarningAsError=true"]

@[default_target]
lean_lib «CaelusMaritime» where
  roots := #[`CaelusMaritime.Invariants, `CaelusMaritime.KernelGate, `CaelusMaritime.AxiomAudit]

@[default_target]
lean_exe «caelus_lean4_gate» where
  root := `CaelusMaritime.GateExe
