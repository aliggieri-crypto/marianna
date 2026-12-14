"""Protected Google entrypoint, staged in DEV; live workflow not installed.
No live workflow or clearance is created here. Existing secret names only.
"""
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

q=load("entry_recovery","prod-maintenance-recovery-binding.py")
r,j=q.r,q.j
h=load("entry_http","prod-maintenance-single-http.py")
require=r.require
ROOT=Path(__file__).resolve().parents[1]
# Candidate prepared in DEV only. The PROD workflow, private launch and
# independent operation clearance are not installed/issued by this change.
LIVE_ENABLED=True
LAUNCH_PREFIX="MARIANNA_PROD_MAINTENANCE_LAUNCH_V1 "
READ_SCOPE="https://www.googleapis.com/auth/script.projects.readonly"
WRITE_SCOPE="https://www.googleapis.com/auth/script.projects"
DEPLOY_SCOPE="https://www.googleapis.com/auth/script.deployments"
DOCS_SCOPE="https://www.googleapis.com/auth/documents"
TOKEN_URL="https://oauth2.googleapis.com/token"
SERVICE="marianna-release@marianna-automazione-dev.iam.gserviceaccount.com"

def checkout():
    sha=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    dirty=subprocess.check_output(["git","status","--porcelain","--untracked-files=no"],cwd=ROOT,text=True)
    require(not dirty,"dirty_checkout")
    return sha

