"""Single authorized PROD notification-control rehearsal; no deployment/data edits.
Private CAS checkpoints; never replay an uncertain command.
"""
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

s=runpy.run_path(str(Path(__file__).with_name("prod-maintenance-signed-status.py")))
e,r,b,m,c,t=s["e"],s["r"],s["b"],s["m"],s["c"],s["t"]
j=r.j
require=r.require
PROTOCOL=s["PROTOCOL"]
ACTION=s["ACTION"]
ENV=s["ENV"]
VERSION=8
APPROVAL="MARIANNA_PROD_NOTIF_REHEARSAL_V1 "
CHECKPOINT="MARIANNA_PROD_NOTIF_REHEARSAL_CHECKPOINT_V1 "
INSTALL_DIGEST="34fc949d8ba860a344f153383e7b47407bb08b4623555244d060881ca797e24a"
now=lambda:int(time.time()*1000)

def parse_request(raw,clock=now,inspect=False):
    def pairs(items):
        out={}
        for k,v in items:
            require(k not in out,"duplicate_field")
            out[k]=v
        return out
    req=json.loads(raw,object_pairs_hook=pairs)
    require(type(req) is dict and set(req)=={"operation","request","issued","expires"} and req["operation"]=="PROD_NOTIF_PAUSE_RESUME_REHEARSAL","invalid_request")
    require(type(req["request"]) is str and re.fullmatch(r"[a-f0-9]{32}",req["request"]),"invalid_request")
    require(type(req["issued"]) is int and type(req["expires"]) is int and req["issued"]<=clock() and 0<req["expires"]-req["issued"]<=20*60*1000,"invalid_window")
    require(inspect or clock()<req["expires"],"expired_request")
    return req

class Controller:
    def __init__(self,url,key,*,http=t["http"],clock=now,nonce=lambda:secrets.token_hex(16)):
        require(type(key) is str and re.fullmatch(r"[a-f0-9]{64}",key),"invalid_service_key")
        self.url,self.key,self.http,self.clock,self.nonce=url,key,http,clock,nonce
        self.last=0
    def call(self,action,request=None,expires=None):
        require(action in ("status","pause","resume"),"invalid_action")
        cmd={"action":action}
        if action!="status":
            require(type(request) is str and re.fullmatch(r"[a-f0-9]{32}",request),"invalid_request")
            cmd["id"]=request
        if action=="pause":
            require(type(expires) is int and self.clock()<expires<=self.clock()+30*60*1000,"invalid_expiry")
            cmd["expires"]=expires
        ts=max(self.clock(),self.last+1);self.last=ts
        n=self.nonce()
        require(type(n) is str and re.fullmatch(r"[a-f0-9]{32}",n),"invalid_nonce")
        mac=c["mac"]
        msg={"action":ACTION,"protocol":PROTOCOL,"environment":ENV,"timestamp":ts,"nonce":n,"command":cmd}
        msg["signature"]=mac(self.key,[PROTOCOL,ENV,ts,n,action,request or "",expires or ""])
        status,location,mime,data=self.http("POST",self.url,json.dumps(msg,separators=(",",":")).encode())
        if status in (302,303):
            status,location,mime,data=self.http("GET",t["validate_redirect"](location),None)
        require(status==200 and mime=="application/json" and type(data) is bytes and len(data)<=t["MAX_RESPONSE"],"maintenance_http_unconfirmed")
        result=json.loads(data)
        require(type(result) is dict and set(result)=={"ok","protocol","environment","nonce","payload","signature"} and result["ok"] is True and result["protocol"]==PROTOCOL and result["environment"]==ENV and result["nonce"]==n,"invalid_response")
        payload,sig=result["payload"],result["signature"]
        require(type(payload) is str and len(payload)<=2048 and type(sig) is str and hmac.compare_digest(sig,mac(self.key,[PROTOCOL,ENV,n,ts,payload])),"response_signature_invalid")
        return c["validate_status"](json.loads(payload))
    def status(self):return self.call("status")
    def pause(self,req):return self.call("pause",req["request"],req["expires"])
    def resume(self,req):return self.call("resume",req["request"])

