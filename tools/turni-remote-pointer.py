"""Publish only the already verified native TEST diagnostic version 61.

Preparation and orchestration are separate. No live CLI, credentials, editor
writes or native version creation. A later one-shot workflow must supply the
fresh private clearance, durable journal and pinned central-only transport.
"""
import copy
import re
import runpy
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
old=runpy.run_path(str(ROOT/"tools/turni-remote-release-live.py"))
r=old["r"]
require=r["require"]
ROLES=r["ROLES"]
BASE=59
CANDIDATE=61
BACKUP=60
OP="TEST_REMOTE_DIAGNOSTIC_POINTER_61"
MARKER="Marianna TEST diagnostic 84e06926550bc2708fc14d010d61889d"
PHASES=("pause_intent","paused_verified","pointer_intent","pointer_verified",
        "diagnostic_verified","resume_intent","resumed_verified")

def prepare(initial,backups,versions,web,head,native61,commit):
    require(r["hexstr"](commit,40),"invalid_executor_commit")
    require(native61==web and initial["central"].editor==backups["central"],"candidate_or_head_drift")
    native=r["inventory"](versions)
    require(native.get(61)==MARKER and max(native)==61 and list(native.values()).count(MARKER)==1,"staged_version_drift")
    previous=[v for v in versions if v["version"]!=61]
    previous_plan=r["prepare"](initial,backups,previous,web,head,old["PLAN_COMMIT"])
    require(previous_plan["fingerprint"]==old["FINGERPRINT"],"original_review_drift")
    p={"environment":"TEST","operation":OP,"commit":commit,
       "previousReview":previous_plan["fingerprint"],"roles":previous_plan["roles"],
       "nativeInventory":r["hashtext"](r["canonical"](native)),
       "candidateDigest":r["digest"](web),"active":BASE,"candidate":CANDIDATE,
       "backup":BACKUP,"scope":"central_pointer_only","editorWrites":False,
       "versionCreates":False,"turniAllowed":False}
    return {**p,"fingerprint":r["hashtext"](r["canonical"](p))}

def clearance(p,a,now):
    require(type(a) is dict and set(a)=={"environment","operation","commit","fingerprint","request","issued","expires"},"invalid_pointer_clearance")
    require(p.get("environment")==a["environment"]=="TEST" and p.get("operation")==a["operation"]==OP and p["commit"]==a["commit"] and p["fingerprint"]==a["fingerprint"] and r["hexstr"](a["request"],32),"pointer_clearance_mismatch")
    require(p["fingerprint"]==r["hashtext"](r["canonical"]({k:v for k,v in p.items() if k!="fingerprint"})) and p["scope"]=="central_pointer_only" and p["active"]==BASE and p["candidate"]==CANDIDATE and p["backup"]==BACKUP and p["editorWrites"] is False and p["versionCreates"] is False and p["turniAllowed"] is False,"pointer_plan_changed")
    require(type(a["issued"]) is int and type(a["expires"]) is int and a["issued"]<=now<a["expires"] and 0<a["expires"]-a["issued"]<=1800000,"pointer_clearance_expired")

def verify_state(api,p,initial,backups,web,version,*,full=True):
    require(version in (BASE,CANDIDATE),"unexpected_pointer")
    c=api.observe("central")
    require(r["same"](c,p["roles"]["central"],version,r["digest"](initial["central"].published if version==BASE else web),r["digest"](backups["central"])),"pointer_or_head_drift")
    if not full:return True
    require(api.read_version("central",BASE)==initial["central"].published and api.read_version("central",BACKUP)==backups["central"] and api.read_version("central",CANDIDATE)==web,"native_source_drift")
    require(r["hashtext"](r["canonical"](r["inventory"](api.versions())))==p["nativeInventory"],"version_inventory_drift")
    for role in ROLES[1:]:
        require(api.observe(role)==initial[role] and api.read_version(role,r["BACKUPS"][role])==backups[role],"other_role_drift")
    return True

def confirm_forward_readback(api,p,initial,backups,web,*,permit,sleep):
    """Bounded read-only observation after a confirmed forward PUT.
    No retry of a write, no new authority, no recovery action. Only the exact
    reviewed old or new snapshot may be observed while Google propagates.
    Require two consecutive exact new observations, stop on any other drift.
    """
    base=r["digest"](initial["central"].published)
    target=r["digest"](web)
    head=r["digest"](backups["central"])
    expected=p["roles"]["central"]
    seen=False;consecutive=0
    for delay in (0,2,5,10,20):
        permit()
        if delay:sleep(delay)
        permit()
        try:
            c=api.observe("central")
        except ValueError as exc:
            if str(exc) not in ("deployment_read_disagreement","deployment_changed_during_read"):raise
            consecutive=0
            continue
        if r["same"](c,expected,CANDIDATE,target,head):
            seen=True;consecutive+=1
            if consecutive==2:return True
        elif r["same"](c,expected,BASE,base,head) and not seen:
            consecutive=0
        else:
            raise ValueError("unexpected_forward_readback")
    raise ValueError("forward_readback_not_converged")

