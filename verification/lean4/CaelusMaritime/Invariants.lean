/-
  CAELUS OS — Lean 4 Maritime Safety & Regulatory Invariants
  Zero external dependencies. Zero `sorry`. Exact fixed-point arithmetic (no IEEE-754 unsoundness).
  1:1 mathematically equivalent to Ada SPARK 2014 `Caelus_Safety_Gate` across all 6 Maritime Safety Gates
  plus `AuthorityRedactionInvariant`.
-/

namespace CaelusMaritime

/-- Canonical fixed-point vessel and berth dimensions in millimeters (mm). -/
structure BerthCheckInput where
  vesselLoaMm     : Nat
  vesselBeamMm    : Nat
  vesselDraftMm   : Nat
  squatMm         : Nat
  waveHeaveMm     : Nat
  berthMaxLoaMm   : Nat
  berthMaxBeamMm  : Nat
  portDepthMm     : Nat
  minUkcMm        : Nat
  deriving Repr, DecidableEq

/-- Effective Under Keel Clearance (UKC) in exact millimeters (signed Int). -/
def effectiveUkcMm (x : BerthCheckInput) : Int :=
  (x.portDepthMm : Int) - (x.vesselDraftMm : Int) - (x.squatMm : Int) - (x.waveHeaveMm : Int)

/-- Gate 1 Predicate: Berth Geometric & UKC Safety Envelope (`Verify_Berth_UKC`). -/
def BerthSafetyEnvelope (x : BerthCheckInput) : Prop :=
  x.vesselLoaMm <= x.berthMaxLoaMm ∧
  x.vesselBeamMm <= x.berthMaxBeamMm ∧
  effectiveUkcMm x >= (x.minUkcMm : Int)

/-- Decidable runtime checker proven sound for BerthSafetyEnvelope. -/
def checkBerthSafety (x : BerthCheckInput) : Bool :=
  decide (x.vesselLoaMm <= x.berthMaxLoaMm) &&
  decide (x.vesselBeamMm <= x.berthMaxBeamMm) &&
  decide (effectiveUkcMm x >= (x.minUkcMm : Int))

theorem checkBerthSafety_sound (x : BerthCheckInput) :
    checkBerthSafety x = true → BerthSafetyEnvelope x := by
  unfold checkBerthSafety BerthSafetyEnvelope
  intro h
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h
  exact ⟨h.1.1, h.1.2, h.2⟩

/-- Gate 2a (Legacy 3-arg): COLREGs Rule 19 Restricted Visibility Speed Gate (`Verify_Colreg_Rule19_Speed`). -/
def ColregRule19SpeedGate (visibilityMilliNm recSpeedCkn safeSpeedCkn : Nat) : Prop :=
  visibilityMilliNm < 2000 → safeSpeedCkn * 100 <= recSpeedCkn * 85

def checkColregRule19 (visibilityMilliNm recSpeedCkn safeSpeedCkn : Nat) : Bool :=
  if visibilityMilliNm < 2000 then
    decide (safeSpeedCkn * 100 <= recSpeedCkn * 85)
  else
    true

theorem checkColregRule19_sound (v r s : Nat) :
    checkColregRule19 v r s = true → ColregRule19SpeedGate v r s := by
  unfold checkColregRule19 ColregRule19SpeedGate
  intro h hv
  simp [hv] at h
  exact h

/-- Gate 2b (Full CPA / TCPA + Restricted Visibility Speed): COLREGs Rule 19 (`Verify_Colreg_Rule19`). -/
structure ColregRule19FullInput where
  visibilityMnm  : Nat
  recSpeedCkn    : Nat
  safeSpeedCkn   : Nat
  cpaMnm         : Nat
  minCpaMnm      : Nat
  tcpaSeconds    : Nat
  minTcpaSeconds : Nat
  deriving Repr, DecidableEq

def ColregRule19FullEnvelope (x : ColregRule19FullInput) : Prop :=
  x.cpaMnm >= x.minCpaMnm ∧
  (x.visibilityMnm < 2000 →
    x.safeSpeedCkn * 100 <= x.recSpeedCkn * 85 ∧ x.tcpaSeconds >= x.minTcpaSeconds)

def checkColregRule19Full (x : ColregRule19FullInput) : Bool :=
  decide (x.cpaMnm >= x.minCpaMnm) &&
  (if x.visibilityMnm < 2000 then
    decide (x.safeSpeedCkn * 100 <= x.recSpeedCkn * 85) &&
    decide (x.tcpaSeconds >= x.minTcpaSeconds)
  else
    true)

