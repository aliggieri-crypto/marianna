"""One-time TEST-only maintenance installation, split into checkpointed phases.
Use existing native 55/58 backups; never publish the unreviewed editor delta.
No trigger, secret, data, or PROD changes. Each mutation is attempted once.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.parse

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

p=load("bootstrap_plan","notification-maintenance-bootstrap-plan.py")
i=load("inventory","promotion-source-inventory.py")
t=load("bootstrap_http","promotion-stage-transport.py")
mt=load("maintenance_transport","notification-maintenance-transport.py")
require=p.require
BASE=55
BACKUP=58
HEAD_DIGEST="11c194bed0242dfc3fb21e0cc01f8848706297bdc96fa73d5cc5361a25e93206"
WEB_DIGEST="f73a4e10fd6660c798105165907c5886fb6dc303e47d6e76a06bd437ec9eee94"
NEXT_HEAD_DIGEST="7eeed067b8432730f79cf18a630432dcf0a29f64cb1ded0e52d2c3238d64bca1"
PHASES=("editor","version","head","publish")
REQUEST_FIELDS={"operation","candidate","approval","issued","expires","quiescent"}
def validate_request(r,now):
    require(type(r) is dict and set(r)==REQUEST_FIELDS and r["operation"]=="TEST_MAINTENANCE_BOOTSTRAP" and r["candidate"]==p.PATCH_REF,"invalid_bootstrap_request")
    require(type(r["approval"]) is str and re.fullmatch(r"[a-f0-9]{32}",r["approval"]) and r["quiescent"] is True,"missing_bootstrap_approval")
    require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=now<r["expires"] and 0<r["expires"]-r["issued"]<=1800,"bootstrap_request_expired")
    return r

def plan(api):
    published=api.version(BASE);original=api.version(BACKUP)
    require(p.digest(original)==HEAD_DIGEST,"native_editor_backup_changed")
    web,head=p.assemble(published,original)
    require(p.digest(web)==WEB_DIGEST and p.digest(head)==NEXT_HEAD_DIGEST,"bootstrap_candidate_drift")
    return original,web,head

def converge(read,old,wanted,*,sleep=time.sleep):
    for delay in (0,2,5,10,20):
        if delay:sleep(delay)
        try:actual=read()
        except ValueError as exc:
            if str(exc)=="deployment_read_disagreement":continue
            raise
        if actual==wanted:return
        require(actual==old,"unexpected_readback")
    raise ValueError("readback_not_confirmed")

def comparable_target(target):
    # Apps Script updates updateTime when the pointer is changed. Verify the
    # stable contract (identity, complete configuration and entry points).
    return {k:copy.deepcopy(target.get(k)) for k in ("deploymentId","deploymentConfig","entryPoints")}

def execute(api,phase,version,*,permit,sleep=time.sleep):
    require(phase in PHASES and callable(permit),"invalid_phase")
    require(permit() is True,"bootstrap_clearance_not_current")
    original,web,head=plan(api)
    target=api.target()
    require(target["deploymentConfig"]["versionNumber"]==BASE,"active_baseline_changed")
    current=api.editor()
    if phase in ("editor","version"):
        require(version is None,"unexpected_candidate_version")
    else:
        require(type(version) is int and version>BACKUP and api.version(version)==web,"candidate_version_unverified")
    expected={"editor":original,"version":web,"head":web,"publish":head}[phase]
    require(current==expected,"editor_state_changed")
    require(api.target()==target,"deployment_changed_before_mutation")
    require(permit() is True,"bootstrap_clearance_not_current")
    if phase=="editor":
        api.put_editor(web)
        converge(api.editor,original,web,sleep=sleep)
    elif phase=="version":
        version=api.create_version()
        require(type(version) is int and version>BACKUP and api.version(version)==web,"candidate_version_unverified")
    elif phase=="head":
        api.put_editor(head)
        converge(api.editor,web,head,sleep=sleep)
    else:
        wanted=copy.deepcopy(target);wanted["deploymentConfig"]["versionNumber"]=version
        api.publish(target,version)
        converge(lambda:comparable_target(api.target()),comparable_target(target),comparable_target(wanted),sleep=sleep)
        require(api.version(version)==web and api.editor()==head,"final_bootstrap_readback_failed")
        require(api.version(BASE)==api.baseline and api.version(BACKUP)==original,"native_backup_changed")
        print("TEST_BOOTSTRAP_COMPLETE; handler unchanged, key configuration and live trigger check still required.",flush=True)
    if phase!="publish":require(api.target()==target,"unexpected_deployment_change")
    print("TEST phase verified:",phase,"candidate version",version if version else "not_created",flush=True)
    return version

class Api:
    def __init__(self,sid,project,deploy,*,http=t.http):
        require(type(sid) is str and re.fullmatch(r"[A-Za-z0-9_-]+",sid),"invalid_test_id")
        self.sid,self.project,self.deploy,self.http=sid,project,deploy,http
        self.base="https://script.googleapis.com/v1/projects/"+sid
        meta=self.get("")
        title,_,_=i.SPECS["TEST"]["central"]
        require(meta.get("scriptId")==sid and meta.get("title","").strip().casefold().replace("–","-").replace("—","-")==title,"wrong_test_project")
        self.baseline=self.version(BASE)
        require(p.digest(self.baseline)==p.BASE_DIGEST,"published_baseline_mismatch")
    def get(self,suffix,deploy=False):
        return self.http("GET",self.base+suffix,self.deploy if deploy else self.project,None)
    def target(self):
        found=[];seen=set();page=""
        for _ in range(100):
            doc=self.get("/deployments"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else ""),True)
            for d in doc.get("deployments",[]):
                require(d.get("deploymentConfig",{}).get("scriptId")==self.sid,"deployment_identity_mismatch")
                if type(d["deploymentConfig"].get("versionNumber")) is int and d["deploymentConfig"]["versionNumber"]>0 and any(e.get("entryPointType")=="WEB_APP" for e in d.get("entryPoints",[])):found.append(d)
            page=doc.get("nextPageToken","")
            if not page:break
            require(page not in seen,"pagination_cycle");seen.add(page)
        else:raise ValueError("pagination_limit")
        require(len(found)==1,"deployment_ambiguity")
        d=found[0];mt.verified_url(d,self.sid,d["deploymentConfig"]["versionNumber"])
        require(self.get("/deployments/"+d["deploymentId"],True)==d,"deployment_read_disagreement")
        return d
    def version(self,v):
        require(type(v) is int and v>0,"invalid_version")
        return i.source_map(self.get("/content?versionNumber="+str(v)),self.sid)
    def editor(self):
        return i.source_map(self.get("/content"),self.sid)
    def put_editor(self,source):
        require(p.digest(source) in (WEB_DIGEST,NEXT_HEAD_DIGEST),"unapproved_editor_content")
        body={"files":[{"name":n,"type":k,"source":s} for (n,k),s in sorted(source.items())]}
        r=self.http("PUT",self.base+"/content",self.project,body)
        require(i.source_map(r,self.sid)==source,"editor_response_mismatch")
    def create_version(self):
        r=self.http("POST",self.base+"/versions",self.project,{"description":"Marianna TEST reviewed notification maintenance candidate"})
        require(r.get("scriptId")==self.sid,"version_identity_mismatch")
        return r.get("versionNumber")
    def publish(self,target,v):
        mt.verified_url(target,self.sid,BASE)
        cfg=copy.deepcopy(target["deploymentConfig"])
        require(set(cfg)<={"scriptId","versionNumber","manifestFileName","description"},"unexpected_deployment_config")
        cfg["versionNumber"]=v
        r=self.http("PUT",self.base+"/deployments/"+target["deploymentId"],self.deploy,{"deploymentConfig":cfg})
        require(r.get("deploymentId")==target["deploymentId"] and r.get("deploymentConfig")==cfg,"deployment_response_mismatch")

def paths():
    root=Path(os.environ["RUNNER_TEMP"])/"notification-bootstrap"
    root.mkdir(exist_ok=True)
    return root,root/"candidate-version.json"
def read_request():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    return validate_request(json.loads(Path("tools/notification-maintenance-bootstrap-request.json").read_text()),int(time.time()))
def record(phase,version,req):
    return {"phase":phase,"candidate":p.PATCH_REF,"base":BASE,"backup":BACKUP,"version":version,"approval":req["approval"],"run":os.environ["GITHUB_RUN_ID"]}
def main():
    require(len(sys.argv)==3 and sys.argv[1] in ("checkpoint","execute") and sys.argv[2] in PHASES,"invalid_command")
    command,phase=sys.argv[1:];req=read_request()
    root,versionfile=paths()
    version=json.loads(versionfile.read_text()) if versionfile.exists() else None
    require(version is None or (type(version) is int and version>BACKUP),"invalid_candidate_version_file")
    mark=root/(phase+".json")
    expected=record(phase,version,req)
    if command=="checkpoint":
        require(not mark.exists(),"checkpoint_already_exists")
        require((version is None)==(phase in ("editor","version")),"wrong_checkpoint_version")
        mark.write_text(json.dumps(expected,sort_keys=True))
        print("Prepared non-sensitive write-ahead checkpoint",phase,flush=True)
        return
    require(mark.exists() and json.loads(mark.read_text())==expected,"missing_or_changed_checkpoint")
    # Workflow uploads the technical checkpoint before invoking this command.
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"])
    deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    api=Api(os.environ["ID_CENTRAL"].strip(),project,deploy)
    result=execute(api,phase,version,permit=lambda:read_request()==req and json.loads(mark.read_text())==expected)
    if phase=="version":
        require(not versionfile.exists(),"candidate_version_already_recorded")
        versionfile.write_text(json.dumps(result))

if __name__=="__main__":
    try:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        code=getattr(exc,"code",None)
        print("TEST bootstrap stopped; reconcile before retry:",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        sys.exit(1)
