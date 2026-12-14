"""DEV-only composition of scoped incremental releases and the verified PROD gate.

No live entrypoint, HTTP, credentials or automatic authorization. Initially
only admin/personal/staff changes are supported: preserve the exact v8 bridge
and controller throughout. A separately reviewed live binding must supply
the pinned adapter, clearance, durable CAS journal and signed controller.
"""
import copy
import hashlib
import json
import re
import time

ROLES={"central","admin","personal","staff"}
VERSIONS={"central":8,"admin":6,"personal":4,"staff":6}
GUARD_DIGEST="a4a55394c796b67a6a4ab8ab3fd953120f262d5662f1a2b676fc46b76029423f"
GUARD_IDENTITY=("2ab57e77de7c14e0346138dfbf12bc39e3a307217414d435e9a79f4bca7fe5ff",
                "66a82a8f507b3d7fcd480cb21097cff415e23c196a6c29496fb4e45875e7596a",
                "c9c811bcb037874f87c21bfd306ba719127f7b69ad1d1940ffb29987068c2d2e")

def require(ok,code):
    if not ok:raise ValueError(code)

def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def source_digest(source):
    return digest(sorted((n,t,s) for (n,t),s in source.items()))

def running(s):
    return (s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and s["request"] is None
            and s["expires"] is None and not s["expired"] and not(s["active"] and s["active"]["stale"]))

def own_pause(s,req,clock):
    return (s["state"] in ("DRAINING","PAUSED") and s["request"]==req["request"]
            and s["expires"]==req["expires"] and not s["expired"]
            and clock()<req["expires"] and not(s["active"] and s["active"]["stale"]))

def build_binding(candidate,req,initial,updated,approved,order,metadata_digest):
    return {"candidate":candidate,**req,"order":list(order),
             "baseline":{k:{"version":v.version,"project":v.project_fingerprint,
                            "deployment":v.deployment_fingerprint,
                            "metadata":metadata_digest(v.deployment_metadata),
                            "source":source_digest(v.published)} for k,v in initial.items()},
             "result":{k:source_digest(v) for k,v in updated.items()},
             "units":{k:sorted([list(unit) for unit in v]) for k,v in approved.items()}}

def integrate(*,core,controller,request,expires,candidate,adapter_factory,
              initial,updated,approved,order,rows,gates,metadata_digest,
              verify_authorization,store,read_store,verify_live,
              verify_fresh=lambda:True,clock=lambda:int(time.time()*1000),sleep=time.sleep):
    require(type(request) is str and re.fullmatch(r"[a-f0-9]{32}",request),"invalid_request")
    require(type(candidate) is str and re.fullmatch(r"[a-f0-9]{40}",candidate),"invalid_candidate")
    require(type(expires) is int and 0<expires-clock()<=30*60*1000,"invalid_window")
    require(set(order)==ROLES and len(order)==len(ROLES),"invalid_roles")
    require(type(approved) is dict and "central" not in approved,"bridge_change_requires_separate_procedure")
    core.validate_scope(initial,updated,approved,order,rows,metadata_digest=metadata_digest)
    require(all(initial[k].version==v for k,v in VERSIONS.items()),"baseline_version_changed")
    central=initial["central"]
    require(source_digest(central.published)==GUARD_DIGEST and central.editor==central.published
            and (central.project_fingerprint,central.deployment_fingerprint,metadata_digest(central.deployment_metadata))==GUARD_IDENTITY,
            "guard_baseline_changed")
    req={"request":request,"expires":expires}
    fixed_initial=copy.deepcopy(initial);fixed_updated=copy.deepcopy(updated)
    fixed_approved=copy.deepcopy(approved);fixed_order=tuple(order)
    binding=build_binding(candidate,req,initial,updated,approved,order,metadata_digest)
    require(read_store() is None,"existing_release_requires_reconciliation")
    last=None
    sequence=0
    attempted=set()

    def authorized():
        return (clock()<expires and initial==fixed_initial and updated==fixed_updated
                and approved==fixed_approved and tuple(order)==fixed_order
                and verify_authorization(copy.deepcopy(binding)) is True and clock()<expires)

    def persist(phase):
        nonlocal last,sequence
        require(authorized(),"authorization_unverified")
        require(read_store()==last,"journal_drift")
        entry={"binding":copy.deepcopy(binding),"sequence":sequence+1,"phase":phase,
               "previous":last["digest"] if last else "0"*64,"journal":copy.deepcopy(rows)}
        entry["digest"]=digest(entry)
        require(store(copy.deepcopy(entry)) is True,"checkpoint_not_persisted")
        require(read_store()==entry,"checkpoint_readback_failed")
        last=entry;sequence+=1
        return True

    def gate():
        if not authorized():return False
        state=controller.status()
        return own_pause(state,req,clock) and state["quiescent"] and state["state"]=="PAUSED" and authorized()

    def checkpoint(snapshot):
        require(snapshot==rows,"checkpoint_rows_mismatch")
        require(gate(),"maintenance_or_approval_lost")
        return persist("release_checkpoint")

    def transport_gate(role,action):
        phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}.get(action)
        return bool(phase and role in fixed_approved and (role,action) not in attempted
                    and last and last["phase"]=="release_checkpoint" and last["journal"]==rows
                    and rows[role]["phase"]==phase and read_store()==last and authorized())

    # The separately reviewed transport must call claim immediately before
    # sending a mutation, after its own destination and exact-payload checks.
    def claim(role,action):
        require(transport_gate(role,action) and gate(),"mutation_not_authorized")
        attempted.add((role,action))
        return True

    adapter=adapter_factory(checkpoint,transport_gate,claim)
    require(adapter.environment=="PROD","wrong_environment")
    require(authorized(),"authorization_unverified")
    require(all(adapter.observe(k)==initial[k] for k in order),"baseline_changed")
    require(authorized() and running(controller.status()),"not_running_before_release")
    persist("pause_attempt")
    require(verify_fresh() is True and authorized() and running(controller.status()),"not_running_before_pause")
    state=controller.pause(req)
    for i in range(31):
        require(own_pause(state,req,clock),"pause_ownership_unconfirmed")
        if state["quiescent"] and state["state"]=="PAUSED":break
        require(i<30,"drain_timeout")
        sleep(2);state=controller.status()
    require(gate(),"maintenance_or_approval_lost")
    persist("paused_verified")
    require(gate(),"maintenance_or_approval_lost")
    persist("publication_attempt")
    result=core.execute(adapter,initial,updated,approved,order,rows,gates,
                        metadata_digest=metadata_digest,maintenance_check=gate,sleep=sleep)
    require(result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS" and result["journal"]==rows,"release_incomplete")
    require(attempted=={(k,a) for k in approved for a in ("editor","version","pointer")},"mutation_scope_mismatch")
    # core.execute has just performed a stable final readback of every role.
    # Do not repeat that full sweep before the independent live checks.
    require(gate(),"maintenance_or_approval_lost")
    require(verify_live() is True and gate(),"live_checks_unverified")
    persist("publication_verified")
    require(gate(),"maintenance_or_approval_lost")
    persist("resume_attempt")
    require(verify_fresh() is True and gate(),"maintenance_or_approval_lost")
    state=controller.resume(req)
    require(running(state) and running(controller.status()),"resume_unconfirmed")
    require(adapter.observe("central")==fixed_initial["central"],"guard_changed_after_resume")
    persist("resumed_verified")
    # Any exception deliberately stops; no mutation replay or blind resume.
    return {"status":"RELEASE_VERIFIED_NOTIFICATIONS_RUNNING","journal":copy.deepcopy(rows),
            "checkpoint_digest":last["digest"]}