def context(env,args,*,enabled,head):
    require(enabled is True,"live_entrypoint_disabled")
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("GITHUB_REF")=="refs/heads/prod"
            and env.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    require(env.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna","wrong_repository")
    require(env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_WORKFLOW_REF")=="aliggieri-crypto/marianna/.github/workflows/marianna-prod-maintenance-install.yml@refs/heads/prod","wrong_workflow")
    require(len(args)==2 and args[0] in ("install","recover") and re.fullmatch(r"[a-f0-9]{32}",args[1]),"invalid_command")
    executor=env.get("REVIEWED_EXECUTOR_SHA","")
    require(re.fullmatch(r"[a-f0-9]{40}",executor) and head()==executor,"executor_pin_mismatch")
    run=env.get("GITHUB_RUN_ID","")
    require(re.fullmatch(r"[1-9][0-9]*",run),"invalid_run")
    return args[0],args[1],executor,run+"-1"

def token_post(form,*,opener=None):
    req=urllib.request.Request(TOKEN_URL,method="POST",
        headers={"Content-Type":"application/x-www-form-urlencoded"},
        data=urllib.parse.urlencode(form).encode())
    transport=opener if opener is not None else urllib.request.build_opener(h.NoRedirect())
    with transport.open(req,timeout=25) as res:
        require(res.geturl()==TOKEN_URL,"token_redirect")
        obj=json.load(res)
    require(type(obj) is dict and obj.get("token_type","").lower()=="bearer","invalid_token_response")
    value=obj.get("access_token")
    require(type(value) is str and value and not any(c.isspace() for c in value),"invalid_token")
    return obj

def refresh(env,key,scope,*,post=token_post):
    obj=post({"client_id":env["CLIENT_ID"],"client_secret":env["CLIENT_SECRET"],
              "refresh_token":env[key],"grant_type":"refresh_token","scope":scope})
    granted=set(obj.get("scope","").split())
    require(granted=={scope},"scope_mismatch")
    return obj["access_token"]

def service_token(env,*,post=token_post,clock=time.time,signer=None):
    cfg=json.loads(env["JOURNAL_CREDENTIALS"])
    require(cfg.get("type")=="service_account" and cfg.get("client_email")==SERVICE and cfg.get("token_uri")==TOKEN_URL,"invalid_service_identity")
    def b64(data):return base64.urlsafe_b64encode(data).rstrip(b"=")
    now=int(clock())
    claims={"iss":SERVICE,"scope":DOCS_SCOPE,"aud":TOKEN_URL,"iat":now,"exp":now+600}
    data=b".".join(b64(j.canonical(x).encode()) for x in ({"alg":"RS256","typ":"JWT"},claims))
    if signer is None:
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8") as key:
            key.write(cfg["private_key"]);key.flush()
            signature=subprocess.run(["openssl","dgst","-sha256","-sign",key.name],input=data,
                stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True).stdout
    else:signature=signer(cfg["private_key"],data)
    obj=post({"grant_type":"urn:ietf:params:oauth:grant-type:jwt-bearer",
              "assertion":(data+b"."+b64(signature)).decode("ascii")})
    require("scope" not in obj or set(obj["scope"].split())=={DOCS_SCOPE},"journal_scope_mismatch")
    return obj["access_token"]

def private_launch(text,operation,request,executor,now):
    rows=[json.loads(line[len(LAUNCH_PREFIX):]) for line in text.splitlines() if line.startswith(LAUNCH_PREFIX)]
    matching=[x for x in rows if x.get("request")==request]
    require(len(matching)==1,"missing_or_ambiguous_launch")
    x=matching[0]
    expected={"operation":operation,"request":request,"executor":executor,"candidate":r.CANDIDATE,"result":r.RESULT}
    require(set(x)==set(expected)|{"issued","expires"} and all(x[k]==v for k,v in expected.items()),"launch_scope_mismatch")
    require(type(x["issued"]) is int and type(x["expires"]) is int and x["issued"]<=now<x["expires"] and 0<x["expires"]-x["issued"]<=1800,"launch_expired")
    prefix=r.m.PREFIX if operation=="install" else q.PREFIX
    approvals=[json.loads(line[len(prefix):]) for line in text.splitlines() if line.startswith(prefix)]
    require(len(approvals)==1 and approvals[0].get("request")==request and approvals[0].get("candidate")==r.CANDIDATE and approvals[0].get("result")==r.RESULT,"missing_operation_clearance")
    require(type(approvals[0].get("expires")) is int and now<approvals[0]["expires"]<=x["expires"],"clearance_outside_launch")
    # Full binding, evidence, identities and history are independently checked
    # by the operation-specific runner before the first mutation.
    return x

def execute(env,args,*,enabled,head=checkout,refresh_fn=refresh,service_fn=service_token,
            http=h.once,clock=time.time,budget=None,install_fn=r.install_reviewed,recover_fn=q.recover_reviewed):
    op,request,executor,run=context(env,args,enabled=enabled,head=head)
    ids={role:env["ID_"+role.upper()].strip() for role in r.m.VERSIONS}
    require(len(set(ids.values()))==4 and all(re.fullmatch(r"[A-Za-z0-9_-]+",v) for v in ids.values()),"invalid_projects")
    doc_id=env["JOURNAL_DOC_ID"].strip()
    require(re.fullmatch(r"[A-Za-z0-9_-]+",doc_id),"invalid_document")
    mode="PUBLISH" if op=="install" else "RECOVERY"
    doc_token=service_fn(env)
    doc=h.docs_transport(doc_id,doc_token,http=http)
    store=j.Journal(doc_id,run,r.CANDIDATE,doc,mode=mode)
    _,_,text=store.observe()
    launch=private_launch(text,op,request,executor,int(clock()))
    # Do not acquire project write token until private launch and matching
    # operation clearance exist. No mutation at this point.
    tokens=(refresh_fn(env,"READ_TOKEN",READ_SCOPE),refresh_fn(env,"WRITE_TOKEN",WRITE_SCOPE),
            refresh_fn(env,"DEPLOY_TOKEN",DEPLOY_SCOPE))
    def alive():
        require(int(clock())<launch["expires"],"launch_expired")
    def guarded(method,url,token,body):
        alive()
        return http(method,url,token,body)
    def guarded_doc(method,body):
        alive()
        result=doc(method,body)
        if method=="GET":
            text="".join(el.get("textRun",{}).get("content","") for item in result["body"]["content"] for el in item.get("paragraph",{}).get("elements",[]))
            require(private_launch(text,op,request,executor,int(clock()))==launch,"launch_changed")
        return result
    store.request=guarded_doc
    budget=r.Budget() if budget is None else budget
    fn=install_fn if op=="install" else recover_fn
    return fn(ids,tokens,store,request,http=guarded,budget=budget,clock=clock)

def main():
    try:
        result=execute(os.environ,sys.argv[1:],enabled=LIVE_ENABLED)
        print("MAINTENANCE_VERIFIED",result,flush=True)
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
        code=getattr(exc,"code",None)
        print("MAINTENANCE_STOPPED",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
        return 1
    return 0
if __name__=="__main__":sys.exit(main())
