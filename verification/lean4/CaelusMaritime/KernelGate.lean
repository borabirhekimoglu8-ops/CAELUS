prelude
/-
  CAELUS OS — Ultra-Fast Zero-`Init` Lean 4 CIC Kernel Proof Gate (`CaelusMaritime.KernelGate`)
  Uses pure Calculus of Inductive Constructions (`CIC`) primitive `.rec` eliminators under
  `noncomputable section` with `prelude` (~8 KB `.olean`, zero 180 MB `Init.olean` I/O) so
  sandboxed `lean --stdin -j 1 -M 256 -T 100000` verifies exact fixed-point maritime proposals
  within the strict 500 ms wall-clock ceiling with ZERO axioms (`does not depend on any axioms`)!
-/

namespace CaelusKernelGate

noncomputable section

inductive KBool : Type where
  | kfalse : KBool
  | ktrue  : KBool

def kand (a b : KBool) : KBool :=
  KBool.rec (motive := fun _ => KBool) KBool.kfalse b a

def kor (a b : KBool) : KBool :=
  KBool.rec (motive := fun _ => KBool) b KBool.ktrue a

def knot (a : KBool) : KBool :=
  KBool.rec (motive := fun _ => KBool) KBool.ktrue KBool.kfalse a

inductive KEq {α : Type} (x : α) : α → Prop where
  | refl : KEq x x

inductive KTrue : Prop where
  | intro : KTrue

inductive KFalse : Prop where

inductive KAnd (P Q : Prop) : Prop where
  | intro : P → Q → KAnd P Q

inductive KList (α : Type) : Type where
  | nil  : KList α
  | cons : α → KList α → KList α

/-- Exact little-endian binary natural number (`z = 0`, `b0 n = 2*n`, `b1 n = 2*n + 1`). -/
inductive BNat : Type where
  | z  : BNat
  | b0 : BNat → BNat
  | b1 : BNat → BNat

def bsucc (n : BNat) : BNat :=
  BNat.rec
    (motive := fun _ => BNat)
    (BNat.b1 BNat.z)
    (fun m _ => BNat.b1 m)
    (fun _ ih => BNat.b0 ih)
    n

def badd (a : BNat) : BNat → BNat :=
  BNat.rec
    (motive := fun _ => BNat → BNat)
    (fun y => y)
    (fun x ih y =>
      BNat.rec (motive := fun _ => BNat)
        (BNat.b0 x)
        (fun y0 _ => BNat.b0 (ih y0))
        (fun y1 _ => BNat.b1 (ih y1))
        y)
    (fun x ih y =>
      BNat.rec (motive := fun _ => BNat)
        (BNat.b1 x)
        (fun y0 _ => BNat.b1 (ih y0))
        (fun y1 _ => BNat.b0 (bsucc (ih y1)))
        y)
    a

def bmul (a b : BNat) : BNat :=
  BNat.rec
    (motive := fun _ => BNat)
    BNat.z
    (fun _ ih => BNat.b0 ih)
    (fun _ ih => badd b (BNat.b0 ih))
    a

def bisZero (n : BNat) : KBool :=
  BNat.rec
    (motive := fun _ => KBool)
    KBool.ktrue
    (fun _ ih => ih)
    (fun _ _ => KBool.kfalse)
    n

inductive KCmp : Type where
  | lt : KCmp
  | eq : KCmp
  | gt : KCmp

def bcmp (a : BNat) : BNat → KCmp :=
  BNat.rec
    (motive := fun _ => BNat → KCmp)
    (fun y =>
      KBool.rec (motive := fun _ => KCmp) KCmp.lt KCmp.eq (bisZero y))
    (fun x ih y =>
      BNat.rec (motive := fun _ => KCmp)
        (KBool.rec (motive := fun _ => KCmp) KCmp.gt KCmp.eq (bisZero x))
        (fun y0 _ => ih y0)
        (fun y1 _ =>
          KCmp.rec (motive := fun _ => KCmp) KCmp.lt KCmp.lt KCmp.gt (ih y1))
        y)
    (fun _ ih y =>
      BNat.rec (motive := fun _ => KCmp)
        KCmp.gt
        (fun y0 _ =>
          KCmp.rec (motive := fun _ => KCmp) KCmp.lt KCmp.gt KCmp.gt (ih y0))
        (fun y1 _ => ih y1)
        y)
    a

def ble (a b : BNat) : KBool :=
  KCmp.rec (motive := fun _ => KBool) KBool.ktrue KBool.ktrue KBool.kfalse (bcmp a b)

