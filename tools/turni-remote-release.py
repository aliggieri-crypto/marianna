"""Narrow central TEST diagnostic publication, with injected dependencies.

No live entrypoint, credentials or automatic recovery. The existing native
59/60 pair is the rollback source. Only a separate, current owner clearance
and a durable private CAS journal may enable the four central Script writes.
The other portals, original HEAD, schema, properties and triggers stay intact.
"""
import copy
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time

ROOT=Path(__file__).resolve().parents[1]
ROLES=("central","admin","personal","staff")
BASE={"central":59,"admin":82,"personal":75,"staff":35}
BACKUPS={"central":60,"admin":82,"personal":75,"staff":37}
SCOPE={("ControlloManutenzioneTest","SERVER_JS"),("TurniStageRemoteDiagnosticTest","SERVER_JS")}
MANIFEST=("appsscript","JSON")
PHASES=("pause_intent","paused_verified","editor_intent","editor_verified","version_intent","version_verified","restore_intent","restore_verified","pointer_intent","pointer_verified","diagnostic_verified","resume_intent","resumed_verified")

def require(ok,code):
    if not ok:raise ValueError(code)

def canonical(x):
    return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(",",":"))

def hashtext(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def digest(files):
    return hashtext(json.dumps(sorted((n,t,v) for (n,t),v in files.items()),ensure_ascii=False,separators=(",",":")))

def hexstr(x,n):
    return type(x) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}",x) is not None

def diff(a,b):
    return {k for k in a.keys()|b.keys() if a.get(k)!=b.get(k)}

def row(s):
    return {"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":hashtext(canonical(s.deployment_metadata)),"version":s.version,"web":digest(s.published),"head":digest(s.editor)}

def same(s,b,version,web,head):
    return row(s)=={**b,"version":version,"web":web,"head":head}

def inventory(rows):
    require(type(rows) is list and bool(rows),"invalid_version_inventory")
    result={}
    for v in rows:
        require(type(v) is dict and set(v)=={"version","description"} and type(v["version"]) is int and v["version"]>0 and type(v["description"]) is str and v["version"] not in result,"invalid_version_inventory")
        result[v["version"]]=v["description"]
    return result

def materialize(central,owner,archive):
    require(type(owner) is str and owner==owner.strip().lower() and "@" in owner and isinstance(archive,str) and re.fullmatch(r"[A-Za-z0-9_-]+",archive),"identity_binding")
    flat=lambda f:{"|".join(k):v for k,v in f.items()}
    inp={"web":flat(central.published),"head":flat(central.editor),"binding":{"environment":"TEST","role":"central","owner":hashtext(owner),"project":central.project_fingerprint,"archive":hashtext(archive)}}
    js=r"""
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),D=require('./modules/turni/staging-remote-diagnostic'),I=require('./modules/turni/install-plan');
try{
 const x=JSON.parse(fs.readFileSync(0,'utf8'));x.binding.headers=[...I.legacyHeaders];
 const r=D.prepare(x.web,x.head,x.binding,s=>crypto.createHash('sha256').update(s).digest('hex'));
 if(r.executable!==false||r.releaseAllowed!==false||r.requiresSeparateAuthorization!==true)throw Error('gate');
 for(const units of [r.web,r.head]){
  const ss=Object.entries(units).filter(([k])=>k.endsWith('|SERVER_JS')).map(([,s])=>s);
  for(const s of ss)new vm.Script(s);
  new vm.Script(ss.join('\n;\n'));
 }
 process.stdout.write(JSON.stringify({web:r.web,head:r.head}));
}catch(e){process.exitCode=1;}
"""
    proc=subprocess.run(["node","-e",js],cwd=ROOT,input=json.dumps(inp,ensure_ascii=False),text=True,capture_output=True,timeout=30,env={"PATH":__import__("os").environ["PATH"]})
    require(proc.returncode==0,"diagnostic_build_failed")
    r=json.loads(proc.stdout)
    return tuple({tuple(k.split("|")):v for k,v in r[x].items()} for x in ("web","head"))

