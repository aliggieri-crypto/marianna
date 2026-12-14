"""Protected composition for the first scoped incremental PROD release.

DEV preparation only: no installed live workflow, no implicit approval, and
no default live verification provider. A pinned, reviewed caller must supply
the independent post-publication verification; do not substitute a fixture.
"""
import copy
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import time

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

b=load("incremental_bound_entry","prod-release-bound-transport.py")
s=load("incremental_signed_entry","prod-maintenance-signed-status.py")
m=load("incremental_signed_controller","prod-maintenance-live-rehearsal.py")
e=b.q.e
require=b.require
LAUNCH="MARIANNA_PROD_INCREMENTAL_LAUNCH_V1 "
WORKFLOW="aliggieri-crypto/marianna/.github/workflows/marianna-prod-incremental-release.yml@refs/heads/prod"
ORDER=("central","admin","personal","staff")
ROOT=Path(__file__).resolve().parents[1]
now=lambda:int(time.time()*1000)

def parse_plan(raw,*,clock=now,allow_expired=False):
    def pairs(items):
        out={}
        for k,v in items:
            require(k not in out,"duplicate_plan_field")
            out[k]=v
        return out
    require(type(raw) is str and len(raw)<=16384,"invalid_plan")
    plan=json.loads(raw,object_pairs_hook=pairs)
    require(type(plan) is dict and set(plan)=={"operation","request","candidate","executor","issued","expires","patches"} and
            plan["operation"]=="PROD_INCREMENTAL_PUBLISH","invalid_plan")
    for k,n in (("request",32),("candidate",40),("executor",40)):
        require(type(plan[k]) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}",plan[k]),"invalid_plan_pin")
    require(type(plan["issued"]) is int and type(plan["expires"]) is int and plan["issued"]<=clock() and
            0<plan["expires"]-plan["issued"]<=30*60*1000,"invalid_plan_window")
    require(allow_expired or clock()<plan["expires"],"expired_plan")
    patches=plan["patches"]
    require(type(patches) is dict and 1<=len(patches)<=3 and set(patches)<=set(ORDER)-{"central"},"invalid_patch_scope")
    for role,units in patches.items():
        require(type(units) is list and 1<=len(units)<=40,"invalid_patch_units")
        seen=set()
        for u in units:
            require(type(u) is dict and set(u)=={"name","type","path","sha256"} and
                    type(u["name"]) is str and re.fullmatch(r"[A-Za-z0-9_.-]+",u["name"]) and
                    u["type"] in ("SERVER_JS","HTML") and type(u["sha256"]) is str and re.fullmatch(r"[a-f0-9]{64}",u["sha256"]),"invalid_patch_unit")
            key=(u["name"],u["type"])
            require(key not in seen and u["path"] in ["promotion-candidate/"+role+"/"+p for p in b.a.inventory.expected_paths(role,key)],"patch_path_or_unit_mismatch")
            seen.add(key)
    return plan

def context(env,plan,*,enabled,head=e.checkout):
    require(enabled is True,"live_entrypoint_disabled")
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna" and
            env.get("GITHUB_REF")=="refs/heads/prod" and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_EVENT_NAME")=="push" and
            env.get("GITHUB_WORKFLOW_REF")==WORKFLOW,"wrong_execution_context")
    require(env.get("REVIEWED_EXECUTOR_SHA")==plan["executor"]==head(),"executor_pin_mismatch")
    run=env.get("GITHUB_RUN_ID","")
    require(re.fullmatch(r"[1-9][0-9]*",run),"invalid_run")
    return run+"-1"

def verify_launch(text,plan,*,clock=now):
    rows=[json.loads(line[len(LAUNCH):]) for line in text.splitlines() if line.startswith(LAUNCH)]
    expected={"operation":plan["operation"],"request":plan["request"],"candidate":plan["candidate"],
              "executor":plan["executor"],"issued":plan["issued"],"expires":plan["expires"],"plan_digest":b.i.digest(plan)}
    require(len(rows)==1 and rows[0]==expected,"missing_or_mismatched_private_launch")
    require(plan["issued"]<=clock()<plan["expires"],"launch_expired")
    return expected

def git_source(candidate,path):
    # The validated plan limits paths to role-specific reviewed source files.
    return subprocess.check_output(["git","show",candidate+":"+path],cwd=ROOT).decode("utf-8")