def blt (a b : BNat) : KBool :=
  KCmp.rec (motive := fun _ => KBool) KBool.ktrue KBool.kfalse KBool.kfalse (bcmp a b)

def beq (a b : BNat) : KBool :=
  KCmp.rec (motive := fun _ => KBool) KBool.kfalse KBool.ktrue KBool.kfalse (bcmp a b)

/-- Proof helper: `kfalse = ktrue` implies any proposition `P`. -/
theorem kbool_no_confusion {P : Prop} (h : KEq KBool.kfalse KBool.ktrue) : P :=
  KFalse.rec (motive := fun _ => P) (
    @KEq.rec KBool KBool.kfalse
      (fun y _ => KBool.rec (motive := fun _ => Prop) KTrue KFalse y)
      KTrue.intro
      KBool.ktrue
      h
  )

theorem kand_left {a b : KBool} (h : KEq (kand a b) KBool.ktrue) : KEq a KBool.ktrue :=
  KBool.rec
    (motive := fun x => KEq (kand x b) KBool.ktrue → KEq x KBool.ktrue)
    (fun hf => kbool_no_confusion hf)
    (fun _ => KEq.refl)
    a
    h

theorem kand_right {a b : KBool} (h : KEq (kand a b) KBool.ktrue) : KEq b KBool.ktrue :=
  KBool.rec
    (motive := fun x => KEq (kand x b) KBool.ktrue → KEq b KBool.ktrue)
    (fun hf => kbool_no_confusion hf)
    (fun ht => ht)
    a
    h

/-- Theorem 1: Berth Geometric & UKC Safety Envelope (Exact Millimeters). -/
structure KBerthInput : Type where
  mk ::
  vesselLoaMm    : BNat
  vesselBeamMm   : BNat
  vesselDraftMm  : BNat
  squatMm        : BNat
  waveHeaveMm    : BNat
  berthMaxLoaMm  : BNat
  berthMaxBeamMm : BNat
  portDepthMm    : BNat
  minUkcMm       : BNat

def totalReqDepthMm (x : KBerthInput) : BNat :=
  badd (badd (badd x.vesselDraftMm x.squatMm) x.waveHeaveMm) x.minUkcMm

def checkKBerthSafety (x : KBerthInput) : KBool :=
  kand (ble x.vesselLoaMm x.berthMaxLoaMm)
       (kand (ble x.vesselBeamMm x.berthMaxBeamMm)
             (ble (totalReqDepthMm x) x.portDepthMm))

def KBerthSafetyEnvelope (x : KBerthInput) : Prop :=
  KAnd (KEq (ble x.vesselLoaMm x.berthMaxLoaMm) KBool.ktrue)
       (KAnd (KEq (ble x.vesselBeamMm x.berthMaxBeamMm) KBool.ktrue)
             (KEq (ble (totalReqDepthMm x) x.portDepthMm) KBool.ktrue))

theorem checkKBerthSafety_sound (x : KBerthInput)
    (h : KEq (checkKBerthSafety x) KBool.ktrue) : KBerthSafetyEnvelope x :=
  KAnd.intro
    (kand_left h)
    (KAnd.intro (kand_left (kand_right h)) (kand_right (kand_right h)))

/-- Exact BNat constants. -/
def c0    : BNat := BNat.z
def c1    : BNat := BNat.b1 BNat.z
def c2    : BNat := BNat.b0 (BNat.b1 BNat.z)
def c3    : BNat := BNat.b1 (BNat.b1 BNat.z)
def c4    : BNat := BNat.b0 (BNat.b0 (BNat.b1 BNat.z))
def c5    : BNat := BNat.b1 (BNat.b0 (BNat.b1 BNat.z))
def c6    : BNat := BNat.b0 (BNat.b1 (BNat.b1 BNat.z))
def c7    : BNat := BNat.b1 (BNat.b1 (BNat.b1 BNat.z))
def c9    : BNat := BNat.b1 (BNat.b0 (BNat.b0 (BNat.b1 BNat.z)))
def c10   : BNat := BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 BNat.z)))
def c60   : BNat := BNat.b0 (BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 BNat.z)))))
def c85   : BNat := BNat.b1 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 BNat.z))))))
def c100  : BNat := BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z))))))
def c110  : BNat := BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z))))))
def c240  : BNat := BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 BNat.z)))))))
def c770  : BNat := BNat.b0 (BNat.b1 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z)))))))))
def c1680 : BNat := BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z))))))))))
def c2000 : BNat := BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 BNat.z))))))))))

