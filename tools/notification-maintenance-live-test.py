"""One explicitly authorized TEST pause/drain/resume rehearsal. No deployment.
Each mutating command is sent once, after its checkpoint was uploaded by CI.
On uncertainty stop; never retry or automatically resume.
"""
import json
import os
from pathlib import Path
import re
import runpy
import sys
import time

b=runpy.run_path(str(Path(__file__).with_name("notification-maintenance-bootstrap.py")))
c=runpy.run_path(str(Path(__file__).with_name("notification-maintenance.py")))
require=b["require"]
now=lambda:int(time.time()*1000)

def request():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    r=json.loads(Path("tools/notification-maintenance-live-test-request.json").read_text())
    require(type(r) is dict and set(r)=={"operation","request","issued","expires"} and r["operation"]=="TEST_PAUSE_RESUME_REHEARSAL","invalid_request")
    require(type(r["request"]) is str and re.fullmatch(r"[a-f0-9]{32}",r["request"]),"invalid_request")
    require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=now()<r["expires"] and 0<r["expires"]-r["issued"]<=30*60*1000,"expired_request")
    return r

def running(s):
    return s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not s["expired"] and not(s["active"] and s["active"]["stale"])

def paused(s,r):
    require(s["request"]==r["request"] and s["expires"]==r["expires"] and not s["expired"] and now()<r["expires"],"pause_ownership_unconfirmed")
    require(not(s["active"] and s["active"]["stale"]),"uncertain_active_execution")
    return s["quiescent"]

def verified():
    i=b["i"]
    api=b["Api"](os.environ["ID_CENTRAL"].strip(),i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]),i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE))
    _,web,head=b["plan"](api)
    target=api.target()
    require(target["deploymentConfig"]["versionNumber"]==59 and api.version(59)==web and api.editor()==head,"unexpected_source_state")
    def check():
        require(api.target()==target and api.editor()==head,"source_or_target_changed")
    return c["Controller"](os.environ["MAINT_KEY"],b["mt"].Transport(target,api.sid,59)),check

def main():
    require(len(sys.argv)==2 and sys.argv[1] in ("prepare","pause","prepare-resume","resume"),"invalid_phase")
    phase=sys.argv[1];r=request()
    root=Path(os.environ["RUNNER_TEMP"])/"maintenance-live-test";root.mkdir(exist_ok=True)
    def mark(name):
        return {"run":os.environ["GITHUB_RUN_ID"],"phase":name,"request":r["request"],"expires":r["expires"],"version":59}
    def path(name):return root/(name+".json")
    def save(name):
        require(not path(name).exists(),"checkpoint_already_exists")
        path(name).write_text(json.dumps(mark(name),sort_keys=True))
    def confirm(name):
        require(path(name).exists() and json.loads(path(name).read_text())==mark(name),"checkpoint_missing_or_changed")
    ctl,check=verified()
    if phase=="prepare":
        require(running(ctl.status()),"not_running_before_test")
        require(r["expires"]-now()>5*60*1000,"insufficient_window")
        check();save("pause-attempt")
        print("TEST_READY_RUNNING; checkpoint prepared",flush=True)
    elif phase=="pause":
        confirm("pause-attempt")
        require(running(ctl.status()),"not_running_before_pause")
        check();require(request()==r,"request_changed")
        s=ctl.pause(r["request"],r["expires"])
        print("TEST_PAUSE_RESPONSE",s["state"],flush=True)
        for i in range(21):
            if paused(s,r):break
            require(i<20,"drain_timeout")
            time.sleep(3);s=ctl.status()
        print("TEST_QUIESCENT_VERIFIED",flush=True)
        # Observe a full one-minute trigger interval, not a virtual clock.
        start=time.monotonic()
        for delay in (35,35):
            time.sleep(delay)
            require(paused(ctl.status(),r),"quiescence_lost")
        print("TEST_PAUSED_HOLD_SECONDS",int(time.monotonic()-start),flush=True)
        check();save("paused-verified")
    elif phase=="prepare-resume":
        confirm("paused-verified")
        require(paused(ctl.status(),r),"not_quiescent_before_resume")
        check();save("resume-attempt")
        print("TEST_RESUME_READY",flush=True)
    else:
        confirm("resume-attempt")
        require(paused(ctl.status(),r),"not_quiescent_before_resume")
        check();require(request()==r,"request_changed")
        s=ctl.resume(r["request"])
        require(running(s),"resume_unconfirmed")
        print("TEST_RESUME_RESPONSE",s["state"],flush=True)
        s=ctl.status();require(running(s),"running_readback_unconfirmed")
        check();save("resumed-verified")
        print("TEST_PAUSE_RESUME_PASS",s["state"],"no deployment or direct data write",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as e:
        code=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else ""
        print("TEST_REHEARSAL_STOPPED",type(e).__name__,code,"reconcile before any retry",flush=True)
        sys.exit(1)
