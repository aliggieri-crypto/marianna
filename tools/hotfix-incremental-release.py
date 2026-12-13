"""Incremental hotfix rehearsal and gated release from verified first PROD publication.
No source export, central mutation, property change, or archive mutation.
Existing native versions are backups; no duplicate backups or staging/restore cycle.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.error

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

s=load("hotfix_stage","promotion-stage-command.py")
t=load("hotfix_transport","promotion-publish-transport.py")
e=s.engine
o=e.offline
require=e.require
BASE="34fbb99c2ac6844ba1bbf257ec9eb835938e417c"
HOT="9589f37b6990cd649cdd20a173b5f44bf6875485"
BASE_RUN="49141739413-1"
VERSIONS={"central":7,"admin":5,"personal":3,"staff":5}
BACKUPS={"central":6,"admin":4,"personal":2,"staff":4}
CLIENTS=("admin","personal","staff")
PATCH={
    "admin":{("Codice","SERVER_JS"):"promotion-candidate/admin/AdminTest.gs"},
    "personal":{("Codice","SERVER_JS"):"promotion-candidate/personal/PonteIdentitaMariannaTest.gs",
                ("PonteMarianna","HTML"):"promotion-candidate/personal/PonteMarianna.html"},
    "staff":{("Codice","SERVER_JS"):"promotion-candidate/staff/Prestazioni.gs"}
}
OLD_ICON="https://raw.githubusercontent.com/aliggieri-crypto/marianna/b3d9466766917f97b25ddb91753b1b7f614b9f10/assets/favicon-dev.png"
NEW_ICON="https://raw.githubusercontent.com/aliggieri-crypto/marianna/4a5a69b6531ce7a6ea6b129546c0225ebf4dee62/assets/favicon-prod.png"
PREFIX="MARIANNA_HOTFIX_CLEARANCE_V1 "
EVIDENCE=("config","schema","backup","maintenance","automation","new_writes_disabled","tests")
FIELDS={"candidate","operation","request","issued","expires","approval","backup_ref","baseline_run","baseline_digest","evidence"}

def inputs():
    plan=json.loads((o.ROOT/"promotion-release-plan.json").read_text())
    require(plan["candidateSourceCommit"]==BASE,"wrong_baseline")
    sources,_=o.inspect_plan(plan)
    changed=set(o.git("diff","--name-only",BASE,HOT,"--","promotion-candidate").decode().splitlines())
    require(changed=={p for paths in PATCH.values() for p in paths.values()},"unexpected_hotfix_diff")
    patches={}
    for role,paths in PATCH.items():
        patches[role]={}
        for key,path in paths.items():
            previous=sources[(role,key)]
            updated=o.git("show",HOT+":"+path).decode("utf-8")
            require(previous!=updated,"empty_hotfix")
            if key[1]=="SERVER_JS":
                require(previous.count(OLD_ICON)==1 and updated==previous.replace(OLD_ICON,NEW_ICON),"non_cosmetic_server_change")
            patches[role][key]=updated
    require(o.git("show",HOT+":assets/favicon-prod.png")==o.git("show","4a5a69b6531ce7a6ea6b129546c0225ebf4dee62:assets/favicon-prod.png"),"asset_drift")
    return plan,sources,patches

def prior_state(store,doc):
    j=s.journal_module
    entries=[json.loads(line[len(j.PREFIX):]) for line in doc.splitlines() if line.startswith(j.PREFIX)]
    prior=j.Journal(store.doc_id,BASE_RUN,BASE,store.request,mode="PUBLISH")
    seq,digest=prior.chain(doc)
    rows=[entry for entry in entries if entry.get("run")==BASE_RUN]
    require(seq==9 and len(rows)==9,"baseline_chain_missing")
    last=rows[-1]["journal"]
    require(all(row["phase"]=="published_verified" and row["release"]==VERSIONS[role] and row["backup"]==BACKUPS[role] and row["deployment"]==e.TARGETS[role] for role,row in last.items()),"baseline_versions_mismatch")
    # Any later PUBLISH/RECOVERY mutation must be reconciled in a separate command.
    pos=max(i for i,entry in enumerate(entries) if entry.get("run")==BASE_RUN)
    require(not any(entry.get("mode") in ("PUBLISH","RECOVERY") and entry.get("run")!=store.run_key for entry in entries[pos+1:]),"later_publication_requires_reconciliation")
    return copy.deepcopy(last),digest

class Clearance:
    def __init__(self,store,key,clock):
        require(store.mode=="PUBLISH" and re.fullmatch(r"[a-f0-9]{32}",key),"invalid_request")
        self.store,self.key,self.clock=store,key,clock
        self.record=self.prior=self.gates=None
    def read(self):
        _,_,doc=self.store.observe()
        rows,digest=prior_state(self.store,doc)
        records=[json.loads(line[len(PREFIX):]) for line in doc.splitlines() if line.startswith(PREFIX)]
        require(len(records)==1,"missing_or_ambiguous_hotfix_approval")
        r=records[0]
        require(set(r)==FIELDS and r["candidate"]==HOT and r["operation"]=="HOTFIX_PUBLISH" and r["request"]==self.key and r["baseline_run"]==BASE_RUN and r["baseline_digest"]==digest,"hotfix_approval_scope_mismatch")
        require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=int(self.clock())<r["expires"] and 0<r["expires"]-r["issued"]<=1800,"hotfix_approval_expired")
        require(all(type(r[k]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",r[k]) for k in ("approval","backup_ref")),"invalid_approval_reference")
        require(set(r["evidence"])==set(EVIDENCE),"missing_hotfix_evidence")
        for item in r["evidence"].values():
            require(set(item)=={"verified","reference"} and item["verified"] is True and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",item["reference"]),"hotfix_evidence_not_verified")
        require(self.store.chain(doc)==(self.store.seq,self.store.previous),"hotfix_checkpoint_changed")
        return r,rows
    def begin(self):
        require(self.store.seq==0,"hotfix_not_fresh")
        self.record,self.prior=self.read()
        self.gates=e.Gates(HOT,"verified_prior_publication",self.record["backup_ref"],True,True,True,True,True,publication_ref=self.record["approval"],automation_quiescent=True)
        return self.gates
    def check(self,gates):
        try:return gates==self.gates and self.read()==(self.record,self.prior)
        except Exception:return False

def verify_baseline(adapter,plan,sources,patches,rows):
    initial={}
    updated={}
    for role in e.ROLES:
        snap=adapter.observe(role)
        row=rows[role]
        require(snap.version==VERSIONS[role] and snap.project_fingerprint==row["project"] and snap.deployment_fingerprint==row["deployment"],"hotfix_target_drift")
        require(o.sha(json.dumps(snap.deployment_metadata,sort_keys=True,separators=(",",":")))==row["metadata"],"hotfix_metadata_drift")
        p=plan["projects"][role]
        original=adapter.read_version(role,p["version"])
        expected=o.prepare_project(role,p,original,original,p["version"],sources)
        require(snap.published==expected and snap.editor==expected,"hotfix_source_drift")
        initial[role]=snap
        next_source=dict(expected)
        require(set(patches.get(role,{}))<=set(expected),"unexpected_hotfix_unit")
        next_source.update(patches.get(role,{}))
        require(next_source[("appsscript","JSON")]==expected[("appsscript","JSON")],"hotfix_manifest_drift")
        updated[role]=next_source
        print("Baseline verified",role,snap.version,flush=True)
    require(updated["central"]==initial["central"].published,"central_change_forbidden")
    return initial,updated

def converge(adapter,role,old,prior,wanted,sleep):
    # If two consistent reads are still stale, allow only the exact prior state.
    # No mutation is repeated. Any third state is an immediate stop.
    for delay in (0,2,5,10,20):
        if delay:sleep(delay)
        snap=adapter.observe(role)
        if e.expected(snap,old,*wanted):return snap
        require(e.expected(snap,old,*prior),"hotfix_unexpected_state")
    raise ValueError("hotfix_readback_timeout")

def run(plan,sources,patches,ids,tokens,store,key,*,request=t.stage.http,clock=time.time,sleep=time.sleep):
    clearance=Clearance(store,key,clock)
    gates=clearance.begin()
    rows=copy.deepcopy(clearance.prior)
    for role in CLIENTS:rows[role].update(backup=VERSIONS[role],release=None,phase="backup_verified")
    latest=None
    def save(row):
        nonlocal latest
        require(clearance.check(gates),"hotfix_approval_changed")
        require(store(copy.deepcopy(row)) is True,"hotfix_checkpoint_failed")
        latest=copy.deepcopy(row)
        return True
    def allow(role,action):
        phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}[action]
        return bool(role in CLIENTS and latest==rows and rows[role]["phase"]==phase and clearance.check(gates))
    stage=t.stage.StageTransport(ids,*tokens,write_gate=allow,request=request)
    def transport(kind,method,url,body):
        if method=="PUT" and kind=="deployment":
            targets={r:{"deployment":row["deployment"],"version":row["release"] or VERSIONS[r]} for r,row in rows.items()}
            return t.PublishTransport(ids,tokens,targets,operation="PUBLISH",write_gate=allow,request=request)(kind,method,url,body)
        return stage(kind,method,url,body)
    def publish_check(g,staged):
        if not clearance.check(g) or set(staged)!=set(rows):return False
        return all(staged[r]["phase"] in ("staged","published_verified","backup_verified") and
                   staged[r]["backup"]==rows[r]["backup"] and staged[r]["release"]==rows[r]["release"] and
                   all(staged[r][k]==clearance.prior[r][k] for k in ("project","deployment","metadata")) for r in rows)
    adapter=s.adapter_module.GoogleAdapter("PROD",ids,transport,gate_check=clearance.check,recovery_check=lambda _:False,
        journal_store=save,publication_check=publish_check,write_enabled=True,sleep=sleep)
    initial,updated=verify_baseline(adapter,plan,sources,patches,clearance.prior)
    role="central";phase="preflight"
    try:
        # All baseline files, targets and active native backups were verified first.
        for role in CLIENTS:
            old=initial[role];before=(old.version,old.published,old.editor)
            require(adapter.verify_gates(gates),"hotfix_approval_changed")
            e.verify_state(adapter,role,old,*before)
            phase="editor";rows[role]["phase"]="editor_attempt";adapter.checkpoint(rows)
            adapter.put_editor(role,updated[role])
            edited=(old.version,old.published,updated[role])
            converge(adapter,role,old,before,edited,sleep)
            phase="version";rows[role]["phase"]="version_attempt";adapter.checkpoint(rows)
            v=adapter.create_version(role,"reviewed candidate")
            require(v>old.version and adapter.read_version(role,v)==updated[role],"hotfix_version_readback_failed")
            rows[role].update(release=v,phase="staged");adapter.checkpoint(rows)
            require(adapter.verify_publication(gates,copy.deepcopy(rows)),"hotfix_publication_gate_failed")
            phase="pointer";rows[role]["phase"]="pointer_attempt";adapter.checkpoint(rows)
            adapter.point_deployment(role,v)
            phase="readback";converge(adapter,role,old,edited,(v,updated[role],updated[role]),sleep)
            rows[role]["phase"]="published_verified";adapter.checkpoint(rows)
            print("Hotfix verified",role,v,"backup",old.version,flush=True)
        phase="final_readback"
        for role in e.ROLES:
            e.verify_state(adapter,role,initial[role],rows[role]["release"],updated[role],updated[role])
        return {"status":"PUBLISHED_AWAITING_LIVE_CHECKS","journal":rows}
    except Exception as exc:
        # Log fixed phase and exception category; no source or API bodies.
        allowed={"hotfix_approval_changed","hotfix_checkpoint_failed","hotfix_unexpected_state","hotfix_readback_timeout",
                 "hotfix_version_readback_failed","hotfix_publication_gate_failed","deployment_read_disagreement",
                 "deployment_changed_during_read","observed_state_mismatch","state_changed_before_mutation",
                 "editor_response_mismatch","deployment_response_mismatch","unstable_observation"}
        reason=str(exc) if isinstance(exc,ValueError) and str(exc) in allowed else ""
        code=getattr(exc,"code",None)
        print("Hotfix stopped",role,phase,type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        raise ValueError("hotfix_stopped_reconcile") from None

def main():
    args=sys.argv[1:]
    require(args in (["--offline"],["--preflight"],["--publish"]),"invalid_command")
    plan,sources,patches=inputs()
    if args==["--offline"]:
        print("Exact four-file hotfix diff verified; no network or publication.")
        return
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    store=s.journal_module.live_journal(HOT,mode="PUBLISH")
    if args==["--publish"]:
        key=os.environ["HOTFIX_REQUEST_KEY"]
        Clearance(store,key,time.time).begin()
    ids={role:os.environ["ID_"+role.upper()].strip() for role in e.ROLES}
    read=s.inventory.oauth("READ_TOKEN",s.inventory.SCOPES["PROD"])
    deploy=s.inventory.oauth("DEPLOY_TOKEN",s.inventory.DEPLOY_SCOPE)
    if args==["--preflight"]:
        _,_,doc=store.observe()
        rows,_=prior_state(store,doc)
        def request(kind,method,url,body):
            require(method=="GET" and body is None,"read_only")
            return t.stage.http(method,url,deploy if kind=="deployment" else read,None)
        adapter=s.adapter_module.GoogleAdapter("PROD",ids,request)
        verify_baseline(adapter,plan,sources,patches,rows)
        print("READ_ONLY_HOTFIX_PREFLIGHT_COMPLETE",flush=True)
        return
    write=s.inventory.oauth("WRITE_TOKEN","https://www.googleapis.com/auth/script.projects")
    result=run(plan,sources,patches,ids,(read,write,deploy),store,key)
    require(result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS","hotfix_incomplete")
    print("HOTFIX_PUBLICATION_COMPLETE; live checks remain separate",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        print("Hotfix blocked:",type(exc).__name__,reason,flush=True)
        sys.exit(1)
