"""Coordinated publication command core. DEV rehearsal until a separately authorized workflow is installed.

Consumes an exact successful staging journal and a separate, short-lived
publication authorization. External evidence is an operator attestation;
no automatic claim of OAuth, schema readiness, or maintenance.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

s=load("publish_stage_command","promotion-stage-command.py")
t=load("publish_transport","promotion-publish-transport.py")
engine=s.engine
require=engine.require
CANDIDATE=s.CANDIDATE
STAGE_RUN="49134011888-1"
STAGED_VERSIONS={"central":(6,7),"admin":(4,5),"personal":(2,3),"staff":(4,5)}
PREFIX="MARIANNA_PUBLISH_CLEARANCE_V1 "
RECON_PREFIX="MARIANNA_PUBLISH_RECONCILIATION_V1 "
PRIOR_RUN="49139719334-1"
RECON_RUN="49140340159"
PARTIAL_RUN="49140793134-1"
PARTIAL_RECON_RUN="49141403658"
RESUME_PREFIX="MARIANNA_PUBLISH_RESUME_V1 "
EVIDENCE=("config","schema","backup","maintenance","automation","new_writes_disabled","staff_oauth")
FIELDS={"candidate","operation","request","issued","expires","approval","backup_ref","stage_run","stage_digest","evidence"}

class Clearance:
    def __init__(self,store,request_key,*,clock=time.time):
        require(store.mode=="PUBLISH" and re.fullmatch(r"[a-f0-9]{32}",request_key),"invalid_publication_request")
        self.store=store
        self.key=request_key
        self.clock=clock
        self.record=None
        self.staged=None
        self.gates=None
        self.reconciliation=None

    def read(self):
        _,_,doc=self.store.observe()
        records=[json.loads(line[len(PREFIX):]) for line in doc.splitlines() if line.startswith(PREFIX)]
        matches=[r for r in records if r.get("request")==self.key]
        require(len(matches)==1,"missing_or_ambiguous_publication_clearance")
        r=matches[0]
        reconciliations=[json.loads(line[len(RECON_PREFIX):]) for line in doc.splitlines() if line.startswith(RECON_PREFIX)]
        resumes=[json.loads(line[len(RESUME_PREFIX):]) for line in doc.splitlines() if line.startswith(RESUME_PREFIX)]
        resume=None
        if len(records) in (2,3):
            require(len(reconciliations)==1,"publication_reconciliation_required")
            recon=reconciliations[0]
            require(set(recon)=={"candidate","previous_run","metadata_run","previous_request","new_request","result"}
                    and recon["candidate"]==CANDIDATE and recon["previous_run"]==PRIOR_RUN
                    and recon["metadata_run"]==RECON_RUN
                    and recon["result"]=="ZERO_CHECKPOINTS_ACTIVE_VERSIONS_UNCHANGED","invalid_publication_reconciliation")
            old=[x for x in records if x.get("request")==recon["previous_request"]]
            second=[x for x in records if x.get("request")==recon["new_request"]]
            require(len(old)==len(second)==1 and old[0]!=second[0]
                    and old[0].get("candidate")==second[0].get("candidate")==CANDIDATE
                    and old[0].get("operation")==second[0].get("operation")=="PUBLISH"
                    and old[0].get("issued",0)<second[0].get("issued",0),
                    "previous_publication_clearance_mismatch")
            if len(records)==2:
                require(second[0]==r and not resumes,"unexpected_publication_reconciliation")
            else:
                require(len(resumes)==1,"publication_resume_required")
                resume=resumes[0]
                require(set(resume)=={"candidate","previous_run","metadata_run","previous_request","new_request","previous_digest","result"}
                    and resume["candidate"]==CANDIDATE and resume["previous_run"]==PARTIAL_RUN
                    and resume["metadata_run"]==PARTIAL_RECON_RUN and resume["previous_request"]==second[0]["request"]
                    and resume["new_request"]==self.key and r not in (old[0],second[0])
                    and second[0].get("issued",0)<r.get("issued",0)
                    and re.fullmatch(r"[a-f0-9]{64}",resume["previous_digest"])
                    and resume["result"]=="CENTRAL_7_OTHERS_ORIGINAL_TWO_CHECKPOINTS",
                    "invalid_publication_resume")
        else:
            require(len(records)==1 and not reconciliations and not resumes,"unexpected_publication_reconciliation")
            recon=None
        combined=(recon,resume)
        if self.record is not None:
            require(combined==self.reconciliation,"publication_reconciliation_changed")
        else:self.reconciliation=copy.deepcopy(combined)
        require(type(r) is dict and set(r)==FIELDS and r["candidate"]==CANDIDATE and
                r["operation"]=="PUBLISH" and r["request"]==self.key and r["stage_run"]==STAGE_RUN,
                "publication_clearance_scope_mismatch")
        require(all(type(r[k]) is int for k in ("issued","expires")) and
                r["issued"]<=int(self.clock())<r["expires"] and 0<r["expires"]-r["issued"]<=1800,
                "publication_clearance_expired")
        require(all(type(r[k]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",r[k]) for k in ("approval","backup_ref")),
                "invalid_publication_reference")
        require(type(r["evidence"]) is dict and set(r["evidence"])==set(EVIDENCE),"publication_evidence_missing")
        for item in r["evidence"].values():
            require(type(item) is dict and set(item)=={"verified","reference"} and item["verified"] is True and
                    type(item["reference"]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",item["reference"]),
                    "publication_evidence_not_verified")
        clearances=[json.loads(line[len(s.PREFIX):]) for line in doc.splitlines() if line.startswith(s.PREFIX)]
        require(len(clearances)==2 and all(r["approval"]!=c.get("approval") for c in clearances),
                "separate_publication_approval_missing")
        entries=[json.loads(line[len(s.journal_module.PREFIX):]) for line in doc.splitlines()
                 if line.startswith(s.journal_module.PREFIX)]
        prior_publications=[e for e in entries if e.get("mode") in ("PUBLISH","RECOVERY") and e.get("run")!=self.store.run_key]
        if resume is None:
            require(not prior_publications,"previous_publication_requires_reconciliation")
        else:
            require(len(prior_publications)==2 and all(e.get("mode")=="PUBLISH" and e.get("run")==PARTIAL_RUN for e in prior_publications),
                    "unexpected_partial_publication_history")
            partial=s.journal_module.Journal(self.store.doc_id,PARTIAL_RUN,CANDIDATE,self.store.request,mode="PUBLISH")
            require(partial.chain(doc)==(2,resume["previous_digest"]),"partial_publication_chain_mismatch")
        staged=[e for e in entries if e.get("run")==STAGE_RUN]
        prior=s.journal_module.Journal(self.store.doc_id,STAGE_RUN,CANDIDATE,self.store.request,mode="STAGE")
        require(prior.chain(doc)==(25,r["stage_digest"]) and len(staged)==25,"stage_chain_mismatch")
        rows=staged[-1]["journal"]
        for role,row in rows.items():
            require(row["phase"]=="staged" and (row["backup"],row["release"])==STAGED_VERSIONS[role] and
                    row["deployment"]==engine.TARGETS[role],"stage_version_mismatch")
        if resume is not None:
            for entry,phase in zip(prior_publications,("publish_editor_attempt","pointer_attempt")):
                expected=copy.deepcopy(rows)
                expected["central"]["phase"]=phase
                require(entry["journal"]==expected,"partial_publication_scope_mismatch")
            rows=copy.deepcopy(rows)
            rows["central"]["phase"]="published_verified"
        require(self.store.chain(doc)==(self.store.seq,self.store.previous),"publication_checkpoint_changed")
        return r,rows,clearances[-1]["approval"]

    def begin(self):
        require(self.store.seq==0,"publication_not_fresh")
        self.record,self.staged,approval=self.read()
        self.gates=engine.Gates(CANDIDATE,approval,self.record["backup_ref"],True,True,True,True,True,
            publication_ref=self.record["approval"],automation_quiescent=True)
        return self.gates

    def check(self,gates):
        try:
            r,rows,approval=self.read()
            return self.gates==gates and r==self.record and rows==self.staged and approval==gates.approval_ref
        except Exception as exc:
            allowed={"publication_clearance_expired","publication_checkpoint_changed","stage_chain_mismatch","publication_reconciliation_changed","previous_publication_requires_reconciliation","wrong_journal","missing_revision"}
            reason=str(exc) if isinstance(exc,ValueError) and str(exc) in allowed else ""
            code=getattr(exc,"code",None)
            print("Publication gate check failed:",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
            return False

    def verify_progress(self,gates,rows):
        if not self.check(gates) or set(rows)!=set(self.staged):return False
        for role,row in rows.items():
            if row["phase"] not in ("staged","published_verified"):return False
            if any(row[k]!=self.staged[role][k] for k in ("backup","release","project","deployment","metadata")):return False
        return True

def run_publication(plan,sources,ids,tokens,store,key,*,request=t.stage.http,clock=time.time,sleep=time.sleep):
    require(plan["candidateSourceCommit"]==CANDIDATE,"wrong_candidate")
    clearance=Clearance(store,key,clock=clock)
    gates=clearance.begin()
    latest=None
    def save(row):
        nonlocal latest
        require(clearance.check(gates),"publication_clearance_not_current")
        require(store(copy.deepcopy(row)) is True,"publication_checkpoint_not_persisted")
        latest=copy.deepcopy(row)
        return True
    def allow(role,action):
        phase={"editor":"publish_editor_attempt","pointer":"pointer_attempt"}[action]
        return bool(clearance.staged[role]["phase"]=="staged" and latest and latest[role]["phase"]==phase and clearance.check(gates))
    targets={r:{"deployment":row["deployment"],"version":row["release"]} for r,row in clearance.staged.items()}
    transport=t.PublishTransport(ids,tokens,targets,operation="PUBLISH",write_gate=allow,request=request)
    adapter=s.adapter_module.GoogleAdapter("PROD",ids,transport,gate_check=clearance.check,
        recovery_check=lambda _:False,publication_check=clearance.verify_progress,
        journal_store=save,write_enabled=True,sleep=sleep)
    result=engine.coordinated_publish(adapter,plan,sources,gates,clearance.staged)
    if result["status"]=="STOP_RECONCILE":
        print("Publication diagnostic",json.dumps(result["diagnostic"],sort_keys=True),flush=True)
    require(result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS","publication_stopped_reconcile")
    require(all(row["phase"]=="published_verified" for row in result["journal"].values()),"publication_incomplete")
    return result

def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod","wrong_branch")
    require(sys.argv[1:]==["--publish-only"],"invalid_command")
    require(os.environ.get("GITHUB_RUN_ATTEMPT")=="1","rerun_forbidden")
    plan=json.loads((engine.offline.ROOT/"promotion-release-plan.json").read_text())
    sources,_=engine.offline.inspect_plan(plan)
    require(plan["candidateSourceCommit"]==CANDIDATE,"wrong_candidate")
    key=os.environ["PUBLISH_REQUEST_KEY"]
    store=s.journal_module.live_journal(CANDIDATE,mode="PUBLISH")
    # Deny missing approval/evidence before obtaining Apps Script access.
    Clearance(store,key).begin()
    ids={r:os.environ["ID_"+r.upper()].strip() for r in engine.ROLES}
    tokens=(s.inventory.oauth("READ_TOKEN",s.inventory.SCOPES["PROD"]),
            s.inventory.oauth("WRITE_TOKEN","https://www.googleapis.com/auth/script.projects"),
            s.inventory.oauth("DEPLOY_TOKEN",s.inventory.DEPLOY_SCOPE))
    result=run_publication(plan,sources,ids,tokens,store,key)
    for role in engine.ROLES:
        row=result["journal"][role]
        print(role,"published",row["release"],"backup",row["backup"],"readback verified",flush=True)
    print("Publication readback complete; live checks and any feature activation remain separate.",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        code=getattr(exc,"code",None)
        print("Publication stopped:",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        sys.exit(1)
