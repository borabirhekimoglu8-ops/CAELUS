---- MODULE CaelusFailClosedSyncTrace_TTrace_1796227509 ----
EXTENDS CaelusFailClosedSyncTrace, Sequences, TLCExt, Toolbox, Naturals, TLC

_expression ==
    LET CaelusFailClosedSyncTrace_TEExpression == INSTANCE CaelusFailClosedSyncTrace_TEExpression
    IN CaelusFailClosedSyncTrace_TEExpression!expression
----

_trace ==
    LET CaelusFailClosedSyncTrace_TETrace == INSTANCE CaelusFailClosedSyncTrace_TETrace
    IN CaelusFailClosedSyncTrace_TETrace!trace
----

_inv ==
    ~(
        TLCGet("level") = Len(_TETrace)
        /\
        daemonUp = (TRUE)
        /\
        dropBudget = (5)
        /\
        inboxStage = (<<"CORRUPT", "ABSENT">>)
        /\
        linkUp = ([Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> FALSE])
        /\
        merkleRoot = ([Pier_Cesme |-> 2, Pier_Seferihisar |-> 2, Pier_Chios |-> 0])
        /\
        committedInbox = ({})
        /\
        traceIdx = (8)
        /\
        uiTelemetry = ("VERIFIED_LIVE")
        /\
        pierRecords = ([Pier_Cesme |-> {1, 2}, Pier_Seferihisar |-> {1, 2}, Pier_Chios |-> {}])
    )
----

_init ==
    /\ inboxStage = _TETrace[1].inboxStage
    /\ merkleRoot = _TETrace[1].merkleRoot
    /\ committedInbox = _TETrace[1].committedInbox
    /\ traceIdx = _TETrace[1].traceIdx
    /\ dropBudget = _TETrace[1].dropBudget
    /\ linkUp = _TETrace[1].linkUp
    /\ uiTelemetry = _TETrace[1].uiTelemetry
    /\ pierRecords = _TETrace[1].pierRecords
    /\ daemonUp = _TETrace[1].daemonUp
----

_next ==
    /\ \E i,j \in DOMAIN _TETrace:
        /\ \/ /\ j = i + 1
              /\ i = TLCGet("level")
        /\ inboxStage  = _TETrace[i].inboxStage
        /\ inboxStage' = _TETrace[j].inboxStage
        /\ merkleRoot  = _TETrace[i].merkleRoot
        /\ merkleRoot' = _TETrace[j].merkleRoot
        /\ committedInbox  = _TETrace[i].committedInbox
        /\ committedInbox' = _TETrace[j].committedInbox
        /\ traceIdx  = _TETrace[i].traceIdx
        /\ traceIdx' = _TETrace[j].traceIdx
        /\ dropBudget  = _TETrace[i].dropBudget
        /\ dropBudget' = _TETrace[j].dropBudget
        /\ linkUp  = _TETrace[i].linkUp
        /\ linkUp' = _TETrace[j].linkUp
        /\ uiTelemetry  = _TETrace[i].uiTelemetry
        /\ uiTelemetry' = _TETrace[j].uiTelemetry
        /\ pierRecords  = _TETrace[i].pierRecords
        /\ pierRecords' = _TETrace[j].pierRecords
        /\ daemonUp  = _TETrace[i].daemonUp
        /\ daemonUp' = _TETrace[j].daemonUp

\* Uncomment the ASSUME below to write the states of the error trace
\* to the given file in Json format. Note that you can pass any tuple
\* to `JsonSerialize`. For example, a sub-sequence of _TETrace.
    \* ASSUME
    \*     LET J == INSTANCE Json
    \*         IN J!JsonSerialize("CaelusFailClosedSyncTrace_TTrace_1796227509.json", _TETrace)

=============================================================================

 Note that you can extract this module `CaelusFailClosedSyncTrace_TEExpression`
  to a dedicated file to reuse `expression` (the module in the 
  dedicated `CaelusFailClosedSyncTrace_TEExpression.tla` file takes precedence 
  over the module `CaelusFailClosedSyncTrace_TEExpression` below).

---- MODULE CaelusFailClosedSyncTrace_TEExpression ----
EXTENDS CaelusFailClosedSyncTrace, Sequences, TLCExt, Toolbox, Naturals, TLC

