"""TEST-only, injected maintenance controller. No live CLI or credentials.
Transport must deliver one signed request exactly once and return JSON.
Do not connect a writer until the target is pinned and independently verified.
"""
import hashlib
import hmac
import json
import re
import secrets
import time

PROTOCOL="MARIANNA_NOTIF_MAINT_V1"
ENV="TEST"
ACTION="maintenanceNotificationsV1"

def require(ok,reason):
    if not ok: raise ValueError(reason)

def mac(key,parts):
    return hmac.new(key.encode(),"\n".join(map(str,parts)).encode(),hashlib.sha256).hexdigest()

def validate_status(s):
    require(type(s) is dict and set(s)=={"state","request","expires","expired","active","quiescent"},"invalid_status")
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE","DRAINING","PAUSED"),"invalid_status")
    paused=s["state"] in ("DRAINING","PAUSED")
    active=s["state"] in ("RUNNING_ACTIVE","DRAINING")
    require(type(s["expired"]) is bool and type(s["quiescent"]) is bool,"invalid_status")
    require(s["quiescent"]==(paused and not active),"invalid_status")
    if paused:
        require(type(s["request"]) is str and re.fullmatch(r"[a-f0-9]{32}",s["request"]) and type(s["expires"]) is int and s["expires"]>0,"invalid_status")
    else:
        require(s["request"] is None and s["expires"] is None and not s["expired"],"invalid_status")
    if active:
        a=s["active"]
        require(type(a) is dict and set(a)=={"id","since","stale"} and type(a["id"]) is str and re.fullmatch(r"[a-f0-9]{32}",a["id"]) and type(a["since"]) is int and a["since"]>0 and type(a["stale"]) is bool,"invalid_status")
    else:
        require(s["active"] is None,"invalid_status")
    return s

class Controller:
    def __init__(self,key,transport,*,clock=lambda:int(time.time()*1000),nonce=lambda:secrets.token_hex(16)):
        require(type(key) is str and re.fullmatch(r"[a-f0-9]{64}",key),"invalid_service_key")
        require(callable(transport),"missing_transport")
        self.key,self.transport,self.clock,self.nonce=key,transport,clock,nonce
        self.last=0

    def call(self,action,request=None,expires=None):
        require(action in ("status","pause","resume"),"invalid_action")
        cmd={"action":action}
        if action!="status":
            require(type(request) is str and re.fullmatch(r"[a-f0-9]{32}",request),"invalid_request")
            cmd["id"]=request
        if action=="pause":
            require(type(expires) is int and expires>self.clock(),"invalid_expiry")
            cmd["expires"]=expires
        ts=max(self.clock(),self.last+1);self.last=ts
        nonce=self.nonce()
        require(type(nonce) is str and re.fullmatch(r"[a-f0-9]{32}",nonce),"invalid_nonce")
        r={"action":ACTION,"protocol":PROTOCOL,"environment":ENV,"timestamp":ts,"nonce":nonce,"command":cmd}
        r["signature"]=mac(self.key,[PROTOCOL,ENV,ts,nonce,action,request or "",expires or ""])
        response=self.transport(r) # no automatic retry
        require(type(response) is dict and set(response)=={"ok","protocol","environment","nonce","payload","signature"} and response["ok"] is True and response["protocol"]==PROTOCOL and response["environment"]==ENV and response["nonce"]==nonce,"invalid_response")
        payload=response["payload"];signature=response["signature"]
        require(type(payload) is str and len(payload)<=2048 and type(signature) is str and hmac.compare_digest(signature,mac(self.key,[PROTOCOL,ENV,nonce,ts,payload])),"response_signature_invalid")
        return validate_status(json.loads(payload))

    def status(self):return self.call("status")
    def pause(self,request,expires):return self.call("pause",request,expires)
    def resume(self,request):return self.call("resume",request)

def guarded_release(controller,request,expires,*,verify_baseline,publish,verify_release,checkpoint,sleep=time.sleep,clock=lambda:int(time.time()*1000),polls=30):
    """Orchestrate one explicitly authorized TEST window, never retry mutations.
    All callbacks are independently verified by the caller. A checkpoint MUST
    be durable. Failure never triggers blind resume or rollback.
    """
    def record(phase):
        require(checkpoint(phase) is True,"checkpoint_not_confirmed")
    require(verify_baseline() is True,"baseline_unverified")
    initial=controller.status()
    require(initial["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE"),"existing_maintenance")
    require(not (initial["active"] and initial["active"]["stale"]),"uncertain_active_execution")
    require(expires>clock(),"window_expired")
    record("pause_attempt")
    state=controller.pause(request,expires)
    for i in range(polls+1):
        require(state["request"]==request and state["expires"]==expires and not state["expired"] and clock()<expires,"maintenance_window_unconfirmed")
        require(not (state["active"] and state["active"]["stale"]),"uncertain_active_execution")
        if state["quiescent"]:break
        require(i<polls,"drain_timeout")
        sleep(2)
        state=controller.status()
    record("paused_verified")
    # Check before mutation; publish receives an independently callable gate
    # to be checked before EVERY irreversible release operation.
    def gate():
        s=controller.status()
        return s["request"]==request and s["expires"]==expires and s["quiescent"] and not s["expired"] and clock()<expires
    require(gate(),"maintenance_window_unconfirmed")
    record("publication_attempt")
    require(publish(gate) is True,"publication_unverified")
    require(verify_release() is True,"release_readback_unverified")
    record("publication_verified")
    require(gate(),"maintenance_window_unconfirmed")
    record("resume_attempt")
    result=controller.resume(request)
    require(result["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and result["request"] is None,"resume_unconfirmed")
    observed=controller.status()
    require(observed["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and observed["request"] is None,"resume_unconfirmed")
    record("resumed_verified")
    return observed