def history(text,doc_id,transport):
    s["q"]["verify_history"](text,doc_id,transport)
    require(not any(line.startswith(("MARIANNA_PROD_MAINTENANCE_CLEARANCE_V1 ","MARIANNA_PROD_MAINTENANCE_LAUNCH_V1 ")) for line in text.splitlines()),"install_clearance_still_active")

class Record:
    def __init__(self,store,req,executor,run):
        self.store,self.req,self.run=store,req,run
        self.phases=[]
        self.failed=False
        _,_,text=store.observe()
        history(text,store.doc_id,store.request)
        approvals=[json.loads(line[len(APPROVAL):]) for line in text.splitlines() if line.startswith(APPROVAL)]
        expected={**req,"executor":executor,"version":VERSION,"install_digest":INSTALL_DIGEST,"authorization":"owner_confirmed"}
        require(len(approvals)==1 and approvals[0]==expected,"private_approval_missing")
        require(not any(line.startswith(CHECKPOINT) and json.loads(line[len(CHECKPOINT):]).get("request")==req["request"] for line in text.splitlines()),"previous_attempt_requires_reconciliation")
        self.original=m.nonempty(text)
    def read(self):
        require(not self.failed,"record_failed")
        rev,end,text=self.store.observe()
        require(m.nonempty(text)==self.original+self.phases,"private_record_changed")
        return rev,end
    def add(self,phase):
        allowed={"pause_attempt","paused_verified","resume_attempt","resumed_verified","reconciled_running","reconciled_resume_attempt","reconciled_resumed"}
        require(phase in allowed and not any(json.loads(x[len(CHECKPOINT):])["phase"]==phase for x in self.phases),"invalid_checkpoint")
        try:
            rev,end=self.read()
            row={"request":self.req["request"],"run":self.run,"phase":phase,"version":VERSION}
            marker=CHECKPOINT+j.canonical(row)
            self.store.request("POST",{"writeControl":{"requiredRevisionId":rev},"requests":[{"insertText":{"location":{"index":end},"text":"\n"+marker+"\n"}}]})
            self.phases.append(marker)
            self.read()
        except Exception:
            self.failed=True
            raise

def owned(state,req):
    return state["request"]==req["request"] and state["expires"]==req["expires"] and not(state["active"] and state["active"]["stale"])

def rehearse(ctl,req,record,verify,*,sleep=time.sleep,clock=now,mono=time.monotonic):
    pause_sent=False
    resume_sent=False
    try:
        verify()
        require(s["running"](ctl.status()),"not_running_before_test")
        require(req["expires"]-clock()>5*60*1000,"insufficient_window")
        record.add("pause_attempt")
        require(s["running"](ctl.status()) and clock()<req["expires"],"not_running_before_pause")
        pause_sent=True
        state=ctl.pause(req)
        for i in range(21):
            require(owned(state,req) and not state["expired"] and clock()<req["expires"],"pause_ownership_unconfirmed")
            if state["quiescent"]:break
            require(i<20,"drain_timeout")
            sleep(3);state=ctl.status()
        record.add("paused_verified")
        print("PROD_QUIESCENT_VERIFIED",flush=True)
        started=mono()
        for delay in (35,35):
            sleep(delay)
            state=ctl.status()
            require(owned(state,req) and state["quiescent"] and not state["expired"],"quiescence_lost")
        hold=int(mono()-started)
        require(hold>=70,"hold_too_short")
        print("PROD_PAUSED_HOLD_SECONDS",hold,flush=True)
        verify()
        record.add("resume_attempt")
        state=ctl.status()
        require(owned(state,req) and state["quiescent"] and clock()<req["expires"],"resume_ownership_unconfirmed")
        resume_sent=True
        state=ctl.resume(req)
        require(s["running"](state) and s["running"](ctl.status()),"resume_unconfirmed")
        verify()
        record.add("resumed_verified")
        print("PROD_PAUSE_RESUME_PASS",state["state"],"no deployment or direct data write",flush=True)
    except Exception:
        # Never resend a potentially executed command. Read signed state first.
        if pause_sent:
            try:
                verify()
                state=ctl.status()
                if s["running"](state):
                    print("PROD_RECONCILED_RUNNING",flush=True)
                    if not record.failed:record.add("reconciled_running")
                elif not resume_sent and not record.failed and owned(state,req) and state["quiescent"] and clock()<req["expires"]:
                    # Same explicitly authorized pause, no resume yet sent.
                    record.add("reconciled_resume_attempt")
                    state=ctl.status()
                    require(owned(state,req) and state["quiescent"] and clock()<req["expires"],"recovery_ownership_unconfirmed")
                    resume_sent=True
                    require(s["running"](ctl.resume(req)) and s["running"](ctl.status()),"recovery_resume_unconfirmed")
                    verify()
                    record.add("reconciled_resumed")
                    print("PROD_RECONCILED_RESUMED",flush=True)
                else:
                    print("PROD_RECONCILIATION_REQUIRED",flush=True)
            except Exception:
                print("PROD_RECONCILIATION_REQUIRED",flush=True)
        raise