def execute(api,p,initial,backups,web,head,approval,journal,controller,diagnostic,*,recovery_check=None,clock=lambda:int(time.time()*1000),sleep=time.sleep):
    a=approval();clearance(p,a,clock())
    require(prepare(initial,backups,api.versions(),web,head,api.read_version("central",61),p["commit"])==p,"reviewed_pointer_plan_changed")
    require(journal.read()==[],"pointer_attempt_requires_reconciliation")
    req=a["request"];expires=a["expires"];records=[]
    def permit():
        clearance(p,a,clock())
        require(approval()==a and journal.read()==records,"pointer_clearance_or_journal_changed")
    def record(phase):
        nonlocal records
        permit();require(len(records)<len(PHASES) and phase==PHASES[len(records)],"pointer_checkpoint_order")
        entry={"sequence":len(records)+1,"phase":phase,"request":req,"fingerprint":p["fingerprint"]}
        require(journal.append(records,entry) is True,"pointer_checkpoint_not_persisted")
        records=records+[entry]
        require(journal.read()==records,"pointer_checkpoint_readback_failed")
    def guard():
        permit();s=controller.status()
        require(s["state"]=="PAUSED" and s["quiescent"] and s["active"] is None and s["request"]==req and s["expires"]==expires and not s["expired"] and clock()<expires,"pointer_maintenance_lost")
    verify_state(api,p,initial,backups,web,BASE)
    s=controller.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not s["expired"] and not(s["active"] and s["active"]["stale"]),"maintenance_not_ready")
    # A future separately reviewed runner must bind an independent recovery
    # readiness check to this exact plan and approval. No current live
    # runner supplies it; absence or uncertainty stops before any pause.
    require(callable(recovery_check),"recovery_preflight_missing")
    require(recovery_check(copy.deepcopy(p),copy.deepcopy(a)) is True,"recovery_preflight_not_verified")
    permit()
    record("pause_intent");permit();s=controller.pause(req,expires)
    for n in range(31):
        permit()
        require(s["request"]==req and s["expires"]==expires and not s["expired"] and not(s["active"] and s["active"]["stale"]),"pause_unconfirmed")
        if s["quiescent"]:break
        require(n<30,"drain_timeout");sleep(2);s=controller.status()
    record("paused_verified");guard()
    verify_state(api,p,initial,backups,web,BASE,full=False)
    record("pointer_intent");guard()
    # The adapter rechecks the exact central snapshot and durable intent.
    # This is the ONLY Script mutation. No automatic replay.
    api.point(BASE,CANDIDATE)
    confirm_forward_readback(api,p,initial,backups,web,permit=permit,sleep=sleep)
    record("pointer_verified");guard()
    proof=diagnostic(CANDIDATE)
    require(proof.get("environment")=="TEST" and proof.get("role")=="central" and proof.get("off") is True and proof.get("archive",{}).get("width")==22 and proof.get("archive",{}).get("headerVerified") is True and proof.get("maintenance")=={"idle":True,"paused":True} and proof.get("triggerCount")==1 and proof.get("runtime") is None,"diagnostic_not_ready")
    record("diagnostic_verified");guard()
    verify_state(api,p,initial,backups,web,CANDIDATE,full=False)
    record("resume_intent");guard();controller.resume(req)
    s=controller.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and s["request"] is None and not s["expired"] and not(s["active"] and s["active"]["stale"]),"resume_unconfirmed")
    verify_state(api,p,initial,backups,web,CANDIDATE)
    record("resumed_verified")
    return {"version":61,"status":"CENTRAL_DIAGNOSTIC_VERIFIED","turniAllowed":False,"otherRolesRuntimeVerified":False}

