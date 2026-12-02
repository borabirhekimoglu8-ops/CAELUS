--------------------- MODULE CaelusFailClosedSyncTrace ---------------------
\* Implementation-to-Spec Trace Validation (Kuppe / MSR Methodology)
\* Replays NDJSON execution traces emitted by Rust DST (`target/dst_trace.ndjson`)
\* directly against `CaelusFailClosedSync!Init` and `CaelusFailClosedSync!Next`.
EXTENDS Naturals, FiniteSets, Sequences, Json, IOUtils, TLC

CONSTANTS
    Piers,
    MaxRecords,
    MaxInboxFiles,
    MaxLinkDrops

VARIABLES
    pierRecords,
    merkleRoot,
    linkUp,
    dropBudget,
    daemonUp,
    uiTelemetry,
    inboxStage,
    committedInbox,
    traceIdx

baseVars == <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>
traceVars == <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox, traceIdx>>

Base == INSTANCE CaelusFailClosedSync

TraceFile ==
    IF "TRACE_PATH" \in DOMAIN IOEnv
    THEN IOEnv.TRACE_PATH
    ELSE "../../target/dst_trace.ndjson"

RawTrace == ndJsonDeserialize(TraceFile)

SeqToSet(s) == { s[i] : i \in DOMAIN s }

IntToStr(n) ==
    CASE n = 1 -> "1"
      [] n = 2 -> "2"
      [] n = 3 -> "3"
      [] n = 4 -> "4"
      [] OTHER -> ToString(n)

MatchTraceEntry(entry) ==
    /\ pierRecords = [p \in Piers |-> SeqToSet(entry.pierRecords[p])]
    /\ merkleRoot = [p \in Piers |-> entry.merkleRoot[p]]
    /\ linkUp = [p \in Piers |-> entry.linkUp[p]]
    /\ dropBudget = entry.dropBudget
    /\ daemonUp = entry.daemonUp
    /\ uiTelemetry = entry.uiTelemetry
    /\ inboxStage = [f \in 1..MaxInboxFiles |-> entry.inboxStage[IntToStr(f)]]
    /\ committedInbox = SeqToSet(entry.committedInbox)

MatchNextTraceEntry(entry) ==
    /\ pierRecords' = [p \in Piers |-> SeqToSet(entry.pierRecords[p])]
    /\ merkleRoot' = [p \in Piers |-> entry.merkleRoot[p]]
    /\ linkUp' = [p \in Piers |-> entry.linkUp[p]]
    /\ dropBudget' = entry.dropBudget
    /\ daemonUp' = entry.daemonUp
    /\ uiTelemetry' = entry.uiTelemetry
    /\ inboxStage' = [f \in 1..MaxInboxFiles |-> entry.inboxStage[IntToStr(f)]]
    /\ committedInbox' = SeqToSet(entry.committedInbox)

TraceInit ==
    /\ Len(RawTrace) >= 1
    /\ traceIdx = 1
    /\ MatchTraceEntry(RawTrace[1])
    /\ Base!Init

TraceAdvance ==
    /\ traceIdx < Len(RawTrace)
    /\ traceIdx' = traceIdx + 1
    /\ MatchNextTraceEntry(RawTrace[traceIdx + 1])
    /\ Base!Next

TraceDone ==
    /\ traceIdx = Len(RawTrace)
    /\ UNCHANGED traceVars

TraceNext ==
    \/ TraceAdvance
    \/ TraceDone

TraceTypeOK ==
    /\ Base!TypeOK
    /\ traceIdx \in 1..Len(RawTrace)

TraceStrictFailClosed == Base!StrictFailClosedOnMissingData
TraceNoPartialInboxCommit == Base!NoPartialInboxCommit
TraceNoSplitBrainState == Base!NoSplitBrainState
TraceMonotonicMerkle == Base!MonotonicMerkleDagRoot

\* Liveness check ensuring TLC was able to replay EVERY single step of the Rust NDJSON trace!
\* If any Rust transition violates Base!Next, TraceAdvance is disabled before Len(RawTrace) and TLC fails!
TraceCompletelyValidated ==
    <>(traceIdx = Len(RawTrace))

TraceSpec ==
    /\ TraceInit
    /\ [][TraceNext]_traceVars
    /\ WF_traceVars(TraceAdvance)
=============================================================================
