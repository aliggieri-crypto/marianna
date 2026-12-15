"""Read-only approval hotfix PROD review. Exact native backups and reviewed history.
No editor/version/deployment write, no notification pause/resume, no archive write.
"""
import json,os,re,sys,subprocess
from pathlib import Path
import runpy
b=runpy.run_path(str(Path(__file__).with_name("prod-release-bound-transport.py")))
s=runpy.run_path(str(Path(__file__).with_name("prod-maintenance-signed-status.py")))
a=b["a"];i=b["i"];c=b["c"];q=b["q"];e=s["e"];require=b["require"]
PIN="ab90509bf25a0710beb36144d97410a10fa4b7ed"
REF="9589f37b6990cd649cdd20a173b5f44bf6875485"
ORDER=("central","admin","personal","staff")
def git(ref,path):
    return subprocess.check_output(["git","show",ref+":"+path]).decode("utf-8")
def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna","wrong_context")
    require(e.checkout()==os.environ["REVIEWED_PREFLIGHT_SHA"],"wrong_checkout")
    ids={r:os.environ["ID_"+r.upper()].strip() for r in ORDER}
    budget=b["budget_module"].Budget(2,readonly=True)
    rd=e.refresh(os.environ,"READ_TOKEN",e.READ_SCOPE)
    dp=e.refresh(os.environ,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
    transport=b["p"].stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,request=budget.script(e.h.once))
    obs=c.optimized_adapter(a.GoogleAdapter)("PROD",ids,transport)
    doc=os.environ["JOURNAL_DOC_ID"].strip()
    read=budget.docs(e.h.docs_transport(doc,e.service_token(os.environ),http=e.h.once))
    store=b["j"].Journal(doc,q.INSTALL_RUN,q.r.CANDIDATE,read,mode="PUBLISH")
    _,_,history=store.observe()
    prior=b["verify_prior"](history,doc,read)
    require(not any(l.startswith((b["APPROVAL"],"MARIANNA_PROD_INCREMENTAL_LAUNCH_V1 ")) for l in history.splitlines()),"active_clearance_exists")
    initial={r:obs.observe(r) for r in ORDER}
    require(all(v.version==i.VERSIONS[r] and v.editor==v.published and obs.read_version(r,v.version)==v.published for r,v in initial.items()),"baseline_or_backup_drift")
    central=initial["central"]
    require(i.source_digest(central.published)==i.GUARD_DIGEST and (central.project_fingerprint,central.deployment_fingerprint,b["metadata_digest"](central.deployment_metadata))==i.GUARD_IDENTITY,"guard_baseline_changed")
    updated={r:dict(v.published) for r,v in initial.items()}
    approved={}
    # The previously tested builder and templates are extracted from a pinned commit.
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        root=Path(td)
        for path in ("tools/approval-hotfix-candidate.cjs","backend/Admin.html","backend/PonteMarianna.html"):
            dst=root/path;dst.parent.mkdir(parents=True,exist_ok=True);dst.write_bytes(git(PIN,path).encode())
        for role,name,fn,template in (("admin","Admin","patchAdmin","backend/Admin.html"),("personal","PonteMarianna","patchPersonal","backend/PonteMarianna.html")):
            key=(name,"HTML")
            historical=git(REF,"promotion-candidate/"+role+"/"+name+".html")
            current=initial[role].published[key]
            require(a.inventory.norm(historical)==a.inventory.norm(current),"reviewed_client_drift")
            js="""const fs=require('node:fs'),vm=require('node:vm'),C=require('./tools/approval-hotfix-candidate.cjs');const x=JSON.parse(fs.readFileSync(0,'utf8'));const t=fs.readFileSync(x.template,'utf8');const y=C[x.fn](x.current,t),ref=C[x.fn](x.historical,t);if(y===x.current||y.replace(/\\r\\n/g,'\\n').trimEnd()!==ref.replace(/\\r\\n/g,'\\n').trimEnd())throw Error('patch mismatch');for(const [,z] of y.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi))new vm.Script(z);process.stdout.write(y);"""
            p=subprocess.run(["node","-e",js],cwd=root,input=json.dumps(dict(current=current,historical=historical,fn=fn,template=template)),text=True,capture_output=True,timeout=30)
            require(p.returncode==0 and p.stdout!=current,"candidate_build_failed")
            updated[role][key]=p.stdout;approved[role]={key}
    c.validate_scope(initial,updated,approved,ORDER,prior,metadata_digest=b["metadata_digest"])
    state=budget.call("signed_status",s["send_status"],s["url_for"](obs._last["central"][1],ids["central"]),os.environ["MAINT_KEY"])
    print("APPROVAL_PROD_SIGNED_STATE",state["state"],"stale",bool(state["active"] and state["active"]["stale"]),flush=True)
    require(i.running(state),"maintenance_not_ready")
    _,_,after=store.observe();require(after==history,"private_record_changed")
    binding=i.build_binding(PIN,{"request":"0"*32,"expires":0},initial,updated,approved,ORDER,b["metadata_digest"])
    print("APPROVAL_PROD_BASELINE",json.dumps({k:v.version for k,v in initial.items()},sort_keys=True),flush=True)
    print("APPROVAL_PROD_BINDING",json.dumps(binding,sort_keys=True,separators=(",",":")),flush=True)
    print("APPROVAL_PROD_HTML_HASHES",json.dumps({r:a.inventory.hashtext(updated[r][next(iter(approved[r]))]) for r in approved},sort_keys=True),flush=True)
    require(not any(budget.count[k] for k in ("script_write","docs_write","signed_write")),"unexpected_write")
    print("APPROVAL_PROD_PREFLIGHT_OK",budget.count,flush=True)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(exc)) else type(exc).__name__
        print("APPROVAL_PROD_PREFLIGHT_STOP",reason,flush=True);sys.exit(1)
