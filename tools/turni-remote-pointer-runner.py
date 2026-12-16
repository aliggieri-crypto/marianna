"""Read-only preflight and inactive pointer-only TEST release bindings.

No publish CLI. The caller must supply a fresh independent authorization and
private journal; the only supported Apps Script mutation is 59 <-> 61 on the
verified existing central TEST deployment. No editor or version mutation.
"""
import copy,json,os,re,runpy,subprocess,sys,time,urllib.parse
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
m=runpy.run_path(str(ROOT/"tools/turni-remote-pointer.py"))
r=m["r"];require=m["require"]
ROLES=m["ROLES"]

class Native:
    def __init__(self,reader,ids,deploy,initial,backups,web,p,permit,http):
        require(reader.environment=="TEST" and reader.ids==ids and set(ids)==set(ROLES) and callable(permit),"invalid_pointer_binding")
        self.reader,self.ids,self.deploy=reader,dict(ids),deploy
        self.initial,self.backups,self.web,self.plan=initial,backups,copy.deepcopy(web),copy.deepcopy(p)
        self.permit,self.http=permit,http
        self.attempted=False
        self.inventory=m["old"]["runner"]["Native"](reader,ids,"unused",deploy,initial,backups,web,lambda _:False,"0"*32,lambda *_:None)
    def observe(self,role):
        # A complete read checks direct/list agreement and rechecks the
        # deployment at the end. Use paced transport, not repeated bursts.
        return self.reader._once(role)[0]
    def read_version(self,role,v):return self.reader.read_version(role,v)
    def versions(self):return self.inventory.versions()
    def point(self,source,dest):
        require(not self.attempted and (source,dest) in ((59,61),(61,59)),"pointer_attempt_forbidden")
        m["verify_state"](self,self.plan,self.initial,self.backups,self.web,source,full=False)
        require(self.read_version("central",dest)==(self.web if dest==61 else self.initial["central"].published),"destination_version_drift")
        target=self.reader._target("central");cfg=copy.deepcopy(target["deploymentConfig"])
        require(cfg.get("scriptId")==self.ids["central"] and cfg.get("manifestFileName")=="appsscript" and cfg.get("versionNumber")==source and set(cfg)<={"scriptId","manifestFileName","versionNumber","description"},"pointer_config_drift")
        require(r["hashtext"](target["deploymentId"])==self.plan["roles"]["central"]["deployment"],"pointer_pin_drift")
        metadata={"config":{k:v for k,v in cfg.items() if k!="versionNumber"},"entryPoints":copy.deepcopy(target.get("entryPoints",[]))}
        require(r["hashtext"](r["canonical"](metadata))==self.plan["roles"]["central"]["metadata"],"pointer_metadata_drift")
        cfg["versionNumber"]=dest
        require(self.permit(source,dest) is True,"pointer_intent_not_authorized")
        self.attempted=True
        reply=self.http("PUT",self.reader._base("central")+"/deployments/"+urllib.parse.quote(target["deploymentId"],safe=""),self.deploy,{"deploymentConfig":cfg})
        require(reply.get("deploymentId")==target["deploymentId"] and reply.get("deploymentConfig")==cfg,"pointer_response_uncertain")