def materialize(plan,initial,rows,*,source_reader=git_source):
    require(set(initial)==set(rows)==set(ORDER),"invalid_baseline")
    updated={k:copy.deepcopy(v.published) for k,v in initial.items()}
    approved={}
    for role,units in plan["patches"].items():
        approved[role]=set()
        for u in units:
            key=(u["name"],u["type"])
            source=source_reader(plan["candidate"],u["path"])
            require(type(source) is str and b.a.inventory.hashtext(source)==u["sha256"],"candidate_source_digest_mismatch")
            require(source!=updated[role].get(key),"empty_patch")
            updated[role][key]=source
            approved[role].add(key)
    b.c.validate_scope(initial,updated,approved,ORDER,rows,metadata_digest=b.metadata_digest)
    require(all(initial[k].version==v for k,v in b.i.VERSIONS.items()),"baseline_version_changed")
    central=initial["central"]
    require(b.i.source_digest(central.published)==b.i.GUARD_DIGEST and central.editor==central.published and
            (central.project_fingerprint,central.deployment_fingerprint,b.metadata_digest(central.deployment_metadata))==b.i.GUARD_IDENTITY,"guard_baseline_changed")
    req={k:plan[k] for k in ("request","expires")}
    binding=b.i.build_binding(plan["candidate"],req,initial,updated,approved,ORDER,b.metadata_digest)
    return updated,approved,binding

def execute(env,raw,*,enabled=False,verify_live=None,head=e.checkout,refresh=e.refresh,service=e.service_token,
            http=e.h.once,source_reader=git_source,controller_factory=m.Controller,clock=now,sleep=time.sleep,budget=None):
    """No CLI or default live verifier. The reviewed caller must supply real
    independent checks and a private exact launch plus release clearance.
    No token access before the protected execution context is established.
    """
    plan=parse_plan(raw,clock=clock)
    run=context(env,plan,enabled=enabled,head=head)
    require(callable(verify_live),"independent_live_verifier_required")
    require(plan["expires"]-clock()>=10*60*1000,"insufficient_release_window")
    ids={k:env["ID_"+k.upper()].strip() for k in ORDER}
    require(len(set(ids.values()))==4 and all(re.fullmatch(r"[A-Za-z0-9_-]+",v) for v in ids.values()),"invalid_projects")
    doc_id=env["JOURNAL_DOC_ID"].strip()
    require(re.fullmatch(r"[A-Za-z0-9_-]+",doc_id),"invalid_document")
    key=env.get("MAINT_KEY","")
    require(re.fullmatch(r"[a-f0-9]{64}",key),"invalid_service_key")
    budget=budget if budget is not None else b.budget_module.Budget(len(plan["patches"]),sleep=sleep)
    require(not budget.failed and not budget.readonly and not any(budget.count.values()),"fresh_writer_required")
    raw_docs=e.h.docs_transport(doc_id,service(env),http=http)
    def guarded_doc(method,body):
        require(clock()<plan["expires"],"launch_expired")
        result=raw_docs(method,body)
        if method=="GET":
            text="".join(el.get("textRun",{}).get("content","") for item in result["body"]["content"] for el in item.get("paragraph",{}).get("elements",[]))
            verify_launch(text,plan,clock=clock)
        return result
    store=b.j.Journal(doc_id,run,plan["candidate"],budget.docs(guarded_doc),mode="PUBLISH")
    try:
        # Validate private launch, prior history and independent approval before
        # requesting Apps Script access. Project write scope is acquired last.
        record=b.ReleaseRecord(store,clock=clock)
        approval=record.approval["binding"]
        require(all(approval.get(k)==plan[k] for k in ("candidate","request","expires")),"clearance_scope_mismatch")
        rd=refresh(env,"READ_TOKEN",e.READ_SCOPE)
        dp=refresh(env,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
        stage=b.p.stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,request=budget.script(http))
        obs=b.c.optimized_adapter(b.a.GoogleAdapter)("PROD",ids,stage,sleep=sleep)
        initial={k:obs.observe(k) for k in ORDER}
        rows=copy.deepcopy(record.prior)
        updated,approved,binding=materialize(plan,initial,rows,source_reader=source_reader)
        record.authorize(binding,fresh=True)
        target=obs._last["central"][1]
        ctl=controller_factory(s.url_for(target,ids["central"]),key)
        require(b.i.running(budget.controller(ctl).status()),"not_running_before_release")
        require(plan["expires"]-clock()>=8*60*1000,"insufficient_release_window")
        record.authorize(binding,fresh=True)
        wr=refresh(env,"WRITE_TOKEN",e.WRITE_SCOPE)
        # Revalidate the exact launch on every private-document read in b.run.
        store.request=guarded_doc
        result=b.run(ids=ids,tokens=(rd,wr,dp),initial=initial,updated=updated,approved=approved,
                     order=list(ORDER),rows=rows,gates=object(),request=plan["request"],expires=plan["expires"],
                     candidate=plan["candidate"],controller=ctl,store=store,http=http,
                     verify_live=lambda:verify_live(plan,copy.deepcopy(rows),budget) is True,
                     clock=clock,sleep=sleep,budget=budget)
        return result
    except Exception:
        budget.failed=True
        raise

