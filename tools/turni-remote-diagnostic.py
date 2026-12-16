"""Read-only signed TEST diagnostic client. No live CLI or credentials.
Reuses existing transport, never sends pause/resume, retries or property writes.
A verified native target and actual installed candidate are caller prerequisites.
"""
import hashlib,hmac,json,re,secrets,time

PROTOCOL="MARIANNA_NOTIF_MAINT_V1"
FLAGS={"TURNI_ENABLED_TEST","TURNI_PERFORMANCE_ENABLED_TEST","TURNI_EXTENDED_WRITE_TEST","TURNI_SYNC_ENABLED_TEST","TURNI_BELL_ENABLED_TEST","TURNI_BELL_CLIENT_TEST","TURNI_JOURNAL_EMAIL_TEST","TURNI_STAFF_JOURNAL_EMAIL_TEST","TURNI_NOTICE_EMAIL_TEST","TURNI_NOTICE_STAFF_EMAIL_TEST","TURNI_NOTICE_ANOMALIES_TEST"}
STRUCTURE={"merges","protections","charts","conditionalFormats","namedRanges"}
DIAGNOSTIC_ERRORS={"PROBE_BINDING","PROBE_DIGEST","PROBE_OWNER_OR_PROJECT","PROBE_ENVIRONMENT","PROBE_ARCHIVE","PROBE_BUSY","PROBE_ACTIVE","PROBE_SCHEMA","PROBE_HEADERS","PROBE_METADATA","PROBE_GRID","PROBE_DRIFT","PROBE_IDENTITY_ACCESS","PROBE_SHEETS_SERVICE","PROBE_METADATA_ACCESS","PROBE_GRID_ACCESS","PROBE_TRIGGER_ACCESS","PROBE_RUNTIME","PROBE_PAYLOAD_LIMIT"}

def require(ok,code):
    if not ok: raise ValueError(code)

def exact(x,keys):
    return type(x) is dict and set(x)==set(keys)

def hexstr(s,n):
    return type(s) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}",s) is not None

def mac(key,parts):
    return hmac.new(key.encode(),"\n".join(map(str,parts)).encode(),hashlib.sha256).hexdigest()

def validate(proof):
    require(exact(proof,{"environment","role","flags","off","archive","maintenance","triggerCount","runtime"}) and proof["environment"]=="TEST" and proof["role"]=="central","invalid_diagnostic_proof")
    flags=proof["flags"]
    require(exact(flags,FLAGS) and all(v is None or v in ("false","NOT_OFF") for v in flags.values()),"invalid_diagnostic_flags")
    require(type(proof["off"]) is bool and proof["off"]==all(v is None or v=="false" for v in flags.values()),"inconsistent_diagnostic_flags")
    a=proof["archive"]
    require(exact(a,{"width","rows","headerVerified","legacyDigest","structure"}) and a["width"]==22 and type(a["rows"]) is int and 1<=a["rows"]<=30001 and a["headerVerified"] is True and hexstr(a["legacyDigest"],64),"invalid_archive_proof")
    require(exact(a["structure"],STRUCTURE) and all(type(v) is int and v>=0 for v in a["structure"].values()),"invalid_structure_proof")
    m=proof["maintenance"]
    require(exact(m,{"idle","paused"}) and m["idle"] is True and type(m["paused"]) is bool,"invalid_maintenance_proof")
    require(type(proof["triggerCount"]) is int and proof["triggerCount"]>=0,"invalid_trigger_proof")
    r=proof["runtime"]
    require(r is None or (exact(r,{"ok","timezone","schemaVersion"}) and r["ok"] is True and r["timezone"]=="Europe/Rome" and type(r["schemaVersion"]) is int and r["schemaVersion"]>0),"invalid_runtime_proof")
    return proof

def readiness(proof,*,require_runtime=False):
    p=validate(proof)
    missing=[]
    if not p["off"]:missing.append("FLAGS_NOT_OFF")
    if p["triggerCount"]!=1:missing.append("TRIGGER_COUNT")
    if require_runtime and p["runtime"] is None:missing.append("RUNTIME_UNVERIFIED")
    # Only central evidence, not clearance or proof of the other projects.
    return {"centralReady":not missing,"blockers":missing,"executable":False,"otherRolesVerified":False}

class Diagnostic:
    def __init__(self,key,transport,*,clock=lambda:int(time.time()*1000),nonce=lambda:secrets.token_hex(16)):
        require(hexstr(key,64) and callable(transport),"invalid_diagnostic_binding")
        self.key,self.transport,self.clock,self.nonce=key,transport,clock,nonce
    def read(self):
        ts=self.clock();nonce=self.nonce()
        require(type(ts) is int and ts>0 and hexstr(nonce,32),"invalid_challenge")
        msg={"action":"maintenanceNotificationsV1","protocol":PROTOCOL,"environment":"TEST","timestamp":ts,"nonce":nonce,"command":{"action":"diagnostic"}}
        msg["signature"]=mac(self.key,[PROTOCOL,"TEST",ts,nonce,"diagnostic","",""])
        response=self.transport(msg)
        require(exact(response,{"ok","protocol","environment","nonce","payload","signature"}) and response["ok"] is True and response["protocol"]==PROTOCOL and response["environment"]=="TEST" and response["nonce"]==nonce,"invalid_diagnostic_response")
        payload=response["payload"];signature=response["signature"]
        require(type(payload) is str and len(payload)<=2048 and hexstr(signature,64) and hmac.compare_digest(signature,mac(self.key,[PROTOCOL,"TEST",nonce,ts,payload])),"diagnostic_signature_invalid")
        require(0<=self.clock()-ts<=120000,"diagnostic_response_stale")
        try:proof=json.loads(payload)
        except (ValueError,TypeError):raise ValueError("invalid_diagnostic_json") from None
        if exact(proof,{"diagnosticError"}):
            code=proof["diagnosticError"]
            require(type(code) is str and code in DIAGNOSTIC_ERRORS,"invalid_diagnostic_failure")
            raise ValueError("diagnostic_probe_"+code.lower())
        return validate(proof)
