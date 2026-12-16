"""Read-only preflight and inactive central diagnostic release adapter.
No live write entrypoint. A future pinned workflow needs fresh owner clearance.
"""
import copy
import json
import os
from pathlib import Path
import re
import runpy
import sys
import time
import urllib.parse

ROOT=Path(__file__).resolve().parents[1]
r=runpy.run_path(str(ROOT/"tools/turni-remote-release.py"))
require=r["require"]
ROLES=r["ROLES"]
BASE=r["BASE"]
BACKUPS=r["BACKUPS"]

class Native:
    """Narrow central-only writer; reads all TEST roles through the verified
    adapter. Raw HTTP uses the existing no-redirect, non-retrying write path.
    The permit callback must verify current private intent, authorization and
    signed maintenance, independently of the caller's in-memory phase."""
    def __init__(self,reader,ids,project,deploy,initial,backups,candidate,permit,request,http):
        require(reader.environment=="TEST" and reader.ids==ids and set(ids)==set(ROLES) and callable(permit),"invalid_native_binding")
        self.reader,self.ids,self.project,self.deploy=reader,dict(ids),project,deploy
        self.initial,self.backups,self.candidate=initial,backups,copy.deepcopy(candidate)
        self.permit,self.request,self.http=permit,request,http
        self.attempted=set()
        self.version=None
        self.marker="Marianna TEST diagnostic "+request
        require(r["hexstr"](request,32),"invalid_request")
    def observe(self,role):return self.reader.observe(role)
    def read_version(self,role,v):return self.reader.read_version(role,v)
    def versions(self):
        items=[];seen=set();page=None
        for _ in range(100):
            suffix="/versions"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else "")
            doc=self.reader._get("central","project",suffix)
            for x in doc.get("versions",[]):
                require(x.get("scriptId")==self.ids["central"],"version_identity_mismatch")
                items.append({"version":x["versionNumber"],"description":x.get("description","")})
            page=doc.get("nextPageToken")
            if not page:break
            require(page not in seen,"pagination_cycle");seen.add(page)
        else:raise ValueError("pagination_limit")
        r["inventory"](items)
        return items
    def _send(self,phase,method,suffix,body,token):
        require(phase not in self.attempted and self.permit(phase) is True,"mutation_not_permitted")
        self.attempted.add(phase)
        return self.http(method,self.reader._base("central")+suffix,token,body)
    def put_editor(self,files):
        s=self.observe("central");old=self.initial["central"]
        require(s.version==59 and s.published==old.published and s.project_fingerprint==old.project_fingerprint and s.deployment_fingerprint==old.deployment_fingerprint and s.deployment_metadata==old.deployment_metadata,"editor_target_drift")
        if files==self.candidate:
            phase="editor_intent";require(s.editor==old.editor,"stage_editor_drift")
        else:
            phase="restore_intent";require(files==self.backups["central"]==old.editor and s.editor==self.candidate,"restore_editor_drift")
            require(self.version is not None and self.read_version("central",self.version)==self.candidate,"candidate_not_verified")
        body={"files":[{"name":n,"type":t,"source":v} for (n,t),v in sorted(files.items())]}
        self._send(phase,"PUT","/content",body,self.project)
    def create_version(self,marker):
        s=self.observe("central");old=self.initial["central"]
        require(marker==self.marker and s.version==59 and s.published==old.published and s.editor==self.candidate and s.deployment_metadata==old.deployment_metadata,"version_target_drift")
        v=self._send("version_intent","POST","/versions",{"description":marker},self.project)
        require(v.get("scriptId")==self.ids["central"] and type(v.get("versionNumber")) is int and v["versionNumber"]>60,"invalid_version_response")
        self.version=v["versionNumber"]
        return self.version
    def publish(self,v):
        s=self.observe("central");old=self.initial["central"]
        require(v==self.version and s==old and self.read_version("central",v)==self.candidate,"publication_target_drift")
        target=self.reader._target("central");cfg=copy.deepcopy(target["deploymentConfig"])
        require(cfg.get("scriptId")==self.ids["central"] and cfg.get("versionNumber")==59 and cfg.get("manifestFileName")=="appsscript" and set(cfg)<={"scriptId","manifestFileName","description","versionNumber"},"deployment_config_drift")
        require(r["hashtext"](target["deploymentId"])==old.deployment_fingerprint,"deployment_pin_drift")
        cfg["versionNumber"]=v
        self._send("pointer_intent","PUT","/deployments/"+urllib.parse.quote(target["deploymentId"],safe=""),{"deploymentConfig":cfg},self.deploy)

