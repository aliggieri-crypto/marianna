"""One-shot TEST-only diagnostic publication entrypoint. No PROD target.
The reviewed candidate plan and tested execution code are pinned separately.
No automatic retry of any mutation; recovery requires fresh observation.
"""
import json,os,runpy,subprocess,sys,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PLAN_COMMIT="765e64cf526c9386689479b6a6bb8ff0b9a7266c"
EXECUTOR="e6b32721ade485185ffb46bd5073235e01f6f62d"
FINGERPRINT="549d7cc23ca88bacabd72bb8461eb96cb397076d3e80cc951bf8de6ec7995189"
runner=runpy.run_path(str(ROOT/"tools/turni-remote-release-runner.py"))
r=runner["r"];require=r["require"]
def main():
    require(sys.argv[1:]==["--publish"] and os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_run")
    git=lambda *a:subprocess.check_output(["git",*a],cwd=ROOT,text=True).strip()
    require(git("diff",EXECUTOR,"HEAD","--","modules/turni","tools/turni-remote-release.py","tools/turni-remote-release-runner.py","tools/turni-remote-diagnostic.py","tools/test-release-materializer.py","tools/approval-test-scoped-release.py","tools/promotion-google-adapter.py","tools/promotion-stage-transport.py","tools/notification-maintenance.py","tools/notification-maintenance-transport.py")=="","tested_executor_changed")
    m=runpy.run_path(str(ROOT/"tools/test-release-materializer.py"))
    b=m["q"].b;a=b.a;i=a.inventory;boot=m["boot"]
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]);deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in r["ROLES"]}
    http=b.p.stage.http
    reader=a.GoogleAdapter("TEST",ids,b.p.stage.StageTransport(ids,project,project,deploy,write_gate=lambda *_:False))
    initial={role:reader.observe(role) for role in r["ROLES"]}
    backups={role:reader.read_version(role,r["BACKUPS"][role]) for role in r["ROLES"]}
    c=initial["central"]
    require(i.digest(c.published)==boot.WEB_DIGEST and i.digest(c.editor)==boot.NEXT_HEAD_DIGEST and i.digest(initial["staff"].published)==a.TEST_DIGESTS["staff"],"native_baseline_drift")
    require(all(initial[x].editor==initial[x].published for x in ("admin","personal")),"unexpected_editor_delta")
    meta=reader._identity("central");staff=reader._identity("staff")
    owner=str(meta.get("creator",{}).get("email","")).strip().lower()
    web,head=r["materialize"](c,owner,staff.get("parentId"))
    api=runner["Native"](reader,ids,project,deploy,initial,backups,web,lambda _:False,"0"*32,http)
    p=r["prepare"](initial,backups,api.versions(),web,head,PLAN_COMMIT)
    require(p["fingerprint"]==FINGERPRINT,"reviewed_plan_changed")
    existing=runpy.run_path(str(ROOT/"tools/approval-test-scoped-release.py"))
    doc,token=existing["docs_access"]()
    journal=runner["Journal"](doc,token,http,p)
    approval=journal.approval()
    require(approval["request"]==os.environ.get("RELEASE_REQUEST") and journal.read()==[],"wrong_or_consumed_clearance")
    print("REMOTE_PUBLICATION_BOUND exact reviewed plan; TEST central only",flush=True)
    result=runner["execute_bound"](reader,ids,project,deploy,initial,backups,web,head,p,journal,os.environ["MAINT_KEY"],http)
    print("REMOTE_PUBLICATION_COMPLETE",json.dumps(result,sort_keys=True),flush=True)
if __name__=="__main__":
    try:main()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        code=getattr(e,"code",None)
        print("REMOTE_PUBLICATION_STOP",reason,code if type(code) is int else "", "reconcile before any further mutation",flush=True)
        sys.exit(1)