def recovery_chain(text,binding):
    """Read-only classification of an existing attempt. Do not infer native
    versions from a timeout, retry a mutation, or resume a pause here."""
    rows=[]
    for line in text.splitlines():
        if line.startswith(b.PREFIX):
            x=json.loads(line[len(b.PREFIX):])
            require(x.get("binding")==binding,"foreign_or_unreconciled_attempt")
            require(set(x)=={"binding","sequence","phase","previous","journal","digest"} and
                    x["sequence"]==len(rows)+1 and x["previous"]==(rows[-1]["digest"] if rows else "0"*64) and
                    x["digest"]==b.i.digest({k:v for k,v in x.items() if k!="digest"}),"checkpoint_chain_mismatch")
            phases=("pause_attempt","paused_verified","publication_attempt","release_checkpoint","publication_verified","resume_attempt","resumed_verified")
            phase=x["phase"]
            require(phase in phases and (phase=="pause_attempt" if not rows else
                    (phase==rows[-1]["phase"]=="release_checkpoint" or phases.index(phase)==phases.index(rows[-1]["phase"])+1)),"invalid_transition")
            b.j.validate(x["journal"])
            rows.append(x)
    return rows

def classify_recovery(*,chain,binding,status,actual,initial,updated):
    require(type(chain) is list and bool(chain),"no_attempt_to_reconcile")
    row=chain[-1]
    require(row["binding"]==binding and set(actual)==set(initial)==set(updated)==set(ORDER),"recovery_scope_mismatch")
    if status["active"] and status["active"]["stale"]:return "STALE_ACTIVE_REQUIRES_RECONCILIATION"
    if status["request"] not in (None,binding["request"]):return "FOREIGN_PAUSE_STOP"
    if status["request"]==binding["request"] and status["expires"]!=binding["expires"]:return "PAUSE_IDENTITY_CHANGED_STOP"
    all_published=True
    for role in ORDER:
        old=initial[role];observed=actual[role];wanted=updated[role];r=row["journal"][role]
        if not b.c.same_target(observed,old):return "UNKNOWN_TARGET_STOP"
        baseline=b.c.expected(observed,old,old.version,old.published,old.editor)
        edited=b.c.expected(observed,old,old.version,old.published,wanted)
        published=r["release"] is not None and b.c.expected(observed,old,r["release"],wanted,wanted)
        if role not in binding["units"]:
            if not baseline:return "UNAPPROVED_ROLE_CHANGED_STOP"
        elif not (baseline or edited or published):
            return "UNKNOWN_SOURCE_OR_VERSION_STOP"
        if not published:all_published=False
        if r["phase"]=="version_attempt":return "NATIVE_VERSION_ATTEMPT_REQUIRES_RECONCILIATION"
    if row["phase"] in ("resume_attempt","resumed_verified") and all_published and b.i.running(status):
        return "COMPLETED_OBSERVED" if row["phase"]=="resumed_verified" else "RESUME_OBSERVED_REQUIRES_CLOSURE"
    return "RECONCILED_REQUIRES_EXPLICIT_RECOVERY"

if __name__=="__main__":
    # Deliberately no live CLI until the first release and its concrete live
    # verifier/workflow are independently reviewed and approved.
    raise SystemExit("Protected release module: no installed live entrypoint")