/-- Theorem 2a (Legacy 3-arg): COLREG Rule 19 (`vis < 2000 -> safe * 100 <= rec * 85`). -/
def checkKColreg19 (vis recSpd safeSpd : BNat) : KBool :=
  KBool.rec (motive := fun _ => KBool)
    KBool.ktrue
    (ble (bmul safeSpd c100) (bmul recSpd c85))
    (blt vis c2000)

def KColregRule19Gate (vis recSpd safeSpd : BNat) : Prop :=
  KEq (blt vis c2000) KBool.ktrue → KEq (ble (bmul safeSpd c100) (bmul recSpd c85)) KBool.ktrue

theorem checkKColreg19_sound (vis recSpd safeSpd : BNat)
    (h : KEq (checkKColreg19 vis recSpd safeSpd) KBool.ktrue) :
    KColregRule19Gate vis recSpd safeSpd :=
  KBool.rec
    (motive := fun b =>
      KEq (KBool.rec (motive := fun _ => KBool) KBool.ktrue (ble (bmul safeSpd c100) (bmul recSpd c85)) b) KBool.ktrue →
      KEq b KBool.ktrue →
      KEq (ble (bmul safeSpd c100) (bmul recSpd c85)) KBool.ktrue)
    (fun _ hf => kbool_no_confusion hf)
    (fun ht _ => ht)
    (blt vis c2000)
    h

/-- Theorem 2b (Full CPA/TCPA + Restricted Visibility Speed): `Verify_Colreg_Rule19`. -/
structure KColreg19FullInput : Type where
  mk ::
  vis      : BNat
  recSpd   : BNat
  safeSpd  : BNat
  cpa      : BNat
  minCpa   : BNat
  tcpa     : BNat
  minTcpa  : BNat

def checkKColreg19Fog (x : KColreg19FullInput) : KBool :=
  KBool.rec (motive := fun _ => KBool)
    KBool.ktrue
    (kand (ble (bmul x.safeSpd c100) (bmul x.recSpd c85)) (ble x.minTcpa x.tcpa))
    (blt x.vis c2000)

def checkKColreg19Full (x : KColreg19FullInput) : KBool :=
  kand (ble x.minCpa x.cpa) (checkKColreg19Fog x)

def KColreg19FullEnvelope (x : KColreg19FullInput) : Prop :=
  KAnd (KEq (ble x.minCpa x.cpa) KBool.ktrue)
       (KEq (blt x.vis c2000) KBool.ktrue →
         KAnd (KEq (ble (bmul x.safeSpd c100) (bmul x.recSpd c85)) KBool.ktrue)
              (KEq (ble x.minTcpa x.tcpa) KBool.ktrue))

theorem checkKColreg19Full_sound (x : KColreg19FullInput)
    (h : KEq (checkKColreg19Full x) KBool.ktrue) : KColreg19FullEnvelope x :=
  KAnd.intro
    (kand_left h)
    (KBool.rec
      (motive := fun b =>
        KEq (KBool.rec (motive := fun _ => KBool) KBool.ktrue
              (kand (ble (bmul x.safeSpd c100) (bmul x.recSpd c85)) (ble x.minTcpa x.tcpa)) b) KBool.ktrue →
        KEq b KBool.ktrue →
        KAnd (KEq (ble (bmul x.safeSpd c100) (bmul x.recSpd c85)) KBool.ktrue)
             (KEq (ble x.minTcpa x.tcpa) KBool.ktrue))
      (fun _ hf => kbool_no_confusion hf)
      (fun ht _ => KAnd.intro (kand_left ht) (kand_right ht))
      (blt x.vis c2000)
      (kand_right h))

/-- Theorem 3: IMO 7-Digit Modulo-10 Check-Digit Witness (`d1..d7`, `q` quotient s.t. `weightedSum = 10*q + d7`). -/
structure KImoWitness : Type where
  mk ::
  d1 : BNat
  d2 : BNat
  d3 : BNat
  d4 : BNat
  d5 : BNat
  d6 : BNat
  d7 : BNat
  q  : BNat

def kImoWeightedSum (w : KImoWitness) : BNat :=
  badd (bmul w.d1 c7)
    (badd (bmul w.d2 c6)
      (badd (bmul w.d3 c5)
        (badd (bmul w.d4 c4)
          (badd (bmul w.d5 c3) (bmul w.d6 c2)))))