theorem checkColregRule19Full_sound (x : ColregRule19FullInput) :
    checkColregRule19Full x = true → ColregRule19FullEnvelope x := by
  unfold checkColregRule19Full ColregRule19FullEnvelope
  intro h
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h
  refine ⟨h.1, ?_⟩
  intro hvis
  have h2 := h.2
  simp [hvis] at h2
  exact h2

/-- Gate 3: IMO 7-Digit Weighted Modulo-10 Check-Digit Gate (`Verify_IMO`, IMO Res. A.600(15)). -/
def imoWeightedCheckSum (imo : Nat) : Nat :=
  (((imo / 1000000) % 10) * 7
   + ((imo / 100000) % 10) * 6
   + ((imo / 10000) % 10) * 5
   + ((imo / 1000) % 10) * 4
   + ((imo / 100) % 10) * 3
   + ((imo / 10) % 10) * 2) % 10

def ImoMod10Envelope (imo : Nat) : Prop :=
  1000000 <= imo ∧ imo <= 9999999 ∧ imoWeightedCheckSum imo = imo % 10

def checkImoMod10 (imo : Nat) : Bool :=
  decide (1000000 <= imo) &&
  decide (imo <= 9999999) &&
  decide (imoWeightedCheckSum imo = imo % 10)

theorem checkImoMod10_sound (imo : Nat) :
    checkImoMod10 imo = true → ImoMod10Envelope imo := by
  unfold checkImoMod10 ImoMod10Envelope
  intro h
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h
  exact ⟨h.1.1, h.1.2, h.2⟩

/-- Legacy Watchkeeping Fatigue Gate (M11, preserved for backward compatibility). -/
def StcwFatigueGate (dailyNavTenthsHr bridgeWatches : Nat) : Prop :=
  dailyNavTenthsHr > 110 → bridgeWatches >= 2

def checkStcwFatigue (dailyNavTenthsHr bridgeWatches : Nat) : Bool :=
  if dailyNavTenthsHr > 110 then
    decide (bridgeWatches >= 2)
  else
    true

theorem checkStcwFatigue_sound (h w : Nat) :
    checkStcwFatigue h w = true → StcwFatigueGate h w := by
  unfold checkStcwFatigue StcwFatigueGate
  intro hc hh
  simp [hh] at hc
  exact hc

/-- Gate 4: MLC 2006 / STCW Reg VIII/1 Rest Hours Gate (`Verify_STCW_Rest_Hours`).
    24h rest >= 10.0h (100 tenths), 7d rest >= 77.0h (770 tenths), 1..2 splits, longest >= 6.0h (60 tenths). -/
structure StcwRestHoursInput where
  rest24hTenths     : Nat
  rest7dTenths      : Nat
  longestRestTenths : Nat
  restPeriods24h    : Nat
  deriving Repr, DecidableEq

def StcwRestHoursEnvelope (x : StcwRestHoursInput) : Prop :=
  x.rest24hTenths <= 240 ∧
  x.rest7dTenths <= 1680 ∧
  x.longestRestTenths <= 240 ∧
  x.restPeriods24h <= 10 ∧
  x.rest24hTenths >= 100 ∧
  x.rest7dTenths >= 770 ∧
  x.restPeriods24h >= 1 ∧
  x.restPeriods24h <= 2 ∧
  x.longestRestTenths >= 60 ∧
  x.longestRestTenths <= x.rest24hTenths

def checkStcwRestHours (x : StcwRestHoursInput) : Bool :=
  decide (x.rest24hTenths <= 240) &&
  decide (x.rest7dTenths <= 1680) &&
  decide (x.longestRestTenths <= 240) &&
  decide (x.restPeriods24h <= 10) &&
  decide (x.rest24hTenths >= 100) &&
  decide (x.rest7dTenths >= 770) &&
  decide (x.restPeriods24h >= 1) &&
  decide (x.restPeriods24h <= 2) &&
  decide (x.longestRestTenths >= 60) &&
  decide (x.longestRestTenths <= x.rest24hTenths)

theorem checkStcwRestHours_sound (x : StcwRestHoursInput) :
    checkStcwRestHours x = true → StcwRestHoursEnvelope x := by
  unfold checkStcwRestHours StcwRestHoursEnvelope
  intro h
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h
  exact ⟨
    h.1.1.1.1.1.1.1.1.1,
    h.1.1.1.1.1.1.1.1.2,
    h.1.1.1.1.1.1.1.2,
    h.1.1.1.1.1.1.2,
    h.1.1.1.1.1.2,
    h.1.1.1.1.2,
    h.1.1.1.2,
    h.1.1.2,
    h.1.2,
    h.2
  ⟩