def main():
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REF")=="refs/heads/prod"
            and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REPOSITORY")=="aliggieri-crypto/marianna"
            and os.environ.get("GITHUB_WORKFLOW_REF")=="aliggieri-crypto/marianna/.github/workflows/marianna-prod-maintenance-live-rehearsal.yml@refs/heads/prod","wrong_context")
    require(len(sys.argv)==3 and sys.argv[1] in ("--rehearse","--inspect"),"invalid_command")
    inspect=sys.argv[1]=="--inspect"
    pin=os.environ.get("REVIEWED_REHEARSAL_SHA")
    require(e.checkout()==pin,"wrong_checkout")
    req=parse_request(Path(sys.argv[2]).read_text(),inspect=inspect)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in m.VERSIONS}
    rd=e.refresh(os.environ,"READ_TOKEN",e.READ_SCOPE)
    dp=e.refresh(os.environ,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
    budget=r.Budget()
    transport=m.t.stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,request=r.guarded_http(ids,budget,e.h.once,readonly=True))
    obs=r.a.GoogleAdapter("PROD",ids,transport,sleep=time.sleep)
    before,target=s["verify_baseline"](obs)
    ctl=Controller(s["url_for"](target,ids["central"]),os.environ.get("MAINT_KEY",""))
    def verify():
        after,other=s["verify_baseline"](obs)
        require(before==after and target==other,"source_or_target_changed")
    doc_id=os.environ["JOURNAL_DOC_ID"].strip()
    doc=e.h.docs_transport(doc_id,e.service_token(os.environ))
    def doc_access(method,body):
        require(method in ("GET","POST") and (not inspect or method=="GET"),"invalid_journal_operation")
        return budget.call("docs_get" if method=="GET" else "docs_write",doc,method,body)
    run=os.environ["GITHUB_RUN_ID"]+"-1"
    store=j.Journal(doc_id,run,r.CANDIDATE,doc_access,mode="PROBE_SYNTHETIC")
    if inspect:
        _,_,text=store.observe()
        history(text,doc_id,doc_access)
        phases=[json.loads(line[len(CHECKPOINT):])["phase"] for line in text.splitlines() if line.startswith(CHECKPOINT) and json.loads(line[len(CHECKPOINT):]).get("request")==req["request"]]
        state=ctl.status()
        print("PROD_INSPECTION",state["state"],"owned",owned(state,req),"quiescent",state["quiescent"],"expired",state["expired"],"phases",phases,flush=True)
        return
    record=Record(store,req,pin,run)
    rehearse(ctl,req,record,verify)
    require(budget.count["script_write"]==0 and budget.count["docs_write"]==4,"unexpected_write_count")

