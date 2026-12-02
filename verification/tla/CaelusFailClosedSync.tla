------------------------ MODULE CaelusFailClosedSync ------------------------
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS
    Piers,          \* e.g. {"Pier_Cesme", "Pier_Seferihisar", "Pier_Chios"}
    MaxRecords,     \* Bound for finite TLC state space, e.g. 2
    MaxInboxFiles,  \* Bound for inbox files (M38/M45), e.g. 2
    MaxLinkDrops    \* Bound on transient link-drop events before links stabilize

VARIABLES
    pierRecords,    \* [Piers -> SUBSET (1..MaxRecords)] CRDT G-Set / Loro-Automerge state
    merkleRoot,     \* [Piers -> Nat] Monotonic Merkle-DAG root version per pier
    linkUp,         \* [Piers -> BOOLEAN] Air-gapped / intermittent link state
    dropBudget,     \* 0..MaxLinkDrops remaining transient link-drop faults
    daemonUp,       \* BOOLEAN: Local 127.0.0.1:8787 daemon status
    uiTelemetry,    \* "VERI_YOK" | "VERIFIED_LIVE" (Fail-Closed discipline)
    inboxStage,     \* [1..MaxInboxFiles -> {"ABSENT", "WRITING", "CORRUPT", "VERIFIED"}]
    committedInbox  \* SUBSET (1..MaxInboxFiles)

vars == <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>

MaxMerkleHeight == Cardinality(Piers) * MaxRecords * 2

TypeOK ==
    /\ pierRecords \in [Piers -> SUBSET (1..MaxRecords)]
    /\ merkleRoot \in [Piers -> 0..MaxMerkleHeight]
    /\ linkUp \in [Piers -> BOOLEAN]
    /\ dropBudget \in 0..MaxLinkDrops
    /\ daemonUp \in BOOLEAN
    /\ uiTelemetry \in {"VERI_YOK", "VERIFIED_LIVE"}
    /\ inboxStage \in [1..MaxInboxFiles -> {"ABSENT", "WRITING", "CORRUPT", "VERIFIED"}]
    /\ committedInbox \subseteq (1..MaxInboxFiles)

Init ==
    /\ pierRecords = [p \in Piers |-> {}]
    /\ merkleRoot = [p \in Piers |-> 0]
    /\ linkUp = [p \in Piers |-> TRUE]
    /\ dropBudget = MaxLinkDrops
    /\ daemonUp = TRUE
    /\ uiTelemetry = "VERI_YOK"
    /\ inboxStage = [f \in 1..MaxInboxFiles |-> "ABSENT"]
    /\ committedInbox = {}

\* 1. Pier creates a verified local record (e.g. M15 Captain Memo, M32 Agency Log, M42 Decision Note)
LocalPierWrite(p, r) ==
    /\ r \notin pierRecords[p]
    /\ merkleRoot[p] < MaxMerkleHeight
    /\ pierRecords' = [pierRecords EXCEPT ![p] = @ \cup {r}]
    /\ merkleRoot' = [merkleRoot EXCEPT ![p] = @ + 1]
    /\ UNCHANGED <<linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>

\* 2. Multi-Pier CRDT Merge when both piers have linkUp = TRUE
SyncPiers(p1, p2) ==
    /\ p1 # p2
    /\ linkUp[p1] /\ linkUp[p2]
    /\ pierRecords[p1] # pierRecords[p2]
    /\ LET merged == pierRecords[p1] \cup pierRecords[p2]
           nextRoot == IF merkleRoot[p1] >= merkleRoot[p2]
                       THEN merkleRoot[p1] + 1
                       ELSE merkleRoot[p2] + 1
       IN /\ nextRoot <= MaxMerkleHeight
          /\ pierRecords' = [pierRecords EXCEPT ![p1] = merged, ![p2] = merged]
          /\ merkleRoot' = [merkleRoot EXCEPT ![p1] = nextRoot, ![p2] = nextRoot]
    /\ UNCHANGED <<linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>

\* 3a. Intermittent Air-Gapped Link Drop
LinkDrop(p) ==
    /\ dropBudget > 0
    /\ linkUp[p] = TRUE
    /\ linkUp' = [linkUp EXCEPT ![p] = FALSE]
    /\ dropBudget' = dropBudget - 1
    /\ UNCHANGED <<pierRecords, merkleRoot, daemonUp, uiTelemetry, inboxStage, committedInbox>>

