"""Read-only reconciliation of the interrupted installation 49325919062.
No write credential, clearance, append, trigger or property operation.
"""
import importlib.util
import os
from pathlib import Path
import re
import sys
import time

spec=importlib.util.spec_from_file_location("reconcile_entry",Path(__file__).with_name("prod-maintenance-protected-entrypoint.py"))
e=importlib.util.module_from_spec(spec);sys.modules[spec.name]=e;spec.loader.exec_module(e)
r,j,h=e.r,e.j,e.h
m,b=r.m,r.b
require=r.require
INSTALL_RUN="49325919062-1"
INSTALL_DIGEST="34fc949d8ba860a344f153383e7b47407bb08b4623555244d060881ca797e24a"
VERSION=8

def verify_history(text,doc_id,read):
    rows=m.entries(text)
    prior=j.Journal(doc_id,m.PRIOR_RUN,m.PRIOR_CANDIDATE,read,mode="PUBLISH")
    require(prior.chain(text)==(15,r.PRIOR),"prior_chain_changed")
    install=j.Journal(doc_id,INSTALL_RUN,r.CANDIDATE,read,mode="PUBLISH")
    require(install.chain(text)==(3,INSTALL_DIGEST),"install_chain_changed")
    require(len(rows)>=4 and rows[-4]["digest"]==r.PRIOR and rows[-4]["run"]==m.PRIOR_RUN,"prior_not_adjacent")
    chain=rows[-3:]
    require(all(x["run"]==INSTALL_RUN and x["candidate"]==r.CANDIDATE for x in chain),"unexpected_attempt")
    require([x["journal"]["central"]["phase"] for x in chain]==list(m.PHASES[:3]),"install_phase_order")
    for x in chain:
        require(all(x["journal"][k]==rows[-4]["journal"][k] for k in m.VERSIONS if k!="central"),"other_roles_changed")
        require(x["journal"]["central"]["backup"]==b.BASE,"backup_changed")
    last=chain[-1]["journal"]["central"]
    require(last["release"]==VERSION and tuple(last[k] for k in ("project","deployment","metadata"))==r.IDENTITY,"attempt_identity_changed")
    return last

def main():
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REF")=="refs/heads/prod"
            and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna"
            and os.environ.get("GITHUB_WORKFLOW_REF")=="aliggieri-crypto/marianna/.github/workflows/marianna-prod-maintenance-reconcile.yml@refs/heads/prod","wrong_context")
    require(sys.argv[1:]==["--observe"],"invalid_command")
    require(e.checkout()==os.environ.get("REVIEWED_RECONCILE_SHA"),"wrong_checkout")
    ids={role:os.environ["ID_"+role.upper()].strip() for role in m.VERSIONS}
    doc_id=os.environ["JOURNAL_DOC_ID"].strip()
    doc=h.docs_transport(doc_id,e.service_token(os.environ))
    budget=r.Budget()
    def read(method,body):
        require(method=="GET" and body is None,"read_only_journal")
        return budget.call("docs_get",doc,method,body)
    store=j.Journal(doc_id,INSTALL_RUN,r.CANDIDATE,read,mode="PUBLISH")
    _,_,text=store.observe()
    verify_history(text,doc_id,read)
    print("INTERRUPTED_INSTALL_CHAIN_VERIFIED",3,INSTALL_DIGEST,flush=True)
    rd=e.refresh(os.environ,"READ_TOKEN",e.READ_SCOPE)
    dp=e.refresh(os.environ,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
    transport=m.t.stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,
              request=r.guarded_http(ids,budget,h.once,readonly=True))
    obs=r.a.GoogleAdapter("PROD",ids,transport,sleep=time.sleep)
    current=obs.observe("central")
    native=obs.read_version("central",b.BASE)
    initial=b.e.Snapshot(current.project_fingerprint,current.deployment_fingerprint,b.BASE,native,native,current.deployment_metadata)
    wanted=b.materialize(initial,native)
    r.validate_pin(initial,wanted)
    require(obs.read_version("central",VERSION)==wanted,"candidate_native_mismatch")
    state=b.classify(initial,wanted,current,VERSION)
    print("RECONCILED_STATE",state,"active",current.version,"editor_candidate",current.editor==wanted,
          "editor_baseline",current.editor==native,"native_7_8_verified",True,flush=True)
    require(state!="UNKNOWN_STOP","unknown_state")
    _,_,after=store.observe()
    require(after==text,"journal_changed_during_reconciliation")
    require(budget.count["script_write"]==budget.count["docs_write"]==0,"unexpected_write")
    print("RECONCILIATION_READ_ONLY_COMPLETE",budget.count,flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        code=getattr(exc,"code",None)
        print("RECONCILIATION_STOPPED",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        sys.exit(1)