def checkKImoWitness (w : KImoWitness) : KBool :=
  kand (ble c1 w.d1)
    (kand (ble w.d1 c9)
      (kand (ble w.d2 c9)
        (kand (ble w.d3 c9)
          (kand (ble w.d4 c9)
            (kand (ble w.d5 c9)
              (kand (ble w.d6 c9)
                (kand (ble w.d7 c9)
                  (beq (kImoWeightedSum w) (badd (bmul w.q c10) w.d7)))))))))

def KImoWitnessEnvelope (w : KImoWitness) : Prop :=
  KAnd (KEq (ble c1 w.d1) KBool.ktrue)
       (KEq (beq (kImoWeightedSum w) (badd (bmul w.q c10) w.d7)) KBool.ktrue)

theorem checkKImoWitness_sound (w : KImoWitness)
    (h : KEq (checkKImoWitness w) KBool.ktrue) : KImoWitnessEnvelope w :=
  KAnd.intro
    (kand_left h)
    (kand_right (kand_right (kand_right (kand_right (kand_right (kand_right (kand_right (kand_right h))))))))

/-- Legacy STCW Fatigue Gate (`nav > 110 -> watches >= 2`). -/
def checkKStcw (nav watches : BNat) : KBool :=
  KBool.rec (motive := fun _ => KBool)
    KBool.ktrue
    (ble c2 watches)
    (blt c110 nav)

def KStcwFatigueGate (nav watches : BNat) : Prop :=
  KEq (blt c110 nav) KBool.ktrue → KEq (ble c2 watches) KBool.ktrue

theorem checkKStcw_sound (nav watches : BNat)
    (h : KEq (checkKStcw nav watches) KBool.ktrue) :
    KStcwFatigueGate nav watches :=
  KBool.rec
    (motive := fun b =>
      KEq (KBool.rec (motive := fun _ => KBool) KBool.ktrue (ble c2 watches) b) KBool.ktrue →
      KEq b KBool.ktrue →
      KEq (ble c2 watches) KBool.ktrue)
    (fun _ hf => kbool_no_confusion hf)
    (fun ht _ => ht)
    (blt c110 nav)
    h

/-- Theorem 4: STCW / MLC Rest Hours Gate (`Verify_STCW_Rest_Hours`). -/
structure KStcwRestInput : Type where
  mk ::
  rest24h     : BNat
  rest7d      : BNat
  longestRest : BNat
  periods24h  : BNat

def checkKStcwRest (x : KStcwRestInput) : KBool :=
  kand (ble c100 x.rest24h)
    (kand (ble x.rest24h c240)
      (kand (ble c770 x.rest7d)
        (kand (ble x.rest7d c1680)
          (kand (ble c1 x.periods24h)
            (kand (ble x.periods24h c2)
              (kand (ble c60 x.longestRest)
                (ble x.longestRest x.rest24h)))))))

def KStcwRestEnvelope (x : KStcwRestInput) : Prop :=
  KAnd (KEq (ble c100 x.rest24h) KBool.ktrue)
       (KAnd (KEq (ble c770 x.rest7d) KBool.ktrue)
             (KAnd (KEq (ble x.periods24h c2) KBool.ktrue)
                   (KEq (ble c60 x.longestRest) KBool.ktrue)))

theorem checkKStcwRest_sound (x : KStcwRestInput)
    (h : KEq (checkKStcwRest x) KBool.ktrue) : KStcwRestEnvelope x :=
  KAnd.intro
    (kand_left h)
    (KAnd.intro
      (kand_left (kand_right (kand_right h)))
      (KAnd.intro
        (kand_left (kand_right (kand_right (kand_right (kand_right (kand_right h))))))
        (kand_left (kand_right (kand_right (kand_right (kand_right (kand_right (kand_right h)))))))))

/-- Theorem 5: Multi-Regime Sanctions & Dark-Fleet STS Lock Gate (`Verify_Sanction_Lock`). -/
structure KSanctionInput : Type where
  mk ::
  ofacHit    : KBool
  euHit      : KBool
  unHit      : KBool
  ukHit      : KBool
  stsHit     : KBool
  aisGapMin  : BNat
  maxGapMin  : BNat

def checkKSanctionLock (x : KSanctionInput) : KBool :=
  kand (knot x.ofacHit)
    (kand (knot x.euHit)
      (kand (knot x.unHit)
        (kand (knot x.ukHit)
          (kand (knot x.stsHit)
            (ble x.aisGapMin x.maxGapMin)))))

