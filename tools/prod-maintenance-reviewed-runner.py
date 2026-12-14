"""Pinned, budgeted maintenance bootstrap orchestration (DEV only).
Injected single-attempt transports; no CLI, credentials, workflow or live writer.
Recovery inspection is read-only. Recovery execution requires separate binding.
"""
import importlib.util
from pathlib import Path
import re
import sys
import time
import urllib.parse

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

m=load("runner_binding","prod-maintenance-bootstrap-binding.py")
b,j,a=m.b,m.j,m.a
require=m.require
CANDIDATE="7ae34f4660a7e2cb5a68184145c49462b6df9ac4"
RESULT="a4a55394c796b67a6a4ab8ab3fd953120f262d5662f1a2b676fc46b76029423f"
PRIOR="343f167663871f10edb76c4ef9e7a7e1ffaa1629320fe79dd50d8451ccd97d94"
IDENTITY=("2ab57e77de7c14e0346138dfbf12bc39e3a307217414d435e9a79f4bca7fe5ff",
          "66a82a8f507b3d7fcd480cb21097cff415e23c196a6c29496fb4e45875e7596a",
          "c9c811bcb037874f87c21bfd306ba719127f7b69ad1d1940ffb29987068c2d2e")

class Budget:
    """Count attempted calls, not successful responses; latch on every failure.
    Callers MUST supply single-attempt transports; no hidden retry allowed.
    One shared cadence for Script and Docs, including writes.
    """
    def __init__(self,*,clock=time.monotonic,sleep=time.sleep):
        self.clock,self.sleep=clock,sleep
        self.last=None
        self.count={"script_get":0,"script_write":0,"docs_get":0,"docs_write":0}
        self.limits={"script_get":120,"script_write":3,"docs_get":60,"docs_write":4}
        self.failed=False
    def call(self,kind,fn,*args):
        require(not self.failed,"request_budget_latched")
        try:
            require(kind in self.count and self.count[kind]<self.limits[kind],"request_budget_exhausted")
            if self.last is not None:
                self.sleep(max(0,1.3-(self.clock()-self.last)))
            self.last=self.clock()
            self.count[kind]+=1
            return fn(*args)
        except Exception:
            self.failed=True
            raise

def validate_pin(initial,wanted):
    row=b.checkpoint_row("editor_attempt",initial,wanted,None)
    require(row["baseline"]==b.BASE_DIGEST and row["candidate"]==RESULT,"pinned_digest_mismatch")
    require(tuple(row[k] for k in ("project","deployment","metadata"))==IDENTITY,"pinned_identity_mismatch")

def guarded_http(ids,budget,http,*,readonly):
    base="https://script.googleapis.com/v1/projects/"+ids["central"]
    def request(method,url,token,body):
        require(url==base or url.startswith(base+"/"),"only_central")
        require(method in ("GET","POST","PUT") and (not readonly or method=="GET"),"read_only_transport")
        return budget.call("script_get" if method=="GET" else "script_write",http,method,url,token,body)
    return request

def observer(ids,tokens,http):
    # StageTransport independently checks URL, method, query and credentials.
    stage=m.t.stage.StageTransport(ids,*tokens,write_gate=lambda *_:False,request=http)
    return a.GoogleAdapter("PROD",ids,stage,sleep=lambda _:None)

def install_reviewed(ids,tokens,store,request,*,http,budget,clock=time.time):
    """No environment bootstrap. Only independently authorized private clearance.
    All data remain in memory. Caller owns budget counters even on failure.
    """
    require(store.candidate==CANDIDATE and store.mode=="PUBLISH" and store.run_key.endswith("-1"),"wrong_candidate_or_run")
    require(not budget.failed and not any(budget.count.values()),"fresh_budget_required")
    raw_docs=store.request
    raw_http=guarded_http(ids,budget,http,readonly=False)
    read_http=guarded_http(ids,budget,http,readonly=True)
    def docs(method,body):
        require(method in ("GET","POST"),"invalid_journal_method")
        return budget.call("docs_get" if method=="GET" else "docs_write",raw_docs,method,body)
    store.request=docs
    try:
        initial=observer(ids,tokens,read_http).observe("central")
        wanted=b.materialize(initial,initial.published)
        validate_pin(initial,wanted)
        binding=m.Binding(store,request,initial,wanted,clock=clock)
        require(binding.prior_digest==PRIOR,"pinned_prior_mismatch")
        adapter=m.CentralAdapter(ids,tokens,binding,request=raw_http,sleep=lambda _:None)
        version=b.install(adapter,initial,wanted,permit=binding.permit,checkpoint=binding.checkpoint)
        require(store.seq==4 and budget.count["script_write"]==3 and budget.count["docs_write"]==4,"incomplete_installation")
        return version
    except Exception:
        budget.failed=True
        raise

def inspect_recovery(ids,tokens,*,http,budget,known_version=None):
    """No mutation or inference of a lost native version. No recovery clearance.
    known_version must come from independently reconciled private checkpoints.
    """
    require(not budget.failed and not any(budget.count.values()),"fresh_budget_required")
    require(known_version is None or type(known_version) is int and known_version>b.BASE,"invalid_recovery_version")
    try:
        obs=observer(ids,tokens,guarded_http(ids,budget,http,readonly=True))
        current=obs.observe("central")
        native=obs.read_version("central",b.BASE)
        initial=b.e.Snapshot(current.project_fingerprint,current.deployment_fingerprint,b.BASE,native,native,current.deployment_metadata)
        wanted=b.materialize(initial,native)
        validate_pin(initial,wanted)
        state=b.classify(initial,wanted,current,known_version)
        if state=="PUBLISHED_CANDIDATE":
            require(obs.read_version("central",known_version)==wanted,"candidate_version_unverified")
        return state
    except Exception:
        budget.failed=True
        raise
