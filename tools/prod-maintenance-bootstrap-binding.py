"""Bind the reviewed bootstrap to existing Apps Script and Docs transports.
Injected credentials/transports only; no executable live entrypoint.
Install only. Recovery must use a separate reconciled approval.
"""
import copy
import json
import re
import time
import urllib.parse
import importlib.util
import sys
from pathlib import Path
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
b=load("bound_prod_bootstrap","prod-maintenance-bootstrap-plan.py")
j=load("bound_prod_journal","promotion-release-journal.py")
a=load("bound_prod_adapter","promotion-google-adapter.py")
t=load("bound_prod_transport","promotion-publish-transport.py")
require=b.require
PREFIX="MARIANNA_PROD_MAINTENANCE_CLEARANCE_V1 "
PRIOR_RUN="49149127839-1"
PRIOR_CANDIDATE="9589f37b6990cd649cdd20a173b5f44bf6875485"
VERSIONS={"central":7,"admin":6,"personal":4,"staff":6}
PHASES=("editor_attempt","version_attempt","pointer_attempt","published_verified")
EVIDENCE={"backup","quiescence","config","tests","publication","no_remote_commands","new_writes_disabled"}
FIELDS={"operation","candidate","request","issued","expires","prior_digest","baseline","result","project","deployment","metadata","evidence"}
def entries(text):
    return [json.loads(x[len(j.PREFIX):]) for x in text.splitlines() if x.startswith(j.PREFIX)]
def nonempty(text):
    return [x for x in text.splitlines() if x.strip()]
