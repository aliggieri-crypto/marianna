"""Separately authorized recovery, with private CAS checkpoints.
No CLI, credentials or automatic fallback. Only after read-only reconciliation.
"""
import copy
import importlib.util
import json
from pathlib import Path
import re
import sys
import time
import urllib.parse

spec=importlib.util.spec_from_file_location("recovery_runner",Path(__file__).with_name("prod-maintenance-reviewed-runner.py"))
r=importlib.util.module_from_spec(spec);sys.modules[spec.name]=r;spec.loader.exec_module(r)
m,b,j,a=r.m,r.b,r.j,r.a
require=m.require
PREFIX="MARIANNA_PROD_MAINTENANCE_RECOVERY_V1 "
EVIDENCE={"reconciliation","backup","quiescence","config","recovery_authorization","no_remote_commands","new_writes_disabled"}

class RecoveryBinding:
    def __init__(self,store,request,initial,wanted,current,*,clock=time.time):
        require(store.mode=="RECOVERY" and store.candidate==r.CANDIDATE and store.seq==0 and not store.failed and store.run_key.endswith("-1"),"invalid_recovery_journal")
        require(re.fullmatch(r"[a-f0-9]{32}",request) is not None,"invalid_request")
        self.store,self.request,self.initial,self.wanted,self.clock=store,request,initial,wanted,clock
        self.latest=None;self.markers=[];self.attempted=set()
        _,_,text=store.observe()
        rows=m.entries(text)
        require(rows and rows[-1]["mode"]=="PUBLISH" and rows[-1]["candidate"]==r.CANDIDATE,"no_install_to_reconcile")
        last=rows[-1];self.install_run=last["run"];self.install_digest=last["digest"]
        install=j.Journal(store.doc_id,self.install_run,r.CANDIDATE,store.request,mode="PUBLISH")
        require(install.chain(text)==(last["seq"],last["digest"]),"install_chain_changed")
        chain=[x for x in rows if x["run"]==self.install_run]
        prior=j.Journal(store.doc_id,m.PRIOR_RUN,m.PRIOR_CANDIDATE,store.request,mode="PUBLISH")
        _,digest=prior.chain(text)
        require(digest==r.PRIOR and chain and rows[-len(chain):]==chain,"unexpected_install_history")
        earlier=rows[:-len(chain)]
        require(earlier and earlier[-1]["digest"]==r.PRIOR and earlier[-1]["run"]==m.PRIOR_RUN,"prior_chain_changed")
        require(not any(x["run"]==store.run_key for x in rows),"recovery_already_attempted")
        self.prior=copy.deepcopy(last["journal"])
        require(all(self.prior[k]==earlier[-1]["journal"][k] for k in m.VERSIONS if k!="central"),"other_roles_changed")
        require([x["journal"]["central"]["phase"] for x in chain]==list(m.PHASES[:len(chain)]),"install_phase_order")
        central=self.prior["central"];row=b.checkpoint_row("editor_attempt",initial,wanted,None)
        require(central["backup"]==b.BASE and all(central[k]==row[k] for k in ("project","deployment","metadata")),"recovery_identity_mismatch")
        self.version=central["release"]
        self.state=b.classify(initial,wanted,current,self.version)
        require(self.state in ("EDITOR_CANDIDATE","PUBLISHED_CANDIDATE"),"recovery_state_not_confirmed")
        require(self.state!="PUBLISHED_CANDIDATE" or central["phase"] in ("pointer_attempt","published_verified"),"unrecorded_publication")
        require(self.state!="EDITOR_CANDIDATE" or central["phase"]!="published_verified","unexpected_pointer_drift")
        self.phases=("recovery_editor_attempt","recovery_pointer_attempt","recovered_verified") if self.state=="PUBLISHED_CANDIDATE" else ("recovery_editor_attempt","recovered_verified")
        self.original=m.nonempty(text)
        self.record=self.approval(text)
    def approval(self,text):
        records=[json.loads(x[len(PREFIX):]) for x in text.splitlines() if x.startswith(PREFIX)]
        require(len(records)==1,"missing_recovery_clearance")
        x=records[0];row=b.checkpoint_row("editor_attempt",self.initial,self.wanted,None)
        expected={"operation":"PROD_MAINTENANCE_RECOVER","candidate":r.CANDIDATE,"request":self.request,
                  "install_run":self.install_run,"install_digest":self.install_digest,"state":self.state,"version":self.version,
                  **{k:row[k] for k in ("project","deployment","metadata","baseline")},"result":row["candidate"]}
        require(set(x)==set(expected)|{"issued","expires","evidence"} and all(x[k]==v for k,v in expected.items()),"recovery_clearance_mismatch")
        now=int(self.clock())
        require(type(x["issued"]) is int and type(x["expires"]) is int and x["issued"]<=now<x["expires"] and 0<x["expires"]-x["issued"]<=1800,"recovery_clearance_expired")
        require(type(x["evidence"]) is dict and set(x["evidence"])==EVIDENCE,"missing_recovery_evidence")
        for v in x["evidence"].values():
            require(type(v) is dict and set(v)=={"verified","reference"} and v["verified"] is True and type(v["reference"]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",v["reference"]),"unverified_recovery_evidence")
        return x
    def read(self):
        require(not self.store.failed,"reconciliation_required")
        rev,end,text=self.store.observe()
        require(m.nonempty(text)==self.original+self.markers,"private_record_changed")
        require(self.store.chain(text)==(self.store.seq,self.store.previous),"checkpoint_chain_changed")
        require(self.approval(text)==self.record,"recovery_clearance_changed")
        return rev,end
    def validate(self,row):
        require(row.get("phase") in self.phases and row==b.checkpoint_row(row["phase"],self.initial,self.wanted,self.version),"recovery_checkpoint_mismatch")
    def permit(self,row):
        self.validate(row);self.read();return True
    def checkpoint(self,row):
        try:
            self.validate(row)
            require(self.store.seq<len(self.phases) and row["phase"]==self.phases[self.store.seq],"checkpoint_out_of_order")
            rev,end=self.read()
            journal=copy.deepcopy(self.prior)
            journal["central"].update(phase=row["phase"])
            j.validate(journal)
            entry={"run":self.store.run_key,"candidate":self.store.candidate,"mode":"RECOVERY","seq":self.store.seq+1,"previous":self.store.previous,"journal":journal}
            entry["digest"]=j.sha(j.canonical(entry));marker=j.PREFIX+j.canonical(entry)
            self.store.request("POST",{"writeControl":{"requiredRevisionId":rev},"requests":[{"insertText":{"location":{"index":end},"text":"\n"+marker+"\n"}}]})
            self.markers.append(marker);self.store.seq+=1;self.store.previous=entry["digest"]
            self.read();self.latest=copy.deepcopy(row);return True
        except Exception:
            self.store.failed=True;raise
    def claim(self,action):
        phase={"editor":"recovery_editor_attempt","pointer":"recovery_pointer_attempt"}[action]
        require(self.latest is not None and self.latest["phase"]==phase and action not in self.attempted,"recovery_mutation_not_authorized")
        self.permit(self.latest);self.attempted.add(action);return True

class RecoveryAdapter:
    def __init__(self,ids,tokens,binding,http):
        self.ids,self.tokens,self.binding,self.http=ids,tokens,binding,http
        self.stage=m.t.stage.StageTransport(ids,*tokens,write_gate=lambda role,act:role=="central" and act=="editor" and binding.claim(act),request=self.bound)
        self.obs=a.GoogleAdapter("PROD",ids,self.stage,sleep=lambda _:None)
    def bound(self,method,url,token,body):
        if method!="GET":
            base="https://script.googleapis.com/v1/projects/"+self.ids["central"]
            s=self.binding
            if s.latest["phase"]=="recovery_editor_attempt":
                exact={"files":[{"name":n,"type":k,"source":v} for (n,k),v in sorted(s.initial.published.items())]}
                require(method=="PUT" and url==base+"/content" and body==exact and "editor" in s.attempted,"recovery_editor_payload")
            else:
                _,target=self.obs._last["central"]
                cfg=copy.deepcopy(target["deploymentConfig"]);cfg["versionNumber"]=b.BASE
                require(s.latest["phase"]=="recovery_pointer_attempt" and method=="PUT" and url==base+"/deployments/"+urllib.parse.quote(target["deploymentId"],safe="") and body=={"deploymentConfig":cfg} and "pointer" in s.attempted,"recovery_pointer_payload")
        return self.http(method,url,token,body)
    def observe(self,role):
        require(role=="central","only_central");return self.obs.observe(role)
    def read_version(self,role,v):
        require(role=="central","only_central");return self.obs.read_version(role,v)
    def put_editor(self,role,source):
        s=self.binding
        require(role=="central" and source==s.initial.published,"unapproved_recovery_editor")
        old,_=self.obs._last[role]
        require(b.classify(s.initial,s.wanted,old,s.version)==s.state,"recovery_state_changed")
        body={"files":[{"name":n,"type":k,"source":v} for (n,k),v in sorted(source.items())]}
        res=self.stage("project","PUT",self.obs._base(role)+"/content",body)
        require(a.inventory.source_map(res,self.ids[role])==source,"editor_response_mismatch")
    def point_deployment(self,role,v):
        s=self.binding
        require(role=="central" and v==b.BASE and s.state=="PUBLISHED_CANDIDATE","unapproved_recovery_pointer")
        old,target=self.obs._last[role]
        require(b.exact(old,s.initial,s.version,s.wanted,s.initial.published),"recovery_pointer_state_changed")
        cfg=copy.deepcopy(target["deploymentConfig"]);cfg["versionNumber"]=v
        targets={k:{"deployment":b.e.TARGETS[k],"version":v if k=="central" else m.VERSIONS[k]} for k in m.VERSIONS}
        t=m.t.PublishTransport(self.ids,self.tokens,targets,operation="RECOVERY",write_gate=lambda role,act:role=="central" and act=="pointer" and s.claim(act),request=self.bound)
        out=t("deployment","PUT",self.obs._base(role)+"/deployments/"+urllib.parse.quote(target["deploymentId"],safe=""),{"deploymentConfig":cfg})
        require(out.get("deploymentId")==target["deploymentId"] and out.get("deploymentConfig")==cfg,"deployment_response_mismatch")

def recover_reviewed(ids,tokens,store,request,*,http,budget,clock=time.time):
    require(not budget.failed and not any(budget.count.values()),"fresh_budget_required")
    raw=store.request
    def docs(method,body):
        require(method in ("GET","POST"),"invalid_journal_method")
        return budget.call("docs_get" if method=="GET" else "docs_write",raw,method,body)
    store.request=docs
    try:
        read=r.observer(ids,tokens,r.guarded_http(ids,budget,http,readonly=True))
        current=read.observe("central");native=read.read_version("central",b.BASE)
        initial=b.e.Snapshot(current.project_fingerprint,current.deployment_fingerprint,b.BASE,native,native,current.deployment_metadata)
        wanted=b.materialize(initial,native);r.validate_pin(initial,wanted)
        binding=RecoveryBinding(store,request,initial,wanted,current,clock=clock)
        adapter=RecoveryAdapter(ids,tokens,binding,r.guarded_http(ids,budget,http,readonly=False))
        result=b.recover(adapter,initial,wanted,binding.version,permit=binding.permit,checkpoint=binding.checkpoint)
        require(store.seq==len(binding.phases) and budget.count["script_write"]==len(binding.phases)-1,"incomplete_recovery")
        return result
    except Exception:
        budget.failed=True;raise
