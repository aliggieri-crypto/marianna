"""Integrated staging-only command. No deployment writes, schema changes or activation.

The release journal must contain a short-lived, explicitly verified clearance
entered by the authorized operator after real checks. Missing evidence is a
hard stop. This is an operator attestation, not automatic inspection of Apps
Script properties or triggers (which the REST API does not expose).
No automatic retry or restart of a previously attempted staging run.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.parse

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

adapter_module=load("stage_google_adapter","promotion-google-adapter.py")
journal_module=load("stage_journal","promotion-release-journal.py")
transport_module=load("stage_transport","promotion-stage-transport.py")
engine=adapter_module.engine
inventory=adapter_module.inventory
require=engine.require
CANDIDATE="34fbb99c2ac6844ba1bbf257ec9eb835938e417c"
PREFIX="MARIANNA_STAGE_CLEARANCE_V1 "
RECON_PREFIX="MARIANNA_STAGE_RECONCILIATION_V1 "
RECON_FIELDS={"candidate","previous_run","previous_digest","previous_request","new_request","metadata_run","result"}
# Only the independently reconciled first attempt is supported by this procedure.
RECON_RUN="49132281657-1"
RECON_METADATA_RUN="49132554700"
EVIDENCE=("config","schema","backup","maintenance","automation","new_writes_disabled")
PHASES={"version":{"backup_attempt","version_attempt"},
        "editor":{"editor_attempt","stage_restore_attempt"}}
REQUIRED={"candidate","operation","request","issued","expires","approval","backup_ref","evidence"}

class Clearance:
    def __init__(self,store,request_key,*,clock=time.time):
        require(type(request_key) is str and re.fullmatch(r"[a-f0-9]{32}",request_key),"invalid_request_key")
        self.store=store
        self.request_key=request_key
        self.clock=clock
        self.record=None
        self.gates=None
        self.reconciliation=None

    def read(self):
        _,_,text=self.store.observe()
        records=[json.loads(line[len(PREFIX):]) for line in text.splitlines() if line.startswith(PREFIX)]
        require(all(type(r) is dict and set(r)==REQUIRED for r in records),"invalid_clearance")
        matches=[r for r in records if r["request"]==self.request_key]
        require(len(matches)==1,"missing_or_ambiguous_clearance")
        record=matches[0]
        require(type(record) is dict and set(record)==REQUIRED,"invalid_clearance")
        require(record["candidate"]==CANDIDATE and record["operation"]=="STAGE_ONLY" and
                record["request"]==self.request_key,"clearance_scope_mismatch")
        require(all(type(record[k]) is int for k in ("issued","expires")),"invalid_clearance_time")
        now=int(self.clock())
        require(record["issued"]<=now<record["expires"] and
                0<record["expires"]-record["issued"]<=1800,"clearance_expired")
        for key in ("approval","backup_ref"):
            require(type(record[key]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",record[key]),"missing_reference")
        evidence=record["evidence"]
        require(type(evidence) is dict and set(evidence)==set(EVIDENCE),"missing_evidence")
        for item in evidence.values():
            require(type(item) is dict and set(item)=={"verified","reference"} and item["verified"] is True and
                    type(item["reference"]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",item["reference"]),
                    "evidence_not_verified")
        # Prior attempts are immutable. Only the exact first, independently
        # reconciled backup-only stop can authorize one fresh attempt.
        prior=[json.loads(line[len(journal_module.PREFIX):]) for line in text.splitlines()
               if line.startswith(journal_module.PREFIX)]
        prior=[r for r in prior if r.get("mode")=="STAGE" and r.get("run")!=self.store.run_key]
        reconciliations=[json.loads(line[len(RECON_PREFIX):]) for line in text.splitlines() if line.startswith(RECON_PREFIX)]
        if prior:
            require(len(reconciliations)==1 and len(records)==2,"previous_stage_requires_reconciliation")
            recon=reconciliations[0]
            require(type(recon) is dict and set(recon)==RECON_FIELDS,"invalid_reconciliation")
            require(recon["candidate"]==CANDIDATE and recon["previous_run"]==RECON_RUN and
                    recon["metadata_run"]==RECON_METADATA_RUN and recon["result"]=="NO_NATIVE_VERSION_OR_EDITOR_MUTATION"
                    and recon["new_request"]==self.request_key,"reconciliation_scope_mismatch")
            old=[r for r in records if r["request"]==recon["previous_request"]]
            require(len(old)==1 and old[0]!=record and old[0]["candidate"]==CANDIDATE and
                    old[0]["operation"]=="STAGE_ONLY" and old[0]["issued"]<record["issued"],
                    "previous_clearance_mismatch")
            require(len(prior)==2 and all(r.get("run")==RECON_RUN for r in prior),
                    "previous_stage_requires_reconciliation")
            oldstore=journal_module.Journal(self.store.doc_id,RECON_RUN,CANDIDATE,self.store.request,mode="STAGE")
            require(oldstore.chain(text)==(2,recon["previous_digest"]),"previous_checkpoint_chain_mismatch")
            for n,entry in enumerate(prior):
                for role,row in entry["journal"].items():
                    phase="backup_attempt" if n==1 and role=="central" else "baseline"
                    require(row["phase"]==phase and row["backup"] is None and row["release"] is None,
                            "previous_stage_not_backup_only")
                    require(all(row[k]==prior[0]["journal"][role][k] for k in ("project","deployment","metadata")),
                            "previous_target_changed")
        else:
            require(len(records)==1 and not reconciliations,"unexpected_reconciliation")
        require(self.store.chain(text)==(self.store.seq,self.store.previous),"checkpoint_changed")
        if self.record is not None:
            require(self.reconciliation==(reconciliations[0] if prior else None),"reconciliation_changed")
        else:
            self.reconciliation=copy.deepcopy(reconciliations[0]) if prior else None
        return record

    def begin(self):
        require(self.store.mode=="STAGE" and self.store.seq==0,"invalid_stage_store")
        self.record=self.read()
        self.gates=engine.Gates(CANDIDATE,self.record["approval"],self.record["backup_ref"],
            True,True,False,True,True,automation_quiescent=True)
        return self.gates

    def check(self,gates):
        try:
            return self.gates==gates and self.record is not None and self.read()==self.record
        except Exception:
            return False

def run_stage(plan,sources,ids,tokens,store,request_key,*,request=transport_module.http,clock=time.time,sleep=time.sleep):
    require(plan["candidateSourceCommit"]==CANDIDATE,"wrong_candidate")
    clearance=Clearance(store,request_key,clock=clock)
    gates=clearance.begin()
    latest=None
    def save(row):
        nonlocal latest
        require(clearance.check(gates),"clearance_not_current")
        require(store(copy.deepcopy(row)) is True,"checkpoint_not_persisted")
        latest=copy.deepcopy(row)
        return True
    def allow(role,action):
        return bool(latest and latest[role]["phase"] in PHASES[action] and clearance.check(gates))
    transport=transport_module.StageTransport(ids,*tokens,write_gate=allow,request=request)
    adapter=adapter_module.GoogleAdapter("PROD",ids,transport,gate_check=clearance.check,
        recovery_check=lambda _:False,publication_check=lambda *_:False,
        journal_store=save,write_enabled=True,sleep=sleep)
    if clearance.reconciliation is not None:
        # Reconfirm native version metadata before any new checkpoint or write.
        # Engine preflight independently compares full baseline and editor.
        for role in engine.ROLES:
            seen=set()
            versions=[]
            page=None
            for _ in range(100):
                suffix="/versions"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else "")
                data=transport("project","GET",adapter._base(role)+suffix,None)
                require(type(data.get("versions",[])) is list,"invalid_version_list")
                for version in data.get("versions",[]):
                    require(version.get("scriptId")==ids[role] and type(version.get("versionNumber")) is int
                            and version["versionNumber"]>0,"invalid_version_metadata")
                    versions.append(version["versionNumber"])
                page=data.get("nextPageToken")
                if not page: break
                require(page not in seen,"version_pagination_cycle")
                seen.add(page)
            else: raise ValueError("version_pagination_limit")
            require(len(versions)==len(set(versions)) and max(versions,default=0)==plan["projects"][role]["version"],
                    "native_version_changed_since_reconciliation")
        print("Previous backup-only stop reconciled; native versions unchanged.",flush=True)
    result=engine.coordinated_stage(adapter,plan,sources,gates)
    if result["status"]=="STOP_RECONCILE":
        # Engine emits a strictly limited error category, never API content.
        print("Stage diagnostic",json.dumps(result["diagnostic"],sort_keys=True),flush=True)
    require(result["status"]=="STAGED_AWAITING_PUBLICATION_APPROVAL","stage_stopped_reconcile")
    require(all(row["phase"]=="staged" for row in result["journal"].values()),"incomplete_stage")
    return result

def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod","wrong_branch")
    require(sys.argv[1:]==["--stage-only"],"invalid_command")
    require(os.environ.get("GITHUB_RUN_ATTEMPT")=="1","rerun_forbidden")
    plan=json.loads((engine.offline.ROOT/"promotion-release-plan.json").read_text())
    sources,_=engine.offline.inspect_plan(plan)
    require(plan["candidateSourceCommit"]==CANDIDATE,"wrong_candidate")
    store=journal_module.live_journal(CANDIDATE,mode="STAGE")
    # Reject missing clearance before requesting any Apps Script credentials.
    request_key=os.environ["STAGE_REQUEST_KEY"]
    Clearance(store,request_key).begin()
    ids={r:os.environ["ID_"+r.upper()].strip() for r in engine.ROLES}
    tokens=(inventory.oauth("READ_TOKEN",inventory.SCOPES["PROD"]),
            inventory.oauth("WRITE_TOKEN","https://www.googleapis.com/auth/script.projects"),
            inventory.oauth("DEPLOY_TOKEN",inventory.DEPLOY_SCOPE))
    result=run_stage(plan,sources,ids,tokens,store,request_key)
    for role in engine.ROLES:
        row=result["journal"][role]
        print(role,"backup",row["backup"],"candidate",row["release"],"editor restored",flush=True)
    print("Staging complete; publication unchanged. Live OAuth checks remain required.",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        print("Stage stopped:",type(exc).__name__,reason,flush=True)
        sys.exit(1)
