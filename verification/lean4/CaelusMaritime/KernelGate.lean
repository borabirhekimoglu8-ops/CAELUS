prelude
/-
  CAELUS OS — Ultra-Fast Zero-`Init` Lean 4 CIC Kernel Proof Gate (`CaelusMaritime.KernelGate`)
  Uses pure Calculus of Inductive Constructions (`CIC`) primitive `.rec` eliminators under
  `noncomputable section` with `prelude` (~6 KB `.olean`, zero 180 MB `Init.olean` I/O) so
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

/-- Exact constants: `2000`, `100`, `85`, `110`, `2`. -/
def c2000 : BNat := BNat.b0 (BNat.b0 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b1 BNat.z))))))))))
def c100  : BNat := BNat.b0 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z))))))
def c85   : BNat := BNat.b1 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b0 (BNat.b1 BNat.z))))))
def c110  : BNat := BNat.b0 (BNat.b1 (BNat.b1 (BNat.b1 (BNat.b0 (BNat.b1 (BNat.b1 BNat.z))))))
def c2    : BNat := BNat.b0 (BNat.b1 BNat.z)

/-- Theorem 2: COLREG Rule 19 (`vis < 2000 -> safe * 100 <= rec * 85`). -/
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

/-- Theorem 3: STCW Fatigue Gate (`nav > 110 -> watches >= 2`). -/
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

/-- Theorem 4: Authority Technical Commercial Secret Redaction Gate. -/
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

/-- Composite Operational Proposal Envelope combining all 4 Maritime Safety & Regulatory Gates. -/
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

end

end CaelusKernelGate