def prepare(initial,backups,versions,candidate,head_candidate,commit):
    require(hexstr(commit,40) and set(initial)==set(backups)==set(ROLES),"invalid_release_binding")
    rows={r:row(initial[r]) for r in ROLES}
    require(len({x["project"] for x in rows.values()})==4 and len({x["deployment"] for x in rows.values()})==4,"duplicate_target")
    for r in ROLES:
        s=initial[r]
        require(s.version==BASE[r] and backups[r]==s.editor,"baseline_or_backup_drift")
        require(all(hexstr(rows[r][k],64) for k in ("project","deployment","metadata","web","head")),"invalid_fingerprint")
    c=initial["central"];delta=diff(c.published,c.editor)
    require(len(delta)==3 and MANIFEST in delta and not delta&SCOPE,"unexpected_private_delta")
    require(diff(c.published,candidate)==diff(c.editor,head_candidate)==SCOPE,"unexpected_release_scope")
    require(diff(candidate,head_candidate)==delta and all(candidate.get(k)==c.published.get(k) and head_candidate.get(k)==c.editor.get(k) for k in delta),"private_delta_changed")
    require(candidate[MANIFEST]==c.published[MANIFEST] and head_candidate[MANIFEST]==c.editor[MANIFEST],"manifest_changed")
    native=inventory(versions)
    require({59,60}<=set(native) and max(native)==60,"native_inventory_drift")
    p={"environment":"TEST","operation":"CENTRAL_REMOTE_DIAGNOSTIC_ONLY","commit":commit,"roles":rows,"backups":BACKUPS.copy(),"nativeInventory":hashtext(canonical(native)),"latest":60,"candidate":digest(candidate),"scope":[list(k) for k in sorted(SCOPE)],"finalHead":rows["central"]["head"],"writerAllowed":False,"turniAllowed":False}
    return {**p,"fingerprint":hashtext(canonical(p))}

def clearance(p,a,now):
    require(type(a) is dict and set(a)=={"environment","operation","commit","fingerprint","request","issued","expires"},"invalid_clearance")
    require(a["environment"]==p["environment"]=="TEST" and a["operation"]==p["operation"]=="CENTRAL_REMOTE_DIAGNOSTIC_ONLY" and a["commit"]==p["commit"] and a["fingerprint"]==p["fingerprint"] and hexstr(a["request"],32),"clearance_mismatch")
    require(type(a["issued"]) is int and type(a["expires"]) is int and a["issued"]<=now<a["expires"] and 0<a["expires"]-a["issued"]<=1800000,"clearance_expired")
    require(p["fingerprint"]==hashtext(canonical({k:v for k,v in p.items() if k!="fingerprint"})) and p["writerAllowed"] is False and p["turniAllowed"] is False,"plan_changed")