class Journal:
    """Distinct private child tab, revision-bound append, never touches the
    prior hotfix approval or consumed temporary-diagnostic journal."""
    TITLE="Marianna - registro tecnico rilascio TEST"
    TAB="Rilascio diagnostica remota TEST 16-12-2026"
    HEADER="MARIANNA REMOTE DIAGNOSTIC RELEASE V1"
    def __init__(self,doc,token,http,plan):
        require(isinstance(doc,str) and re.fullmatch(r"[A-Za-z0-9_-]+",doc),"invalid_document")
        self.doc,self.token,self.http,self.plan=doc,token,http,copy.deepcopy(plan)
        self.url="https://docs.googleapis.com/v1/documents/"+doc
        self.tab=None
        self.bound=None
        self.failed=False
    def _read(self):
        def walk(tabs):
            for t in tabs:
                yield t
                yield from walk(t.get("childTabs",[]))
        d=self.http("GET",self.url+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS",self.token,None)
        require(d.get("documentId")==self.doc and d.get("title")==self.TITLE,"wrong_release_journal")
        tabs=[t for t in walk(d.get("tabs",[])) if t.get("tabProperties",{}).get("title")==self.TAB]
        require(len(tabs)==1,"journal_tab_missing")
        t=tabs[0];tid=t["tabProperties"]["tabId"]
        require(self.tab in (None,tid),"journal_tab_changed");self.tab=tid
        body=t["documentTab"]["body"]["content"]
        lines=[l for l in "".join(e.get("textRun",{}).get("content","") for p in body for e in p.get("paragraph",{}).get("elements",[])).splitlines() if l.strip()]
        require(len(lines)>=2 and lines[0]==self.HEADER and lines[1].startswith("CLEARANCE "),"invalid_journal_header")
        a=json.loads(lines[1][10:]);r["clearance"](self.plan,a,int(time.time()*1000))
        require(self.bound is None or self.bound==a,"clearance_changed");self.bound=copy.deepcopy(a)
        prev=r["hashtext"](r["canonical"](a));entries=[]
        for l in lines[2:]:
            require(l.startswith("CHECKPOINT "),"invalid_journal_record")
            z=json.loads(l[11:])
            require(set(z)=={"entry","previous","digest"} and z["previous"]==prev and z["digest"]==r["hashtext"](r["canonical"]({"entry":z["entry"],"previous":prev})),"journal_chain")
            e=z["entry"];n=len(entries)
            require(n<len(r["PHASES"]) and set(e)=={"sequence","phase","request","fingerprint","version"} and e["sequence"]==n+1 and e["phase"]==r["PHASES"][n] and e["request"]==a["request"] and e["fingerprint"]==self.plan["fingerprint"],"journal_order")
            if n<5:require(e["version"] is None,"journal_version")
            else:require(type(e["version"]) is int and e["version"]>60 and (n==5 or e["version"]==entries[-1]["version"]),"journal_version")
            entries.append(e);prev=z["digest"]
        require(isinstance(d.get("revisionId"),str) and type(body[-1].get("endIndex")) is int,"journal_revision")
        return a,entries,prev,d["revisionId"],body[-1]["endIndex"]-1
    def approval(self):return self._read()[0]
    def read(self):return self._read()[1]
    def append(self,expected,entry):
        require(not self.failed,"journal_requires_reconciliation")
        try:
            a,entries,prev,revision,index=self._read()
            require(entries==expected,"journal_changed")
            z={"entry":entry,"previous":prev};z["digest"]=r["hashtext"](r["canonical"](z))
            body={"writeControl":{"requiredRevisionId":revision},"requests":[{"insertText":{"location":{"index":index,"tabId":self.tab},"text":"\nCHECKPOINT "+r["canonical"](z)+"\n"}}]}
            self.http("POST",self.url+":batchUpdate",self.token,body)
            require(self.read()==expected+[entry],"journal_readback")
            return True
        except Exception:
            self.failed=True;raise

def execute_bound(reader,ids,project,deploy,initial,backups,web,head,plan,journal,key,http,*,request_http=None,clock=lambda:int(time.time()*1000),sleep=time.sleep):
    """Inactive callable, not a workflow entrypoint. The caller must load
    the exact approved plan and a fresh independent private clearance.
    Keep every mutation gated by the persisted intent and signed status."""
    maintenance=runpy.run_path(str(ROOT/"tools/notification-maintenance.py"))
    transport=runpy.run_path(str(ROOT/"tools/notification-maintenance-transport.py"))
    diag=runpy.run_path(str(ROOT/"tools/turni-remote-diagnostic.py"))
    approved=journal.approval()
    r["clearance"](plan,approved,clock())
    request=approved["request"]
    require(journal.read()==[] and reader.environment=="TEST","existing_attempt_or_wrong_environment")
    target=reader._target("central")
    require(target["deploymentConfig"]["versionNumber"]==59,"baseline_pointer_drift")
    opts={} if request_http is None else {"request":request_http}
    ctl=maintenance["Controller"](key,transport["Transport"](target,ids["central"],59,**opts),clock=clock)
    def permit(phase):
        r["clearance"](plan,approved,clock())
        entries=journal.read()
        if journal.approval()!=approved or not entries or entries[-1]["phase"]!=phase:return False
        state=ctl.status()
        return state["state"]=="PAUSED" and state["quiescent"] is True and state["active"] is None and state["request"]==request and state["expires"]==approved["expires"] and not state["expired"]
    api=Native(reader,ids,project,deploy,initial,backups,web,permit,request,http)
    def diagnostic(version):
        current=reader._target("central")
        require(current["deploymentConfig"]["versionNumber"]==version and reader.read_version("central",version)==web,"diagnostic_pointer_drift")
        client=diag["Diagnostic"](key,transport["Transport"](current,ids["central"],version,**opts),clock=clock)
        proof=client.read()
        require(diag["readiness"](proof)["centralReady"] is True,"diagnostic_not_ready")
        return proof
    return r["execute"](api,initial,backups,web,head,plan,journal.approval,journal,ctl,diagnostic,clock=clock,sleep=sleep)

def preflight():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_branch")
    import subprocess
    commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    m=runpy.run_path(str(ROOT/"tools/test-release-materializer.py"))
    b=m["q"].b;a=b.a;i=a.inventory;boot=m["boot"]
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]);deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in ROLES}
    def read(kind,method,url,body):
        require(kind in ("project","deployment") and method=="GET" and body is None,"read_only_transport")
        return i.api_get(url,project if kind=="project" else deploy)
    reader=a.GoogleAdapter("TEST",ids,read)
    initial={role:reader.observe(role) for role in ROLES}
    backups={role:reader.read_version(role,BACKUPS[role]) for role in ROLES}
    c=initial["central"]
    require(i.digest(c.published)==boot.WEB_DIGEST and i.digest(c.editor)==boot.NEXT_HEAD_DIGEST and i.digest(initial["staff"].published)==a.TEST_DIGESTS["staff"],"native_baseline_drift")
    require(all(initial[x].editor==initial[x].published for x in ("admin","personal")),"unexpected_editor_delta")
    meta=reader._identity("central");staff=reader._identity("staff")
    owner=str(meta.get("creator",{}).get("email","")).strip().lower()
    archive=staff.get("parentId")
    web,head=r["materialize"](c,owner,archive)
    # Scope evidence is static, not a claim that Google's effective OAuth
    # grants cover every call. No manifest mutation or authorization prompt.
    manifest=json.loads(c.published[r["MANIFEST"]])
    source="\n".join(v for (n,t),v in c.published.items() if t=="SERVER_JS")
    services=manifest.get("dependencies",{}).get("enabledAdvancedServices",[])
    advanced=any(x.get("serviceId")=="sheets" and x.get("userSymbol")=="Sheets" for x in services)
    checks={"effective_user":"Session.getEffectiveUser(" in source,"trigger_list":"ScriptApp.getProjectTriggers(" in source,"script_identity":"ScriptApp.getScriptId(" in source,"sheets_read":"Sheets.Spreadsheets.get(" in source,"sheets_service":advanced}
    require(checks["effective_user"] and checks["trigger_list"] and advanced,"scope_preflight_incomplete")
    print("REMOTE_RELEASE_SCOPE_STATIC",json.dumps(checks,sort_keys=True),"explicit_scopes",isinstance(manifest.get("oauthScopes"),list),"effective_grants_not_verified",flush=True)
    native=Native(reader,ids,project,deploy,initial,backups,web,lambda _:False,"0"*32,lambda *_:None)
    p=r["prepare"](initial,backups,native.versions(),web,head,commit)
    ctl=m["q"].m.Controller(os.environ["MAINT_KEY"],boot.mt.Transport(reader._target("central"),ids["central"],59))
    s=ctl.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not s["expired"] and not(s["active"] and s["active"]["stale"]),"maintenance_not_ready")
    require(reader.observe("central")==c,"central_drift")
    print("REMOTE_RELEASE_PREFLIGHT_OK fingerprint",p["fingerprint"],"commit",commit,"scope central two units; final HEAD original; signed status",s["state"],flush=True)
    print("NO_MUTATION no diagnostic invocation or new permission; release still blocked",flush=True)

if __name__=="__main__":
    try:
        require(sys.argv[1:]==["--preflight"],"publication_entrypoint_disabled")
        preflight()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        print("REMOTE_RELEASE_STOP",reason,"no automatic write replay",flush=True)
        sys.exit(1)