expression == 
    [
        \* To hide variables of the `CaelusFailClosedSyncTrace` spec from the error trace,
        \* remove the variables below.  The trace will be written in the order
        \* of the fields of this record.
        inboxStage |-> inboxStage
        ,merkleRoot |-> merkleRoot
        ,committedInbox |-> committedInbox
        ,traceIdx |-> traceIdx
        ,dropBudget |-> dropBudget
        ,linkUp |-> linkUp
        ,uiTelemetry |-> uiTelemetry
        ,pierRecords |-> pierRecords
        ,daemonUp |-> daemonUp
        
        \* Put additional constant-, state-, and action-level expressions here:
        \* ,_stateNumber |-> _TEPosition
        \* ,_inboxStageUnchanged |-> inboxStage = inboxStage'
        
        \* Format the `inboxStage` variable as Json value.
        \* ,_inboxStageJson |->
        \*     LET J == INSTANCE Json
        \*     IN J!ToJson(inboxStage)
        
        \* Lastly, you may build expressions over arbitrary sets of states by
        \* leveraging the _TETrace operator.  For example, this is how to
        \* count the number of times a spec variable changed up to the current
        \* state in the trace.
        \* ,_inboxStageModCount |->
        \*     LET F[s \in DOMAIN _TETrace] ==
        \*         IF s = 1 THEN 0
        \*         ELSE IF _TETrace[s].inboxStage # _TETrace[s-1].inboxStage
        \*             THEN 1 + F[s-1] ELSE F[s-1]
        \*     IN F[_TEPosition - 1]
    ]

=============================================================================



Parsing and semantic processing can take forever if the trace below is long.
 In this case, it is advised to uncomment the module below to deserialize the
 trace from a generated binary file.

\*
\*---- MODULE CaelusFailClosedSyncTrace_TETrace ----
\*EXTENDS CaelusFailClosedSyncTrace, IOUtils, TLC
\*
\*trace == IODeserialize("CaelusFailClosedSyncTrace_TTrace_1796227509.bin", TRUE)
\*
\*=============================================================================
\*

---- MODULE CaelusFailClosedSyncTrace_TETrace ----
EXTENDS CaelusFailClosedSyncTrace, TLC

trace == 
    <<
    ([daemonUp |-> TRUE,dropBudget |-> 6,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> TRUE],merkleRoot |-> [Pier_Cesme |-> 0, Pier_Seferihisar |-> 0, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 1,uiTelemetry |-> "VERI_YOK",pierRecords |-> [Pier_Cesme |-> {}, Pier_Seferihisar |-> {}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 6,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> TRUE],merkleRoot |-> [Pier_Cesme |-> 0, Pier_Seferihisar |-> 0, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 2,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {}, Pier_Seferihisar |-> {}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 6,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> TRUE],merkleRoot |-> [Pier_Cesme |-> 1, Pier_Seferihisar |-> 0, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 3,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1}, Pier_Seferihisar |-> {}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 6,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> TRUE],merkleRoot |-> [Pier_Cesme |-> 1, Pier_Seferihisar |-> 1, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 4,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1}, Pier_Seferihisar |-> {2}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 5,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> FALSE],merkleRoot |-> [Pier_Cesme |-> 1, Pier_Seferihisar |-> 1, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 5,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1}, Pier_Seferihisar |-> {2}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 5,inboxStage |-> <<"ABSENT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> FALSE],merkleRoot |-> [Pier_Cesme |-> 2, Pier_Seferihisar |-> 2, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 6,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1, 2}, Pier_Seferihisar |-> {1, 2}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 5,inboxStage |-> <<"WRITING", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> FALSE],merkleRoot |-> [Pier_Cesme |-> 2, Pier_Seferihisar |-> 2, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 7,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1, 2}, Pier_Seferihisar |-> {1, 2}, Pier_Chios |-> {}]]),
    ([daemonUp |-> TRUE,dropBudget |-> 5,inboxStage |-> <<"CORRUPT", "ABSENT">>,linkUp |-> [Pier_Cesme |-> TRUE, Pier_Seferihisar |-> TRUE, Pier_Chios |-> FALSE],merkleRoot |-> [Pier_Cesme |-> 2, Pier_Seferihisar |-> 2, Pier_Chios |-> 0],committedInbox |-> {},traceIdx |-> 8,uiTelemetry |-> "VERIFIED_LIVE",pierRecords |-> [Pier_Cesme |-> {1, 2}, Pier_Seferihisar |-> {1, 2}, Pier_Chios |-> {}]])
    >>
----


=============================================================================

---- CONFIG CaelusFailClosedSyncTrace_TTrace_1796227509 ----
CONSTANTS
    Piers = { "Pier_Cesme" , "Pier_Seferihisar" , "Pier_Chios" }
    MaxRecords = 3
    MaxInboxFiles = 2
    MaxLinkDrops = 6

INVARIANT
    _inv

CHECK_DEADLOCK
    \* CHECK_DEADLOCK off because of PROPERTY or INVARIANT above.
    FALSE

INIT
    _init

NEXT
    _next

CONSTANT
    _TETrace <- _trace

ALIAS
    _expression
=============================================================================
\* Generated on Wed Dec 02 19:05:11 TRT 2026