def KSanctionLockEnvelope (x : KSanctionInput) : Prop :=
  KAnd (KEq (knot x.ofacHit) KBool.ktrue)
       (KAnd (KEq (knot x.euHit) KBool.ktrue)
             (KAnd (KEq (knot x.unHit) KBool.ktrue)
                   (KAnd (KEq (knot x.ukHit) KBool.ktrue)
                         (KAnd (KEq (knot x.stsHit) KBool.ktrue)
                               (KEq (ble x.aisGapMin x.maxGapMin) KBool.ktrue)))))

theorem checkKSanctionLock_sound (x : KSanctionInput)
    (h : KEq (checkKSanctionLock x) KBool.ktrue) : KSanctionLockEnvelope x :=
  KAnd.intro (kand_left h)
    (KAnd.intro (kand_left (kand_right h))
      (KAnd.intro (kand_left (kand_right (kand_right h)))
        (KAnd.intro (kand_left (kand_right (kand_right (kand_right h))))
          (KAnd.intro (kand_left (kand_right (kand_right (kand_right (kand_right h)))))
            (kand_right (kand_right (kand_right (kand_right (kand_right h)))))))))

/-- Theorem 6: Weather & Significant Wave Height Limit Gate (`Verify_Weather_Wave_Limit`). -/
structure KWeatherWaveInput : Type where
  mk ::
  hsMm       : BNat
  maxHsMm    : BNat
  windCkn    : BNat
  maxWindCkn : BNat

def checkKWeatherWave (x : KWeatherWaveInput) : KBool :=
  kand (blt c0 x.maxHsMm)
    (kand (blt c0 x.maxWindCkn)
      (kand (ble x.hsMm x.maxHsMm)
        (ble x.windCkn x.maxWindCkn)))

def KWeatherWaveEnvelope (x : KWeatherWaveInput) : Prop :=
  KAnd (KEq (blt c0 x.maxHsMm) KBool.ktrue)
       (KAnd (KEq (blt c0 x.maxWindCkn) KBool.ktrue)
             (KAnd (KEq (ble x.hsMm x.maxHsMm) KBool.ktrue)
                   (KEq (ble x.windCkn x.maxWindCkn) KBool.ktrue)))

theorem checkKWeatherWave_sound (x : KWeatherWaveInput)
    (h : KEq (checkKWeatherWave x) KBool.ktrue) : KWeatherWaveEnvelope x :=
  KAnd.intro (kand_left h)
    (KAnd.intro (kand_left (kand_right h))
      (KAnd.intro (kand_left (kand_right (kand_right h)))
        (kand_right (kand_right (kand_right h)))))

/-- Regulatory Theorem: Authority Technical Commercial Secret Redaction Gate. -/
inductive KExportMode : Type where
  | ExecutiveFull      : KExportMode
  | AuthorityTechnical : KExportMode

structure KExportField : Type where
  mk ::
  isCommercialSecret : KBool
  isRedacted         : KBool

def checkKFieldsRedacted (fs : KList KExportField) : KBool :=
  KList.rec
    (motive := fun _ => KBool)
    KBool.ktrue
    (fun f _ ih => kand (kor (knot f.isCommercialSecret) f.isRedacted) ih)
    fs

def checkKAuthorityRedaction (mode : KExportMode) (fs : KList KExportField) : KBool :=
  KExportMode.rec (motive := fun _ => KBool)
    KBool.ktrue
    (checkKFieldsRedacted fs)
    mode

def modeIsAuthority (mode : KExportMode) : KBool :=
  KExportMode.rec (motive := fun _ => KBool) KBool.kfalse KBool.ktrue mode

def KAuthorityRedactionInvariant (mode : KExportMode) (fs : KList KExportField) : Prop :=
  KEq (modeIsAuthority mode) KBool.ktrue → KEq (checkKFieldsRedacted fs) KBool.ktrue

theorem checkKAuthorityRedaction_sound (mode : KExportMode) (fs : KList KExportField)
    (h : KEq (checkKAuthorityRedaction mode fs) KBool.ktrue) :
    KAuthorityRedactionInvariant mode fs :=
  KExportMode.rec
    (motive := fun m =>
      KEq (checkKAuthorityRedaction m fs) KBool.ktrue →
      KEq (modeIsAuthority m) KBool.ktrue →
      KEq (checkKFieldsRedacted fs) KBool.ktrue)
    (fun _ hf => kbool_no_confusion hf)
    (fun ht _ => ht)
    mode
    h

