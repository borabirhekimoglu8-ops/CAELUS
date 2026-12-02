/-
  CAELUS OS — Lean 4 Foundational Axiom Audit
  Verifies zero `sorryAx` and zero custom unverified axioms across all maritime theorems
  in both `CaelusMaritime.Invariants` and the zero-`Init` CIC `CaelusMaritime.KernelGate`.
-/
import CaelusMaritime.Invariants
import CaelusMaritime.KernelGate

#print axioms CaelusMaritime.checkBerthSafety_sound
#print axioms CaelusMaritime.checkColregRule19_sound
#print axioms CaelusMaritime.checkStcwFatigue_sound
#print axioms CaelusMaritime.checkAuthorityRedaction_sound
#print axioms CaelusMaritime.sanitizeForExport_preserves_redaction
#print axioms CaelusMaritime.checkOperationalProposal_sound

#print axioms CaelusKernelGate.checkKBerthSafety_sound
#print axioms CaelusKernelGate.checkKColreg19_sound
#print axioms CaelusKernelGate.checkKStcw_sound
#print axioms CaelusKernelGate.checkKAuthorityRedaction_sound
#print axioms CaelusKernelGate.checkKOperational_sound
