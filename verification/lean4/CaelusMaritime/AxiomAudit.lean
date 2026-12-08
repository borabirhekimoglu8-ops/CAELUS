/-
  CAELUS OS — Lean 4 Foundational Axiom Audit
  Verifies zero `sorryAx` and zero custom unverified axioms across all 22 maritime theorems
  in both `CaelusMaritime.Invariants` and the zero-`Init` CIC `CaelusMaritime.KernelGate`.
-/
import CaelusMaritime.Invariants
import CaelusMaritime.KernelGate

-- CaelusMaritime.Invariants (11 decidable soundness theorems)
#print axioms CaelusMaritime.checkBerthSafety_sound
#print axioms CaelusMaritime.checkColregRule19_sound
#print axioms CaelusMaritime.checkColregRule19Full_sound
#print axioms CaelusMaritime.checkImoMod10_sound
#print axioms CaelusMaritime.checkStcwFatigue_sound
#print axioms CaelusMaritime.checkStcwRestHours_sound
#print axioms CaelusMaritime.checkSanctionLock_sound
#print axioms CaelusMaritime.checkWeatherWaveLimit_sound
#print axioms CaelusMaritime.checkAuthorityRedaction_sound
#print axioms CaelusMaritime.sanitizeForExport_preserves_redaction
#print axioms CaelusMaritime.checkOperationalProposal_sound
#print axioms CaelusMaritime.checkSixGateSafety_sound

-- CaelusKernelGate (11 pure-CIC zero-axiom kernel theorems)
#print axioms CaelusKernelGate.checkKBerthSafety_sound
#print axioms CaelusKernelGate.checkKColreg19_sound
#print axioms CaelusKernelGate.checkKColreg19Full_sound
#print axioms CaelusKernelGate.checkKImoWitness_sound
#print axioms CaelusKernelGate.checkKStcw_sound
#print axioms CaelusKernelGate.checkKStcwRest_sound
#print axioms CaelusKernelGate.checkKSanctionLock_sound
#print axioms CaelusKernelGate.checkKWeatherWave_sound
#print axioms CaelusKernelGate.checkKAuthorityRedaction_sound
#print axioms CaelusKernelGate.checkKOperational_sound
#print axioms CaelusKernelGate.checkKSixGates_sound
