"""DEV rehearsal of TEST maintenance + incremental release integration.

No live entrypoint; no credentials; the TEST writer is not enabled by this
module. Caller must supply a pinned TEST adapter, independently approved exact
candidate and durable journal implementation. Never auto-recover mutations.
"""
import copy
import re
import time

def require(ok,code):
    if not ok: raise ValueError(code)

def integrate(*,core,maintenance,controller,request,expires,adapter_factory,
              initial,updated,approved,order,rows,gates,metadata_digest,
              verify_authorization,verify_guard_compatibility,store,read_store,
              verify_live,clock=lambda:int(time.time()*1000),sleep=time.sleep,preserved_heads=None):
    require(type(request) is str and re.fullmatch(r"[a-f0-9]{32}",request),"invalid_request")
    require(type(expires) is int and expires>clock(),"window_expired")
    # Optional TEST dependency backup pins must be part of the caller's
    # exact reviewed plan. They never authorize writing those dependencies.
    pins={} if preserved_heads is None else copy.deepcopy(preserved_heads)
    core.validate_scope(initial,updated,approved,order,rows,metadata_digest=metadata_digest,preserved_heads=pins)
    require(read_store() is None,"existing_release_requires_reconciliation")
    require(verify_authorization() is True,"authorization_unverified")
    require(verify_guard_compatibility() is True,"guard_compatibility_unverified")
    baseline=copy.deepcopy(rows)
    last=None
    sequence=0
    current_gate=None
    attempted=False

    def persist(phase):
        nonlocal last,sequence
        require(read_store()==last,"journal_drift")
        entry={"request":request,"expires":expires,"sequence":sequence+1,
               "phase":phase,"journal":copy.deepcopy(rows)}
        require(store(copy.deepcopy(entry)) is True,"checkpoint_not_persisted")
        require(read_store()==entry,"checkpoint_readback_failed")
        last=entry
        sequence+=1
        return True

    def authorized_gate():
        return (verify_authorization() is True and current_gate is not None
                and current_gate() is True)

    def checkpoint(snapshot):
        require(snapshot==rows,"checkpoint_rows_mismatch")
        require(authorized_gate(),"maintenance_or_approval_lost")
        return persist("release_checkpoint")

    def transport_gate(role,action):
        phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}.get(action)
        return bool(phase and role in approved and last is not None
                    and last["phase"]=="release_checkpoint"
                    and last["journal"]==rows and rows[role]["phase"]==phase
                    and read_store()==last and authorized_gate())

    adapter=adapter_factory(checkpoint,transport_gate)
    require(adapter.environment=="TEST","wrong_environment")

    def verify_baseline():
        return (verify_authorization() is True and verify_guard_compatibility() is True
                and rows==baseline and all(adapter.observe(r)==initial[r] for r in order)
                and core.verify_preserved_heads(adapter,initial,pins))

    def publish(gate):
        nonlocal current_gate,attempted
        current_gate=gate
        require(authorized_gate(),"maintenance_or_approval_lost")
        attempted=True
        result=core.execute(adapter,initial,updated,approved,order,rows,gates,
            metadata_digest=metadata_digest,maintenance_check=authorized_gate,sleep=sleep,preserved_heads=pins)
        return result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS" and result["journal"]==rows

    def verify_release():
        return (attempted and authorized_gate() and verify_guard_compatibility() is True
                and all(core.expected(adapter.observe(r),initial[r],rows[r]["release"],
                                      updated[r],initial[r].editor if r in pins else updated[r]) for r in order)
                and core.verify_preserved_heads(adapter,initial,pins)
                and verify_live() is True)

    def record(phase):
        require(verify_authorization() is True,"authorization_unverified")
        if phase=="resume_attempt":
            require(authorized_gate(),"maintenance_or_approval_lost")
        return persist(phase)

    return maintenance.guarded_release(controller,request,expires,
        verify_baseline=verify_baseline,publish=publish,verify_release=verify_release,
        checkpoint=record,clock=clock,sleep=sleep)

def classify_recovery(*,entry,controller,request,observe,verify_known_state):
    """Read-only classification. Never clears a stale execution marker,
    replays a mutation, or resumes notifications. A separate authorized
    recovery procedure must reconcile actual version/editor and journal."""
    require(type(entry) is dict and entry.get("request")==request,"unknown_release")
    state=controller.status()
    if state["active"] and state["active"]["stale"]:
        return "STALE_EXECUTION_REQUIRES_MANUAL_RECONCILIATION"
    if state["request"] not in (None,request):
        return "FOREIGN_MAINTENANCE"
    actual=observe()
    if verify_known_state(entry,actual) is not True:
        return "UNKNOWN_RELEASE_STATE"
    if entry["phase"]=="resumed_verified" and state["request"] is None:
        return "COMPLETED_OBSERVED"
    return "RECONCILED_REQUIRES_EXPLICIT_RECOVERY"