class Tests(unittest.TestCase):
    def simulate(self,fail=None):
        req={"request":"1"*32,"expires":1000000}
        elapsed=[0];phases=[];calls=[];paused=[False]
        class Rec:
            failed=False
            def add(self,phase):phases.append(phase)
        class Ctl:
            def status(self):
                return {"state":"PAUSED" if paused[0] else "RUNNING_IDLE","request":req["request"] if paused[0] else None,"expires":req["expires"] if paused[0] else None,"expired":False,"active":None,"quiescent":paused[0]}
            def pause(self,x):
                calls.append("pause");paused[0]=True
                if fail=="pause":raise TimeoutError()
                return self.status()
            def resume(self,x):
                calls.append("resume");paused[0]=False
                if fail=="resume":raise TimeoutError()
                return self.status()
        def sleep(n):elapsed[0]+=n
        work=lambda:rehearse(Ctl(),req,Rec(),lambda:None,sleep=sleep,clock=lambda:elapsed[0]*1000,mono=lambda:elapsed[0])
        if fail:
            with self.assertRaises(TimeoutError):work()
        else:work()
        self.assertEqual(calls,["pause","resume"])
        self.assertFalse(paused[0])
        return phases
    def test_normal(self):self.assertEqual(self.simulate(),["pause_attempt","paused_verified","resume_attempt","resumed_verified"])
    def test_uncertain_pause(self):self.assertEqual(self.simulate("pause"),["pause_attempt","reconciled_resume_attempt","reconciled_resumed"])
    def test_uncertain_resume(self):self.assertEqual(self.simulate("resume"),["pause_attempt","paused_verified","resume_attempt","reconciled_running"])
    def test_expired_request(self):
        req={"operation":"PROD_NOTIF_PAUSE_RESUME_REHEARSAL","request":"1"*32,"issued":1,"expires":10}
        with self.assertRaisesRegex(ValueError,"expired_request"):parse_request(json.dumps(req),clock=lambda:11)
    def test_wrong_owner(self):self.assertFalse(owned({"request":"2"*32,"expires":2,"active":None},{"request":"1"*32,"expires":2}))
    def test_signed_commands(self):
        key="a"*64;req={"request":"1"*32,"expires":10000}
        seen=[]
        def http(method,url,body):
            msg=json.loads(body);cmd=msg["command"];action=cmd["action"];seen.append(action)
            self.assertEqual(method,"POST")
            self.assertEqual(msg["protocol"],PROTOCOL)
            self.assertEqual(msg["environment"],ENV)
            self.assertEqual(msg["signature"],c["mac"](key,[PROTOCOL,ENV,msg["timestamp"],msg["nonce"],action,cmd.get("id",""),cmd.get("expires","")]))
            state={"state":"PAUSED" if action=="pause" else "RUNNING_IDLE","request":req["request"] if action=="pause" else None,"expires":req["expires"] if action=="pause" else None,"expired":False,"active":None,"quiescent":action=="pause"}
            payload=json.dumps(state)
            result={"ok":True,"protocol":PROTOCOL,"environment":ENV,"nonce":msg["nonce"],"payload":payload,"signature":c["mac"](key,[PROTOCOL,ENV,msg["nonce"],msg["timestamp"],payload])}
            return 200,None,"application/json",json.dumps(result).encode()
        ctl=Controller("fixture",key,http=http,clock=lambda:1000)
        self.assertTrue(ctl.pause(req)["quiescent"])
        self.assertTrue(s["running"](ctl.resume(req)))
        self.assertEqual(seen,["pause","resume"])

if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    else:
        try:main()
        except Exception as exc:
            reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(exc)) else ""
            print("PROD_REHEARSAL_STOPPED",type(exc).__name__,reason,flush=True)
            sys.exit(1)
