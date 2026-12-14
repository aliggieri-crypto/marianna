"""PROD signed status only. No pause, resume, deployment or data mutation."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import sys
import time
import unittest

here=Path(__file__).parent
q=runpy.run_path(str(here/"prod-maintenance-reconcile-attempt.py"))
e,r,b,m=q["e"],q["r"],q["b"],q["m"]
c=runpy.run_path(str(here/"notification-maintenance.py"))
t=runpy.run_path(str(here/"notification-maintenance-transport.py"))
require=r.require
PROTOCOL="MARIANNA_NOTIF_MAINT_PROD_V1"
ACTION="maintenanceNotificationsProdV1"
ENV="PROD"
VERSION=8

def url_for(target,script_id):
    did=target.get("deploymentId")
    require(type(did) is str and re.fullmatch(r"[A-Za-z0-9_-]+",did) and
            hashlib.sha256(did.encode()).hexdigest()==r.IDENTITY[1],"wrong_prod_deployment")
    cfg=target.get("deploymentConfig",{})
    require(cfg.get("scriptId")==script_id and cfg.get("versionNumber")==VERSION,"target_drift")
    apps=[x.get("webApp",{}) for x in target.get("entryPoints",[]) if x.get("entryPointType")=="WEB_APP"]
    url="https://script.google.com/macros/s/"+did+"/exec"
    require(len(apps)==1 and apps[0].get("url")==url,"unexpected_web_app_url")
    return url

def send_status(url,key,*,request=t["http"],clock=lambda:int(time.time()*1000),nonce=lambda:secrets.token_hex(16)):
    require(type(key) is str and re.fullmatch(r"[a-f0-9]{64}",key),"invalid_service_key")
    ts=clock(); n=nonce()
    require(type(n) is str and re.fullmatch(r"[a-f0-9]{32}",n),"invalid_nonce")
    msg={"action":ACTION,"protocol":PROTOCOL,"environment":ENV,"timestamp":ts,"nonce":n,"command":{"action":"status"}}
    mac=c["mac"]
    msg["signature"]=mac(key,[PROTOCOL,ENV,ts,n,"status","",""])
    body=json.dumps(msg,separators=(",",":")).encode()
    status,location,mime,data=request("POST",url,body)
    if status in (302,303):
        status,location,mime,data=request("GET",t["validate_redirect"](location),None)
    require(status==200 and mime=="application/json" and type(data) is bytes and len(data)<=t["MAX_RESPONSE"],"maintenance_http_unconfirmed")
    result=json.loads(data)
    require(type(result) is dict and set(result)=={"ok","protocol","environment","nonce","payload","signature"} and
            result["ok"] is True and result["protocol"]==PROTOCOL and result["environment"]==ENV and result["nonce"]==n,"invalid_response")
    payload=result["payload"]; sig=result["signature"]
    require(type(payload) is str and len(payload)<=2048 and type(sig) is str and
            hmac.compare_digest(sig,mac(key,[PROTOCOL,ENV,n,ts,payload])),"response_signature_invalid")
    return c["validate_status"](json.loads(payload))

def running(s):
    return s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not s["expired"] and not(s["active"] and s["active"]["stale"])

def verify_baseline(obs):
    current=obs.observe("central")
    native=obs.read_version("central",b.BASE)
    initial=b.e.Snapshot(current.project_fingerprint,current.deployment_fingerprint,b.BASE,native,native,current.deployment_metadata)
    wanted=b.materialize(initial,native)
    r.validate_pin(initial,wanted)
    require(b.classify(initial,wanted,current,VERSION)=="PUBLISHED_CANDIDATE","source_or_target_changed")
    require(obs.read_version("central",VERSION)==wanted,"candidate_native_mismatch")
    return current,obs._last["central"][1]

def main():
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REF")=="refs/heads/prod"
            and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna"
            and os.environ.get("GITHUB_WORKFLOW_REF")=="aliggieri-crypto/marianna/.github/workflows/marianna-prod-maintenance-signed-status.yml@refs/heads/prod","wrong_context")
    require(sys.argv[1:]==["--observe"],"invalid_command")
    require(e.checkout()==os.environ.get("REVIEWED_STATUS_SHA"),"wrong_checkout")
    key=os.environ.get("MAINT_KEY","")
    require(bool(re.fullmatch(r"[a-f0-9]{64}",key)),"missing_or_invalid_prod_secret")
    ids={role:os.environ["ID_"+role.upper()].strip() for role in m.VERSIONS}
    rd=e.refresh(os.environ,"READ_TOKEN",e.READ_SCOPE)
    dp=e.refresh(os.environ,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
    budget=r.Budget()
    transport=m.t.stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,
              request=r.guarded_http(ids,budget,e.h.once,readonly=True))
    obs=r.a.GoogleAdapter("PROD",ids,transport,sleep=time.sleep)
    before,target=verify_baseline(obs)
    state=send_status(url_for(target,ids["central"]),key)
    print("SIGNED_PROD_STATUS",state["state"],"expired",state["expired"],"stale",bool(state["active"] and state["active"]["stale"]),flush=True)
    require(running(state),"unexpected_maintenance_state")
    after,target_after=verify_baseline(obs)
    require(before==after and target==target_after,"source_or_target_changed")
    require(budget.count["script_write"]==0,"unexpected_write")
    print("SIGNED_PROD_STATUS_PASS: authenticated response, no pause/resume or data writes",flush=True)

class Tests(unittest.TestCase):
    key="a"*64
    def response(self,method,url,body):
        self.assertEqual(method,"POST")
        msg=json.loads(body); self.assertEqual(msg["command"],{"action":"status"})
        self.assertEqual(msg["environment"],ENV); self.assertEqual(msg["protocol"],PROTOCOL)
        self.assertEqual(msg["signature"],c["mac"](self.key,[PROTOCOL,ENV,msg["timestamp"],msg["nonce"],"status","",""]))
        payload=json.dumps({"state":"RUNNING_IDLE","request":None,"expires":None,"expired":False,"active":None,"quiescent":False})
        resp={"ok":True,"protocol":PROTOCOL,"environment":ENV,"nonce":msg["nonce"],"payload":payload,
              "signature":c["mac"](self.key,[PROTOCOL,ENV,msg["nonce"],msg["timestamp"],payload])}
        return 200,None,"application/json",json.dumps(resp).encode()
    def test_signed(self):
        self.assertTrue(running(send_status("fixture",self.key,request=self.response)))
    def test_bad_signature(self):
        def bad(*args):
            status,loc,mime,data=self.response(*args); x=json.loads(data); x["signature"]="0"*64
            return status,loc,mime,json.dumps(x).encode()
        with self.assertRaisesRegex(ValueError,"response_signature_invalid"):
            send_status("fixture",self.key,request=bad)
    def test_wrong_target(self):
        with self.assertRaisesRegex(ValueError,"wrong_prod_deployment"):
            url_for({"deploymentId":"not-prod"},"fixture")
    def test_redirect(self):
        saved=[]
        def redirect(method,url,body):
            if method=="POST":
                saved.append(self.response(method,url,body))
                return 302,"https://script.googleusercontent.com/macros/echo?user_content_key=synthetic&lib=synthetic","",b""
            self.assertEqual(method,"GET"); self.assertIsNone(body)
            return saved[0]
        self.assertTrue(running(send_status("fixture",self.key,request=redirect)))
    def test_invalid_key(self):
        with self.assertRaisesRegex(ValueError,"invalid_service_key"):
            send_status("fixture","bad",request=lambda *_:self.fail("unexpected request"))

if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    else:
        try:main()
        except Exception as exc:
            reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(exc)) else ""
            code=getattr(exc,"code",None)
            print("SIGNED_PROD_STATUS_STOPPED",type(exc).__name__,reason,code if type(code) is int and 400<=code<=599 else "",flush=True)
            sys.exit(1)