def execute(api,initial,backups,candidate,head_candidate,p,approval,journal,controller,diagnostic,*,recovery_check=None,clock=lambda:int(time.time()*1000),sleep=time.sleep):
    """Only callable by a separately authorized runner. api has central-only
    mutations, exact readbacks, complete paginated version listing. journal
    supplies atomic compare-and-append and fresh readback; approval reads the
    private clearance independently. No pending write is ever replayed."""
    a=approval();clearance(p,a,clock())
    old=initial["central"];b=p["roles"]["central"]
    req=a["request"];expires=a["expires"];marker="Marianna TEST diagnostic "+req
    original_inventory=inventory(api.versions())
    require(prepare(initial,backups,api.versions(),candidate,head_candidate,p["commit"])==p,"materialized_plan_changed")
    require(journal.read()==[],"existing_attempt_reconcile_only")
    require(marker not in original_inventory.values(),"marker_exists")
    records=[];version=None
    def permit():
        clearance(p,a,clock())
        require(approval()==a and journal.read()==records,"authorization_or_journal_changed")
    def record(phase):
        nonlocal records
        permit()
        require(len(records)<len(PHASES) and phase==PHASES[len(records)],"checkpoint_order")
        entry={"sequence":len(records)+1,"phase":phase,"request":req,"fingerprint":p["fingerprint"],"version":version}
        require(journal.append(records,entry) is True,"checkpoint_not_persisted")
        records=records+[entry]
        require(journal.read()==records,"checkpoint_readback_failed")
    def guard():
        permit();s=controller.status()
        require(s["state"]=="PAUSED" and s["quiescent"] is True and s["active"] is None and s["request"]==req and s["expires"]==expires and not s["expired"] and clock()<expires,"maintenance_not_quiescent")
    def check_state(v,w,h):
        require(same(api.observe("central"),b,v,digest(w),digest(h)),"central_state_drift")
    def check_native():
        require(api.read_version("central",59)==old.published and api.read_version("central",60)==backups["central"],"native_backup_changed")
    def unchanged_others():
        for r in ROLES[1:]:
            require(api.observe(r)==initial[r] and api.read_version(r,BACKUPS[r])==backups[r],"other_role_drift")
    def checked_inventory():
        current=inventory(api.versions())
        require(all(current.get(v)==d for v,d in original_inventory.items()),"version_inventory_changed")
        require(version is not None and current=={**original_inventory,version:marker} and version>60 and api.read_version("central",version)==candidate,"candidate_version_unverified")
    check_state(59,old.published,old.editor);check_native();unchanged_others()
    s=controller.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not s["expired"] and not(s["active"] and s["active"]["stale"]),"maintenance_not_ready")
    # Do not enter maintenance without a separately verified recovery route.
    # The current live adapters deliberately have no binding for this gate.
    require(callable(recovery_check),"recovery_preflight_missing")
    require(recovery_check(copy.deepcopy(p),copy.deepcopy(a)) is True,"recovery_preflight_not_verified")
    permit()
    record("pause_intent");permit();controller.pause(req,expires)
    for n in range(31):
        permit();s=controller.status()
        require(s["request"]==req and s["expires"]==expires and not s["expired"] and not(s["active"] and s["active"]["stale"]),"maintenance_unconfirmed")
        if s["quiescent"]:break
        require(n<30,"maintenance_drain_timeout");sleep(2)
    guard();record("paused_verified")
    check_state(59,old.published,old.editor);check_native()
    require(inventory(api.versions())==original_inventory,"version_inventory_changed")
    record("editor_intent");guard();check_state(59,old.published,old.editor);api.put_editor(candidate)
    check_state(59,old.published,candidate);record("editor_verified")
    record("version_intent");guard();check_state(59,old.published,candidate)
    require(inventory(api.versions())==original_inventory,"version_inventory_changed")
    # POST exactly once. A lost response stops; independent inventory review
    # (not retry) is required before any later recovery operation.
    v=api.create_version(marker)
    require(type(v) is int and v>60,"invalid_version_response");version=v
    # A successful creation response may precede visibility in the version list.
    # Only the exact old inventory may be retried, using reads alone. An
    # unexpected inventory or source mismatch is drift, not propagation.
    expected_inventory={**original_inventory,version:marker}
    for delay in (0,2,5,10,20):
        guard()
        if delay:sleep(delay)
        guard();check_state(59,old.published,candidate)
        current=inventory(api.versions())
        if current==expected_inventory:
            require(api.read_version("central",version)==candidate,"candidate_source_drift")
            break
        require(current==original_inventory,"version_inventory_changed")
    else:
        raise ValueError("candidate_version_visibility_timeout")
    check_state(59,old.published,candidate);record("version_verified")
    record("restore_intent");guard();check_state(59,old.published,candidate);check_native()
    api.put_editor(backups["central"])
    check_state(59,old.published,old.editor);record("restore_verified")
    checked_inventory();unchanged_others()
    record("pointer_intent");guard();check_state(59,old.published,old.editor);checked_inventory()
    api.publish(version)
    check_state(version,candidate,old.editor);record("pointer_verified")
    guard();proof=diagnostic(version)
    require(proof.get("environment")=="TEST" and proof.get("role")=="central" and proof.get("off") is True and proof.get("archive",{}).get("width")==22 and proof.get("archive",{}).get("headerVerified") is True and proof.get("maintenance")=={"idle":True,"paused":True} and proof.get("triggerCount")==1 and proof.get("runtime") is None,"diagnostic_not_ready")
    # diagnostic callback must verify signature, nonce, freshness and exact
    # payload using turni-remote-diagnostic.py; no user-supplied evidence.
    check_state(version,candidate,old.editor);check_native();checked_inventory();unchanged_others()
    record("diagnostic_verified");guard();record("resume_intent");guard()
    controller.resume(req)
    s=controller.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and s["request"] is None and not s["expired"] and not(s["active"] and s["active"]["stale"]),"resume_unconfirmed")
    check_state(version,candidate,old.editor);record("resumed_verified")
    return {"version":version,"status":"CENTRAL_DIAGNOSTIC_VERIFIED","turniAllowed":False,"otherRolesRuntimeVerified":False}
