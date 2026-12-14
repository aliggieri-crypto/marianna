"""Read-only final preflight. No clearance creation, no journal append, no Apps Script mutation."""
import importlib.util
import os
from pathlib import Path
import re
import sys
import time
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
m=load("final_binding","prod-maintenance-bootstrap-binding.py")
b,j,a=m.b,m.j,m.a
require=m.require
CANDIDATE="7ae34f4660a7e2cb5a68184145c49462b6df9ac4"
def inspect(store,initial,wanted):
    # The journal transport is wrapped to reject all writes, even accidental ones.
    request=store.request
    def read_only(method,body):
        require(method=="GET" and body is None,"journal_read_only")
        return request(method,body)
    store.request=read_only
    _,_,text=store.observe()
    rows=m.entries(text)
    prior=j.Journal(store.doc_id,m.PRIOR_RUN,m.PRIOR_CANDIDATE,read_only,mode="PUBLISH")
    seq,digest=prior.chain(text)
    require(seq>0 and rows and rows[-1]["run"]==m.PRIOR_RUN and rows[-1]["digest"]==digest,"prior_release_not_current")
    require(all(r["phase"]=="published_verified" and r["release"]==m.VERSIONS[k] and r["deployment"]==b.e.TARGETS[k] for k,r in rows[-1]["journal"].items()),"prior_versions_mismatch")
    row=b.checkpoint_row("editor_attempt",initial,wanted,None)
    require(all(rows[-1]["journal"]["central"][k]==row[k] for k in ("project","deployment","metadata")),"prior_identity_mismatch")
    require(not any(x["run"]==store.run_key or x["candidate"]==store.candidate for x in rows),"previous_attempt_requires_reconciliation")
    require(not any(x.startswith(m.PREFIX) for x in text.splitlines()),"existing_clearance_requires_review")
    print("PRIOR_JOURNAL_CHAIN_VERIFIED",seq,digest,flush=True)
    print("CANDIDATE_DIGEST",row["candidate"],"baseline",row["baseline"],"units",len(wanted),flush=True)
    print("IDENTITY_DIGESTS",row["project"],row["deployment"],row["metadata"],flush=True)
    return digest
def main():
    require(sys.argv[1:]==["--observe"],"invalid_command")
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    ids={role:os.environ["ID_"+role.upper()].strip() for role in m.VERSIONS}
    i=a.inventory
    read=i.oauth("READ_TOKEN",i.SCOPES["PROD"])
    deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    calls=0
    def request(kind,method,url,body):
        nonlocal calls
        require(kind in ("project","deployment") and method=="GET" and body is None and url.startswith("https://script.googleapis.com/v1/projects/"+ids["central"]+"/") or kind=="project" and method=="GET" and body is None and url=="https://script.googleapis.com/v1/projects/"+ids["central"],"read_only_central")
        calls+=1
        return m.t.stage.http("GET",url,deploy if kind=="deployment" else read,None)
    adapter=a.GoogleAdapter("PROD",ids,request)
    snap=adapter.observe("central")
    wanted=b.materialize(snap,snap.published)
    store=j.live_journal(CANDIDATE,mode="PUBLISH")
    inspect(store,snap,wanted)
    print("FINAL_READ_ONLY_PREFLIGHT_COMPLETE",calls,"Apps Script GET calls; no clearance, no writes, no trigger/config verification",flush=True)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        code=getattr(exc,"code",None)
        print("FINAL_PREFLIGHT_STOPPED",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        sys.exit(1)
