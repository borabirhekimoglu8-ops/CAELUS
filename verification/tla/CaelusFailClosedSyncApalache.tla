------------------- MODULE CaelusFailClosedSyncApalache -------------------
\* Apalache Snowcat Z3-Backed Symbolic Model Checking Specification
\* Verifies bounded symbolic traces (k <= 10) for CaelusFailClosedSync safety invariants.
EXTENDS Naturals, FiniteSets

VARIABLES
    \* @type: Str -> Set(Int);
    pierRecords,
    \* @type: Str -> Int;
    merkleRoot,
    \* @type: Str -> Bool;
    linkUp,
    \* @type: Int;
    dropBudget,
    \* @type: Bool;
    daemonUp,
    \* @type: Str;
    uiTelemetry,
    \* @type: Int -> Str;
    inboxStage,
    \* @type: Set(Int);
    committedInbox

Piers == {"Pier_Cesme", "Pier_Seferihisar", "Pier_Chios"}
MaxRecords == 2
MaxInboxFiles == 2
MaxLinkDrops == 1

Base == INSTANCE CaelusFailClosedSync WITH
    Piers <- Piers,
    MaxRecords <- MaxRecords,
    MaxInboxFiles <- MaxInboxFiles,
    MaxLinkDrops <- MaxLinkDrops

Init == Base!Init
Next == Base!Next

TypeOK == Base!TypeOK
StrictFailClosedOnMissingData == Base!StrictFailClosedOnMissingData
NoPartialInboxCommit == Base!NoPartialInboxCommit
NoSplitBrainState == Base!NoSplitBrainState
=============================================================================