\* 3b. Intermittent Air-Gapped Link Reconnection
LinkRecover(p) ==
    /\ linkUp[p] = FALSE
    /\ linkUp' = [linkUp EXCEPT ![p] = TRUE]
    /\ UNCHANGED <<pierRecords, merkleRoot, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>

\* 4. Local Daemon Crash -> Atomic Fail-Closed Transition to VERI_YOK
DaemonCrash ==
    /\ daemonUp = TRUE
    /\ daemonUp' = FALSE
    /\ uiTelemetry' = "VERI_YOK"
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, inboxStage, committedInbox>>

\* 5. Local Daemon Restart (Stays VERI_YOK until explicit verified heartbeat)
DaemonRestart ==
    /\ daemonUp = FALSE
    /\ daemonUp' = TRUE
    /\ uiTelemetry' = "VERI_YOK"
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, inboxStage, committedInbox>>

\* 6. UI Receives Verified Heartbeat from Healthy Daemon
DaemonEmitVerified ==
    /\ daemonUp = TRUE
    /\ uiTelemetry # "VERIFIED_LIVE"
    /\ uiTelemetry' = "VERIFIED_LIVE"
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, inboxStage, committedInbox>>

\* 7. Atomic Inbox Ingestion (M38 Contracts / M45 Actual Voyage CSVs: temp -> SHA-256 -> atomic rename)
InboxStartWrite(f) ==
    /\ inboxStage[f] = "ABSENT"
    /\ inboxStage' = [inboxStage EXCEPT ![f] = "WRITING"]
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, committedInbox>>

InboxCorrupt(f) ==
    /\ inboxStage[f] = "WRITING"
    /\ inboxStage' = [inboxStage EXCEPT ![f] = "CORRUPT"]
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, committedInbox>>

InboxVerifyAndCommit(f) ==
    /\ daemonUp = TRUE
    /\ inboxStage[f] = "WRITING"
    /\ inboxStage' = [inboxStage EXCEPT ![f] = "VERIFIED"]
    /\ committedInbox' = committedInbox \cup {f}
    /\ UNCHANGED <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry>>

Next ==
    \/ \E p \in Piers, r \in 1..MaxRecords : LocalPierWrite(p, r)
    \/ \E p1, p2 \in Piers : SyncPiers(p1, p2)
    \/ \E p \in Piers : LinkDrop(p) \/ LinkRecover(p)
    \/ DaemonCrash
    \/ DaemonRestart
    \/ DaemonEmitVerified
    \/ \E f \in 1..MaxInboxFiles :
           InboxStartWrite(f) \/ InboxCorrupt(f) \/ InboxVerifyAndCommit(f)

\* ======================== SAFETY INVARIANTS ========================

\* Never serve live/fabricated telemetry when local daemon is down
StrictFailClosedOnMissingData ==
    (~daemonUp) => (uiTelemetry = "VERI_YOK")

\* Partial-write or corrupted M38/M45 inbox files can NEVER be committed
NoPartialInboxCommit ==
    \A f \in committedInbox : inboxStage[f] = "VERIFIED"

\* Pier CRDT cardinality is strictly bounded by monotonic Merkle-DAG root height
NoSplitBrainState ==
    \A p \in Piers : Cardinality(pierRecords[p]) <= merkleRoot[p]

\* Action property: Merkle-DAG root versions are strictly monotonic non-decreasing
MonotonicMerkleDagRoot ==
    [][\A p \in Piers : merkleRoot'[p] >= merkleRoot[p]]_vars

\* ======================== LIVENESS PROPERTY ========================

\* Under weak fairness of link reconnection and CRDT sync, all piers ALWAYS eventually converge
Fairness ==
    /\ \A p \in Piers : WF_vars(LinkRecover(p))
    /\ \A p1, p2 \in Piers : WF_vars(SyncPiers(p1, p2))

EventualPierConvergence ==
    []<>(\A p1, p2 \in Piers : pierRecords[p1] = pierRecords[p2])

Spec == Init /\ [][Next]_vars /\ Fairness
=============================================================================