/-- Preserved 4-Gate Operational Proposal Envelope for SandboxedLean4KernelBridge. -/
structure KOperationalInput : Type where
  mk ::
  berth         : KBerthInput
  visMilliNm    : BNat
  recSpeedCkn   : BNat
  safeSpeedCkn  : BNat
  navTenthsHr   : BNat
  bridgeWatches : BNat
  exportMode    : KExportMode
  exportFields  : KList KExportField

def checkKOperational (p : KOperationalInput) : KBool :=
  kand (checkKBerthSafety p.berth)
       (kand (checkKColreg19 p.visMilliNm p.recSpeedCkn p.safeSpeedCkn)
             (kand (checkKStcw p.navTenthsHr p.bridgeWatches)
                   (checkKAuthorityRedaction p.exportMode p.exportFields)))

def KOperationalSafetyEnvelope (p : KOperationalInput) : Prop :=
  KAnd (KBerthSafetyEnvelope p.berth)
       (KAnd (KColregRule19Gate p.visMilliNm p.recSpeedCkn p.safeSpeedCkn)
             (KAnd (KStcwFatigueGate p.navTenthsHr p.bridgeWatches)
                   (KAuthorityRedactionInvariant p.exportMode p.exportFields)))

theorem checkKOperational_sound (p : KOperationalInput)
    (h : KEq (checkKOperational p) KBool.ktrue) : KOperationalSafetyEnvelope p :=
  KAnd.intro
    (checkKBerthSafety_sound p.berth (kand_left h))
    (KAnd.intro
      (checkKColreg19_sound p.visMilliNm p.recSpeedCkn p.safeSpeedCkn (kand_left (kand_right h)))
      (KAnd.intro
        (checkKStcw_sound p.navTenthsHr p.bridgeWatches (kand_left (kand_right (kand_right h))))
        (checkKAuthorityRedaction_sound p.exportMode p.exportFields (kand_right (kand_right (kand_right h))))))

/-- Composite All-6-Gate + AuthorityRedaction CIC Kernel Proof Envelope. -/
structure KSixGatesInput : Type where
  mk ::
  berth        : KBerthInput
  colregFull   : KColreg19FullInput
  imoWitness   : KImoWitness
  stcwRest     : KStcwRestInput
  sanction     : KSanctionInput
  weatherWave  : KWeatherWaveInput
  exportMode   : KExportMode
  exportFields : KList KExportField

def checkKSixGates (p : KSixGatesInput) : KBool :=
  kand (checkKBerthSafety p.berth)
    (kand (checkKColreg19Full p.colregFull)
      (kand (checkKImoWitness p.imoWitness)
        (kand (checkKStcwRest p.stcwRest)
          (kand (checkKSanctionLock p.sanction)
            (kand (checkKWeatherWave p.weatherWave)
              (checkKAuthorityRedaction p.exportMode p.exportFields))))))

def KSixGatesEnvelope (p : KSixGatesInput) : Prop :=
  KAnd (KBerthSafetyEnvelope p.berth)
    (KAnd (KColreg19FullEnvelope p.colregFull)
      (KAnd (KImoWitnessEnvelope p.imoWitness)
        (KAnd (KStcwRestEnvelope p.stcwRest)
          (KAnd (KSanctionLockEnvelope p.sanction)
            (KAnd (KWeatherWaveEnvelope p.weatherWave)
              (KAuthorityRedactionInvariant p.exportMode p.exportFields))))))

theorem checkKSixGates_sound (p : KSixGatesInput)
    (h : KEq (checkKSixGates p) KBool.ktrue) : KSixGatesEnvelope p :=
  KAnd.intro
    (checkKBerthSafety_sound p.berth (kand_left h))
    (KAnd.intro
      (checkKColreg19Full_sound p.colregFull (kand_left (kand_right h)))
      (KAnd.intro
        (checkKImoWitness_sound p.imoWitness (kand_left (kand_right (kand_right h))))
        (KAnd.intro
          (checkKStcwRest_sound p.stcwRest (kand_left (kand_right (kand_right (kand_right h)))))
          (KAnd.intro
            (checkKSanctionLock_sound p.sanction (kand_left (kand_right (kand_right (kand_right (kand_right h))))))
            (KAnd.intro
              (checkKWeatherWave_sound p.weatherWave (kand_left (kand_right (kand_right (kand_right (kand_right (kand_right h)))))))
              (checkKAuthorityRedaction_sound p.exportMode p.exportFields (kand_right (kand_right (kand_right (kand_right (kand_right (kand_right h))))))))))))

end

end CaelusKernelGate