def approval(text,request,candidate,now,initial,wanted,prior_digest):
    records=[json.loads(x[len(PREFIX):]) for x in text.splitlines() if x.startswith(PREFIX)]
    require(len(records)==1,"missing_or_ambiguous_clearance")
    r=records[0]
    require(set(r)==FIELDS and r["operation"]=="PROD_MAINTENANCE_INSTALL" and r["candidate"]==candidate and r["request"]==request,"clearance_scope_mismatch")
    row=b.checkpoint_row("editor_attempt",initial,wanted,None)
    require(all(r[k]==row[k] for k in ("baseline","project","deployment","metadata")) and r["result"]==row["candidate"] and r["prior_digest"]==prior_digest,"clearance_baseline_mismatch")
    require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=now<r["expires"] and 0<r["expires"]-r["issued"]<=1800,"clearance_expired")
    require(type(r["evidence"]) is dict and set(r["evidence"])==EVIDENCE,"missing_evidence")
    for v in r["evidence"].values():
        require(type(v) is dict and set(v)=={"verified","reference"} and v["verified"] is True and type(v["reference"]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",v["reference"]),"unverified_evidence")
    return r
class Binding:
    """Reuse the existing private journal format, with CAS on the same read
    that validates approval/history. No automatic retry of any append."""
    def __init__(self,store,request,initial,wanted,*,clock=time.time):
        require(store.mode=="PUBLISH" and store.seq==0 and not store.failed and store.run_key.endswith("-1"),"invalid_journal")
        require(re.fullmatch(r"[a-f0-9]{32}",request) is not None,"invalid_request")
        require(wanted==b.materialize(initial,initial.published),"candidate_mismatch")
        self.store,self.request,self.initial,self.wanted,self.clock=store,request,initial,wanted,clock
        self.failed=False;self.latest=None;self.markers=[];self.attempted=set()
        _,_,text=store.observe()
        rows=entries(text)
        prior=j.Journal(store.doc_id,PRIOR_RUN,PRIOR_CANDIDATE,store.request,mode="PUBLISH")
        seq,digest=prior.chain(text)
        require(seq>0 and rows and rows[-1]["run"]==PRIOR_RUN and rows[-1]["digest"]==digest,"prior_release_not_current")
        self.prior=copy.deepcopy(rows[-1]["journal"])
        require(all(r["phase"]=="published_verified" and r["release"]==VERSIONS[k] and r["deployment"]==b.e.TARGETS[k] for k,r in self.prior.items()),"prior_versions_mismatch")
        central=self.prior["central"];base=b.checkpoint_row("editor_attempt",initial,wanted,None)
        require(all(central[k]==base[k] for k in ("project","deployment","metadata")),"prior_identity_mismatch")
        require(not any(x["run"]==store.run_key or x["candidate"]==store.candidate for x in rows),"previous_attempt_requires_reconciliation")
        self.prior_digest=digest
        self.original=nonempty(text)
        self.record=approval(text,request,store.candidate,int(clock()),initial,wanted,digest)
    def read(self):
        require(not self.failed and not self.store.failed,"reconciliation_required")
        rev,end,text=self.store.observe()
        require(nonempty(text)==self.original+self.markers,"private_record_changed")
        require(self.store.chain(text)==(self.store.seq,self.store.previous),"checkpoint_chain_changed")
        require(approval(text,self.request,self.store.candidate,int(self.clock()),self.initial,self.wanted,self.prior_digest)==self.record,"clearance_changed")
        return rev,end,text
    def validate_row(self,row):
        require(type(row) is dict and row.get("phase") in PHASES,"invalid_phase")
        v=row.get("release")
        require((v is None if row["phase"] in PHASES[:2] else type(v) is int and v>b.BASE),"invalid_release_version")
        require(row==b.checkpoint_row(row["phase"],self.initial,self.wanted,v),"checkpoint_binding_mismatch")
    def permit(self,row):
        self.validate_row(row)
        self.read()
        return True
    def checkpoint(self,row):
        try:
            self.validate_row(row)
            require(self.store.seq<len(PHASES) and row["phase"]==PHASES[self.store.seq],"checkpoint_out_of_order")
            if row["phase"]=="published_verified":require(self.latest["release"]==row["release"],"release_changed")
            rev,end,_=self.read()
            journal=copy.deepcopy(self.prior)
            journal["central"].update(backup=b.BASE,release=row["release"],phase=row["phase"])
            j.validate(journal)
            entry={"run":self.store.run_key,"candidate":self.store.candidate,"mode":"PUBLISH","seq":self.store.seq+1,"previous":self.store.previous,"journal":journal}
            entry["digest"]=j.sha(j.canonical(entry))
            marker=j.PREFIX+j.canonical(entry)
            self.store.request("POST",{"writeControl":{"requiredRevisionId":rev},"requests":[{"insertText":{"location":{"index":end},"text":"\n"+marker+"\n"}}]})
            self.markers.append(marker)
            self.store.seq+=1;self.store.previous=entry["digest"]
            self.read()
            self.latest=copy.deepcopy(row)
            return True
        except Exception:
            self.failed=True;self.store.failed=True
            raise
    def claim(self,action,version=None):
        phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}[action]
        require(self.latest is not None and self.latest["phase"]==phase and self.latest["release"]==version and action not in self.attempted,"mutation_without_unique_checkpoint")
        self.permit(self.latest)
        # Mark before the request; an ambiguous response is never retried.
        self.attempted.add(action)
        return True

class CentralAdapter:
    """Only central, exact payload, original target, one mutation per phase."""
    def __init__(self,ids,tokens,binding,*,request=t.stage.http,sleep=time.sleep):
        self.binding=binding;self.ids=dict(ids);self.tokens=tokens;self.raw_request=request;self.request=self.bound_request
        self.initial=binding.initial;self.wanted=binding.wanted
        self.stage=t.stage.StageTransport(ids,*tokens,write_gate=lambda r,act:r=="central" and binding.claim(act),request=self.request)
        self.observer=a.GoogleAdapter("PROD",ids,self.stage,sleep=sleep)
    def bound_request(self,method,url,token,body):
        if method!="GET":
            base="https://script.googleapis.com/v1/projects/"+self.ids["central"]
            row=self.binding.latest
            require(row is not None,"missing_checkpoint")
            if method=="PUT" and url==base+"/content":
                exact={"files":[{"name":n,"type":k,"source":v} for (n,k),v in sorted(self.wanted.items())]}
                require(row["phase"]=="editor_attempt" and body==exact and "editor" in self.binding.attempted,"unapproved_editor_payload")
            elif method=="POST" and url==base+"/versions":
                require(row["phase"]=="version_attempt" and body=={"description":"Marianna coordinated reviewed candidate"} and "version" in self.binding.attempted,"unapproved_version_payload")
            else:
                old,target=self.observer._last["central"]
                cfg=copy.deepcopy(target["deploymentConfig"]);cfg["versionNumber"]=row["release"]
                require(method=="PUT" and url==base+"/deployments/"+urllib.parse.quote(target["deploymentId"],safe="") and row["phase"]=="pointer_attempt" and body=={"deploymentConfig":cfg} and "pointer" in self.binding.attempted,"unapproved_pointer_payload")
        return self.raw_request(method,url,token,body)
    def observe(self,role):
        require(role=="central","only_central")
        return self.observer.observe(role)
    def read_version(self,role,v):
        require(role=="central","only_central")
        return self.observer.read_version(role,v)
    def put_editor(self,role,source):
        require(role=="central" and source==self.wanted,"unapproved_editor")
        old,_=self.observer._last[role]
        require(b.exact(old,self.initial,b.BASE,self.initial.published,self.initial.published),"editor_baseline_changed")
        body={"files":[{"name":n,"type":k,"source":v} for (n,k),v in sorted(source.items())]}
        r=self.stage("project","PUT",self.observer._base(role)+"/content",body)
        require(a.inventory.source_map(r,self.ids[role])==source,"editor_response_mismatch")
    def create_version(self,role,label):
        require(role=="central" and label=="reviewed candidate","unapproved_version")
        old,_=self.observer._last[role]
        require(b.exact(old,self.initial,b.BASE,self.initial.published,self.wanted),"version_baseline_changed")
        r=self.stage("project","POST",self.observer._base(role)+"/versions",{"description":"Marianna coordinated reviewed candidate"})
        v=r.get("versionNumber")
        require(r.get("scriptId")==self.ids[role] and type(v) is int and v>b.BASE,"invalid_version_response")
        return v
    def point_deployment(self,role,v):
        require(role=="central" and type(v) is int and v>b.BASE,"unapproved_pointer")
        old,target=self.observer._last[role]
        require(b.exact(old,self.initial,b.BASE,self.initial.published,self.wanted),"pointer_baseline_changed")
        require(self.read_version(role,v)==self.wanted,"candidate_version_unverified")
        cfg=copy.deepcopy(target["deploymentConfig"]);cfg["versionNumber"]=v
        targets={r:{"deployment":b.e.TARGETS[r],"version":v if r=="central" else VERSIONS[r]} for r in VERSIONS}
        transport=t.PublishTransport(self.ids,self.tokens,targets,operation="PUBLISH",write_gate=lambda r,act:r=="central" and act=="pointer" and self.binding.claim(act,v),request=self.request)
        did=target["deploymentId"]
        out=transport("deployment","PUT",self.observer._base(role)+"/deployments/"+urllib.parse.quote(did,safe=""),{"deploymentConfig":cfg})
        require(out.get("deploymentId")==did and out.get("deploymentConfig")==cfg,"deployment_response_mismatch")
def install(ids,tokens,store,request,initial,wanted,*,http=t.stage.http,clock=time.time,sleep=time.sleep):
    binding=Binding(store,request,initial,wanted,clock=clock)
    adapter=CentralAdapter(ids,tokens,binding,request=http,sleep=sleep)
    return b.install(adapter,initial,wanted,permit=binding.permit,checkpoint=binding.checkpoint)