class Journal:
    TITLE="Marianna - registro tecnico rilascio TEST"
    TAB="Pubblicazione versione 61 TEST"
    HEADER="MARIANNA REMOTE POINTER 61 V1"
    def __init__(self,doc,token,http,plan):
        require(isinstance(doc,str) and re.fullmatch(r"[A-Za-z0-9_-]+",doc),"invalid_document")
        self.doc,self.token,self.http,self.plan=doc,token,http,copy.deepcopy(plan)
        self.url="https://docs.googleapis.com/v1/documents/"+doc
        self.tab=None;self.bound=None;self.failed=False
    def _read(self):
        def walk(tabs):
            for t in tabs:
                yield t
                yield from walk(t.get("childTabs",[]))
        d=self.http("GET",self.url+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS",self.token,None)
        require(d.get("documentId")==self.doc and d.get("title")==self.TITLE,"wrong_pointer_journal")
        tabs=[t for t in walk(d.get("tabs",[])) if t.get("tabProperties",{}).get("title")==self.TAB]
        require(len(tabs)==1,"pointer_journal_tab_missing")
        t=tabs[0];tid=t["tabProperties"]["tabId"]
        require(self.tab in (None,tid),"pointer_journal_tab_changed");self.tab=tid
        body=t["documentTab"]["body"]["content"]
        lines=[l for l in "".join(e.get("textRun",{}).get("content","") for p in body for e in p.get("paragraph",{}).get("elements",[])).splitlines() if l.strip()]
        require(len(lines)>=2 and lines[0]==self.HEADER and lines[1].startswith("CLEARANCE "),"invalid_pointer_journal")
        a=json.loads(lines[1][10:]);m["clearance"](self.plan,a,int(time.time()*1000))
        require(self.bound is None or self.bound==a,"pointer_clearance_changed");self.bound=copy.deepcopy(a)
        prev=r["hashtext"](r["canonical"](a));entries=[]
        for l in lines[2:]:
            require(l.startswith("CHECKPOINT "),"invalid_pointer_record")
            z=json.loads(l[11:]);e=z["entry"];n=len(entries)
            require(n<len(m["PHASES"]) and set(z)=={"entry","previous","digest"} and z["previous"]==prev and z["digest"]==r["hashtext"](r["canonical"]({"entry":e,"previous":prev})),"pointer_journal_chain")
            require(e=={"sequence":n+1,"phase":m["PHASES"][n],"request":a["request"],"fingerprint":self.plan["fingerprint"]},"pointer_journal_order")
            entries.append(e);prev=z["digest"]
        require(isinstance(d.get("revisionId"),str) and type(body[-1].get("endIndex")) is int,"journal_revision")
        return a,entries,prev,d["revisionId"],body[-1]["endIndex"]-1
    def approval(self):return self._read()[0]
    def read(self):return self._read()[1]
    def append(self,expected,entry):
        require(not self.failed,"pointer_journal_requires_reconciliation")
        try:
            a,entries,prev,revision,index=self._read()
            require(entries==expected,"pointer_journal_changed")
            z={"entry":entry,"previous":prev};z["digest"]=r["hashtext"](r["canonical"](z))
            body={"writeControl":{"requiredRevisionId":revision},"requests":[{"insertText":{"location":{"index":index,"tabId":self.tab},"text":"\nCHECKPOINT "+r["canonical"](z)+"\n"}}]}
            self.http("POST",self.url+":batchUpdate",self.token,body)
            require(self.read()==expected+[entry],"pointer_journal_readback")
            return True
        except Exception:
            self.failed=True;raise

def load_baseline(commit):
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_branch")
    b0=runpy.run_path(str(ROOT/"tools/test-release-materializer.py"))
    b=b0["q"].b;a=b.a;i=a.inventory;boot=b0["boot"]
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]);deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in ROLES}
    http=b.p.stage.http
    reader=a.GoogleAdapter("TEST",ids,b.p.stage.StageTransport(ids,project,project,deploy,write_gate=lambda *_:False))
    initial={role:reader._once(role)[0] for role in ROLES}
    backups={role:reader.read_version(role,r["BACKUPS"][role]) for role in ROLES}
    c=initial["central"]
    require(c.version==59 and i.digest(c.published)==boot.WEB_DIGEST and i.digest(c.editor)==boot.NEXT_HEAD_DIGEST,"central_baseline_drift")
    meta=reader._identity("central");staff=reader._identity("staff")
    owner=str(meta.get("creator",{}).get("email","")).strip().lower()
    web,head=r["materialize"](c,owner,staff.get("parentId"))
    api=m["old"]["runner"]["Native"](reader,ids,project,deploy,initial,backups,web,lambda _:False,"0"*32,http)
    p=m["prepare"](initial,backups,api.versions(),web,head,reader.read_version("central",61),commit)
    return reader,ids,deploy,initial,backups,web,head,p,http

def signed_clients(reader,ids,key,*,request_http=None):
    maintenance=runpy.run_path(str(ROOT/"tools/notification-maintenance.py"))
    transport=runpy.run_path(str(ROOT/"tools/notification-maintenance-transport.py"))
    diag=runpy.run_path(str(ROOT/"tools/turni-remote-diagnostic.py"))
    opts={} if request_http is None else {"request":request_http}
    target=reader._target("central")
    ctl=maintenance["Controller"](key,transport["Transport"](target,ids["central"],target["deploymentConfig"]["versionNumber"],**opts))
    def diagnostic(version):
        current=reader._target("central")
        proof=diag["Diagnostic"](key,transport["Transport"](current,ids["central"],version,**opts)).read()
        require(diag["readiness"](proof)["centralReady"] is True,"diagnostic_not_ready")
        return proof
    return ctl,diagnostic

def execute_bound(reader,ids,deploy,initial,backups,web,head,plan,http,journal,key):
    """Inactive callable. No live CLI or default authorization."""
    a=journal.approval();m["clearance"](plan,a,int(time.time()*1000))
    ctl,diagnostic=signed_clients(reader,ids,key)
    def permit(source,dest):
        m["clearance"](plan,a,int(time.time()*1000))
        records=journal.read()
        if (source,dest)!=(59,61) or journal.approval()!=a or not records or records[-1]["phase"]!="pointer_intent":return False
        s=ctl.status()
        return s["state"]=="PAUSED" and s["quiescent"] and s["request"]==a["request"] and s["expires"]==a["expires"] and not s["expired"] and s["active"] is None
    api=Native(reader,ids,deploy,initial,backups,web,plan,permit,http)
    return m["execute"](api,plan,initial,backups,web,head,journal.approval,journal,ctl,diagnostic)

def preflight():
    commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    reader,ids,deploy,initial,backups,web,head,p,http=load_baseline(commit)
    ctl,_=signed_clients(reader,ids,os.environ["MAINT_KEY"])
    state=ctl.status()
    require(state["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not state["expired"] and not(state["active"] and state["active"]["stale"]),"maintenance_not_ready")
    require(reader._once("central")[0]==initial["central"],"central_drift")
    print("POINTER_PREFLIGHT_OK commit",commit,"fingerprint",p["fingerprint"],"active 59 candidate 61 original HEAD backup 60",state["state"],flush=True)
    print("POINTER_PREFLIGHT_READ_ONLY no publication, no version or editor writes",flush=True)
if __name__=="__main__":
    try:
        require(sys.argv[1:]==["--preflight"],"publication_entrypoint_disabled")
        preflight()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        print("POINTER_PREFLIGHT_STOP",reason,getattr(e,"code","") if isinstance(getattr(e,"code",None),int) else "",flush=True)
        sys.exit(1)