def recover(api,p,initial,backups,web,request,expires,journal,controller,*,permit):
    """Separate recovery after independent readback. Only exact 59/61 states,
    original HEAD, matching pause and fresh recovery intent. Never repeats
    a publication or replays an uncertain rollback/resume."""
    require(permit() is True and r["hexstr"](request,32),"recovery_not_authorized")
    c=api.observe("central");version=c.version
    verify_state(api,p,initial,backups,web,version)
    s=controller.status()
    require(s["state"]=="PAUSED" and s["quiescent"] and s["request"]==request and s["expires"]==expires and s["active"] is None,"recovery_pause_mismatch")
    require(journal.read()==[],"recovery_already_attempted")
    entries=[]
    def record(phase):
        nonlocal entries
        require(permit() is True and journal.read()==entries,"recovery_authorization_changed")
        e={"sequence":len(entries)+1,"phase":phase,"request":request,"fingerprint":p["fingerprint"]}
        require(journal.append(entries,e) is True,"recovery_intent_unconfirmed")
        entries=entries+[e]
        require(journal.read()==entries,"recovery_readback_unconfirmed")
    def guard():
        require(permit() is True and journal.read()==entries,"recovery_authorization_changed")
        s=controller.status()
        require(s["state"]=="PAUSED" and s["quiescent"] and s["request"]==request and s["expires"]==expires and s["active"] is None,"recovery_pause_mismatch")
    if version==CANDIDATE:
        record("rollback_intent");guard();api.point(CANDIDATE,BASE)
        verify_state(api,p,initial,backups,web,BASE,full=False);record("rollback_verified")
    else:
        record("baseline_verified")
    record("resume_intent");guard();controller.resume(request)
    s=controller.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and s["request"] is None and not(s["active"] and s["active"]["stale"]),"recovery_resume_unconfirmed")
    verify_state(api,p,initial,backups,web,BASE);record("resume_verified")
    return {"version":59,"status":"RECOVERED","turniAllowed":False}


def classify_recovery_observation(p,initial,backups,web,observed,status,request,expires,entries):
    """Pure DEV classification of independently obtained observations.
    No transport, authorization, checkpoint append or mutation. In particular
    an intent without verification is never permission to replay a write.
    Full native inventory and other-role verification remain external gates.
    """
    def result(state):
        return {"observation":state,"executionAllowed":False,"replayAllowed":False}
    if not r["hexstr"](request,32) or type(expires) is not int or type(entries) is not list:
        return result("INVALID_EVIDENCE")
    expected=p["roles"]["central"]
    head=r["digest"](backups["central"])
    base=r["same"](observed,expected,BASE,r["digest"](initial["central"].published),head)
    target=r["same"](observed,expected,CANDIDATE,r["digest"](web),head)
    if not (base or target):return result("SOURCE_OR_POINTER_DRIFT")
    phases=[]
    for i,e in enumerate(entries,1):
        if type(e) is not dict or set(e)!={"sequence","phase","request","fingerprint"} or type(e["sequence"]) is not int or e["sequence"]!=i or e["request"]!=request or e["fingerprint"]!=p["fingerprint"]:
            return result("INVALID_JOURNAL")
        phases.append(e["phase"])
    paths=(["rollback_intent","rollback_verified","resume_intent","resume_verified"],
           ["baseline_verified","resume_intent","resume_verified"])
    if not any(phases==path[:len(phases)] for path in paths):
        return result("INVALID_JOURNAL")
    if type(status) is not dict or not {"state","request","expires","expired","active","quiescent"}<=set(status):
        return result("INVALID_STATUS")
    active=status["active"]
    running=(status["state"]=="RUNNING_IDLE" and active is None or
             status["state"]=="RUNNING_ACTIVE" and type(active) is dict and active.get("stale") is False)
    running=running and status["request"] is None and status["expires"] is None and status["expired"] is False and status["quiescent"] is False
    paused=(status["state"]=="PAUSED" and status["request"]==request and status["expires"]==expires and status["quiescent"] is True and active is None)
    if running and base:
        if phases and phases[-1]=="resume_verified":return result("BASELINE_RUNNING_RECORDED")
        if phases and phases[-1]=="resume_intent":return result("BASELINE_RUNNING_RESUME_UNCONFIRMED")
        return result("BASELINE_RUNNING_UNRECORDED")
    if paused:
        if "resume_verified" in phases:return result("STATUS_JOURNAL_CONFLICT")
        if target and any(x in phases for x in ("rollback_verified","baseline_verified","resume_intent")):
            return result("STATUS_JOURNAL_CONFLICT")
        if phases and phases[-1]=="resume_intent":return result("RESUME_INTENT_PENDING")
        if phases and phases[-1]=="rollback_intent":
            return result("ROLLBACK_OBSERVED_UNCONFIRMED" if base else "ROLLBACK_INTENT_PENDING")
        return result("BASELINE_PAUSED" if base else "CANDIDATE_PAUSED")
    return result("STATUS_UNCERTAIN")