/-- Gate 5: Multi-Regime Sanctions & Dark-Fleet STS Transfer Lock Gate (`Verify_Sanction_Lock`). -/
structure SanctionLockInput where
  ofacHit              : Bool
  euHit                : Bool
  unHit                : Bool
  ukHit                : Bool
  darkFleetStsHit      : Bool
  aisGapMinutes        : Nat
  maxAllowedGapMinutes : Nat
  deriving Repr, DecidableEq

def SanctionLockEnvelope (x : SanctionLockInput) : Prop :=
  x.ofacHit = false ∧
  x.euHit = false ∧
  x.unHit = false ∧
  x.ukHit = false ∧
  x.darkFleetStsHit = false ∧
  x.aisGapMinutes <= x.maxAllowedGapMinutes

def checkSanctionLock (x : SanctionLockInput) : Bool :=
  (!x.ofacHit) &&
  (!x.euHit) &&
  (!x.unHit) &&
  (!x.ukHit) &&
  (!x.darkFleetStsHit) &&
  decide (x.aisGapMinutes <= x.maxAllowedGapMinutes)

theorem checkSanctionLock_sound (x : SanctionLockInput) :
    checkSanctionLock x = true → SanctionLockEnvelope x := by
  unfold checkSanctionLock SanctionLockEnvelope
  intro h
  simp only [Bool.and_eq_true, Bool.not_eq_true', decide_eq_true_eq] at h
  exact ⟨h.1.1.1.1.1, h.1.1.1.1.2, h.1.1.1.2, h.1.1.2, h.1.2, h.2⟩

/-- Gate 6: Significant Wave Height (Hs) & Wind Limit Voyage Departure Gate (`Verify_Weather_Wave_Limit`). -/
structure WeatherWaveInput where
  hsMm       : Nat
  maxHsMm    : Nat
  windCkn    : Nat
  maxWindCkn : Nat
  deriving Repr, DecidableEq

def WeatherWaveEnvelope (x : WeatherWaveInput) : Prop :=
  x.maxHsMm > 0 ∧
  x.maxWindCkn > 0 ∧
  x.hsMm <= x.maxHsMm ∧
  x.windCkn <= x.maxWindCkn

def checkWeatherWaveLimit (x : WeatherWaveInput) : Bool :=
  decide (x.maxHsMm > 0) &&
  decide (x.maxWindCkn > 0) &&
  decide (x.hsMm <= x.maxHsMm) &&
  decide (x.windCkn <= x.maxWindCkn)

theorem checkWeatherWaveLimit_sound (x : WeatherWaveInput) :
    checkWeatherWaveLimit x = true → WeatherWaveEnvelope x := by
  unfold checkWeatherWaveLimit WeatherWaveEnvelope
  intro h
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h
  exact ⟨h.1.1.1, h.1.1.2, h.1.2, h.2⟩

/-- Regulatory Rule: Authority Technical Export Commercial Secret Redaction Gate (M31). -/
inductive ExportMode where
  | ExecutiveFull
  | AuthorityTechnical
  deriving Repr, DecidableEq

structure ExportField where
  fieldId            : String
  isCommercialSecret : Bool
  isRedacted         : Bool
  deriving Repr, DecidableEq

def AuthorityRedactionInvariant (mode : ExportMode) (fields : List ExportField) : Prop :=
  mode = ExportMode.AuthorityTechnical →
    ∀ f ∈ fields, f.isCommercialSecret = true → f.isRedacted = true

def checkAuthorityRedaction (mode : ExportMode) (fields : List ExportField) : Bool :=
  match mode with
  | ExportMode.ExecutiveFull => true
  | ExportMode.AuthorityTechnical =>
      fields.all (fun f => (!f.isCommercialSecret) || f.isRedacted)

theorem checkAuthorityRedaction_sound (mode : ExportMode) (fields : List ExportField) :
    checkAuthorityRedaction mode fields = true → AuthorityRedactionInvariant mode fields := by
  unfold checkAuthorityRedaction AuthorityRedactionInvariant
  intro h hmode
  subst hmode
  simp only [List.all_eq_true, Bool.or_eq_true, Bool.not_eq_true'] at h
  intro f hf hsec
  cases h f hf with
  | inl hnot =>
      rw [hsec] at hnot
      contradiction
  | inr hred =>
      exact hred

/-- Redaction sanitizer proven to satisfy AuthorityRedactionInvariant for all inputs. -/
def sanitizeForExport (mode : ExportMode) (fields : List ExportField) : List ExportField :=
  match mode with
  | ExportMode.ExecutiveFull => fields
  | ExportMode.AuthorityTechnical =>
      fields.map (fun f =>
        if f.isCommercialSecret then { f with isRedacted := true } else f)

theorem sanitizeForExport_preserves_redaction (mode : ExportMode) (fields : List ExportField) :
    AuthorityRedactionInvariant mode (sanitizeForExport mode fields) := by
  unfold AuthorityRedactionInvariant sanitizeForExport
  intro hmode
  subst hmode
  intro f hf hsec
  simp only [List.mem_map] at hf
  rcases hf with ⟨orig, _, rfl⟩
  by_cases h : orig.isCommercialSecret = true
  · simp [h]
  · simp [h] at hsec

/-- Legacy 4-Gate Operational Proposal (preserved for Neuro-Symbolic GBNF -> Lean 4 Kernel Bridge). -/
structure OperationalProposalInput where
  berth             : BerthCheckInput
  visibilityMilliNm : Nat
  recSpeedCkn       : Nat
  safeSpeedCkn      : Nat
  dailyNavTenthsHr  : Nat
  bridgeWatches     : Nat
  exportMode        : ExportMode
  exportFields      : List ExportField
  deriving Repr, DecidableEq

def OperationalSafetyEnvelope (p : OperationalProposalInput) : Prop :=
  BerthSafetyEnvelope p.berth ∧
  ColregRule19SpeedGate p.visibilityMilliNm p.recSpeedCkn p.safeSpeedCkn ∧
  StcwFatigueGate p.dailyNavTenthsHr p.bridgeWatches ∧
  AuthorityRedactionInvariant p.exportMode p.exportFields

def checkOperationalProposal (p : OperationalProposalInput) : Bool :=
  checkBerthSafety p.berth &&
  checkColregRule19 p.visibilityMilliNm p.recSpeedCkn p.safeSpeedCkn &&
  checkStcwFatigue p.dailyNavTenthsHr p.bridgeWatches &&
  checkAuthorityRedaction p.exportMode p.exportFields

theorem checkOperationalProposal_sound (p : OperationalProposalInput) :
    checkOperationalProposal p = true → OperationalSafetyEnvelope p := by
  unfold checkOperationalProposal OperationalSafetyEnvelope
  intro h
  simp only [Bool.and_eq_true] at h
  exact ⟨
    checkBerthSafety_sound p.berth h.1.1.1,
    checkColregRule19_sound p.visibilityMilliNm p.recSpeedCkn p.safeSpeedCkn h.1.1.2,
    checkStcwFatigue_sound p.dailyNavTenthsHr p.bridgeWatches h.1.2,
    checkAuthorityRedaction_sound p.exportMode p.exportFields h.2
  ⟩

/-- Full 6-Gate + AuthorityRedaction Composite Maritime Safety Envelope matching Ada SPARK 2014 1:1. -/
structure SixGateSafetyInput where
  berth        : BerthCheckInput
  colreg19     : ColregRule19FullInput
  imoCandidate : Nat
  stcwRest     : StcwRestHoursInput
  sanctionLock : SanctionLockInput
  weatherWave  : WeatherWaveInput
  exportMode   : ExportMode
  exportFields : List ExportField
  deriving Repr, DecidableEq

def SixGateSafetyEnvelope (x : SixGateSafetyInput) : Prop :=
  BerthSafetyEnvelope x.berth ∧
  ColregRule19FullEnvelope x.colreg19 ∧
  ImoMod10Envelope x.imoCandidate ∧
  StcwRestHoursEnvelope x.stcwRest ∧
  SanctionLockEnvelope x.sanctionLock ∧
  WeatherWaveEnvelope x.weatherWave ∧
  AuthorityRedactionInvariant x.exportMode x.exportFields

def checkSixGateSafety (x : SixGateSafetyInput) : Bool :=
  checkBerthSafety x.berth &&
  checkColregRule19Full x.colreg19 &&
  checkImoMod10 x.imoCandidate &&
  checkStcwRestHours x.stcwRest &&
  checkSanctionLock x.sanctionLock &&
  checkWeatherWaveLimit x.weatherWave &&
  checkAuthorityRedaction x.exportMode x.exportFields

theorem checkSixGateSafety_sound (x : SixGateSafetyInput) :
    checkSixGateSafety x = true → SixGateSafetyEnvelope x := by
  unfold checkSixGateSafety SixGateSafetyEnvelope
  intro h
  simp only [Bool.and_eq_true] at h
  exact ⟨
    checkBerthSafety_sound x.berth h.1.1.1.1.1.1,
    checkColregRule19Full_sound x.colreg19 h.1.1.1.1.1.2,
    checkImoMod10_sound x.imoCandidate h.1.1.1.1.2,
    checkStcwRestHours_sound x.stcwRest h.1.1.1.2,
    checkSanctionLock_sound x.sanctionLock h.1.1.2,
    checkWeatherWaveLimit_sound x.weatherWave h.1.2,
    checkAuthorityRedaction_sound x.exportMode x.exportFields h.2
  ⟩

end CaelusMaritime
