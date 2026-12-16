"""One-shot TEST pointer-only entrypoint bound to the reviewed candidate.
No editor or version writes, no automatic replay. On failure, a separately
observed recovery state is required before any rollback/resume.
"""
import json,os,re,runpy,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PIN="03bbee91bc727410e8265cbc6f4951c83e2ac140"
FINGERPRINT="13b8336ff5ac1e7b320c3e83a17df6d1c6fd71a82e4484449b5a77d2d43141c0"
runner=runpy.run_path(str(ROOT/"tools/turni-remote-pointer-runner.py"))
m=runner["m"];require=m["require"]
def main():
    require(sys.argv[1:]==["--publish"] and os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_run")
    git=lambda *a:subprocess.check_output(["git",*a],cwd=ROOT,text=True).strip()
    require(git("diff",PIN,"HEAD","--","modules/turni","tools",":(exclude)tools/turni-remote-pointer-live.py")=="","tested_executor_changed")
    reader,ids,deploy,initial,backups,web,head,p,http=runner["load_baseline"](PIN)
    require(p["fingerprint"]==FINGERPRINT,"reviewed_pointer_plan_changed")
    existing=runpy.run_path(str(ROOT/"tools/approval-test-scoped-release.py"))
    doc,token=existing["docs_access"]()
    journal=runner["Journal"](doc,token,http,p)
    a=journal.approval()
    require(a["request"]==os.environ.get("RELEASE_REQUEST") and journal.read()==[],"wrong_or_consumed_clearance")
    print("POINTER_PUBLICATION_BOUND reviewed plan; central TEST 59 to 61 only",flush=True)
    result=runner["execute_bound"](reader,ids,deploy,initial,backups,web,head,p,http,journal,os.environ["MAINT_KEY"])
    print("POINTER_PUBLICATION_COMPLETE",json.dumps(result,sort_keys=True),flush=True)
if __name__=="__main__":
    try:main()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        print("POINTER_PUBLICATION_STOP",reason,getattr(e,"code","") if isinstance(getattr(e,"code",None),int) else "", "reconcile before any further mutation",flush=True)
        sys.exit(1)
